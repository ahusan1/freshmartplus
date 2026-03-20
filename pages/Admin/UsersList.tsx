import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

const ITEMS_PER_PAGE = 30;

export const UsersList: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  
  const currentPage = parseInt(searchParams.get('p') || '1', 10);
  const search = searchParams.get('q') || '';

  const [users, setUsers] = useState<any[]>([]);
  const [totalResults, setTotalResults] = useState(0);
  const [loading, setLoading] = useState(true);

  const updateParams = (updates: Record<string, string | null>) => {
    const newParams = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value === null || value === '' || (key === 'p' && value === '1')) {
        newParams.delete(key);
      } else {
        newParams.set(key, value);
      }
    });
    setSearchParams(newParams);
  };

  const fetchPaginatedUsers = useCallback(async () => {
    setLoading(true);
    try {
      let qb = supabase.from('users').select('*', { count: 'exact' });

      if (search.trim()) {
        const term = `%${search}%`;
        qb = qb.or(`name.ilike.${term},email.ilike.${term}`);
      }

      qb = qb.order('created_at', { ascending: false });

      const from = (currentPage - 1) * ITEMS_PER_PAGE;
      const to = from + ITEMS_PER_PAGE - 1;
      qb = qb.range(from, to);

      const { data, count, error } = await robustFetch<any>(qb);
      if (error) throw error;

      setTotalResults(count || 0);
      setUsers(data || []);
    } catch (err) {
      console.error(err);
      toast.error("Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [currentPage, search]);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      fetchPaginatedUsers();
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [fetchPaginatedUsers]);

  const handleToggleBlock = async (userId: string, currentStatus: boolean) => {
    const newStatus = !currentStatus;
    const { error } = await supabase
        .from('users')
        .update({ is_blocked: newStatus })
        .eq('id', userId);
        
    if (error) {
        toast.error('Failed to update user status');
    } else {
        toast.success(`User has been ${newStatus ? 'blocked' : 'unblocked'}`);
        setUsers(users.map(u => u.id === userId ? { ...u, is_blocked: newStatus } : u));
    }
  };

  const handleApproveDelivery = async (userId: string) => {
    const { error } = await supabase
      .from('users')
      .update({ role: 'delivery_boy', delivery_boy_status: 'approved', delivery_boy_rejection_reason: null })
      .eq('id', userId);

    if (error) {
      toast.error('Failed to approve delivery partner');
      return;
    }

    setUsers((prev) => prev.map((u) => (
      u.id === userId
        ? { ...u, role: 'delivery_boy', delivery_boy_status: 'approved', delivery_boy_rejection_reason: null }
        : u
    )));
    toast.success('Delivery partner approved');
  };

  const handleRejectDelivery = async (userId: string) => {
    const reason = window.prompt('Rejection reason for delivery application:') || 'Incomplete details';
    const { error } = await supabase
      .from('users')
      .update({ delivery_boy_status: 'rejected', delivery_boy_rejection_reason: reason, role: 'user' })
      .eq('id', userId);

    if (error) {
      toast.error('Failed to reject delivery partner');
      return;
    }

    setUsers((prev) => prev.map((u) => (
      u.id === userId
        ? { ...u, delivery_boy_status: 'rejected', delivery_boy_rejection_reason: reason, role: 'user' }
        : u
    )));
    toast.success('Delivery application rejected');
  };

  const totalPages = Math.ceil(totalResults / ITEMS_PER_PAGE) || 1;

  const paginationRange = useMemo(() => {
    const range: (number | string)[] = [];
    const delta = 1;
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || (i >= currentPage - delta && i <= currentPage + delta)) {
        range.push(i);
      } else if (range[range.length - 1] !== '...') {
        range.push('...');
      }
    }
    return range;
  }, [currentPage, totalPages]);

  return (
    <div className="max-w-7xl mx-auto px-4 pb-20 pt-4 md:pt-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8 md:mb-10">
        <div>
          <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight italic">Customer Base</h1>
          <p className="text-[10px] md:text-xs text-gray-500 font-bold uppercase tracking-widest mt-2 flex items-center gap-2">
            <i className="fas fa-users text-indigo-500"></i> Server-Side Tracked Users
          </p>
        </div>
      </div>

      <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 md:p-6 border-b border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gray-50/50">
          <div className="relative flex-grow max-w-md">
             <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
             <input 
              type="text" 
              placeholder="Search users by name or email..." 
              className="w-full pl-11 pr-4 py-3 rounded-xl border border-gray-200 bg-white focus:bg-white focus:border-[#2874f0] focus:ring-4 focus:ring-blue-50 outline-none font-semibold text-sm transition-all shadow-sm"
              value={search}
              onChange={(e) => updateParams({ q: e.target.value, p: '1' })}
             />
          </div>
        </div>

        {loading ? (
           <div className="py-24 flex justify-center"><i className="fas fa-circle-notch fa-spin text-3xl text-[#2874f0]"></i></div>
        ) : users.length === 0 ? (
          <div className="py-24 text-center flex flex-col items-center justify-center">
             <div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center mb-4 border border-gray-100 shadow-inner">
               <i className="fas fa-users-slash text-3xl text-gray-300"></i>
             </div>
             <h3 className="text-lg font-black text-gray-900 mb-1">No Users Found</h3>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-gray-50/50 border-b border-gray-100">
                    <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest">User Profile</th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest">Email Address</th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest text-center">Registration Date</th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest text-right">Account Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {users.map(user => (
                    <tr key={user.id} className="group hover:bg-blue-50/30 transition-colors">
                      <td className="px-6 py-5">
                        <div className="flex items-center gap-4">
                          <div className={`relative w-12 h-12 rounded-[14px] text-white flex items-center justify-center font-black text-lg shadow-lg shrink-0 transition-transform duration-300 group-hover:scale-110 ${user.is_blocked ? 'bg-gray-400 opacity-50' : user.role === 'admin' ? 'bg-gradient-to-br from-rose-500 to-orange-500' : 'bg-gradient-to-br from-indigo-500 to-blue-500'}`}>
                            {user.name.charAt(0).toUpperCase()}
                            {user.is_blocked && <div className="absolute -bottom-1 -right-1 bg-red-600 border-2 border-white w-4 h-4 rounded-full flex items-center justify-center text-[8px]"><i className="fas fa-ban"></i></div>}
                          </div>
                          <div>
                            <p className={`font-bold text-sm tracking-tight leading-none transition-colors ${user.is_blocked ? 'text-gray-400 line-through' : 'text-gray-900 group-hover:text-[#2874f0]'}`}>{user.name}</p>
                            <div className="flex items-center gap-2 mt-1.5">
                                {user.is_blocked ? (
                                    <span className="text-[9px] text-red-500 font-black uppercase tracking-widest bg-red-50 px-2 py-0.5 rounded border border-red-100">Blocked</span>
                                ) : (
                                    <span className="text-[9px] text-gray-400 font-semibold uppercase tracking-widest flex items-center gap-1"><i className="fas fa-shield-check text-green-500"></i> Verified</span>
                                )}
                                <span className={`text-[8px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${user.role === 'admin' ? 'bg-rose-50 text-rose-600' : user.role === 'delivery_boy' ? 'bg-orange-50 text-orange-600' : 'bg-gray-100 text-gray-500'}`}>
                                    {user.role}
                                </span>
                                {user.delivery_boy_status === 'pending' && (
                                  <span className="text-[8px] font-black uppercase tracking-widest px-2 py-0.5 rounded bg-amber-50 text-amber-600 border border-amber-100">
                                    Delivery Pending
                                  </span>
                                )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <p className={`font-semibold text-sm ${user.is_blocked ? 'text-gray-400' : 'text-gray-600'}`}>{user.email}</p>
                      </td>
                      <td className="px-6 py-5 text-center">
                        <p className="font-bold text-gray-700 text-sm bg-gray-50 inline-block px-3 py-1 rounded-lg border border-gray-100">
                          {new Date(user.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                        </p>
                      </td>
                      <td className="px-6 py-5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {user.delivery_boy_status === 'pending' && (
                            <>
                              <button
                                onClick={() => handleApproveDelivery(user.id)}
                                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all bg-emerald-50 text-emerald-600 border-emerald-200 hover:bg-emerald-600 hover:text-white"
                              >
                                <i className="fas fa-check"></i>
                                Approve Delivery
                              </button>
                              <button
                                onClick={() => handleRejectDelivery(user.id)}
                                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-500 hover:text-white"
                              >
                                <i className="fas fa-xmark"></i>
                                Reject
                              </button>
                            </>
                          )}

                          <button 
                              onClick={() => handleToggleBlock(user.id, user.is_blocked)}
                              disabled={user.role === 'admin'}
                              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${user.role === 'admin' ? 'opacity-50 cursor-not-allowed bg-gray-50 text-gray-400 border-gray-200' : user.is_blocked ? 'bg-green-50 text-green-600 border-green-200 hover:bg-green-600 hover:text-white' : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-600 hover:text-white'}`}
                          >
                              <i className={`fas ${user.is_blocked ? 'fa-unlock' : 'fa-ban'}`}></i>
                              {user.is_blocked ? 'Unblock' : 'Block'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-gray-100">
              {users.map(user => (
                <div key={user.id} className={`p-4 flex flex-col gap-3 ${user.is_blocked ? 'bg-gray-50/50' : ''}`}>
                   <div className="flex items-center gap-4">
                       <div className={`relative w-12 h-12 rounded-xl text-white flex items-center justify-center font-black text-lg shrink-0 shadow-md ${user.is_blocked ? 'bg-gray-400 opacity-50' : user.role === 'admin' ? 'bg-gradient-to-br from-rose-500 to-orange-500' : 'bg-gradient-to-br from-indigo-500 to-blue-500'}`}>
                          {user.name.charAt(0).toUpperCase()}
                       </div>
                       <div className="min-w-0 flex-grow">
                          <p className={`font-bold text-sm truncate ${user.is_blocked ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{user.name}</p>
                          <p className={`text-[10px] font-medium truncate mt-0.5 ${user.is_blocked ? 'text-gray-400' : 'text-gray-500'}`}>{user.email}</p>
                       </div>
                   </div>
                   <button 
                        onClick={() => handleToggleBlock(user.id, user.is_blocked)}
                        disabled={user.role === 'admin'}
                        className={`w-full py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border flex items-center justify-center gap-2 transition-all ${user.role === 'admin' ? 'hidden' : user.is_blocked ? 'bg-green-50 text-green-600 border-green-200' : 'bg-red-50 text-red-600 border-red-200'}`}
                   >
                        <i className={`fas ${user.is_blocked ? 'fa-unlock' : 'fa-ban'}`}></i>
                        {user.is_blocked ? 'Unblock Account' : 'Block Account'}
                   </button>

                   {user.delivery_boy_status === 'pending' && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => handleApproveDelivery(user.id)}
                        className="w-full py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border flex items-center justify-center gap-2 transition-all bg-emerald-50 text-emerald-600 border-emerald-200"
                      >
                        <i className="fas fa-check"></i>
                        Approve
                      </button>
                      <button
                        onClick={() => handleRejectDelivery(user.id)}
                        className="w-full py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border flex items-center justify-center gap-2 transition-all bg-amber-50 text-amber-700 border-amber-200"
                      >
                        <i className="fas fa-xmark"></i>
                        Reject
                      </button>
                    </div>
                   )}
                </div>
              ))}
            </div>

            {/* Pagination Logic */}
            {totalPages > 1 && (
               <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 pb-8 pt-8 border-t border-gray-100 bg-white">
                 <button onClick={() => updateParams({ p: String(Math.max(1, currentPage - 1)) })} disabled={currentPage === 1} className="flex items-center gap-1 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-white border border-gray-200 text-[#2874f0] font-black text-[10px] md:text-[11px] uppercase shadow-sm disabled:opacity-30 active:scale-95 transition-all">
                   <i className="fas fa-chevron-left"></i> <span className="hidden sm:inline">Prev</span>
                 </button>
                 <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-2">
                   {paginationRange.map((page, idx) => (
                     <React.Fragment key={idx}>
                       {page === '...' ? (
                         <span className="px-1 md:px-2 text-gray-400 font-black text-xs">...</span>
                       ) : (
                         <button onClick={() => updateParams({ p: String(page) })} className={`px-3 py-2 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl font-black text-xs sm:text-sm transition-all active:scale-90 ${currentPage === page ? 'bg-[#2874f0] text-white shadow-lg shadow-blue-500/20' : 'bg-white border border-gray-100 text-gray-600 hover:border-blue-300 hover:text-blue-600'}`}>
                           {page === totalPages && paginationRange[paginationRange.length - 2] === '...' ? `Last Page (${page})` : page}
                         </button>
                       )}
                     </React.Fragment>
                   ))}
                 </div>
                 <button onClick={() => updateParams({ p: String(Math.min(totalPages, currentPage + 1)) })} disabled={currentPage === totalPages} className="flex items-center gap-1 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-white border border-gray-200 text-[#2874f0] font-black text-[10px] md:text-[11px] uppercase shadow-sm disabled:opacity-30 active:scale-95 transition-all">
                   <span className="hidden sm:inline">Next</span> <i className="fas fa-chevron-right"></i>
                 </button>
               </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
