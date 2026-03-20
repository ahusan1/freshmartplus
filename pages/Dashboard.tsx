import React, { useState, useEffect, useContext } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthContext } from '../App.tsx';
import { Product } from '../types.ts';
import { supabase } from '../lib/supabase.ts';
import { toast } from 'react-hot-toast';
import { InvoiceModal } from '../components/InvoiceModal.tsx';
import { AdComponent } from '../components/AdComponent.tsx';

export const Dashboard: React.FC = () => {
  const { user } = useContext(AuthContext);
  const location = useLocation();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingOrder, setSyncingOrder] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(window.innerWidth >= 768);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const formatInr = (amount: number) => {
    const safeAmount = Number.isFinite(amount) ? amount : 0;
    return new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(safeAmount);
  };

  const resolvePaidAmount = (order: any, product: Product | null) => {
    const qty = Math.max(1, Number(order?.quantity || 1));
    const finalPrice = Number(order?.final_price);
    const unitPrice = Number(order?.unit_price);
    const productPrice = Number(product?.price);
    const discountAmount = Number(order?.discount_amount || 0);
    const hasCoupon = Boolean(order?.coupon_code);

    if (Number.isFinite(finalPrice) && finalPrice > 0) return finalPrice;

    if (
      hasCoupon &&
      Number.isFinite(finalPrice) &&
      finalPrice === 0 &&
      Number.isFinite(unitPrice) &&
      unitPrice > 0 &&
      discountAmount >= unitPrice
    ) {
      return 0;
    }

    if (Number.isFinite(unitPrice) && unitPrice > 0) return unitPrice;
    if (Number.isFinite(productPrice) && productPrice >= 0) return Number((productPrice * qty).toFixed(2));
    return 0;
  };

  const fetchOrders = async (showToast = false) => {
    if (!user) return;
    if (showToast) setRefreshing(true);
    
    try {
      const { data, error } = await supabase
        .from('orders')
        .select(`
          *,
          product:products (*)
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
      
      if (error) throw error;

      const rawOrders = data || [];
      const groupedMap = new Map<string, any>();

      rawOrders.forEach((row: any) => {
        const product = Array.isArray(row.product) ? row.product[0] : row.product;
        const key = `${row.payment_id || row.id}::${row.product_id || product?.id || 'unknown'}`;

        if (!groupedMap.has(key)) {
          groupedMap.set(key, {
            ...row,
            quantity: 1,
            order_ids: [row.id],
            final_price: Number(row.final_price || 0),
            unit_price: Number(row.unit_price || 0),
          });
          return;
        }

        const existing = groupedMap.get(key);
        existing.quantity = Number(existing.quantity || 1) + 1;
        existing.order_ids = [...(existing.order_ids || []), row.id];
        existing.final_price = Number((Number(existing.final_price || 0) + Number(row.final_price || 0)).toFixed(2));
        existing.unit_price = Number((Number(existing.unit_price || 0) + Number(row.unit_price || 0)).toFixed(2));

        // If any split line is still active, keep the merged card cancellable/trackable.
        if (existing.order_status === 'cancelled' && row.order_status && row.order_status !== 'cancelled') {
          existing.order_status = row.order_status;
        }
      });

      setOrders(Array.from(groupedMap.values()));
      if (showToast) toast.success('Orders Refreshed');
    } catch (err: any) {
      console.error('Error fetching orders:', err);
      toast.error('Sync failed');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel(`orders-live-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `user_id=eq.${user.id}` },
        () => fetchOrders(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const paymentId = new URLSearchParams(location.search).get('payment_id');
    if (!paymentId) return;

    let alive = true;
    const runSync = async () => {
      setSyncingOrder(true);
      const startedAt = Date.now();
      const timeoutMs = 30000;
      let found = false;

      while (alive && !found && Date.now() - startedAt < timeoutMs) {
        const { data, error } = await supabase
          .from('orders')
          .select('id')
          .eq('user_id', user.id)
          .eq('payment_id', paymentId)
          .limit(1);

        if (!error && data && data.length > 0) {
          found = true;
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 1500));
      }

      if (alive) {
        await fetchOrders();
        if (!found) {
          toast('Payment captured. Order sync is taking longer than expected.', { icon: 'ℹ️' });
        }
        setSyncingOrder(false);
        navigate('/dashboard', { replace: true });
      }
    };

    runSync();
    return () => {
      alive = false;
    };
  }, [location.search, user?.id]);

  const formatShippingStatus = (order: any) => {
    const status = String(order?.order_status || 'placed');
    return status.replaceAll('_', ' ');
  };

  const handleCancelOrder = async (orderIds: string[]) => {
    if (!window.confirm('Are you sure you want to cancel this order?')) return;
    const targetIds = Array.from(new Set((orderIds || []).filter(Boolean)));
    if (targetIds.length === 0) return;

    setCancellingOrderId(targetIds[0]);
    try {
      const { error } = await supabase
        .from('orders')
        .update({ order_status: 'cancelled' })
        .in('id', targetIds)
        .eq('user_id', user!.id);
      if (error) throw error;
      setOrders(prev => prev.map(o => {
        const ids = Array.isArray(o.order_ids) ? o.order_ids : [o.id];
        const shouldCancel = ids.some((id: string) => targetIds.includes(id));
        return shouldCancel ? { ...o, order_status: 'cancelled' } : o;
      }));
      toast.success('Order cancelled');
    } catch (err: any) {
      toast.error('Failed to cancel order');
    } finally {
      setCancellingOrderId(null);
    }
  };

  const getStatusTone = (order: any) => {
    const status = String(order?.order_status || 'placed');
    if (status === 'delivered') return 'text-emerald-600 bg-emerald-100';
    if (status === 'out_for_delivery') return 'text-orange-600 bg-orange-100';
    if (status === 'cancelled' || status === 'returned') return 'text-red-600 bg-red-100';
    return 'text-blue-600 bg-blue-100';
  };

  const getShippingTimeline = (order: any) => {
    const stages = [
      { key: 'placed', label: 'Placed' },
      { key: 'packed', label: 'Packed' },
      { key: 'assigned', label: 'Assigned' },
      { key: 'out_for_delivery', label: 'Out for delivery' },
      { key: 'delivered', label: 'Delivered' },
    ];

    const currentStatus = String(order?.order_status || 'placed');
    const currentIndex = stages.findIndex((s) => s.key === currentStatus);
    const effectiveIndex = currentIndex < 0 ? 0 : currentIndex;

    return stages.map((stage, idx) => ({
      ...stage,
      done: idx <= effectiveIndex,
      active: idx === effectiveIndex,
    }));
  };

  const getProductInfo = (productData: any): Product | null => {
    if (!productData) return null;
    return Array.isArray(productData) ? productData[0] : productData;
  };

  const getOpenStreetMapLink = (shippingAddress: any) => {
    const q = [
      shippingAddress?.address || shippingAddress?.address_line_1 || '',
      shippingAddress?.city || '',
      shippingAddress?.state || '',
      shippingAddress?.pincode || '',
      'India'
    ].filter(Boolean).join(', ');

    if (!q) return '';
    return `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}`;
  };

  const getSlaStatus = (order: any) => {
    const status = String(order?.order_status || 'placed');
    if (status === 'delivered' || status === 'cancelled' || status === 'returned') return null;

    const createdAt = new Date(order?.created_at || '').getTime();
    if (!Number.isFinite(createdAt) || createdAt <= 0) return null;

    const ageMinutes = Math.max(0, Math.floor((Date.now() - createdAt) / 60000));
    if (ageMinutes >= 90) return { label: 'SLA Risk', tone: 'bg-red-100 text-red-700' };
    if (ageMinutes >= 45) return { label: 'Watch', tone: 'bg-amber-100 text-amber-700' };
    return { label: 'On Time', tone: 'bg-emerald-100 text-emerald-700' };
  };

  // Filter orders based on search query
  const filteredOrders = orders.filter(order => {
    if (!searchQuery.trim()) return true;
    
    const product = getProductInfo(order.product);
    const searchLower = searchQuery.toLowerCase();
    
    return (
      product?.title?.toLowerCase().includes(searchLower) ||
      order.id?.toLowerCase().includes(searchLower) ||
      order.payment_id?.toLowerCase().includes(searchLower)
    );
  });

  const totalOrders = orders.length;
  const inTransitOrders = orders.filter((order) => ['assigned', 'out_for_delivery'].includes(String(order.order_status || ''))).length;
  const deliveredOrders = orders.filter((order) => String(order.order_status || '') === 'delivered').length;
  const cancelledOrders = orders.filter((order) => String(order.order_status || '') === 'cancelled').length;

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-white">
      <i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i>
    </div>
  );

  return (
    <div className="bg-[#f1f3f6] min-h-screen py-4 md:py-8">
      <div className="max-w-5xl mx-auto px-3">
        {syncingOrder && (
          <div className="mb-4 bg-blue-50 border border-blue-100 text-[#2874f0] px-4 py-3 rounded-sm text-xs font-black uppercase tracking-widest flex items-center gap-2">
            <i className="fas fa-circle-notch fa-spin"></i>
            Syncing your latest order...
          </div>
        )}

        <div className="flex items-center gap-4 mb-6">
          <button 
            onClick={() => navigate(-1)}
            className="flex items-center gap-2 text-[#2874f0] font-bold text-xs uppercase tracking-tight hover:underline"
          >
            <i className="fas fa-arrow-left text-[10px]"></i>
            Back
          </button>
        </div>

        <div className="bg-white p-4 md:p-6 rounded-sm fk-shadow mb-4">
          <h1 className="text-xl md:text-2xl font-bold text-gray-900">My Orders</h1>
        </div>

        <div className="mb-4 rounded-2xl bg-gradient-to-r from-[#2874f0] to-[#145fe2] text-white px-4 py-3 flex flex-wrap items-center gap-3 shadow-md">
          <span className="text-[10px] font-black uppercase tracking-[0.16em]">Quick Orders</span>
          <span className="text-[10px] font-bold uppercase tracking-wider">Total: {totalOrders}</span>
          <span className="text-[10px] font-bold uppercase tracking-wider">In Transit: {inTransitOrders}</span>
          <span className="text-[10px] font-bold uppercase tracking-wider">Delivered: {deliveredOrders}</span>
          <span className="text-[10px] font-bold uppercase tracking-wider">Cancelled: {cancelledOrders}</span>
        </div>

        {/* Search Bar */}
        {orders.length > 0 && (
          <div className="bg-white p-4 rounded-sm fk-shadow mb-4">
            <div className="relative">
              <input
                type="text"
                placeholder="Search by product name, order ID, or payment ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-12 pr-10 py-3 border border-gray-200 rounded-sm text-sm font-medium placeholder-gray-400 focus:outline-none focus:border-[#2874f0] focus:ring-2 focus:ring-blue-100 transition-all"
              />
              <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-gray-400"></i>
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <i className="fas fa-times"></i>
                </button>
              )}
            </div>
            {searchQuery && (
              <p className="mt-2 text-xs text-gray-500 font-medium">
                <i className="fas fa-filter mr-1"></i>
                Showing {filteredOrders.length} of {orders.length} orders
              </p>
            )}
          </div>
        )}

        {/* Personalized Ad */}
        <AdComponent placement="dashboard" limit={isDesktop ? 4 : 2} />

        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="bg-white rounded-sm fk-shadow p-12 text-center">
              <img 
                src="https://static-assets-web.flixcart.com/fk-p-linchpin-web/fk-cp-zion/img/myorders-empty_831518.png" 
                className="w-48 mx-auto mb-6 opacity-80" 
                alt="Empty"
                loading="lazy"
                decoding="async"
              />
              <h3 className="text-lg font-bold mb-2">You haven't ordered anything yet!</h3>
              <p className="text-sm text-gray-400 mb-8">Place your first physical product order to track it here.</p>
              <Link to="/" className="bg-[#2874f0] text-white px-10 py-3 rounded-sm font-bold text-sm shadow-lg">
                Go to Store
              </Link>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="bg-white rounded-sm fk-shadow p-12 text-center">
              <i className="fas fa-search text-6xl text-gray-300 mb-6"></i>
              <h3 className="text-lg font-bold mb-2">No orders found</h3>
              <p className="text-sm text-gray-400 mb-6">No orders match your search "{searchQuery}"</p>
              <button 
                onClick={() => setSearchQuery('')}
                className="bg-[#2874f0] text-white px-8 py-2.5 rounded-sm font-bold text-sm shadow-lg hover:bg-[#1e5bc6] active:scale-95 transition-all"
              >
                Clear Search
              </button>
            </div>
          ) : (
            filteredOrders.map(order => {
              const product = getProductInfo(order.product);
              const paidAmount = resolvePaidAmount(order, product);
              const paidAmountLabel = formatInr(paidAmount);
              const sla = getSlaStatus(order);
              
              const shippingAddress = order.shipping_address || {};
              const openStreetMapLink = getOpenStreetMapLink(shippingAddress);
              const timeline = getShippingTimeline(order);

              return (
                <div key={order.id} className="bg-white rounded-sm fk-shadow overflow-hidden group border border-transparent hover:border-blue-100 transition-colors">
                  <div className="flex flex-col md:flex-row p-4 md:p-6 gap-6">
                    <div 
                      onClick={() => navigate(`/product/${product?.id}`)}
                      className="w-full md:w-32 h-32 flex-shrink-0 bg-gray-50 rounded-sm overflow-hidden p-2 flex items-center justify-center border border-gray-100 cursor-pointer hover:border-blue-300 transition-colors"
                    >
                      <img 
                        src={product?.preview_image} 
                        alt={product?.title} 
                        loading="lazy"
                        decoding="async"
                        className="max-w-full max-h-full object-contain group-hover:scale-105 transition-transform duration-500"
                      />
                    </div>

                    <div className="flex-grow flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="bg-green-100 text-green-700 text-[10px] font-black px-2 py-0.5 rounded-sm uppercase tracking-widest">
                            <i className="fas fa-check-circle mr-1"></i> Paid
                          </span>
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-tight">
                            Order ID: {order.id || 'N/A'}
                          </span>
                          <span className="text-[10px] text-gray-500 font-black uppercase tracking-tight">
                            Qty: {Math.max(1, Number(order.quantity || 1))}
                          </span>
                          <span className="text-[10px] text-gray-400 font-bold tracking-tight font-mono">
                            Payment ID: {order.payment_id || 'N/A'}
                          </span>
                          {sla && (
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${sla.tone}`}>
                              {sla.label}
                            </span>
                          )}
                          {new Date().getTime() - new Date(order.created_at).getTime() < 300000 && (
                            <span className="bg-blue-600 text-white text-[8px] font-black px-2 py-0.5 rounded-full uppercase animate-pulse">
                              New Order
                            </span>
                          )}
                        </div>
                        <h3 
                          onClick={() => navigate(`/product/${product?.id}`)}
                          className="text-base md:text-lg font-bold text-gray-900 group-hover:text-[#2874f0] transition-colors cursor-pointer hover:underline"
                        >
                          {product?.title || 'Unknown Product'}
                        </h3>
                        <div className="flex items-center gap-3 text-xs text-gray-500 font-medium">
                          <span className="flex items-center gap-1">
                            <i className="far fa-calendar-alt"></i>
                            {new Date(order.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                          <span className="text-gray-300">|</span>
                          <span className="text-gray-900 font-bold">₹{paidAmountLabel}</span>
                          {order.coupon_code && (
                            <>
                              <span className="text-gray-300">|</span>
                              <span className="text-green-700 font-black uppercase text-[10px]">{order.coupon_code}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="mt-6 flex flex-wrap gap-3">
                        {/* Track Shipment Button */}
                        <button 
                          onClick={() => navigate('/support')}
                          className="flex-1 md:flex-none flex items-center justify-center gap-2 px-8 py-2.5 rounded-sm text-sm font-bold shadow-md transition-all bg-[#fb641b] text-white hover:bg-[#e65a18] active:scale-95"
                        >
                          <i className="fas fa-truck-fast"></i>
                          Track Shipment
                        </button>
                        <button 
                          onClick={() => {
                            setSelectedOrder(order);
                            setInvoiceOpen(true);
                          }}
                          className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-white text-[#2874f0] border border-blue-100 px-6 py-2.5 rounded-sm text-sm font-bold hover:bg-blue-50 active:scale-95 transition-all"
                        >
                          <i className="fas fa-file-invoice"></i>
                          Invoice
                        </button>
                        <button
                          onClick={() => setExpandedOrderId(expandedOrderId === order.id ? null : order.id)}
                          className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-white text-gray-600 border border-gray-200 px-6 py-2.5 rounded-sm text-sm font-bold hover:bg-gray-50 active:scale-95 transition-all"
                        >
                          <i className={`fas fa-chevron-${expandedOrderId === order.id ? 'up' : 'down'}`}></i>
                          Details
                        </button>
                        {(order.order_status === 'placed' || order.order_status === 'confirmed') && (
                          <button
                            onClick={() => handleCancelOrder(Array.isArray(order.order_ids) ? order.order_ids : [order.id])}
                            disabled={cancellingOrderId === order.id}
                            className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-white text-red-500 border border-red-100 px-6 py-2.5 rounded-sm text-sm font-bold hover:bg-red-50 active:scale-95 transition-all disabled:opacity-50"
                          >
                            {cancellingOrderId === order.id ? <i className="fas fa-circle-notch fa-spin"></i> : <i className="fas fa-times"></i>}
                            Cancel Order
                          </button>
                        )}
                      </div>

                      {/* Expandable Order Details */}
                      {expandedOrderId === order.id && (
                        <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50/40 px-4 py-4 space-y-3">
                          <p className="text-[10px] font-black uppercase tracking-widest text-[#2874f0] mb-2">Order Details</p>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-bold text-gray-700">
                            {shippingAddress.name && (
                              <div><span className="text-gray-400 uppercase tracking-widest text-[9px]">Deliver To</span><br/>{shippingAddress.name}, {shippingAddress.address || ''}{shippingAddress.city ? `, ${shippingAddress.city}` : ''}{shippingAddress.state ? `, ${shippingAddress.state}` : ''} - {shippingAddress.pincode || ''}</div>
                            )}
                            {shippingAddress.phone && (
                              <div><span className="text-gray-400 uppercase tracking-widest text-[9px]">Phone</span><br/>{shippingAddress.phone}</div>
                            )}
                            {order.payment_method && (
                              <div><span className="text-gray-400 uppercase tracking-widest text-[9px]">Payment Method</span><br/>{order.payment_method === 'cod' ? 'Cash on Delivery' : 'Online Payment'}</div>
                            )}
                            {order.delivery_slot && (
                              <div><span className="text-gray-400 uppercase tracking-widest text-[9px]">Delivery Slot</span><br/>{order.delivery_slot}</div>
                            )}
                            {order.tracking_id && (
                              <div><span className="text-gray-400 uppercase tracking-widest text-[9px]">Tracking ID</span><br/><span className="font-mono text-[#2874f0]">{order.tracking_id}</span></div>
                            )}
                            {order.assigned_delivery_boy_id && (
                              <div><span className="text-gray-400 uppercase tracking-widest text-[9px]">Assigned Delivery</span><br/>Assigned</div>
                            )}
                            {openStreetMapLink && (
                              <div>
                                <span className="text-gray-400 uppercase tracking-widest text-[9px]">Map Tracking</span><br/>
                                <a href={openStreetMapLink} target="_blank" rel="noopener noreferrer" className="text-[#2874f0] font-black hover:underline">Open in Free Map</a>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="mt-4 rounded-lg border border-gray-100 bg-gray-50 px-3 py-3">
                        <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2">Shipment Timeline</p>
                        <div className="flex items-center justify-between gap-1">
                          {timeline.map((step, index) => (
                            <React.Fragment key={step.key}>
                              <div className="flex flex-col items-center min-w-0">
                                <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center text-[9px] font-black ${step.done ? 'bg-[#2874f0] text-white border-[#2874f0]' : 'bg-white text-gray-400 border-gray-300'}`}>
                                  {index + 1}
                                </span>
                                <span className={`mt-1 text-[9px] font-bold uppercase tracking-tight text-center ${step.active ? 'text-[#2874f0]' : step.done ? 'text-gray-700' : 'text-gray-400'}`}>
                                  {step.label}
                                </span>
                              </div>
                              {index < timeline.length - 1 && (
                                <div className={`h-[2px] flex-1 ${timeline[index + 1].done ? 'bg-[#2874f0]' : 'bg-gray-300'}`}></div>
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  <div className="bg-gray-50 px-6 py-3 border-t border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-black uppercase px-2 py-1 rounded ${getStatusTone(order)}`}>
                        {formatShippingStatus(order)}
                      </span>
                      {(shippingAddress.city || shippingAddress.pincode) && (
                        <span className="text-[11px] font-bold uppercase tracking-widest text-gray-600">
                          {shippingAddress.city || 'City'} - {shippingAddress.pincode || 'PIN'}
                        </span>
                      )}
                    </div>
                    <button 
                      onClick={() => navigate('/support')}
                      className="text-[11px] font-black text-[#2874f0] uppercase tracking-widest cursor-pointer hover:underline transition-colors"
                    >
                      Need Help?
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {user && (
        <InvoiceModal 
          isOpen={invoiceOpen} 
          onClose={() => setInvoiceOpen(false)} 
          order={selectedOrder} 
          user={user} 
        />
      )}
    </div>
  );
};
