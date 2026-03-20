import React, { useState, useEffect, useMemo } from 'react';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const AdminPayouts: React.FC = () => {
  const [payoutTab, setPayoutTab] = useState<'requests' | 'history'>('requests');
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchData = async () => {
    setLoading(true);
    const { data, error } = await robustFetch<any[]>(
        supabase.from('withdrawals')
        .select('*, users(name, store_name, wallet_balance, upi_id, bank_account_no, bank_ifsc, bank_name)')
        .order('created_at', { ascending: false })
    );
    if (!error && data) {
        setWithdrawals(data);
    }
    setLoading(false);
  };

  useEffect(() => { fetchData(); }, []);

  const handlePayoutAction = async (w: any, action: 'approve' | 'reject' | 'complete') => {
      try {
          if (action === 'approve') {
              const { error: updateError } = await supabase
                .from('withdrawals')
                .update({ status: 'approved' })
                .eq('id', w.id);
              
              if (updateError) throw new Error('Failed to approve: ' + updateError.message);
              
              // Update local state immediately
              setWithdrawals(withdrawals.map(wd => wd.id === w.id ? {...wd, status: 'approved'} : wd));
              toast.success("Request Approved! Mark as completed after sending money.");
          } 
          else if (action === 'reject') {
              const reason = window.prompt("Enter reason for rejection (Will be shown to seller):");
              if (!reason) return;
              
              const { error: updateError } = await supabase
                .from('withdrawals')
                .update({ status: 'rejected', reason: reason })
                .eq('id', w.id);
              
              if (updateError) throw new Error('Failed to reject: ' + updateError.message);
              
              // Refund Amount to Seller Wallet
              const currentBal = w.users?.wallet_balance || 0;
              const { error: walletError } = await supabase
                .from('users')
                .update({ wallet_balance: currentBal + w.amount })
                .eq('id', w.seller_id);
              
              if (walletError) console.warn('Wallet refund warning:', walletError);
              
              // Update local state
              setWithdrawals(withdrawals.map(wd => wd.id === w.id ? {...wd, status: 'rejected'} : wd));
              toast.success("Request Rejected & Amount Refunded to Seller.");
          } 
          else if (action === 'complete') {
              const ref = window.prompt("Enter Bank/UPI Reference Number (Important for proof):");
              if (!ref) return;
              
              const { error: updateError } = await supabase
                .from('withdrawals')
                .update({ status: 'completed', payment_ref: ref })
                .eq('id', w.id);
              
              if (updateError) throw new Error('Failed to complete: ' + updateError.message);
              
              // Update local state
              setWithdrawals(withdrawals.map(wd => wd.id === w.id ? {...wd, status: 'completed', payment_ref: ref} : wd));
              toast.success("Payout Marked as Completed!");
          }
      } catch (err: any) {
          console.error('Payout action error:', err);
          toast.error(err.message || 'An error occurred');
      }
  };

  // --- Calculate Dashboard Stats ---
  const stats = useMemo(() => {
    let pendingAmt = 0;
    let completedAmt = 0;
    let pendingCount = 0;
    
    withdrawals.forEach(w => {
        if (w.status === 'pending' || w.status === 'approved') {
            pendingAmt += Number(w.amount);
            pendingCount++;
        }
        if (w.status === 'completed') {
            completedAmt += Number(w.amount);
        }
    });
    return { pendingAmt, completedAmt, pendingCount };
  }, [withdrawals]);

  // --- Search & Filter Logic ---
  const filteredWithdrawals = withdrawals.filter(w => {
      const searchStr = searchQuery.toLowerCase();
      const storeName = w.users?.store_name?.toLowerCase() || '';
      const sellerName = w.users?.name?.toLowerCase() || '';
      const txnId = w.id.toLowerCase();
      return storeName.includes(searchStr) || sellerName.includes(searchStr) || txnId.includes(searchStr);
  });

  const pendingPayouts = filteredWithdrawals.filter(w => w.status === 'pending' || w.status === 'approved');
  const historyPayouts = filteredWithdrawals.filter(w => ['completed', 'rejected', 'cancelled'].includes(w.status));

  if (loading) return <div className="py-32 flex justify-center"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 pt-4 md:pt-8">
      
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-8 gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight italic">Payout Management</h1>
          <p className="text-[10px] md:text-xs text-gray-500 font-bold uppercase tracking-widest mt-1">Review, Process & Track Seller Withdrawals</p>
        </div>
        <button onClick={fetchData} className="flex items-center gap-2 bg-white text-gray-600 px-4 py-2 rounded-xl text-xs font-bold shadow-sm border border-gray-100 hover:text-[#2874f0] transition-colors">
            <i className="fas fa-sync-alt"></i> Refresh Data
        </button>
      </div>

      {/* Analytics / Stats Dashboard */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <div className="bg-gradient-to-br from-amber-500 to-orange-500 p-6 rounded-[2rem] text-white shadow-xl shadow-orange-500/20 relative overflow-hidden">
             <i className="fas fa-clock absolute -right-4 -bottom-4 text-7xl opacity-20"></i>
             <p className="text-[10px] font-black uppercase tracking-widest text-white/80 mb-2">Total Pending Payouts</p>
             <h2 className="text-3xl font-black">₹{stats.pendingAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })}</h2>
             <p className="text-xs font-bold mt-2 bg-white/20 inline-block px-3 py-1 rounded-lg backdrop-blur-sm">{stats.pendingCount} Requests Waiting</p>
          </div>
          <div className="bg-gradient-to-br from-emerald-500 to-green-600 p-6 rounded-[2rem] text-white shadow-xl shadow-emerald-500/20 relative overflow-hidden">
             <i className="fas fa-check-double absolute -right-4 -bottom-4 text-7xl opacity-20"></i>
             <p className="text-[10px] font-black uppercase tracking-widest text-white/80 mb-2">Total Amount Paid</p>
             <h2 className="text-3xl font-black">₹{stats.completedAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })}</h2>
             <p className="text-xs font-bold mt-2 bg-white/20 inline-block px-3 py-1 rounded-lg backdrop-blur-sm">Lifetime Disbursed</p>
          </div>
          <div className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-sm flex flex-col justify-center">
             <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3">Search Records</label>
             <div className="relative">
                 <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-gray-400"></i>
                 <input 
                    type="text" 
                    placeholder="Search by Store or Seller..." 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 pl-10 pr-4 py-3 rounded-xl text-sm font-bold outline-none focus:border-[#2874f0] focus:ring-2 focus:ring-blue-50 transition-all"
                 />
             </div>
          </div>
      </div>

      <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 overflow-hidden">
        {/* Tabs */}
        <div className="flex border-b border-gray-100">
            <button onClick={() => setPayoutTab('requests')} className={`flex-1 py-4 text-xs font-black uppercase tracking-widest transition-colors ${payoutTab === 'requests' ? 'text-[#2874f0] border-b-2 border-[#2874f0] bg-blue-50/30' : 'text-gray-400 hover:bg-gray-50'}`}>Action Needed ({pendingPayouts.length})</button>
            <button onClick={() => setPayoutTab('history')} className={`flex-1 py-4 text-xs font-black uppercase tracking-widest transition-colors ${payoutTab === 'history' ? 'text-gray-900 border-b-2 border-gray-900 bg-gray-50/50' : 'text-gray-400 hover:bg-gray-50'}`}>Completed / History ({historyPayouts.length})</button>
        </div>

        <div className="divide-y divide-gray-100">
            {/* --- TAB: REQUESTS (PENDING & APPROVED) --- */}
            {payoutTab === 'requests' && pendingPayouts.map(w => (
                <div key={w.id} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 hover:bg-gray-50/50 transition-colors">
                    <div className="flex-1 space-y-3">
                        <div className="flex items-center gap-3">
                            <h3 className="font-black text-gray-900 text-3xl">₹{w.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</h3>
                            <span className={`text-[9px] px-3 py-1 rounded-lg tracking-widest font-black uppercase shadow-sm border ${w.status === 'approved' ? 'bg-blue-100 border-blue-200 text-blue-700' : 'bg-amber-100 border-amber-200 text-amber-700'}`}>
                                {w.status === 'approved' ? 'Processing' : 'New Request'}
                            </span>
                        </div>
                        
                        <div className="flex flex-col sm:flex-row gap-4 sm:gap-8 text-sm">
                            <div>
                                <p className="text-xs font-bold text-gray-500 mb-0.5">Seller Info</p>
                                <p className="font-black text-gray-900"><i className="fas fa-store text-[#2874f0] mr-1"></i> {w.users?.store_name}</p>
                                <p className="text-gray-600 font-medium text-xs"><i className="fas fa-user text-gray-400 mr-1"></i> {w.users?.name}</p>
                            </div>
                            <div>
                                <p className="text-xs font-bold text-gray-500 mb-0.5">Request Details</p>
                                <p className="text-gray-800 font-bold text-xs"><i className="fas fa-calendar-alt text-gray-400 mr-1"></i> {new Date(w.created_at).toLocaleString()}</p>
                                <p className="text-gray-500 font-medium text-[10px] font-mono mt-0.5">ID: {w.id.split('-')[0]}</p>
                            </div>
                            <div>
                                <p className="text-xs font-bold text-gray-500 mb-0.5">Wallet Balance</p>
                                <p className="text-gray-800 font-black text-xs">₹{w.users?.wallet_balance?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                            </div>
                        </div>

                        <div className="text-[11px] text-gray-700 font-mono bg-blue-50/50 p-4 rounded-xl border border-blue-100 mt-2">
                            <div className="flex items-center gap-2 mb-2">
                                <i className={`fas ${w.payout_method === 'upi' ? 'fa-mobile-alt text-purple-600' : 'fa-building-columns text-emerald-600'} text-lg`}></i>
                                <span className="font-black text-gray-800 uppercase tracking-widest text-[10px]">Send Payment To ({w.payout_method})</span>
                            </div>
                            <span className="font-bold whitespace-pre-wrap text-blue-900 block leading-relaxed">{w.payout_details || 'Legacy details fallback to profile required.'}</span>
                        </div>
                    </div>

                    <div className="flex flex-col gap-3 min-w-[200px] border-t lg:border-t-0 lg:border-l border-gray-100 pt-4 lg:pt-0 lg:pl-6">
                        {w.status === 'pending' && (
                            <>
                                <button onClick={() => handlePayoutAction(w, 'approve')} className="w-full py-3.5 bg-emerald-50 text-emerald-600 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-emerald-500 hover:text-white border border-emerald-100 shadow-sm transition-all flex items-center justify-center gap-2"><i className="fas fa-check"></i> Approve Request</button>
                                <button onClick={() => handlePayoutAction(w, 'reject')} className="w-full py-3.5 bg-red-50 text-red-600 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-red-500 hover:text-white border border-red-100 shadow-sm transition-all flex items-center justify-center gap-2"><i className="fas fa-times"></i> Reject & Refund</button>
                            </>
                        )}
                        {w.status === 'approved' && (
                            <div className="bg-gray-50 p-3 rounded-xl border border-gray-200 text-center">
                                <p className="text-[10px] text-gray-500 font-bold mb-3 uppercase tracking-widest"><i className="fas fa-info-circle text-[#2874f0]"></i> Transfer Money First</p>
                                <button onClick={() => handlePayoutAction(w, 'complete')} className="w-full py-3.5 bg-[#2874f0] text-white rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-blue-500/30 hover:bg-[#1a5abf] active:scale-95 transition-all flex items-center justify-center gap-2"><i className="fas fa-flag-checkered"></i> Mark Complete</button>
                            </div>
                        )}
                    </div>
                </div>
            ))}

            {/* --- TAB: HISTORY --- */}
            {payoutTab === 'history' && historyPayouts.map(w => (
                <div key={w.id} className="p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-gray-50/50 transition-colors">
                    <div className="flex items-center gap-4">
                        <div className={`w-12 h-12 rounded-full flex items-center justify-center text-xl shadow-inner ${w.status === 'completed' ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                            <i className={`fas ${w.status === 'completed' ? 'fa-check' : w.status === 'cancelled' ? 'fa-ban' : 'fa-times'}`}></i>
                        </div>
                        <div>
                            <h3 className="font-black text-gray-900 text-xl flex items-center gap-2">
                                ₹{w.amount.toLocaleString()} 
                                <span className={`text-[8px] px-2 py-0.5 rounded-md tracking-widest font-black uppercase border ${w.status === 'completed' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-red-50 border-red-200 text-red-700'}`}>{w.status}</span>
                            </h3>
                            <p className="text-[10px] font-bold text-gray-500 mt-1">Store: <span className="text-gray-800">{w.users?.store_name}</span> • Processed: {new Date(w.updated_at).toLocaleString()}</p>
                        </div>
                    </div>
                    
                    <div className="text-left md:text-right bg-gray-50 md:bg-transparent p-3 md:p-0 rounded-xl mt-3 md:mt-0">
                        {w.status === 'completed' && (
                            <>
                                <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest mb-1">Payment Reference</p>
                                <p className="text-sm font-black text-emerald-600 font-mono bg-emerald-50 px-3 py-1 rounded inline-block border border-emerald-100">{w.payment_ref}</p>
                            </>
                        )}
                        {(w.status === 'rejected' || w.status === 'cancelled') && (
                            <>
                                <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest mb-1">Reason</p>
                                <p className="text-xs font-black text-red-500 bg-red-50 px-3 py-1.5 rounded inline-block border border-red-100 max-w-[250px] truncate" title={w.reason}><i className="fas fa-exclamation-triangle mr-1"></i> {w.reason}</p>
                            </>
                        )}
                    </div>
                </div>
            ))}

            {/* Empty States */}
            {payoutTab === 'requests' && pendingPayouts.length === 0 && (
                <div className="p-16 text-center flex flex-col items-center">
                    <div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center text-3xl text-gray-300 mb-4"><i className="fas fa-check-circle"></i></div>
                    <p className="text-gray-500 font-black text-lg">All Caught Up!</p>
                    <p className="text-xs text-gray-400 font-bold mt-1">There are no pending payout requests at the moment.</p>
                </div>
            )}
            {payoutTab === 'history' && historyPayouts.length === 0 && (
                <div className="p-16 text-center">
                    <p className="text-gray-400 font-bold">No payout history available yet.</p>
                </div>
            )}
        </div>
      </div>
    </div>
  );
};
