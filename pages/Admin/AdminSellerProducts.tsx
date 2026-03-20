import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const AdminSellerProducts: React.FC = () => {
  const { sellerId } = useParams();
  const navigate = useNavigate();
  const [seller, setSeller] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortBy, setSortBy] = useState('latest');
  const [selectedProducts, setSelectedProducts] = useState<Set<string>>(new Set());
  const [stats, setStats] = useState({ total: 0, verified: 0, pending: 0, rejected: 0, enabled: 0, disabled: 0 });
  
  // Edit Modal State
  const [editingProduct, setEditingProduct] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    description: '',
    price: 0,
    original_price: 0,
    category: '',
    format: '',
    resolution: '',
    sku: '',
    stock_qty: 0,
    weight_grams: 0,
    requires_shipping: true,
    image: '',
    preview_image: '',
    is_enabled: true,
    is_verified: false,
    is_featured: false
  });
  
  // Reject Modal State
  const [rejectingProduct, setRejectingProduct] = useState<any>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  useEffect(() => {
    if (sellerId) fetchData();
  }, [sellerId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [sellerRes, productsRes] = await Promise.all([
        robustFetch(supabase.from('users').select('*').eq('id', sellerId).single()),
        robustFetch(supabase.from('products').select('*').eq('seller_id', sellerId).order('created_at', {ascending: false}))
      ]);
      setSeller(sellerRes.data);
      setProducts(productsRes.data || []);

      const prods = (productsRes.data || []) as any[];
      setStats({
        total: prods.length,
        verified: prods.filter((p: any) => p.is_verified).length,
        pending: prods.filter((p: any) => !p.is_verified && !p.rejection_reason).length,
        rejected: prods.filter((p: any) => !p.is_verified && p.rejection_reason).length,
        enabled: prods.filter((p: any) => p.is_enabled).length,
        disabled: prods.filter((p: any) => !p.is_enabled).length
      });
    } catch (err) {
      toast.error('Failed to load data');
      navigate('/admin/sellers');
    }
    setLoading(false);
  };

  const handleProductAction = async (productId: string, action: 'verify' | 'enable' | 'disable' | 'delete' | 'edit' | 'reject') => {
    try {
      if (action === 'verify') {
        await supabase.from('products').update({ is_verified: true, is_enabled: true }).eq('id', productId);
        toast.success('Product approved and enabled!');
      } else if (action === 'enable') {
        await supabase.from('products').update({ is_enabled: true }).eq('id', productId);
        toast.success('Product enabled!');
      } else if (action === 'disable') {
        await supabase.from('products').update({ is_enabled: false }).eq('id', productId);
        toast.success('Product disabled!');
      } else if (action === 'delete') {
        if (!window.confirm('Are you sure? This cannot be undone!')) return;
        await supabase.from('products').delete().eq('id', productId);
        toast.success('Product deleted!');
      } else if (action === 'edit') {
        const product = products.find(p => p.id === productId);
        if (product) {
          setEditingProduct(product);
          setEditForm({
            title: product.title || '',
            description: product.description || '',
            price: product.price || 0,
            original_price: product.original_price || 0,
            category: product.category || '',
            format: product.format || '',
            resolution: product.resolution || '',
            sku: product.sku || product.file_url || '',
            stock_qty: Number(product.stock_qty || 0),
            weight_grams: Number(product.weight_grams || 0),
            requires_shipping: product.requires_shipping ?? true,
            image: product.image || product.preview_image || product.preview_images?.[0] || '',
            preview_image: product.preview_image || product.image || product.preview_images?.[0] || '',
            is_enabled: product.is_enabled ?? true,
            is_verified: product.is_verified ?? false,
            is_featured: product.is_featured ?? false
          });
        }
        return;
      } else if (action === 'reject') {
        const product = products.find(p => p.id === productId);
        if (product) {
          setRejectingProduct(product);
          setRejectionReason('');
        }
        return;
      }
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleApproveProduct = async (productId: string) => {
    try {
      await supabase.from('products').update({
        is_verified: true,
        is_enabled: true,
        reviewed_at: new Date().toISOString(),
        rejection_reason: null
      }).eq('id', productId);
      toast.success('Product approved successfully!');
      fetchData();
    } catch (err: any) {
      toast.error('Failed to approve product: ' + err.message);
    }
  };

  const handleRejectProduct = async () => {
    if (!rejectingProduct) return;
    if (!rejectionReason.trim()) {
      toast.error('Please provide a rejection reason');
      return;
    }
    try {
      await supabase.from('products').update({
        is_verified: false,
        is_enabled: false,
        rejection_reason: rejectionReason,
        reviewed_at: new Date().toISOString()
      }).eq('id', rejectingProduct.id);

      // Send notification to seller (you can implement this in your notification system)
      toast.success('Product rejected');
      setRejectingProduct(null);
      setRejectionReason('');
      fetchData();
    } catch (err: any) {
      toast.error('Failed to reject product: ' + err.message);
    }
  };

  const handleUpdateProduct = async () => {
    if (!editingProduct) return;
    if (!editForm.title.trim()) {
      toast.error('Product title is required');
      return;
    }
    if (editForm.price <= 0) {
      toast.error('Price must be greater than 0');
      return;
    }
    try {
      await supabase.from('products').update({
        title: editForm.title,
        description: editForm.description,
        price: editForm.price,
        original_price: editForm.original_price,
        category: editForm.category,
        format: editForm.format,
        resolution: editForm.resolution,
        sku: editForm.sku,
        stock_qty: editForm.stock_qty,
        weight_grams: editForm.weight_grams,
        requires_shipping: editForm.requires_shipping,
        image: editForm.image || editForm.preview_image,
        preview_image: editForm.preview_image || editForm.image,
        file_url: editForm.sku,
        is_enabled: editForm.is_enabled,
        is_verified: editForm.is_verified,
        is_featured: editForm.is_featured
      }).eq('id', editingProduct.id);
      toast.success('Product updated successfully!');
      setEditingProduct(null);
      fetchData();
    } catch (err: any) {
      toast.error('Failed to update product: ' + err.message);
    }
  };

  const bulkAction = async (action: string) => {
    if (selectedProducts.size === 0) {
      toast.error('Select products first');
      return;
    }
    try {
      const productIds = Array.from(selectedProducts);
      for (const id of productIds) {
        if (action === 'verify' || action === 'approve') {
          await supabase.from('products').update({
            is_verified: true,
            is_enabled: true,
            reviewed_at: new Date().toISOString(),
            rejection_reason: null
          }).eq('id', id);
        } else if (action === 'enable') {
          await supabase.from('products').update({ is_enabled: true }).eq('id', id);
        } else if (action === 'disable') {
          await supabase.from('products').update({ is_enabled: false }).eq('id', id);
        } else if (action === 'delete') {
          await supabase.from('products').delete().eq('id', id);
        }
      }
      toast.success(`Action completed for ${productIds.length} products!`);
      setSelectedProducts(new Set());
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const getFilteredProducts = () => {
    let filtered = products.filter(p => p.title?.toLowerCase().includes(search.toLowerCase()));
    if (filterStatus === 'verified') filtered = filtered.filter(p => p.is_verified);
    if (filterStatus === 'pending') filtered = filtered.filter(p => !p.is_verified && !p.rejection_reason);
    if (filterStatus === 'rejected') filtered = filtered.filter(p => !p.is_verified && p.rejection_reason);
    if (filterStatus === 'enabled') filtered = filtered.filter(p => p.is_enabled);
    if (filterStatus === 'disabled') filtered = filtered.filter(p => !p.is_enabled);
    
    if (sortBy === 'latest') return filtered;
    if (sortBy === 'popular') return filtered.sort((a: any, b: any) => (b.sales || 0) - (a.sales || 0));
    if (sortBy === 'price-high') return filtered.sort((a: any, b: any) => b.price - a.price);
    if (sortBy === 'price-low') return filtered.sort((a: any, b: any) => a.price - b.price);
    return filtered;
  };

  const filteredProducts = getFilteredProducts();
  const toggleProductSelection = (id: string) => {
    const newSet = new Set(selectedProducts);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedProducts(newSet);
  };

  const getProductImage = (product: any) => {
    return product?.image || product?.preview_image || product?.preview_images?.[0] || '';
  };

  const editPreviewImage = editForm.image || editForm.preview_image || getProductImage(editingProduct);

  if (loading) return <div className="py-32 flex justify-center"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between bg-white rounded-2xl border border-gray-200 p-4 sm:p-6 shadow-sm">
        <div>
          <h1 className="text-3xl font-black text-gray-900"><i className="fas fa-box mr-2"></i>Product Management</h1>
          <p className="text-gray-500 mt-1">{seller?.store_name}</p>
        </div>
        <button onClick={() => navigate(-1)} className="w-full sm:w-auto px-4 py-2 bg-gray-100 text-gray-700 rounded-lg font-black text-xs uppercase hover:bg-gray-200">
          <i className="fas fa-arrow-left mr-2"></i>Back
        </button>
      </div>

      {/* Statistics */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white rounded-lg border border-gray-200 p-4 text-center hover:shadow-md transition cursor-pointer" onClick={() => setFilterStatus('all')}>
          <i className="fas fa-boxes text-2xl text-blue-600 mb-2"></i>
          <p className="text-2xl font-black text-gray-900">{stats.total}</p>
          <p className="text-xs text-gray-600 font-bold">Total Products</p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-4 text-center hover:shadow-md transition cursor-pointer" onClick={() => setFilterStatus('verified')}>
          <i className="fas fa-check-circle text-2xl text-emerald-600 mb-2"></i>
          <p className="text-2xl font-black text-gray-900">{stats.verified}</p>
          <p className="text-xs text-gray-600 font-bold">Approved</p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-4 text-center hover:shadow-md transition cursor-pointer" onClick={() => setFilterStatus('pending')}>
          <i className="fas fa-clock text-2xl text-yellow-600 mb-2"></i>
          <p className="text-2xl font-black text-gray-900">{stats.pending}</p>
          <p className="text-xs text-gray-600 font-bold">Pending</p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-4 text-center hover:shadow-md transition cursor-pointer" onClick={() => setFilterStatus('rejected')}>
          <i className="fas fa-times-circle text-2xl text-red-600 mb-2"></i>
          <p className="text-2xl font-black text-gray-900">{stats.rejected}</p>
          <p className="text-xs text-gray-600 font-bold">Rejected</p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-4 text-center hover:shadow-md transition cursor-pointer" onClick={() => setFilterStatus('enabled')}>
          <i className="fas fa-eye text-2xl text-green-600 mb-2"></i>
          <p className="text-2xl font-black text-gray-900">{stats.enabled}</p>
          <p className="text-xs text-gray-600 font-bold">Enabled</p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-4 text-center hover:shadow-md transition cursor-pointer" onClick={() => setFilterStatus('disabled')}>
          <i className="fas fa-eye-slash text-2xl text-gray-600 mb-2"></i>
          <p className="text-2xl font-black text-gray-900">{stats.disabled}</p>
          <p className="text-xs text-gray-600 font-bold">Disabled</p>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">Search Products</label>
            <input 
              type="text" 
              placeholder="Search by name..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">Filter By</label>
            <select 
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            >
              <option value="all">All Products</option>
              <option value="verified">Approved Only</option>
              <option value="pending">Pending Review</option>
              <option value="rejected">Rejected</option>
              <option value="enabled">Enabled Only</option>
              <option value="disabled">Disabled Only</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">Sort By</label>
            <select 
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            >
              <option value="latest">Latest Added</option>
              <option value="popular">Most Popular</option>
              <option value="price-high">Price (High to Low)</option>
              <option value="price-low">Price (Low to High)</option>
            </select>
          </div>
        </div>

        {selectedProducts.size > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="font-black text-blue-700 text-sm">{selectedProducts.size} selected</span>
            <div className="grid grid-cols-2 sm:flex gap-2">
              <button onClick={() => bulkAction('approve')} className="px-3 py-2 bg-emerald-50 text-emerald-600 rounded font-black text-[11px] uppercase hover:bg-emerald-500 hover:text-white transition">
                <i className="fas fa-check mr-1"></i>Approve All
              </button>
              <button onClick={() => bulkAction('enable')} className="px-3 py-2 bg-blue-50 text-blue-600 rounded font-black text-[11px] uppercase hover:bg-blue-500 hover:text-white transition">Enable All</button>
              <button onClick={() => bulkAction('disable')} className="px-3 py-2 bg-red-50 text-red-600 rounded font-black text-[11px] uppercase hover:bg-red-500 hover:text-white transition">Disable All</button>
              <button onClick={() => setSelectedProducts(new Set())} className="px-3 py-2 bg-gray-200 text-gray-700 rounded font-black text-[11px] uppercase hover:bg-gray-300 transition">Clear</button>
            </div>
          </div>
        )}
      </div>

      {/* Products List */}
      <div className="space-y-3">
        {filteredProducts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
            <i className="fas fa-inbox text-4xl text-gray-300 mb-3 block"></i>
            <p className="text-gray-400 font-medium">No products found</p>
          </div>
        ) : (
          filteredProducts.map((p) => (
            <div key={p.id} className={`bg-white rounded-2xl border-2 transition-all ${selectedProducts.has(p.id) ? 'border-[#2874f0] shadow-md' : 'border-gray-200'} p-4 sm:p-6 hover:shadow-md`}>
              <div className="flex flex-col sm:flex-row gap-4">
                <input 
                  type="checkbox"
                  checked={selectedProducts.has(p.id)}
                  onChange={() => toggleProductSelection(p.id)}
                  className="w-5 h-5 rounded sm:mt-2 cursor-pointer"
                />
                {getProductImage(p) ? (
                  <img src={getProductImage(p)} alt={p.title} className="w-20 h-20 rounded-lg object-cover border border-gray-200" />
                ) : (
                  <div className="w-20 h-20 rounded-lg border border-gray-200 bg-gray-100 flex items-center justify-center text-gray-400 text-[10px] font-bold">
                    NO IMAGE
                  </div>
                )}
                <div className="flex-1">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h3 className="text-lg font-black text-gray-900">{p.title}</h3>
                      <p className="text-sm text-gray-500 mt-1">Category: {p.category} {p.format && `| Unit: ${p.format}`} {p.stock_qty !== undefined && `| Stock: ${p.stock_qty}`}</p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-2xl font-black text-[#2874f0]">Rs. {Number(p.price).toLocaleString()}</p>
                      {p.original_price > p.price && <p className="text-sm text-gray-400 line-through">Rs. {Number(p.original_price).toLocaleString()}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-3 mb-3">
                    {p.is_verified && <span className="text-[8px] bg-emerald-100 text-emerald-700 px-2 py-1 rounded font-black">APPROVED</span>}
                    {!p.is_verified && p.rejection_reason && (
                      <span className="text-[8px] bg-red-100 text-red-700 px-2 py-1 rounded font-black cursor-help" title={`Rejected: ${p.rejection_reason}`}>REJECTED</span>
                    )}
                    {!p.is_verified && !p.rejection_reason && <span className="text-[8px] bg-yellow-100 text-yellow-700 px-2 py-1 rounded font-black">PENDING</span>}
                    {p.is_enabled && <span className="text-[8px] bg-blue-100 text-blue-700 px-2 py-1 rounded font-black">VISIBLE</span>}
                    {!p.is_enabled && <span className="text-[8px] bg-gray-100 text-gray-700 px-2 py-1 rounded font-black">HIDDEN</span>}
                    {p.sales && <span className="text-[8px] bg-orange-100 text-orange-700 px-2 py-1 rounded font-black">{p.sales} SALES</span>}
                  </div>
                  {p.rejection_reason && (
                    <div className="mb-3 p-3 bg-red-50 border border-red-200 rounded-lg">
                      <p className="text-[10px] font-black text-red-600 uppercase mb-1">Rejection Reason:</p>
                      <p className="text-xs text-red-700">{p.rejection_reason}</p>
                    </div>
                  )}
                  <p className="text-xs text-gray-500 mb-3">{p.description?.slice(0, 100)}...</p>
                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                    {!p.is_verified && (
                      <>
                        <button onClick={() => handleApproveProduct(p.id)} className="px-3 py-2 bg-emerald-50 text-emerald-600 rounded-lg text-[11px] font-black uppercase hover:bg-emerald-500 hover:text-white transition">
                          <i className="fas fa-check mr-1"></i>Approve
                        </button>
                        <button onClick={() => handleProductAction(p.id, 'reject')} className="px-3 py-2 bg-orange-50 text-orange-600 rounded-lg text-[11px] font-black uppercase hover:bg-orange-500 hover:text-white transition">
                          <i className="fas fa-times mr-1"></i>Reject
                        </button>
                      </>
                    )}
                    <button onClick={() => handleProductAction(p.id, 'edit')} className="px-3 py-2 bg-blue-50 text-blue-600 rounded-lg text-[11px] font-black uppercase hover:bg-blue-500 hover:text-white transition">
                      <i className="fas fa-edit mr-1"></i>Edit
                    </button>
                    <button onClick={() => handleProductAction(p.id, p.is_enabled ? 'disable' : 'enable')} className={`px-3 py-2 rounded-lg text-[11px] font-black uppercase transition ${p.is_enabled ? 'bg-red-50 text-red-600 hover:bg-red-500 hover:text-white' : 'bg-blue-50 text-blue-600 hover:bg-blue-500 hover:text-white'}`}>
                      {p.is_enabled ? 'Hide' : 'Show'}
                    </button>
                    <button onClick={() => handleProductAction(p.id, 'delete')} className="px-3 py-2 bg-red-50 text-red-600 rounded-lg text-[11px] font-black uppercase hover:bg-red-500 hover:text-white transition">
                      <i className="fas fa-trash mr-1"></i>Delete
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Edit Product Modal */}
      {editingProduct && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-black text-gray-900"><i className="fas fa-edit mr-2"></i>Edit Product</h2>
              <button onClick={() => setEditingProduct(null)} className="text-gray-400 hover:text-gray-600">
                <i className="fas fa-times text-xl"></i>
              </button>
            </div>
            
            {/* Product Image Preview */}
            {editPreviewImage ? (
              <div className="mb-6">
                <img 
                  src={editPreviewImage}
                  alt={editForm.title} 
                  className="w-full h-64 object-cover rounded-lg border-2 border-gray-200"
                />
              </div>
            ) : (
              <div className="mb-6 h-40 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center text-gray-500 text-sm font-semibold">
                No product image available
              </div>
            )}
            
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-black text-gray-600 uppercase mb-2">Product Title *</label>
                <input 
                  type="text" 
                  value={editForm.title}
                  onChange={e => setEditForm({...editForm, title: e.target.value})}
                  className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                  placeholder="Enter product title"
                />
              </div>
              
              <div>
                <label className="block text-xs font-black text-gray-600 uppercase mb-2">Description</label>
                <textarea 
                  value={editForm.description}
                  onChange={e => setEditForm({...editForm, description: e.target.value})}
                  className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0] min-h-[120px]"
                  placeholder="Enter product description"
                />
              </div>
              
              <div>
                <label className="block text-xs font-black text-gray-600 uppercase mb-2">Product/Preview Image URL</label>
                <input 
                  type="text" 
                  value={editForm.image}
                  onChange={e => setEditForm({...editForm, image: e.target.value, preview_image: e.target.value})}
                  className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                  placeholder="https://example.com/image.jpg"
                />
              </div>
              
              <div>
                <label className="block text-xs font-black text-gray-600 uppercase mb-2">SKU</label>
                <input 
                  type="text" 
                  value={editForm.sku}
                  onChange={e => setEditForm({...editForm, sku: e.target.value})}
                  className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                  placeholder="MILK-500ML-01"
                />
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-2">Price *</label>
                  <input 
                    type="number" 
                    value={editForm.price}
                    onChange={e => setEditForm({...editForm, price: Number(e.target.value)})}
                    className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-2">Original Price</label>
                  <input 
                    type="number" 
                    value={editForm.original_price}
                    onChange={e => setEditForm({...editForm, original_price: Number(e.target.value)})}
                    className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-2">Stock Quantity</label>
                  <input 
                    type="number" 
                    min="0"
                    value={editForm.stock_qty}
                    onChange={e => setEditForm({...editForm, stock_qty: Math.max(0, Number(e.target.value || 0))})}
                    className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-2">Weight (grams)</label>
                  <input 
                    type="number" 
                    min="0"
                    value={editForm.weight_grams}
                    onChange={e => setEditForm({...editForm, weight_grams: Math.max(0, Number(e.target.value || 0))})}
                    className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                    placeholder="500"
                  />
                </div>
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-2">Category</label>
                  <input 
                    type="text" 
                    value={editForm.category}
                    onChange={e => setEditForm({...editForm, category: e.target.value})}
                    className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                    placeholder="Category"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-2">Unit Type</label>
                  <input 
                    type="text" 
                    value={editForm.format}
                    onChange={e => setEditForm({...editForm, format: e.target.value})}
                    className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                    placeholder="Pack / Bottle / Piece"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-600 uppercase mb-2">Pack Size</label>
                  <input 
                    type="text" 
                    value={editForm.resolution}
                    onChange={e => setEditForm({...editForm, resolution: e.target.value})}
                    className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
                    placeholder="500ml / 1kg"
                  />
                </div>
              </div>

              <label className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition">
                <input 
                  type="checkbox"
                  checked={editForm.requires_shipping}
                  onChange={e => setEditForm({...editForm, requires_shipping: e.target.checked})}
                  className="w-5 h-5 rounded cursor-pointer"
                />
                <div className="flex-1">
                  <span className="font-black text-sm text-gray-900">Requires Shipping</span>
                  <p className="text-xs text-gray-500">Turn off only for pickup-only products.</p>
                </div>
              </label>
              
              {/* Status Toggles */}
              <div className="border-t pt-4 mt-4">
                <label className="block text-xs font-black text-gray-600 uppercase mb-3">Product Status</label>
                <div className="space-y-3">
                  <label className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition">
                    <input 
                      type="checkbox"
                      checked={editForm.is_enabled}
                      onChange={e => setEditForm({...editForm, is_enabled: e.target.checked})}
                      className="w-5 h-5 rounded cursor-pointer"
                    />
                    <div className="flex-1">
                      <span className="font-black text-sm text-gray-900">Is Enabled (Visible to Users)</span>
                      <p className="text-xs text-gray-500">Product will be visible on the store</p>
                    </div>
                  </label>
                  
                  <label className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition">
                    <input 
                      type="checkbox"
                      checked={editForm.is_verified}
                      onChange={e => setEditForm({...editForm, is_verified: e.target.checked})}
                      className="w-5 h-5 rounded cursor-pointer"
                    />
                    <div className="flex-1">
                      <span className="font-black text-sm text-gray-900">Is Verified (Approved)</span>
                      <p className="text-xs text-gray-500">Product is approved by admin</p>
                    </div>
                  </label>
                  
                  <label className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition">
                    <input 
                      type="checkbox"
                      checked={editForm.is_featured}
                      onChange={e => setEditForm({...editForm, is_featured: e.target.checked})}
                      className="w-5 h-5 rounded cursor-pointer"
                    />
                    <div className="flex-1">
                      <span className="font-black text-sm text-gray-900">Is Featured</span>
                      <p className="text-xs text-gray-500">Show in featured section</p>
                    </div>
                  </label>
                </div>
              </div>
            </div>
            
            <div className="flex flex-col-reverse sm:flex-row gap-3 mt-6">
              <button 
                onClick={handleUpdateProduct}
                className="flex-1 px-6 py-3 bg-[#2874f0] text-white rounded-lg font-black text-sm uppercase hover:bg-[#1e5bb8] transition"
              >
                <i className="fas fa-save mr-2"></i>Save Changes
              </button>
              <button 
                onClick={() => setEditingProduct(null)}
                className="px-6 py-3 bg-gray-200 text-gray-700 rounded-lg font-black text-sm uppercase hover:bg-gray-300 transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Reject Product Modal */}
      {rejectingProduct && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-4 sm:p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-black text-gray-900"><i className="fas fa-times-circle mr-2 text-red-600"></i>Reject Product</h2>
              <button onClick={() => setRejectingProduct(null)} className="text-gray-400 hover:text-gray-600">
                <i className="fas fa-times text-xl"></i>
              </button>
            </div>
            <div className="mb-4">
              <p className="text-gray-700 mb-2">You are about to reject:</p>
              <p className="font-black text-lg text-gray-900">{rejectingProduct.title}</p>
            </div>
            <div className="mb-6">
              <label className="block text-xs font-black text-gray-600 uppercase mb-2">Rejection Reason *</label>
              <textarea 
                value={rejectionReason}
                onChange={e => setRejectionReason(e.target.value)}
                className="w-full px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 min-h-[120px]"
                placeholder="Explain why this product is being rejected..."
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row gap-3">
              <button 
                onClick={handleRejectProduct}
                className="flex-1 px-6 py-3 bg-red-600 text-white rounded-lg font-black text-sm uppercase hover:bg-red-700 transition"
              >
                <i className="fas fa-times mr-2"></i>Reject Product
              </button>
              <button 
                onClick={() => setRejectingProduct(null)}
                className="px-6 py-3 bg-gray-200 text-gray-700 rounded-lg font-black text-sm uppercase hover:bg-gray-300 transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
