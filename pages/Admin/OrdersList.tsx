import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { InvoiceModal } from '../../components/InvoiceModal.tsx';
import { toast } from 'react-hot-toast';
import { calculateEarningsBreakdown, FeeSettings } from '../../lib/earningsCalculator.ts';
import { fetchAdminSettings } from '../../lib/settingsManager.ts';

const ITEMS_PER_PAGE = 30;

export const OrdersList: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const currentPage = parseInt(searchParams.get('p') || '1', 10);
  const search = searchParams.get('q') || '';
  const sortOrder = searchParams.get('sort') || 'desc';
  const payoutFilter = searchParams.get('payout') || 'all'; // 'all', 'pending', 'released'

  const [orders, setOrders] = useState<any[]>([]);
  const [totalResults, setTotalResults] = useState(0);
  const [loading, setLoading] = useState(true);
  
  // Anti-Double Click State for Payouts
  const [processingPayoutId, setProcessingPayoutId] = useState<string | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  // Manage Delivery Modal State
  const [editingOrder, setEditingOrder] = useState<any>(null);
  const [deliveryBoyName, setDeliveryBoyName] = useState('');
  const [deliveryBoyPhone, setDeliveryBoyPhone] = useState('');
  const [trackingId, setTrackingId] = useState('');
  const [deliveryBoys, setDeliveryBoys] = useState<Array<{ id: string; name: string; phone?: string; email?: string }>>([]);
  const [selectedDeliveryBoyId, setSelectedDeliveryBoyId] = useState('');

  // Order Details Modal State
  const [viewingOrderDetails, setViewingOrderDetails] = useState<any>(null);

  // Advanced Filters State
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterMinAmount, setFilterMinAmount] = useState('');
  const [filterMaxAmount, setFilterMaxAmount] = useState('');
  const [filterOrderStatus, setFilterOrderStatus] = useState('all'); // all, paid, failed
  
  // Stats
  const [stats, setStats] = useState({
    totalOrders: 0,
    totalRevenue: 0,
    averageOrderValue: 0,
    pendingPayouts: 0,
    pendingPayoutAmount: 0,
    releasedPayouts: 0,
    releasedAmount: 0,
    platformEarnings: 0,
    overdueCount: 0,
    deliveryAssigned: 0,
    outForDelivery: 0,
    deliveredOrders: 0,
  });

  // Fee Settings
  const [feeSettings, setFeeSettings] = useState<FeeSettings>({
    platformFeePercentage: 20,
    sellerCommissionPercentage: 80,
    taxPercentage: 0,
    paymentGatewayFeePercentage: 2.36,
  });

  const updateParams = (updates: Record<string, string | null>) => {
    const newParams = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value === null || value === '' || (key === 'p' && value === '1') || (key === 'sort' && value === 'desc')) {
        newParams.delete(key);
      } else {
        newParams.set(key, value);
      }
    });
    setSearchParams(newParams);
  };

  const fetchPaginatedOrders = useCallback(async () => {
    setLoading(true);
    try {
      // Build base query with relations
      let qb = supabase
        .from('orders')
        .select('*, user:users!orders_user_id_fkey(*), product:products(*, seller:users!products_seller_id_fkey(*))', { count: 'exact' });
      
      // Apply search filter (Order ID or Payment ID)
      if (search.trim()) qb = qb.or(`id.ilike.%${search}%,payment_id.ilike.%${search}%`);
      
      // Apply order status filter
      if (filterOrderStatus === 'paid') qb = qb.eq('status', 'paid');
      if (filterOrderStatus === 'failed') qb = qb.eq('status', 'failed');
      
      // Apply sorting
      qb = qb.order('created_at', { ascending: sortOrder === 'asc' });

      // Apply pagination
      const from = (currentPage - 1) * ITEMS_PER_PAGE;
      qb = qb.range(from, from + ITEMS_PER_PAGE - 1);

      const { data, count, error } = await robustFetch<any>(qb);
      if (error) throw error;
      
      // Filter by date and amount on client side
      let filteredData = data || [];
      if (filterStartDate || filterEndDate || filterMinAmount || filterMaxAmount) {
        filteredData = filteredData.filter(order => {
          const orderDate = new Date(order.created_at);
          if (filterStartDate && orderDate < new Date(filterStartDate)) return false;
          if (filterEndDate) {
            const endDate = new Date(filterEndDate);
            endDate.setHours(23, 59, 59);
            if (orderDate > endDate) return false;
          }
          const amt = resolvePaidAmount(order, Array.isArray(order.product) ? order.product[0] : order.product);
          if (filterMinAmount && amt < parseFloat(filterMinAmount)) return false;
          if (filterMaxAmount && amt > parseFloat(filterMaxAmount)) return false;
          return true;
        });
      }

      // Resolve release status from admin_wallet_logs (payment_releases blocked by RLS)
      const orderIds = filteredData.map(o => o.id).filter(Boolean);
      const sellerIds = filteredData
        .map(o => (Array.isArray(o.product) ? o.product[0] : o.product)?.seller_id)
        .filter(Boolean);

      let releaseMap = new Map<string, any>();
      if (orderIds.length > 0 && sellerIds.length > 0) {
        const uniqueSellerIds = [...new Set(sellerIds)];
        const { data: releaseLogs } = await robustFetch<any[]>(
          supabase
            .from('admin_wallet_logs')
            .select('id, amount, reason, seller_id, created_at, type')
            .in('seller_id', uniqueSellerIds)
            .eq('type', 'credit')
            .order('created_at', { ascending: false })
            .limit(1000)
        );

        (releaseLogs || []).forEach((log) => {
          const reason = String(log.reason || '');
          const match = reason.match(/order\s+([a-f0-9-]{8,})/i);
          const orderId = match?.[1];
          if (orderId && orderIds.includes(orderId) && !releaseMap.has(orderId)) {
            releaseMap.set(orderId, {
              order_id: orderId,
              release_amount: Number(log.amount || 0),
            });
          }
        });
      }

      filteredData = filteredData.map(order => {
        const releaseRow = releaseMap.get(order.id);
        return {
          ...order,
          payout_status: releaseRow ? 'released' : 'pending',
          seller_earnings: releaseRow ? Number(releaseRow.release_amount || 0) : order.seller_earnings,
        };
      });

      // Group split order rows (same payment + same product) into one visible row with quantity.
      const groupedMap = new Map<string, any>();
      filteredData.forEach((order) => {
        const product = Array.isArray(order.product) ? order.product[0] : order.product;
        const key = `${order.payment_id || order.id}::${order.product_id || product?.id || 'unknown'}::${order.user_id || 'nouser'}`;

        if (!groupedMap.has(key)) {
          groupedMap.set(key, {
            ...order,
            quantity: 1,
            order_ids: [order.id],
            source_orders: [order],
            final_price: Number(order.final_price || 0),
            unit_price: Number(order.unit_price || 0),
            seller_earnings: Number(order.seller_earnings || 0),
          });
          return;
        }

        const existing = groupedMap.get(key);
        existing.quantity = Number(existing.quantity || 1) + 1;
        existing.order_ids = [...(existing.order_ids || []), order.id];
        existing.source_orders = [...(existing.source_orders || []), order];
        existing.final_price = Number((Number(existing.final_price || 0) + Number(order.final_price || 0)).toFixed(2));
        existing.unit_price = Number((Number(existing.unit_price || 0) + Number(order.unit_price || 0)).toFixed(2));
        existing.seller_earnings = Number((Number(existing.seller_earnings || 0) + Number(order.seller_earnings || 0)).toFixed(2));

        // Group is released only when all underlying rows are released.
        if (existing.payout_status === 'released' && order.payout_status !== 'released') {
          existing.payout_status = 'pending';
        }

        // Keep active delivery status if at least one row is still active.
        if (existing.order_status === 'cancelled' && order.order_status && order.order_status !== 'cancelled') {
          existing.order_status = order.order_status;
        }
      });

      filteredData = Array.from(groupedMap.values());

      if (payoutFilter === 'pending') {
        filteredData = filteredData.filter(order => order.payout_status !== 'released');
      }
      if (payoutFilter === 'released') {
        filteredData = filteredData.filter(order => order.payout_status === 'released');
      }

      setTotalResults(count || 0);
      setOrders(filteredData);
      
      // Calculate comprehensive stats from ALL orders (for full picture)
      const now = new Date();
      let totalRevenue = 0, totalOrders = 0, pendingCount = 0, pendingAmount = 0;
      let releasedCount = 0, releasedAmount = 0, overdueCount = 0, platformEarnings = 0;
      let deliveryAssigned = 0, outForDelivery = 0, deliveredOrders = 0;
      
      filteredData.forEach(order => {
        if (order.status === 'paid') {
          totalOrders++;
          const amt = resolvePaidAmount(order, Array.isArray(order.product) ? order.product[0] : order.product);
          totalRevenue += amt;
          
          // Platform earnings from this order
          const platformFee = (amt * feeSettings.platformFeePercentage) / 100;
          platformEarnings += platformFee;
        }

        const product = Array.isArray(order.product) ? order.product[0] : order.product;
        const sellerId = product?.seller_id;
        const deliveryStatus = String(order.order_status || 'placed');
        const orderDate = new Date(order.created_at);
        const daysSinceOrder = Math.floor((now.getTime() - orderDate.getTime()) / (1000 * 60 * 60 * 24));

        if (deliveryStatus === 'assigned') deliveryAssigned++;
        if (deliveryStatus === 'out_for_delivery') outForDelivery++;
        if (deliveryStatus === 'delivered') deliveredOrders++;
        
        if (sellerId && order.payout_status !== 'released') {
          pendingCount++;
          const amt = resolvePaidAmount(order, product);
          pendingAmount += amt * 0.8;
          if (daysSinceOrder > 30) overdueCount++;
        } else if (sellerId && order.payout_status === 'released') {
          releasedCount++;
          releasedAmount += order.seller_earnings || 0;
        }
      });
      
      const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

      setStats({
        totalOrders,
        totalRevenue,
        averageOrderValue: avgOrderValue,
        pendingPayouts: pendingCount,
        pendingPayoutAmount: pendingAmount,
        releasedPayouts: releasedCount,
        releasedAmount: releasedAmount,
        platformEarnings: platformEarnings,
        overdueCount: overdueCount,
        deliveryAssigned,
        outForDelivery,
        deliveredOrders,
      });
      
    } catch (err) { toast.error("Failed to load orders"); } finally { setLoading(false); }
  }, [currentPage, search, sortOrder, payoutFilter, filterStartDate, filterEndDate, filterMinAmount, filterMaxAmount, filterOrderStatus, feeSettings]);

  useEffect(() => { const t = setTimeout(fetchPaginatedOrders, 300); return () => clearTimeout(t); }, [fetchPaginatedOrders]);

  // Fetch admin settings on component mount
  useEffect(() => {
    fetchAdminSettings().then(settings => {
      setFeeSettings(settings);
    });
  }, []);

  useEffect(() => {
    const fetchDeliveryBoys = async () => {
      const { data, error } = await robustFetch<any[]>(
        supabase
          .from('users')
          .select('id,name,phone,email,role')
          .eq('role', 'delivery_boy')
          .order('name', { ascending: true })
      );

      if (error) {
        console.error('Failed to fetch delivery boys:', error);
        return;
      }

      setDeliveryBoys((data || []).map((row: any) => ({
        id: row.id,
        name: row.name || 'Unnamed',
        phone: row.phone || '',
        email: row.email || ''
      })));
    };

    fetchDeliveryBoys();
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

  const resolvePaidAmount = (order: any, product: any) => {
    const qty = Math.max(1, Number(order?.quantity || 1));
    const finalPrice = Number(order?.final_price);
    const unitPrice = Number(order?.unit_price);
    const productPrice = Number(product?.price);
    if (Number.isFinite(finalPrice) && finalPrice > 0) return finalPrice;
    if (Number.isFinite(unitPrice) && unitPrice > 0) return unitPrice;
    if (Number.isFinite(productPrice) && productPrice >= 0) return Number((productPrice * qty).toFixed(2));
    return 0;
  };

  const getOrderAgeMinutes = (createdAt: string) => {
    const created = new Date(createdAt).getTime();
    const now = Date.now();
    return Math.max(0, Math.floor((now - created) / (1000 * 60)));
  };

  const getSlaStatus = (order: any) => {
    const status = String(order?.order_status || 'placed');
    if (status === 'delivered' || status === 'cancelled') return 'closed';

    const age = getOrderAgeMinutes(order?.created_at || new Date().toISOString());
    if (age >= 90) return 'risk';
    if (age >= 45) return 'watch';
    return 'on-time';
  };

  const getPriorityBand = (order: any) => {
    const status = String(order?.order_status || 'placed');
    if (status === 'delivered' || status === 'cancelled') return 'done';

    const age = getOrderAgeMinutes(order?.created_at || new Date().toISOString());
    if (status === 'out_for_delivery' && age <= 50) return 'high';
    if (age >= 75 || status === 'assigned') return 'high';
    if (age >= 35) return 'medium';
    return 'normal';
  };

  const getOrderIds = (order: any): string[] => {
    if (Array.isArray(order?.order_ids) && order.order_ids.length > 0) return order.order_ids;
    return order?.id ? [order.id] : [];
  };

  const getSourceOrders = (order: any): any[] => {
    if (Array.isArray(order?.source_orders) && order.source_orders.length > 0) return order.source_orders;
    return [order];
  };

  // Calculate what seller will actually earn (for display consistency)
  const getSellerEarnings = (order: any, product: any) => {
    if (order.seller_earnings !== undefined && order.seller_earnings !== null) {
      return Number(order.seller_earnings);
    }
    // If not released yet, show what they will get
    const paidAmt = resolvePaidAmount(order, product);
    const breakdown = calculateEarningsBreakdown(paidAmt, feeSettings);
    return breakdown.netEarnings;
  };

  // SECURE FUND RELEASE LOGIC (Double Payment Protected)
  const handleReleaseFunds = async (order: any) => {
    // Prevent double clicking - check both processing state and order status
    if (processingPayoutId === order.id || order?.payout_status === 'released') {
      toast.error("Payment already released for this order!");
      return;
    }
    
    setProcessingPayoutId(order.id);

    try {
      const product = Array.isArray(order.product) ? order.product[0] : order.product;
      const sellerId = product?.seller_id;
      if (!sellerId) throw new Error("No seller linked to this product");

      const sourceOrders = getSourceOrders(order);
      let releasedCount = 0;
      let releasedAmount = 0;

      for (const sourceOrder of sourceOrders) {
        const sourceId = sourceOrder?.id;
        if (!sourceId) continue;

        const { data: existingReleaseLog, error: existingReleaseError } = await supabase
          .from('admin_wallet_logs')
          .select('id, amount')
          .eq('seller_id', sellerId)
          .eq('type', 'credit')
          .ilike('reason', `%${sourceId}%`)
          .maybeSingle();

        if (existingReleaseError) throw new Error("Failed to verify release status");
        if (existingReleaseLog) {
          releasedCount += 1;
          releasedAmount += Number(existingReleaseLog.amount || 0);
          continue;
        }

        const sourceProduct = Array.isArray(sourceOrder.product) ? sourceOrder.product[0] : sourceOrder.product;
        const paidAmt = resolvePaidAmount(sourceOrder, sourceProduct || product);
        const breakdown = calculateEarningsBreakdown(paidAmt, feeSettings);
        const sellerEarnings = breakdown.netEarnings;
        if (sellerEarnings <= 0) continue;

        const { data: sData, error: walletError } = await supabase
          .from('users')
          .select('wallet_balance')
          .eq('id', sellerId)
          .single();
        if (walletError) throw new Error("Failed to fetch seller wallet");

        const newBal = (sData?.wallet_balance || 0) + sellerEarnings;
        const { error: walletUpdateError } = await supabase
          .from('users')
          .update({ wallet_balance: newBal })
          .eq('id', sellerId);
        if (walletUpdateError) throw new Error("Failed to update seller wallet");

        const { error: logError } = await supabase.from('admin_wallet_logs').insert({
          seller_id: sellerId,
          amount: sellerEarnings,
          type: 'credit',
          reason: `Payment released for order ${sourceId} (GST deducted: ₹${breakdown.tax.toFixed(2)})`,
        });
        if (logError) {
          await supabase
            .from('users')
            .update({ wallet_balance: sData?.wallet_balance || 0 })
            .eq('id', sellerId);
          throw new Error("Failed to record payment release log");
        }

        releasedCount += 1;
        releasedAmount += sellerEarnings;
      }

      if (releasedCount === 0) {
        toast.error("No pending payouts found for this grouped order");
        fetchPaginatedOrders();
        return;
      }

      const updatedOrder = {
        ...order,
        payout_status: 'released',
        seller_earnings: Number((Number(order?.seller_earnings || 0) + releasedAmount).toFixed(2)),
      };
      setOrders(prev => prev.map(o => o.id === order.id ? updatedOrder : o));
      if (viewingOrderDetails?.id === order.id) setViewingOrderDetails(updatedOrder);

      toast.success(`✅ ₹${releasedAmount.toFixed(2)} released (${releasedCount} order${releasedCount > 1 ? 's' : ''})`);
      // Refresh to ensure all data is synced
      setTimeout(() => {
        fetchPaginatedOrders();
      }, 500);
    } catch (err: any) { 
      console.error('Release funds error:', err);
      toast.error(err.message || "Failed to release payment"); 
    } finally {
      setProcessingPayoutId(null);
    }
  };

  const handleBulkRelease = async () => {
    if (selectedOrderIds.size === 0) {
      toast.error('Please select orders to release');
      return;
    }
    
    const ordersToRelease = orders.filter(o => selectedOrderIds.has(o.id));
    let successCount = 0;
    
    for (const order of ordersToRelease) {
      try {
        const sourceOrders = getSourceOrders(order);
        for (const sourceOrder of sourceOrders) {
          const product = Array.isArray(sourceOrder.product) ? sourceOrder.product[0] : sourceOrder.product;
          const sellerId = product?.seller_id;
          if (!sellerId || sourceOrder.payout_status === 'released') continue;

          const { data: existingRelease } = await supabase
            .from('admin_wallet_logs')
            .select('id')
            .eq('seller_id', sellerId)
            .eq('type', 'credit')
            .ilike('reason', `%${sourceOrder.id}%`)
            .maybeSingle();

          if (existingRelease) continue;

          const paidAmt = resolvePaidAmount(sourceOrder, product);
          const breakdown = calculateEarningsBreakdown(paidAmt, feeSettings);
          const sellerEarnings = breakdown.netEarnings;

          const { data: sData } = await supabase.from('users').select('wallet_balance').eq('id', sellerId).single();
          const newBal = (sData?.wallet_balance || 0) + sellerEarnings;

          const { error: walletErr } = await supabase.from('users').update({ wallet_balance: newBal }).eq('id', sellerId);
          if (walletErr) continue;

          const { error: logErr } = await supabase.from('admin_wallet_logs').insert({
            seller_id: sellerId,
            amount: sellerEarnings,
            type: 'credit',
            reason: `Bulk payment released for order ${sourceOrder.id} (GST deducted: ₹${breakdown.tax.toFixed(2)})`,
          });
          if (logErr) {
            await supabase.from('users').update({ wallet_balance: sData?.wallet_balance || 0 }).eq('id', sellerId);
            continue;
          }
          successCount++;
        }
      } catch (err) {
        console.error('Bulk release error:', err);
      }
    }
    
    toast.success(`Released ${successCount} payments`);
    setSelectedOrderIds(new Set());
    fetchPaginatedOrders();
  };

  const openEditAccess = (order: any) => {
    setEditingOrder(order);
    setDeliveryBoyName(order.delivery_boy_name || '');
    setDeliveryBoyPhone(order.delivery_boy_phone || '');
    setTrackingId(order.tracking_id || '');
    const foundById = deliveryBoys.find((d) => d.id === order.delivery_boy_id);
    const foundByPhone = deliveryBoys.find((d) => d.phone && d.phone === (order.delivery_boy_phone || ''));
    setSelectedDeliveryBoyId(foundById?.id || foundByPhone?.id || '');
  };

  const handleDeliveryBoyChange = (deliveryBoyId: string) => {
    setSelectedDeliveryBoyId(deliveryBoyId);
    const selected = deliveryBoys.find((d) => d.id === deliveryBoyId);
    if (!selected) {
      setDeliveryBoyName('');
      setDeliveryBoyPhone('');
      return;
    }
    setDeliveryBoyName(selected.name || '');
    setDeliveryBoyPhone(selected.phone || '');
  };

  const handleSaveAccess = async () => {
    if (!editingOrder) return;
    const targetIds = getOrderIds(editingOrder);
    const payload = {
      delivery_boy_name: deliveryBoyName || null,
      delivery_boy_phone: deliveryBoyPhone || null,
      delivery_boy_id: selectedDeliveryBoyId || null,
      tracking_id: trackingId || null,
      order_status: selectedDeliveryBoyId || deliveryBoyPhone ? 'assigned' : (editingOrder.order_status || 'placed'),
      delivery_assigned_at: selectedDeliveryBoyId || deliveryBoyPhone ? new Date().toISOString() : null,
    };

    const { error } = await supabase.from('orders').update(payload).in('id', targetIds);

    if (error) {
      toast.error('Failed to update delivery assignment');
    } else {
      toast.success('Delivery details updated');
      setOrders(orders.map(o => o.id === editingOrder.id ? { ...o, ...payload } : o));
        setEditingOrder(null);
    }
  };

  if (loading) return <div className="flex justify-center py-32"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-[1400px] mx-auto px-4 pb-20 pt-4 md:pt-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8 md:mb-10">
        <div>
           <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight italic">Orders & Payments Hub</h1>
           <p className="text-[10px] md:text-xs text-gray-500 font-bold uppercase tracking-widest mt-2 flex items-center gap-2"><i className="fas fa-database text-[#2874f0]"></i> Master Order Database with Payment Release</p>
        </div>
      </div>
      
      {/* Stats Dashboard */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
        <div className="bg-gradient-to-br from-blue-500 to-cyan-600 rounded-xl p-4 text-white shadow-lg">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold opacity-90">Total Orders</p>
              <p className="text-2xl font-black mt-1">{stats.totalOrders}</p>
            </div>
            <i className="fas fa-shopping-bag text-xl opacity-50"></i>
          </div>
        </div>

        <div className="bg-gradient-to-br from-cyan-500 to-blue-600 rounded-xl p-4 text-white shadow-lg">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold opacity-90">Total Revenue</p>
              <p className="text-lg font-black mt-1">₹{Math.round(stats.totalRevenue).toLocaleString()}</p>
              <p className="text-xs opacity-80 mt-0.5">All sales</p>
            </div>
            <i className="fas fa-chart-line text-xl opacity-50"></i>
          </div>
        </div>

        <div className="bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl p-4 text-white shadow-lg">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold opacity-90">Avg Order Value</p>
              <p className="text-lg font-black mt-1">₹{Math.round(stats.averageOrderValue).toLocaleString()}</p>
              <p className="text-xs opacity-80 mt-0.5">Per order</p>
            </div>
            <i className="fas fa-calculator text-xl opacity-50"></i>
          </div>
        </div>
        
        <div className="bg-gradient-to-br from-orange-500 to-red-600 rounded-xl p-4 text-white shadow-lg">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold opacity-90">Pending Payouts</p>
              <p className="text-2xl font-black mt-1">{stats.pendingPayouts}</p>
              <p className="text-xs opacity-80 mt-0.5">₹{Math.round(stats.pendingPayoutAmount).toLocaleString()}</p>
            </div>
            <i className="fas fa-hourglass-end text-xl opacity-50"></i>
          </div>
        </div>
        
        {stats.overdueCount > 0 && (
          <div className="bg-gradient-to-br from-red-600 to-red-700 rounded-xl p-4 text-white shadow-lg border-2 border-red-400 animate-pulse">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-bold opacity-90">🚨 OVERDUE</p>
                <p className="text-2xl font-black mt-1">{stats.overdueCount}</p>
                <p className="text-xs opacity-80 mt-0.5">&gt;30 days</p>
              </div>
              <i className="fas fa-exclamation-triangle text-xl opacity-50"></i>
            </div>
          </div>
        )}
        
        <div className="bg-gradient-to-br from-purple-500 to-pink-600 rounded-xl p-4 text-white shadow-lg">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold opacity-90">Platform Fee</p>
              <p className="text-lg font-black mt-1">₹{Math.round(stats.platformEarnings).toLocaleString()}</p>
              <p className="text-xs opacity-80 mt-0.5">{feeSettings.platformFeePercentage}%</p>
            </div>
            <i className="fas fa-percentage text-xl opacity-50"></i>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
        <div className="bg-white border border-blue-100 rounded-xl p-4 shadow-sm">
          <p className="text-[11px] font-black uppercase tracking-widest text-blue-600">Assigned</p>
          <p className="text-2xl font-black text-gray-900 mt-1">{stats.deliveryAssigned}</p>
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mt-1">Delivery partner assigned</p>
        </div>
        <div className="bg-white border border-orange-100 rounded-xl p-4 shadow-sm">
          <p className="text-[11px] font-black uppercase tracking-widest text-orange-600">Out For Delivery</p>
          <p className="text-2xl font-black text-gray-900 mt-1">{stats.outForDelivery}</p>
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mt-1">Orders on route</p>
        </div>
        <div className="bg-white border border-emerald-100 rounded-xl p-4 shadow-sm">
          <p className="text-[11px] font-black uppercase tracking-widest text-emerald-600">Delivered</p>
          <p className="text-2xl font-black text-gray-900 mt-1">{stats.deliveredOrders}</p>
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mt-1">Successfully completed</p>
        </div>
      </div>
      
      <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 overflow-hidden">
        
        {/* Main Filters */}
        <div className="p-4 md:p-6 border-b border-gray-100 flex flex-col gap-4 bg-gray-50/50">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-grow">
              <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
              <input type="text" placeholder="Search by Order ID or Payment ID..." className="w-full pl-11 py-3 px-4 rounded-xl border border-gray-200 outline-none font-semibold text-sm transition-all focus:border-[#2874f0] focus:ring-4 focus:ring-blue-50" value={search} onChange={(e) => updateParams({ q: e.target.value, p: '1' })} />
            </div>
            <select value={payoutFilter} onChange={(e) => updateParams({ payout: e.target.value, p: '1' })} className="px-5 py-3 rounded-xl border border-gray-200 outline-none font-black text-xs uppercase tracking-widest text-gray-600 bg-white hover:bg-gray-50 transition-colors shrink-0">
              <option value="all">All Orders</option>
              <option value="pending">Pending Payouts</option>
              <option value="released">Released</option>
            </select>
            <button onClick={() => updateParams({ sort: sortOrder === 'desc' ? 'asc' : 'desc', p: '1' })} className="flex items-center justify-center gap-2 bg-white border border-gray-200 px-5 py-3 rounded-xl text-[10px] md:text-xs font-black uppercase tracking-widest text-gray-600 hover:bg-gray-50 transition-colors shrink-0">
              <i className={`fas fa-sort-amount-${sortOrder === 'desc' ? 'down' : 'up'} text-[#2874f0]`}></i>
              {sortOrder === 'desc' ? 'Newest' : 'Oldest'}
            </button>
            <button onClick={() => setShowAdvancedFilters(!showAdvancedFilters)} className="flex items-center justify-center gap-2 bg-blue-50 border border-blue-200 text-[#2874f0] px-5 py-3 rounded-xl text-[10px] md:text-xs font-black uppercase tracking-widest hover:bg-blue-100 transition-colors shrink-0">
              <i className="fas fa-sliders-h"></i>Filters
            </button>
            {selectedOrderIds.size > 0 && (
              <button onClick={handleBulkRelease} className="bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white font-black px-5 py-3 rounded-xl text-xs uppercase transition-all shrink-0 flex items-center gap-2">
                <i className="fas fa-coins"></i>Release {selectedOrderIds.size}
              </button>
            )}
          </div>

          {/* Advanced Filters */}
          {showAdvancedFilters && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 p-4 bg-blue-50/50 rounded-xl border border-blue-100">
              <div>
                <label className="text-xs font-black text-gray-600 uppercase mb-2 block">From Date</label>
                <input type="date" value={filterStartDate} onChange={(e) => setFilterStartDate(e.target.value)} className="w-full px-4 py-2 rounded-lg border border-gray-200 text-sm font-semibold outline-none focus:border-[#2874f0]" />
              </div>
              <div>
                <label className="text-xs font-black text-gray-600 uppercase mb-2 block">To Date</label>
                <input type="date" value={filterEndDate} onChange={(e) => setFilterEndDate(e.target.value)} className="w-full px-4 py-2 rounded-lg border border-gray-200 text-sm font-semibold outline-none focus:border-[#2874f0]" />
              </div>
              <div>
                <label className="text-xs font-black text-gray-600 uppercase mb-2 block">Min Amount (₹)</label>
                <input type="number" value={filterMinAmount} onChange={(e) => setFilterMinAmount(e.target.value)} className="w-full px-4 py-2 rounded-lg border border-gray-200 text-sm font-semibold outline-none focus:border-[#2874f0]" />
              </div>
              <div>
                <label className="text-xs font-black text-gray-600 uppercase mb-2 block">Max Amount (₹)</label>
                <input type="number" value={filterMaxAmount} onChange={(e) => setFilterMaxAmount(e.target.value)} className="w-full px-4 py-2 rounded-lg border border-gray-200 text-sm font-semibold outline-none focus:border-[#2874f0]" />
              </div>
              <div>
                <label className="text-xs font-black text-gray-600 uppercase mb-2 block">Order Status</label>
                <select value={filterOrderStatus} onChange={(e) => setFilterOrderStatus(e.target.value)} className="w-full px-4 py-2 rounded-lg border border-gray-200 text-sm font-semibold outline-none focus:border-[#2874f0] bg-white">
                  <option value="all">All</option>
                  <option value="paid">Paid</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
              <div className="col-span-full flex gap-2 justify-end">
                <button onClick={() => {
                  setFilterStartDate('');
                  setFilterEndDate('');
                  setFilterMinAmount('');
                  setFilterMaxAmount('');
                  setFilterOrderStatus('all');
                }} className="px-4 py-2 rounded-lg border border-gray-300 text-xs font-black uppercase text-gray-600 hover:bg-white transition-colors">
                  Clear Filters
                </button>
                <button onClick={() => setShowAdvancedFilters(false)} className="px-4 py-2 rounded-lg bg-[#2874f0] text-white text-xs font-black uppercase hover:bg-blue-600 transition-colors">
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
        
        {/* Detailed Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left whitespace-nowrap md:whitespace-normal">
            <thead>
              <tr className="bg-gray-50/80 border-b border-gray-100">
                <th className="px-4 py-5 w-12">
                  <input 
                    type="checkbox" 
                    checked={orders.length > 0 && orders.filter(o => {
                      const product = Array.isArray(o.product) ? o.product[0] : o.product;
                      const sellerId = product?.seller_id;
                      return sellerId && o.payout_status === 'pending';
                    }).every(o => selectedOrderIds.has(o.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        const eligibleIds = orders
                          .filter(o => {
                            const product = Array.isArray(o.product) ? o.product[0] : o.product;
                            const sellerId = product?.seller_id;
                            return sellerId && o.payout_status === 'pending';
                          })
                          .map(o => o.id);
                        setSelectedOrderIds(new Set(eligibleIds));
                      } else {
                        setSelectedOrderIds(new Set());
                      }
                    }}
                    className="w-4 h-4 rounded border-gray-300 text-[#2874f0] focus:ring-2 focus:ring-blue-200"
                  />
                </th>
                <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest">Transaction Info</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest">Buyer Details</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest">Seller Details</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest">Product Details</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest text-center">Financials</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase text-gray-400 tracking-widest text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {orders.length === 0 ? (
                <tr><td colSpan={6} className="py-20 text-center text-gray-500 font-medium">No orders found matching your criteria.</td></tr>
              ) : orders.map(order => {
                const product = Array.isArray(order.product) ? order.product[0] : order.product;
                const user = Array.isArray(order.user) ? order.user[0] : order.user;
                const paidAmount = resolvePaidAmount(order, product);
                const sellerId = product?.seller_id;
                const shippingStatus = String(order.order_status || 'placed').replaceAll('_', ' ');
                const orderAgeMinutes = getOrderAgeMinutes(order.created_at);
                const slaStatus = getSlaStatus(order);
                const priorityBand = getPriorityBand(order);
                
                return (
                  <tr key={order.id} className="hover:bg-blue-50/30 group transition-colors">
                    
                    {/* Checkbox Column */}
                    <td className="px-4 py-5">
                      {sellerId && order.payout_status === 'pending' ? (
                        <input 
                          type="checkbox" 
                          checked={selectedOrderIds.has(order.id)}
                          onChange={(e) => {
                            const newSet = new Set(selectedOrderIds);
                            if (e.target.checked) {
                              newSet.add(order.id);
                            } else {
                              newSet.delete(order.id);
                            }
                            setSelectedOrderIds(newSet);
                          }}
                          className="w-4 h-4 rounded border-gray-300 text-[#2874f0] focus:ring-2 focus:ring-blue-200"
                        />
                      ) : (
                        <div className="w-4 h-4"></div>
                      )}
                    </td>
                    
                    {/* Column 1: Transaction */}
                    <td className="px-6 py-5">
                      <div className="flex flex-col gap-1">
                         <span className="text-xs font-black text-gray-900">{new Date(order.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                         <span className="text-[10px] text-gray-500 font-mono tracking-widest" title="Order ID">{order.id}</span>
                         <span className="text-[10px] text-blue-600 font-mono tracking-widest" title="Payment ID">{order.payment_id}</span>
                         <span className="text-[9px] bg-indigo-50 text-indigo-600 border border-indigo-100 px-2 py-0.5 rounded font-black uppercase tracking-widest w-fit">
                           Qty {Math.max(1, Number(order.quantity || 1))}
                         </span>
                         <div className="mt-1">
                            {order.status === 'paid' ? (
                               <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-600 px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest"><i className="fas fa-check"></i> Paid</span>
                            ) : (
                               <span className="inline-flex items-center gap-1 bg-red-50 text-red-600 px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest"><i className="fas fa-times"></i> Failed</span>
                            )}
                         </div>
                      </div>
                    </td>

                    {/* Column 2: Buyer */}
                    <td className="px-6 py-5">
                      <div className="flex items-center gap-3">
                         <div className="w-8 h-8 rounded-full bg-blue-100 text-[#2874f0] flex items-center justify-center font-black text-xs shrink-0">
                            {user?.name?.charAt(0)?.toUpperCase() || 'U'}
                         </div>
                         <div className="flex flex-col min-w-0">
                            <span className="font-bold text-gray-900 text-sm truncate">{user?.name || 'Anonymous Guest'}</span>
                            <span className="text-[10px] text-gray-500 truncate">{user?.email || 'N/A'}</span>
                         </div>
                      </div>
                    </td>

                    {/* Column 3: Seller Details */}
                    <td className="px-6 py-5">
                      {sellerId && product?.seller ? (
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center font-black text-xs shrink-0">
                            {product.seller?.name?.charAt(0)?.toUpperCase() || 'S'}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="font-bold text-gray-900 text-sm truncate">{product.seller?.name || 'Unknown Seller'}</span>
                            <span className="text-[10px] text-gray-500 truncate">{product.seller?.email || 'N/A'}</span>
                            {product.seller?.store_name && (
                              <span className="text-[9px] text-[#2874f0] font-black uppercase tracking-wider truncate">🏪 {product.seller.store_name}</span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[10px] text-gray-400 italic">Admin Product</span>
                      )}
                    </td>

                    {/* Column 4: Product Details */}
                    <td className="px-6 py-5">
                      <div className="flex items-center gap-3">
                         {product?.preview_image ? (
                           <img src={product.preview_image} className="w-10 h-10 rounded-lg object-cover border border-gray-100 shrink-0" alt="thumbnail" />
                         ) : (
                           <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center shrink-0 text-gray-400"><i className="fas fa-image"></i></div>
                         )}
                         <div className="flex flex-col min-w-0">
                            <span className="font-bold text-gray-800 text-sm truncate max-w-[200px]" title={product?.title}>{product?.title || 'Unknown Product'}</span>
                            <div className="flex items-center gap-2 mt-1">
                               <span className="text-[9px] font-black text-gray-400 uppercase tracking-widest">{product?.category || 'General'}</span>
                            </div>
                         </div>
                      </div>
                    </td>

                    {/* Column 5: Financials & Payout */}
                    <td className="px-6 py-5 text-center">
                      <div className="flex flex-col items-center gap-1">
                         <span className="font-black text-gray-900 text-base">₹{paidAmount}</span>
                         {order.coupon_code && (
                             <span className="text-[9px] bg-purple-50 text-purple-600 border border-purple-100 px-2 py-0.5 rounded font-black uppercase tracking-widest"><i className="fas fa-ticket-alt"></i> {order.coupon_code}</span>
                         )}
                         
                         {/* Payout Controls */}
                         {sellerId && order.payout_status !== 'released' && (
                            <button 
                              onClick={() => handleReleaseFunds(order)} 
                              disabled={processingPayoutId === order.id}
                              className="mt-1 inline-flex items-center px-2 py-1 rounded bg-amber-50 text-amber-600 border border-amber-100 hover:bg-amber-500 hover:text-white transition-all font-black text-[8px] uppercase tracking-widest disabled:opacity-50"
                            >
                              {processingPayoutId === order.id ? <i className="fas fa-spinner fa-spin mr-1"></i> : <i className="fas fa-coins mr-1"></i>} 
                              {processingPayoutId === order.id ? 'Processing...' : 'Release Payment'}
                            </button>
                         )}
                         {sellerId && order.payout_status === 'released' && (
                            <span className="mt-1 inline-flex items-center px-2 py-1 rounded bg-emerald-50 text-emerald-600 border border-emerald-100 font-black text-[8px] uppercase tracking-widest">
                              <i className="fas fa-check-double mr-1"></i> Settled
                            </span>
                         )}
                      </div>
                    </td>

                    {/* Column 6: Controls */}
                    <td className="px-6 py-5 text-right">
                       <div className="flex flex-col items-end gap-2">
                           <div className="flex items-center gap-2">
                              <span className="text-[9px] bg-blue-100 px-2 py-1 rounded-md text-blue-700 font-bold border border-blue-200" title="Shipment Status">
                                <i className="fas fa-truck-fast text-blue-500 mr-1"></i>
                                {shippingStatus}
                              </span>
                           </div>
                           <div className="flex items-center gap-2 flex-wrap justify-end">
                              <span className={`text-[9px] px-2 py-1 rounded-md font-black border uppercase tracking-widest ${priorityBand === 'high' ? 'bg-red-50 text-red-700 border-red-200' : priorityBand === 'medium' ? 'bg-amber-50 text-amber-700 border-amber-200' : priorityBand === 'done' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                                {priorityBand === 'done' ? 'Done' : priorityBand === 'high' ? 'Priority: High' : priorityBand === 'medium' ? 'Priority: Medium' : 'Priority: Normal'}
                              </span>
                              <span className={`text-[9px] px-2 py-1 rounded-md font-black border uppercase tracking-widest ${slaStatus === 'risk' ? 'bg-red-100 text-red-700 border-red-200' : slaStatus === 'watch' ? 'bg-amber-100 text-amber-700 border-amber-200' : slaStatus === 'closed' ? 'bg-emerald-100 text-emerald-700 border-emerald-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
                                {slaStatus === 'risk' ? 'SLA Risk' : slaStatus === 'watch' ? 'Watch' : slaStatus === 'closed' ? 'Closed' : 'On Time'}
                              </span>
                              <span className="text-[9px] px-2 py-1 rounded-md font-black border uppercase tracking-widest bg-slate-50 text-slate-600 border-slate-200">
                                Age {orderAgeMinutes}m
                              </span>
                           </div>
                           
                           <div className="flex items-center gap-2 opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity">
                             <button onClick={() => setViewingOrderDetails(order)} className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-100 hover:bg-indigo-600 hover:text-white transition-all flex items-center justify-center" title="View Order Details"><i className="fas fa-eye"></i></button>
                             <button onClick={() => openEditAccess(order)} className="w-8 h-8 flex items-center justify-center rounded-lg border transition-all bg-indigo-50 text-indigo-600 border-indigo-100 hover:bg-indigo-600 hover:text-white" title="Manage Delivery Assignment">
                                <i className="fas fa-truck"></i>
                             </button>
                             <button onClick={() => { setSelectedOrder(order); setSelectedUser(user); setInvoiceOpen(true); }} className="w-8 h-8 rounded-lg bg-blue-50 text-[#2874f0] border border-blue-100 hover:bg-[#2874f0] hover:text-white transition-all flex items-center justify-center" title="View Full Invoice"><i className="fas fa-file-invoice"></i></button>
                           </div>
                       </div>
                    </td>

                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        
        {/* Pagination */}
        {totalPages > 1 && (
           <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 pb-8 pt-8 border-t border-gray-100 bg-white">
             <button onClick={() => updateParams({ p: String(Math.max(1, currentPage - 1)) })} disabled={currentPage === 1} className="px-4 py-2.5 rounded-xl border border-gray-200 text-[#2874f0] font-black text-[11px] uppercase disabled:opacity-30 transition-all hover:bg-gray-50">Prev</button>
             <div className="flex gap-2">
               {paginationRange.map((page, idx) => (
                 <React.Fragment key={idx}>
                   {page === '...' ? <span className="px-1 text-gray-400 font-black text-xs">...</span> : <button onClick={() => updateParams({ p: String(page) })} className={`w-10 h-10 flex items-center justify-center rounded-xl font-black text-sm transition-all ${currentPage === page ? 'bg-[#2874f0] text-white shadow-lg shadow-blue-500/30' : 'border border-gray-100 text-gray-600 hover:border-blue-300'}`}>{page}</button>}
                 </React.Fragment>
               ))}
             </div>
             <button onClick={() => updateParams({ p: String(Math.min(totalPages, currentPage + 1)) })} disabled={currentPage === totalPages} className="px-4 py-2.5 rounded-xl border border-gray-200 text-[#2874f0] font-black text-[11px] uppercase disabled:opacity-30 transition-all hover:bg-gray-50">Next</button>
           </div>
        )}
      </div>

      {/* MANAGE ORDER DELIVERY MODAL */}
      {editingOrder && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={() => setEditingOrder(null)}></div>
            <div className="bg-white rounded-[2rem] p-6 md:p-8 w-full max-w-sm relative z-10 shadow-2xl animate-in zoom-in-95 duration-200">
                <div className="flex justify-between items-start mb-6">
                   <div>
                     <h2 className="text-xl font-black text-gray-900 mb-1">Manage Delivery</h2>
                      <p className="text-[10px] text-gray-400 font-mono tracking-widest uppercase">ID: {editingOrder.id.split('-')[0]}...</p>
                   </div>
                   <button onClick={() => setEditingOrder(null)} className="w-8 h-8 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center hover:bg-gray-200"><i className="fas fa-times"></i></button>
                </div>
                
                <div className="space-y-6">
                    <div className="grid grid-cols-1 gap-3">
                        <select
                          value={selectedDeliveryBoyId}
                          onChange={(e) => handleDeliveryBoyChange(e.target.value)}
                          className="w-full border border-gray-200 bg-gray-50 rounded-xl px-4 py-3 text-sm font-bold text-gray-900 outline-none focus:border-[#2874f0]"
                        >
                          <option value="">Select delivery boy</option>
                          {deliveryBoys.map((deliveryBoy) => (
                            <option key={deliveryBoy.id} value={deliveryBoy.id}>
                              {deliveryBoy.name}{deliveryBoy.phone ? ` (${deliveryBoy.phone})` : ''}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={deliveryBoyName}
                          onChange={(e) => setDeliveryBoyName(e.target.value)}
                          placeholder="Delivery boy name"
                          className="w-full border border-gray-200 bg-gray-50 rounded-xl px-4 py-3 text-sm font-bold text-gray-900 outline-none focus:border-[#2874f0]"
                        />
                        <input
                          type="text"
                          value={deliveryBoyPhone}
                          onChange={(e) => setDeliveryBoyPhone(e.target.value)}
                          placeholder="Delivery boy phone"
                          className="w-full border border-gray-200 bg-gray-50 rounded-xl px-4 py-3 text-sm font-bold text-gray-900 outline-none focus:border-[#2874f0]"
                        />
                        <input
                          type="text"
                          value={trackingId}
                          onChange={(e) => setTrackingId(e.target.value)}
                          placeholder="Tracking ID"
                          className="w-full border border-gray-200 bg-gray-50 rounded-xl px-4 py-3 text-sm font-bold text-gray-900 outline-none focus:border-[#2874f0]"
                        />
                    </div>
                </div>
                
                <div className="flex gap-3 mt-8">
                    <button onClick={() => setEditingOrder(null)} className="flex-1 py-3.5 bg-gray-50 border border-gray-200 text-gray-700 rounded-xl text-[10px] uppercase tracking-widest font-black hover:bg-gray-100 transition-colors">Cancel</button>
                    <button onClick={handleSaveAccess} className="flex-[2] py-3.5 bg-[#2874f0] text-white rounded-xl text-[10px] uppercase tracking-widest font-black shadow-lg shadow-blue-500/30 hover:bg-[#1a5abf] active:scale-95 transition-all">Apply Changes</button>
                </div>
            </div>
        </div>
      )}

      {/* Order Details Modal */}
      {viewingOrderDetails && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-[2rem] shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-[#2874f0] to-blue-600 px-6 py-8 text-white flex justify-between items-start z-10">
              <div>
                <h2 className="text-2xl font-black mb-2">Order Details</h2>
                <p className="text-xs opacity-90 font-bold">Order ID: {viewingOrderDetails.id}</p>
                <p className="text-xs opacity-90 font-bold">Payment ID: {viewingOrderDetails.payment_id}</p>
              </div>
              <button onClick={() => setViewingOrderDetails(null)} className="w-10 h-10 bg-white/20 hover:bg-white/30 rounded-full flex items-center justify-center text-xl transition-colors">
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Order Date & Status */}
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-gray-50 p-4 rounded-xl">
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Order Date</p>
                  <p className="text-lg font-black text-gray-900">{new Date(viewingOrderDetails.created_at).toLocaleDateString()}</p>
                  <p className="text-xs text-gray-500 mt-1">{new Date(viewingOrderDetails.created_at).toLocaleTimeString()}</p>
                </div>
                <div className="bg-gray-50 p-4 rounded-xl">
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Status</p>
                  <div className="flex items-center gap-2">
                    {viewingOrderDetails.status === 'paid' ? (
                      <>
                        <span className="w-3 h-3 bg-emerald-500 rounded-full"></span>
                        <span className="font-black text-emerald-600">Paid</span>
                      </>
                    ) : (
                      <>
                        <span className="w-3 h-3 bg-red-500 rounded-full"></span>
                        <span className="font-black text-red-600">Failed</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Buyer Info */}
              {(() => {
                const user = Array.isArray(viewingOrderDetails.user) ? viewingOrderDetails.user[0] : viewingOrderDetails.user;
                return (
                  <div className="bg-blue-50 p-4 rounded-xl border border-blue-100">
                    <p className="text-xs font-bold text-blue-600 uppercase tracking-wider mb-3 flex items-center gap-2"><i className="fas fa-user"></i> Buyer</p>
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 bg-blue-200 rounded-full flex items-center justify-center text-lg font-black text-[#2874f0]">{user?.name?.charAt(0)?.toUpperCase()}</div>
                      <div>
                        <p className="font-bold text-gray-900">{user?.name || 'N/A'}</p>
                        <p className="text-xs text-gray-600">{user?.email || 'N/A'}</p>
                        <p className="text-xs text-gray-500 mt-1">(+91) {user?.phone || 'N/A'}</p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Seller Info & Earnings Breakdown */}
              {(() => {
                const product = Array.isArray(viewingOrderDetails.product) ? viewingOrderDetails.product[0] : viewingOrderDetails.product;
                const seller = product?.seller;
                if (!seller) return null;
                
                const breakdown = calculateEarningsBreakdown(resolvePaidAmount(viewingOrderDetails, product), feeSettings);
                
                return (
                  <>
                    <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-100">
                      <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider mb-3 flex items-center gap-2"><i className="fas fa-store"></i> Seller</p>
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 bg-emerald-200 rounded-full flex items-center justify-center text-lg font-black text-emerald-700">{seller?.name?.charAt(0)?.toUpperCase()}</div>
                        <div>
                          <p className="font-bold text-gray-900">{seller?.name || 'N/A'}</p>
                          <p className="text-xs text-gray-600">{seller?.email || 'N/A'}</p>
                          {seller?.store_name && <p className="text-xs text-emerald-600 font-bold mt-1">🏪 {seller.store_name}</p>}
                        </div>
                      </div>
                    </div>

                    {/* Earnings Breakdown */}
                    <div className="bg-gradient-to-br from-amber-50 to-orange-50 p-5 rounded-xl border border-amber-200 shadow-sm">
                      <p className="text-xs font-black text-amber-700 uppercase tracking-widest mb-5 flex items-center gap-2"><i className="fas fa-chart-pie"></i> Earnings Breakdown</p>
                      <div className="space-y-3 text-sm">
                        {/* Sale Amount */}
                        <div className="flex justify-between items-center bg-white p-3 rounded-lg border border-amber-100">
                          <div>
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Seller Lists</p>
                            <p className="text-gray-700 font-bold mt-1">Sale Price</p>
                          </div>
                          <span className="text-lg font-black text-amber-600">₹{breakdown.salePrice.toFixed(2)}</span>
                        </div>

                        <div className="space-y-2">
                          {/* Platform Fee */}
                          <div className="flex justify-between items-center">
                            <span className="text-gray-600 font-medium">▸ Platform Fee</span>
                            <span className="text-xs font-bold text-gray-500">({breakdown.percentageBreakdown.platformFee}%)</span>
                          </div>
                          <div className="flex justify-between pl-4">
                            <span className="text-gray-500">Fresh Mart Commission</span>
                            <span className="font-bold text-red-600">-₹{breakdown.platformFee.toFixed(2)}</span>
                          </div>

                          {/* Payment Gateway Fee */}
                          <div className="flex justify-between items-center mt-2">
                            <span className="text-gray-600 font-medium">▸ Gateway Fee</span>
                            <span className="text-xs font-bold text-gray-500">({breakdown.percentageBreakdown.paymentGatewayFee}%)</span>
                          </div>
                          <div className="flex justify-between pl-4">
                            <span className="text-gray-500">Payment Processing</span>
                            <span className="font-bold text-orange-600">-₹{breakdown.paymentGatewayFee.toFixed(2)}</span>
                          </div>

                          {/* Tax Info */}
                          {feeSettings.taxPercentage > 0 && (
                            <>
                              <div className="flex justify-between items-center mt-2">
                                <span className="text-gray-600 font-medium">▸ Tax</span>
                                <span className="text-xs font-bold text-gray-500">({breakdown.percentageBreakdown.tax}%)</span>
                              </div>
                              <div className="flex justify-between pl-4">
                                <span className="text-gray-500">GST/Tax Deduction</span>
                                <span className="font-bold text-red-600">-₹{breakdown.tax.toFixed(2)}</span>
                              </div>
                            </>
                          )}
                        </div>

                        <div className="h-px bg-gradient-to-r from-transparent via-amber-300 to-transparent my-3"></div>

                        {/* Final Earnings */}
                        <div className="flex justify-between items-center bg-gradient-to-r from-emerald-100 to-green-100 p-4 rounded-lg border-2 border-emerald-300 shadow-md">
                          <div>
                            <p className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Seller Gets</p>
                            <p className="text-emerald-900 font-black mt-1 text-lg">Net Earnings</p>
                          </div>
                          <div className="text-right">
                            <span className="text-2xl font-black text-emerald-600">₹{breakdown.netEarnings.toFixed(2)}</span>
                            <p className="text-xs font-bold text-emerald-600 mt-1">({breakdown.percentageBreakdown.netEarnings.toFixed(1)}% of sale)</p>
                          </div>
                        </div>

                        {/* Deductions Summary */}
                        <div className="bg-gray-50 p-3 rounded-lg text-xs">
                          <p className="font-bold text-gray-700 mb-2">💰 Total Deductions:</p>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Platform + Gateway Fees:</span>
                            <span className="font-bold text-red-600">₹{breakdown.totalDeductions.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between mt-1">
                            <span className="text-gray-600">Deduction %:</span>
                            <span className="font-bold text-gray-700">{((breakdown.totalDeductions / breakdown.salePrice) * 100).toFixed(1)}%</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Product Info */}
              {(() => {
                const product = Array.isArray(viewingOrderDetails.product) ? viewingOrderDetails.product[0] : viewingOrderDetails.product;
                return (
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-100">
                    <p className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-3 flex items-center gap-2"><i className="fas fa-box"></i> Product</p>
                    <div className="flex gap-4">
                      {product?.preview_image && <img src={product.preview_image} alt="product" className="w-20 h-20 rounded-lg object-cover border border-gray-200" />}
                      <div className="flex-1">
                        <p className="font-bold text-gray-900">{product?.title || 'N/A'}</p>
                        <p className="text-xs text-gray-600 mt-1">Category: {product?.category || 'N/A'}</p>
                        <p className="text-xs text-gray-600">Price: ₹{resolvePaidAmount(viewingOrderDetails, product)}</p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Payout Status */}
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50 p-4 rounded-xl border border-blue-100">
                <p className="text-xs font-bold text-blue-600 uppercase tracking-wider mb-3">Payout Status</p>
                <div className="flex items-center justify-between">
                  <div>
                    {viewingOrderDetails.payout_status === 'released' ? (
                      <>
                        <p className="font-black text-emerald-600 flex items-center gap-2"><i className="fas fa-check-circle"></i> Released</p>
                        <p className="text-xs text-gray-600 mt-1">Seller Earnings: ₹{(viewingOrderDetails.seller_earnings || 0).toFixed(2)}</p>
                      </>
                    ) : (
                      <>
                        <p className="font-black text-amber-600 flex items-center gap-2"><i className="fas fa-hourglass-end"></i> Pending Release</p>
                        <p className="text-xs text-gray-600 mt-1">Awaiting payment release</p>
                      </>
                    )}
                  </div>
                  {viewingOrderDetails.payout_status !== 'released' && (() => {
                    const product = Array.isArray(viewingOrderDetails.product) ? viewingOrderDetails.product[0] : viewingOrderDetails.product;
                    return (
                      product?.seller_id && (
                        <button 
                          onClick={() => {
                            handleReleaseFunds(viewingOrderDetails);
                          }}
                          disabled={processingPayoutId === viewingOrderDetails.id || viewingOrderDetails.payout_status === 'released'}
                          className="px-4 py-2 bg-[#2874f0] text-white rounded-lg font-black text-xs uppercase hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                        >
                          {processingPayoutId === viewingOrderDetails.id ? (
                            <><i className="fas fa-spinner fa-spin mr-1"></i> Processing...</>
                          ) : (
                            <><i className="fas fa-coins mr-1"></i> Release Payment</>
                          )}
                        </button>
                      )
                    );
                  })()}
                  {viewingOrderDetails.payout_status === 'released' && (
                    <div className="px-4 py-2 bg-emerald-50 text-emerald-600 rounded-lg font-black text-xs uppercase border border-emerald-200">
                      <i className="fas fa-check-circle mr-1"></i> Payment Released ✅
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {invoiceOpen && selectedOrder && selectedUser && (
        <InvoiceModal isOpen={invoiceOpen} onClose={() => setInvoiceOpen(false)} order={selectedOrder} user={selectedUser} />
      )}
    </div>
  );
};
