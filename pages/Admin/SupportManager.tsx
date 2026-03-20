import React, { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

const CANNED_RESPONSES = [
  "Hello! I'm an operations specialist. How can I assist you with your order or delivery today?",
  "I've verified your order. You can track the shipment status from your 'My Orders' dashboard.",
  "Your refund request has been logged and is being reviewed by our financial compliance team.",
  "We've updated the order notes for this product. You can find the latest shipment details on the product page and dashboard.",
  "Thank you for reaching out! Is there anything else I can help you with before I close this ticket?"
];

type ActivePane = 'queue' | 'chat' | 'intel';

export const SupportManager: React.FC = () => {
  const [threads, setThreads] = useState<any[]>([]);
  const [unreadByThreadId, setUnreadByThreadId] = useState<Record<string, number>>({});
  const [selectedThread, setSelectedThread] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [userOrders, setUserOrders] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [threadSearch, setThreadSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const [showCanned, setShowCanned] = useState(false);
  const [activePane, setActivePane] = useState<ActivePane>('queue');
  
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<any>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  const authUserRef = useRef<any>(null);
  const fetchDebounceRef = useRef<any>(null);

  useEffect(() => {
    // Cache auth user once — avoids a network call on every message send
    supabase.auth.getUser().then(({ data }) => {
      authUserRef.current = data?.user ?? null;
    });
    fetchThreads();
  }, []);

  useEffect(() => {
    const threadChannel = supabase
      .channel('admin_support_updates')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'support_threads' },
        (payload: any) => {
          if (payload.eventType === 'DELETE') {
            setThreads(prev => prev.filter(t => t.id !== payload.old?.id));
            setUnreadByThreadId(prev => {
              const next = { ...prev };
              delete next[payload.old?.id];
              return next;
            });
            return;
          }
          if (payload.eventType === 'UPDATE' && payload.new?.id) {
            // Smart in-place update — no full re-fetch on every message
            setThreads(prev => {
              const updated = prev.map(t =>
                t.id === payload.new.id
                  ? { ...t,
                      last_message_at: payload.new.last_message_at,
                      status: payload.new.status,
                      admin_last_seen_at: payload.new.admin_last_seen_at }
                  : t
              );
              return [...updated].sort((a, b) =>
                new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()
              );
            });
            // Increment unread if not the active thread and has new user message
            if (payload.new.id !== activeThreadIdRef.current) {
              const lastMsg = new Date(payload.new.last_message_at).getTime();
              const lastSeen = payload.new.admin_last_seen_at
                ? new Date(payload.new.admin_last_seen_at).getTime() : 0;
              if (lastMsg > lastSeen) {
                setUnreadByThreadId(prev => ({
                  ...prev,
                  [payload.new.id]: (prev[payload.new.id] || 0) + 1
                }));
              }
            }
            return;
          }
          // INSERT or other — debounced full refresh
          if (fetchDebounceRef.current) clearTimeout(fetchDebounceRef.current);
          fetchDebounceRef.current = setTimeout(() => fetchThreads(), 800);
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(threadChannel);
      if (fetchDebounceRef.current) clearTimeout(fetchDebounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (selectedThread) {
      // Only re-fetch/mark when the thread ID actually changes, not on every state update
      if (activeThreadIdRef.current !== selectedThread.id) {
        activeThreadIdRef.current = selectedThread.id;
        fetchMessages(selectedThread.id);
        fetchUserIntelligence(selectedThread.user_id);
        markThreadSeenByAdmin(selectedThread.id);
      }
      setActivePane('chat');
      console.log('[SupportManager] Selected thread:', selectedThread.id);
      
      const msgChannel = supabase
        .channel(`support_chat_${selectedThread.id}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'support_messages',
            filter: `thread_id=eq.${selectedThread.id}`
          },
          (payload) => {
            setMessages(prev => {
              if (prev.some(m => m.id === payload.new.id)) return prev;
              return [...prev, payload.new];
            });
            if (!payload.new.is_admin_reply) {
              markThreadSeenByAdmin(selectedThread.id);
            }
            setOtherTyping(false);
          }
        )
        .on('broadcast', { event: 'typing' }, (payload) => {
          if (payload.payload?.is_admin === false) {
            setOtherTyping(payload.payload.typing);
          }
        })
        .subscribe((status) => {
          console.log('[SupportManager] Message subscription status:', status);
        });

      return () => {
        supabase.removeChannel(msgChannel);
      };
    } else {
      activeThreadIdRef.current = null;
      setMessages([]);
      setUserOrders([]);
      setActivePane('queue');
    }
  }, [selectedThread]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, otherTyping]);

  const fetchThreads = async () => {
    try {
      const { data, error } = await supabase
        .from('support_threads')
        .select('*, user:users(name, email)', { count: 'exact' })
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .limit(100);
      
      if (error) {
        console.error('Fetch threads error:', error);
        toast.error('Failed to load support threads');
        return;
      }

      // Remove duplicates by user_id (keep latest)
      const uniqueThreads = new Map();
      (data || []).forEach(thread => {
        if (!uniqueThreads.has(thread.user_id) || 
            new Date(thread.last_message_at) > new Date(uniqueThreads.get(thread.user_id).last_message_at)) {
          uniqueThreads.set(thread.user_id, thread);
        }
      });
      
      const dedupedThreads = Array.from(uniqueThreads.values());
      setThreads(dedupedThreads);
      await fetchUnreadCounts(dedupedThreads);
    } catch (err: any) {
      console.error('Fetch threads exception:', err);
      toast.error('Error loading conversations');
    } finally {
      setLoading(false);
    }
  };

  const fetchUnreadCounts = async (threadList: any[]) => {
    try {
      const threadIds = threadList.map((t: any) => t.id);
      if (threadIds.length === 0) {
        setUnreadByThreadId({});
        return;
      }

      const { data, error } = await supabase
        .from('support_messages')
        .select('thread_id, created_at, is_admin_reply')
        .in('thread_id', threadIds)
        .eq('is_admin_reply', false);

      if (error) {
        console.error('Fetch unread counts error:', error);
        return;
      }

      const adminSeenByThread = new Map<string, number>();
      threadList.forEach((thread: any) => {
        adminSeenByThread.set(
          thread.id,
          thread.admin_last_seen_at ? new Date(thread.admin_last_seen_at).getTime() : 0
        );
      });

      const nextCounts: Record<string, number> = {};
      (data || []).forEach((msg: any) => {
        const seenAt = adminSeenByThread.get(msg.thread_id) || 0;
        const msgAt = new Date(msg.created_at).getTime();
        if (!seenAt || msgAt > seenAt) {
          nextCounts[msg.thread_id] = (nextCounts[msg.thread_id] || 0) + 1;
        }
      });

      setUnreadByThreadId(nextCounts);
    } catch (err) {
      console.error('Fetch unread counts exception:', err);
    }
  };

  const markThreadSeenByAdmin = async (threadId: string) => {
    const seenAt = new Date().toISOString();

    // Update thread list and unread count only — do NOT call setSelectedThread here
    // (doing so would change selectedThread's object reference → infinite useEffect loop)
    setThreads(prev =>
      prev.map(thread =>
        thread.id === threadId ? { ...thread, admin_last_seen_at: seenAt } : thread
      )
    );
    setUnreadByThreadId(prev => ({ ...prev, [threadId]: 0 }));

    const { error } = await supabase
      .from('support_threads')
      .update({ admin_last_seen_at: seenAt })
      .eq('id', threadId);

    if (error) {
      console.error('Mark thread seen error:', error);
    }
  };

  const handleDeleteThread = async (thread: any) => {
    if (!thread?.id || deletingThreadId) return;

    const confirmed = window.confirm(
      `Delete complete chat for ${thread.user?.name || 'this user'}? This cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingThreadId(thread.id);
    try {
      const { error } = await supabase
        .from('support_threads')
        .delete()
        .eq('id', thread.id);

      if (error) {
        console.error('Delete thread error:', error);
        throw new Error(error.message || 'Failed to delete chat');
      }

      setThreads(prev => prev.filter(t => t.id !== thread.id));
      setUnreadByThreadId(prev => {
        const next = { ...prev };
        delete next[thread.id];
        return next;
      });

      if (selectedThread?.id === thread.id) {
        setSelectedThread(null);
        setMessages([]);
        setUserOrders([]);
        setActivePane('queue');
      }

      toast.success('Chat deleted successfully');
    } catch (err: any) {
      console.error('Delete thread exception:', err);
      toast.error(err.message || 'Failed to delete chat');
    } finally {
      setDeletingThreadId(null);
    }
  };

  const fetchMessages = async (threadId: string) => {
    try {
      const { data, error } = await supabase
        .from('support_messages')
        .select('*')
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true });
      
      if (error) {
        console.error('Fetch messages error:', error);
        toast.error('Failed to load messages');
        return;
      }
      setMessages(data || []);
    } catch (err: any) {
      console.error('Fetch messages exception:', err);
      toast.error('Error loading conversation');
    }
  };

  const fetchUserIntelligence = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*, product:products(*)')
        .eq('user_id', userId)
        .eq('status', 'paid')
        .order('created_at', { ascending: false })
        .limit(50);
      
      if (error) {
        console.error('Fetch intelligence error:', error);
        return;
      }
      setUserOrders(data || []);
    } catch (err: any) {
      console.error('Fetch intelligence exception:', err);
    }
  };

  const handleTyping = () => {
    if (!isTyping && selectedThread) {
      setIsTyping(true);
      supabase.channel(`support_chat_${selectedThread.user_id}`).send({
        type: 'broadcast',
        event: 'typing',
        payload: { typing: true, is_admin: true },
      });
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      setIsTyping(false);
      if (selectedThread) {
        supabase.channel(`support_chat_${selectedThread.user_id}`).send({
          type: 'broadcast',
          event: 'typing',
          payload: { typing: false, is_admin: true },
        });
      }
    }, 2000);
  };

  const handleSendMessage = async (e?: React.FormEvent, contentOverride?: string) => {
    e?.preventDefault();
    const content = contentOverride || newMessage;
    if (!content.trim() || !selectedThread || sending) return;

    setSending(true);
    const trimmedContent = content.trim();
    
    try {
      const uid = authUserRef.current?.id;
      if (!uid) throw new Error('Not authenticated');

      // Optimistic update
      const tempMessage = {
        id: `temp-${Date.now()}`,
        thread_id: selectedThread.id,
        sender_id: uid,
        content: trimmedContent,
        is_admin_reply: true,
        created_at: new Date().toISOString()
      };
      setMessages(prev => [...prev, tempMessage]);
      if (!contentOverride) setNewMessage('');
      
      const { data, error } = await supabase
        .from('support_messages')
        .insert({
          thread_id: selectedThread.id,
          sender_id: uid,
          content: trimmedContent,
          is_admin_reply: true
        })
        .select()
        .single();
      
      if (error) {
        console.error('[SupportManager] Send error:', error);
        // Remove temp message on error
        setMessages(prev => prev.filter(m => m.id !== tempMessage.id));
        throw new Error(error.message || 'Failed to send reply');
      }
      
      // Replace temp message with real one from DB
      setMessages(prev => prev.map(m => m.id === tempMessage.id ? data : m));
      setIsTyping(false);
      setShowCanned(false);
    } catch (err: any) {
      console.error('[SupportManager] Send message error:', err);
      toast.error(err.message || 'Failed to send reply');
    } finally {
      setSending(false);
    }
  };

  const filteredThreads = useMemo(() => {
    return threads.filter(t => 
      (t.user?.name || '').toLowerCase().includes(threadSearch.toLowerCase()) ||
      (t.user?.email || '').toLowerCase().includes(threadSearch.toLowerCase())
    );
  }, [threads, threadSearch]);

  const totalSpent = userOrders.reduce((sum, order) => sum + (order.product?.price || 0), 0);

  if (loading) return (
    <div className="flex flex-col items-center justify-center flex-grow py-40 space-y-4">
      <div className="w-16 h-16 border-4 border-[#2874f0]/20 border-t-[#2874f0] rounded-full animate-spin"></div>
      <p className="text-[10px] font-black uppercase tracking-[0.4em] text-gray-400">Booting Mission Control...</p>
    </div>
  );

  return (
    <div className="flex-grow flex flex-col bg-[#f1f3f6]">
      {/* Mobile Tab Switcher */}
      <div className="md:hidden flex bg-white border-b border-gray-100 h-14 shrink-0">
        <button 
          onClick={() => setActivePane('queue')}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 ${activePane === 'queue' ? 'text-blue-600 border-b-2 border-blue-600' : 'text-gray-400'}`}
        >
          <span className="text-[10px] font-black uppercase tracking-widest">Queue</span>
          <span className="text-[8px] font-bold opacity-60">({threads.length})</span>
        </button>
        <button 
          onClick={() => selectedThread && setActivePane('chat')}
          disabled={!selectedThread}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 ${activePane === 'chat' ? 'text-blue-600 border-b-2 border-blue-600' : 'text-gray-400'} disabled:opacity-20`}
        >
          <span className="text-[10px] font-black uppercase tracking-widest">Chat</span>
          <span className="text-[8px] font-bold opacity-60">{selectedThread ? 'Active' : 'Locked'}</span>
        </button>
        <button 
          onClick={() => selectedThread && setActivePane('intel')}
          disabled={!selectedThread}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 ${activePane === 'intel' ? 'text-blue-600 border-b-2 border-blue-600' : 'text-gray-400'} disabled:opacity-20`}
        >
          <span className="text-[10px] font-black uppercase tracking-widest">Intel</span>
          <span className="text-[8px] font-bold opacity-60">Analytics</span>
        </button>
      </div>

      <div className="flex-grow flex flex-col md:flex-row bg-white md:m-6 md:rounded-[3rem] md:shadow-2xl overflow-hidden relative">
        
        {/* Left: Triage Queue */}
        <div className={`w-full md:w-80 lg:w-96 flex flex-col bg-gray-50/40 border-r border-gray-100 ${activePane === 'queue' ? 'flex' : 'hidden md:flex'}`}>
          <div className="p-4 md:p-6 bg-white border-b border-gray-100">
            <div className="relative group">
              <input 
                type="text" 
                placeholder="Search Active..." 
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-3 bg-gray-50 rounded-xl border border-transparent focus:bg-white focus:border-[#2874f0] focus:ring-4 focus:ring-blue-50 outline-none font-bold text-xs transition-all shadow-inner"
              />
              <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-gray-300"></i>
            </div>
          </div>
          
          <div className="flex-grow overflow-y-auto custom-scrollbar divide-y divide-gray-50/50">
            {filteredThreads.map((t) => {
              const unreadCount = unreadByThreadId[t.id] || 0;
              return (
                <div
                  key={t.id}
                  className={`flex items-center gap-3 pr-3 transition-all hover:bg-white relative ${
                    selectedThread?.id === t.id ? 'bg-white shadow-lg md:shadow-none z-10' : ''
                  }`}
                >
                  {selectedThread?.id === t.id && (
                    <div className="absolute left-0 top-4 bottom-4 w-1 bg-[#2874f0] rounded-r-full"></div>
                  )}
                  {/* Clickable chat area */}
                  <button
                    onClick={() => {
                      setSelectedThread(t);
                      if (unreadCount > 0) markThreadSeenByAdmin(t.id);
                    }}
                    className="flex-grow flex items-center gap-4 p-4 md:p-5 text-left min-w-0"
                  >
                    <div className={`w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center font-black text-sm shrink-0 ${
                      selectedThread?.id === t.id ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'
                    }`}>
                      {(t.user?.name || '?').charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-grow">
                      <div className="flex items-center gap-2 mb-0.5">
                        <p className={`font-black truncate text-xs flex-grow ${selectedThread?.id === t.id ? 'text-gray-900' : 'text-gray-600'}`}>
                          {t.user?.name || 'Unknown User'}
                        </p>
                        {unreadCount > 0 && (
                          <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center leading-none animate-pulse">
                            {unreadCount > 99 ? '99+' : unreadCount}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[9px] text-gray-400 font-bold truncate tracking-widest uppercase opacity-60 leading-none">
                          {t.user?.email || 'no-email'}
                        </p>
                        <span className="text-[8px] text-gray-300 font-black uppercase shrink-0">
                          {new Date(t.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    </div>
                  </button>
                  {/* Delete button always visible */}
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDeleteThread(t); }}
                    disabled={deletingThreadId === t.id}
                    title="Delete chat"
                    className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 transition-all disabled:opacity-40"
                  >
                    {deletingThreadId === t.id
                      ? <i className="fas fa-circle-notch fa-spin text-xs"></i>
                      : <i className="fas fa-trash text-xs"></i>
                    }
                  </button>
                </div>
              );
            })}
            {filteredThreads.length === 0 && (
              <div className="py-20 text-center text-[10px] font-black uppercase text-gray-300 tracking-widest">No Signals</div>
            )}
          </div>
        </div>

        {/* Center: Communication Console */}
        <div className={`flex-grow flex flex-col bg-white relative ${activePane === 'chat' ? 'flex' : 'hidden md:flex'}`}>
          {selectedThread ? (
            <>
              {/* Tactical Header */}
              <div className="px-4 md:px-8 py-3 md:py-5 border-b border-gray-100 flex items-center justify-between bg-white/95 backdrop-blur z-20">
                <div className="flex items-center gap-3">
                  <button onClick={() => setActivePane('queue')} className="md:hidden w-8 h-8 flex items-center justify-center text-gray-400">
                    <i className="fas fa-arrow-left"></i>
                  </button>
                  <div className="w-8 h-8 md:w-10 md:h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-inner text-xs md:text-sm">
                    <i className="fas fa-user-shield"></i>
                  </div>
                  <div>
                    <h2 className="text-xs md:text-base font-black text-gray-900 leading-none tracking-tight truncate max-w-[120px] md:max-w-none">{selectedThread.user?.name}</h2>
                    <p className="text-[8px] md:text-[9px] font-black text-blue-500 uppercase tracking-widest mt-1">Verified Account</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDeleteThread(selectedThread)}
                    disabled={deletingThreadId === selectedThread.id}
                    className="h-8 md:h-10 px-3 md:px-4 rounded-lg text-[8px] md:text-[10px] font-black uppercase tracking-widest transition-all border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    {deletingThreadId === selectedThread.id ? 'Deleting...' : 'Delete Chat'}
                  </button>
                  <button 
                    onClick={() => setShowCanned(!showCanned)}
                    className={`h-8 md:h-10 px-3 md:px-5 rounded-lg text-[8px] md:text-[10px] font-black uppercase tracking-widest transition-all border ${
                      showCanned ? 'bg-gray-900 text-white' : 'bg-white text-gray-500 border-gray-100'
                    }`}
                  >
                    Replies
                  </button>
                </div>
              </div>

              {/* Secure Transmission Feed */}
              <div className="flex-grow overflow-y-auto p-4 md:p-8 space-y-1 bg-gray-50/20 custom-scrollbar" ref={scrollRef}>
                {messages.map((msg, idx) => {
                  const isAdmin = msg.is_admin_reply;
                  const isFirst = !messages[idx - 1] || messages[idx - 1].is_admin_reply !== isAdmin;
                  return (
                    <div key={msg.id} className={`flex ${isAdmin ? 'justify-end' : 'justify-start'} ${isFirst ? 'mt-6' : ''}`}>
                      <div className={`max-w-[85%] md:max-w-[70%] px-4 md:px-6 py-3 md:py-4 shadow-sm ${
                        isAdmin ? 'bg-gray-900 text-white' : 'bg-white text-gray-800 border border-gray-100'
                      } ${isAdmin ? 'rounded-l-2xl' : 'rounded-r-2xl'} rounded-t-2xl`}>
                        <p className="text-xs md:text-sm font-medium leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                        <p className={`text-[7px] md:text-[8px] font-black uppercase tracking-widest mt-2 opacity-30 ${isAdmin ? 'text-right' : 'text-left'}`}>
                          {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    </div>
                  );
                })}
                {otherTyping && (
                  <div className="flex items-start mt-6">
                    <div className="bg-white border border-gray-100 rounded-xl px-4 py-2 shadow-sm italic text-[8px] text-gray-400 font-black uppercase tracking-widest">
                       Customer formulating...
                    </div>
                  </div>
                )}
              </div>

              {/* Tactical Input */}
              <form onSubmit={handleSendMessage} className="p-3 md:p-6 border-t border-gray-50 bg-white shrink-0">
                <div className="flex gap-2">
                  <input 
                    type="text" 
                    value={newMessage}
                    onKeyDown={handleTyping}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Type reply..."
                    className="flex-grow px-4 md:px-6 py-3 md:py-4 bg-gray-50 border border-transparent rounded-xl focus:bg-white focus:border-blue-500 outline-none font-medium text-xs md:text-sm transition-all"
                  />
                  <button 
                    type="submit"
                    disabled={sending || !newMessage.trim()}
                    className="bg-gray-900 text-white px-5 md:px-8 rounded-xl font-black text-[10px] md:text-xs uppercase tracking-widest disabled:opacity-20 flex items-center justify-center transition-transform active:scale-95"
                  >
                    {sending ? <i className="fas fa-circle-notch fa-spin"></i> : <i className="fas fa-paper-plane"></i>}
                  </button>
                </div>
              </form>

              {showCanned && (
                <div className="absolute bottom-[80px] md:bottom-[100px] left-3 md:left-6 right-3 md:right-6 z-50 animate-in slide-in-from-bottom-4 duration-300">
                  <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 p-2 flex flex-col gap-1 max-h-48 overflow-y-auto">
                    {CANNED_RESPONSES.map((resp, i) => (
                      <button 
                        key={i}
                        onClick={() => handleSendMessage(undefined, resp)}
                        className="text-left px-4 py-3 text-[10px] font-bold text-gray-600 hover:bg-blue-600 hover:text-white rounded-xl transition-all"
                      >
                        {resp}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex-grow flex flex-col items-center justify-center text-center p-10 opacity-20">
               <i className="fas fa-satellite-dish text-6xl mb-6"></i>
               <h3 className="text-xl font-black text-gray-400 italic">Select Link</h3>
            </div>
          )}
        </div>

        {/* Right: Intel Hub */}
        <div className={`w-full md:w-80 lg:w-96 border-l border-gray-100 flex flex-col bg-gray-50/20 ${activePane === 'intel' ? 'flex' : 'hidden md:flex'}`}>
          <div className="p-4 md:p-6 border-b border-gray-100 bg-white/50 backdrop-blur sticky top-0 z-10 flex items-center gap-3">
             <button onClick={() => setActivePane('chat')} className="md:hidden w-8 h-8 flex items-center justify-center text-gray-400">
                <i className="fas fa-arrow-left"></i>
             </button>
             <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.3em]">Intelligence</h3>
          </div>
          <div className="p-4 md:p-6 space-y-8 flex-grow overflow-y-auto custom-scrollbar">
            {selectedThread ? (
              <>
                <div className="space-y-4">
                   <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest border-b pb-1">Purchases</p>
                   {userOrders.map(order => (
                     <div key={order.id} className="p-3 bg-white border border-gray-100 rounded-xl flex items-center gap-3">
                        <img src={order.product?.preview_image} className="w-8 h-8 object-contain rounded bg-gray-50" />
                        <div className="min-w-0 flex-grow">
                           <p className="text-[10px] font-black truncate uppercase">{order.product?.title}</p>
                           <p className="text-[8px] font-black text-emerald-600">₹{order.product?.price}</p>
                        </div>
                     </div>
                   ))}
                   {userOrders.length === 0 && <p className="text-[10px] text-gray-300 italic">No orders found</p>}
                </div>
                <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
                   <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-4">Account Impact</p>
                   <p className="text-2xl font-black text-gray-900 italic tracking-tighter leading-none">₹{totalSpent.toLocaleString()}</p>
                   <div className="mt-6 flex flex-wrap gap-2">
                      <span className="text-[8px] font-black text-white uppercase bg-indigo-600 px-2 py-0.5 rounded-md">Elite Alpha</span>
                      <span className="text-[8px] font-black text-emerald-600 uppercase bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">Secure</span>
                   </div>
                </div>
              </>
            ) : (
              <div className="h-full flex items-center justify-center opacity-10">
                 <i className="fas fa-fingerprint text-6xl"></i>
              </div>
            )}
          </div>
        </div>
      </div>
      
      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 3px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 20px; }
      `}</style>
    </div>
  );
};
