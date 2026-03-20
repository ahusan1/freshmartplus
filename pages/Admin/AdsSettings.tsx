import React, { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { invalidateCachedSetting } from '../../lib/settingsCache.ts';

interface AdsSettings {
  pricing: {
    home_page_cpm: number;
    home_page_cpc: number;
    search_results_cpm: number;
    search_results_cpc: number;
    product_page_cpm: number;
    product_page_cpc: number;
    related_products_cpm: number;
    related_products_cpc: number;
    dashboard_cpm: number;
    dashboard_cpc: number;
    default_cpm: number;
    default_cpc: number;
  };
  approval: {
    auto_approve: boolean;
    min_budget: number;
    max_budget: number;
    default_duration_days: number;
  };
  limits: {
    max_active_campaigns_per_seller: number;
    min_daily_budget: number;
    impression_cap_per_product: number;
  };
  placements: {
    enabled_placements: string[];
  };
}

const DEFAULT_SETTINGS: AdsSettings = {
  pricing: {
    home_page_cpm: 50,
    home_page_cpc: 8,
    search_results_cpm: 30,
    search_results_cpc: 5,
    product_page_cpm: 40,
    product_page_cpc: 7,
    related_products_cpm: 25,
    related_products_cpc: 4,
    dashboard_cpm: 20,
    dashboard_cpc: 3,
    default_cpm: 35,
    default_cpc: 5
  },
  approval: {
    auto_approve: false,
    min_budget: 100,
    max_budget: 50000,
    default_duration_days: 7
  },
  limits: {
    max_active_campaigns_per_seller: 5,
    min_daily_budget: 50,
    impression_cap_per_product: 100000
  },
  placements: {
    enabled_placements: ['home', 'search', 'product_details', 'related_products', 'dashboard', 'category']
  }
};

export const AdsSettings: React.FC = () => {
  const [settings, setSettings] = useState<AdsSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'pricing' | 'approval' | 'limits' | 'placements'>('pricing');

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const { data, error } = await robustFetch<any[]>(
        supabase.from('ads_settings').select('*')
      );

      if (error) throw error;

      if (data && data.length > 0) {
        const merged = { ...DEFAULT_SETTINGS };
        data.forEach((row) => {
          if (row.key && row.value) {
            if (typeof row.value === 'object' && row.value !== null && (merged as any)[row.key]) {
              (merged as any)[row.key] = { ...(merged as any)[row.key], ...row.value };
            } else {
              (merged as any)[row.key] = row.value;
            }
          }
        });
        setSettings(merged);
      }
    } catch (err: any) {
      console.error('Settings fetch error:', err);
      toast.error('Failed to load settings');
    } finally {
      setLoading(false);
    }
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      // Save each settings category
      const updates = [
        { key: 'pricing', value: settings.pricing },
        { key: 'approval', value: settings.approval },
        { key: 'limits', value: settings.limits },
        { key: 'placements', value: settings.placements }
      ];

      for (const update of updates) {
        const { data, error } = await supabase.rpc('save_ads_setting', {
          p_key: update.key,
          p_value: update.value
        });

        if (error) throw error;

        const result = data as any;
        if (result?.success === false) {
          throw new Error(result.error || 'Failed to save setting');
        }
        
        // Invalidate cache for this setting so sellers get fresh data
        invalidateCachedSetting(update.key);
      }

      toast.success('Settings saved successfully!');
    } catch (err: any) {
      console.error('Save error:', err);
      toast.error(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const updatePricing = (field: keyof AdsSettings['pricing'], value: number) => {
    setSettings(prev => ({
      ...prev,
      pricing: { ...prev.pricing, [field]: value }
    }));
  };

  const updateApproval = (field: keyof AdsSettings['approval'], value: any) => {
    setSettings(prev => ({
      ...prev,
      approval: { ...prev.approval, [field]: value }
    }));
  };

  const updateLimits = (field: keyof AdsSettings['limits'], value: number) => {
    setSettings(prev => ({
      ...prev,
      limits: { ...prev.limits, [field]: value }
    }));
  };

  const togglePlacement = (placement: string) => {
    setSettings(prev => {
      const current = prev.placements.enabled_placements;
      const updated = current.includes(placement)
        ? current.filter(p => p !== placement)
        : [...current, placement];
      return {
        ...prev,
        placements: { enabled_placements: updated }
      };
    });
  };

  const allPlacements = [
    { id: 'home', label: 'Home Page', icon: 'fa-home', desc: 'Main homepage banner and featured section' },
    { id: 'search', label: 'Search Results', icon: 'fa-search', desc: 'Within search result listings' },
    { id: 'product_details', label: 'Product Details', icon: 'fa-box', desc: 'Product description pages' },
    { id: 'related_products', label: 'Related Products', icon: 'fa-layer-group', desc: 'Related/similar products section' },
    { id: 'dashboard', label: 'User Dashboard', icon: 'fa-chart-line', desc: 'User dashboard and order pages' },
    { id: 'category', label: 'Category Pages', icon: 'fa-tags', desc: 'Category browsing pages' }
  ];

  const getPricingKeysForPlacement = (placementId: string): { cpm: keyof AdsSettings['pricing']; cpc: keyof AdsSettings['pricing'] } => {
    switch (placementId) {
      case 'home':
        return { cpm: 'home_page_cpm', cpc: 'home_page_cpc' };
      case 'search':
        return { cpm: 'search_results_cpm', cpc: 'search_results_cpc' };
      case 'product_details':
        return { cpm: 'product_page_cpm', cpc: 'product_page_cpc' };
      case 'related_products':
        return { cpm: 'related_products_cpm', cpc: 'related_products_cpc' };
      case 'dashboard':
        return { cpm: 'dashboard_cpm', cpc: 'dashboard_cpc' };
      default:
        return { cpm: 'default_cpm', cpc: 'default_cpc' };
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <i className="fas fa-circle-notch fa-spin text-4xl text-blue-500"></i>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-3">
            <i className="fas fa-sliders text-blue-500"></i>
            Ads System Settings
          </h1>
          <p className="text-sm text-gray-500 mt-1">Configure advertising pricing, approval workflow, and placements</p>
        </div>
        <button
          onClick={saveSettings}
          disabled={saving}
          className="bg-blue-600 text-white px-6 py-3 rounded-xl font-bold text-sm flex items-center gap-2 hover:bg-blue-700 active:scale-95 transition-all disabled:opacity-50"
        >
          <i className={`fas ${saving ? 'fa-circle-notch fa-spin' : 'fa-save'}`}></i>
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6 bg-gray-50 p-2 rounded-xl">
        {[
          { id: 'pricing', label: 'Pricing', icon: 'fa-tags' },
          { id: 'approval', label: 'Approval', icon: 'fa-check-circle' },
          { id: 'limits', label: 'Limits', icon: 'fa-shield-halved' },
          { id: 'placements', label: 'Placements', icon: 'fa-map-marker-alt' }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`flex-1 px-4 py-3 rounded-lg font-bold text-sm flex items-center justify-center gap-2 transition-all ${
              activeTab === tab.id
                ? 'bg-white shadow-md text-blue-600'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <i className={`fas ${tab.icon}`}></i>
            {tab.label}
          </button>
        ))}
      </div>

      {/* Pricing Tab */}
      {activeTab === 'pricing' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-6">
          <div className="border-b border-gray-100 pb-4">
            <h2 className="text-lg font-black text-gray-900 flex items-center gap-2">
              <i className="fas fa-rupee-sign text-green-500"></i>
              Pricing (CPM + CPC)
            </h2>
            <p className="text-xs text-gray-500 mt-1">Set both CPM (per 1000 impressions) and CPC (per click) for each placement</p>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {[
              { cpmKey: 'home_page_cpm', cpcKey: 'home_page_cpc', label: 'Home Page', icon: 'fa-home', color: 'blue' },
              { cpmKey: 'product_page_cpm', cpcKey: 'product_page_cpc', label: 'Product Details', icon: 'fa-box-open', color: 'purple' },
              { cpmKey: 'search_results_cpm', cpcKey: 'search_results_cpc', label: 'Search Results', icon: 'fa-search', color: 'orange' },
              { cpmKey: 'related_products_cpm', cpcKey: 'related_products_cpc', label: 'Related Products', icon: 'fa-layer-group', color: 'pink' },
              { cpmKey: 'dashboard_cpm', cpcKey: 'dashboard_cpc', label: 'User Dashboard', icon: 'fa-chart-line', color: 'green' },
              { cpmKey: 'default_cpm', cpcKey: 'default_cpc', label: 'Default (Fallback)', icon: 'fa-tag', color: 'gray' }
            ].map(item => (
              <div key={item.cpmKey} className="border border-gray-200 rounded-xl p-4 space-y-3">
                <label className="block text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                  <i className={`fas ${item.icon} text-${item.color}-500`}></i>
                  {item.label}
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 font-bold">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="5"
                    value={settings.pricing[item.cpmKey as keyof typeof settings.pricing]}
                    onChange={(e) => updatePricing(item.cpmKey as any, parseFloat(e.target.value) || 0)}
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg font-bold text-gray-900 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <span className="text-gray-400 text-xs font-bold">/ 1K views</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 font-bold">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={settings.pricing[item.cpcKey as keyof typeof settings.pricing]}
                    onChange={(e) => updatePricing(item.cpcKey as any, parseFloat(e.target.value) || 0)}
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg font-bold text-gray-900 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <span className="text-gray-400 text-xs font-bold">/ click</span>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-blue-50 p-4 rounded-xl border border-blue-200">
            <p className="text-xs text-blue-800 flex items-center gap-2">
              <i className="fas fa-info-circle"></i>
              <span><strong>Billing:</strong> seller is charged for impressions (CPM) and clicks (CPC) together.</span>
            </p>
          </div>
        </div>
      )}

      {/* Approval Tab */}
      {activeTab === 'approval' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-6">
          <div className="border-b border-gray-100 pb-4">
            <h2 className="text-lg font-black text-gray-900 flex items-center gap-2">
              <i className="fas fa-check-circle text-green-500"></i>
              Campaign Approval Workflow
            </h2>
            <p className="text-xs text-gray-500 mt-1">Control how campaigns are approved before going live</p>
          </div>

          <div className="space-y-4">
            <div className="border border-gray-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <label className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <i className="fas fa-robot text-blue-500"></i>
                    Auto-Approve Campaigns
                  </label>
                  <p className="text-xs text-gray-500 mt-1">
                    Automatically approve campaigns without manual review
                  </p>
                </div>
                <button
                  onClick={() => updateApproval('auto_approve', !settings.approval.auto_approve)}
                  className={`relative w-14 h-8 rounded-full transition-colors ${
                    settings.approval.auto_approve ? 'bg-green-500' : 'bg-gray-300'
                  }`}
                >
                  <div
                    className={`absolute top-1 left-1 w-6 h-6 bg-white rounded-full shadow-md transition-transform ${
                      settings.approval.auto_approve ? 'translate-x-6' : ''
                    }`}
                  ></div>
                </button>
              </div>
              {!settings.approval.auto_approve && (
                <div className="bg-yellow-50 p-3 rounded-lg border border-yellow-200">
                  <p className="text-xs text-yellow-800 flex items-center gap-2">
                    <i className="fas fa-exclamation-triangle"></i>
                    Manual approval required. Admins must review each campaign before it goes live.
                  </p>
                </div>
              )}
            </div>

            <div className="grid md:grid-cols-3 gap-4">
              <div className="border border-gray-200 rounded-xl p-4">
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  <i className="fas fa-coins text-green-500 mr-2"></i>
                  Minimum Budget
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 font-bold">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={settings.approval.min_budget}
                    onChange={(e) => updateApproval('min_budget', parseFloat(e.target.value) || 0)}
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg font-bold focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="border border-gray-200 rounded-xl p-4">
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  <i className="fas fa-sack-dollar text-blue-500 mr-2"></i>
                  Maximum Budget
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 font-bold">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={settings.approval.max_budget}
                    onChange={(e) => updateApproval('max_budget', parseFloat(e.target.value) || 0)}
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg font-bold focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="border border-gray-200 rounded-xl p-4">
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  <i className="fas fa-calendar-days text-purple-500 mr-2"></i>
                  Default Duration (Days)
                </label>
                <input
                  type="number"
                  min="1"
                  max="90"
                  value={settings.approval.default_duration_days}
                  onChange={(e) => updateApproval('default_duration_days', parseInt(e.target.value) || 7)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg font-bold focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Limits Tab */}
      {activeTab === 'limits' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-6">
          <div className="border-b border-gray-100 pb-4">
            <h2 className="text-lg font-black text-gray-900 flex items-center gap-2">
              <i className="fas fa-shield-halved text-red-500"></i>
              Campaign Limits & Restrictions
            </h2>
            <p className="text-xs text-gray-500 mt-1">Set limits to prevent abuse and ensure fair usage</p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div className="border-2 border-blue-200 rounded-xl p-5 bg-blue-50">
              <div className="w-12 h-12 bg-blue-500 rounded-xl flex items-center justify-center mb-4">
                <i className="fas fa-bullhorn text-white text-xl"></i>
              </div>
              <label className="block text-sm font-bold text-gray-900 mb-2">
                Max Active Campaigns/Seller
              </label>
              <input
                type="number"
                min="1"
                max="20"
                value={settings.limits.max_active_campaigns_per_seller}
                onChange={(e) => updateLimits('max_active_campaigns_per_seller', parseInt(e.target.value) || 1)}
                className="w-full px-4 py-3 border border-blue-300 rounded-lg font-black text-2xl text-center focus:ring-2 focus:ring-blue-500 bg-white"
              />
              <p className="text-xs text-gray-600 mt-2">Maximum simultaneous active campaigns per seller</p>
            </div>

            <div className="border-2 border-green-200 rounded-xl p-5 bg-green-50">
              <div className="w-12 h-12 bg-green-500 rounded-xl flex items-center justify-center mb-4">
                <i className="fas fa-calendar-day text-white text-xl"></i>
              </div>
              <label className="block text-sm font-bold text-gray-900 mb-2">
                Minimum Daily Budget
              </label>
              <div className="flex items-center gap-2">
                <span className="text-gray-500 font-bold text-xl">₹</span>
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={settings.limits.min_daily_budget}
                  onChange={(e) => updateLimits('min_daily_budget', parseFloat(e.target.value) || 0)}
                  className="flex-1 px-4 py-3 border border-green-300 rounded-lg font-black text-2xl text-center focus:ring-2 focus:ring-green-500 bg-white"
                />
              </div>
              <p className="text-xs text-gray-600 mt-2">Minimum daily budget required for campaigns</p>
            </div>

            <div className="border-2 border-purple-200 rounded-xl p-5 bg-purple-50">
              <div className="w-12 h-12 bg-purple-500 rounded-xl flex items-center justify-center mb-4">
                <i className="fas fa-eye text-white text-xl"></i>
              </div>
              <label className="block text-sm font-bold text-gray-900 mb-2">
                Impression Cap/Product
              </label>
              <input
                type="number"
                min="1000"
                step="10000"
                value={settings.limits.impression_cap_per_product}
                onChange={(e) => updateLimits('impression_cap_per_product', parseInt(e.target.value) || 1000)}
                className="w-full px-4 py-3 border border-purple-300 rounded-lg font-black text-2xl text-center focus:ring-2 focus:ring-purple-500 bg-white"
              />
              <p className="text-xs text-gray-600 mt-2">Maximum impressions allowed per product</p>
            </div>
          </div>
        </div>
      )}

      {/* Placements Tab */}
      {activeTab === 'placements' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-6">
          <div className="border-b border-gray-100 pb-4">
            <h2 className="text-lg font-black text-gray-900 flex items-center gap-2">
              <i className="fas fa-map-marker-alt text-orange-500"></i>
              Ad Placement Locations
            </h2>
            <p className="text-xs text-gray-500 mt-1">Control where ads can be displayed across the platform</p>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {allPlacements.map(placement => {
              const isEnabled = settings.placements.enabled_placements.includes(placement.id);
              const pricingKeys = getPricingKeysForPlacement(placement.id);
              return (
                <div
                  key={placement.id}
                  className={`border-2 rounded-xl p-5 transition-all cursor-pointer ${
                    isEnabled
                      ? 'border-green-400 bg-green-50'
                      : 'border-gray-200 bg-gray-50 opacity-60'
                  }`}
                  onClick={() => togglePlacement(placement.id)}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                        isEnabled ? 'bg-green-500 text-white' : 'bg-gray-300 text-gray-600'
                      }`}>
                        <i className={`fas ${placement.icon}`}></i>
                      </div>
                      <div>
                        <h3 className="font-bold text-gray-900">{placement.label}</h3>
                        <p className="text-xs text-gray-600">{placement.desc}</p>
                      </div>
                    </div>
                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${
                      isEnabled ? 'border-green-500 bg-green-500' : 'border-gray-300'
                    }`}>
                      {isEnabled && <i className="fas fa-check text-white text-xs"></i>}
                    </div>
                  </div>
                  <div className="text-xs text-gray-500 flex items-center gap-2 mt-2">
                    <i className="fas fa-rupee-sign"></i>
                    <span>
                      CPM: ₹{settings.pricing[pricingKeys.cpm]} | CPC: ₹{settings.pricing[pricingKeys.cpc]}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-orange-50 p-4 rounded-xl border border-orange-200">
            <p className="text-xs text-orange-800 flex items-center gap-2">
              <i className="fas fa-lightbulb"></i>
              <span>Selected placements: <strong>{settings.placements.enabled_placements.length}</strong> enabled. Sellers can only choose from enabled placements.</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
