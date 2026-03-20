import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const AdminSellerAds: React.FC = () => {
  const { sellerId } = useParams();
  const navigate = useNavigate();
  const [seller, setSeller] = useState<any>(null);
  const [ads, setAds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAd, setSelectedAd] = useState<any>(null);
  const [filterStatus, setFilterStatus] = useState('all');
  const [stats, setStats] = useState({ total: 0, active: 0, paused: 0, spent: 0, impressions: 0 });

  useEffect(() => {
    if (sellerId) fetchData();
  }, [sellerId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [sellerRes, adsRes] = await Promise.all([
        robustFetch(supabase.from('users').select('*').eq('id', sellerId).single()),
        robustFetch(supabase.from('ads_campaigns').select('*').eq('seller_id', sellerId).order('created_at', {ascending: false}))
      ]);
      setSeller(sellerRes.data);
      setAds(adsRes.data || []);

      const adsData = (adsRes.data || []) as any[];
      setStats({
        total: adsData.length,
        active: adsData.filter((a: any) => a.status === 'active').length,
        paused: adsData.filter((a: any) => a.status === 'paused').length,
        spent: adsData.reduce((sum: number, a: any) => sum + (a.spent_amount || 0), 0),
        impressions: adsData.reduce((sum: number, a: any) => sum + (a.impressions || 0), 0)
      });
    } catch (err) {
      toast.error('Failed to load data');
      navigate('/admin/sellers');
    }
    setLoading(false);
  };

  const updateAdStatus = async (adId: string, newStatus: string) => {
    try {
      const { error } = await supabase.from('ads_campaigns').update({ status: newStatus }).eq('id', adId);
      if (error) throw error;
      toast.success(`Ad ${newStatus}!`);
      fetchData();
      setSelectedAd(null);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const modifyAdBudget = async (adId: string, newBudget: number) => {
    if (newBudget <= 0) {
      toast.error('Budget must be greater than 0');
      return;
    }
    try {
      const { error } = await supabase.from('ads_campaigns').update({ total_budget: newBudget }).eq('id', adId);
      if (error) throw error;
      toast.success('Budget updated!');
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const deleteAd = async (adId: string) => {
    if (!window.confirm('Are you sure? This cannot be undone!')) return;
    try {
      const { error } = await supabase.from('ads_campaigns').delete().eq('id', adId);
      if (error) throw error;
      toast.success('Ad deleted!');
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const getFilteredAds = () => {
    if (filterStatus === 'all') return ads;
    return ads.filter(a => a.status === filterStatus);
  };

  const filteredAds = getFilteredAds();
  const statusColors: any = {
    active: 'bg-emerald-100 text-emerald-700',
    paused: 'bg-yellow-100 text-yellow-700',
    completed: 'bg-gray-100 text-gray-700',
    rejected: 'bg-red-100 text-red-700',
  };

  if (loading) return <div className="py-32 flex justify-center"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
        <div>
          <h1 className="text-3xl font-black text-gray-900"><i className="fas fa-megaphone mr-2"></i>Ad Campaigns</h1>
          <p className="text-gray-500 mt-1">{seller?.store_name}</p>
        </div>
        <button onClick={() => navigate(-1)} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg font-black text-[10px] uppercase hover:bg-gray-200">
          <i className="fas fa-arrow-left mr-2"></i>Back
        </button>
      </div>

      {/* Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl border border-blue-200 p-4">
          <i className="fas fa-megaphone text-2xl text-blue-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Total Ads</p>
          <p className="text-3xl font-black text-blue-700">{stats.total}</p>
        </div>
        <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 rounded-xl border border-emerald-200 p-4">
          <i className="fas fa-play-circle text-2xl text-emerald-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Active</p>
          <p className="text-3xl font-black text-emerald-700">{stats.active}</p>
        </div>
        <div className="bg-gradient-to-br from-yellow-50 to-yellow-100 rounded-xl border border-yellow-200 p-4">
          <i className="fas fa-pause-circle text-2xl text-yellow-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Paused</p>
          <p className="text-3xl font-black text-yellow-700">{stats.paused}</p>
        </div>
        <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-xl border border-purple-200 p-4">
          <i className="fas fa-rupee text-2xl text-purple-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Total Spent</p>
          <p className="text-2xl font-black text-purple-700">₹{stats.spent.toLocaleString()}</p>
        </div>
        <div className="bg-gradient-to-br from-orange-50 to-orange-100 rounded-xl border border-orange-200 p-4">
          <i className="fas fa-eye text-2xl text-orange-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Impressions</p>
          <p className="text-2xl font-black text-orange-700">{stats.impressions.toLocaleString()}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
        <div className="flex items-center gap-4">
          <label className="text-xs font-black text-gray-600 uppercase">Filter:</label>
          <select 
            value={filterStatus}
            onChange={e => setFilterStatus(e.target.value)}
            className="px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
          >
            <option value="all">All Campaigns</option>
            <option value="active">Active Only</option>
            <option value="paused">Paused Only</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      </div>

      {/* Ads List */}
      <div className="space-y-4">
        {filteredAds.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
            <i className="fas fa-bullhorn text-4xl text-gray-300 mb-3 block"></i>
            <p className="text-gray-400 font-medium">No ads found</p>
          </div>
        ) : (
          filteredAds.map((ad) => (
            <div key={ad.id} className="bg-white rounded-2xl border border-gray-200 p-6 hover:shadow-lg transition">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="text-xl font-black text-gray-900">{ad.campaign_name || 'Untitled Campaign'}</h3>
                    <span className={`text-[8px] font-black px-2 py-1 rounded-full uppercase ${statusColors[ad.status] || 'bg-gray-100 text-gray-700'}`}>
                      {ad.status}
                    </span>
                  </div>
                </div>
                <button onClick={() => setSelectedAd(ad)} className="px-4 py-2 bg-blue-50 text-blue-600 rounded-lg font-black text-[10px] uppercase hover:bg-blue-500 hover:text-white transition">
                  View Details
                </button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-4 p-4 bg-gray-50 rounded-lg">
                <div className="text-center">
                  <p className="text-xs text-gray-600 font-bold mb-1">Budget</p>
                  <p className="text-lg font-black text-[#2874f0]">₹{(ad.total_budget || 0).toLocaleString()}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-600 font-bold mb-1">Spent</p>
                  <p className="text-lg font-black text-purple-600">₹{(ad.spent_amount || 0).toLocaleString()}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-600 font-bold mb-1">Impressions</p>
                  <p className="text-lg font-black text-blue-600">{(ad.impressions || 0).toLocaleString()}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-600 font-bold mb-1">Clicks</p>
                  <p className="text-lg font-black text-emerald-600">{(ad.clicks || 0).toLocaleString()}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-600 font-bold mb-1">CTR</p>
                  <p className="text-lg font-black text-orange-600">{(ad.impressions || 0) > 0 ? ((ad.clicks || 0) / (ad.impressions) * 100).toFixed(2) : '0'}%</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {ad.status === 'active' ? (
                  <button onClick={() => updateAdStatus(ad.id, 'paused')} className="px-4 py-2 bg-yellow-50 text-yellow-600 rounded-lg font-black text-[10px] uppercase hover:bg-yellow-500 hover:text-white transition">
                    <i className="fas fa-pause mr-1"></i>Pause
                  </button>
                ) : ad.status === 'paused' ? (
                  <button onClick={() => updateAdStatus(ad.id, 'active')} className="px-4 py-2 bg-emerald-50 text-emerald-600 rounded-lg font-black text-[10px] uppercase hover:bg-emerald-500 hover:text-white transition">
                    <i className="fas fa-play mr-1"></i>Activate
                  </button>
                ) : null}
                <button onClick={() => deleteAd(ad.id)} className="px-4 py-2 bg-red-50 text-red-600 rounded-lg font-black text-[10px] uppercase hover:bg-red-500 hover:text-white transition">
                  <i className="fas fa-trash mr-1"></i>Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Ad Details Modal */}
      {selectedAd && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-xl">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between sticky top-0 bg-white">
              <h2 className="text-2xl font-black text-gray-900">{selectedAd.campaign_name || 'Campaign'}</h2>
              <button onClick={() => setSelectedAd(null)} className="text-gray-500 hover:text-gray-700"><i className="fas fa-times text-2xl"></i></button>
            </div>
            <div className="p-6 space-y-6 max-h-96 overflow-y-auto">
              <div>
                <p className="text-xs font-black text-gray-600 uppercase mb-2">Campaign Details</p>
                <div className="space-y-2 p-4 bg-gray-50 rounded-lg">
                  <div className="flex justify-between">
                    <span className="font-bold">Status:</span>
                    <span className={`px-3 py-1 rounded-full text-sm font-black ${statusColors[selectedAd.status]}`}>{selectedAd.status}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold">Placements:</span>
                    <span>{Array.isArray(selectedAd.placements) ? selectedAd.placements.join(', ') : (selectedAd.placements || 'N/A')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold">Billing Model:</span>
                    <span>{selectedAd.billing_model?.toUpperCase() || 'CPM'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold">Created:</span>
                    <span>{new Date(selectedAd.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>

              <div>
                <p className="text-xs font-black text-gray-600 uppercase mb-2">Performance Metrics</p>
                <div className="grid grid-cols-2 gap-4 p-4 bg-blue-50 rounded-lg">
                  <div>
                    <p className="text-xs text-gray-600 mb-1">Budget</p>
                    <p className="text-2xl font-black text-[#2874f0]">₹{(selectedAd.total_budget || 0).toLocaleString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600 mb-1">Spent</p>
                    <p className="text-2xl font-black text-purple-600">₹{(selectedAd.spent_amount || 0).toLocaleString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600 mb-1">Impressions</p>
                    <p className="text-2xl font-black text-blue-600">{(selectedAd.impressions || 0).toLocaleString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600 mb-1">Clicks</p>
                    <p className="text-2xl font-black text-emerald-600">{(selectedAd.clicks || 0).toLocaleString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600 mb-1">CTR</p>
                    <p className="text-2xl font-black text-orange-600">{(selectedAd.impressions || 0) > 0 ? ((selectedAd.clicks || 0) / selectedAd.impressions * 100).toFixed(2) : '0'}%</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600 mb-1">Unique Impressions</p>
                    <p className="text-2xl font-black text-red-600">{(selectedAd.unique_impressions || 0).toLocaleString()}</p>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-black text-gray-600 uppercase mb-2 block">Modify Budget</label>
                <div className="flex gap-2">
                  <input 
                    type="number" 
                    defaultValue={selectedAd.total_budget}
                    id="budgetInput"
                    className="flex-1 px-4 py-2 border border-gray-200 rounded-lg"
                  />
                  <button onClick={() => modifyAdBudget(selectedAd.id, Number((document.getElementById('budgetInput') as HTMLInputElement).value))} className="px-4 py-2 bg-[#2874f0] text-white rounded-lg font-black text-[10px] uppercase hover:bg-blue-700">
                    Update
                  </button>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t">
                {selectedAd.status === 'active' && (
                  <button onClick={() => updateAdStatus(selectedAd.id, 'paused')} className="flex-1 py-3 px-4 bg-yellow-500 text-white rounded-lg font-black text-[10px] uppercase hover:bg-yellow-600">
                    Pause Campaign
                  </button>
                )}
                {selectedAd.status === 'paused' && (
                  <button onClick={() => updateAdStatus(selectedAd.id, 'active')} className="flex-1 py-3 px-4 bg-emerald-500 text-white rounded-lg font-black text-[10px] uppercase hover:bg-emerald-600">
                    Resume Campaign
                  </button>
                )}
                <button onClick={() => deleteAd(selectedAd.id)} className="flex-1 py-3 px-4 bg-red-500 text-white rounded-lg font-black text-[10px] uppercase hover:bg-red-600">
                  Delete Campaign
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
