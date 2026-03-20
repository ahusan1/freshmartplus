import React, { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import { supabase } from '../../lib/supabase.ts';
import { Product } from '../../types.ts';
import { DEFAULT_CATEGORIES, ManagedCategory, parseCategoriesSetting } from '../../lib/categories.ts';

const DEFAULT_LAYOUT = {
  showHero: true,
  showFlashSale: true,
  showTopSelling: true,
  flashSaleIds: [] as string[],
  topSellingIds: [] as string[],
  banners: [] as any[],
  flashSaleEndTime: ''
};

export const AdminContentManagement: React.FC = () => {
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [layoutConfig, setLayoutConfig] = useState(DEFAULT_LAYOUT);
  const [flashSearch, setFlashSearch] = useState('');
  const [topSearch, setTopSearch] = useState('');
  const [managedCategories, setManagedCategories] = useState<ManagedCategory[]>(DEFAULT_CATEGORIES);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: settingsData } = await supabase.from('settings').select('*');
      if (!settingsData) return;

      const layout = settingsData.find(s => s.key === 'homepage_layout');
      if (layout && layout.value) {
        const parsed = JSON.parse(layout.value);
        if (typeof parsed.flashSaleIds === 'string') parsed.flashSaleIds = parsed.flashSaleIds.split(',').map((s: string) => s.trim()).filter(Boolean);
        if (typeof parsed.topSellingIds === 'string') parsed.topSellingIds = parsed.topSellingIds.split(',').map((s: string) => s.trim()).filter(Boolean);
        if (!Array.isArray(parsed.banners)) parsed.banners = Object.values(parsed.banners || {});
        parsed.banners = (parsed.banners || []).map((banner: any) => ({
          ...banner,
          audience: banner?.audience === 'desktop' || banner?.audience === 'mobile' ? banner.audience : 'all'
        }));
        setLayoutConfig({...DEFAULT_LAYOUT, ...parsed});
      }

      const categorySetting = settingsData.find(s => s.key === 'product_categories');
      setManagedCategories(parseCategoriesSetting(categorySetting?.value));

      const { data: prodData } = await supabase.from('products').select('id, title, preview_image').order('created_at', { ascending: false });
      if (prodData) setAllProducts(prodData as Product[]);
    } catch (err: any) {
      toast.error('Failed to load content');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await supabase.from('settings').upsert({
        key: 'homepage_layout', value: JSON.stringify(layoutConfig), updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

      const cleanCategories = managedCategories
        .map((category) => ({ name: category.name.trim(), img: category.img.trim() }))
        .filter((category) => category.name && category.img);

      if (cleanCategories.length === 0) {
        throw new Error('At least one valid category is required');
      }

      await supabase.from('settings').upsert({
        key: 'product_categories', value: JSON.stringify(cleanCategories), updated_at: new Date().toISOString()
      }, { onConflict: 'key' });
      
      toast.success('Content Updated & Deployed!');
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save content');
    } finally {
      setSaving(false);
    }
  };

  const addBanner = () => {
    setLayoutConfig(prev => ({
      ...prev,
      banners: [...prev.banners, { id: Date.now().toString(), title: '', sub: '', cta: '', cat: 'All', image_url: '', link_url: '', audience: 'all' }]
    }));
  };

  const updateBanner = (id: string, field: string, value: string) => {
    setLayoutConfig(prev => ({
      ...prev, banners: prev.banners.map(b => b.id === id ? { ...b, [field]: value } : b)
    }));
  };

  const removeBanner = (id: string) => {
    setLayoutConfig(prev => ({ ...prev, banners: prev.banners.filter(b => b.id !== id) }));
  };

  const addProductToList = (listKey: 'flashSaleIds' | 'topSellingIds', productId: string) => {
    setLayoutConfig(prev => {
      const currentList = prev[listKey] || [];
      if (currentList.includes(productId)) return prev;
      return { ...prev, [listKey]: [...currentList, productId] };
    });
  };

  const removeProductFromList = (listKey: 'flashSaleIds' | 'topSellingIds', productId: string) => {
    setLayoutConfig(prev => ({ ...prev, [listKey]: (prev[listKey] || []).filter(id => id !== productId) }));
  };

  const moveProduct = (listKey: 'flashSaleIds' | 'topSellingIds', index: number, direction: 'up' | 'down') => {
    setLayoutConfig(prev => {
      const list = [...(prev[listKey] || [])];
      if (direction === 'up' && index > 0) {
        [list[index - 1], list[index]] = [list[index], list[index - 1]];
      } else if (direction === 'down' && index < list.length - 1) {
        [list[index + 1], list[index]] = [list[index], list[index + 1]];
      }
      return { ...prev, [listKey]: list };
    });
  };

  const addCategory = () => {
    setManagedCategories((prev) => [...prev, { name: '', img: '' }]);
  };

  const updateCategory = (index: number, field: 'name' | 'img', value: string) => {
    setManagedCategories((prev) => prev.map((category, idx) => idx === index ? { ...category, [field]: value } : category));
  };

  const removeCategory = (index: number) => {
    setManagedCategories((prev) => prev.filter((_, idx) => idx !== index));
  };

  const moveCategory = (index: number, direction: 'up' | 'down') => {
    setManagedCategories((prev) => {
      const next = [...prev];
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  if (loading) return <div className="flex justify-center py-20"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-5xl mx-auto px-4 pb-20">
      <div className="mb-12">
        <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight italic">Content Management</h1>
        <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mt-1">Manage hero banners, flash sales, top selling products, and categories</p>
      </div>

      <div className="bg-white rounded-[3rem] p-8 md:p-14 border border-gray-100 shadow-sm space-y-16">
        
        {/* SECTION VISIBILITY */}
        <div>
          <h2 className="text-xl font-black flex items-center gap-3 text-gray-900 italic mb-8">
            <i className="fas fa-eye text-purple-500"></i> Section Visibility
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <label className="flex items-center justify-between p-5 rounded-2xl border border-gray-100 bg-gray-50 cursor-pointer hover:border-blue-300 transition-all">
              <span className="font-black text-sm text-gray-700">Show Hero Banner</span>
              <input type="checkbox" className="w-5 h-5 accent-[#2874f0]" checked={layoutConfig.showHero} onChange={(e) => setLayoutConfig({...layoutConfig, showHero: e.target.checked})} />
            </label>
            <label className="flex items-center justify-between p-5 rounded-2xl border border-gray-100 bg-gray-50 cursor-pointer hover:border-blue-300 transition-all">
              <span className="font-black text-sm text-gray-700">Show Flash Sale</span>
              <input type="checkbox" className="w-5 h-5 accent-orange-500" checked={layoutConfig.showFlashSale} onChange={(e) => setLayoutConfig({...layoutConfig, showFlashSale: e.target.checked})} />
            </label>
            <label className="flex items-center justify-between p-5 rounded-2xl border border-gray-100 bg-gray-50 cursor-pointer hover:border-blue-300 transition-all">
              <span className="font-black text-sm text-gray-700">Show Top Selling</span>
              <input type="checkbox" className="w-5 h-5 accent-emerald-500" checked={layoutConfig.showTopSelling} onChange={(e) => setLayoutConfig({...layoutConfig, showTopSelling: e.target.checked})} />
            </label>
          </div>
        </div>

        {/* HERO BANNER UPLOADS */}
        <div className="pt-10 border-t border-gray-50">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl font-black flex items-center gap-3 text-gray-900 italic"><i className="fas fa-image text-[#2874f0]"></i> Hero Banners Upload</h2>
            <button onClick={addBanner} className="text-[10px] font-black uppercase bg-blue-50 text-[#2874f0] px-4 py-2 rounded-lg hover:bg-blue-100 transition-colors">+ Add Banner</button>
          </div>
          
          <div className="space-y-6">
            {layoutConfig.banners?.map((banner) => (
              <div key={banner.id} className="p-6 bg-white border border-gray-200 rounded-3xl shadow-sm relative overflow-hidden flex flex-col md:flex-row gap-6">
                <button onClick={() => removeBanner(banner.id)} className="absolute top-4 right-4 text-red-400 hover:text-red-600 bg-red-50 p-2 rounded-full z-10"><i className="fas fa-trash"></i></button>
                
                <div className="w-full md:w-1/3 h-40 bg-gray-100 rounded-2xl overflow-hidden relative flex shrink-0 items-center justify-center border border-gray-200">
                  {banner.image_url ? (
                    <img src={banner.image_url} className="w-full h-full object-cover" alt="Banner Preview" />
                  ) : (
                    <div className="text-gray-400 flex flex-col items-center"><i className="fas fa-image text-3xl mb-2"></i><span className="text-[10px] font-bold uppercase tracking-widest">No Image Link</span></div>
                  )}
                </div>

                <div className="flex-grow grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Show On Device</label>
                    <select
                      value={banner.audience || 'all'}
                      onChange={e => updateBanner(banner.id, 'audience', e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 text-xs font-bold outline-none focus:border-[#2874f0] bg-gray-50"
                    >
                      <option value="all">All Devices</option>
                      <option value="desktop">Desktop Only</option>
                      <option value="mobile">Mobile Only</option>
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Image URL (Required)</label>
                    <input type="text" value={banner.image_url} onChange={e => updateBanner(banner.id, 'image_url', e.target.value)} className="w-full px-4 py-3 rounded-xl border border-gray-200 text-xs font-bold outline-none focus:border-[#2874f0] bg-gray-50" placeholder="https://..." />
                  </div>
                  <div className="md:col-span-2 border-t border-gray-100 pt-4 mt-2">
                    <label className="block text-[10px] font-black text-[#2874f0] uppercase tracking-widest mb-1"><i className="fas fa-link"></i> Click Action (Optional)</label>
                    <input type="text" value={banner.link_url || ''} onChange={e => updateBanner(banner.id, 'link_url', e.target.value)} className="w-full px-4 py-3 rounded-xl border border-blue-100 text-xs font-bold outline-none focus:border-[#2874f0] bg-blue-50/30" placeholder="Where should this image take the user? (e.g. https://...)" />
                  </div>
                  <div className="md:col-span-2">
                    <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mb-2 mt-2 border-b pb-2">Optional Text Overlays (Leave blank for clean image)</p>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Headline</label>
                    <input type="text" value={banner.title} onChange={e => updateBanner(banner.id, 'title', e.target.value)} className="w-full px-4 py-3 rounded-xl border border-gray-200 text-xs font-bold outline-none focus:border-[#2874f0]" placeholder="(Optional)" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Subtitle</label>
                    <input type="text" value={banner.sub} onChange={e => updateBanner(banner.id, 'sub', e.target.value)} className="w-full px-4 py-3 rounded-xl border border-gray-200 text-xs font-bold outline-none focus:border-[#2874f0]" placeholder="(Optional)" />
                  </div>
                </div>
              </div>
            ))}
            {layoutConfig.banners?.length === 0 && <div className="text-center py-6 bg-gray-50 rounded-3xl border border-dashed border-gray-300 text-gray-400 font-bold text-xs uppercase tracking-widest">Default generic banners are currently active. Add a banner above to override them.</div>}
          </div>
        </div>

        {/* FEATURE PRODUCT SELECTION */}
        <div className="pt-10 border-t border-gray-50">
          <h2 className="text-xl font-black flex items-center gap-3 text-gray-900 italic mb-8">
            <i className="fas fa-boxes text-orange-500"></i> Feature Product Selection
          </h2>
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            
            {/* FLASH SALE SELECTOR */}
            <div className="bg-orange-50/40 p-6 rounded-[2rem] border border-orange-100 flex flex-col h-full">
              <div className="flex items-center justify-between mb-4">
                <label className="block text-sm font-black text-orange-600 uppercase tracking-widest flex items-center gap-2"><i className="fas fa-bolt"></i> Flash Sale</label>
                <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-orange-200 shadow-sm">
                  <i className="far fa-clock text-orange-500 text-[10px]"></i>
                  <input 
                    type="datetime-local" 
                    value={layoutConfig.flashSaleEndTime || ''} 
                    onChange={e => setLayoutConfig({...layoutConfig, flashSaleEndTime: e.target.value})}
                    className="text-[10px] font-black outline-none text-orange-800 bg-transparent"
                  />
                </div>
              </div>
              
              <div className="relative mb-6">
                <div className="flex items-center bg-white border border-orange-200 rounded-xl overflow-hidden shadow-sm">
                  <i className="fas fa-search text-gray-300 pl-4"></i>
                  <input type="text" value={flashSearch} onChange={e => setFlashSearch(e.target.value)} placeholder="Search inventory to add..." className="w-full px-3 py-3 text-xs font-bold outline-none" />
                </div>
                {flashSearch && (
                  <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-xl shadow-2xl border border-gray-100 max-h-48 overflow-y-auto z-50">
                    {allProducts.filter(p => p.title.toLowerCase().includes(flashSearch.toLowerCase()) && !layoutConfig.flashSaleIds.includes(p.id)).map(p => (
                      <button key={p.id} onClick={() => { addProductToList('flashSaleIds', p.id); setFlashSearch(''); }} className="w-full text-left p-3 hover:bg-orange-50 border-b border-gray-50 flex items-center gap-3 transition-colors">
                        <img src={p.preview_image} className="w-8 h-8 rounded object-cover border border-gray-200" alt="" />
                        <span className="text-xs font-bold text-gray-700">{p.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-grow space-y-2 bg-white p-4 rounded-2xl border border-orange-100 overflow-y-auto max-h-64">
                {layoutConfig.flashSaleIds?.length === 0 && <p className="text-[10px] text-gray-400 font-bold text-center py-4 uppercase tracking-widest">No products selected. System will auto-populate with discounted items.</p>}
                {layoutConfig.flashSaleIds?.map((id, index) => {
                  const p = allProducts.find(prod => prod.id === id);
                  if (!p) return null;
                  return (
                    <div key={id} className="flex items-center justify-between bg-gray-50 px-3 py-2.5 rounded-xl border border-gray-100 group">
                      <div className="flex items-center gap-3 overflow-hidden">
                        <img src={p.preview_image} className="w-8 h-8 rounded-lg object-cover shadow-sm" alt="" />
                        <span className="text-xs font-bold text-gray-700 truncate">{p.title}</span>
                      </div>
                      <div className="flex items-center gap-1 opacity-50 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => moveProduct('flashSaleIds', index, 'up')} disabled={index === 0} className="w-6 h-6 flex items-center justify-center text-gray-500 hover:text-blue-500 disabled:opacity-30"><i className="fas fa-chevron-up text-[10px]"></i></button>
                        <button onClick={() => moveProduct('flashSaleIds', index, 'down')} disabled={index === layoutConfig.flashSaleIds.length - 1} className="w-6 h-6 flex items-center justify-center text-gray-500 hover:text-blue-500 disabled:opacity-30"><i className="fas fa-chevron-down text-[10px]"></i></button>
                        <button onClick={() => removeProductFromList('flashSaleIds', id)} className="w-6 h-6 flex items-center justify-center text-red-400 hover:text-red-600 ml-1"><i className="fas fa-trash text-[10px]"></i></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* TOP SELLING SELECTOR */}
            <div className="bg-emerald-50/40 p-6 rounded-[2rem] border border-emerald-100 flex flex-col h-full">
              <label className="block text-sm font-black text-emerald-600 mb-4 uppercase tracking-widest flex items-center gap-2"><i className="fas fa-crown"></i> Top Selling</label>
              
              <div className="relative mb-6">
                <div className="flex items-center bg-white border border-emerald-200 rounded-xl overflow-hidden shadow-sm">
                  <i className="fas fa-search text-gray-300 pl-4"></i>
                  <input type="text" value={topSearch} onChange={e => setTopSearch(e.target.value)} placeholder="Search inventory to add..." className="w-full px-3 py-3 text-xs font-bold outline-none" />
                </div>
                {topSearch && (
                  <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-xl shadow-2xl border border-gray-100 max-h-48 overflow-y-auto z-50">
                    {allProducts.filter(p => p.title.toLowerCase().includes(topSearch.toLowerCase()) && !layoutConfig.topSellingIds.includes(p.id)).map(p => (
                      <button key={p.id} onClick={() => { addProductToList('topSellingIds', p.id); setTopSearch(''); }} className="w-full text-left p-3 hover:bg-emerald-50 border-b border-gray-50 flex items-center gap-3 transition-colors">
                        <img src={p.preview_image} className="w-8 h-8 rounded object-cover border border-gray-200" alt="" />
                        <span className="text-xs font-bold text-gray-700">{p.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-grow space-y-2 bg-white p-4 rounded-2xl border border-emerald-100 overflow-y-auto max-h-64">
                {layoutConfig.topSellingIds?.length === 0 && <p className="text-[10px] text-gray-400 font-bold text-center py-4 uppercase tracking-widest">No products selected. System will auto-populate with top products.</p>}
                {layoutConfig.topSellingIds?.map((id, index) => {
                  const p = allProducts.find(prod => prod.id === id);
                  if (!p) return null;
                  return (
                    <div key={id} className="flex items-center justify-between bg-gray-50 px-3 py-2.5 rounded-xl border border-gray-100 group">
                      <div className="flex items-center gap-3 overflow-hidden">
                        <img src={p.preview_image} className="w-8 h-8 rounded-lg object-cover shadow-sm" alt="" />
                        <span className="text-xs font-bold text-gray-700 truncate">{p.title}</span>
                      </div>
                      <div className="flex items-center gap-1 opacity-50 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => moveProduct('topSellingIds', index, 'up')} disabled={index === 0} className="w-6 h-6 flex items-center justify-center text-gray-500 hover:text-blue-500 disabled:opacity-30"><i className="fas fa-chevron-up text-[10px]"></i></button>
                        <button onClick={() => moveProduct('topSellingIds', index, 'down')} disabled={index === layoutConfig.topSellingIds.length - 1} className="w-6 h-6 flex items-center justify-center text-gray-500 hover:text-blue-500 disabled:opacity-30"><i className="fas fa-chevron-down text-[10px]"></i></button>
                        <button onClick={() => removeProductFromList('topSellingIds', id)} className="w-6 h-6 flex items-center justify-center text-red-400 hover:text-red-600 ml-1"><i className="fas fa-trash text-[10px]"></i></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        </div>

        {/* CATEGORY MANAGEMENT */}
        <div className="pt-10 border-t border-gray-50">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl font-black flex items-center gap-3 text-gray-900 italic">
              <i className="fas fa-layer-group text-[#2874f0]"></i> Category Management
            </h2>
            <button
              onClick={addCategory}
              type="button"
              className="text-[10px] font-black uppercase bg-blue-50 text-[#2874f0] px-4 py-2 rounded-lg hover:bg-blue-100 transition-colors"
            >
              + Add Category
            </button>
          </div>

          <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mb-4">Add, edit, delete and reorder categories. Categories appear on the home page sidebar.</p>

          <div className="space-y-4">
            {managedCategories.map((category, index) => (
              <div key={`cat-${index}`} className="bg-white border border-gray-200 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-[84px_1fr_1fr_auto] gap-3 items-center">
                <div className="w-14 h-14 rounded-full border border-gray-200 bg-gray-50 p-2 flex items-center justify-center mx-auto md:mx-0">
                  {category.img ? (
                    <img src={category.img} alt={category.name || 'Category'} className="w-full h-full object-contain" />
                  ) : (
                    <i className="fas fa-image text-gray-300"></i>
                  )}
                </div>

                <input
                  type="text"
                  value={category.name}
                  onChange={(e) => updateCategory(index, 'name', e.target.value)}
                  placeholder="Category name"
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 text-xs font-bold outline-none focus:border-[#2874f0] bg-gray-50"
                />

                <input
                  type="text"
                  value={category.img}
                  onChange={(e) => updateCategory(index, 'img', e.target.value)}
                  placeholder="Logo image URL"
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 text-xs font-bold outline-none focus:border-[#2874f0] bg-gray-50"
                />

                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => moveCategory(index, 'up')}
                    disabled={index === 0}
                    className="w-8 h-8 rounded-lg border border-gray-200 text-gray-500 hover:text-blue-600 disabled:opacity-30"
                  >
                    <i className="fas fa-chevron-up text-[10px]"></i>
                  </button>
                  <button
                    type="button"
                    onClick={() => moveCategory(index, 'down')}
                    disabled={index === managedCategories.length - 1}
                    className="w-8 h-8 rounded-lg border border-gray-200 text-gray-500 hover:text-blue-600 disabled:opacity-30"
                  >
                    <i className="fas fa-chevron-down text-[10px]"></i>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCategory(index)}
                    className="w-8 h-8 rounded-lg border border-red-100 text-red-500 hover:bg-red-50"
                  >
                    <i className="fas fa-trash text-[10px]"></i>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* SAVE BUTTON */}
        <div className="pt-10 border-t border-gray-50 flex justify-center md:justify-end">
          <button onClick={handleSave} disabled={saving} className="w-full md:w-auto bg-gradient-to-r from-[#2874f0] to-[#1a5abf] hover:shadow-xl hover:shadow-blue-500/30 disabled:bg-gray-200 text-white font-black px-12 py-5 rounded-2xl transition-all shadow-lg flex items-center justify-center gap-3 active:scale-95 uppercase text-xs tracking-widest">
            {saving ? <i className="fas fa-circle-notch fa-spin"></i> : <i className="fas fa-cloud-arrow-up"></i>} 
            {saving ? 'Deploying Changes...' : 'Save & Deploy'}
          </button>
        </div>

      </div>
    </div>
  );
};
