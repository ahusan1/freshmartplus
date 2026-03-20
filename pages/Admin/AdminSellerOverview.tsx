import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const AdminSellerOverview: React.FC = () => {
  const { sellerId } = useParams();
  const navigate = useNavigate();
  const [seller, setSeller] = useState<any>(null);
  const [stats, setStats] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [withdrawalsLoading, setWithdrawalsLoading] = useState(false);
  const [processingWithdrawalId, setProcessingWithdrawalId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [selectedNote, setSelectedNote] = useState('');
  const [notes, setNotes] = useState<any[]>([]);

  useEffect(() => {
    if (sellerId) {
      fetchSellerData();
      fetchWithdrawals();
      fetchStats();
      fetchNotes();
    }
  }, [sellerId]);

  const fetchSellerData = async () => {
    setLoading(true);
    try {
      const { data } = await robustFetch<any>(supabase.from('users').select('*').eq('id', sellerId).single());
      setSeller(data);
    } catch (err) {
      toast.error('Failed to load seller');
      navigate('/admin/sellers');
    }
    setLoading(false);
  };

  const fetchStats = async () => {
    try {
      const [productsRes, ordersRes, adsRes] = await Promise.all([
        robustFetch(supabase.from('products').select('*', {count: 'exact'}).eq('seller_id', sellerId)),
        robustFetch(supabase.from('orders').select('*', {count: 'exact'}).eq('seller_id', sellerId)),
        robustFetch(supabase.from('ads').select('*', {count: 'exact'}).eq('seller_id', sellerId)),
      ]);
      
      setStats({
        products: productsRes.count || 0,
        orders: ordersRes.count || 0,
        ads: adsRes.count || 0,
        revenue: seller?.total_earnings || 0
      });
    } catch (err) {
      console.error('Error fetching stats:', err);
    }
  };

  const fetchWithdrawals = async () => {
    setWithdrawalsLoading(true);
    try {
      const { data } = await robustFetch<any[]>(
        supabase.from('withdrawals').select('*').eq('seller_id', sellerId).order('created_at', {ascending: false}).limit(10)
      );
      setWithdrawals(data || []);
    } catch (err) {
      console.error('Error fetching withdrawals:', err);
    }
    setWithdrawalsLoading(false);
  };

  const fetchNotes = async () => {
    try {
      const { data } = await robustFetch<any[]>(
        supabase.from('admin_notes').select('*').eq('seller_id', sellerId).order('created_at', {ascending: false})
      );
      setNotes(data || []);
    } catch (err) {
      console.error('Error fetching notes:', err);
    }
  };

  const handleToggleFeature = async (field: string, value: boolean) => {
    try {
      const { error } = await supabase.from('users').update({ [field]: value }).eq('id', sellerId);
      if (error) throw error;
      toast.success('Feature updated!');
      setSeller((prev: any) => ({ ...prev, [field]: value }));
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleAdminEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { error } = await supabase.from('users').update({
        store_name: seller.store_name,
        store_logo: seller.store_logo,
        store_description: seller.store_description,
        upi_id: seller.upi_id || null,
        bank_account_no: seller.bank_account_no || null,
        bank_ifsc: seller.bank_ifsc || null,
        bank_name: seller.bank_name || null
      }).eq('id', sellerId);
      if (error) throw error;
      toast.success('Details updated successfully!');
      setEditMode(false);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleAction = async (action: 'disable' | 'enable' | 'suspend' | 'verify') => {
    if (action === 'suspend') {
      const reason = window.prompt('Enter suspension reason:');
      if (!reason) return;
    }
    
    try {
      if (action === 'disable') {
        await supabase.from('users').update({ seller_status: 'disabled', role: 'user' }).eq('id', sellerId);
        toast.success('Account disabled!');
      } else if (action === 'enable') {
        await supabase.from('users').update({ seller_status: 'approved', role: 'seller' }).eq('id', sellerId);
        toast.success('Account enabled!');
      } else if (action === 'suspend') {
        await supabase.from('users').update({ seller_status: 'suspended' }).eq('id', sellerId);
        toast.success('Account suspended!');
      } else if (action === 'verify') {
        await supabase.from('users').update({ is_verified_seller: true }).eq('id', sellerId);
        toast.success('Seller verified!');
      }
      fetchSellerData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleWithdrawalAction = async (w: any, action: 'approve' | 'reject' | 'complete') => {
    if (processingWithdrawalId === w.id) return;
    setProcessingWithdrawalId(w.id);
    try {
      if (action === 'approve') {
        await supabase.from('withdrawals').update({ status: 'approved', approved_at: new Date() }).eq('id', w.id);
        toast.success('Request approved.');
      } else if (action === 'reject') {
        const reason = window.prompt('Enter rejection reason:');
        if (!reason) {
          setProcessingWithdrawalId(null);
          return;
        }
        await supabase.from('withdrawals').update({ status: 'rejected', rejection_reason: reason }).eq('id', w.id);
        const { data: userData } = await supabase.from('users').select('wallet_balance').eq('id', sellerId).single();
        await supabase.from('users').update({ wallet_balance: (userData?.wallet_balance || 0) + w.amount }).eq('id', sellerId);
        toast.success('Request rejected and wallet refunded.');
      } else if (action === 'complete') {
        const ref = window.prompt('Enter payment reference number:');
        if (!ref) {
          setProcessingWithdrawalId(null);
          return;
        }
        await supabase.from('withdrawals').update({ status: 'completed', payment_ref: ref, completed_at: new Date() }).eq('id', w.id);
        toast.success('Payout marked complete!');
      }
      fetchWithdrawals();
      fetchSellerData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setProcessingWithdrawalId(null);
    }
  };

  const addNote = async () => {
    if (!selectedNote.trim()) return;
    try {
      const { error } = await supabase.from('admin_notes').insert([{
        seller_id: sellerId,
        note: selectedNote,
        admin_id: 'current-admin'
      }]);
      if (error) throw error;
      setSelectedNote('');
      fetchNotes();
      toast.success('Note added!');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const deleteNote = async (noteId: string) => {
    try {
      const { error } = await supabase.from('admin_notes').delete().eq('id', noteId);
      if (error) throw error;
      fetchNotes();
      toast.success('Note deleted!');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (loading) return <div className="py-32 flex justify-center"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;
  if (!seller) return <div className="py-32 text-center text-gray-400">Seller not found</div>;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
        <div>
          <div className="flex items-center gap-4 mb-4">
            {seller.store_logo && <img src={seller.store_logo} alt="Logo" className="w-16 h-16 rounded-xl object-cover border border-gray-200" />}
            <div>
              <h1 className="text-3xl font-black text-gray-900">{seller.store_name}</h1>
              <p className="text-gray-500"><i className="fas fa-user mr-2"></i>{seller.full_name || seller.name}</p>
              <div className="flex gap-2 mt-2">
                <span className={`text-xs font-black px-3 py-1 rounded-full ${seller.seller_status === 'approved' ? 'bg-emerald-100 text-emerald-700' : seller.seller_status === 'suspended' ? 'bg-orange-100 text-orange-700' : 'bg-red-100 text-red-700'}`}>
                  {seller.seller_status?.toUpperCase()}
                </span>
                {seller.is_verified_seller && <span className="text-xs font-black px-3 py-1 rounded-full bg-blue-100 text-blue-700">✓ VERIFIED</span>}
              </div>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => navigate('/admin/sellers')} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg font-black text-[10px] uppercase hover:bg-gray-200">
            <i className="fas fa-arrow-left mr-2"></i>Back
          </button>
        </div>
      </div>

      {/* Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-2xl border border-blue-200 p-6 shadow-sm cursor-pointer hover:shadow-md transition" onClick={() => navigate(`/admin/sellers/${sellerId}/products`)}>
          <i className="fas fa-box text-3xl text-blue-600 mb-3"></i>
          <p className="text-sm text-gray-600 mb-1">Total Products</p>
          <p className="text-4xl font-black text-blue-700">{stats.products || 0}</p>
        </div>
        <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 rounded-2xl border border-emerald-200 p-6 shadow-sm cursor-pointer hover:shadow-md transition" onClick={() => navigate(`/admin/sellers/${sellerId}/sales`)}>
          <i className="fas fa-shopping-cart text-3xl text-emerald-600 mb-3"></i>
          <p className="text-sm text-gray-600 mb-1">Total Orders</p>
          <p className="text-4xl font-black text-emerald-700">{stats.orders || 0}</p>
        </div>
        <div className="bg-gradient-to-br from-orange-50 to-orange-100 rounded-2xl border border-orange-200 p-6 shadow-sm cursor-pointer hover:shadow-md transition" onClick={() => navigate(`/admin/sellers/${sellerId}/ads`)}>
          <i className="fas fa-megaphone text-3xl text-orange-600 mb-3"></i>
          <p className="text-sm text-gray-600 mb-1">Active Ads</p>
          <p className="text-4xl font-black text-orange-700">{stats.ads || 0}</p>
        </div>
        <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-2xl border border-purple-200 p-6 shadow-sm">
          <i className="fas fa-wallet text-3xl text-purple-600 mb-3"></i>
          <p className="text-sm text-gray-600 mb-1">Wallet Balance</p>
          <p className="text-2xl font-black text-purple-700">₹{(seller.wallet_balance || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}</p>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column */}
        <div className="lg:col-span-2 space-y-6">
          {/* Admin Controls */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
            <h3 className="text-lg font-black text-gray-900 mb-4"><i className="fas fa-shield-alt mr-2"></i>Admin Controls</h3>
            <div className="grid grid-cols-2 md:grid-cols-2 gap-3">
              <button 
                onClick={() => handleToggleFeature('can_edit_profile', !seller.can_edit_profile)}
                className={`py-3 px-4 rounded-xl font-black text-[10px] uppercase text-white transition-all ${seller.can_edit_profile ? 'bg-red-500 hover:bg-red-600' : 'bg-emerald-500 hover:bg-emerald-600'}`}
              >
                {seller.can_edit_profile ? '🔒 Lock Edit' : '🔓 Unlock Edit'}
              </button>
              <button 
                onClick={() => handleToggleFeature('is_verified_seller', !seller.is_verified_seller)}
                className={`py-3 px-4 rounded-xl font-black text-[10px] uppercase text-white transition-all ${seller.is_verified_seller ? 'bg-gray-500 hover:bg-gray-600' : 'bg-[#2874f0] hover:bg-blue-700'}`}
              >
                {seller.is_verified_seller ? '✓ Remove Tick' : '+ Give Tick'}
              </button>
              <button 
                onClick={() => handleAction(seller.seller_status === 'approved' ? 'suspend' : 'enable')}
                className={`py-3 px-4 rounded-xl font-black text-[10px] uppercase text-white transition-all ${seller.seller_status === 'approved' ? 'bg-orange-500 hover:bg-orange-600' : 'bg-emerald-600 hover:bg-emerald-700'}`}
              >
                {seller.seller_status === 'approved' ? '⏸️ Suspend' : '✓ Activate'}
              </button>
              <button 
                onClick={() => handleAction(seller.seller_status === 'disabled' ? 'enable' : 'disable')}
                className={`py-3 px-4 rounded-xl font-black text-[10px] uppercase text-white transition-all ${seller.seller_status === 'disabled' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'}`}
              >
                {seller.seller_status === 'disabled' ? '🔓 Unblock' : '⛔ Block'}
              </button>
            </div>
          </div>

          {/* Payment Details */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
            <h3 className="text-lg font-black text-gray-900 mb-4"><i className="fas fa-credit-card mr-2"></i>Payment Details</h3>
            <div className="space-y-3">
              <div className="flex justify-between pb-2 border-b">
                <span className="text-gray-600 font-medium">UPI ID</span>
                <span className="font-bold">{seller.upi_id || 'Not set'}</span>
              </div>
              <div className="flex justify-between pb-2 border-b">
                <span className="text-gray-600 font-medium">Bank Account</span>
                <span className="font-bold">{seller.bank_account_no ? '****' + seller.bank_account_no.slice(-4) : 'Not set'}</span>
              </div>
              <div className="flex justify-between pb-2 border-b">
                <span className="text-gray-600 font-medium">Bank Name</span>
                <span className="font-bold">{seller.bank_name || 'Not set'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600 font-medium">IFSC Code</span>
                <span className="font-bold">{seller.bank_ifsc || 'Not set'}</span>
              </div>
            </div>
          </div>

          {/* Edit Form */}
          {editMode && (
            <form onSubmit={handleAdminEditSave} className="bg-blue-50 rounded-2xl border border-blue-200 p-6 shadow-sm space-y-4">
              <h3 className="text-lg font-black text-[#2874f0]"><i className="fas fa-edit mr-2"></i>Edit Seller Details</h3>
              <div>
                <label className="block text-xs font-black text-gray-600 uppercase mb-1">Store Name</label>
                <input value={seller.store_name || ''} onChange={e => setSeller({...seller, store_name: e.target.value})} className="w-full p-2 border border-blue-300 rounded-lg bg-white" />
              </div>
              <div>
                <label className="block text-xs font-black text-gray-600 uppercase mb-1">Store Logo URL</label>
                <input value={seller.store_logo || ''} onChange={e => setSeller({...seller, store_logo: e.target.value})} className="w-full p-2 border border-blue-300 rounded-lg bg-white" />
              </div>
              <div>
                <label className="block text-xs font-black text-gray-600 uppercase mb-1">Store Description</label>
                <textarea value={seller.store_description || ''} onChange={e => setSeller({...seller, store_description: e.target.value})} className="w-full p-2 border border-blue-300 rounded-lg bg-white resize-none" rows={3} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-1">UPI ID</label>
                  <input value={seller.upi_id || ''} onChange={e => setSeller({...seller, upi_id: e.target.value})} className="w-full p-2 border border-blue-300 rounded-lg bg-white" placeholder="Optional" />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-1">Bank Name</label>
                  <input value={seller.bank_name || ''} onChange={e => setSeller({...seller, bank_name: e.target.value})} className="w-full p-2 border border-blue-300 rounded-lg bg-white" placeholder="Optional" />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-1">Bank A/C</label>
                  <input value={seller.bank_account_no || ''} onChange={e => setSeller({...seller, bank_account_no: e.target.value})} className="w-full p-2 border border-blue-300 rounded-lg bg-white" placeholder="Optional" />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-1">IFSC Code</label>
                  <input value={seller.bank_ifsc || ''} onChange={e => setSeller({...seller, bank_ifsc: e.target.value})} className="w-full p-2 border border-blue-300 rounded-lg bg-white" placeholder="Optional" />
                </div>
              </div>
              <div className="flex gap-3">
                <button type="submit" className="flex-1 py-2 px-4 bg-[#2874f0] text-white rounded-lg font-black text-[10px] uppercase hover:bg-blue-700">Save Changes</button>
                <button type="button" onClick={() => setEditMode(false)} className="flex-1 py-2 px-4 bg-gray-200 text-gray-700 rounded-lg font-black text-[10px] uppercase hover:bg-gray-300">Cancel</button>
              </div>
            </form>
          )}
          {!editMode && (
            <button onClick={() => setEditMode(true)} className="w-full py-3 px-4 bg-blue-100 text-blue-600 rounded-xl font-black text-[10px] uppercase hover:bg-blue-200 transition">
              <i className="fas fa-pencil mr-2"></i>Edit Seller Details
            </button>
          )}
        </div>

        {/* Right Column */}
        <div className="space-y-6">
          {/* Recent Withdrawals */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm h-fit">
            <h3 className="text-lg font-black text-gray-900 mb-4"><i className="fas fa-arrow-up-from-bracket mr-2"></i>Recent Withdrawals</h3>
            {withdrawalsLoading ? (
              <div className="text-center text-gray-400 py-4"><i className="fas fa-spinner fa-spin mr-2"></i>Loading...</div>
            ) : withdrawals.length === 0 ? (
              <div className="text-center text-gray-400 py-4 text-sm">No requests yet</div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {withdrawals.map((w) => (
                  <div key={w.id} className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                    <div className="flex justify-between items-start mb-2">
                      <span className="font-black text-gray-900">₹{w.amount.toLocaleString()}</span>
                      <span className={`text-[8px] font-black px-2 py-0.5 rounded ${w.status === 'pending' ? 'bg-yellow-100 text-yellow-700' : w.status === 'approved' ? 'bg-blue-100 text-blue-700' : w.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                        {w.status}
                      </span>
                    </div>
                    <p className="text-[10px] text-gray-500 mb-2">{new Date(w.created_at).toLocaleDateString()}</p>
                    {w.status === 'pending' && (
                      <div className="flex gap-1.5">
                        <button onClick={() => handleWithdrawalAction(w, 'approve')} className="flex-1 px-2 py-1 bg-emerald-50 text-emerald-600 rounded text-[8px] font-black uppercase hover:bg-emerald-500 hover:text-white transition">Approve</button>
                        <button onClick={() => handleWithdrawalAction(w, 'reject')} className="flex-1 px-2 py-1 bg-red-50 text-red-600 rounded text-[8px] font-black uppercase hover:bg-red-500 hover:text-white transition">Reject</button>
                      </div>
                    )}
                    {w.status === 'approved' && (
                      <button onClick={() => handleWithdrawalAction(w, 'complete')} className="w-full px-2 py-1 bg-[#2874f0] text-white rounded text-[8px] font-black uppercase hover:bg-blue-700 transition">Complete</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Admin Notes */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
            <h3 className="text-lg font-black text-gray-900 mb-4"><i className="fas fa-sticky-note mr-2"></i>Admin Notes</h3>
            <div className="space-y-3">
              <textarea 
                value={selectedNote}
                onChange={e => setSelectedNote(e.target.value)}
                placeholder="Add a note..."
                className="w-full p-2 border border-gray-200 rounded-lg resize-none text-sm"
                rows={2}
              />
              <button onClick={addNote} className="w-full py-2 px-3 bg-[#2874f0] text-white rounded-lg font-black text-[10px] uppercase hover:bg-blue-700">
                <i className="fas fa-plus mr-1"></i>Add Note
              </button>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {notes.map((note) => (
                  <div key={note.id} className="p-2 bg-yellow-50 rounded-lg border border-yellow-100 text-sm">
                    <p className="text-gray-800 mb-1">{note.note}</p>
                    <div className="flex justify-between items-center">
                      <p className="text-[10px] text-gray-500">{new Date(note.created_at).toLocaleDateString()}</p>
                      <button onClick={() => deleteNote(note.id)} className="text-red-600 hover:text-red-700 text-xs"><i className="fas fa-trash"></i></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
