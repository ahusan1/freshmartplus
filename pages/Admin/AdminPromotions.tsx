import React, { useState, useEffect } from 'react';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';
import { Link } from 'react-router-dom';

interface Campaign {
  id: string;
  campaign_name: string;
  product_id: string;
  seller_id: string;
  total_budget: number;
  spent_amount: number;
  daily_budget: number | null;
  placements: string[];
  status: string;
  approval_status: string;
  impressions: number;
  unique_impressions: number;
  clicks: number;
  unique_clicks: number;
  start_date: string;
  end_date: string;
  rejection_reason?: string;
  product: {
    title: string;
    preview_image: string;
  };
  seller: {
    store_name: string;
    name: string;
  };
}

export const AdminPromotions: React.FC = () => {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pageLoading, setPageLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pending' | 'active' | 'paused' | 'completed' | 'stopped'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [stats, setStats] = useState<any>(null);
  const [selectedCampaignIds, setSelectedCampaignIds] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [approvalModal, setApprovalModal] = useState<{ open: boolean; campaign: Campaign | null; action: 'approve' | 'reject' }>({ open: false, campaign: null, action: 'approve' });
  const [rejectionReason, setRejectionReason] = useState('');
  const [isApproving, setIsApproving] = useState(false);

  const CAMPAIGNS_PER_PAGE = 10;

  const applyFilter = (query: any, filterVal: string) => {
    if (filterVal === 'pending') return query.eq('approval_status', 'pending');
    if (filterVal === 'active') return query.eq('status', 'active');
    if (filterVal === 'paused') return query.eq('status', 'paused');
    if (filterVal === 'completed') return query.eq('status', 'completed');
    if (filterVal === 'stopped') return query.eq('status', 'stopped');
    return query;
  };

  const fetchStats = async () => {
    try {
      const { data } = await supabase
        .from('ads_campaigns')
        .select('approval_status, status, spent_amount, impressions, clicks');
      if (!data) return;
      const pending = data.filter(c => c.approval_status === 'pending').length;
      const active = data.filter(c => c.status === 'active').length;
      const paused = data.filter(c => c.status === 'paused').length;
      const completed = data.filter(c => c.status === 'completed').length;
      const stopped = data.filter(c => c.status === 'stopped').length;
      const totalSpent = data.reduce((sum, c) => sum + (c.spent_amount || 0), 0);
      const totalImpressions = data.reduce((sum, c) => sum + (c.impressions || 0), 0);
      const totalClicks = data.reduce((sum, c) => sum + (c.clicks || 0), 0);
      const avgCTR = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : '0.00';
      setStats({ pending, active, paused, completed, stopped, totalSpent, totalImpressions, totalClicks, avgCTR, total: data.length });
    } catch (err) {
      console.error('Stats fetch error:', err);
    }
  };

  const fetchPage = async (filterVal: string, page: number) => {
    setPageLoading(true);
    try {
      const from = (page - 1) * CAMPAIGNS_PER_PAGE;
      const to = from + CAMPAIGNS_PER_PAGE - 1;
      const baseQuery = supabase
        .from('ads_campaigns')
        .select('*, product:products(title, preview_image), seller:users!seller_id(store_name, name)', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);
      const { data, count: cnt, error } = await applyFilter(baseQuery, filterVal);
      if (error) throw error;
      const enriched = (data || []).map((c: any) => ({
        ...c,
        product: c.product || { title: 'Unknown', preview_image: '' },
        seller: c.seller || { store_name: 'Unknown', name: 'Unknown' },
        engagementRate: c.impressions > 0 ? ((c.clicks / c.impressions) * 100).toFixed(2) : '0.00',
        ctr: c.unique_impressions > 0 ? ((c.unique_clicks / c.unique_impressions) * 100).toFixed(2) : '0.00',
        budgetUsed: c.total_budget > 0 ? ((c.spent_amount / c.total_budget) * 100).toFixed(0) : '0',
        daysRemaining: Math.max(0, Math.ceil((new Date(c.end_date).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)))
      }));
      setCampaigns(enriched);
      setTotalCount(cnt || 0);
    } catch (err: any) {
      console.error('Fetch page error:', err);
      toast.error('Failed to load campaigns');
    } finally {
      setPageLoading(false);
    }
  };

  const refreshAll = async (page?: number) => {
    await Promise.all([fetchStats(), fetchPage(filter, page ?? currentPage)]);
  };

  const handleFilterChange = (newFilter: 'all' | 'pending' | 'active' | 'paused' | 'completed' | 'stopped') => {
    setFilter(newFilter);
    setCurrentPage(1);
    setSelectedCampaignIds([]);
    fetchPage(newFilter, 1);
  };

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    setSelectedCampaignIds([]);
    fetchPage(filter, page);
  };

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchStats(), fetchPage('all', 1)]).finally(() => setLoading(false));
  }, []);

  const handleApprove = async (campaign: Campaign) => {
    setIsApproving(true);
    try {
      const { data, error } = await supabase.rpc('approve_campaign', {
        p_campaign_id: campaign.id
      });

      if (error) throw error;

      const result = data as any;
      if (result?.success === false) {
        throw new Error(result.error || 'Approval failed');
      }

      toast.success(`Campaign "${campaign.campaign_name}" approved and activated!`);
      setApprovalModal({ open: false, campaign: null, action: 'approve' });
      refreshAll();
    } catch (err: any) {
      console.error('Approval Error:', err);
      toast.error(`Failed to approve: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsApproving(false);
    }
  };

  const handleReject = async () => {
    if (!approvalModal.campaign) return;
    if (!rejectionReason.trim()) {
      toast.error('Please provide a rejection reason');
      return;
    }

    setIsApproving(true);
    try {
      const { data, error } = await supabase.rpc('reject_campaign', {
        p_campaign_id: approvalModal.campaign.id,
        p_reason: rejectionReason
      });

      if (error) throw error;

      const result = data as any;
      if (result?.success === false) {
        throw new Error(result.error || 'Rejection failed');
      }

      toast.success('Campaign rejected and budget refunded');
      setApprovalModal({ open: false, campaign: null, action: 'approve' });
      setRejectionReason('');
      refreshAll();
    } catch (err: any) {
      console.error('Rejection Error:', err);
      toast.error(`Failed to reject: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsApproving(false);
    }
  };

  const pauseCampaign = async (campaignId: string) => {
    if (!window.confirm('Pause this campaign?')) return;
    try {
      // 1. Update campaign status to paused
      const { error } = await supabase
        .from('ads_campaigns')
        .update({ status: 'paused' })
        .eq('id', campaignId);
      
      if (error) {
        console.error('Pause error:', error);
        throw new Error('Failed to pause: ' + error.message);
      }
      
      // 2. Verify the update actually happened
      const { data: verify, error: verifyErr } = await supabase
        .from('ads_campaigns')
        .select('status')
        .eq('id', campaignId)
        .single();
      
      if (verifyErr || verify?.status !== 'paused') {
        console.error('Verify failed:', verify, verifyErr);
        throw new Error('Campaign was not paused. Please try again.');
      }
      
      toast.success('Campaign paused successfully');
      refreshAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to pause campaign');
      console.error('Pause campaign error:', err);
    }
  };

  const resumeCampaign = async (campaignId: string) => {
    try {
      // 1. Update campaign status to active
      const { error } = await supabase
        .from('ads_campaigns')
        .update({ status: 'active' })
        .eq('id', campaignId);
      
      if (error) {
        console.error('Resume error:', error);
        throw new Error('Failed to resume: ' + error.message);
      }
      
      // 2. Verify the update actually happened
      const { data: verify, error: verifyErr } = await supabase
        .from('ads_campaigns')
        .select('status')
        .eq('id', campaignId)
        .single();
      
      if (verifyErr || verify?.status !== 'active') {
        console.error('Verify failed:', verify, verifyErr);
        throw new Error('Campaign was not resumed. Please try again.');
      }
      
      toast.success('Campaign resumed successfully');
      refreshAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to resume campaign');
      console.error('Resume campaign error:', err);
    }
  };

  const cancelCampaign = async (campaign: Campaign) => {
    if (!window.confirm(`Cancel campaign "${campaign.campaign_name}" and refund ₹${(campaign.total_budget - campaign.spent_amount).toFixed(0)} to seller?`)) return;
    
    try {
      const remainingBudget = campaign.total_budget - campaign.spent_amount;
      
      if (remainingBudget > 0) {
        // Fetch current wallet balance
        const { data: userData, error: fetchError } = await supabase
          .from('users')
          .select('wallet_balance')
          .eq('id', campaign.seller_id)
          .single();
        
        if (fetchError || !userData) {
          console.error('Fetch wallet error:', fetchError);
          throw new Error('Failed to fetch seller wallet balance');
        }

        const currentBalance = userData.wallet_balance || 0;
        const newBalance = currentBalance + remainingBudget;

        // Update wallet balance
        const { error: walletError } = await supabase
          .from('users')
          .update({ wallet_balance: newBalance })
          .eq('id', campaign.seller_id);
        
        if (walletError) {
          console.error('Wallet refund error:', walletError);
          throw new Error('Failed to refund budget to wallet');
        }

        // Log the refund transaction
        const { error: logError } = await supabase
          .from('wallet_logs')
          .insert({
            user_id: campaign.seller_id,
            type: 'refund',
            amount: remainingBudget,
            description: `Campaign "${campaign.campaign_name}" cancelled - Budget refund`,
            reference_id: campaign.id,
            reference_type: 'campaign_cancellation'
          });

        if (logError) {
          console.error('Log error:', logError);
        }
      }

      // Update campaign status to stopped (cancelled)
      const { error: cancelError } = await supabase
        .from('ads_campaigns')
        .update({ status: 'stopped' })
        .eq('id', campaign.id);
      
      if (cancelError) {
        throw new Error('Failed to cancel campaign: ' + cancelError.message);
      }

      toast.success(`Campaign cancelled. ₹${remainingBudget.toFixed(0)} refunded to seller.`);
      refreshAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to cancel campaign');
      console.error('Cancel campaign error:', err);
    }
  };

  const deleteCampaign = async (campaign: Campaign) => {
    if (!window.confirm(`Permanently delete campaign "${campaign.campaign_name}"? This cannot be undone.`)) return;
    
    try {
      const { error } = await supabase
        .from('ads_campaigns')
        .delete()
        .eq('id', campaign.id);
      
      if (error) {
        throw new Error('Failed to delete campaign: ' + error.message);
      }

      toast.success('Campaign deleted successfully');
      refreshAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete campaign');
      console.error('Delete campaign error:', err);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / CAMPAIGNS_PER_PAGE));

  const visibleCampaignIds = campaigns.map((campaign) => campaign.id);
  const selectedVisibleCount = visibleCampaignIds.filter((id) => selectedCampaignIds.includes(id)).length;
  const allVisibleSelected = visibleCampaignIds.length > 0 && selectedVisibleCount === visibleCampaignIds.length;

  const toggleCampaignSelection = (campaignId: string) => {
    setSelectedCampaignIds((prev) => (
      prev.includes(campaignId)
        ? prev.filter((id) => id !== campaignId)
        : [...prev, campaignId]
    ));
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedCampaignIds((prev) => prev.filter((id) => !visibleCampaignIds.includes(id)));
      return;
    }

    setSelectedCampaignIds((prev) => {
      const next = new Set(prev);
      visibleCampaignIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  };

  const handleBulkDelete = async () => {
    if (selectedCampaignIds.length === 0) {
      toast.error('Select at least one campaign');
      return;
    }

    const selectedSet = new Set(selectedCampaignIds);
    const selectedCampaigns = campaigns.filter((campaign) => selectedSet.has(campaign.id));

    const hasPending = selectedCampaigns.some((campaign) => campaign.approval_status === 'pending');
    if (hasPending) {
      toast.error('Cannot bulk delete pending campaigns. Review them first.');
      return;
    }

    if (!window.confirm(`Delete ${selectedCampaignIds.length} selected campaign(s)? This cannot be undone.`)) return;

    setIsBulkDeleting(true);
    try {
      const { error } = await supabase
        .from('ads_campaigns')
        .delete()
        .in('id', selectedCampaignIds);

      if (error) {
        throw new Error('Failed to bulk delete campaigns: ' + error.message);
      }

      toast.success(`${selectedCampaignIds.length} campaigns deleted successfully`);
      setSelectedCampaignIds([]);
      refreshAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to bulk delete campaigns');
      console.error('Bulk delete campaign error:', err);
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleBulkPause = async () => {
    if (selectedCampaignIds.length === 0) {
      toast.error('Select at least one campaign');
      return;
    }

    const selectedSet = new Set(selectedCampaignIds);
    const selectedCampaigns = campaigns.filter((campaign) => selectedSet.has(campaign.id));
    const eligible = selectedCampaigns.filter(
      (campaign) => campaign.status === 'active' && campaign.approval_status === 'approved'
    );

    if (eligible.length === 0) {
      toast.error('No eligible active campaigns selected for pause');
      return;
    }

    if (!window.confirm(`Pause ${eligible.length} selected campaign(s)?`)) return;

    setIsBulkUpdating(true);
    try {
      const eligibleIds = eligible.map((campaign) => campaign.id);
      const { error } = await supabase
        .from('ads_campaigns')
        .update({ status: 'paused' })
        .in('id', eligibleIds);

      if (error) {
        throw new Error('Failed to bulk pause campaigns: ' + error.message);
      }

      toast.success(`${eligible.length} campaigns paused successfully`);
      refreshAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to bulk pause campaigns');
      console.error('Bulk pause campaign error:', err);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkResume = async () => {
    if (selectedCampaignIds.length === 0) {
      toast.error('Select at least one campaign');
      return;
    }

    const selectedSet = new Set(selectedCampaignIds);
    const selectedCampaigns = campaigns.filter((campaign) => selectedSet.has(campaign.id));
    const eligible = selectedCampaigns.filter(
      (campaign) => campaign.status === 'paused' && campaign.approval_status === 'approved'
    );

    if (eligible.length === 0) {
      toast.error('No eligible paused campaigns selected for resume');
      return;
    }

    if (!window.confirm(`Resume ${eligible.length} selected campaign(s)?`)) return;

    setIsBulkUpdating(true);
    try {
      const eligibleIds = eligible.map((campaign) => campaign.id);
      const { error } = await supabase
        .from('ads_campaigns')
        .update({ status: 'active' })
        .in('id', eligibleIds);

      if (error) {
        throw new Error('Failed to bulk resume campaigns: ' + error.message);
      }

      toast.success(`${eligible.length} campaigns resumed successfully`);
      refreshAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to bulk resume campaigns');
      console.error('Bulk resume campaign error:', err);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  if (loading) return (
    <div className="py-20 flex justify-center">
      <i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
    <div className="max-w-7xl mx-auto px-2.5 md:px-4 py-4 md:py-6 pb-14 md:pb-16">

      {/* Header */}
      <div className="relative bg-gradient-to-r from-[#1a1f6e] via-[#2874f0] to-[#1565c0] rounded-2xl md:rounded-3xl p-4 md:p-6 mb-4 md:mb-6 overflow-hidden shadow-xl">
        {/* Background pattern */}
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full -translate-y-1/2 translate-x-1/4"></div>
          <div className="absolute bottom-0 left-1/3 w-32 h-32 bg-white rounded-full translate-y-1/2"></div>
        </div>
        <div className="relative flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl md:rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center flex-shrink-0 shadow-inner border border-white/30">
              <i className="fas fa-bullhorn text-white text-base md:text-xl"></i>
            </div>
            <div>
              <h1 className="text-base md:text-2xl font-black text-white tracking-tight">Campaign Manager</h1>
              <p className="text-[9px] md:text-[11px] text-blue-100 font-semibold uppercase tracking-widest mt-0.5">Review & Monitor All Advertising Campaigns</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Link to="/admin/ads-settings" className="flex items-center gap-1.5 bg-white/20 backdrop-blur-sm text-white border border-white/30 px-3 py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-bold shadow hover:bg-white/30 transition-all">
              <i className="fas fa-sliders"></i> Settings
            </Link>
            <button onClick={() => refreshAll()} className="flex items-center gap-1.5 bg-white text-[#2874f0] px-3 py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-black shadow hover:shadow-md transition-all">
              <i className="fas fa-sync-alt"></i> Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2 md:gap-3 mb-4 md:mb-5">
        {[
          { icon: 'fa-clock', label: 'Pending', sub: 'Need Review', value: stats?.pending || 0, from: 'from-amber-400', to: 'to-orange-500', ring: 'bg-amber-300/30' },
          { icon: 'fa-bullhorn', label: 'Active', sub: 'Live Now', value: stats?.active || 0, from: 'from-blue-500', to: 'to-blue-600', ring: 'bg-blue-300/30' },
          { icon: 'fa-rupee-sign', label: 'Revenue', sub: 'Total Spent', value: `₹${stats?.totalSpent?.toFixed(0) || 0}`, from: 'from-emerald-500', to: 'to-green-600', ring: 'bg-emerald-300/30' },
          { icon: 'fa-eye', label: 'Reach', sub: 'Impressions', value: (stats?.totalImpressions || 0).toLocaleString(), from: 'from-violet-500', to: 'to-purple-600', ring: 'bg-violet-300/30' },
          { icon: 'fa-mouse-pointer', label: 'Clicks', sub: 'Total Clicks', value: (stats?.totalClicks || 0).toLocaleString(), from: 'from-pink-500', to: 'to-rose-500', ring: 'bg-pink-300/30' },
          { icon: 'fa-chart-line', label: 'CTR', sub: 'Avg Engagement', value: `${stats?.avgCTR || '0.00'}%`, from: 'from-indigo-500', to: 'to-indigo-600', ring: 'bg-indigo-300/30' },
        ].map((s, i) => (
          <div key={i} className={`relative bg-gradient-to-br ${s.from} ${s.to} rounded-2xl p-2.5 md:p-3.5 text-white shadow-lg overflow-hidden`}>
            <div className={`absolute -top-3 -right-3 w-12 h-12 ${s.ring} rounded-full`}></div>
            <div className={`absolute -bottom-4 -left-4 w-14 h-14 ${s.ring} rounded-full`}></div>
            <div className="relative">
              <div className="flex items-center justify-between mb-2">
                <div className="w-6 h-6 md:w-7 md:h-7 rounded-lg bg-white/20 flex items-center justify-center">
                  <i className={`fas ${s.icon} text-[10px] md:text-xs`}></i>
                </div>
                <span className="text-[8px] md:text-[9px] font-black uppercase tracking-widest bg-white/20 px-1.5 py-0.5 rounded-md">{s.label}</span>
              </div>
              <p className="text-base md:text-2xl font-black mb-0.5 leading-none">{s.value}</p>
              <p className="text-[8px] md:text-[9px] font-bold uppercase tracking-wide opacity-80">{s.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl p-1 md:p-1.5 shadow-sm border border-gray-100 mb-3 md:mb-4 flex gap-1 overflow-x-auto">
        {[
          { id: 'all', label: 'All', count: stats?.total || 0, icon: 'fa-th-large' },
          { id: 'pending', label: 'Pending', count: stats?.pending || 0, icon: 'fa-clock' },
          { id: 'active', label: 'Active', count: stats?.active || 0, icon: 'fa-circle text-green-400' },
          { id: 'paused', label: 'Paused', count: stats?.paused || 0, icon: 'fa-pause' },
          { id: 'completed', label: 'Done', count: stats?.completed || 0, icon: 'fa-flag-checkered' },
          { id: 'stopped', label: 'Cancelled', count: stats?.stopped || 0, icon: 'fa-ban' },
        ].map(f => (
          <button
            key={f.id}
            onClick={() => handleFilterChange(f.id as any)}
            className={`flex items-center gap-1 md:gap-1.5 px-2.5 md:px-3 py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-black uppercase tracking-wide transition-all whitespace-nowrap flex-shrink-0 ${
              filter === f.id
                ? 'bg-[#2874f0] text-white shadow-md'
                : 'text-gray-500 hover:bg-gray-50 hover:text-gray-700'
            }`}
          >
            <i className={`fas ${f.icon} text-[9px]`}></i>
            {f.label}
            <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-black ${
              filter === f.id ? 'bg-white/25' : 'bg-gray-100 text-gray-500'
            }`}>{f.count}</span>
          </button>
        ))}
      </div>

        {totalCount > 0 && (
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 rounded-2xl p-2.5 md:p-3 mb-3 md:mb-4 flex flex-col md:flex-row md:items-center md:justify-between gap-2 shadow-lg border border-slate-700">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-wide text-white cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                className="w-3.5 h-3.5 rounded border-slate-500 text-[#2874f0] focus:ring-[#2874f0]"
              />
              Select All
            </label>
            {selectedVisibleCount > 0 && (
              <span className="text-[10px] font-bold text-slate-300 bg-slate-700 px-2 py-0.5 rounded-lg">
                {selectedVisibleCount} selected
              </span>
            )}
            <span className="text-[10px] font-bold text-slate-400">
              Page {currentPage}/{totalPages}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={handleBulkPause}
              disabled={selectedCampaignIds.length === 0 || isBulkDeleting || isBulkUpdating}
              className="px-2.5 py-1.5 rounded-lg text-[9px] md:text-[10px] font-black uppercase tracking-wide bg-slate-600 text-white disabled:opacity-40 hover:bg-slate-500 transition-colors"
            >
              <i className="fas fa-pause mr-1"></i>{isBulkUpdating ? '...' : 'Pause'}
            </button>
            <button
              onClick={handleBulkResume}
              disabled={selectedCampaignIds.length === 0 || isBulkDeleting || isBulkUpdating}
              className="px-2.5 py-1.5 rounded-lg text-[9px] md:text-[10px] font-black uppercase tracking-wide bg-blue-600 text-white disabled:opacity-40 hover:bg-blue-500 transition-colors"
            >
              <i className="fas fa-play mr-1"></i>{isBulkUpdating ? '...' : 'Resume'}
            </button>
            <button
              onClick={() => setSelectedCampaignIds([])}
              disabled={selectedCampaignIds.length === 0 || isBulkDeleting || isBulkUpdating}
              className="px-2.5 py-1.5 rounded-lg text-[9px] md:text-[10px] font-black uppercase tracking-wide bg-slate-700 text-slate-300 disabled:opacity-40 hover:bg-slate-600 transition-colors"
            >
              Clear
            </button>
            <button
              onClick={handleBulkDelete}
              disabled={selectedCampaignIds.length === 0 || isBulkDeleting || isBulkUpdating}
              className="px-2.5 py-1.5 rounded-lg text-[9px] md:text-[10px] font-black uppercase tracking-wide bg-gradient-to-r from-red-500 to-rose-600 text-white disabled:opacity-40 shadow-md"
            >
              <i className="fas fa-trash mr-1"></i>{isBulkDeleting ? 'Deleting...' : `Delete (${selectedCampaignIds.length})`}
            </button>
          </div>
        </div>
      )}

      {/* Campaigns List */}
      {pageLoading ? (
        <div className="py-16 flex flex-col items-center gap-3">
          <i className="fas fa-circle-notch fa-spin text-3xl text-[#2874f0]"></i>
          <p className="text-[11px] text-gray-400 font-bold uppercase tracking-wide">Loading campaigns...</p>
        </div>
      ) : totalCount === 0 ? (
        <div className="bg-white rounded-2xl p-8 md:p-14 text-center border border-gray-100 shadow-sm">
          <div className="w-14 h-14 md:w-20 md:h-20 rounded-2xl bg-gradient-to-br from-blue-50 to-blue-100 border border-blue-200 flex items-center justify-center mx-auto mb-4">
            <i className="fas fa-inbox text-2xl md:text-3xl text-blue-400"></i>
          </div>
          <p className="text-sm md:text-base font-black text-gray-700 mb-1">No campaigns found</p>
          <p className="text-[11px] text-gray-400 font-medium">Try selecting a different filter</p>
        </div>
      ) : (
        <>
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 md:gap-4">
          {campaigns.map(campaign => (
            <div key={campaign.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden hover:shadow-xl hover:shadow-blue-100/60 hover:-translate-y-0.5 hover:border-blue-200 transition-all duration-300 group shadow-sm">
              {/* Image with overlay */}
              <div className="relative h-24 md:h-40 bg-gradient-to-br from-gray-100 to-gray-200 overflow-hidden">
                <label className="absolute top-2 left-2 z-20 inline-flex items-center gap-1.5 bg-white/95 backdrop-blur-sm px-2 py-1 rounded-lg shadow-md border border-gray-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedCampaignIds.includes(campaign.id)}
                    onChange={() => toggleCampaignSelection(campaign.id)}
                    className="w-3.5 h-3.5 rounded border-gray-300 text-[#2874f0] focus:ring-[#2874f0]"
                  />
                  <span className="text-[8px] font-black uppercase tracking-wide text-gray-700">Select</span>
                </label>
                <img 
                  src={campaign.product.preview_image} 
                  alt={campaign.product.title} 
                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" 
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent"></div>
                
                {/* Status badges */}
                <div className="absolute top-2 right-2 flex flex-col gap-1.5">
                  {campaign.approval_status === 'pending' && (
                    <span className="bg-gradient-to-r from-yellow-400 to-orange-500 text-white text-[7px] font-black px-1.5 py-1 rounded-lg shadow-lg animate-pulse">
                      <i className="fas fa-clock mr-1"></i>Pending Approval
                    </span>
                  )}
                  {campaign.status === 'active' && campaign.approval_status === 'approved' && (
                    <span className="bg-gradient-to-r from-green-500 to-emerald-600 text-white text-[7px] font-black px-1.5 py-1 rounded-lg shadow-lg flex items-center gap-1">
                      <div className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></div>
                      <span>LIVE</span>
                    </span>
                  )}
                  {campaign.status === 'paused' && (
                    <span className="bg-gray-600 text-white text-[7px] font-black px-1.5 py-1 rounded-lg shadow-lg">
                      <i className="fas fa-pause mr-1"></i>Paused
                    </span>
                  )}
                  {campaign.status === 'completed' && (
                    <span className="bg-gradient-to-r from-blue-500 to-blue-600 text-white text-[7px] font-black px-1.5 py-1 rounded-lg shadow-lg">
                      <i className="fas fa-flag-checkered mr-1"></i>Completed
                    </span>
                  )}
                  {campaign.status === 'stopped' && (
                    <span className="bg-gradient-to-r from-gray-500 to-gray-600 text-white text-[7px] font-black px-1.5 py-1 rounded-lg shadow-lg">
                      <i className="fas fa-ban mr-1"></i>Cancelled
                    </span>
                  )}
                  {campaign.approval_status === 'rejected' && (
                    <span className="bg-gradient-to-r from-red-500 to-red-600 text-white text-[7px] font-black px-1.5 py-1 rounded-lg shadow-lg">
                      <i className="fas fa-times-circle mr-1"></i>Rejected
                    </span>
                  )}
                </div>

                {/* Days remaining badge */}
                <div className="absolute bottom-2 left-2 flex items-center gap-2">
                  <div className="bg-white/90 backdrop-blur-sm px-2.5 py-1 rounded-lg shadow-lg">
                    <p className="text-[8px] text-gray-600 font-bold uppercase">Time Left</p>
                    <p className="text-[11px] md:text-xs font-black text-gray-900">{campaign.daysRemaining} days</p>
                  </div>
                </div>
              </div>

              <div className="p-2 md:p-3.5 space-y-2 md:space-y-3">
                {/* Title & Seller */}
                <div>
                  <h3 className="font-black text-[11px] md:text-base text-gray-900 line-clamp-1 mb-0.5 group-hover:text-blue-600 transition-colors">{campaign.campaign_name}</h3>
                  <p className="text-[9px] md:text-[11px] text-gray-600 line-clamp-1 mb-1">{campaign.product.title}</p>
                  <div className="flex items-center gap-2 text-[9px] md:text-[10px] text-gray-500">
                    <div className="flex items-center gap-1 bg-gray-100 px-1.5 py-0.5 md:px-2 md:py-1 rounded-lg">
                      <i className="fas fa-store"></i>
                      <span className="font-bold line-clamp-1">{campaign.seller.store_name || campaign.seller.name}</span>
                    </div>
                  </div>
                </div>

                {/* Budget Progress */}
                <div className="bg-gradient-to-br from-gray-50 to-gray-100 rounded-xl p-1.5 md:p-2.5 border border-gray-200">
                  <div className="flex items-center justify-between text-[9px] md:text-xs mb-1">
                    <span className="text-gray-600 font-bold flex items-center gap-1">
                      <i className="fas fa-wallet text-gray-400"></i>
                      Budget Used
                    </span>
                    <span className="font-black text-gray-900 bg-white px-1.5 py-0.5 rounded">{campaign.budgetUsed}%</span>
                  </div>
                  <div className="w-full bg-gray-300 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-all duration-500 ${
                        parseInt(campaign.budgetUsed) >= 100 ? 'bg-gradient-to-r from-red-500 to-red-600' :
                        parseInt(campaign.budgetUsed) >= 80 ? 'bg-gradient-to-r from-orange-500 to-orange-600' :
                        'bg-gradient-to-r from-green-500 to-emerald-600'
                      }`}
                      style={{ width: `${Math.min(100, parseInt(campaign.budgetUsed))}%` }}
                    ></div>
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <p className="text-[8px] text-gray-600 font-bold">
                      ₹{campaign.spent_amount.toFixed(0)} / ₹{campaign.total_budget.toFixed(0)}
                    </p>
                    <p className="text-[8px] text-gray-500 font-medium">
                      ₹{(campaign.total_budget - campaign.spent_amount).toFixed(0)} left
                    </p>
                  </div>
                </div>

                {/* Performance Stats */}
                <div className="grid grid-cols-3 gap-1 md:gap-2 text-center">
                  <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg md:rounded-xl p-1 md:p-2 border border-blue-200">
                    <i className="fas fa-eye text-blue-500 text-[8px] md:text-[10px] mb-0.5"></i>
                    <p className="text-[10px] md:text-sm font-black text-blue-700">{campaign.unique_impressions.toLocaleString()}</p>
                    <p className="text-[7px] md:text-[8px] text-blue-600 font-bold uppercase">Views</p>
                  </div>
                  <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg md:rounded-xl p-1 md:p-2 border border-purple-200">
                    <i className="fas fa-mouse-pointer text-purple-500 text-[8px] md:text-[10px] mb-0.5"></i>
                    <p className="text-[10px] md:text-sm font-black text-purple-700">{campaign.unique_clicks}</p>
                    <p className="text-[7px] md:text-[8px] text-purple-600 font-bold uppercase">Clicks</p>
                  </div>
                  <div className="bg-gradient-to-br from-green-50 to-green-100 rounded-lg md:rounded-xl p-1 md:p-2 border border-green-200">
                    <i className="fas fa-chart-line text-green-500 text-[8px] md:text-[10px] mb-0.5"></i>
                    <p className="text-[10px] md:text-sm font-black text-green-700">{campaign.ctr}%</p>
                    <p className="text-[7px] md:text-[8px] text-green-600 font-bold uppercase">CTR</p>
                  </div>
                </div>

                {/* Placements */}
                <div>
                  <p className="text-[9px] text-gray-500 font-black uppercase mb-1 flex items-center gap-1">
                    <i className="fas fa-map-marker-alt"></i>
                    Placements ({(campaign.placements || []).length})
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {(campaign.placements || []).map((p: string, idx: number) => (
                      <span key={idx} className="bg-gradient-to-r from-gray-100 to-gray-200 text-gray-700 text-[7px] md:text-[8px] font-bold px-1.5 py-0.5 rounded-md border border-gray-300">
                        {p.replace('_', ' ')}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Actions */}
                {campaign.approval_status === 'pending' && (
                  <div className="flex gap-1.5 md:gap-2 pt-2 border-t border-gray-200">
                    <button
                      onClick={() => setApprovalModal({ open: true, campaign, action: 'approve' })}
                      className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 text-white py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-black hover:from-green-700 hover:to-emerald-700 transition-all shadow-md hover:shadow-xl"
                    >
                      <i className="fas fa-check mr-1.5"></i>Approve
                    </button>
                    <button
                      onClick={() => setApprovalModal({ open: true, campaign, action: 'reject' })}
                      className="flex-1 bg-gradient-to-r from-red-600 to-rose-600 text-white py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-black hover:from-red-700 hover:to-rose-700 transition-all shadow-md hover:shadow-xl"
                    >
                      <i className="fas fa-times mr-1.5"></i>Reject
                    </button>
                  </div>
                )}

                {campaign.status === 'active' && campaign.approval_status === 'approved' && (
                  <div className="flex gap-1.5 md:gap-2 pt-2 border-t border-gray-200">
                    <button
                      onClick={() => pauseCampaign(campaign.id)}
                      className="flex-1 bg-gradient-to-r from-gray-600 to-gray-700 text-white py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-black hover:from-gray-700 hover:to-gray-800 transition-all shadow-md hover:shadow-xl"
                    >
                      <i className="fas fa-pause mr-1.5"></i>Pause
                    </button>
                    <button
                      onClick={() => deleteCampaign(campaign)}
                      className="flex-1 bg-gradient-to-r from-gray-700 to-gray-800 text-white py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-black hover:from-gray-800 hover:to-gray-900 transition-all shadow-md hover:shadow-xl"
                    >
                      <i className="fas fa-trash mr-1.5"></i>Delete
                    </button>
                  </div>
                )}

                {campaign.status === 'paused' && (
                  <div className="flex gap-1.5 md:gap-2 pt-2 border-t border-gray-200">
                    <button
                      onClick={() => resumeCampaign(campaign.id)}
                      className="flex-1 bg-gradient-to-r from-blue-600 to-blue-700 text-white py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-black hover:from-blue-700 hover:to-blue-800 transition-all shadow-md hover:shadow-xl"
                    >
                      <i className="fas fa-play mr-1.5"></i>Resume
                    </button>
                    <button
                      onClick={() => deleteCampaign(campaign)}
                      className="flex-1 bg-gradient-to-r from-gray-700 to-gray-800 text-white py-1.5 md:py-2 rounded-xl text-[10px] md:text-[11px] font-black hover:from-gray-800 hover:to-gray-900 transition-all shadow-md hover:shadow-xl"
                    >
                      <i className="fas fa-trash mr-1.5"></i>Delete
                    </button>
                  </div>
                )}

                {(campaign.status === 'completed' || campaign.status === 'stopped') && (
                  <button
                    onClick={() => deleteCampaign(campaign)}
                    className="w-full bg-gradient-to-r from-gray-700 to-gray-800 text-white py-2 rounded-xl text-[11px] font-black hover:from-gray-800 hover:to-gray-900 transition-all shadow-md hover:shadow-xl mt-2.5 border-t border-gray-200 pt-2.5"
                  >
                    <i className="fas fa-trash mr-1.5"></i>Delete Campaign
                  </button>
                )}

                {campaign.rejection_reason && (
                  <div>
                    <div className="bg-gradient-to-br from-red-50 to-red-100 p-2.5 rounded-xl border border-red-200 shadow-sm mb-2.5">
                      <p className="text-[10px] font-black text-red-900 uppercase mb-1.5 flex items-center gap-1">
                        <i className="fas fa-exclamation-triangle"></i>
                        Rejection Reason
                      </p>
                      <p className="text-[11px] text-red-800 font-medium leading-relaxed">{campaign.rejection_reason}</p>
                    </div>
                    <button
                      onClick={() => deleteCampaign(campaign)}
                      className="w-full bg-gradient-to-r from-gray-700 to-gray-800 text-white py-2 rounded-xl text-[11px] font-black hover:from-gray-800 hover:to-gray-900 transition-all shadow-md hover:shadow-xl"
                    >
                      <i className="fas fa-trash mr-1.5"></i>Delete Campaign
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        {totalPages > 1 && (
          <div className="mt-6 bg-white rounded-2xl p-2 shadow-sm border border-gray-100 flex flex-wrap items-center justify-center gap-1">
            <button
              onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
              disabled={currentPage === 1 || pageLoading}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-50 border border-gray-200 text-gray-600 text-[11px] font-black uppercase tracking-wide disabled:opacity-30 hover:bg-blue-50 hover:text-[#2874f0] hover:border-blue-200 transition-all"
            >
              <i className="fas fa-chevron-left text-[9px]"></i>Prev
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
              <button
                key={page}
                onClick={() => handlePageChange(page)}
                disabled={pageLoading}
                className={`w-8 h-8 rounded-xl text-[11px] font-black transition-all ${
                  currentPage === page
                    ? 'bg-gradient-to-br from-[#2874f0] to-blue-600 text-white shadow-md shadow-blue-200'
                    : 'bg-gray-50 border border-gray-200 text-gray-500 hover:bg-blue-50 hover:text-[#2874f0] hover:border-blue-200'
                }`}
              >
                {page}
              </button>
            ))}
            <button
              onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
              disabled={currentPage === totalPages || pageLoading}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-50 border border-gray-200 text-gray-600 text-[11px] font-black uppercase tracking-wide disabled:opacity-30 hover:bg-blue-50 hover:text-[#2874f0] hover:border-blue-200 transition-all"
            >
              Next<i className="fas fa-chevron-right text-[9px] ml-0.5"></i>
            </button>
          </div>
        )}
        </>
      )}

      {/* Approval Modal */}
      {approvalModal.open && approvalModal.campaign && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-4 md:p-6 shadow-2xl">
            {approvalModal.action === 'approve' ? (
              <>
                <h2 className="text-xl md:text-2xl font-black text-gray-900 mb-3 md:mb-4 flex items-center gap-2">
                  <i className="fas fa-check-circle text-green-500"></i>
                  Approve Campaign?
                </h2>
                <p className="text-gray-600 mb-6 leading-relaxed">
                  Campaign "<strong className="text-gray-900">{approvalModal.campaign.campaign_name}</strong>" will be activated immediately and ads will start showing.
                </p>
                <div className="bg-gradient-to-br from-blue-50 to-blue-100 p-3 md:p-5 rounded-xl mb-4 md:mb-6 border-2 border-blue-200 shadow-sm">
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="bg-white/50 backdrop-blur-sm p-2.5 md:p-3 rounded-lg">
                      <p className="text-blue-600 font-black text-[10px] uppercase mb-1 flex items-center gap-1">
                        <i className="fas fa-wallet"></i>Budget
                      </p>
                      <p className="text-gray-900 font-black text-lg md:text-xl">₹{approvalModal.campaign.total_budget}</p>
                    </div>
                    <div className="bg-white/50 backdrop-blur-sm p-2.5 md:p-3 rounded-lg">
                      <p className="text-blue-600 font-black text-[10px] uppercase mb-1 flex items-center gap-1">
                        <i className="fas fa-clock"></i>Duration
                      </p>
                      <p className="text-gray-900 font-black text-lg md:text-xl">{approvalModal.campaign.daysRemaining} days</p>
                    </div>
                  </div>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => setApprovalModal({ open: false, campaign: null, action: 'approve' })}
                    disabled={isApproving}
                    className="flex-1 bg-gray-200 text-gray-700 py-3 rounded-xl font-black hover:bg-gray-300 transition-all hover:shadow-lg disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleApprove(approvalModal.campaign!)}
                    disabled={isApproving}
                    className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 text-white py-3 rounded-xl font-black hover:from-green-700 hover:to-emerald-700 transition-all shadow-md hover:shadow-xl disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isApproving ? (
                      <>
                        <i className="fas fa-spinner fa-spin"></i>
                        Approving...
                      </>
                    ) : (
                      <>
                        <i className="fas fa-check-circle"></i>
                        Approve & Activate
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-xl md:text-2xl font-black text-gray-900 mb-3 md:mb-4 flex items-center gap-2">
                  <i className="fas fa-times-circle text-red-500"></i>
                  Reject Campaign?
                </h2>
                <p className="text-gray-600 mb-4 leading-relaxed">
                  Campaign "<strong className="text-gray-900">{approvalModal.campaign.campaign_name}</strong>" will be rejected and the budget will be refunded to the seller.
                </p>
                <div className="bg-gradient-to-br from-yellow-50 to-orange-50 p-4 rounded-xl border-2 border-yellow-300 mb-6">
                  <div className="flex items-start gap-3 text-sm">
                    <i className="fas fa-exclamation-triangle text-yellow-600 mt-0.5"></i>
                    <div>
                      <p className="text-yellow-900 font-bold">Refund Notice</p>
                      <p className="text-yellow-800 text-xs">₹{approvalModal.campaign.total_budget} will be automatically refunded to the seller's wallet.</p>
                    </div>
                  </div>
                </div>
                <div className="mb-6">
                  <label className="block text-sm font-black text-gray-700 mb-2 flex items-center gap-1">
                    <i className="fas fa-comment-alt text-gray-500"></i>
                    Rejection Reason *
                  </label>
                  <textarea
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Explain why this campaign is being rejected..."
                    rows={4}
                    className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-all font-medium"
                  ></textarea>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setApprovalModal({ open: false, campaign: null, action: 'approve' });
                      setRejectionReason('');
                    }}
                    disabled={isApproving}
                    className="flex-1 bg-gray-200 text-gray-700 py-3 rounded-xl font-black hover:bg-gray-300 transition-all hover:shadow-lg disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleReject}
                    disabled={isApproving}
                    className="flex-1 bg-gradient-to-r from-red-600 to-rose-600 text-white py-3 rounded-xl font-black hover:from-red-700 hover:to-rose-700 transition-all shadow-md hover:shadow-xl disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isApproving ? (
                      <>
                        <i className="fas fa-spinner fa-spin"></i>
                        Rejecting...
                      </>
                    ) : (
                      <>
                        <i className="fas fa-ban"></i>
                        Reject & Refund
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
    </div>
  );
};
