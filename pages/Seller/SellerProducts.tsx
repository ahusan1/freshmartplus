import React, { useState, useEffect, useContext, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AuthContext } from '../../App.tsx';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { Product } from '../../types.ts';
import { toast } from 'react-hot-toast';
import { DEFAULT_CATEGORIES, getManagedCategories } from '../../lib/categories.ts';
const ITEMS_PER_PAGE = 30;

export const SellerProducts: React.FC = () => {
  const { user } = useContext(AuthContext);
  const [searchParams, setSearchParams] = useSearchParams();
  const currentPage = parseInt(searchParams.get('p') || '1', 10);
  const search = searchParams.get('q') || '';
  
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES.map((category) => category.name));
  
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [descMode, setDescMode] = useState<'text' | 'html'>('text');
  
  const [formData, setFormData] = useState({
    title: '', description: '', price: 0, original_price: 0, 
    category: DEFAULT_CATEGORIES[0].name, format: '', resolution: '', preview_image: '', preview_images: [], sku: '', weight_grams: 0, stock_qty: 0, requires_shipping: true
  });

  const fetchData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    let qb = supabase.from('products').select('*', { count: 'exact' }).eq('seller_id', user.id).order('created_at', { ascending: false });
    if (search.trim()) qb = qb.ilike('title', `%${search}%`);
    const { data, count } = await robustFetch<any>(qb.range((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE - 1));
    setProducts(data || []);
    setTotalCount(count || 0);
    setLoading(false);
  }, [user, currentPage, search]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`seller-products-live-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products', filter: `seller_id=eq.${user.id}` },
        () => fetchData(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, fetchData]);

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

  const handleEditClick = (p: Product) => {
    setEditingProduct(p);
    setDescMode(/<\/?[a-z][\s\S]*>/i.test(p.description || '') ? 'html' : 'text');
    setFormData({
      title: p.title || '',
      description: p.description || '',
      price: p.price || 0,
      original_price: p.original_price || 0,
      category: p.category || categories[0] || DEFAULT_CATEGORIES[0].name,
      format: p.format || '',
      resolution: p.resolution || '',
      preview_image: p.preview_image || '',
      preview_images: p.preview_images || [],
      sku: p.sku || p.file_url || '',
      weight_grams: p.weight_grams || 0,
      stock_qty: p.stock_qty || 0,
      requires_shipping: p.requires_shipping ?? true
    });
    setShowProductModal(true);
  };

  const handleProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.price < 0) return toast.error("Price cannot be negative.");
    if (formData.original_price > 0 && formData.original_price < formData.price) {
       return toast.error("Original price must be greater than selling price.");
    }

    setSubmitting(true);
    try {
      if (editingProduct) {
          const physicalPayload = {
            ...formData,
            file_url: formData.sku,
            sku: formData.sku,
          };
          const updateData = editingProduct.is_verified 
            ? { ...physicalPayload, sku: undefined, file_url: undefined }
            : { ...physicalPayload, rejection_reason: null, reviewed_at: null };
          const { error } = await supabase.from('products').update(updateData).eq('id', editingProduct.id);
        if(error) throw error;
        toast.success(editingProduct.rejection_reason ? "Resubmitted for review!" : "Product updated successfully!");
      } else {
        const { error } = await supabase.from('products').insert({ 
          ...formData, file_url: formData.sku, sku: formData.sku, seller_id: user?.id, is_verified: false, is_enabled: false 
        });
        if(error) throw error;
        toast.success("Product added and sent for admin review!");
      }
      setShowProductModal(false);
      fetchData();
    } catch (err: any) { 
      toast.error(err.message); 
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

  const handleDelete = async (id: string, is_verified: boolean) => {
    if (is_verified) return toast.error("Cannot delete verified product.");
    if (window.confirm("Permanently delete?")) {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if(error) toast.error(error.message);
      else { toast.success("Deleted"); fetchData(); }
    }
  };

  // Helper for live discount calculation
  const calculateDiscount = () => {
    if (!formData.original_price || !formData.price || formData.original_price <= formData.price) return null;
    return Math.round(((formData.original_price - formData.price) / formData.original_price) * 100);
  };

  if (loading) return <div className="py-20 flex justify-center"><i className="fas fa-circle-notch fa-spin text-3xl text-[#2874f0]"></i></div>;

  const liveProducts = products.filter((product) => product.is_verified).length;
  const reviewProducts = products.filter((product) => !product.is_verified && !product.rejection_reason).length;
  const rejectedProducts = products.filter((product) => Boolean(product.rejection_reason)).length;
  const lowStockProducts = products.filter((product) => Number(product.stock_qty || 0) > 0 && Number(product.stock_qty || 0) <= 5).length;

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <h1 className="text-2xl sm:text-3xl font-black italic">My Products</h1>
        <button onClick={() => { setEditingProduct(null); setDescMode('text'); setFormData({title: '', description: '', price: 0, original_price: 0, category: categories[0] || DEFAULT_CATEGORIES[0].name, format: '', resolution: '', preview_image: '', preview_images: [], sku: '', weight_grams: 0, stock_qty: 0, requires_shipping: true}); setShowProductModal(true); }} className="bg-[#2874f0] text-white px-4 sm:px-5 py-2 sm:py-3 rounded-xl font-black text-[10px] sm:text-xs uppercase shadow-lg shadow-blue-500/30 hover:bg-[#1a5abf] transition-all w-full sm:w-auto"><i className="fas fa-plus mr-1 sm:mr-2"></i> Add Product</button>
      </div>

      <div className="mb-5 rounded-2xl bg-gradient-to-r from-[#2874f0] to-[#145fe2] text-white px-4 py-3 shadow-md">
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-black uppercase tracking-wider">
          <span>Quick Seller Ops</span>
          <span>Live: {liveProducts}</span>
          <span>In Review: {reviewProducts}</span>
          <span>Needs Fix: {rejectedProducts}</span>
          <span>Low Stock: {lowStockProducts}</span>
          <span>Total: {totalCount}</span>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-x-auto">
        <table className="w-full text-left min-w-max md:min-w-0 text-sm">
          <thead className="bg-gray-50/50 border-b border-gray-100 sticky top-0">
            <tr>
              <th className="px-3 sm:px-6 py-4 text-[9px] sm:text-[10px] font-black uppercase text-gray-400 whitespace-nowrap">Product Info</th>
              <th className="px-3 sm:px-6 py-4 text-[9px] sm:text-[10px] font-black uppercase text-gray-400 whitespace-nowrap">Pricing</th>
              <th className="px-3 sm:px-6 py-4 text-[9px] sm:text-[10px] font-black uppercase text-gray-400 whitespace-nowrap">Status</th>
              <th className="px-3 sm:px-6 py-4 text-[9px] sm:text-[10px] font-black uppercase text-gray-400 text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {products.length === 0 && <tr><td colSpan={4} className="py-10 text-center text-gray-500 font-medium text-xs sm:text-sm">No products listed yet. Start by adding a new product!</td></tr>}
            {products.map((p) => (
              <tr key={p.id} className="hover:bg-blue-50/30">
                <td className="px-3 sm:px-6 py-3 sm:py-4 flex items-center gap-2 sm:gap-4">
                  <div className="w-10 sm:w-14 h-10 sm:h-14 bg-white border border-gray-100 p-1 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0">
                    <img src={p.preview_image} className="max-w-full max-h-full object-contain rounded" alt="" />
                  </div>
                  <div className="min-w-0">
                     <span className="font-bold text-xs sm:text-sm truncate max-w-[120px] sm:max-w-[200px] block">{p.title}</span>
                     <span className="text-[8px] sm:text-[10px] text-gray-400 font-bold uppercase tracking-widest truncate">{p.category}</span>
                  </div>
                </td>
                <td className="px-3 sm:px-6 py-3 sm:py-4">
                  <span className="font-black text-xs sm:text-base text-gray-900 block">₹{p.price}</span>
                  {p.original_price > p.price && <span className="text-[8px] sm:text-[10px] text-gray-400 line-through font-bold block">₹{p.original_price}</span>}
                </td>
                <td className="px-3 sm:px-6 py-3 sm:py-4">
                  {p.is_verified ? (
                    <span className="bg-emerald-50 text-emerald-600 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[8px] sm:text-[9px] font-black uppercase tracking-widest inline-block whitespace-nowrap">
                      <i className="fas fa-check-circle mr-1"></i> Live
                    </span>
                  ) : p.rejection_reason ? (
                    <div className="flex flex-col gap-1">
                      <span className="bg-rose-50 text-rose-600 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[8px] sm:text-[9px] font-black uppercase tracking-widest inline-block whitespace-nowrap">
                        <i className="fas fa-times-circle mr-1"></i> Rejected
                      </span>
                      <div className="max-w-[200px] group relative mt-1">
                        <p className="text-[8px] sm:text-[9px] text-rose-600 font-semibold line-clamp-2 cursor-help">
                          <i className="fas fa-info-circle mr-1"></i>{p.rejection_reason}
                        </p>
                        <div className="absolute bottom-full left-0 mb-2 hidden group-hover:block z-10">
                          <div className="bg-gray-900 text-white text-[10px] font-medium px-3 py-2 rounded-lg shadow-lg max-w-xs whitespace-normal">
                            <p className="font-bold text-rose-400 mb-1">Admin Rejection Reason:</p>
                            {p.rejection_reason}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <span className="bg-amber-50 text-amber-600 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[8px] sm:text-[9px] font-black uppercase tracking-widest inline-block whitespace-nowrap">
                      <i className="fas fa-clock mr-1"></i> Review
                    </span>
                  )}
                </td>
                <td className="px-3 sm:px-6 py-3 sm:py-4 text-right">
                  {p.rejection_reason ? (
                    <div className="flex flex-col gap-2 items-end">
                      <span className="text-[8px] sm:text-[9px] text-rose-600 font-bold bg-rose-50 px-2 py-0.5 rounded-lg inline-block">
                        <i className="fas fa-exclamation-triangle mr-1"></i> Fix & Resubmit
                      </span>
                      <button onClick={() => handleEditClick(p)} className="w-8 sm:w-9 h-8 sm:h-9 rounded-lg sm:rounded-xl bg-blue-50 border border-blue-100 text-blue-600 hover:bg-[#2874f0] hover:text-white transition-all text-xs sm:text-base"><i className="fas fa-pen"></i></button>
                    </div>
                  ) : !p.is_verified ? (
                    <div className="flex justify-end gap-1 sm:gap-2">
                      <button onClick={() => handleEditClick(p)} className="w-8 sm:w-9 h-8 sm:h-9 rounded-lg sm:rounded-xl bg-blue-50 border border-blue-100 text-blue-600 hover:bg-[#2874f0] hover:text-white transition-all text-xs sm:text-base"><i className="fas fa-pen"></i></button>
                      <button onClick={() => handleDelete(p.id, p.is_verified || false)} className="w-8 sm:w-9 h-8 sm:h-9 rounded-lg sm:rounded-xl bg-red-50 border border-red-100 text-red-600 hover:bg-red-600 hover:text-white transition-all text-xs sm:text-base"><i className="fas fa-trash"></i></button>
                    </div>
                  ) : (
                    <button onClick={() => handleEditClick(p)} className="w-8 sm:w-9 h-8 sm:h-9 rounded-lg sm:rounded-xl bg-blue-50 border border-blue-100 text-blue-600 hover:bg-[#2874f0] hover:text-white transition-all text-xs sm:text-base"><i className="fas fa-pen"></i></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalCount > ITEMS_PER_PAGE && (
        <div className="flex items-center justify-between mt-4 px-2">
          <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">{totalCount} products</p>
          <div className="flex items-center gap-2">
            <button
              disabled={currentPage <= 1}
              onClick={() => setSearchParams(p => { const n = new URLSearchParams(p); n.set('p', String(currentPage - 1)); return n; })}
              className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-black disabled:opacity-30 hover:bg-gray-50"
            ><i className="fas fa-chevron-left"></i></button>
            <span className="text-xs font-bold text-gray-600">Page {currentPage} of {Math.ceil(totalCount / ITEMS_PER_PAGE)}</span>
            <button
              disabled={currentPage >= Math.ceil(totalCount / ITEMS_PER_PAGE)}
              onClick={() => setSearchParams(p => { const n = new URLSearchParams(p); n.set('p', String(currentPage + 1)); return n; })}
              className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-black disabled:opacity-30 hover:bg-gray-50"
            ><i className="fas fa-chevron-right"></i></button>
          </div>
        </div>
      )}

      {/* UPGRADED PRODUCT UPLOAD MODAL */}
      {showProductModal && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
           <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={() => !submitting && setShowProductModal(false)}></div>
           <form onSubmit={handleProductSubmit} className="bg-white rounded-[2rem] w-full max-w-4xl relative z-10 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-200">
             
             {/* Header */}
             <div className="px-6 py-5 md:px-8 border-b border-gray-100 flex justify-between items-center bg-white shrink-0">
                <div>
                     <h2 className="text-xl font-black text-gray-900">
                       {editingProduct ? (editingProduct.is_verified ? 'Edit Live Product' : editingProduct.rejection_reason ? 'Fix Rejected Product' : 'Edit Unverified Product') : 'Add New Product'}
                     </h2>
                     <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-1">
                       {editingProduct?.rejection_reason ? 'Fix issues and resubmit for admin review.' : editingProduct?.is_verified ? 'SKU reference is locked for verified products.' : 'Products must be verified by admin before they go live.'}
                     </p>
                     {editingProduct?.rejection_reason && (
                       <div className="mt-2 p-2 bg-rose-50 border border-rose-200 rounded-lg">
                         <p className="text-[9px] font-bold text-rose-700 uppercase tracking-wide mb-1">
                           <i className="fas fa-exclamation-circle mr-1"></i>Admin Rejection Reason:
                         </p>
                         <p className="text-[10px] text-rose-600 font-semibold">{editingProduct.rejection_reason}</p>
                       </div>
                     )}
                </div>
                <button type="button" onClick={() => setShowProductModal(false)} className="w-8 h-8 rounded-full bg-gray-100 text-gray-500 hover:bg-gray-200 hover:text-gray-800 transition-colors flex items-center justify-center"><i className="fas fa-times"></i></button>
             </div>
             
             {/* Body */}
             <div className="p-6 md:p-8 overflow-y-auto custom-scrollbar bg-gray-50/50">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    
                    {/* Left Column: Basic Info */}
                    <div className="space-y-6">
                        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-4">
                           <h3 className="text-xs font-black text-gray-800 uppercase tracking-widest flex items-center gap-2 border-b border-gray-100 pb-3"><i className="fas fa-cube text-[#2874f0]"></i> Basic Details</h3>
                           
                           <div>
                               <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Product Title</label>
                               <input required placeholder="e.g. Fresh Bananas 1 Dozen" className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-bold text-sm transition-all" value={formData.title} onChange={e=>setFormData({...formData, title: e.target.value})} />
                           </div>
                           
                           <div>
                               <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Category</label>
                               <select className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-bold text-sm transition-all" value={formData.category} onChange={e=>setFormData({...formData, category: e.target.value})}>
                                  {categories.map(c=><option key={c}>{c}</option>)}
                               </select>
                           </div>

                           <div>
                               <div className="flex items-center justify-between mb-2">
                                  <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest">Description</label>
                                  <div className="flex bg-gray-200 p-1 rounded-lg">
                                    <button type="button" onClick={() => setDescMode('text')} className={`px-3 py-1 text-[9px] font-bold uppercase tracking-wider rounded-md transition-all ${descMode === 'text' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>Text</button>
                                    <button type="button" onClick={() => setDescMode('html')} className={`px-3 py-1 text-[9px] font-bold uppercase tracking-wider rounded-md transition-all ${descMode === 'html' ? 'bg-[#2874f0] text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>HTML</button>
                                  </div>
                               </div>
                               <textarea required rows={5} placeholder={descMode === 'html' ? '<h2>Product Features:</h2><ul><li>Fresh stock</li></ul>' : 'Describe product quality, size, pack details and delivery notes...'} className={`w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white transition-all resize-none ${descMode === 'html' ? 'font-mono text-xs text-blue-800' : 'font-medium text-sm text-gray-700'}`} value={formData.description} onChange={e=>setFormData({...formData, description: e.target.value})} />
                           </div>
                        </div>
                    </div>

                    {/* Right Column: Pricing & Media */}
                    <div className="space-y-6">
                        
                        {/* Pricing Section */}
                        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-4">
                           <h3 className="text-xs font-black text-gray-800 uppercase tracking-widest flex items-center gap-2 border-b border-gray-100 pb-3"><i className="fas fa-tag text-[#2874f0]"></i> Pricing</h3>
                           <div className="grid grid-cols-2 gap-4">
                               <div className="relative">
                                   <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Selling Price (₹)</label>
                                   <div className="relative">
                                     <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-bold">₹</span>
                                     <input required type="number" min="0" placeholder="0" className="w-full pl-8 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-black text-base text-gray-900 transition-all" value={formData.price || ''} onChange={e=>setFormData({...formData, price: Number(e.target.value)})} />
                                   </div>
                               </div>
                               <div>
                                   <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Original Price (₹) <span className="text-[8px] font-normal lowercase opacity-70">(Optional)</span></label>
                                   <div className="relative">
                                     <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-bold">₹</span>
                                     <input type="number" min="0" placeholder="0" className="w-full pl-8 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-bold text-base text-gray-500 transition-all" value={formData.original_price || ''} onChange={e=>setFormData({...formData, original_price: Number(e.target.value)})} />
                                   </div>
                               </div>
                           </div>
                           {calculateDiscount() && (
                               <div className="flex justify-end">
                                  <span className="bg-emerald-100 text-emerald-700 px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest"><i className="fas fa-arrow-down mr-1"></i> Customers get {calculateDiscount()}% OFF</span>
                               </div>
                           )}
                        </div>

                        {/* Media & Files Section */}
                        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-4">
                           <h3 className="text-xs font-black text-gray-800 uppercase tracking-widest flex items-center gap-2 border-b border-gray-100 pb-3"><i className="fas fa-folder-open text-[#2874f0]"></i> Media & Inventory</h3>
                           
                           <div className="grid grid-cols-2 gap-4">
                               <div>
                                     <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Unit Type</label>
                                     <input placeholder="e.g. kg, litre, piece, pack" className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-bold text-xs transition-all" value={formData.format} onChange={e=>setFormData({...formData, format: e.target.value})} />
                               </div>
                               <div>
                                     <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Pack Size</label>
                                     <input placeholder="e.g. 1kg, 500ml, pack of 6" className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-bold text-xs transition-all" value={formData.resolution} onChange={e=>setFormData({...formData, resolution: e.target.value})} />
                               </div>
                           </div>

                                 <div className="grid grid-cols-2 gap-4">
                                   <div>
                                     <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Stock Qty</label>
                                     <input type="number" min="0" placeholder="0" className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-bold text-xs transition-all" value={formData.stock_qty || ''} onChange={e=>setFormData({...formData, stock_qty: Number(e.target.value)})} />
                                   </div>
                                   <div>
                                     <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Weight (grams)</label>
                                     <input type="number" min="0" placeholder="0" className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-bold text-xs transition-all" value={formData.weight_grams || ''} onChange={e=>setFormData({...formData, weight_grams: Number(e.target.value)})} />
                                   </div>
                                 </div>

                           <div>
                               <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest">Preview Image URL</label>
                               <div className="flex gap-3 items-center">
                                   <input required placeholder="https://..." className="flex-1 px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-medium text-xs transition-all" value={formData.preview_image} onChange={e=>setFormData({...formData, preview_image: e.target.value})} />
                                   {/* Live Image Thumbnail Preview */}
                                   <div className="w-12 h-12 rounded-xl border border-gray-200 bg-gray-50 flex items-center justify-center shrink-0 overflow-hidden">
                                      {formData.preview_image ? (
                                        <img src={formData.preview_image} alt="Preview" className="max-w-full max-h-full object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />
                                      ) : (
                                        <i className="fas fa-image text-gray-300"></i>
                                      )}
                                   </div>
                               </div>
                           </div>

                           {/* Multiple Preview Images */}
                           <div className="space-y-3 pt-3 border-t border-gray-100">
                               <div className="flex items-center justify-between">
                                   <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest">Additional Preview Images</label>
                                   <button 
                                       type="button" 
                                       onClick={addPreviewImage}
                                       className="text-[9px] font-bold bg-blue-50 text-[#2874f0] hover:bg-[#2874f0] hover:text-white px-2.5 py-1 rounded-lg transition-all"
                                   >
                                       <i className="fas fa-plus mr-1"></i>Add Gallery Image
                                   </button>
                               </div>
                               
                               {formData.preview_images && formData.preview_images.length > 0 && (
                                   <div className="space-y-2">
                                       {formData.preview_images.map((img, idx) => (
                                           <div key={idx} className="flex gap-2 items-center group">
                                               <div className="flex-1">
                                                   <div className="flex gap-2 items-center">
                                                       <input 
                                                           type="text" 
                                                           placeholder="https://..." 
                                                           className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-[#2874f0] focus:bg-white font-medium text-xs transition-all"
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
                                               </div>
                                           </div>
                                       ))}
                                   </div>
                               )}
                           </div>
                           
                           <div>
                               <label className="block text-[10px] font-black text-gray-500 mb-1.5 uppercase tracking-widest flex items-center gap-2">
                                 SKU / Internal Product Ref
                                 {editingProduct?.is_verified && <span className="bg-red-100 text-red-600 text-[8px] px-2 py-0.5 rounded font-black uppercase"><i className="fas fa-lock mr-1"></i>Locked</span>}
                               </label>
                               <input 
                                 required 
                                 placeholder="e.g. SKU-TSHIRT-XL-BLK" 
                                 className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#2874f0] focus:bg-white font-medium text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-gray-100" 
                                 value={formData.sku} 
                                 onChange={e=>setFormData({...formData, sku: e.target.value})} 
                                 disabled={editingProduct?.is_verified}
                               />
                               {editingProduct?.is_verified && (
                                 <p className="text-[9px] text-amber-600 font-bold mt-1.5 flex items-center gap-1">
                                   <i className="fas fa-info-circle"></i>
                                   Reference ID cannot be changed after verification. Contact admin if changes needed.
                                 </p>
                               )}
                           </div>
                        </div>

                    </div>
                </div>
             </div>
             
             {/* Footer Actions */}
             <div className="p-5 md:px-8 border-t border-gray-100 flex gap-3 bg-white shrink-0">
               <button type="button" onClick={() => setShowProductModal(false)} className="flex-1 py-3.5 bg-gray-50 border border-gray-200 text-gray-700 font-black text-[11px] uppercase tracking-widest rounded-xl hover:bg-gray-100 transition-colors">Cancel</button>
               <button type="submit" disabled={submitting} className="flex-[2] py-3.5 bg-[#2874f0] hover:bg-[#1a5abf] text-white rounded-xl font-black text-[11px] uppercase tracking-widest shadow-lg shadow-blue-500/30 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                  {submitting ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-cloud-upload-alt"></i>}
                    {submitting ? 'Saving to Database...' : (editingProduct?.is_verified ? 'Update Live Product' : 'Save & Send for Review')}
               </button>
             </div>
           </form>
        </div>
      )}
    </div>
  );
};
