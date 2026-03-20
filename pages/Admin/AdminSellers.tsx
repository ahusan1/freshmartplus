import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const AdminSellers: React.FC = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'pending' | 'approved'>('pending');
  const [applications, setApplications] = useState<any[]>([]);
  const [approvedSellers, setApprovedSellers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedApp, setSelectedApp] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortBy, setSortBy] = useState('latest');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [stats, setStats] = useState({ pending: 0, approved: 0, disabled: 0, totalRevenue: 0 });

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [appRes, sellersRes] = await Promise.all([
        robustFetch(supabase.from('users').select('*').eq('seller_status', 'pending')),
        robustFetch(supabase.from('users').select('*').in('seller_status', ['approved', 'disabled', 'suspended']))
      ]);
      setApplications(appRes.data || []);
      setApprovedSellers(sellersRes.data || []);

      const allSellers = (sellersRes.data || []) as any[];
      setStats({
        pending: ((appRes.data || []) as any[]).length,
        approved: allSellers.filter(s => s.seller_status === 'approved').length,
        disabled: allSellers.filter(s => s.seller_status === 'disabled').length,
        totalRevenue: allSellers.reduce((sum, s) => sum + (s.total_earnings || 0), 0)
      });
    } catch (err) {
      toast.error('Failed to load data');
    }
    setLoading(false);
  };

  const handleAction = async (id: string, action: 'approve' | 'reject') => {
    let role = 'user', status = 'rejected';
    if (action === 'approve') { role = 'seller'; status = 'approved'; }

    try {
      const { error } = await supabase.from('users').update({ role, seller_status: status }).eq('id', id);
      if (error) throw error;
      toast.success(`Seller ${status}!`);
      setSelectedApp(null);
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const getFilteredList = (list: any[]) => {
    let filtered = list.filter(item =>
      item.store_name?.toLowerCase().includes(search.toLowerCase()) ||
      item.full_name?.toLowerCase().includes(search.toLowerCase()) ||
      item.email?.toLowerCase().includes(search.toLowerCase())
    );

    if (tab === 'approved') {
      if (filterStatus === 'verified') filtered = filtered.filter(s => s.is_verified_seller);
      if (filterStatus === 'blocked') filtered = filtered.filter(s => s.seller_status === 'disabled');
      if (filterStatus === 'suspended') filtered = filtered.filter(s => s.seller_status === 'suspended');
      if (filterStatus === 'active') filtered = filtered.filter(s => s.seller_status === 'approved');
    }

    if (sortBy === 'latest') return filtered.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    if (sortBy === 'name') return filtered.sort((a, b) => a.store_name.localeCompare(b.store_name));
    if (sortBy === 'revenue') return filtered.sort((a, b) => (b.total_earnings || 0) - (a.total_earnings || 0));

    return filtered;
  };

  const displayList = tab === 'pending' ? getFilteredList(applications) : getFilteredList(approvedSellers);

  if (loading) return <div className="py-32 flex justify-center"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl md:text-4xl font-black text-gray-900 italic"><i className="fas fa-store mr-2"></i>Sellers Directory</h1>
          <p className="text-xs md:text-sm text-gray-500 font-bold uppercase tracking-widest mt-2">Manage Store Partners & KYC</p>
        </div>
      </div>

      {/* Statistics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-yellow-50 to-yellow-100 rounded-xl border border-yellow-200 p-4 text-center hover:shadow-md transition">
          <i className="fas fa-hourglass-half text-2xl text-yellow-600 mb-2"></i>
          <p className="text-3xl font-black text-yellow-700">{stats.pending}</p>
          <p className="text-xs text-gray-600 font-bold mt-1">Pending KYC</p>
        </div>
        <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 rounded-xl border border-emerald-200 p-4 text-center hover:shadow-md transition">
          <i className="fas fa-check-circle text-2xl text-emerald-600 mb-2"></i>
          <p className="text-3xl font-black text-emerald-700">{stats.approved}</p>
          <p className="text-xs text-gray-600 font-bold mt-1">Approved</p>
        </div>
        <div className="bg-gradient-to-br from-red-50 to-red-100 rounded-xl border border-red-200 p-4 text-center hover:shadow-md transition">
          <i className="fas fa-ban text-2xl text-red-600 mb-2"></i>
          <p className="text-3xl font-black text-red-700">{stats.disabled}</p>
          <p className="text-xs text-gray-600 font-bold mt-1">Blocked</p>
        </div>
        <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-xl border border-purple-200 p-4 text-center hover:shadow-md transition">
          <i className="fas fa-indian-rupee-sign text-2xl text-purple-600 mb-2"></i>
          <p className="text-2xl font-black text-purple-700">₹{(stats.totalRevenue/100000).toFixed(1)}L</p>
          <p className="text-xs text-gray-600 font-bold mt-1">Total Revenue</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
        <div className="flex gap-4 border-b border-gray-200 mb-6">
          <button 
            onClick={() => { setTab('pending'); setSearch(''); setFilterStatus('all'); }}
            className={`px-6 py-3 font-black text-[11px] uppercase tracking-widest whitespace-nowrap transition-all border-b-2 -mb-4 ${tab === 'pending' ? 'text-[#2874f0] border-[#2874f0]' : 'text-gray-500 border-transparent hover:text-gray-700'}`}
          >
            <i className="fas fa-inbox mr-2"></i>New KYC ({stats.pending})
          </button>
          <button 
            onClick={() => { setTab('approved'); setSearch(''); setFilterStatus('all'); }}
            className={`px-6 py-3 font-black text-[11px] uppercase tracking-widest whitespace-nowrap transition-all border-b-2 -mb-4 ${tab === 'approved' ? 'text-emerald-600 border-emerald-600' : 'text-gray-500 border-transparent hover:text-gray-700'}`}
          >
            <i className="fas fa-store mr-2"></i>Active Sellers ({stats.approved})
          </button>
        </div>

        {/* Controls */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-black text-gray-600 uppercase mb-2">Search</label>
              <input 
                type="text"
                placeholder="Store name, email..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
              />
            </div>
            {tab === 'approved' && (
              <div>
                <label className="block text-xs font-black text-gray-600 uppercase mb-2">Filter</label>
                <select 
                  value={filterStatus}
                  onChange={e => setFilterStatus(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                >
                  <option value="all">All Sellers</option>
                  <option value="active">Active Only</option>
                  <option value="verified">Verified Only</option>
                  <option value="suspended">Suspended</option>
                  <option value="blocked">Blocked</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-black text-gray-600 uppercase mb-2">Sort By</label>
              <select 
                value={sortBy}
                onChange={e => setSortBy(e.target.value)}
                className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
              >
                <option value="latest">Latest First</option>
                <option value="name">Store Name (A-Z)</option>
                {tab === 'approved' && <option value="revenue">Highest Revenue</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-black text-gray-600 uppercase mb-2">View</label>
              <div className="flex gap-2 h-10">
                <button 
                  onClick={() => setViewMode('list')}
                  className={`flex-1 py-2 rounded-lg font-black text-[10px] uppercase transition ${viewMode === 'list' ? 'bg-[#2874f0] text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
                >
                  <i className="fas fa-list"></i>
                </button>
                <button 
                  onClick={() => setViewMode('grid')}
                  className={`flex-1 py-2 rounded-lg font-black text-[10px] uppercase transition ${viewMode === 'grid' ? 'bg-[#2874f0] text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
                >
                  <i className="fas fa-th"></i>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sellers List/Grid */}
      <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6' : 'space-y-4'}>
        {displayList.length === 0 ? (
          <div className="col-span-full bg-white rounded-2xl border border-gray-200 p-12 text-center">
            <i className="fas fa-inbox text-4xl text-gray-300 mb-3 block"></i>
            <p className="text-gray-400 font-medium">No sellers found</p>
          </div>
        ) : (
          displayList.map(seller => (
            <div key={seller.id} className={`bg-white rounded-2xl border border-gray-200 hover:shadow-lg transition ${viewMode === 'list' ? 'p-6' : 'p-6'}`}>
              <div className="flex items-start gap-4 mb-4">
                {seller.store_logo ? (
                  <img src={seller.store_logo} alt="logo" className="w-16 h-16 rounded-lg object-cover border border-gray-200 flex-shrink-0" />
                ) : (
                  <div className="w-16 h-16 rounded-lg bg-gray-100 flex items-center justify-center flex-shrink-0 text-gray-400"><i className="fas fa-store text-2xl"></i></div>
                )}
                <div className="flex-1">
                  <h3 className="font-black text-lg text-gray-900 flex items-center gap-2">
                    {seller.store_name}
                    {seller.is_verified_seller && <svg width="18" height="18" style={{fill: '#0073e6'}} viewBox="0 0 24 24"><path d="M23,12L20.56,9.22L20.9,5.54L17.29,4.72L15.4,1.54L12,3L8.6,1.54L6.71,4.72L3.1,5.53L3.44,9.21L1,12L3.44,14.78L3.1,18.47L6.71,19.29L8.6,22.47L12,21L15.4,22.46L17.29,19.28L20.9,18.46L20.56,14.78L23,12M10,17L6,13L7.41,11.59L10,14.17L16.59,7.58L18,9L10,17Z"></path></svg>}
                  </h3>
                  <p className="text-xs text-gray-500 font-bold mt-1">{seller.full_name || seller.name}</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className={`text-[8px] font-black px-2 py-1 rounded-full uppercase ${
                      seller.seller_status === 'approved' ? 'bg-emerald-100 text-emerald-700' :
                      seller.seller_status === 'suspended' ? 'bg-orange-100 text-orange-700' :
                      'bg-red-100 text-red-700'
                    }`}>
                      {seller.seller_status}
                    </span>
                  </div>
                </div>
              </div>

              {tab === 'pending' && (
                <div className="pt-4 border-t space-y-3">
                  <div className="flex gap-3">
                    <button 
                      onClick={() => setSelectedApp(seller)}
                      className="flex-1 py-2.5 bg-blue-50 text-blue-600 rounded-lg font-black text-[10px] uppercase hover:bg-blue-500 hover:text-white transition"
                    >
                      <i className="fas fa-eye mr-1"></i>Review KYC
                    </button>
                  </div>
                </div>
              )}

              {tab === 'approved' && (
                <div className="pt-4 border-t space-y-3">
                  <div className="flex gap-2 text-xs mb-3">
                    <div className="flex-1"><span className="text-gray-500">Email:</span> <span className="font-bold text-blue-600">{seller.email}</span></div>
                  </div>
                  {seller.total_earnings && <div className="text-sm"><span className="font-bold text-gray-600">Revenue:</span> <span className="font-black text-purple-600">₹{seller.total_earnings.toLocaleString()}</span></div>}
                  <button 
                    onClick={() => navigate(`/admin/sellers/${seller.id}/overview`)}
                    className="w-full py-2.5 bg-gray-900 text-white rounded-lg font-black text-[10px] uppercase hover:bg-black transition"
                  >
                    <i className="fas fa-arrow-right mr-1"></i>Manage
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* KYC Review Modal */}
      {selectedApp && tab === 'pending' && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-96 overflow-y-auto shadow-xl">
            <div className="p-6 border-b border-gray-200 sticky top-0 bg-white flex items-center justify-between">
              <h2 className="text-2xl font-black text-gray-900">KYC Review</h2>
              <button onClick={() => setSelectedApp(null)} className="text-gray-500 hover:text-gray-700"><i className="fas fa-times text-2xl"></i></button>
            </div>
            <div className="p-6 space-y-6">
              <div className="flex items-center gap-4">
                {selectedApp.store_logo && <img src={selectedApp.store_logo} alt="Logo" className="w-16 h-16 rounded-lg object-cover border border-gray-200" />}
                <div>
                  <h3 className="font-black text-lg text-gray-900">{selectedApp.store_name}</h3>
                  <p className="text-xs text-gray-500"><i className="fas fa-user mr-1"></i>{selectedApp.full_name || selectedApp.name}</p>
                </div>
              </div>

              <div className="p-4 bg-gray-50 rounded-lg space-y-3">
                <div className="flex justify-between"><span className="font-bold">Email:</span> <span className="text-blue-600">{selectedApp.email}</span></div>
                <div className="flex justify-between"><span className="font-bold">Phone:</span> <span>{selectedApp.phone_number || 'N/A'}</span></div>
                <div className="flex justify-between"><span className="font-bold">Address:</span> <span>{selectedApp.address || 'N/A'}</span></div>
              </div>

              {selectedApp.document_link && (
                <div className="p-4 bg-blue-50 rounded-lg">
                  <p className="text-xs font-black text-blue-600 uppercase mb-2">ID Documents</p>
                  <a href={selectedApp.document_link} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline font-bold">
                    <i className="fas fa-external-link-alt mr-2"></i>View Documents
                  </a>
                </div>
              )}

              <div className="flex gap-3 pt-4 border-t">
                <button onClick={() => handleAction(selectedApp.id, 'reject')} className="flex-1 py-3 px-4 bg-red-50 text-red-600 rounded-lg font-black text-[10px] uppercase hover:bg-red-500 hover:text-white transition">
                  Reject
                </button>
                <button onClick={() => handleAction(selectedApp.id, 'approve')} className="flex-1 py-3 px-4 bg-emerald-500 text-white rounded-lg font-black text-[10px] uppercase hover:bg-emerald-600 transition">
                  Approve & Verify
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
