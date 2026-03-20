import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../../App.tsx';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

interface Product {
  id: string;
  title: string;
  preview_image: string;
  price: number;
  seller_id: string;
  category?: string;
  seller: {
    store_name: string;
    name: string;
  };
}

interface Campaign {
  id: string;
  campaign_name: string;
  product_id: string;
  seller_id: string;
  total_budget: number;
  daily_budget: number | null;
  spent_amount: number;
  impressions: number;
  clicks: number;
  placements: string[];
  status: string;
  approval_status: string;
  start_date: string;
  end_date: string;
  created_by_admin: boolean;
  auto_pause_on_budget: boolean;
  pause_reason?: string;
  product?: {
    id: string;
    title: string;
    preview_image: string;
    price: number;
  };
}

export const AdminCreateCampaign: React.FC = () => {
  const { user } = useContext(AuthContext);
  const [products, setProducts] = useState<Product[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedProducts, setSelectedProducts] = useState<Product[]>([]);
  const [productsWithActiveCampaigns, setProductsWithActiveCampaigns] = useState<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState('');
  const [showProductSearch, setShowProductSearch] = useState(false);
  
  // Filters state
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [minPrice, setMinPrice] = useState<number>(0);
  const [maxPrice, setMaxPrice] = useState<number>(10000);
  const [selectedSeller, setSelectedSeller] = useState<string>('');
  const [sellers, setSellers] = useState<Array<{id: string; name: string}>>([]);
  
  // Infinite scroll state
  const [displayCount, setDisplayCount] = useState(12);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  
  // Campaign form state
  const [campaignName, setCampaignName] = useState('');
  const [duration, setDuration] = useState(7);
  const [selectedPlacements, setSelectedPlacements] = useState<string[]>(['home']);
  const [totalBudget, setTotalBudget] = useState(0);
  const [dailyBudget, setDailyBudget] = useState(0);
  const [creating, setCreating] = useState(false);
  const [setBudgetLimit, setSetBudgetLimit] = useState(false);

  const availablePlacements = [
    { id: 'home', label: 'Home Page', icon: 'fa-home', description: 'Main homepage banner and featured section' },
    { id: 'search', label: 'Search Results', icon: 'fa-search', description: 'Within search result listings' },
    { id: 'product_details', label: 'Product Details', icon: 'fa-box', description: 'Product description pages' },
    { id: 'related_products', label: 'Related Products', icon: 'fa-layer-group', description: 'Related/similar products section' },
    { id: 'dashboard', label: 'User Dashboard', icon: 'fa-chart-line', description: 'User dashboard and order pages' },
    { id: 'category', label: 'Category Pages', icon: 'fa-tags', description: 'Category browsing pages' }
  ];

  useEffect(() => {
    if (user) fetchData();
  }, [user]);

  const fetchData = async () => {
    try {
      setLoading(true);

      // Fetch ALL verified products with seller info (admin can promote any product)
      const { data: productData } = await robustFetch<Product[]>(
        supabase
          .from('products')
          .select(`
            *,
            seller:users!seller_id (
              store_name,
              name
            )
          `)
          .eq('is_verified', true)
          .eq('is_enabled', true)
          .order('created_at', { ascending: false })
      );
      setProducts(productData || []);

      // Extract unique categories
      const uniqueCategories = [...new Set((productData || []).map(p => p.category).filter(Boolean))];
      setCategories(uniqueCategories as string[]);

      // Extract unique sellers
      const uniqueSellers = [...new Map(
        (productData || [])
          .filter(p => p.seller)
          .map(p => [p.seller_id, { id: p.seller_id, name: p.seller?.store_name || '' }])
      ).values()];
      setSellers(uniqueSellers);

      // Fetch admin-created campaigns with product details
      const { data: campaignData } = await robustFetch<Campaign[]>(
        supabase
          .from('ads_campaigns')
          .select('*, product:products!product_id (id, title, preview_image, price)')
          .eq('created_by_admin', true)
          .order('created_at', { ascending: false })
      );
      setCampaigns(campaignData || []);

      // Track products with active campaigns
      const { data: activeCampaigns } = await supabase
        .from('ads_campaigns')
        .select('product_id')
        .eq('status', 'active');
      
      const activeProductIds = new Set(activeCampaigns?.map(c => c.product_id) || []);
      setProductsWithActiveCampaigns(activeProductIds);

    } catch (err: any) {
      console.error('Fetch error:', err);
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setSelectedProducts([]);
    setCampaignName('');
    setDuration(7);
    setSelectedPlacements(['home']);
    setTotalBudget(0);
    setDailyBudget(0);
    setSetBudgetLimit(false);
    setShowProductSearch(false);
    setSearchTerm('');
    setSelectedCategory('');
    setMinPrice(0);
    setMaxPrice(10000);
    setSelectedSeller('');
    setDisplayCount(12);
  };

  const toggleProductSelection = (product: Product) => {
    // Don't allow selection if product has active campaign
    if (productsWithActiveCampaigns.has(product.id)) {
      toast.error(`"${product.title}" already has an active campaign`);
      return;
    }
    
    setSelectedProducts(prev => {
      const exists = prev.some(p => p.id === product.id);
      if (exists) return prev.filter(p => p.id !== product.id);
      return [...prev, product];
    });
  };

  const createCampaign = async () => {
    if (selectedProducts.length === 0) return toast.error('Please select at least one product');
    
    if (!campaignName.trim()) return toast.error('Please enter campaign name');
    if (selectedPlacements.length === 0) return toast.error('Please select at least one placement');
    if (duration <= 0) return toast.error('Please enter valid duration');
    if (duration > 90) return toast.error('Duration cannot exceed 90 days');
    
    // Budget validation
    if (setBudgetLimit) {
      if (totalBudget <= 0 && dailyBudget <= 0) {
        return toast.error('Please set at least Total Budget or Daily Budget');
      }
    }

    setCreating(true);
    
    try {
      // Check if any selected product already has an active campaign
      const selectedProductIds = selectedProducts.map((p) => p.id);
      const { data: existingCampaigns } = await supabase
        .from('ads_campaigns')
        .select('product_id, product:products!product_id(title)')
        .in('product_id', selectedProductIds)
        .eq('status', 'active');

      if (existingCampaigns && existingCampaigns.length > 0) {
        const blockedProducts = existingCampaigns.map((c: any) => c.product?.title || 'Unknown Product');
        const errorMsg = blockedProducts.length === 1
          ? `"${blockedProducts[0]}" already has an active campaign. Wait until it pauses or ends.`
          : `${blockedProducts.length} products already have active campaigns: ${blockedProducts.slice(0, 3).join(', ')}${blockedProducts.length > 3 ? ` +${blockedProducts.length - 3} more` : ''}`;
        
        toast.error(errorMsg);
        setCreating(false);
        return;
      }

      const startDate = new Date();
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + duration);

      // Create campaigns in bulk - NO PAYMENT REQUIRED FOR ADMIN
      const campaignRows = selectedProducts.map((product) => ({
        campaign_name: selectedProducts.length > 1 ? `${campaignName} - ${product.title}` : campaignName,
        product_id: product.id,
        seller_id: user?.id || product.seller_id,
        start_date: startDate.toISOString(),
        end_date: endDate.toISOString(),
        placements: selectedPlacements,
        total_budget: setBudgetLimit ? totalBudget : 0,
        daily_budget: setBudgetLimit ? (dailyBudget || null) : null,
        status: 'active',
        approval_status: 'approved',
        approved_by: user?.id,
        approved_at: new Date().toISOString(),
        spent_amount: 0,
        impressions: 0,
        unique_impressions: 0,
        clicks: 0,
        unique_clicks: 0,
        created_by_admin: true,
        auto_pause_on_budget: setBudgetLimit
      }));

      const { error: campaignError } = await supabase
        .from('ads_campaigns')
        .insert(campaignRows);

      if (campaignError) {
        console.error('Campaign creation error:', campaignError);
        throw new Error('Failed to create campaign: ' + campaignError.message);
      }

      // Update selected products featured status
      const { error: productError } = await supabase
        .from('products')
        .update({
          is_featured: true,
          featured_until: endDate.toISOString(),
          ad_impressions: 0,
          ad_clicks: 0
        })
        .in('id', selectedProductIds);

      if (productError) console.warn('Product update warning:', productError);

      toast.success(`🎉 ${selectedProducts.length} campaign${selectedProducts.length > 1 ? 's' : ''} created and activated!`);
      closeModal();
      fetchData();
      
    } catch (err: any) {
      console.error('Campaign creation error:', err);
      toast.error(err.message || 'Failed to create campaign');
    } finally {
      setCreating(false);
    }
  };

  const stopCampaign = async (campaignId: string) => {
    if (!confirm('Are you sure you want to stop this campaign?')) return;
    
    try {
      const { error } = await supabase
        .from('ads_campaigns')
        .update({ status: 'paused' })
        .eq('id', campaignId);

      if (error) throw error;
      
      toast.success('Campaign stopped');
      fetchData();
    } catch (err: any) {
      console.error('Stop campaign error:', err);
      toast.error('Failed to stop campaign');
    }
  };

  const deleteCampaign = async (campaignId: string) => {
    if (!confirm('Are you sure you want to DELETE this campaign? This action cannot be undone.')) return;
    
    try {
      const { error } = await supabase
        .from('ads_campaigns')
        .delete()
        .eq('id', campaignId);

      if (error) throw error;
      
      toast.success('Campaign deleted successfully');
      fetchData();
    } catch (err: any) {
      console.error('Delete campaign error:', err);
      toast.error('Failed to delete campaign');
    }
  };

  const openCreateCampaignModal = () => {
    setShowProductSearch(true);
    setIsModalOpen(true);
    setSelectedProducts([]);
    setDisplayCount(12); // Reset display count when opening modal
  };

  // Apply all filters
  const filteredProducts = products.filter(p => {
    const matchesSearch = !searchTerm.trim() || 
      p.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.seller?.store_name?.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesCategory = !selectedCategory || p.category === selectedCategory;
    const matchesPrice = p.price >= minPrice && p.price <= maxPrice;
    const matchesSeller = !selectedSeller || p.seller_id === selectedSeller;
    
    return matchesSearch && matchesCategory && matchesPrice && matchesSeller;
  });

  // Handle infinite scroll
  const handleInfiniteScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const container = e.currentTarget;
    const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 100;
    
    if (isNearBottom && displayCount < filteredProducts.length) {
      setDisplayCount(prev => Math.min(prev + 12, filteredProducts.length));
    }
  };

  // Reset filters function
  const resetFilters = () => {
    setSearchTerm('');
    setSelectedCategory('');
    setMinPrice(0);
    setMaxPrice(10000);
    setSelectedSeller('');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <i className="fas fa-circle-notch fa-spin text-4xl text-blue-500"></i>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
    <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-8 pb-12">
      {/* Header */}
      <div className="relative mt-3 mb-5 md:mb-7 rounded-2xl md:rounded-3xl bg-gradient-to-r from-[#0f2a7a] via-[#2874f0] to-[#0e88d3] px-4 md:px-6 py-4 md:py-5 text-white overflow-hidden shadow-xl">
        <div className="absolute inset-0 opacity-20">
          <div className="absolute -top-10 right-4 w-40 h-40 rounded-full bg-white"></div>
          <div className="absolute -bottom-8 left-1/3 w-24 h-24 rounded-full bg-white"></div>
        </div>
        <div className="relative flex items-center gap-3 mb-1.5">
          <div className="w-9 h-9 md:w-11 md:h-11 rounded-xl bg-white/20 border border-white/30 flex items-center justify-center shadow-inner">
            <i className="fas fa-rocket text-sm md:text-lg"></i>
          </div>
          <h1 className="text-lg md:text-3xl font-black tracking-tight">Create Product Campaign</h1>
        </div>
        <p className="relative text-[11px] md:text-sm text-blue-100 font-semibold">Promote any product instantly. Admin campaigns do not require payment.</p>
      </div>

      {/* Create Campaign Button */}
      <div className="mb-5 md:mb-7 flex justify-end">
        <button
          onClick={openCreateCampaignModal}
          className="flex items-center gap-2 px-4 md:px-6 py-2.5 md:py-3 bg-gradient-to-r from-[#0f2a7a] to-[#2874f0] text-white rounded-xl md:rounded-2xl hover:shadow-lg hover:-translate-y-0.5 transition-all font-black text-xs md:text-sm tracking-wide"
        >
          <span className="w-6 h-6 rounded-lg bg-white/20 flex items-center justify-center">
            <i className="fas fa-plus text-[10px]"></i>
          </span>
          Create New Campaign
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 md:gap-4 mb-5 md:mb-7">
        <div className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-2xl p-3 md:p-5 text-white shadow-lg">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-blue-100 text-[10px] md:text-xs font-semibold uppercase tracking-wide mb-1">Total Products</p>
              <p className="text-xl md:text-3xl font-black">{products.length}</p>
            </div>
            <i className="fas fa-box text-2xl md:text-4xl opacity-30"></i>
          </div>
        </div>

        <div className="bg-gradient-to-br from-green-500 to-green-600 rounded-2xl p-3 md:p-5 text-white shadow-lg">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-green-100 text-[10px] md:text-xs font-semibold uppercase tracking-wide mb-1">Active Campaigns</p>
              <p className="text-xl md:text-3xl font-black">{campaigns.filter(c => c.status === 'active').length}</p>
            </div>
            <i className="fas fa-chart-line text-2xl md:text-4xl opacity-30"></i>
          </div>
        </div>

        <div className="bg-gradient-to-br from-violet-500 to-indigo-600 rounded-2xl p-3 md:p-5 text-white shadow-lg col-span-2 md:col-span-1">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-purple-100 text-[10px] md:text-xs font-semibold uppercase tracking-wide mb-1">Admin Campaigns</p>
              <p className="text-xl md:text-3xl font-black">{campaigns.length}</p>
            </div>
            <i className="fas fa-crown text-2xl md:text-4xl opacity-30"></i>
          </div>
        </div>
      </div>

      {/* Active Campaigns */}
      {campaigns.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-3 md:p-5">
          <h2 className="text-base md:text-xl font-black text-gray-900 mb-3 md:mb-4 flex items-center gap-2">
            <i className="fas fa-chart-line text-green-600"></i>
            Active Admin Campaigns
          </h2>
          
          <div className="space-y-3">
            {campaigns.map(campaign => {
              const budgetPercent = campaign.total_budget > 0 
                ? (campaign.spent_amount / campaign.total_budget) * 100 
                : 0;
              
              return (
                <div key={campaign.id} className="border border-gray-100 rounded-xl p-3 md:p-4 hover:shadow-lg hover:border-blue-200 transition-all">
                  {/* Header with product image */}
                  <div className="flex flex-col sm:flex-row items-start gap-3 mb-3">
                    {campaign.product?.preview_image && (
                      <img
                        src={campaign.product.preview_image}
                        alt={campaign.product.title}
                        className="w-full sm:w-20 h-32 sm:h-20 object-cover rounded-lg flex-shrink-0"
                      />
                    )}
                    <div className="flex-1">
                      <h3 className="font-bold text-sm md:text-base text-gray-900">{campaign.campaign_name}</h3>
                      {campaign.product && (
                        <p className="text-sm text-gray-600 mt-1">
                          <i className="fas fa-box mr-1"></i>
                          {campaign.product.title}
                        </p>
                      )}
                      <p className="text-xs text-gray-500 mt-1">
                        <i className="fas fa-calendar mr-1"></i>
                        Created {new Date(campaign.start_date).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                        campaign.status === 'active' 
                          ? 'bg-green-100 text-green-800' 
                          : campaign.status === 'paused'
                          ? 'bg-yellow-100 text-yellow-800'
                          : 'bg-gray-100 text-gray-800'
                      }`}>
                        {campaign.status === 'paused' && campaign.auto_pause_on_budget ? (
                          <>
                            <i className="fas fa-pause mr-1"></i>
                            PAUSED (Budget)
                          </>
                        ) : (
                          <>
                            <i className={`fas ${campaign.status === 'active' ? 'fa-play' : 'fa-stop'} mr-1`}></i>
                            {campaign.status.toUpperCase()}
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Stats row */}
                  <div className="grid grid-cols-2 gap-2 md:gap-3 mb-4 text-xs md:text-sm">
                    <div className="bg-blue-50 rounded-lg px-2.5 py-2 border border-blue-100">
                      <i className="fas fa-eye text-blue-600 mr-2"></i>
                      <span className="font-semibold text-gray-900">{campaign.impressions || 0}</span>
                      <span className="text-gray-600"> impressions</span>
                    </div>
                    <div className="bg-purple-50 rounded-lg px-2.5 py-2 border border-purple-100">
                      <i className="fas fa-mouse-pointer text-purple-600 mr-2"></i>
                      <span className="font-semibold text-gray-900">{campaign.clicks || 0}</span>
                      <span className="text-gray-600"> clicks</span>
                    </div>
                  </div>

                  {/* Budget section */}
                  {campaign.total_budget > 0 && (
                    <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-xl p-3 mb-3 border border-blue-100">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-medium text-gray-700">
                          <i className="fas fa-coins text-blue-600 mr-1"></i>
                          Budget Spent
                        </span>
                        <span className="text-sm font-bold text-gray-900">
                          ₹{campaign.spent_amount.toFixed(2)} / ₹{campaign.total_budget}
                        </span>
                      </div>
                      <div className="w-full bg-gray-300 rounded-full h-2 overflow-hidden">
                        <div 
                          className={`h-full transition-all ${
                            budgetPercent >= 100 ? 'bg-red-500' :
                            budgetPercent >= 90 ? 'bg-orange-500' :
                            'bg-green-500'
                          }`}
                          style={{ width: `${Math.min(budgetPercent, 100)}%` }}
                        ></div>
                      </div>
                      <div className="flex items-center justify-between mt-2 text-xs">
                        <span className="text-gray-600">
                          {budgetPercent >= 100 
                            ? '✓ Budget exhausted' 
                            : `${budgetPercent.toFixed(1)}% used`}
                        </span>
                        {campaign.auto_pause_on_budget && (
                          <span className="text-blue-700 font-medium">
                            <i className="fas fa-pause mr-1"></i>
                            Auto-pause enabled
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Daily budget info */}
                  {campaign.daily_budget && campaign.daily_budget > 0 && (
                    <div className="text-xs text-gray-600 mb-3 flex items-center gap-2">
                      <i className="fas fa-calendar-day text-gray-500"></i>
                      <span>Daily limit: <span className="font-bold">₹{campaign.daily_budget}</span>/day</span>
                    </div>
                  )}

                  {/* Pause reason if applicable */}
                  {campaign.status === 'paused' && campaign.pause_reason && (
                    <div className="bg-yellow-50 border border-yellow-200 rounded px-3 py-2 text-xs text-yellow-800 mb-3">
                      <i className="fas fa-info-circle mr-1"></i>
                      {campaign.pause_reason}
                    </div>
                  )}

                  {/* Action buttons */}
                  <div className="grid grid-cols-2 gap-2">
                    {campaign.status === 'active' && (
                      <button
                        onClick={() => stopCampaign(campaign.id)}
                        className="px-3 py-2 text-red-600 hover:bg-red-50 border border-red-200 rounded-lg transition-colors font-semibold text-xs md:text-sm"
                      >
                        <i className="fas fa-stop mr-1"></i>
                        Stop
                      </button>
                    )}
                    {campaign.status === 'paused' && campaign.auto_pause_on_budget && (
                      <button
                        disabled
                        className="px-3 py-2 text-gray-500 bg-gray-100 border border-gray-300 rounded-lg cursor-not-allowed font-semibold text-xs md:text-sm"
                      >
                        <i className="fas fa-lock mr-1"></i>
                        Paused
                      </button>
                    )}
                    <button
                      onClick={() => deleteCampaign(campaign.id)}
                      className="px-3 py-2 text-red-700 hover:bg-red-100 border border-red-300 rounded-lg transition-colors font-semibold text-xs md:text-sm"
                    >
                      <i className="fas fa-trash mr-1"></i>
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Product Selection Modal */}
      {isModalOpen && showProductSearch && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-[2px] flex items-center justify-center z-50 p-3 md:p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto flex flex-col shadow-2xl border border-white/50">
            <div className="p-4 md:p-6 border-b border-gray-200 bg-gradient-to-r from-slate-50 to-blue-50 rounded-t-2xl">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-lg md:text-2xl font-black text-gray-900">Select Product</h2>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-medium text-gray-600">{selectedProducts.length} selected</span>
                  <button
                    onClick={() => {
                      if (selectedProducts.length === 0) {
                        toast.error('Please select at least one product');
                        return;
                      }
                      setShowProductSearch(false);
                      if (!campaignName.trim()) {
                        setCampaignName('Admin Campaign');
                      }
                    }}
                    className="px-3 md:px-4 py-2 bg-[#2874f0] text-white rounded-xl hover:bg-blue-700 font-semibold text-xs md:text-sm"
                  >
                    Continue
                  </button>
                  <button onClick={closeModal} className="w-9 h-9 rounded-lg bg-white border border-gray-200 text-gray-500 hover:text-gray-700 hover:border-gray-300">
                    <i className="fas fa-times text-xl"></i>
                  </button>
                </div>
              </div>

              {/* Search Bar */}
              <div className="mb-4">
                <input
                  type="text"
                  placeholder="Search products by name or seller..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm"
                />
              </div>

              {/* Filters Row */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                {/* Category Filter */}
                <div>
                  <label className="text-xs font-medium text-gray-700 mb-1 block">Category</label>
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">All Categories</option>
                    {categories.map(cat => (
                      <option key={cat} value={cat}>{cat || 'Uncategorized'}</option>
                    ))}
                  </select>
                </div>

                {/* Seller Filter */}
                <div>
                  <label className="text-xs font-medium text-gray-700 mb-1 block">Seller</label>
                  <select
                    value={selectedSeller}
                    onChange={(e) => setSelectedSeller(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">All Sellers</option>
                    {sellers.map(seller => (
                      <option key={seller.id} value={seller.id}>{seller.name}</option>
                    ))}
                  </select>
                </div>

                {/* Min Price */}
                <div>
                  <label className="text-xs font-medium text-gray-700 mb-1 block">Min Price</label>
                  <input
                    type="number"
                    value={minPrice}
                    onChange={(e) => setMinPrice(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500"
                    placeholder="₹0"
                  />
                </div>

                {/* Max Price */}
                <div>
                  <label className="text-xs font-medium text-gray-700 mb-1 block">Max Price</label>
                  <input
                    type="number"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(Math.max(minPrice, parseInt(e.target.value) || 10000))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500"
                    placeholder="₹10000"
                  />
                </div>
              </div>

              {/* Reset Filters & Results Count */}
              <div className="flex items-center justify-between text-sm">
                <button
                  onClick={resetFilters}
                  className="text-blue-600 hover:text-blue-700 font-medium flex items-center gap-1"
                >
                  <i className="fas fa-redo text-xs"></i>
                  Reset Filters
                </button>
                <span className="text-gray-600">
                  Showing {Math.min(displayCount, filteredProducts.length)} of {filteredProducts.length} products
                </span>
              </div>
            </div>

            {/* Products List with Infinite Scroll */}
            <div 
              ref={scrollContainerRef}
              onScroll={handleInfiniteScroll}
              className="flex-1 overflow-y-auto p-3 md:p-6"
            >
              <div className="space-y-2">
                {searchTerm.trim().length === 0 && !selectedCategory && !selectedSeller && minPrice === 0 && maxPrice === 10000 ? (
                  <div className="text-center py-12 text-gray-400">
                    <i className="fas fa-search text-5xl mb-3 opacity-20"></i>
                    <p className="text-lg font-medium">Search or filter products</p>
                    <p className="text-sm mt-1">Use search bar, category, seller, or price filters</p>
                  </div>
                ) : filteredProducts.length > 0 ? (
                  filteredProducts.slice(0, displayCount).map(product => {
                    const hasActiveCampaign = productsWithActiveCampaigns.has(product.id);
                    const isSelected = selectedProducts.some(p => p.id === product.id);
                    
                    return (
                      <button
                        key={product.id}
                        onClick={() => toggleProductSelection(product)}
                        disabled={hasActiveCampaign}
                        className={`w-full flex items-center gap-3 md:gap-4 p-3 md:p-4 border rounded-xl transition-all text-left ${
                          hasActiveCampaign 
                            ? 'border-red-200 bg-red-50 opacity-60 cursor-not-allowed' 
                            : 'border-gray-200 hover:border-blue-500 hover:bg-blue-50 hover:shadow-sm'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={hasActiveCampaign}
                          readOnly
                          className="w-4 h-4 text-blue-600 disabled:opacity-50"
                        />
                        <img 
                          src={product.preview_image} 
                          alt={product.title}
                          className="w-14 h-14 md:w-16 md:h-16 object-cover rounded-lg"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-gray-900 truncate">{product.title}</p>
                            {hasActiveCampaign && (
                              <span className="text-xs bg-red-100 text-red-600 px-2 py-0.5 rounded-full font-medium whitespace-nowrap">
                                <i className="fas fa-bullhorn text-[10px] mr-1"></i>
                                Active Campaign
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-gray-600">
                            {product.seller?.store_name} • ₹{product.price}
                          </p>
                          {product.category && (
                            <p className="text-xs text-gray-500 mt-1">
                              <i className="fas fa-tag mr-1"></i>
                              {product.category}
                            </p>
                          )}
                        </div>
                        <i className={`fas ${isSelected ? 'fa-check-circle text-blue-600' : hasActiveCampaign ? 'fa-ban text-red-400' : 'fa-circle text-gray-300'} flex-shrink-0`}></i>
                      </button>
                    );
                  })
                ) : (
                  <div className="text-center py-12 text-gray-500">
                    <i className="fas fa-inbox text-4xl mb-2 opacity-30"></i>
                    <p className="font-medium">No products found</p>
                    <p className="text-sm mt-1">Try adjusting your filters</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Campaign Creation Modal */}
      {isModalOpen && selectedProducts.length > 0 && !showProductSearch && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-[2px] flex items-center justify-center z-50 p-3 md:p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-white/50">
            <div className="p-4 md:p-6">
              {/* Header */}
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-lg md:text-2xl font-black text-gray-900">Create Campaign</h2>
                  <p className="text-sm text-gray-600 mt-1">No payment required</p>
                </div>
                <button onClick={closeModal} className="w-9 h-9 rounded-lg bg-gray-50 border border-gray-200 text-gray-500 hover:text-gray-700 hover:border-gray-300">
                  <i className="fas fa-times text-xl"></i>
                </button>
              </div>

              {/* Product Preview */}
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
                <div className="flex items-center gap-4">
                  <div className="flex-1">
                    <h3 className="font-semibold text-gray-900">{selectedProducts.length} product{selectedProducts.length > 1 ? 's' : ''} selected</h3>
                    <p className="text-sm text-gray-600">
                      <i className="fas fa-store text-xs mr-1"></i>
                      {selectedProducts.slice(0, 3).map((p) => p.seller?.store_name || 'Unknown Seller').join(', ')}
                      {selectedProducts.length > 3 ? ` +${selectedProducts.length - 3} more` : ''}
                    </p>
                    <p className="text-sm text-blue-600 mt-1">
                      {selectedProducts.slice(0, 3).map((p) => p.title).join(' • ')}
                      {selectedProducts.length > 3 ? ` • +${selectedProducts.length - 3} more` : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setShowProductSearch(true);
                    }}
                    className="px-4 py-2 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors font-medium text-sm"
                  >
                    <i className="fas fa-edit mr-1"></i>
                    Change
                  </button>
                </div>
              </div>

              {/* Form */}
              <div className="space-y-6">
                {/* Campaign Name */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Campaign Name *
                  </label>
                  <input
                    type="text"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder="Enter base campaign name"
                  />
                </div>

                {/* Duration */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Max Duration (Days) *
                  </label>
                  <input
                    type="number"
                    value={duration}
                    onChange={(e) => setDuration(parseInt(e.target.value) || 0)}
                    min="1"
                    max="90"
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <p className="text-sm text-gray-500 mt-1">Safety cutoff: {duration} days. Paid campaigns run until budget is exhausted.</p>
                </div>

                {/* Placements */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-3">
                    Ad Placements * (Select all where you want ads to appear)
                  </label>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {availablePlacements.map(placement => (
                      <label
                        key={placement.id}
                        className={`flex items-center gap-3 p-4 border-2 rounded-lg cursor-pointer transition-all ${
                          selectedPlacements.includes(placement.id)
                            ? 'border-blue-500 bg-blue-50'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selectedPlacements.includes(placement.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedPlacements([...selectedPlacements, placement.id]);
                            } else {
                              setSelectedPlacements(selectedPlacements.filter(p => p !== placement.id));
                            }
                          }}
                          className="w-4 h-4 text-blue-600"
                        />
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <i className={`fas ${placement.icon} text-blue-600`}></i>
                            <span className="font-medium text-gray-900 text-sm">{placement.label}</span>
                          </div>
                          <p className="text-xs text-gray-500">{placement.description}</p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Budget Limit Option */}
                <div>
                  <label className="flex items-center gap-3 p-4 border-2 border-gray-200 rounded-lg cursor-pointer hover:border-green-500 hover:bg-green-50 transition-all">
                    <input
                      type="checkbox"
                      checked={setBudgetLimit}
                      onChange={(e) => setSetBudgetLimit(e.target.checked)}
                      className="w-4 h-4 text-green-600"
                    />
                    <div className="flex-1">
                      <p className="font-medium text-gray-900">
                        <i className="fas fa-coins text-green-600 mr-2"></i>
                        Set Budget Limit (Optional)
                      </p>
                      <p className="text-xs text-gray-500 mt-1">Campaign will auto-pause when budget runs out</p>
                    </div>
                  </label>
                </div>

                {/* Budget Fields - Show only if setBudgetLimit is true */}
                {setBudgetLimit && (
                  <div className="bg-green-50 border border-green-200 rounded-lg p-4 space-y-4">
                    {/* Total Budget */}
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Total Campaign Budget (₹) - Optional
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-600 font-medium">₹</span>
                        <input
                          type="number"
                          value={totalBudget}
                          onChange={(e) => setTotalBudget(Math.max(0, parseInt(e.target.value) || 0))}
                          placeholder="e.g., 1000"
                          min="0"
                          className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                        />
                      </div>
                      <p className="text-xs text-gray-600 mt-1">
                        <i className="fas fa-info-circle mr-1"></i>
                        Once spent, campaign pauses automatically (0 = unlimited)
                      </p>
                    </div>

                    {/* Daily Budget */}
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Daily Budget (₹) - Optional
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-600 font-medium">₹</span>
                        <input
                          type="number"
                          value={dailyBudget}
                          onChange={(e) => setDailyBudget(Math.max(0, parseInt(e.target.value) || 0))}
                          placeholder="e.g., 100"
                          min="0"
                          className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                        />
                      </div>
                      <p className="text-xs text-gray-600 mt-1">
                        <i className="fas fa-info-circle mr-1"></i>
                        Resets daily (0 = unlimited)
                      </p>
                    </div>

                    {/* Budget Summary */}
                    <div className="bg-white rounded p-3 border border-green-200">
                      <p className="text-xs font-bold text-gray-700 mb-2">
                        <i className="fas fa-calculator text-green-600 mr-1"></i>
                        Budget Summary:
                      </p>
                      <div className="space-y-1 text-xs text-gray-600">
                        <div className="flex justify-between">
                          <span>Total Budget:</span>
                          <span className="font-bold">{totalBudget > 0 ? `₹${totalBudget}` : 'Unlimited'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Daily Budget:</span>
                          <span className="font-bold">{dailyBudget > 0 ? `₹${dailyBudget}/day` : 'Unlimited'}</span>
                        </div>
                        <div className="border-t border-gray-200 pt-1 mt-1 flex justify-between">
                          <span>Campaign Duration:</span>
                          <span className="font-bold">{duration} days</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Admin Note */}
                <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <i className="fas fa-crown text-purple-600 mt-1"></i>
                    <div>
                      <p className="font-semibold text-purple-900 mb-1">Admin Privilege</p>
                      <p className="text-sm text-purple-700">
                        This campaign will be created and activated immediately without any payment.
                        The seller will not be charged.
                        {setBudgetLimit && ' Budget limits will auto-pause the campaign when reached.'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-3 mt-6">
                <button
                  onClick={closeModal}
                  disabled={creating}
                  className="flex-1 px-5 py-2.5 border border-gray-300 text-gray-700 rounded-xl hover:bg-gray-50 font-semibold disabled:opacity-50 text-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={createCampaign}
                  disabled={creating}
                  className="flex-1 px-5 py-2.5 bg-gradient-to-r from-[#0f2a7a] to-[#2874f0] text-white rounded-xl hover:opacity-95 font-semibold disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                >
                  {creating ? (
                    <>
                      <i className="fas fa-circle-notch fa-spin mr-2"></i>
                      Creating...
                    </>
                  ) : (
                    <>
                      <i className="fas fa-rocket mr-2"></i>
                      Create & Launch {selectedProducts.length} Campaign{selectedProducts.length > 1 ? 's' : ''}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    </div>
  );
};
