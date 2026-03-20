import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { Product } from '../../types.ts';
import { DEFAULT_CATEGORIES, getManagedCategories } from '../../lib/categories.ts';

const ITEMS_PER_PAGE = 30;

export const ProductsList: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const currentPage = parseInt(searchParams.get('p') || '1', 10);
  const search = searchParams.get('q') || '';
  const categoryFilter = searchParams.get('cat') || 'All';
  const statusFilter = searchParams.get('status') || 'All';
  const sortBy = searchParams.get('sort') || 'newest';

  const [products, setProducts] = useState<any[]>([]);
  const [totalResults, setTotalResults] = useState(0);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES.map((category) => category.name));
  const [submitting, setSubmitting] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const [showEditModal, setShowEditModal] = useState(false);
  const [showStatsModal, setShowStatsModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [statsProduct, setStatsProduct] = useState<any>(null);
  const [rejectingProduct, setRejectingProduct] = useState<any>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  
  const [descMode, setDescMode] = useState<'text' | 'html'>('text');
  const [formData, setFormData] = useState({
    title: '', description: '', price: 0, original_price: 0,
    category: DEFAULT_CATEGORIES[0].name, format: '', resolution: '',
    preview_image: '', preview_images: [], sku: '', weight_grams: 0, stock_qty: 0, requires_shipping: true, is_enabled: true
  });

  // Homepage Layout for Flash Sale & Top Seller
  const [layoutConfig, setLayoutConfig] = useState<{
    flashSaleIds: string[];
    topSellingIds: string[];
  }>({ flashSaleIds: [], topSellingIds: [] });

  const updateParams = (updates: Record<string, string | null>) => {
    const newParams = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value === null || value === '' || value === 'All' || (key === 'p' && value === '1') || (key === 'sort' && value === 'newest')) {
        newParams.delete(key);
      } else {
        newParams.set(key, value);
      }
    });
    setSearchParams(newParams);
  };

  // Fetch homepage layout settings
  const fetchHomepageLayout = async () => {
    try {
      const { data } = await supabase.from('settings').select('value').eq('key', 'homepage_layout').single();
      if (data?.value) {
        const parsed = JSON.parse(data.value);
        setLayoutConfig({
          flashSaleIds: Array.isArray(parsed.flashSaleIds) ? parsed.flashSaleIds : [],
          topSellingIds: Array.isArray(parsed.topSellingIds) ? parsed.topSellingIds : []
        });
      }
    } catch (err) {
      console.error('Failed to fetch homepage layout:', err);
    }
  };

  // Toggle Flash Sale
  const toggleFlashSale = async (productId: string) => {
    try {
      const isCurrentlyFlash = layoutConfig.flashSaleIds.includes(productId);
      const newFlashIds = isCurrentlyFlash 
        ? layoutConfig.flashSaleIds.filter(id => id !== productId)
        : [...layoutConfig.flashSaleIds, productId];

      const newLayout = { ...layoutConfig, flashSaleIds: newFlashIds };
      
      // Fetch current complete settings to preserve other fields
      const { data: currentData } = await supabase.from('settings').select('value').eq('key', 'homepage_layout').single();
      const currentLayout = currentData?.value ? JSON.parse(currentData.value) : {};
      
      const { error } = await supabase.from('settings').upsert({
        key: 'homepage_layout',
        value: JSON.stringify({ ...currentLayout, flashSaleIds: newFlashIds }),
        updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

      if (error) throw error;
      
      setLayoutConfig(newLayout);
      toast.success(isCurrentlyFlash ? 'Removed from Flash Sale' : 'Added to Flash Sale!');
    } catch (err: any) {
      toast.error('Failed to update Flash Sale');
      console.error(err);
    }
  };

  // Toggle Top Seller
  const toggleTopSeller = async (productId: string) => {
    try {
      const isCurrentlyTop = layoutConfig.topSellingIds.includes(productId);
      const newTopIds = isCurrentlyTop 
        ? layoutConfig.topSellingIds.filter(id => id !== productId)
        : [...layoutConfig.topSellingIds, productId];

      const newLayout = { ...layoutConfig, topSellingIds: newTopIds };
      
      // Fetch current complete settings to preserve other fields
      const { data: currentData } = await supabase.from('settings').select('value').eq('key', 'homepage_layout').single();
      const currentLayout = currentData?.value ? JSON.parse(currentData.value) : {};
      
      const { error } = await supabase.from('settings').upsert({
        key: 'homepage_layout',
        value: JSON.stringify({ ...currentLayout, topSellingIds: newTopIds }),
        updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

      if (error) throw error;
      
      setLayoutConfig(newLayout);
      toast.success(isCurrentlyTop ? 'Removed from Top Seller' : 'Added to Top Seller!');
    } catch (err: any) {
      toast.error('Failed to update Top Seller');
      console.error(err);
    }
  };

  const fetchPaginatedData = useCallback(async () => {
    setLoading(true);
    try {
      let qb = supabase.from('products').select('*', { count: 'exact' });

      if (categoryFilter !== 'All') qb = qb.eq('category', categoryFilter);
      if (statusFilter === 'Active') qb = qb.eq('is_enabled', true);
      else if (statusFilter === 'Draft') qb = qb.eq('is_enabled', false);
      else if (statusFilter === 'Verified') qb = qb.eq('is_verified', true);
      else if (statusFilter === 'Pending') qb = qb.eq('is_verified', false).is('rejection_reason', null);
      else if (statusFilter === 'Rejected') qb = qb.eq('is_verified', false).not('rejection_reason', 'is', null);
      if (search.trim()) {
        const term = `%${search}%`;
        qb = qb.or(`title.ilike.${term},category.ilike.${term}`);
      }

      if (sortBy === 'price_desc') qb = qb.order('price', { ascending: false });
      else if (sortBy === 'price_asc') qb = qb.order('price', { ascending: true });
      else if (sortBy === 'views_desc') qb = qb.order('views', { ascending: false });
      else qb = qb.order('created_at', { ascending: false });

      const from = (currentPage - 1) * ITEMS_PER_PAGE;
      qb = qb.range(from, from + ITEMS_PER_PAGE - 1);

      const { data: prods, count, error } = await robustFetch<any>(qb);
      if (error) throw error;
      setTotalResults(count || 0);

      if (prods && prods.length > 0) {
        const sellerIds = Array.from(new Set((prods || []).map((p: any) => p.seller_id).filter(Boolean)));
        let sellerMap: Record<string, string> = {};
        if (sellerIds.length > 0) {
          const { data: sellers } = await supabase.from('users').select('id,name,store_name').in('id', sellerIds);
          sellerMap = (sellers || []).reduce((acc: Record<string, string>, row: any) => {
            acc[row.id] = row.store_name || row.name || 'Seller';
            return acc;
          }, {});
        }

        const pIds = prods.map((p: any) => p.id);
        const { data: ords } = await supabase.from('orders').select('product_id, final_price, unit_price').in('product_id', pIds).eq('status', 'paid');
        
        let finalProds = prods.map((p: any) => {
           const pOrders = (ords || []).filter(o => o.product_id === p.id);
           const sales = pOrders.length;
           const revenue = pOrders.reduce((acc, o) => acc + (Number(o.final_price) || Number(o.unit_price) || p.price), 0);
           return { ...p, seller_name: sellerMap[p.seller_id] || null, stats: { views: p.views || 0, sales, revenue } };
        });

        if (sortBy === 'sales_desc') {
            finalProds = finalProds.sort((a, b) => b.stats.sales - a.stats.sales);
        }
        setProducts(finalProds);
      } else {
        setProducts([]);
      }
    } catch (err) {
      console.error(err);
      toast.error("Failed to load products");
    } finally {
      setLoading(false);
    }
  }, [currentPage, search, categoryFilter, statusFilter, sortBy, refreshTrigger]);

  useEffect(() => { const t = setTimeout(fetchPaginatedData, 300); return () => clearTimeout(t); }, [fetchPaginatedData]);

  useEffect(() => {
    fetchHomepageLayout();
  }, []);

  useEffect(() => {
    const loadCategories = async () => {
      const managed = await getManagedCategories();
      const names = managed.map((category) => category.name);
      setCategories(names);
      setFormData((prev) => {
        if (prev.category && names.includes(prev.category)) return prev;
        return { ...prev, category: names[0] || DEFAULT_CATEGORIES[0].name };
      });
    };

    loadCategories();
  }, []);

  const totalPages = Math.ceil(totalResults / ITEMS_PER_PAGE) || 1;
  const paginationRange = useMemo(() => {
    const range: (number | string)[] = [];
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || (i >= currentPage - 1 && i <= currentPage + 1)) range.push(i);
      else if (range[range.length - 1] !== '...') range.push('...');
    }
    return range;
  }, [currentPage, totalPages]);

  const handleVerify = async (id: string) => {
     const { error } = await supabase
       .from('products')
       .update({ is_verified: true, is_enabled: true, rejection_reason: null, reviewed_at: new Date().toISOString() })
       .eq('id', id);
     if(error) return toast.error(`Error: ${error.message}`);
     toast.success("Asset Verified & Published!");
     setRefreshTrigger(p=>p+1);
  };

  const openRejectModal = (product: any) => {
    setRejectingProduct(product);
    setRejectionReason(product?.rejection_reason || '');
    setShowRejectModal(true);
  };

  const handleRejectSubmit = async () => {
    if (!rejectingProduct?.id) return;
    if (!rejectionReason.trim()) {
      toast.error('Please enter rejection reason');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase
        .from('products')
        .update({
          is_verified: false,
          is_enabled: false,
          rejection_reason: rejectionReason.trim(),
          reviewed_at: new Date().toISOString()
        })
        .eq('id', rejectingProduct.id);

      if (error) throw error;

      toast.success('Product rejected successfully');
      setShowRejectModal(false);
      setRejectingProduct(null);
      setRejectionReason('');
      setRefreshTrigger((p) => p + 1);
    } catch (err: any) {
      toast.error(`Reject failed: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditClick = (product: Product) => {
    setEditingProduct(product);
    setDescMode(/<\/?[a-z][\s\S]*>/i.test(product.description || '') ? 'html' : 'text');
    setFormData({
      title: product.title, description: product.description || '', price: product.price, original_price: product.original_price || 0,
      category: product.category || categories[0] || DEFAULT_CATEGORIES[0].name, format: product.format || '', resolution: product.resolution || '', preview_image: product.preview_image || '',
      preview_images: product.preview_images || [],
      sku: product.sku || product.file_url || '', weight_grams: product.weight_grams || 0, stock_qty: product.stock_qty || 0, requires_shipping: product.requires_shipping ?? true, is_enabled: product.is_enabled
    });
    setShowEditModal(true);
  };

  const handleDelete = async (id: string) => {
    if(window.confirm('Delete this product permanently?')) {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if(error) toast.error(`Error: ${error.message}`);
      else { toast.success('Product removed'); setRefreshTrigger(p=>p+1); }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const physicalPayload = {
        ...formData,
        file_url: formData.sku,
        sku: formData.sku,
      };

      if (editingProduct) {
        const { error } = await supabase.from('products').update(physicalPayload).eq('id', editingProduct.id);
        if(error) throw error;
        toast.success('Product updated!');
      } else {
        // Admin adding new product -> Always verified & active
        const { error } = await supabase.from('products').insert({
          ...physicalPayload,
          is_verified: true
        });
        if(error) throw error;
        toast.success('New product published!');
      }
      setShowEditModal(false);
      setRefreshTrigger(p=>p+1);
    } catch (err: any) { 
      toast.error(`Operation Failed: ${err.message}`); 
    } finally { 
      setSubmitting(false); 
    }
  };

  const addPreviewImage = () => {
    setFormData(prev => ({
      ...prev,
      preview_images: [...(prev.preview_images || []), '']
    }));
  };

  const removePreviewImage = (index: number) => {
    setFormData(prev => ({
      ...prev,
      preview_images: (prev.preview_images || []).filter((_, i) => i !== index)
    }));
  };

  const updatePreviewImage = (index: number, url: string) => {
    setFormData(prev => ({
      ...prev,
      preview_images: (prev.preview_images || []).map((img, i) => i === index ? url : img)
    }));
  };

  const formatNumber = (num: number) => num >= 1000 ? (num / 1000).toFixed(1) + 'K' : num.toString();

  return (
    <div className="max-w-7xl mx-auto px-4 pb-24 pt-4 md:pt-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8 md:mb-10">
        <div>
          <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight italic">Inventory Intelligence</h1>
          <p className="text-[10px] md:text-xs text-gray-500 font-bold uppercase tracking-widest mt-2 flex items-center gap-2"><i className="fas fa-radar text-[#2874f0]"></i> Server-Side Tracked Products</p>
        </div>
        <button onClick={() => {setEditingProduct(null); setFormData({title: '', description: '', price: 0, original_price: 0, category: categories[0] || DEFAULT_CATEGORIES[0].name, format: '', resolution: '', preview_image: '', preview_images: [], sku: '', weight_grams: 0, stock_qty: 0, requires_shipping: true, is_enabled: true}); setShowEditModal(true);}} className="bg-[#2874f0] text-white px-6 py-3.5 rounded-xl font-black text-[10px] md:text-xs uppercase tracking-widest shadow-lg shadow-blue-500/30 hover:bg-[#1a5abf] active:scale-95 transition-all flex items-center justify-center gap-2"><i className="fas fa-plus"></i> Add Product</button>
      </div>

      <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 md:p-6 border-b border-gray-100 flex flex-col xl:flex-row xl:items-center gap-4 bg-gray-50/50">
          <div className="relative flex-grow">
             <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
             <input type="text" placeholder="Search by title or category..." className="w-full pl-11 pr-4 py-3 rounded-xl border border-gray-200 bg-white focus:border-[#2874f0] focus:ring-4 focus:ring-blue-50 outline-none font-semibold text-sm transition-all" value={search} onChange={(e) => updateParams({ q: e.target.value, p: '1' })} />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 shrink-0">
            <div className="relative col-span-2 md:col-span-1">
              <select className="w-full pl-10 pr-10 py-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 outline-none font-semibold text-xs text-gray-700 appearance-none" value={sortBy} onChange={(e) => updateParams({ sort: e.target.value, p: '1' })}>
                <option value="newest">Sort: Newest First</option>
                <option value="sales_desc">Sort: Top Sellers</option>
                <option value="views_desc">Sort: Most Viewed</option>
                <option value="price_desc">Sort: Price (High-Low)</option>
                <option value="price_asc">Sort: Price (Low-High)</option>
              </select>
              <i className="fas fa-sort-amount-down absolute left-4 top-1/2 -translate-y-1/2 text-[#2874f0] text-[12px] pointer-events-none"></i>
            </div>
            <select className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 outline-none font-semibold text-xs text-gray-700" value={categoryFilter} onChange={(e) => updateParams({ cat: e.target.value, p: '1' })}>
              <option value="All">All Categories</option>
              {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
            </select>
            <select className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 outline-none font-semibold text-xs text-gray-700" value={statusFilter} onChange={(e) => updateParams({ status: e.target.value, p: '1' })}>
              <option value="All">All Statuses</option>
              <option value="Verified">✓ Verified</option>
              <option value="Pending">⏳ Pending Review</option>
              <option value="Rejected">✗ Rejected</option>
              <option value="Active">Live (Active)</option>
              <option value="Draft">Hidden (Draft)</option>
            </select>
          </div>
        </div>

        {loading ? <div className="py-24 flex justify-center"><i className="fas fa-circle-notch fa-spin text-3xl text-[#2874f0]"></i></div> : products.length === 0 ? (
          <div className="py-24 text-center text-gray-500 font-medium">No products found</div>
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-white border-b border-gray-100">
                    <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest bg-gray-50/50">Product Info</th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest bg-gray-50/50">Performance (Real)</th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest bg-gray-50/50 text-center">Status</th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest bg-gray-50/50 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {products.map((product: any) => (
                    <tr key={product.id} className="hover:bg-blue-50/30 transition-colors group">
                      <td className="px-6 py-5">
                        <div className="flex items-center gap-4">
                          <div className="w-16 h-16 rounded-xl border border-gray-100 bg-white p-1.5 flex items-center justify-center shrink-0">
                            <img src={product.preview_image} className="max-w-full max-h-full object-contain" alt="" />
                          </div>
                          <div>
                            <p className="font-bold text-gray-900 text-sm truncate max-w-[200px]">{product.title}</p>
                            <p className="text-[10px] text-gray-500 font-semibold uppercase tracking-widest mb-1">{product.category}</p>
                            <p className="text-gray-900 font-black text-sm">₹{product.price}</p>
                            {product.seller_name && <p className="text-[9px] text-amber-600 font-bold bg-amber-50 px-2 py-0.5 rounded mt-1 inline-block border border-amber-100">Seller: {product.seller_name}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex flex-col gap-1 w-full max-w-[200px] text-xs font-bold text-gray-600">
                          <div className="flex justify-between"><span className="font-medium">Views:</span> <span className="text-gray-900">{formatNumber(product.stats?.views)}</span></div>
                          <div className="flex justify-between"><span className="font-medium">Sales:</span> <span className="text-[#2874f0]">{product.stats?.sales}</span></div>
                          <div className="flex justify-between"><span className="font-medium">Revenue:</span> <span className="text-emerald-600">₹{(product.stats?.revenue || 0).toLocaleString()}</span></div>
                        </div>
                      </td>
                      <td className="px-6 py-5 text-center">
                        <div className="flex flex-col gap-1 items-center">
                          {product.is_verified ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-600">
                              <i className="fas fa-check-circle"></i> Verified
                            </span>
                          ) : product.rejection_reason ? (
                            <>
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-wider bg-rose-50 text-rose-600">
                                <i className="fas fa-times-circle"></i> Rejected
                              </span>
                              <div className="mt-1 max-w-[200px] group relative">
                                <p className="text-[9px] text-rose-600 font-semibold truncate cursor-help">
                                  {product.rejection_reason}
                                </p>
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10">
                                  <div className="bg-gray-900 text-white text-[10px] font-medium px-3 py-2 rounded-lg shadow-lg max-w-xs whitespace-normal">
                                    <p className="font-bold text-rose-400 mb-1">Rejection Reason:</p>
                                    {product.rejection_reason}
                                  </div>
                                </div>
                              </div>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-50 text-amber-600">
                              <i className="fas fa-clock"></i> Pending
                            </span>
                          )}
                          {!product.is_enabled && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider bg-gray-100 text-gray-500">
                              <i className="fas fa-eye-slash"></i> Hidden
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-5 text-right">
                        <div className="flex items-center justify-end gap-2">
                           {!product.is_verified && <button onClick={() => handleVerify(product.id)} className="px-3 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 hover:bg-emerald-600 hover:text-white transition-all font-black text-[10px] uppercase tracking-widest"><i className="fas fa-check-double mr-1"></i> Verify</button>}
                           <button 
                             onClick={() => toggleFlashSale(product.id)} 
                             className={`w-9 h-9 rounded-xl border transition-all flex items-center justify-center ${layoutConfig.flashSaleIds.includes(product.id) ? 'bg-orange-500 text-white border-orange-600 shadow-lg shadow-orange-500/30' : 'bg-orange-50 text-orange-600 border-orange-100 hover:bg-orange-100'}`}
                             title={layoutConfig.flashSaleIds.includes(product.id) ? 'Remove from Flash Sale' : 'Add to Flash Sale'}
                           >
                             <i className="fas fa-bolt"></i>
                           </button>
                           <button 
                             onClick={() => toggleTopSeller(product.id)} 
                             className={`w-9 h-9 rounded-xl border transition-all flex items-center justify-center ${layoutConfig.topSellingIds.includes(product.id) ? 'bg-emerald-500 text-white border-emerald-600 shadow-lg shadow-emerald-500/30' : 'bg-emerald-50 text-emerald-600 border-emerald-100 hover:bg-emerald-100'}`}
                             title={layoutConfig.topSellingIds.includes(product.id) ? 'Remove from Top Seller' : 'Add to Top Seller'}
                           >
                             <i className="fas fa-crown"></i>
                           </button>
                           {!!product.seller_id && (
                             <button
                               onClick={() => openRejectModal(product)}
                               className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 hover:bg-rose-600 hover:text-white transition-all flex items-center justify-center"
                               title="Reject Product"
                             >
                               <i className="fas fa-ban"></i>
                             </button>
                           )}
                           <button onClick={() => handleEditClick(product)} className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 hover:bg-[#2874f0] hover:text-white transition-all flex items-center justify-center"><i className="fas fa-pen"></i></button>
                           <button onClick={() => handleDelete(product.id)} className="w-9 h-9 rounded-xl bg-red-50 text-red-600 border border-red-100 hover:bg-red-600 hover:text-white transition-all flex items-center justify-center"><i className="fas fa-trash"></i></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden divide-y divide-gray-100">
              {products.map((product: any) => (
                <div key={product.id} className="p-4 flex flex-col gap-4">
                   <div className="flex items-start gap-4">
                      <div className="w-20 h-20 rounded-xl border border-gray-100 bg-white p-2 flex items-center justify-center shrink-0">
                        <img src={product.preview_image} className="max-w-full max-h-full object-contain" alt="" />
                      </div>
                      <div className="min-w-0 flex-grow">
                        <p className="font-bold text-gray-900 text-sm truncate">{product.title}</p>
                        <p className="text-[10px] font-black text-gray-500 uppercase">{product.category}</p>
                        <p className="text-gray-900 font-black text-sm mt-1">₹{product.price}</p>
                        <div className="grid grid-cols-3 gap-2 mt-2 text-[11px] font-bold">
                          <div className="bg-blue-50 px-2 py-1 rounded text-center">
                            <span className="block text-[9px] text-gray-500 uppercase">Views</span>
                            <span className="text-gray-900">{formatNumber(product.stats?.views)}</span>
                          </div>
                          <div className="bg-indigo-50 px-2 py-1 rounded text-center">
                            <span className="block text-[9px] text-gray-500 uppercase">Sales</span>
                            <span className="text-[#2874f0]">{product.stats?.sales}</span>
                          </div>
                          <div className="bg-emerald-50 px-2 py-1 rounded text-center">
                            <span className="block text-[9px] text-gray-500 uppercase">Revenue</span>
                            <span className="text-emerald-600">₹{(product.stats?.revenue || 0).toLocaleString('en-IN', {maximumFractionDigits: 0})}</span>
                          </div>
                        </div>
                        {product.seller_name && <p className="text-[9px] text-amber-600 font-bold mt-1">Seller: {product.seller_name}</p>}
                        <div className="flex flex-wrap gap-1 mt-2">
                          {product.is_verified ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-600">
                              <i className="fas fa-check-circle"></i> Verified
                            </span>
                          ) : product.rejection_reason ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider bg-rose-50 text-rose-600">
                              <i className="fas fa-times-circle"></i> Rejected
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider bg-amber-50 text-amber-600">
                              <i className="fas fa-clock"></i> Pending
                            </span>
                          )}
                          {!product.is_enabled && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider bg-gray-100 text-gray-500">
                              <i className="fas fa-eye-slash"></i> Hidden
                            </span>
                          )}
                        </div>
                        {product.rejection_reason && (
                          <p className="text-[9px] text-rose-600 font-semibold mt-1 line-clamp-2">
                            <i className="fas fa-exclamation-triangle mr-1"></i>{product.rejection_reason}
                          </p>
                        )}
                      </div>
                   </div>
                   <div className="flex gap-2">
                      {!product.is_verified && <button onClick={() => handleVerify(product.id)} className="flex-1 bg-emerald-50 text-emerald-700 border border-emerald-100 font-black text-[10px] uppercase py-2.5 rounded-xl"><i className="fas fa-check-double mr-1"></i> Verify</button>}
                      <button 
                        onClick={() => toggleFlashSale(product.id)} 
                        className={`px-3 py-2.5 rounded-xl border font-black text-[10px] uppercase transition-all ${layoutConfig.flashSaleIds.includes(product.id) ? 'bg-orange-500 text-white border-orange-600' : 'bg-orange-50 text-orange-700 border-orange-100'}`}
                      >
                        <i className="fas fa-bolt"></i>
                      </button>
                      <button 
                        onClick={() => toggleTopSeller(product.id)} 
                        className={`px-3 py-2.5 rounded-xl border font-black text-[10px] uppercase transition-all ${layoutConfig.topSellingIds.includes(product.id) ? 'bg-emerald-500 text-white border-emerald-600' : 'bg-emerald-50 text-emerald-700 border-emerald-100'}`}
                      >
                        <i className="fas fa-crown"></i>
                      </button>
                      {!!product.seller_id && (
                        <button
                          onClick={() => openRejectModal(product)}
                          className="px-3 py-2.5 rounded-xl border font-black text-[10px] uppercase transition-all bg-rose-50 text-rose-700 border-rose-100"
                        >
                          <i className="fas fa-ban"></i>
                        </button>
                      )}
                      <button onClick={() => handleEditClick(product)} className="flex-1 bg-blue-50 text-blue-700 border border-blue-100 font-black text-[10px] uppercase py-2.5 rounded-xl"><i className="fas fa-pen mr-1"></i> Edit</button>
                      <button onClick={() => handleDelete(product.id)} className="flex-1 bg-red-50 text-red-600 border border-red-100 font-black text-[10px] uppercase py-2.5 rounded-xl"><i className="fas fa-trash mr-1"></i> Del</button>
                   </div>
                </div>
              ))}
            </div>

            {totalPages > 1 && (
               <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 pb-8 pt-8 border-t border-gray-100 bg-white">
                 <button onClick={() => updateParams({ p: String(Math.max(1, currentPage - 1)) })} disabled={currentPage === 1} className="flex items-center gap-1 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-white border border-gray-200 text-[#2874f0] font-black text-[10px] md:text-[11px] uppercase disabled:opacity-30">Prev</button>
                 <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-2">
                   {paginationRange.map((page, idx) => (
                     <React.Fragment key={idx}>
                       {page === '...' ? <span className="px-1 text-gray-400 font-black text-xs">...</span> : <button onClick={() => updateParams({ p: String(page) })} className={`px-3 py-2 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl font-black text-xs sm:text-sm ${currentPage === page ? 'bg-[#2874f0] text-white shadow-lg' : 'bg-white border border-gray-100 text-gray-600 hover:border-blue-300'}`}>{page}</button>}
                     </React.Fragment>
                   ))}
                 </div>
                 <button onClick={() => updateParams({ p: String(Math.min(totalPages, currentPage + 1)) })} disabled={currentPage === totalPages} className="flex items-center gap-1 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-white border border-gray-200 text-[#2874f0] font-black text-[10px] md:text-[11px] uppercase disabled:opacity-30">Next</button>
               </div>
            )}
          </>
        )}
      </div>

      {/* ADMIN ADD/EDIT PRODUCT MODAL */}
      {showEditModal && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={() => !submitting && setShowEditModal(false)}></div>
          <form onSubmit={handleSubmit} className="bg-white rounded-[2rem] w-full max-w-4xl relative z-10 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-200">
             <div className="px-6 py-5 border-b border-gray-100 flex justify-between items-center">
                <h2 className="text-xl font-black text-gray-900">{editingProduct ? 'Edit Product' : 'Add New Product (Admin)'}</h2>
                <button type="button" onClick={() => setShowEditModal(false)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"><i className="fas fa-times text-gray-600"></i></button>
             </div>
             <div className="p-6 md:p-8 overflow-y-auto custom-scrollbar bg-gray-50/50">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-4">
                        <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Title</label>
                            <input required className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.title} onChange={e=>setFormData({...formData, title: e.target.value})} />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Price (₹)</label>
                                <input required type="number" className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.price} onChange={e=>setFormData({...formData, price: Number(e.target.value)})} />
                            </div>
                            <div>
                                <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Original (₹)</label>
                                <input type="number" className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.original_price} onChange={e=>setFormData({...formData, original_price: Number(e.target.value)})} />
                            </div>
                        </div>
                        <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Category</label>
                            <select className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.category} onChange={e=>setFormData({...formData, category: e.target.value})}>
                                {categories.map(c=><option key={c} value={c}>{c}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Description</label>
                            <textarea required rows={5} className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none text-sm resize-none" value={formData.description} onChange={e=>setFormData({...formData, description: e.target.value})} />
                        </div>
                    </div>
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Unit Type</label>
                                <input className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.format} onChange={e=>setFormData({...formData, format: e.target.value})} />
                            </div>
                            <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Pack Size</label>
                                <input className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.resolution} onChange={e=>setFormData({...formData, resolution: e.target.value})} />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">SKU</label>
                            <input className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.sku} onChange={e=>setFormData({...formData, sku: e.target.value})} />
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Stock Qty</label>
                            <input type="number" min="0" className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.stock_qty} onChange={e=>setFormData({...formData, stock_qty: Number(e.target.value)})} />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Weight (grams)</label>
                            <input type="number" min="0" className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.weight_grams} onChange={e=>setFormData({...formData, weight_grams: Number(e.target.value)})} />
                          </div>
                          <label className="flex items-center gap-3 p-4 bg-white border border-gray-200 rounded-xl cursor-pointer mt-5">
                            <input type="checkbox" className="w-5 h-5 accent-[#2874f0]" checked={formData.requires_shipping} onChange={e=>setFormData({...formData, requires_shipping: e.target.checked})} />
                            <span className="font-bold text-sm">Requires Shipping</span>
                          </label>
                        </div>
                        <div>
                            <label className="block text-[10px] font-black text-gray-500 mb-1 uppercase tracking-widest">Preview Image URL</label>
                            <input required className="w-full px-4 py-3 bg-white border border-gray-200 rounded-xl outline-none font-bold text-sm" value={formData.preview_image} onChange={e=>setFormData({...formData, preview_image: e.target.value})} />
                        </div>

                        {/* Multiple Preview Images */}
                        <div className="space-y-3 pt-2 border-t border-gray-200">
                            <div className="flex items-center justify-between">
                                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest">Gallery Images</label>
                                <button 
                                    type="button" 
                                    onClick={addPreviewImage}
                                    className="text-[9px] font-bold bg-blue-50 text-[#2874f0] hover:bg-[#2874f0] hover:text-white px-2.5 py-1 rounded-lg transition-all"
                                >
                                    <i className="fas fa-plus mr-1"></i>Add Image
                                </button>
                            </div>
                            
                            {formData.preview_images && formData.preview_images.length > 0 && (
                                <div className="space-y-2">
                                    {formData.preview_images.map((img, idx) => (
                                        <div key={idx} className="flex gap-2 items-center group">
                                            <input 
                                                type="text" 
                                                placeholder="https://..." 
                                                className="flex-1 px-3 py-2 bg-white border border-gray-200 rounded-lg outline-none focus:border-[#2874f0] font-bold text-xs transition-all"
                                                value={img}
                                                onChange={(e) => updatePreviewImage(idx, e.target.value)}
                                            />
                                            {img && (
                                                <div className="w-10 h-10 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center shrink-0 overflow-hidden">
                                                    <img src={img} alt={`Gallery ${idx}`} className="max-w-full max-h-full object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />
                                                </div>
                                            )}
                                            <button 
                                                type="button"
                                                onClick={() => removePreviewImage(idx)}
                                                className="w-8 h-8 rounded-lg bg-red-50 text-red-500 hover:bg-red-500 hover:text-white transition-all flex items-center justify-center opacity-0 group-hover:opacity-100"
                                            >
                                                <i className="fas fa-trash text-xs"></i>
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                        
                        <label className="flex items-center gap-3 p-4 bg-white border border-gray-200 rounded-xl cursor-pointer">
                           <input type="checkbox" className="w-5 h-5 accent-[#2874f0]" checked={formData.is_enabled} onChange={e=>setFormData({...formData, is_enabled: e.target.checked})} />
                           <span className="font-bold text-sm">Public Visibility (is_enabled)</span>
                        </label>
                    </div>
                </div>
             </div>
             <div className="p-5 border-t border-gray-100 flex gap-3">
                <button type="button" onClick={() => setShowEditModal(false)} className="flex-1 py-3.5 bg-gray-50 text-gray-700 font-black text-xs uppercase rounded-xl">Cancel</button>
                <button type="submit" disabled={submitting} className="flex-[2] py-3.5 bg-[#2874f0] text-white font-black text-xs uppercase rounded-xl shadow-lg">{submitting ? 'Saving...' : 'Save Product'}</button>
             </div>
          </form>
        </div>
      )}

      {/* REJECT MODAL */}
      {showRejectModal && rejectingProduct && (
        <div className="fixed inset-0 z-[170] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={() => !submitting && setShowRejectModal(false)}></div>
          <div className="bg-white rounded-3xl w-full max-w-lg relative z-10 shadow-2xl overflow-hidden">
            <div className="px-6 py-5 border-b border-gray-100 bg-rose-50/40">
              <h3 className="text-lg font-black text-rose-700 flex items-center gap-2"><i className="fas fa-ban"></i> Reject Product</h3>
              <p className="text-[11px] text-gray-600 mt-1 font-semibold">{rejectingProduct.title}</p>
            </div>
            <div className="p-6 space-y-3">
              <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest">Rejection Reason</label>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                rows={5}
                placeholder="Explain why this product is rejected..."
                className="w-full px-4 py-3 rounded-xl border border-gray-200 outline-none focus:border-rose-400 text-sm"
              />
              <p className="text-[10px] text-gray-400 font-semibold">This will set product as unverified and hidden from public store.</p>
            </div>
            <div className="p-5 border-t border-gray-100 flex gap-3">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-black text-xs uppercase"
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRejectSubmit}
                className="flex-1 py-3 bg-rose-600 text-white rounded-xl font-black text-xs uppercase shadow-lg shadow-rose-500/30"
                disabled={submitting}
              >
                {submitting ? 'Rejecting...' : 'Reject Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STATS MODAL (Same as previous) */}
      {showStatsModal && statsProduct && (
        <div className="fixed inset-0 z-[160] flex items-center justify-center p-4">
           <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-md transition-opacity" onClick={() => setShowStatsModal(false)}></div>
           <div className="bg-white rounded-[2rem] w-full max-w-xl relative z-10 shadow-2xl overflow-hidden">
              <div className="bg-gradient-to-r from-[#2874f0] to-[#1a5abf] p-6 text-white flex items-start gap-4">
                 <div className="flex-grow min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-widest text-blue-200 mb-1">Product Intelligence</p>
                    <h2 className="text-xl font-black truncate">{statsProduct.title}</h2>
                 </div>
                 <button onClick={() => setShowStatsModal(false)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"><i className="fas fa-times"></i></button>
              </div>
              <div className="p-8 grid grid-cols-3 gap-4 bg-gray-50/50">
                 <div className="bg-white p-4 rounded-2xl border text-center"><span className="text-[10px] font-black text-gray-400 block">VIEWS</span><span className="text-2xl font-black">{formatNumber(statsProduct.stats.views)}</span></div>
                 <div className="bg-white p-4 rounded-2xl border text-center"><span className="text-[10px] font-black text-gray-400 block">SALES</span><span className="text-2xl font-black">{statsProduct.stats.sales}</span></div>
                 <div className="bg-white p-4 rounded-2xl border text-center"><span className="text-[10px] font-black text-gray-400 block">REVENUE</span><span className="text-xl font-black text-emerald-600">₹{statsProduct.stats.revenue.toLocaleString()}</span></div>
              </div>
           </div>
        </div>
      )}
    </div>
  );
};
