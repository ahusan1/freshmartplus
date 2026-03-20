import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const AdminSellerTransactions: React.FC = () => {
  const { sellerId } = useParams();
  const navigate = useNavigate();
  const [seller, setSeller] = useState<any>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState('all');
  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  const [stats, setStats] = useState({ balance: 0, totalCredit: 0, totalDebit: 0, pending: 0 });
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [manualTxForm, setManualTxForm] = useState({ type: 'credit', amount: 0, reason: '', title: '' });

  useEffect(() => {
    if (sellerId) fetchData();
  }, [sellerId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [sellerRes, txRes] = await Promise.all([
        robustFetch(supabase.from('users').select('*').eq('id', sellerId).single()),
        robustFetch(supabase.from('wallet_transactions').select('*').eq('seller_id', sellerId).order('created_at', {ascending: false}))
      ]);
      setSeller(sellerRes.data);
      setTransactions(txRes.data || []);

      const txData = (txRes.data || []) as any[];
      const totalCredit = txData.filter((t: any) => t.type === 'credit').reduce((sum: number, t: any) => sum + (t.amount || 0), 0);
      const totalDebit = txData.filter((t: any) => t.type === 'debit').reduce((sum: number, t: any) => sum + (t.amount || 0), 0);
      const pending = txData.filter((t: any) => t.status === 'pending').reduce((sum: number, t: any) => sum + (t.amount || 0), 0);

      setStats({
        balance: (sellerRes.data as any)?.wallet_balance || 0,
        totalCredit,
        totalDebit,
        pending
      });
    } catch (err) {
      toast.error('Failed to load data');
      navigate('/admin/sellers');
    }
    setLoading(false);
  };

  const addManualTransaction = async () => {
    if (!manualTxForm.amount || !manualTxForm.title) {
      toast.error('Fill all fields');
      return;
    }
    try {
      const { error: txError } = await supabase.from('wallet_transactions').insert([{
        seller_id: sellerId,
        type: manualTxForm.type,
        amount: manualTxForm.amount,
        title: manualTxForm.title,
        reason: manualTxForm.reason,
        status: 'completed',
        admin_note: 'Manual entry by admin'
      }]);
      if (txError) throw txError;

      const newBalance = manualTxForm.type === 'credit' 
        ? (seller.wallet_balance || 0) + manualTxForm.amount
        : (seller.wallet_balance || 0) - manualTxForm.amount;

      const { error: updateError } = await supabase.from('users').update({ wallet_balance: newBalance }).eq('id', sellerId);
      if (updateError) throw updateError;

      toast.success('Transaction added!');
      setManualTxForm({ type: 'credit', amount: 0, reason: '', title: '' });
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const getFilteredTransactions = () => {
    let filtered = transactions;
    if (filterType !== 'all') filtered = filtered.filter(t => t.type === filterType);
    if (dateRange.from) filtered = filtered.filter(t => new Date(t.created_at) >= new Date(dateRange.from));
    if (dateRange.to) filtered = filtered.filter(t => new Date(t.created_at) <= new Date(dateRange.to));
    return filtered;
  };

  const filteredTransactions = getFilteredTransactions();

  const typeColors: any = {
    credit: 'bg-emerald-100 text-emerald-700',
    debit: 'bg-red-100 text-red-700',
    refund: 'bg-blue-100 text-blue-700',
  };

  const statusColors: any = {
    completed: 'bg-emerald-50 text-emerald-700',
    pending: 'bg-yellow-50 text-yellow-700',
    failed: 'bg-red-50 text-red-700',
  };

  if (loading) return <div className="py-32 flex justify-center"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
        <div>
          <h1 className="text-3xl font-black text-gray-900"><i className="fas fa-exchange-alt mr-2"></i>Wallet & Transactions</h1>
          <p className="text-gray-500 mt-1">{seller?.store_name}</p>
        </div>
        <button onClick={() => navigate(-1)} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg font-black text-[10px] uppercase hover:bg-gray-200">
          <i className="fas fa-arrow-left mr-2"></i>Back
        </button>
      </div>

      {/* Wallet Balance Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-2xl border border-blue-200 p-6 shadow-sm">
          <i className="fas fa-wallet text-3xl text-blue-600 mb-3"></i>
          <p className="text-sm text-gray-600 mb-1 font-bold">Current Balance</p>
          <p className="text-4xl font-black text-blue-700">₹{stats.balance.toLocaleString(undefined, {minimumFractionDigits: 2})}</p>
        </div>
        <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 rounded-2xl border border-emerald-200 p-6 shadow-sm">
          <i className="fas fa-arrow-down-to-bracket text-3xl text-emerald-600 mb-3"></i>
          <p className="text-sm text-gray-600 mb-1 font-bold">Total Credits</p>
          <p className="text-3xl font-black text-emerald-700">₹{stats.totalCredit.toLocaleString()}</p>
        </div>
        <div className="bg-gradient-to-br from-red-50 to-red-100 rounded-2xl border border-red-200 p-6 shadow-sm">
          <i className="fas fa-arrow-up-from-bracket text-3xl text-red-600 mb-3"></i>
          <p className="text-sm text-gray-600 mb-1 font-bold">Total Debits</p>
          <p className="text-3xl font-black text-red-700">₹{stats.totalDebit.toLocaleString()}</p>
        </div>
        <div className="bg-gradient-to-br from-orange-50 to-orange-100 rounded-2xl border border-orange-200 p-6 shadow-sm">
          <i className="fas fa-hourglass-half text-3xl text-orange-600 mb-3"></i>
          <p className="text-sm text-gray-600 mb-1 font-bold">Pending</p>
          <p className="text-3xl font-black text-orange-700">₹{stats.pending.toLocaleString()}</p>
        </div>
      </div>

      {/* Add Manual Transaction */}
      <div className="bg-gradient-to-r from-blue-50 to-purple-50 rounded-2xl border border-blue-200 p-6 shadow-sm">
        <h3 className="text-lg font-black text-gray-900 mb-4"><i className="fas fa-plus-circle mr-2 text-[#2874f0]"></i>Add Manual Transaction</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-4">
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-1">Type</label>
            <select 
              value={manualTxForm.type}
              onChange={e => setManualTxForm({...manualTxForm, type: e.target.value})}
              className="w-full px-3 py-2 border border-blue-300 rounded-lg bg-white"
            >
              <option value="credit">Credit (+)</option>
              <option value="debit">Debit (-)</option>
              <option value="refund">Refund</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-1">Amount</label>
            <input 
              type="number"
              value={manualTxForm.amount}
              onChange={e => setManualTxForm({...manualTxForm, amount: Number(e.target.value)})}
              className="w-full px-3 py-2 border border-blue-300 rounded-lg bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-1">Title</label>
            <input 
              type="text"
              value={manualTxForm.title}
              onChange={e => setManualTxForm({...manualTxForm, title: e.target.value})}
              placeholder="Transaction name"
              className="w-full px-3 py-2 border border-blue-300 rounded-lg bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-1">Reason</label>
            <input 
              type="text"
              value={manualTxForm.reason}
              onChange={e => setManualTxForm({...manualTxForm, reason: e.target.value})}
              placeholder="Optional"
              className="w-full px-3 py-2 border border-blue-300 rounded-lg bg-white"
            />
          </div>
          <div className="flex items-end">
            <button onClick={addManualTransaction} className="w-full py-2 px-4 bg-[#2874f0] text-white rounded-lg font-black text-[10px] uppercase hover:bg-blue-700 transition">
              <i className="fas fa-check mr-1"></i>Add
            </button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">Filter Type</label>
            <select 
              value={filterType}
              onChange={e => setFilterType(e.target.value)}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            >
              <option value="all">All Transactions</option>
              <option value="credit">Credits Only</option>
              <option value="debit">Debits Only</option>
              <option value="refund">Refunds Only</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">From Date</label>
            <input 
              type="date"
              value={dateRange.from}
              onChange={e => setDateRange({...dateRange, from: e.target.value})}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">To Date</label>
            <input 
              type="date"
              value={dateRange.to}
              onChange={e => setDateRange({...dateRange, to: e.target.value})}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            />
          </div>
        </div>
      </div>

      {/* Transactions List */}
      <div className="space-y-3">
        {filteredTransactions.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
            <i className="fas fa-receipt text-4xl text-gray-300 mb-3 block"></i>
            <p className="text-gray-400 font-medium">No transactions found</p>
          </div>
        ) : (
          filteredTransactions.map((tx) => (
            <div key={tx.id} className="bg-white rounded-2xl border border-gray-200 p-6 hover:shadow-lg transition cursor-pointer" onClick={() => setSelectedTx(tx)}>
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center text-xl ${tx.type === 'credit' ? 'bg-emerald-100 text-emerald-600' : tx.type === 'debit' ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-600'}`}>
                      {tx.type === 'credit' ? '+' : '-'}
                    </div>
                    <div>
                      <h3 className="font-black text-gray-900">{tx.title}</h3>
                      <p className="text-sm text-gray-500">{new Date(tx.created_at).toLocaleString()}</p>
                    </div>
                  </div>
                  {tx.reason && <p className="text-sm text-gray-600 ml-15">{tx.reason}</p>}
                </div>
                <div className="text-right">
                  <p className={`text-2xl font-black ${tx.type === 'credit' ? 'text-emerald-600' : 'text-red-600'}`}>
                    {tx.type === 'credit' ? '+' : '-'}₹{tx.amount.toLocaleString(undefined, {minimumFractionDigits: 2})}
                  </p>
                  <span className={`text-[8px] font-black px-2 py-1 rounded-full inline-block mt-2 ${statusColors[tx.status] || 'bg-gray-50'}`}>
                    {tx.status?.toUpperCase()}
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Transaction Details Modal */}
      {selectedTx && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-xl">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between sticky top-0 bg-white">
              <h2 className="text-2xl font-black text-gray-900">{selectedTx.title}</h2>
              <button onClick={() => setSelectedTx(null)} className="text-gray-500 hover:text-gray-700"><i className="fas fa-times text-2xl"></i></button>
            </div>
            <div className="p-6 space-y-6">
              <div className="p-6 bg-gradient-to-r from-blue-50 to-blue-100 rounded-2xl border border-blue-200">
                <p className="text-sm text-gray-600 font-bold mb-1">Amount</p>
                <p className={`text-4xl font-black ${selectedTx.type === 'credit' ? 'text-emerald-600' : 'text-red-600'}`}>
                  {selectedTx.type === 'credit' ? '+' : '-'}₹{selectedTx.amount.toLocaleString(undefined, {minimumFractionDigits: 2})}
                </p>
              </div>

              <div className="space-y-3 p-4 bg-gray-50 rounded-lg">
                <div className="flex justify-between">
                  <span className="font-bold text-gray-700">Type:</span>
                  <span className={`px-3 py-1 rounded-full text-xs font-black ${typeColors[selectedTx.type]}`}>{selectedTx.type}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-gray-700">Status:</span>
                  <span className={`px-3 py-1 rounded-full text-xs font-black ${statusColors[selectedTx.status]}`}>{selectedTx.status}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-gray-700">Date:</span>
                  <span>{new Date(selectedTx.created_at).toLocaleString()}</span>
                </div>
                {selectedTx.reason && (
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-700">Reason:</span>
                    <span>{selectedTx.reason}</span>
                  </div>
                )}
                {selectedTx.admin_note && (
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-700">Admin Note:</span>
                    <span>{selectedTx.admin_note}</span>
                  </div>
                )}
              </div>

              <button onClick={() => setSelectedTx(null)} className="w-full py-3 px-4 bg-[#2874f0] text-white rounded-lg font-black text-[10px] uppercase hover:bg-blue-700">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
