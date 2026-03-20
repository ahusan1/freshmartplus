import React, { useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { AuthContext } from '../../App.tsx';

type WalletLog = {
  id: string;
  seller_id: string;
  amount: number;
  type: 'credit' | 'debit' | 'freeze' | 'unfreeze';
  reason: string;
  razorpay_payment_id?: string;
  admin_id: string;
  created_at: string;
};

type LedgerItem = {
  id: string;
  type: 'credit' | 'debit';
  amount: number;
  date: string;
  status: string;
  description: string;
  payout_details?: string;
  payment_ref?: string;
  reason?: string;
  original_id?: string;
  razorpay_payment_id?: string;
};

export const AdminWallet: React.FC = () => {
  const { user } = useContext(AuthContext);
  const [sellers, setSellers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSeller, setSelectedSeller] = useState<any>(null);
  const [logs, setLogs] = useState<WalletLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [ledgerItems, setLedgerItems] = useState<LedgerItem[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'credit' | 'debit'>('all');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [type, setType] = useState<'credit' | 'debit'>('credit');
  const [processing, setProcessing] = useState(false);
  const [freezeUpdating, setFreezeUpdating] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'frozen'>('all');

  const fetchSellers = async () => {
    setLoading(true);
    const { data, error } = await robustFetch<any[]>(
      supabase
        .from('users')
        .select('id, name, store_name, email, wallet_balance, seller_status, wallet_frozen, wallet_freeze_reason')
        .in('seller_status', ['approved', 'disabled'])
        .order('store_name', { ascending: true })
    );
    if (error) {
      toast.error(error.message || 'Failed to load sellers.');
    }
    setSellers(data || []);
    setLoading(false);
  };

  const fetchLogs = async (sellerId: string) => {
    setLogsLoading(true);
    const { data, error } = await robustFetch<WalletLog[]>(
      supabase
        .from('admin_wallet_logs')
        .select('id, seller_id, amount, type, reason, razorpay_payment_id, admin_id, created_at')
        .eq('seller_id', sellerId)
        .order('created_at', { ascending: false })
    );
    if (error) {
      setLogs([]);
    } else {
      setLogs(data || []);
    }
    setLogsLoading(false);
  };

  useEffect(() => { fetchSellers(); }, []);

  useEffect(() => {
    if (selectedSeller?.id) {
      fetchLogs(selectedSeller.id);
      fetchLedger(selectedSeller.id);
    }
  }, [selectedSeller?.id]);

  const fetchLedger = async (sellerId: string) => {
    setLedgerLoading(true);
    try {
      const { data: wData } = await robustFetch<any[]>(
        supabase.from('withdrawals').select('*').eq('seller_id', sellerId)
      );
      const { data: logData } = await robustFetch<any[]>(
        supabase
          .from('admin_wallet_logs')
          .select('id, seller_id, amount, type, reason, razorpay_payment_id, admin_id, created_at')
          .eq('seller_id', sellerId)
          .order('created_at', { ascending: false })
      );
      const { data: myProducts } = await robustFetch<any[]>(
        supabase.from('products').select('id, title').eq('seller_id', sellerId)
      );

      let ordersData: any[] = [];
      if (myProducts && myProducts.length > 0) {
        const productIds = myProducts.map((p) => p.id);
        const { data: oData } = await robustFetch<any[]>(
          supabase
            .from('orders')
            .select('*, product:products(title)')
            .in('product_id', productIds)
            .eq('status', 'paid')
        );
        if (oData) ordersData = oData;
      }

      const combined: LedgerItem[] = [];

      if (wData) {
        wData.forEach((w) => {
          combined.push({
            id: w.id,
            original_id: w.id,
            type: 'debit',
            amount: Number(w.amount),
            date: w.created_at,
            status: w.status,
            description: `Withdrawal via ${w.payout_method?.toUpperCase() || 'Bank'}`,
            payout_details: w.payout_details,
            payment_ref: w.payment_ref,
            reason: w.reason
          });
        });
      }

      if (ordersData) {
        ordersData.forEach((o) => {
          const title = Array.isArray(o.product) ? o.product[0]?.title : o.product?.title;
          const paid = Number(o.final_price || o.unit_price || 0);
          const earnings = Number(o.seller_earnings || paid * 0.8);
          combined.push({
            id: o.id,
            type: 'credit',
            amount: earnings,
            date: o.created_at,
            status: o.payout_status || 'completed',
            description: `Sale: ${title || 'Product'}`
          });
        });
      }

      if (logData) {
        logData.forEach((log) => {
          const logType = log.type === 'credit' ? 'credit' : 'debit';
          const fallbackReason = log.type === 'freeze'
            ? 'Wallet frozen by admin'
            : log.type === 'unfreeze'
              ? 'Wallet unfrozen by admin'
              : 'Wallet update';

          combined.push({
            id: log.id,
            type: logType,
            amount: Number(log.amount || 0),
            date: log.created_at,
            status: 'completed',
            description: log.reason || fallbackReason,
            razorpay_payment_id: log.razorpay_payment_id
          });
        });
      }

      combined.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setLedgerItems(combined);
    } catch (err) {
      setLedgerItems([]);
    } finally {
      setLedgerLoading(false);
    }
  };

  const filteredSellers = useMemo(() => {
    const q = searchQuery.toLowerCase();
    let filtered = sellers.filter((s) => {
      const store = s.store_name?.toLowerCase() || '';
      const name = s.name?.toLowerCase() || '';
      const email = s.email?.toLowerCase() || '';
      return store.includes(q) || name.includes(q) || email.includes(q);
    });

    // Apply status filter
    if (statusFilter === 'frozen') {
      filtered = filtered.filter(s => s.wallet_frozen);
    } else if (statusFilter === 'active') {
      filtered = filtered.filter(s => !s.wallet_frozen);
    }

    return filtered;
  }, [sellers, searchQuery, statusFilter]);

  // Analytics calculations
  const analytics = useMemo(() => {
    const totalSellers = sellers.length;
    const totalBalance = sellers.reduce((sum, s) => sum + Number(s.wallet_balance || 0), 0);
    const frozenWallets = sellers.filter(s => s.wallet_frozen).length;
    const frozenBalance = sellers.filter(s => s.wallet_frozen).reduce((sum, s) => sum + Number(s.wallet_balance || 0), 0);
    const activeWallets = totalSellers - frozenWallets;
    const averageBalance = totalSellers > 0 ? totalBalance / totalSellers : 0;
    const highestBalance = sellers.length > 0 ? Math.max(...sellers.map(s => Number(s.wallet_balance || 0))) : 0;
    
    return {
      totalSellers,
      totalBalance,
      frozenWallets,
      frozenBalance,
      activeWallets,
      averageBalance,
      highestBalance
    };
  }, [sellers]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeller?.id) return toast.error('Select a seller first.');
    const amt = Number(amount);
    if (!amt || amt <= 0) return toast.error('Enter a valid amount.');
    if (!reason.trim()) return toast.error('Reason is required.');

    const currentBal = Number(selectedSeller.wallet_balance || 0);
    const delta = type === 'credit' ? amt : -amt;
    const nextBal = currentBal + delta;
    if (nextBal < 0) return toast.error('Debit exceeds current wallet balance.');
    if (selectedSeller.wallet_frozen) return toast.error('Wallet is frozen. Unfreeze to adjust balance.');

    setProcessing(true);
    try {
      const { error: updateError } = await supabase
        .from('users')
        .update({ wallet_balance: nextBal })
        .eq('id', selectedSeller.id);
      if (updateError) throw updateError;

      const { error: logError } = await supabase.from('admin_wallet_logs').insert({
        seller_id: selectedSeller.id,
        amount: amt,
        type,
        reason: reason.trim(),
        admin_id: user?.id || null
      });
      if (logError) throw logError;

      toast.success('Wallet updated.');
      const updated = sellers.map((s) => s.id === selectedSeller.id ? { ...s, wallet_balance: nextBal } : s);
      setSellers(updated);
      setSelectedSeller({ ...selectedSeller, wallet_balance: nextBal });
      setAmount('');
      setReason('');
      fetchLogs(selectedSeller.id);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update wallet.');
    } finally {
      setProcessing(false);
    }
  };

  const handleToggleFreeze = async () => {
    if (!selectedSeller?.id) return;
    if (freezeUpdating) return;
    
    const nextFrozen = !selectedSeller.wallet_frozen;
    const action = nextFrozen ? 'freeze' : 'unfreeze';
    const freezeReason = window.prompt(
      `Enter reason to ${action} this wallet (Required for audit):`,
      ''
    );
    
    if (!freezeReason || !freezeReason.trim()) {
      toast.error('Reason is required for freeze/unfreeze action.');
      return;
    }
    
    setFreezeUpdating(true);
    try {
      const { error } = await supabase
        .from('users')
        .update({ 
          wallet_frozen: nextFrozen,
          wallet_freeze_reason: nextFrozen ? freezeReason.trim() : null
        })
        .eq('id', selectedSeller.id);
      if (error) throw error;
      
      // Log freeze/unfreeze action
      const { error: logError } = await supabase.from('admin_wallet_logs').insert({
        seller_id: selectedSeller.id,
        amount: 0,
        type: action as 'freeze' | 'unfreeze',
        reason: freezeReason.trim(),
        admin_id: user?.id || null
      });
      if (logError) console.warn('Failed to log freeze action:', logError);
      
      const updated = sellers.map((s) => 
        s.id === selectedSeller.id 
          ? { ...s, wallet_frozen: nextFrozen, wallet_freeze_reason: nextFrozen ? freezeReason.trim() : null } 
          : s
      );
      setSellers(updated);
      setSelectedSeller({ ...selectedSeller, wallet_frozen: nextFrozen, wallet_freeze_reason: nextFrozen ? freezeReason.trim() : null });
      toast.success(nextFrozen ? 'Wallet frozen.' : 'Wallet unfrozen.');
      fetchLogs(selectedSeller.id);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update wallet freeze.');
    } finally {
      setFreezeUpdating(false);
    }
  };

  const handleDownloadLedgerCSV = () => {
    if (!selectedSeller || ledgerItems.length === 0) {
      toast.error('No ledger data to download.');
      return;
    }

    const filteredData = ledgerItems.filter((t) => ledgerFilter === 'all' || t.type === ledgerFilter);
    
    // CSV Headers
    const headers = ['Date', 'Type', 'Description', 'Amount', 'Status', 'Details'];
    
    // CSV Rows
    const rows = filteredData.map((item) => {
      const date = new Date(item.date).toLocaleString();
      const type = item.type.toUpperCase();
      const description = item.description.replace(/,/g, ';'); // Escape commas
      const amount = Number(item.amount).toFixed(2);
      const status = item.status;
      const details = [
        item.payout_details,
        item.payment_ref ? `Ref: ${item.payment_ref}` : '',
        item.razorpay_payment_id ? `Payment ID: ${item.razorpay_payment_id}` : '',
        item.reason ? `Reason: ${item.reason}` : ''
      ].filter(Boolean).join(' | ').replace(/,/g, ';');
      
      return [date, type, description, amount, status, details];
    });
    
    // Construct CSV content
    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.join(','))
    ].join('\n');
    
    // Create download
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `ledger_${selectedSeller.store_name || selectedSeller.name}_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    toast.success('Ledger downloaded as CSV.');
  };

  if (loading) return <div className="py-32 flex justify-center"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 pt-4 md:pt-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-8 gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight italic">Wallet Control</h1>
          <p className="text-[10px] md:text-xs text-gray-500 font-bold uppercase tracking-widest mt-1">Adjust seller balances with audit logs</p>
        </div>
        <button onClick={fetchSellers} className="flex items-center gap-2 bg-white text-gray-600 px-4 py-2 rounded-xl text-xs font-bold shadow-sm border border-gray-100 hover:text-[#2874f0] transition-colors">
          <i className="fas fa-sync-alt"></i> Refresh
        </button>
      </div>

      {/* Analytics Dashboard */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-2xl p-5 text-white shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <i className="fas fa-users text-2xl opacity-80"></i>
            <span className="text-[9px] font-black uppercase tracking-widest opacity-90">Total</span>
          </div>
          <p className="text-3xl font-black mb-1">{analytics.totalSellers}</p>
          <p className="text-[10px] font-bold uppercase tracking-wide opacity-90">Sellers</p>
        </div>

        <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-2xl p-5 text-white shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <i className="fas fa-wallet text-2xl opacity-80"></i>
            <span className="text-[9px] font-black uppercase tracking-widest opacity-90">Total</span>
          </div>
          <p className="text-2xl font-black mb-1">₹{analytics.totalBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p>
          <p className="text-[10px] font-bold uppercase tracking-wide opacity-90">Balance Pool</p>
        </div>

        <div className="bg-gradient-to-br from-orange-500 to-orange-600 rounded-2xl p-5 text-white shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <i className="fas fa-lock text-2xl opacity-80"></i>
            <span className="text-[9px] font-black uppercase tracking-widest opacity-90">Frozen</span>
          </div>
          <p className="text-3xl font-black mb-1">{analytics.frozenWallets}</p>
          <p className="text-[10px] font-bold uppercase tracking-wide opacity-90">Wallets (₹{analytics.frozenBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })})</p>
        </div>

        <div className="bg-gradient-to-br from-purple-500 to-purple-600 rounded-2xl p-5 text-white shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <i className="fas fa-chart-line text-2xl opacity-80"></i>
            <span className="text-[9px] font-black uppercase tracking-widest opacity-90">Average</span>
          </div>
          <p className="text-2xl font-black mb-1">₹{analytics.averageBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p>
          <p className="text-[10px] font-bold uppercase tracking-wide opacity-90">Per Seller</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-6">
        <div className="bg-white rounded-[2rem] border border-gray-100 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-gray-100">
            <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Find Seller</label>
            <div className="relative mt-2">
              <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-gray-400"></i>
              <input
                type="text"
                placeholder="Search by store, name, email"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 pl-10 pr-4 py-3 rounded-xl text-sm font-bold outline-none focus:border-[#2874f0] focus:ring-2 focus:ring-blue-50 transition-all"
              />
            </div>
            
            {/* Status Filter */}
            <div className="flex bg-gray-100 p-1 rounded-xl mt-3">
              <button 
                onClick={() => setStatusFilter('all')} 
                className={`flex-1 py-2 rounded-lg text-[10px] font-bold transition-all ${statusFilter === 'all' ? 'bg-white text-gray-900 shadow' : 'text-gray-500'}`}
              >
                All
              </button>
              <button 
                onClick={() => setStatusFilter('active')} 
                className={`flex-1 py-2 rounded-lg text-[10px] font-bold transition-all ${statusFilter === 'active' ? 'bg-white text-emerald-600 shadow' : 'text-gray-500'}`}
              >
                Active
              </button>
              <button 
                onClick={() => setStatusFilter('frozen')} 
                className={`flex-1 py-2 rounded-lg text-[10px] font-bold transition-all ${statusFilter === 'frozen' ? 'bg-white text-orange-600 shadow' : 'text-gray-500'}`}
              >
                Frozen
              </button>
            </div>
            
            <div className="mt-3 p-3 bg-blue-50/50 rounded-xl">
              <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Filtered</p>
              <p className="text-2xl font-black text-gray-900 mt-1">{filteredSellers.length}</p>
            </div>
          </div>
          <div className="max-h-[520px] overflow-y-auto custom-scrollbar divide-y divide-gray-100">
            {filteredSellers.length === 0 && (
              <div className="p-8 text-center text-gray-400 text-xs font-bold">
                <i className="fas fa-inbox text-3xl mb-3 opacity-50"></i>
                <p>No sellers found.</p>
              </div>
            )}
            {filteredSellers.map((seller) => {
              const isSelected = selectedSeller?.id === seller.id;
              const balance = Number(seller.wallet_balance || 0);
              return (
                <button
                  key={seller.id}
                  onClick={() => setSelectedSeller(seller)}
                  className={`w-full text-left p-4 hover:bg-gray-50 transition-all ${isSelected ? 'bg-blue-50/70 border-l-4 border-blue-500' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <p className="font-black text-gray-900 text-sm truncate">{seller.store_name || 'Unnamed Store'}</p>
                        {seller.wallet_frozen && (
                          <i className="fas fa-lock text-[10px] text-orange-600"></i>
                        )}
                      </div>
                      <p className="text-[10px] font-bold text-gray-500 truncate">{seller.name}</p>
                      <p className="text-[9px] text-gray-400 truncate">{seller.email}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className={`text-sm font-black block ${balance > 1000 ? 'text-emerald-600' : balance > 0 ? 'text-gray-900' : 'text-gray-400'}`}>
                        ₹{balance.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                      </span>
                      {seller.wallet_frozen && (
                        <span className="inline-block mt-1 text-[9px] font-black uppercase px-2 py-0.5 rounded bg-orange-100 text-orange-700">
                          Frozen
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-6">
          {/* Selected Seller Info Card */}
          {selectedSeller && (
            <div className="bg-gradient-to-br from-gray-900 to-gray-800 rounded-[2rem] border border-gray-700 shadow-xl p-6 text-white">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest opacity-60 mb-2">Selected Seller</p>
                  <h3 className="text-2xl font-black mb-1">{selectedSeller.store_name || 'Unnamed Store'}</h3>
                  <p className="text-sm opacity-80">{selectedSeller.name} • {selectedSeller.email}</p>
                </div>
                {selectedSeller.wallet_frozen && (
                  <div className="flex items-center gap-2 bg-orange-500/20 px-3 py-2 rounded-xl border border-orange-500/30">
                    <i className="fas fa-lock text-orange-400"></i>
                    <span className="text-[10px] font-black uppercase tracking-widest text-orange-400">Frozen</span>
                  </div>
                )}
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white/10 backdrop-blur rounded-xl p-4 border border-white/10">
                  <p className="text-[9px] font-black uppercase tracking-widest opacity-60 mb-2">Current Balance</p>
                  <p className="text-3xl font-black">₹{Number(selectedSeller.wallet_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                </div>
                <div className="bg-white/10 backdrop-blur rounded-xl p-4 border border-white/10">
                  <p className="text-[9px] font-black uppercase tracking-widest opacity-60 mb-2">Wallet Status</p>
                  <p className="text-2xl font-black">{selectedSeller.wallet_frozen ? '🔒 Frozen' : '✓ Active'}</p>
                </div>
              </div>
              
              {selectedSeller.wallet_frozen && selectedSeller.wallet_freeze_reason && (
                <div className="mt-4 bg-orange-500/20 backdrop-blur rounded-xl p-4 border border-orange-500/30">
                  <p className="text-[9px] font-black uppercase tracking-widest opacity-60 mb-2">Freeze Reason</p>
                  <p className="text-sm font-bold text-orange-200">{selectedSeller.wallet_freeze_reason}</p>
                </div>
              )}
            </div>
          )}

          <div className="bg-white rounded-[2rem] border border-gray-100 shadow-sm p-6">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-lg font-black text-gray-900 flex items-center gap-2">
                  <i className="fas fa-sliders-h text-[#2874f0]"></i>
                  Balance Adjustment
                </h2>
                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mt-1">Credit or debit with audit log</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleToggleFreeze}
                  disabled={freezeUpdating || !selectedSeller}
                  className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                    selectedSeller?.wallet_frozen 
                      ? 'bg-emerald-50 text-emerald-600 border-emerald-200 hover:bg-emerald-500 hover:text-white hover:border-emerald-500' 
                      : 'bg-orange-50 text-orange-600 border-orange-200 hover:bg-orange-500 hover:text-white hover:border-orange-500'
                  }`}
                >
                  {freezeUpdating ? (
                    <><i className="fas fa-circle-notch fa-spin mr-2"></i>Processing...</>
                  ) : (
                    <>{selectedSeller?.wallet_frozen ? <><i className="fas fa-lock-open mr-2"></i>Unfreeze</> : <><i className="fas fa-lock mr-2"></i>Freeze</>}</>
                  )}
                </button>
              </div>
            </div>

            {!selectedSeller && (
              <div className="py-12 text-center">
                <i className="fas fa-hand-pointer text-4xl text-gray-200 mb-3"></i>
                <p className="text-sm font-bold text-gray-400">Select a seller from the list to manage their wallet</p>
              </div>
            )}
            {!selectedSeller && (
              <div className="py-12 text-center">
                <i className="fas fa-hand-pointer text-4xl text-gray-200 mb-3"></i>
                <p className="text-sm font-bold text-gray-400">Select a seller from the list to manage their wallet</p>
              </div>
            )}

            {selectedSeller && (
              <>
                {selectedSeller.wallet_frozen && (
                  <div className="mb-5 p-4 rounded-xl bg-orange-50 border border-orange-100 text-orange-700 text-xs font-bold flex items-center gap-3">
                    <i className="fas fa-exclamation-triangle text-lg"></i>
                    <span>Wallet is frozen. Unfreeze to allow balance changes.</span>
                  </div>
                )}

                <form onSubmit={handleAdjust} className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="md:col-span-1">
                    <label className="block text-[9px] font-black text-gray-500 uppercase mb-2 ml-1">Type</label>
                    <select
                      value={type}
                      onChange={(e) => setType(e.target.value as 'credit' | 'debit')}
                      className="w-full p-3 bg-gray-50 rounded-xl text-xs font-bold border border-gray-200 focus:border-[#2874f0] focus:ring-2 focus:ring-blue-50 outline-none transition-all"
                    >
                      <option value="credit">💰 Credit</option>
                      <option value="debit">📤 Debit</option>
                    </select>
                  </div>
                  <div className="md:col-span-1">
                    <label className="block text-[9px] font-black text-gray-500 uppercase mb-2 ml-1">Amount (₹)</label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full p-3 bg-gray-50 rounded-xl text-xs font-bold border border-gray-200 focus:border-[#2874f0] focus:ring-2 focus:ring-blue-50 outline-none transition-all"
                      placeholder="0.00"
                      required
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[9px] font-black text-gray-500 uppercase mb-2 ml-1">Reason</label>
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="w-full p-3 bg-gray-50 rounded-xl text-xs font-bold border border-gray-200 focus:border-[#2874f0] focus:ring-2 focus:ring-blue-50 outline-none transition-all"
                      placeholder="Enter adjustment reason"
                      required
                    />
                  </div>
                  <div className="md:col-span-4">
                    <button
                      type="submit"
                      disabled={processing}
                      className="w-full py-4 bg-gradient-to-r from-[#2874f0] to-[#1a5abf] text-white rounded-xl font-black text-[11px] uppercase tracking-widest shadow-lg shadow-blue-500/30 hover:shadow-xl hover:shadow-blue-500/40 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
                    >
                      {processing ? (
                        <>
                          <i className="fas fa-circle-notch fa-spin"></i>
                          Processing...
                        </>
                      ) : (
                        <>
                          <i className="fas fa-check-circle"></i>
                          Apply Adjustment
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>

          <div className="bg-white rounded-[2rem] border border-gray-100 shadow-sm p-6">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-sm font-black text-gray-900 flex items-center gap-2">
                  <i className="fas fa-history text-blue-500"></i>
                  Admin Wallet Logs
                </h3>
                <p className="text-[10px] font-bold text-gray-400 mt-1">
                  {selectedSeller ? selectedSeller.store_name || selectedSeller.name : 'No seller selected'}
                </p>
              </div>
              {logs.length > 0 && (
                <span className="text-[10px] font-black text-gray-500 bg-gray-100 px-3 py-1.5 rounded-full">
                  {logs.length} {logs.length === 1 ? 'Entry' : 'Entries'}
                </span>
              )}
            </div>
            {logsLoading && (
              <div className="py-10 text-center text-xs font-bold text-gray-400">
                <i className="fas fa-circle-notch fa-spin text-2xl mb-2"></i>
                <p>Loading logs...</p>
              </div>
            )}
            {!logsLoading && logs.length === 0 && (
              <div className="py-10 text-center text-xs font-bold text-gray-400">
                <i className="fas fa-inbox text-3xl mb-2 opacity-50"></i>
                <p>No admin wallet logs.</p>
              </div>
            )}
            {!logsLoading && logs.length > 0 && (
              <div className="space-y-3 max-h-96 overflow-y-auto custom-scrollbar pr-2">
                {logs.map((log) => (
                  <div key={log.id} className="p-4 rounded-xl border border-gray-100 bg-gradient-to-r from-gray-50 to-white hover:shadow-md transition-shadow">
                    <div className="flex items-start justify-between">
                      <div className="flex items-start gap-3 flex-1">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm flex-shrink-0 ${
                          log.type === 'credit' ? 'bg-emerald-100 text-emerald-600' : 
                          log.type === 'debit' ? 'bg-red-100 text-red-600' : 
                          log.type === 'freeze' ? 'bg-orange-100 text-orange-600' : 
                          'bg-blue-100 text-blue-600'
                        }`}>
                          <i className={`fas ${
                            log.type === 'freeze' ? 'fa-lock' : 
                            log.type === 'unfreeze' ? 'fa-lock-open' : 
                            log.type === 'credit' ? 'fa-plus' : 'fa-minus'
                          }`}></i>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-xs font-black uppercase mb-1 ${
                            log.type === 'credit' ? 'text-emerald-600' : 
                            log.type === 'debit' ? 'text-red-600' : 
                            log.type === 'freeze' ? 'text-orange-600' : 
                            'text-blue-600'
                          }`}>
                            {log.type === 'freeze' || log.type === 'unfreeze' ? log.type : `${log.type} ₹${Number(log.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
                          </p>
                          <p className="text-[10px] font-bold text-gray-500">{new Date(log.created_at).toLocaleString()}</p>
                          {log.reason && (
                            <p className="text-[11px] font-bold text-gray-600 mt-2 bg-white px-2 py-1 rounded border border-gray-100">{log.reason}</p>
                          )}
                        </div>
                      </div>
                      <span className="text-[9px] font-black uppercase tracking-widest text-gray-400 bg-gray-100 px-2 py-1 rounded">
                        {log.admin_id?.slice(0, 8) || 'system'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-[2rem] border border-gray-100 shadow-sm p-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-3">
              <div>
                <h3 className="text-sm font-black text-gray-900">Wallet Ledger</h3>
                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Sales + Withdrawals</p>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <div className="flex bg-gray-100 p-1 rounded-xl">
                  <button onClick={() => setLedgerFilter('all')} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${ledgerFilter === 'all' ? 'bg-white text-gray-900 shadow' : 'text-gray-500'}`}>All</button>
                  <button onClick={() => setLedgerFilter('credit')} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${ledgerFilter === 'credit' ? 'bg-white text-emerald-600 shadow' : 'text-gray-500'}`}>Credits</button>
                  <button onClick={() => setLedgerFilter('debit')} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${ledgerFilter === 'debit' ? 'bg-white text-red-600 shadow' : 'text-gray-500'}`}>Debits</button>
                </div>
                <button
                  onClick={handleDownloadLedgerCSV}
                  disabled={!selectedSeller || ledgerItems.length === 0}
                  className="flex items-center gap-2 px-4 py-2 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-500 hover:text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <i className="fas fa-download"></i> CSV
                </button>
              </div>
            </div>

            {ledgerLoading && (
              <div className="py-10 text-center text-xs font-bold text-gray-400">Loading ledger...</div>
            )}
            {!ledgerLoading && ledgerItems.length === 0 && (
              <div className="py-10 text-center text-xs font-bold text-gray-400">No ledger activity.</div>
            )}
            {!ledgerLoading && ledgerItems.length > 0 && (
              <div className="space-y-3">
                {ledgerItems.filter((t) => ledgerFilter === 'all' || t.type === ledgerFilter).map((t) => (
                  <div key={t.id} className="p-4 rounded-xl border border-gray-100 bg-gray-50/70">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm ${t.type === 'credit' ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                          <i className={`fas ${t.type === 'credit' ? 'fa-arrow-down' : 'fa-arrow-up'}`}></i>
                        </div>
                        <div>
                          <p className="font-bold text-sm text-gray-800 line-clamp-1">{t.description}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <p className="text-[10px] text-gray-500 font-medium">{new Date(t.date).toLocaleString()}</p>
                            <span className="text-gray-300">•</span>
                            <span className="text-[10px] font-mono text-gray-400">ID: {t.id.split('-')[0]}</span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right pl-4">
                        <p className={`font-black text-sm md:text-base ${t.type === 'credit' ? 'text-emerald-600' : 'text-red-600'}`}>
                          {t.type === 'credit' ? '+' : '-'} ₹{Number(t.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </p>
                        <span className={`inline-block mt-1 text-[9px] font-black uppercase px-2 py-0.5 rounded ${
                          t.status === 'completed' || t.status === 'released' ? 'bg-emerald-100/50 text-emerald-700' : t.status === 'pending' ? 'bg-amber-100 text-amber-700' : t.status === 'approved' ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'
                        }`}>
                          {t.status === 'released' ? 'completed' : t.status}
                        </span>
                      </div>
                    </div>

                    {t.type === 'debit' && (
                      <div className="mt-3 pt-3 border-t border-gray-100/80">
                        {t.payout_details && (
                          <p className="text-[11px] font-mono text-gray-600 bg-white p-2 rounded-lg border border-gray-100 mb-2">
                            <strong className="text-gray-400 uppercase tracking-widest text-[9px]">To:</strong> {t.payout_details}
                          </p>
                        )}
                        {t.status === 'completed' && t.payment_ref && (
                          <p className="text-[10px] font-black text-emerald-600 flex items-center gap-1">
                            <i className="fas fa-check-circle"></i> Bank Ref: {t.payment_ref}
                          </p>
                        )}
                        {(t.status === 'rejected' || t.status === 'cancelled') && t.reason && (
                          <p className="text-[10px] font-black text-red-500 flex items-center gap-1">
                            <i className="fas fa-info-circle"></i> Reason: {t.reason}
                          </p>
                        )}
                      </div>
                    )}

                    {t.type === 'credit' && t.razorpay_payment_id && (
                      <div className="mt-3 pt-3 border-t border-gray-100/80">
                        <p className="text-[10px] font-black text-blue-600 flex items-center gap-1">
                          <i className="fas fa-receipt"></i> Payment ID: <span className="font-mono">{t.razorpay_payment_id}</span>
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
