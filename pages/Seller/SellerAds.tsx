import React, { useState, useEffect, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../../App.tsx';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

interface Campaign {
  id: string;
  campaign_name: string;
  product_id: string;
  billing_model?: 'cpm' | 'cpc';
  total_budget: number;
  spent_amount: number;
  daily_budget: number | null;
  placements: string[];
  locked_cpm_rates?: Record<string, number>; // CPM rates locked at campaign creation
  locked_cpc_rates?: Record<string, number>; // CPC rates locked at campaign creation
  status: string;
  approval_status: string;
  impressions: number;
  unique_impressions: number;
  clicks: number;
  unique_clicks: number;
  start_date: string;
  end_date: string;
  rejection_reason?: string;
}

interface PlacementStats {
  impressions: number;
  clicks: number;
  impressionRate: number;
}

export const SellerAds: React.FC = () => {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const [products, setProducts] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [adsSettings, setAdsSettings] = useState<any>(null);
  const [currentStep, setCurrentStep] = useState(1); // 1: Select Product, 2: Select Placements, 3: Preview & Launch
  const [placementStats, setPlacementStats] = useState<Record<string, PlacementStats>>({});
  const [showProductSelector, setShowProductSelector] = useState(false);
  
  // Campaign form state
  const [campaignName, setCampaignName] = useState('');
  const [totalBudget, setTotalBudget] = useState(0);
  const [dailyBudget, setDailyBudget] = useState<number | null>(null);
  const [duration, setDuration] = useState(0);
  const [selectedPlacements, setSelectedPlacements] = useState<string[]>(['home']);
  const [billingModel, setBillingModel] = useState<'cpm' | 'cpc'>('cpm');
  const [creating, setCreating] = useState(false);
  
  const [stats, setStats] = useState({
    activeCampaigns: 0,
    totalSpent: 0,
    totalImpressions: 0,
    totalClicks: 0
  });

  const placementOptions = [
    { 
      id: 'home', 
      label: 'Home Page', 
      icon: 'fa-home', 
      desc: 'Main homepage banner at top section',
      cpm: 35
    },
    { 
      id: 'search', 
      label: 'Search Results', 
      icon: 'fa-search', 
      desc: 'Featured in search result listings',
      cpm: 45
    },
    { 
      id: 'product_details', 
      label: 'Product Details', 
      icon: 'fa-box', 
      desc: 'Sidebar on product detail pages',
      cpm: 55
    },
    { 
      id: 'related_products', 
      label: 'Related Products', 
      icon: 'fa-layer-group', 
      desc: 'In related products carousel',
      cpm: 40
    },
    { 
      id: 'dashboard', 
      label: 'User Dashboard', 
      icon: 'fa-chart-line', 
      desc: 'Dashboard recommendations widget',
      cpm: 60
    },
    { 
      id: 'category', 
      label: 'Category Pages', 
      icon: 'fa-tags', 
      desc: 'Featured in category browsing',
      cpm: 50
    }
  ];

  useEffect(() => {
    if (user?.id) {
      fetchData();
      fetchAdsSettings();
    }
  }, [user]);

  const fetchAdsSettings = async () => {
    try {
      const { data } = await robustFetch<any[]>(supabase.from('ads_settings').select('*'));
      if (data) {
        const settings: any = {};
        data.forEach(row => {
          settings[row.key] = row.value;
        });
        setAdsSettings(settings);
      }
    } catch (err) {
      console.error('Failed to fetch settings:', err);
    }
  };

  const openTopupModal = (amount?: number) => {
    toast.success('Redirecting to Wallet...');
    navigate('/seller/wallet');
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch wallet balance
      const { data: userData } = await robustFetch<any>(
        supabase.from('users').select('wallet_balance').eq('id', user?.id).single()
      );
      setBalance(userData?.wallet_balance || 0);

      // Fetch products
      const { data: productData } = await robustFetch<any[]>(
        supabase.from('products').select('*').eq('seller_id', user?.id).eq('is_verified', true)
      );
      setProducts(productData || []);

      // Fetch campaigns
      const { data: campaignData } = await robustFetch<Campaign[]>(
        supabase.from('ads_campaigns').select('*').eq('seller_id', user?.id).order('created_at', { ascending: false })
      );
      setCampaigns(campaignData || []);

      // Calculate stats
      if (campaignData) {
        const active = campaignData.filter(c => c.status === 'active').length;
        const spent = campaignData.reduce((sum, c) => sum + (c.spent_amount || 0), 0);
        const impressions = campaignData.reduce((sum, c) => sum + (c.unique_impressions || c.impressions || 0), 0);
        const clicks = campaignData.reduce((sum, c) => sum + (c.clicks || 0), 0);
        setStats({ activeCampaigns: active, totalSpent: spent, totalImpressions: impressions, totalClicks: clicks });
      }
    } catch (err: any) {
      console.error('Fetch error:', err);
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  const openCampaignModal = async (product: any) => {
    // Check if this product already has an active campaign
    const existingCampaign = campaigns.find(c => c.product_id === product.id && c.status === 'active');
    if (existingCampaign) {
      toast.error(`"${product.title}" already has an active campaign. Wait until it pauses or ends before creating a new one.`);
      return;
    }
    
    // Refresh settings to get latest admin pricing
    await fetchAdsSettings();
    
    setSelectedProduct(product);
    setCampaignName(`${product.title} - Promotion`);
    setCurrentStep(1); // Start from step 1
    setShowProductSelector(false);
    setIsModalOpen(true);
  };

  const changeProduct = (product: any) => {
    setSelectedProduct(product);
    setCampaignName(`${product.title} - Promotion`);
    setShowProductSelector(false);
  };

  const closeModalAndReset = () => {
    setIsModalOpen(false);
    setCurrentStep(1);
    resetForm();
  };

  const goToNextStep = () => {
    if (currentStep === 1) {
      // Step 1: Product selection (auto move to step 2)
      setCurrentStep(2);
    } else if (currentStep === 2) {
      // Step 2: Placement selection
      if (selectedPlacements.length === 0) {
        toast.error('Please select at least one placement');
        return;
      }
      setCurrentStep(3);
    }
  };

  const goToPreviousStep = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  const togglePlacement = (placementId: string) => {
    setSelectedPlacements(prev =>
      prev.includes(placementId)
        ? prev.filter(p => p !== placementId)
        : [...prev, placementId]
    );
  };

  // Get CPM from settings for a specific placement
  const getCPMForPlacement = (placementId: string): number => {
    const pricing = adsSettings?.pricing;
    if (!pricing) return 35; // fallback
    
    switch (placementId) {
      case 'home': return pricing.home_page_cpm || 35;
      case 'search': return pricing.search_results_cpm || 35;
      case 'product_details': return pricing.product_page_cpm || 35;
      case 'related_products': return pricing.related_products_cpm || 35;
      case 'dashboard': return pricing.dashboard_cpm || 35;
      case 'category': return pricing.default_cpm || 35;
      default: return pricing.default_cpm || 35;
    }
  };

  // Get CPC from settings for a specific placement
  const getCPCForPlacement = (placementId: string): number => {
    const pricing = adsSettings?.pricing;
    if (!pricing) return 5; // fallback

    switch (placementId) {
      case 'home': return pricing.home_page_cpc || 5;
      case 'search': return pricing.search_results_cpc || 5;
      case 'product_details': return pricing.product_page_cpc || 5;
      case 'related_products': return pricing.related_products_cpc || 5;
      case 'dashboard': return pricing.dashboard_cpc || 5;
      case 'category': return pricing.default_cpc || 5;
      default: return pricing.default_cpc || 5;
    }
  };

  const getRateForPlacement = (placementId: string): number => {
    return billingModel === 'cpc' ? getCPCForPlacement(placementId) : getCPMForPlacement(placementId);
  };

  const estimateImpressionsFromBudget = () => {
    if (selectedPlacements.length === 0) return 0;

    // Calculate average rate across selected placements.
    let totalRate = 0;
    selectedPlacements.forEach(placement => {
      totalRate += getRateForPlacement(placement);
    });
    const avgRate = totalRate / selectedPlacements.length;

    if (billingModel === 'cpc') {
      // For CPC campaigns, budget maps directly to estimated clicks.
      return Math.floor(totalBudget / avgRate);
    }

    // For CPM campaigns, convert budget to impressions.
    return Math.floor((totalBudget / avgRate) * 1000);
  };

  // Calculate cost breakdown by placement
  const calculateCostBreakdown = () => {
    const breakdown: Record<string, { units: number; cost: number; rate: number }> = {};
    
    if (selectedPlacements.length === 0) return breakdown;
    
    // Get aggregate rate using active billing model.
    let totalRate = 0;
    selectedPlacements.forEach(placement => {
      totalRate += getRateForPlacement(placement);
    });

    // Allocate budget and estimated outcomes per placement.
    selectedPlacements.forEach(placement => {
      const rate = getRateForPlacement(placement);

      // Cost proportion based on active model rate.
      const proportionOfBudget = totalRate > 0 ? rate / totalRate : 0;
      const allocatedBudget = totalBudget * proportionOfBudget;

      const units = billingModel === 'cpc'
        ? Math.floor(rate > 0 ? allocatedBudget / rate : 0)
        : Math.floor(rate > 0 ? (allocatedBudget / rate) * 1000 : 0);

      breakdown[placement] = {
        units,
        cost: Math.round(allocatedBudget),
        rate
      };
    });
    
    return breakdown;
  };

  // Get total estimated spend
  const getTotalEstimatedSpend = () => {
    const breakdown = calculateCostBreakdown();
    return Object.values(breakdown).reduce((sum, item) => sum + item.cost, 0);
  };

  const createCampaign = async () => {
    if (!selectedProduct) return;
    
    // Validation checks
    if (!campaignName.trim()) return toast.error('Please enter campaign name');
    if (selectedPlacements.length === 0) return toast.error('Please select at least one placement');
    if (totalBudget <= 0) return toast.error('Please enter valid budget amount');
    if (!Number.isFinite(totalBudget)) return toast.error('Invalid budget amount');
    if (duration <= 0) return toast.error('Please enter valid duration (1-90 days)');
    if (duration > 90) return toast.error('Duration cannot exceed 90 days');
    
    const minBudget = adsSettings?.approval?.min_budget || 100;
    if (totalBudget < minBudget) return toast.error(`Minimum budget is ₹${minBudget}`);
    
    // Use admin-set budget
    const actualSpend = totalBudget;
    
    if (actualSpend > balance) {
      toast.error('Insufficient balance. Please add funds in your wallet.');
      return;
    }

    const activeCampaignsCount = campaigns.filter(c => c.status === 'active' || c.status === 'pending').length;
    const maxAllowed = adsSettings?.limits?.max_active_campaigns_per_seller || 5;
    if (activeCampaignsCount >= maxAllowed) {
      return toast.error(`You can only have ${maxAllowed} active campaigns at a time`);
    }

    // Check if this product already has an active campaign
    const existingCampaign = campaigns.find(c => c.product_id === selectedProduct.id && c.status === 'active');
    if (existingCampaign) {
      return toast.error(`"${selectedProduct.title}" already has an active campaign. Wait until it pauses or ends before creating a new one.`);
    }

    setCreating(true);
    try {
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + duration);
      const autoApprove = adsSettings?.approval?.auto_approve || false;

      // Step 1: Deduct actual budget from wallet with verification
      const newBalance = balance - actualSpend;
      const { error: walletError } = await supabase
        .from('users')
        .update({ wallet_balance: newBalance })
        .eq('id', user?.id);

      if (walletError) {
        console.error('Wallet deduction error:', walletError);
        throw new Error('Failed to deduct budget from wallet: ' + walletError.message);
      }

      // Step 2: Verify wallet was updated
      const { data: verifyWallet, error: verifyWalletErr } = await supabase
        .from('users')
        .select('wallet_balance')
        .eq('id', user?.id)
        .single();

      if (verifyWalletErr || verifyWallet?.wallet_balance !== newBalance) {
        console.error('Wallet verification failed:', verifyWallet);
        throw new Error('Wallet update verification failed. Please try again.');
      }

      // Step 3: Create campaign with actual spend and lock current CPM rates
      // Lock CPM rates to prevent retroactive changes when admin updates pricing
      const lockedCpmRates: Record<string, number> = {};
      const lockedCpcRates: Record<string, number> = {};
      selectedPlacements.forEach(placement => {
        lockedCpmRates[placement] = getCPMForPlacement(placement);
        lockedCpcRates[placement] = getCPCForPlacement(placement);
      });

      const { data: campaign, error: campaignError } = await supabase
        .from('ads_campaigns')
        .insert({
          campaign_name: campaignName,
          product_id: selectedProduct.id,
          seller_id: user?.id,
          total_budget: actualSpend,
          daily_budget: dailyBudget,
          placements: selectedPlacements,
          billing_model: billingModel,
          locked_cpm_rates: lockedCpmRates,
          locked_cpc_rates: lockedCpcRates,
          start_date: new Date().toISOString(),
          end_date: endDate.toISOString(),
          status: autoApprove ? 'active' : 'pending',
          approval_status: autoApprove ? 'approved' : 'pending',
          spent_amount: 0,
          impressions: 0,
          unique_impressions: 0,
          clicks: 0,
          unique_clicks: 0
        })
        .select()
        .single();

      if (campaignError) {
        console.error('Campaign creation error:', campaignError);
        // Rollback wallet
        await supabase.from('users').update({ wallet_balance: balance }).eq('id', user?.id);
        throw new Error('Failed to create campaign: ' + campaignError.message);
      }

      if (!campaign?.id) {
        throw new Error('Campaign created but ID not returned. Please refresh and verify.');
      }

      // Step 4: If auto-approved, update product featured status
      if (autoApprove) {
        const { error: productError } = await supabase
          .from('products')
          .update({
            is_featured: true,
            featured_until: endDate.toISOString(),
            ad_impressions: 0,
            ad_clicks: 0
          })
          .eq('id', selectedProduct.id);

        if (productError) console.warn('Product update warning:', productError);
      }

      // Step 5: Log transaction
      const { error: logError } = await supabase.from('admin_wallet_logs').insert({
        seller_id: user?.id,
        type: 'debit',
        amount: actualSpend,
        reason: `Ad campaign: ${campaignName}`,
        admin_id: null
      });

      if (logError) console.warn('Transaction log warning:', logError);

      // Step 6: Update local state
      setBalance(newBalance);

      // Success message
      if (autoApprove) {
        toast.success('🎉 Campaign created and activated!');
      } else {
        toast.success('✓ Campaign created! Waiting for admin approval.');
      }

      setIsModalOpen(false);
      resetForm();
      
      // Refresh data
      await fetchData();
      
    } catch (err: any) {
      console.error('Campaign creation error:', err);
      toast.error(err.message || 'Failed to create campaign');
    } finally {
      setCreating(false);
    }
  };

  const resetForm = () => {
    setCampaignName('');
    setTotalBudget(0);
    setDailyBudget(null);
    setDuration(0);
    setSelectedPlacements(['home']);
    setBillingModel('cpm');
    setSelectedProduct(null);
    setCurrentStep(1);
  };

  // Render ad preview for each placement
  const renderAdPreview = (placementId: string, product: any) => {
    // Individual ad card - same design as AdComponent.tsx
    const adCard = (
      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden hover:shadow-lg transition group">
        {/* AD Badge */}
        <div className="absolute top-1 left-1 z-10 bg-blue-600 text-white text-[8px] font-bold px-2 py-1 rounded uppercase tracking-wider">
          AD
        </div>
        
        {/* Product Image */}
        <div className="h-28 bg-gray-50 flex items-center justify-center p-2 relative">
          <img src={product?.preview_image} alt="Ad" className="max-h-full max-w-full object-contain" />
          
          {/* Wishlist Heart */}
          <button className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white shadow-md flex items-center justify-center text-gray-300 text-xs">
            <i className="far fa-heart"></i>
          </button>
        </div>
        
        {/* Product Info */}
        <div className="p-2">
          <h3 className="text-[11px] font-black text-gray-800 line-clamp-1 mb-1">{product?.title}</h3>
          
          {/* Category Badge */}
          <div className="text-[8px] font-black text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded inline-block mb-2 uppercase">
            {product?.category || 'Product'}
          </div>
          
          {/* Price */}
          <div className="mt-1">
            <p className="text-sm font-black text-gray-900">₹{product?.price}</p>
            {product?.original_price && product.original_price > product.price && (
              <p className="text-[9px] text-gray-400 line-through">₹{product?.original_price}</p>
            )}
          </div>
        </div>
      </div>
    );

    switch (placementId) {
      case 'home':
        return (
          <div className="bg-white border border-gray-100 rounded-2xl p-3 shadow-sm">
            <div className="border-b border-gray-200 pb-2 mb-3">
              <p className="text-xs font-black text-gray-600 flex items-center gap-1">
                <i className="fas fa-star text-yellow-500"></i> FEATURED PRODUCTS
              </p>
              <p className="text-[9px] text-gray-400 uppercase font-bold mt-1">Sponsored</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {adCard}
              {adCard}
              {adCard}
            </div>
          </div>
        );

      case 'search':
        return (
          <div className="bg-white border border-gray-100 rounded-2xl p-3 shadow-sm">
            <div className="border-b border-gray-200 pb-2 mb-3">
              <p className="text-xs font-black text-gray-600 flex items-center gap-1">
                <i className="fas fa-ad text-blue-500"></i> SPONSORED RESULTS
              </p>
              <p className="text-[9px] text-gray-400 uppercase font-bold mt-1">Ads</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {adCard}
              {adCard}
            </div>
          </div>
        );

      case 'product_details':
        return (
          <div className="bg-white border border-gray-100 rounded-2xl p-3 shadow-sm">
            <div className="border-b border-gray-200 pb-2 mb-3">
              <p className="text-xs font-black text-gray-600 flex items-center gap-1">
                <i className="fas fa-lightbulb text-yellow-500"></i> RECOMMENDED FOR YOU
              </p>
              <p className="text-[9px] text-gray-400 uppercase font-bold mt-1">Sponsored</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {adCard}
              {adCard}
            </div>
          </div>
        );

      case 'related_products':
        return (
          <div className="bg-white border border-gray-100 rounded-2xl p-3 shadow-sm">
            <div className="border-b border-gray-200 pb-2 mb-3">
              <p className="text-xs font-black text-gray-600 flex items-center gap-1">
                <i className="fas fa-lightbulb text-yellow-500"></i> RECOMMENDED FOR YOU
              </p>
              <p className="text-[9px] text-gray-400 uppercase font-bold mt-1">Sponsored</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {adCard}
            </div>
          </div>
        );

      case 'dashboard':
        return (
          <div className="bg-white border border-gray-100 rounded-2xl p-3 shadow-sm">
            <div className="border-b border-gray-200 pb-2 mb-3">
              <p className="text-xs font-black text-gray-600 flex items-center gap-1">
                <i className="fas fa-sparkles text-purple-500"></i> PERSONALIZED FOR YOU
              </p>
              <p className="text-[9px] text-gray-400 uppercase font-bold mt-1">Sponsored</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {adCard}
              {adCard}
            </div>
          </div>
        );

      case 'category':
        return (
          <div className="bg-white border border-gray-100 rounded-2xl p-3 shadow-sm">
            <div className="border-b border-gray-200 pb-2 mb-3">
              <p className="text-xs font-black text-gray-600 flex items-center gap-1">
                <i className="fas fa-ad text-blue-500"></i> SPONSORED RESULTS
              </p>
              <p className="text-[9px] text-gray-400 uppercase font-bold mt-1">Ads</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {adCard}
              {adCard}
            </div>
          </div>
        );

      default:
        return null;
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
      fetchData();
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
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to resume campaign');
      console.error('Resume campaign error:', err);
    }
  };

  if (loading) {
    return (
      <div className="py-20 flex justify-center">
        <i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
    <div className="max-w-7xl mx-auto px-2.5 md:px-4 py-3 md:py-5 pb-20 md:pb-24">
      {/* Header */}
      <div className="relative rounded-2xl md:rounded-3xl bg-gradient-to-r from-[#0f2a7a] via-[#2874f0] to-[#0e88d3] p-3 md:p-5 mb-4 md:mb-6 overflow-hidden shadow-xl">
        <div className="absolute inset-0 opacity-20">
          <div className="absolute -top-10 right-2 md:right-8 w-40 md:w-52 h-40 md:h-52 rounded-full bg-white"></div>
          <div className="absolute -bottom-12 left-1/3 w-24 md:w-36 h-24 md:h-36 rounded-full bg-white"></div>
        </div>
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 md:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 md:w-11 md:h-11 rounded-xl md:rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center shadow-inner">
              <i className="fas fa-bullhorn text-white text-sm md:text-lg"></i>
            </div>
            <div>
              <h1 className="text-base md:text-2xl font-black text-white tracking-tight">Ad Campaigns</h1>
              <p className="text-[10px] md:text-xs text-blue-100 mt-0.5 uppercase tracking-wider font-bold">
                Promote your products across the platform
              </p>
            </div>
          </div>
          <div className="bg-white/95 backdrop-blur-sm border border-white rounded-xl px-3 md:px-4 py-2 shadow-lg w-full sm:w-auto">
            <p className="text-[9px] md:text-[10px] text-green-700 font-black uppercase tracking-wide">Wallet Balance</p>
            <p className="text-lg md:text-xl font-black text-green-700 leading-tight">₹{balance.toFixed(0)}</p>
            <button
              onClick={() => openTopupModal()}
              className="mt-2 w-full bg-gradient-to-r from-green-600 to-emerald-600 text-white px-3 py-1.5 rounded-lg text-[10px] md:text-xs font-black hover:opacity-95 transition"
            >
              <i className="fas fa-plus mr-1"></i>Add Funds
            </button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3 mb-4 md:mb-6">
        <div className="relative bg-gradient-to-br from-blue-500 to-blue-600 rounded-2xl p-2.5 md:p-3.5 text-white shadow-lg overflow-hidden">
          <div className="absolute -top-4 -right-4 w-12 h-12 rounded-full bg-white/20"></div>
          <div className="flex items-center justify-between mb-2">
            <i className="fas fa-bullhorn text-base md:text-xl opacity-80"></i>
          </div>
          <p className="text-base md:text-2xl font-black">{stats.activeCampaigns}</p>
          <p className="text-[8px] md:text-xs font-bold uppercase opacity-90">Active</p>
        </div>

        <div className="relative bg-gradient-to-br from-purple-500 to-purple-600 rounded-2xl p-2.5 md:p-3.5 text-white shadow-lg overflow-hidden">
          <div className="absolute -top-4 -right-4 w-12 h-12 rounded-full bg-white/20"></div>
          <div className="flex items-center justify-between mb-2">
            <i className="fas fa-eye text-base md:text-xl opacity-80"></i>
          </div>
          <p className="text-base md:text-xl font-black">{stats.totalImpressions.toLocaleString()}</p>
          <p className="text-[8px] md:text-xs font-bold uppercase opacity-90">Impressions</p>
        </div>

        <div className="relative bg-gradient-to-br from-pink-500 to-pink-600 rounded-2xl p-2.5 md:p-3.5 text-white shadow-lg overflow-hidden">
          <div className="absolute -top-4 -right-4 w-12 h-12 rounded-full bg-white/20"></div>
          <div className="flex items-center justify-between mb-2">
            <i className="fas fa-mouse-pointer text-base md:text-xl opacity-80"></i>
          </div>
          <p className="text-base md:text-xl font-black">{stats.totalClicks}</p>
          <p className="text-[8px] md:text-xs font-bold uppercase opacity-90">Clicks</p>
        </div>

        <div className="relative bg-gradient-to-br from-green-500 to-green-600 rounded-2xl p-2.5 md:p-3.5 text-white shadow-lg overflow-hidden">
          <div className="absolute -top-4 -right-4 w-12 h-12 rounded-full bg-white/20"></div>
          <div className="flex items-center justify-between mb-2">
            <i className="fas fa-rupee-sign text-base md:text-xl opacity-80"></i>
          </div>
          <p className="text-base md:text-xl font-black">₹{stats.totalSpent.toFixed(0)}</p>
          <p className="text-[8px] md:text-xs font-bold uppercase opacity-90">Spent</p>
        </div>
      </div>

      {/* Quick Create Campaign Section - TOP OF PAGE */}
      <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl border border-blue-200 p-3.5 md:p-6 mb-5 md:mb-7 shadow-md">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-base md:text-xl font-black text-gray-900 mb-1 md:mb-2">Launch New Campaign</h2>
            <p className="text-xs md:text-sm text-gray-600 flex items-center gap-2">
              <i className="fas fa-rocket text-blue-600"></i>
              Promote your products and reach more customers
            </p>
          </div>
          {products.length > 0 ? (
            <button
              onClick={() => {
                if (products.length > 0) {
                  openCampaignModal(products[0]);
                } else {
                  toast.error('No verified products available');
                }
              }}
              className="w-full md:w-auto bg-gradient-to-r from-[#0f2a7a] to-[#2874f0] text-white px-4.5 md:px-6 py-2.5 md:py-3 rounded-xl font-black text-xs md:text-sm hover:shadow-lg transition-all flex items-center justify-center md:justify-start gap-2.5 shadow-md"
            >
              <i className="fas fa-plus"></i>
              Get Started
            </button>
          ) : (
            <div className="text-right">
              <p className="text-gray-600 text-sm">No verified products available</p>
              <p className="text-xs text-gray-500">Verify products first to create ads</p>
            </div>
          )}
        </div>
      </div>

      {/* Your Products - QUICK SELECTION */}
      {products.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 p-3 md:p-5 mb-5 md:mb-7 shadow-sm">
          <h2 className="text-lg md:text-xl font-black text-gray-900 mb-3 md:mb-4 flex items-center gap-2">
            <i className="fas fa-cube text-blue-600"></i>
            Your Verified Products
          </h2>
          <p className="text-xs md:text-sm text-gray-600 mb-3 md:mb-4">Click on a product to quickly create a campaign:</p>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-4">
            {products.map(product => {
              const hasActiveCampaign = campaigns.some(c => c.product_id === product.id && c.status === 'active');
              
              return (
                <div 
                  key={product.id} 
                  onClick={() => !hasActiveCampaign && openCampaignModal(product)}
                  className={`border-2 rounded-xl p-2 md:p-3 transition-all ${
                    hasActiveCampaign
                      ? 'border-red-200 bg-red-50 opacity-60 cursor-not-allowed'
                      : 'border-gray-200 hover:border-blue-500 hover:shadow-lg hover:-translate-y-0.5 cursor-pointer group'
                  }`}
                >
                  <div className="relative">
                    <img 
                      src={product.preview_image} 
                      alt={product.title} 
                      className="w-full h-20 md:h-24 object-cover rounded-lg mb-2 group-hover:shadow-md transition" 
                    />
                    {hasActiveCampaign && (
                      <div className="absolute top-1 right-1 bg-red-500 text-white text-[9px] px-1.5 py-0.5 rounded-full font-bold">
                        <i className="fas fa-bullhorn text-[8px]"></i> LIVE
                      </div>
                    )}
                  </div>
                  <h3 className={`font-bold line-clamp-2 text-xs md:text-sm mb-1 ${hasActiveCampaign ? 'text-gray-500' : 'text-gray-900 group-hover:text-blue-600'}`}>
                    {product.title}
                  </h3>
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-green-600 font-bold text-xs md:text-sm">₹{product.price}</p>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!hasActiveCampaign) openCampaignModal(product);
                      }}
                      disabled={hasActiveCampaign}
                      className={`px-2 md:px-3 py-1 md:py-1.5 rounded-lg text-xs font-bold transition ${
                        hasActiveCampaign
                          ? 'bg-gray-400 text-gray-200 cursor-not-allowed'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      <i className="fas fa-bullhorn"></i>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {campaigns.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 p-2.5 md:p-5 mb-5 md:mb-7 shadow-sm">
          <h2 className="text-lg md:text-xl font-black text-gray-900 mb-3 md:mb-4">Your Campaigns</h2>
          <div className="space-y-3 md:space-y-4">
            {campaigns.map(campaign => {
              const product = products.find(p => p.id === campaign.product_id);
              const ctr = campaign.unique_impressions > 0 ? ((campaign.unique_clicks / campaign.unique_impressions) * 100).toFixed(2) : '0.00';
              const budgetUsed = campaign.total_budget > 0 ? ((campaign.spent_amount / campaign.total_budget) * 100).toFixed(0) : '0';
              const daysRemaining = Math.max(0, Math.ceil((new Date(campaign.end_date).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)));
              const isBudgetExhausted = campaign.spent_amount >= campaign.total_budget;

              return (
                <div key={campaign.id} className={`border-2 rounded-2xl p-2.5 md:p-4 flex flex-col md:flex-row gap-2.5 md:gap-3.5 transition-all duration-300 hover:shadow-xl hover:-translate-y-0.5 ${
                  isBudgetExhausted ? 'border-red-300 bg-gradient-to-br from-red-50/50 to-red-100/30' : 'border-gray-200 bg-white hover:border-blue-300'
                }`}>
                  <div className="flex-shrink-0">
                    <div className="relative w-18 h-18 md:w-22 md:h-22 rounded-xl overflow-hidden shadow-md">
                      <img src={product?.preview_image} alt={product?.title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent"></div>
                    </div>
                  </div>
                  
                  <div className="flex-grow space-y-2 md:space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-black text-gray-900 text-sm md:text-base mb-0.5 md:mb-1 line-clamp-1">{campaign.campaign_name}</h3>
                        <p className="text-[10px] md:text-xs text-gray-600 font-medium line-clamp-1">{product?.title}</p>
                        <span className="inline-flex mt-1 bg-gray-100 text-gray-700 text-[8px] md:text-[9px] font-black px-2 py-0.5 rounded-lg uppercase tracking-wide">
                          {campaign.billing_model === 'cpc' ? 'CPC' : 'CPM'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-1 items-end flex-shrink-0">
                        {isBudgetExhausted && (
                          <span className="bg-gradient-to-r from-red-500 to-red-600 text-white text-[8px] font-black px-2 py-0.5 rounded-lg shadow-md whitespace-nowrap">
                            <i className="fas fa-exclamation-circle mr-0.5"></i>Exhausted
                          </span>
                        )}
                        {campaign.approval_status === 'pending' && (
                          <span className="bg-gradient-to-r from-yellow-400 to-orange-500 text-white text-[8px] font-black px-2 py-0.5 rounded-lg shadow-md animate-pulse whitespace-nowrap">
                            <i className="fas fa-clock mr-0.5"></i>Pending
                          </span>
                        )}
                        {campaign.status === 'active' && campaign.approval_status === 'approved' && !isBudgetExhausted && (
                          <span className="bg-gradient-to-r from-green-500 to-emerald-600 text-white text-[8px] font-black px-2 py-0.5 rounded-lg shadow-md flex items-center gap-1 whitespace-nowrap">
                            <div className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></div>
                            <span>LIVE</span>
                          </span>
                        )}
                        {campaign.status === 'paused' && (
                          <span className="bg-gray-600 text-white text-[8px] font-black px-2 py-0.5 rounded-lg shadow-md whitespace-nowrap">
                            <i className="fas fa-pause mr-0.5"></i>Paused
                          </span>
                        )}
                        {campaign.status === 'completed' && (
                          <span className="bg-gradient-to-r from-blue-500 to-blue-600 text-white text-[8px] font-black px-2 py-0.5 rounded-lg shadow-md whitespace-nowrap">
                            <i className="fas fa-flag-checkered mr-0.5"></i>Done
                          </span>
                        )}
                        {campaign.approval_status === 'rejected' && (
                          <span className="bg-gradient-to-r from-red-500 to-red-600 text-white text-[8px] font-black px-2 py-0.5 rounded-lg shadow-md whitespace-nowrap">
                            <i className="fas fa-times mr-0.5"></i>Rejected
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2 md:gap-2 text-center">
                      <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl p-2 md:p-3 border border-blue-200">
                        <i className="fas fa-eye text-blue-500 text-xs mb-0.5 md:mb-1"></i>
                        <p className="text-xs md:text-base font-black text-blue-700">{campaign.unique_impressions.toLocaleString()}</p>
                        <p className="text-[7px] md:text-[8px] text-blue-600 font-bold uppercase">Impressions</p>
                      </div>
                      <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-xl p-2 md:p-3 border border-purple-200">
                        <i className="fas fa-mouse-pointer text-purple-500 text-xs mb-0.5 md:mb-1"></i>
                        <p className="text-xs md:text-base font-black text-purple-700">{campaign.unique_clicks}</p>
                        <p className="text-[7px] md:text-[8px] text-purple-600 font-bold uppercase">Clicks</p>
                      </div>
                      <div className="bg-gradient-to-br from-green-50 to-green-100 rounded-xl p-2 md:p-3 border border-green-200">
                        <i className="fas fa-chart-line text-green-500 text-xs mb-0.5 md:mb-1"></i>
                        <p className="text-xs md:text-base font-black text-green-700">{ctr}%</p>
                        <p className="text-[7px] md:text-[8px] text-green-600 font-bold uppercase">CTR</p>
                      </div>
                      <div className="bg-gradient-to-br from-orange-50 to-orange-100 rounded-xl p-2 md:p-3 border border-orange-200">
                        <i className="fas fa-wallet text-orange-500 text-xs mb-0.5 md:mb-1"></i>
                        <p className="text-xs md:text-base font-black text-orange-700">₹{campaign.spent_amount.toFixed(0)}</p>
                        <p className="text-[7px] md:text-[8px] text-orange-600 font-bold uppercase">Spent</p>
                      </div>
                      <div className="bg-gradient-to-br from-pink-50 to-pink-100 rounded-xl p-2 md:p-3 border border-pink-200">
                        <i className="fas fa-calendar text-pink-500 text-xs mb-0.5 md:mb-1"></i>
                        <p className="text-xs md:text-base font-black text-pink-700">{daysRemaining}d</p>
                        <p className="text-[7px] md:text-[8px] text-pink-600 font-bold uppercase">Remaining</p>
                      </div>
                    </div>

                    <div className="bg-gradient-to-br from-gray-50 to-gray-100 rounded-xl p-2 md:p-3 border border-gray-200">
                      <div className="flex items-center justify-between text-xs mb-2 md:mb-2">
                        <span className="text-gray-600 font-bold flex items-center gap-1 text-[10px] md:text-xs">
                          <i className="fas fa-wallet text-gray-400"></i>
                          Budget {isBudgetExhausted ? 'Exhausted' : 'Used'}
                        </span>
                        <span className={`font-black text-[8px] md:text-xs ${isBudgetExhausted ? 'text-red-600' : 'text-gray-900'} bg-white px-1.5 md:px-2 py-0.5 rounded`}>
                          ₹{campaign.spent_amount.toFixed(0)} / ₹{campaign.total_budget.toFixed(0)} ({budgetUsed}%)
                        </span>
                      </div>
                      <div className="w-full bg-gray-300 rounded-full h-2 md:h-2.5 overflow-hidden">
                        <div
                          className={`h-full md:h-2.5 rounded-full transition-all duration-500 ${
                            isBudgetExhausted ? 'bg-gradient-to-r from-red-500 to-red-600' : 
                            parseInt(budgetUsed) > 80 ? 'bg-gradient-to-r from-orange-500 to-orange-600' : 
                            'bg-gradient-to-r from-green-500 to-emerald-600'
                          }`}
                          style={{ width: `${Math.min(100, parseInt(budgetUsed))}%` }}
                        ></div>
                      </div>
                      {isBudgetExhausted && (
                        <p className="text-[9px] md:text-[10px] text-red-600 font-bold mt-1 md:mt-2 flex items-center gap-1">
                          <i className="fas fa-info-circle flex-shrink-0"></i>
                          <span>Campaign will auto-end when budget exhausted.</span>
                        </p>
                      )}
                    </div>

                    <div>
                      <p className="text-[9px] md:text-[10px] text-gray-500 font-black uppercase mb-2 flex items-center gap-1">
                        <i className="fas fa-map-marker-alt"></i>
                        Ad Placements ({campaign.placements?.length || 0})
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {campaign.placements && campaign.placements.length > 0 ? (
                          campaign.placements.map(placement => {
                            const placementName = placementOptions.find(p => p.id === placement)?.label || placement;
                            return (
                              <span key={placement} className="bg-gradient-to-r from-blue-100 to-blue-200 text-blue-700 text-[8px] md:text-[9px] font-bold px-2 py-0.5 rounded-lg border border-blue-300">
                                {placementName}
                              </span>
                            );
                          })
                        ) : (
                          <span className="text-[9px] md:text-[10px] text-gray-500 italic">No placements</span>
                        )}
                      </div>
                    </div>

                    {campaign.rejection_reason && (
                      <div className="bg-gradient-to-br from-red-50 to-red-100 p-2 md:p-3 rounded-xl border-2 border-red-200 shadow-sm">
                        <p className="text-[8px] md:text-[10px] font-black text-red-900 uppercase mb-1 flex items-center gap-1">
                          <i className="fas fa-exclamation-triangle"></i>
                          Rejection Reason
                        </p>
                        <p className="text-[9px] md:text-xs text-red-800 font-medium leading-relaxed">{campaign.rejection_reason}</p>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2 w-full">
                      {campaign.status === 'active' && campaign.approval_status === 'approved' && !isBudgetExhausted && (
                        <button
                          onClick={() => pauseCampaign(campaign.id)}
                          className="w-full sm:flex-1 bg-gradient-to-r from-gray-600 to-gray-700 text-white px-3 md:px-4 py-2 md:py-2 rounded-xl text-xs md:text-xs font-black hover:from-gray-700 hover:to-gray-800 transition-all shadow-md hover:shadow-lg"
                        >
                          <i className="fas fa-pause mr-1.5"></i><span className="hidden sm:inline">Pause</span>
                        </button>
                      )}

                      {campaign.status === 'paused' && !isBudgetExhausted && (
                        <button
                          onClick={() => resumeCampaign(campaign.id)}
                          className="w-full sm:flex-1 bg-gradient-to-r from-blue-600 to-blue-700 text-white px-3 md:px-4 py-2 md:py-2 rounded-xl text-xs md:text-xs font-black hover:from-blue-700 hover:to-blue-800 transition-all shadow-md hover:shadow-lg"
                        >
                          <i className="fas fa-play mr-1.5"></i><span className="hidden sm:inline">Resume</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Campaign Creation Modal - MULTI-STEP WIZARD */}
      {isModalOpen && selectedProduct && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] flex items-center justify-center z-50 p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl lg:max-w-3xl shadow-2xl max-h-[95vh] flex flex-col my-4">
            {/* Header with Steps */}
            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-3 sm:p-4 rounded-t-2xl flex-shrink-0">
              <div className="flex items-center justify-between mb-2.5 sm:mb-4">
                <div>
                  <h2 className="text-base sm:text-lg md:text-xl font-black">Create Ad Campaign</h2>
                  <p className="text-white/80 text-xs sm:text-sm mt-1">Step {currentStep} of 3</p>
                </div>
                <button
                  onClick={closeModalAndReset}
                  className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-white/20 flex items-center justify-center hover:bg-white/30 transition flex-shrink-0 hover:scale-110"
                >
                  <i className="fas fa-times text-white text-base sm:text-lg"></i>
                </button>
              </div>

              {/* Progress Steps - Improved Mobile */}
              <div className="flex items-center justify-between gap-1 sm:gap-2 text-xs sm:text-sm">
                {/* Step 1 */}
                <div className={`flex-1 flex items-center gap-1 sm:gap-2 transition-opacity ${currentStep >= 1 ? 'opacity-100' : 'opacity-50'}`}>
                  <div className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-bold text-[10px] sm:text-xs flex-shrink-0 transition-all ${
                    currentStep >= 1 ? 'bg-white text-blue-600 scale-110' : 'bg-white/30 text-white'
                  }`}>
                    <i className="fas fa-shopping-bag"></i>
                  </div>
                  <span className="font-bold hidden sm:inline text-xs md:text-sm">Product</span>
                </div>
                
                {/* Line 1 */}
                <div className={`flex-1 h-0.5 sm:h-1 transition-colors ${currentStep >= 2 ? 'bg-white' : 'bg-white/30'}`}></div>
                
                {/* Step 2 */}
                <div className={`flex-1 flex items-center gap-1 sm:gap-2 transition-opacity ${currentStep >= 2 ? 'opacity-100' : 'opacity-50'}`}>
                  <div className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-bold text-[10px] sm:text-xs flex-shrink-0 transition-all ${
                    currentStep >= 2 ? 'bg-white text-blue-600 scale-110' : 'bg-white/30 text-white'
                  }`}>
                    <i className="fas fa-map-pin"></i>
                  </div>
                  <span className="font-bold hidden sm:inline text-xs md:text-sm">Places</span>
                </div>
                
                {/* Line 2 */}
                <div className={`flex-1 h-0.5 sm:h-1 transition-colors ${currentStep >= 3 ? 'bg-white' : 'bg-white/30'}`}></div>
                
                {/* Step 3 */}
                <div className={`flex-1 flex items-center gap-1 sm:gap-2 transition-opacity ${currentStep >= 3 ? 'opacity-100' : 'opacity-50'}`}>
                  <div className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-bold text-[10px] sm:text-xs flex-shrink-0 transition-all ${
                    currentStep >= 3 ? 'bg-white text-blue-600 scale-110' : 'bg-white/30 text-white'
                  }`}>
                    <i className="fas fa-check-circle"></i>
                  </div>
                  <span className="font-bold hidden sm:inline text-xs md:text-sm">Review</span>
                </div>
              </div>
            </div>

            {/* Modal Content - Scrollable */}
            <div className="p-3 sm:p-4 md:p-5 overflow-y-auto flex-1">
              
              {/* STEP 1: PRODUCT SELECTION */}
              {currentStep === 1 && (
                <div className="space-y-3 sm:space-y-4 md:space-y-5">
                  {showProductSelector ? (
                    <div>
                      <div className="flex items-center justify-between mb-2 sm:mb-3 md:mb-4">
                        <h3 className="text-sm sm:text-base md:text-lg font-black text-gray-900">Select Product</h3>
                        <button
                          onClick={() => setShowProductSelector(false)}
                          className="text-xs sm:text-sm text-gray-600 hover:text-gray-900 font-bold hover:bg-gray-100 px-2 py-1 rounded transition"
                        >
                          <i className="fas fa-times mr-1"></i>Back
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 max-h-80 sm:max-h-96 overflow-y-auto pr-1">
                        {products.map(product => {
                          const hasActiveCampaign = campaigns.some(c => c.product_id === product.id && c.status === 'active');
                          
                          return (
                            <button
                              key={product.id}
                              onClick={() => !hasActiveCampaign && changeProduct(product)}
                              disabled={hasActiveCampaign}
                              className={`flex flex-col items-center gap-2 sm:flex-row sm:gap-3 p-2 sm:p-3 rounded-xl border-2 transition-all text-left ${
                                hasActiveCampaign
                                  ? 'border-red-200 bg-red-50 opacity-60 cursor-not-allowed'
                                  : selectedProduct?.id === product.id
                                  ? 'border-blue-500 bg-blue-50 shadow-md'
                                  : 'border-gray-200 hover:border-blue-300 hover:bg-gray-50 hover:shadow-lg'
                              }`}
                            >
                              <div className="relative">
                                <img
                                  src={product.preview_image}
                                  alt={product.title}
                                  className="w-14 h-14 sm:w-16 sm:h-16 object-cover rounded-lg flex-shrink-0"
                                />
                                {hasActiveCampaign && (
                                  <div className="absolute -top-1 -right-1 bg-red-500 text-white text-[8px] px-1 py-0.5 rounded-full font-bold">
                                    LIVE
                                  </div>
                                )}
                              </div>
                              <div className="flex-1 min-w-0 text-center sm:text-left">
                                <p className={`font-bold text-xs sm:text-sm line-clamp-1 ${hasActiveCampaign ? 'text-gray-500' : 'text-gray-900'}`}>
                                  {product.title}
                                </p>
                                <p className="text-[10px] sm:text-xs text-gray-500 truncate">{product.category}</p>
                                {hasActiveCampaign ? (
                                  <p className="text-[10px] text-red-600 font-bold mt-0.5">
                                    <i className="fas fa-bullhorn mr-1"></i>Active Campaign
                                  </p>
                                ) : selectedProduct?.id === product.id ? (
                                  <p className="text-[10px] text-blue-600 font-bold mt-0.5">✓ Selected</p>
                                ) : null}
                              </div>
                              {!hasActiveCampaign && selectedProduct?.id === product.id && (
                                <i className="fas fa-check-circle text-blue-600 text-lg sm:text-xl flex-shrink-0 hidden sm:block"></i>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h3 className="text-sm sm:text-base md:text-lg font-black text-gray-900 mb-2 sm:mb-3 md:mb-4 flex items-center gap-2">
                        <i className="fas fa-shopping-bag text-blue-600"></i>
                        Selected Product
                      </h3>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 md:gap-4 bg-gradient-to-br from-blue-50 via-blue-50 to-indigo-50 p-3 sm:p-4 md:p-5 rounded-xl border-2 border-blue-200 shadow-sm hover:shadow-md transition">
                        <img src={selectedProduct.preview_image} alt={selectedProduct.title} className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 object-cover rounded-lg shadow-md flex-shrink-0 mx-auto sm:mx-0" />
                        <div className="flex-1 text-center sm:text-left">
                          <p className="font-black text-gray-900 text-xs sm:text-sm md:text-lg mb-1 md:mb-2 line-clamp-2">{selectedProduct.title}</p>
                          <p className="text-gray-600 text-[10px] sm:text-xs md:text-sm mb-2 md:mb-3 line-clamp-2 hidden sm:block">{selectedProduct.description}</p>
                          <p className="text-[9px] text-blue-600 font-bold"><i className="fas fa-check mr-1"></i>Ready to promote</p>
                        </div>
                        <button
                          onClick={() => setShowProductSelector(true)}
                          className="w-full sm:w-auto bg-blue-600 text-white px-3 py-2 sm:px-4 sm:py-2 md:py-3 rounded-lg font-bold text-xs sm:text-sm hover:bg-blue-700 transition flex-shrink-0 hover:shadow-lg active:scale-95"
                        >
                          <i className="fas fa-exchange-alt mr-1"></i>Change
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs sm:text-sm font-bold text-gray-700 mb-1.5 sm:mb-2">Campaign Name</label>
                    <input
                      type="text"
                      value={campaignName}
                      onChange={(e) => setCampaignName(e.target.value)}
                      placeholder="e.g., Summer Sale, Big Discount..."
                      className="w-full px-3 sm:px-4 py-2 sm:py-3 border-2 border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent font-bold text-xs sm:text-base transition placeholder:text-gray-400"
                      autoFocus
                    />
                  </div>
                </div>
              )}

              {/* STEP 2: PLACEMENT SELECTION */}
              {currentStep === 2 && (
                <div className="space-y-4 md:space-y-6">
                  <div>
                    <h3 className="text-sm md:text-base font-black text-gray-900 mb-2 md:mb-3">Select Ad Placements</h3>
                    <p className="text-xs md:text-sm text-gray-600 mb-4 md:mb-6">Choose where your ads appear. Select one or more placements.</p>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-3">
                      {placementOptions.map(placement => {
                        const isEnabled = adsSettings?.placements?.enabled_placements?.includes(placement.id) !== false;
                        const isSelected = selectedPlacements.includes(placement.id);
                        
                        if (!isEnabled) return null;

                        return (
                          <div
                            key={placement.id}
                            onClick={() => togglePlacement(placement.id)}
                            className={`border-2 rounded-xl p-3 md:p-4 cursor-pointer transition-all ${
                              isSelected
                                ? 'border-blue-500 bg-blue-50 shadow-lg'
                                : 'border-gray-300 bg-white hover:border-blue-300'
                            }`}
                          >
                            <div className="flex items-start justify-between mb-2">
                              <div className="flex items-start gap-2 md:gap-3 flex-1">
                                <i className={`fas ${placement.icon} text-lg md:text-xl mt-0.5 ${isSelected ? 'text-blue-600' : 'text-gray-400'} flex-shrink-0`}></i>
                                <div className="min-w-0">
                                  <span className="font-bold text-xs md:text-sm text-gray-900 block">{placement.label}</span>
                                  <p className="text-[10px] md:text-xs text-gray-600 line-clamp-2">{placement.desc}</p>
                                </div>
                              </div>
                              <div className={`w-5 h-5 md:w-6 md:h-6 rounded border-2 flex items-center justify-center flex-shrink-0 ${
                                isSelected ? 'border-blue-500 bg-blue-500' : 'border-gray-300'
                              }`}>
                                {isSelected && <i className="fas fa-check text-white text-[9px] md:text-xs"></i>}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {selectedPlacements.length === 0 && (
                      <div className="bg-yellow-50 border-2 border-yellow-200 rounded-xl p-3 md:p-4 mt-4">
                        <p className="text-xs md:text-sm font-bold text-yellow-700">
                          <i className="fas fa-exclamation-triangle mr-2"></i>
                          Select at least one placement
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* STEP 3: PREVIEW & SETTINGS */}
              {currentStep === 3 && (
                <div className="space-y-4 md:space-y-6">
                  <div>
                    <h3 className="text-sm md:text-base font-black text-gray-900 mb-2 md:mb-3">Preview Your Ads</h3>
                    <p className="text-xs md:text-sm text-gray-600 mb-3 md:mb-6">See how your ads will appear:</p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-6">
                      {selectedPlacements.map(placementId => {
                        const placement = placementOptions.find(p => p.id === placementId);
                        return (
                          <div key={placementId} className="border-2 border-gray-200 rounded-xl p-3 md:p-4">
                            <p className="text-xs md:text-sm font-bold text-gray-600 mb-2 md:mb-3 flex items-center gap-2">
                              <i className={`fas ${placement?.icon}`}></i>
                              {placement?.label}
                            </p>
                            {renderAdPreview(placementId, selectedProduct)}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t-2 border-gray-200 pt-3 md:pt-5">
                    <h3 className="text-sm md:text-base font-black text-gray-900 mb-3 md:mb-4">Campaign Settings</h3>

                    <div className="mb-4 md:mb-6">
                      <label className="block text-xs md:text-sm font-bold text-gray-700 mb-2">Billing Model</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setBillingModel('cpm')}
                          className={`border-2 rounded-lg px-3 py-2 text-xs md:text-sm font-black transition ${
                            billingModel === 'cpm' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-300 text-gray-600 hover:border-gray-400'
                          }`}
                        >
                          CPM (Per 1000 Views)
                        </button>
                        <button
                          type="button"
                          onClick={() => setBillingModel('cpc')}
                          className={`border-2 rounded-lg px-3 py-2 text-xs md:text-sm font-black transition ${
                            billingModel === 'cpc' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-300 text-gray-600 hover:border-gray-400'
                          }`}
                        >
                          CPC (Per Click)
                        </button>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-4 md:mb-6">
                      <div>
                        <label className="block text-xs md:text-sm font-bold text-gray-700 mb-2">Total Budget</label>
                        <div className="flex items-center gap-2">
                          <span className="text-gray-600 font-bold">₹</span>
                          <input
                            type="number"
                            min="100"
                            step="50"
                            value={totalBudget || ''}
                            onChange={(e) => setTotalBudget(parseFloat(e.target.value) || 0)}
                            placeholder="Enter budget amount"
                            className="flex-1 px-3 md:px-4 py-2 border-2 border-gray-300 rounded-lg font-bold focus:ring-2 focus:ring-blue-500 text-xs md:text-base"
                          />
                        </div>
                        <p className="text-[9px] md:text-xs text-gray-500 mt-1">Min: ₹{adsSettings?.approval?.min_budget || 100}</p>
                      </div>

                      <div>
                        <label className="block text-xs md:text-sm font-bold text-gray-700 mb-2">Max Duration (Days)</label>
                        <input
                          type="number"
                          min="1"
                          max="90"
                          value={duration || ''}
                          onChange={(e) => setDuration(parseInt(e.target.value) || 0)}
                          placeholder="Enter duration (1-90)"
                          className="w-full px-3 md:px-4 py-2 border-2 border-gray-300 rounded-lg font-bold focus:ring-2 focus:ring-blue-500 text-xs md:text-base"
                        />
                        <p className="text-[9px] md:text-xs text-blue-600 font-semibold mt-1 flex items-center gap-1"><i className="fas fa-info-circle"></i>Campaign runs until budget is exhausted — duration is only a safety cutoff.</p>
                      </div>
                    </div>

                    {/* Campaign Estimate */}
                    <div className="bg-gradient-to-br from-blue-50 to-indigo-50 border-2 border-blue-200 p-3 md:p-5 rounded-xl mb-4 md:mb-6">
                      <p className="text-xs md:text-sm font-bold text-gray-900 mb-2 md:mb-4">Campaign Estimates</p>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
                        <div>
                          <p className="text-[9px] md:text-xs text-gray-600 mb-1">{billingModel === 'cpc' ? 'Total Clicks' : 'Total Impressions'}</p>
                          <p className="text-base md:text-xl font-black text-blue-600">~{estimateImpressionsFromBudget().toLocaleString()}</p>
                          <p className="text-[8px] md:text-xs text-gray-500 mt-0.5 md:mt-1">{billingModel === 'cpc' ? 'estimated paid clicks' : `across ${selectedPlacements.length} placements`}</p>
                        </div>
                        <div>
                          <p className="text-[9px] md:text-xs text-gray-600 mb-1">Duration</p>
                          <p className="text-base md:text-xl font-black text-indigo-600">{duration}d</p>
                          <p className="text-[8px] md:text-xs text-gray-500 mt-0.5 md:mt-1">{new Date(new Date().getTime() + duration * 24 * 60 * 60 * 1000).toLocaleDateString()}</p>
                        </div>
                        <div>
                          <p className="text-[9px] md:text-xs text-gray-600 mb-1">Total Budget</p>
                          <p className="text-base md:text-xl font-black text-green-600">₹{totalBudget}</p>
                          <p className="text-[8px] md:text-xs text-gray-500 mt-0.5 md:mt-1">Balance: ₹{balance.toFixed(0)}</p>
                        </div>
                      </div>
                    </div>

                    {/* Placement Pricing & Budget Breakdown */}
                    <div className="bg-gray-50 rounded-xl p-3 md:p-4 mb-4 md:mb-6 border border-gray-200">
                      <p className="text-xs md:text-sm font-bold text-gray-900 mb-2 md:mb-3 flex items-center gap-2">
                        <i className="fas fa-bar-chart"></i> Placement Breakdown
                      </p>
                      <div className="space-y-1.5 md:space-y-2">
                        {selectedPlacements.map(placementId => {
                          const placement = placementOptions.find(p => p.id === placementId);
                          const breakdown = calculateCostBreakdown();
                          const stats = breakdown[placementId];
                          
                          return (
                            <div key={placementId} className="bg-white p-2 md:p-3 rounded-lg border border-gray-200 space-y-1.5">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2 min-w-0">
                                  <i className={`fas ${placement?.icon} text-blue-600 flex-shrink-0 text-sm md:text-base`}></i>
                                  <span className="font-bold text-gray-900 text-xs md:text-sm truncate">{placement?.label}</span>
                                </div>
                                <div className="text-right flex-shrink-0 ml-2">
                                  <p className="font-black text-green-600 text-xs md:text-sm">₹{stats?.cost}</p>
                                  <p className="text-[8px] md:text-[10px] text-gray-500">allocated</p>
                                </div>
                              </div>
                              <div className="flex items-center justify-between text-[8px] md:text-[10px] text-gray-600">
                                <span>
                                  <i className={`fas ${billingModel === 'cpc' ? 'fa-mouse-pointer' : 'fa-eye'} mr-1 text-blue-500`}></i>
                                  ~{stats?.units.toLocaleString()} {billingModel === 'cpc' ? 'clicks' : 'impressions'}
                                </span>
                                <span>
                                  {billingModel === 'cpc' ? 'CPC' : 'CPM'}: ₹{stats?.rate}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {selectedPlacements.length > 0 && (
                        <div className="mt-3 md:mt-4 pt-3 md:pt-4 border-t border-gray-300 flex items-center justify-between">
                          <span className="font-bold text-gray-900 text-xs md:text-sm">Total Budget:</span>
                          <span className="font-black text-green-600 text-sm md:text-lg">₹{totalBudget}</span>
                        </div>
                      )}
                    </div>

                    {/* Warnings */}
                    <div className="space-y-2 md:space-y-3 mb-4 md:mb-6">
                      {selectedPlacements.length === 0 && (
                        <div className="bg-yellow-50 border-2 border-yellow-200 rounded-lg p-2 md:p-3">
                          <p className="text-[9px] md:text-xs font-bold text-yellow-700">
                            <i className="fas fa-exclamation-triangle mr-1"></i>
                            <span className="inline sm:hidden">Select placement</span>
                            <span className="hidden sm:inline">Select at least one placement</span>
                          </p>
                        </div>
                      )}
                      {totalBudget > balance && (
                        <div className="bg-red-50 border-2 border-red-200 rounded-lg p-2 md:p-3 flex items-center justify-between gap-2">
                          <p className="text-[9px] md:text-xs font-bold text-red-700">
                            <i className="fas fa-times-circle mr-1"></i>
                            <span className="inline sm:hidden">Low balance</span>
                            <span className="hidden sm:inline">Insufficient balance</span>
                          </p>
                          <button
                            onClick={() => openTopupModal(totalBudget - balance)}
                            className="bg-red-600 text-white px-2 py-1 rounded-md text-[9px] md:text-xs font-black hover:bg-red-700 transition"
                          >
                            Add Funds
                          </button>
                        </div>
                      )}
                      {totalBudget < (adsSettings?.approval?.min_budget || 100) && (
                        <div className="bg-red-50 border-2 border-red-200 rounded-lg p-2 md:p-3">
                          <p className="text-[9px] md:text-xs font-bold text-red-700">
                            <i className="fas fa-times-circle mr-1"></i>
                            Min: ₹{adsSettings?.approval?.min_budget || 100}
                          </p>
                        </div>
                      )}
                    </div>

                    {!adsSettings?.approval?.auto_approve && (
                      <div className="bg-blue-50 border-2 border-blue-200 p-2 md:p-4 rounded-xl">
                        <p className="text-[9px] md:text-xs text-blue-800 flex items-start gap-2">
                          <i className="fas fa-info-circle flex-shrink-0 mt-0.5"></i>
                          <span>Reviewed by admin. Budget deducted now, refunded if rejected.</span>
                        </p>
                      </div>
                    )}

                    {/* Payment Confirmation Section */}
                    {totalBudget > 0 && duration > 0 && (
                      <div className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-300 p-3 md:p-5 rounded-xl mt-4 md:mt-6">
                        <p className="text-xs md:text-sm font-black text-gray-900 mb-3 md:mb-4 flex items-center gap-2">
                          <i className="fas fa-wallet text-green-600"></i>
                          Payment Confirmation
                        </p>
                        
                        <div className="space-y-2 md:space-y-3 mb-4 md:mb-5">
                          {/* Product */}
                          <div className="flex items-center justify-between text-[9px] md:text-xs">
                            <span className="text-gray-600">Product:</span>
                            <span className="font-bold text-gray-900">{selectedProduct?.title}</span>
                          </div>
                          
                          {/* Placements */}
                          <div className="flex items-center justify-between text-[9px] md:text-xs">
                            <span className="text-gray-600">Placements:</span>
                            <span className="font-bold text-gray-900">{selectedPlacements.length} selected</span>
                          </div>

                          <div className="flex items-center justify-between text-[9px] md:text-xs">
                            <span className="text-gray-600">Billing model:</span>
                            <span className="font-bold text-gray-900 uppercase">{billingModel}</span>
                          </div>
                          
                          {/* Campaign Duration */}
                          <div className="flex items-center justify-between text-[9px] md:text-xs">
                            <span className="text-gray-600">Duration:</span>
                            <span className="font-bold text-gray-900">{duration} days</span>
                          </div>

                          <div className="border-t border-green-200 pt-2 md:pt-3 mt-2 md:mt-3">
                            {/* Budget to be charged */}
                            <div className="flex items-center justify-between text-[9px] md:text-xs mb-2">
                              <span className="text-gray-600">Amount to be deducted:</span>
                              <span className="font-black text-red-600">- ₹{totalBudget}</span>
                            </div>
                            
                            {/* Current Balance */}
                            <div className="flex items-center justify-between text-[9px] md:text-xs mb-2">
                              <span className="text-gray-600">Current balance:</span>
                              <span className="font-bold text-gray-900">₹{balance.toFixed(0)}</span>
                            </div>
                            
                            {/* Balance after payment */}
                            <div className="flex items-center justify-between text-xs md:text-sm font-black bg-white p-2 md:p-3 rounded-lg">
                              <span className="text-gray-900">Balance after payment:</span>
                              <span className={totalBudget <= balance ? 'text-green-600' : 'text-red-600'}>
                                ₹{(balance - totalBudget).toFixed(0)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Buttons - Optimized for Mobile */}
            <div className="border-t-2 border-gray-200 p-3 sm:p-4 md:p-4 bg-gray-50 rounded-b-2xl flex-shrink-0 space-y-2 sm:space-y-0">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
                <div className="flex flex-col-reverse sm:flex-row gap-2 w-full sm:w-auto">
                  <button
                    onClick={closeModalAndReset}
                    disabled={creating}
                    className="w-full sm:flex-1 px-3 py-2 sm:py-2.5 bg-gray-300 text-gray-700 rounded-lg sm:rounded-xl font-bold hover:bg-gray-400 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-xs sm:text-sm active:scale-95 sm:px-4 md:px-5"
                  >
                    <i className="fas fa-times"></i> 
                    <span className="hidden sm:inline">Close</span>
                  </button>

                  {currentStep > 1 && (
                    <button
                      onClick={goToPreviousStep}
                      disabled={creating}
                      className="w-full sm:flex-1 px-3 py-2 sm:py-2.5 bg-gray-500 text-white rounded-lg sm:rounded-xl font-bold hover:bg-gray-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-xs sm:text-sm active:scale-95 sm:px-4 md:px-5"
                    >
                      <i className="fas fa-chevron-left"></i> 
                      <span className="hidden sm:inline">Back</span>
                    </button>
                  )}
                </div>

                {currentStep < 3 ? (
                  <button
                    onClick={goToNextStep}
                    disabled={currentStep === 2 && selectedPlacements.length === 0}
                    className="w-full sm:flex-1 px-3 py-2 sm:py-2.5 bg-blue-600 text-white rounded-lg sm:rounded-xl font-bold hover:bg-blue-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-xs sm:text-sm active:scale-95 sm:px-4 md:px-5"
                  >
                    <span className="hidden sm:inline">Next Step</span>
                    <span className="sm:hidden">Next</span>
                    <i className="fas fa-chevron-right"></i>
                  </button>
                ) : (
                  <button
                    onClick={createCampaign}
                    disabled={creating || selectedPlacements.length === 0 || totalBudget <= 0 || duration <= 0 || totalBudget > balance || totalBudget < (adsSettings?.approval?.min_budget || 100)}
                    className="w-full sm:flex-1 px-3 py-2 sm:py-2.5 bg-green-600 text-white rounded-lg sm:rounded-xl font-bold hover:bg-green-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-xs sm:text-sm active:scale-95 sm:px-4 md:px-5 shadow-md hover:shadow-lg"
                    title={creating ? 'Processing payment...' : selectedPlacements.length === 0 ? 'Select at least one placement' : totalBudget <= 0 ? 'Enter valid budget' : duration <= 0 ? 'Enter valid duration' : totalBudget > balance ? 'Insufficient balance' : 'Launch campaign with payment'}
                  >
                    {creating ? (
                      <>
                        <i className="fas fa-circle-notch fa-spin"></i>
                        <span className="hidden sm:inline">Processing...</span>
                        <span className="sm:hidden">Wait...</span>
                      </>
                    ) : (
                      <>
                        <i className="fas fa-credit-card"></i>
                        <span className="hidden sm:inline">Pay & Launch</span>
                        <span className="sm:hidden">Launch</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}


    </div>
    </div>
  );
};
