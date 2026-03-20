import React, { useContext, useEffect, useMemo, useState } from 'react';
import { AuthContext } from '../App.tsx';
import { supabase } from '../lib/supabase.ts';
import { toast } from 'react-hot-toast';

const STATUS_STEPS = ['assigned', 'out_for_delivery', 'delivered'] as const;

type DeliveryOrder = {
  id: string;
  created_at: string;
  payment_id: string;
  order_status?: string;
  tracking_id?: string;
  delivery_boy_name?: string;
  delivery_boy_phone?: string;
  shipping_address?: any;
  product?: any;
};

export const DeliveryHub: React.FC = () => {
  const { user } = useContext(AuthContext);
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [isRiderOnline, setIsRiderOnline] = useState<boolean>(() => localStorage.getItem('dm_rider_online') !== '0');

  const getOrderAgeMinutes = (createdAt: string) => {
    const t = new Date(createdAt || '').getTime();
    if (!Number.isFinite(t) || t <= 0) return 0;
    return Math.max(0, Math.floor((Date.now() - t) / 60000));
  };

  const getSlaStatus = (order: DeliveryOrder) => {
    const status = String(order.order_status || 'assigned');
    if (status === 'delivered') return { label: 'Done', tone: 'bg-emerald-100 text-emerald-700' };
    const ageMinutes = getOrderAgeMinutes(order.created_at);
    if (ageMinutes >= 90) return { label: 'SLA Risk', tone: 'bg-red-100 text-red-700' };
    if (ageMinutes >= 45) return { label: 'Watch', tone: 'bg-amber-100 text-amber-700' };
    return { label: 'On Time', tone: 'bg-blue-100 text-blue-700' };
  };

  const getPriorityScore = (order: DeliveryOrder) => {
    const status = String(order.order_status || 'assigned');
    const statusWeight = status === 'out_for_delivery' ? 60 : status === 'assigned' ? 30 : 0;
    const ageWeight = Math.min(120, getOrderAgeMinutes(order.created_at));
    return statusWeight + ageWeight;
  };

  const fetchOrders = async () => {
    if (!user?.id) {
      setLoading(false);
      setLoadError('Session not ready. Please login again.');
      return;
    }

    setLoading(true);
    setLoadError(null);

    const timeout = new Promise<{ timeout: true }>((resolve) => {
      setTimeout(() => resolve({ timeout: true }), 12000);
    });

    try {
      let query = supabase
        .from('orders')
        .select('id,created_at,payment_id,order_status,tracking_id,delivery_boy_name,delivery_boy_phone,shipping_address,product:products(id,title,preview_image)')
        .eq('status', 'paid')
        .order('created_at', { ascending: false })
        .limit(120);

      if (user.role !== 'admin') {
        query = query.eq('delivery_boy_id', user.id);
      }

      const result = await Promise.race([query, timeout]);
      if ((result as any)?.timeout) {
        throw new Error('Delivery dashboard request timed out.');
      }

      const { data, error } = result as any;
      if (error) throw error;
      setOrders((data || []) as DeliveryOrder[]);
      setLastSyncedAt(new Date().toLocaleTimeString());
    } catch (err: any) {
      console.error(err);
      const message = err?.message || 'Unable to load assigned deliveries';
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    fetchOrders();

    const interval = window.setInterval(() => {
      fetchOrders();
    }, 30000);

    return () => window.clearInterval(interval);
  }, [user?.id]);

  useEffect(() => {
    localStorage.setItem('dm_rider_online', isRiderOnline ? '1' : '0');
  }, [isRiderOnline]);

  const assignedCount = orders.filter((o) => (o.order_status || 'assigned') === 'assigned').length;
  const outForDeliveryCount = orders.filter((o) => o.order_status === 'out_for_delivery').length;
  const deliveredCount = orders.filter((o) => o.order_status === 'delivered').length;
  const fastDeliveredCount = orders.filter((o) => o.order_status === 'delivered' && getOrderAgeMinutes(o.created_at) <= 35).length;
  const incentivePoints = fastDeliveredCount * 15;
  const prioritizedOrders = [...orders].sort((a, b) => getPriorityScore(b) - getPriorityScore(a));
  const pincodeClusterMap = useMemo(() => {
    return prioritizedOrders.reduce<Record<string, number>>((acc, order) => {
      const pincode = String(order.shipping_address?.pincode || '').trim();
      if (!pincode) return acc;
      acc[pincode] = (acc[pincode] || 0) + 1;
      return acc;
    }, {});
  }, [prioritizedOrders]);

  const topClusters = useMemo(() => {
    return Object.entries(pincodeClusterMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
  }, [pincodeClusterMap]);

  const moveStatus = async (order: DeliveryOrder) => {
    const current = order.order_status || 'assigned';
    const idx = STATUS_STEPS.indexOf(current as any);
    if (idx < 0 || idx >= STATUS_STEPS.length - 1) return;
    const next = STATUS_STEPS[idx + 1];

    setSavingOrderId(order.id);
    try {
      const payload: any = {
        order_status: next,
      };
      if (next === 'delivered') payload.delivered_at = new Date().toISOString();

      const { error } = await supabase.from('orders').update(payload).eq('id', order.id);
      if (error) throw error;

      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, ...payload } : o)));
      toast.success(next === 'delivered' ? 'Order marked delivered' : 'Status updated');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update delivery status');
    } finally {
      setSavingOrderId(null);
    }
  };

  const getOpenStreetMapLink = (address: any) => {
    const q = [
      address?.address_line_1 || '',
      address?.address_line_2 || '',
      address?.city || '',
      address?.state || '',
      address?.pincode || '',
      'India'
    ].filter(Boolean).join(', ');

    if (!q) return '';
    return `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <i className="fas fa-circle-notch fa-spin text-3xl text-[#2874f0]"></i>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div className="bg-white border border-red-100 rounded-2xl p-6 text-center">
          <p className="text-sm font-black text-red-600 uppercase tracking-wider">Delivery panel error</p>
          <p className="text-xs text-gray-600 font-semibold mt-2">{loadError}</p>
          <button
            onClick={fetchOrders}
            className="mt-4 px-4 py-2 rounded-xl bg-[#2874f0] text-white text-[11px] font-black uppercase"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="mb-6">
        <h1 className="text-3xl font-black text-gray-900">Delivery Dashboard</h1>
        <p className="text-xs text-gray-500 font-bold uppercase tracking-widest mt-2">Assigned physical orders and live status updates</p>
        <div className="mt-3">
          <button
            onClick={() => setIsRiderOnline((prev) => !prev)}
            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider border ${isRiderOnline ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-600 border-gray-200'}`}
          >
            {isRiderOnline ? 'Online - accepting orders' : 'Offline - paused'}
          </button>
        </div>
      </div>

      <div className="mb-6 rounded-2xl bg-gradient-to-r from-emerald-500 to-green-500 text-white px-4 py-4 shadow-md">
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-black uppercase tracking-wider">
          <span>Quick Delivery Ops</span>
          <span>Assigned: {assignedCount}</span>
          <span>Out: {outForDeliveryCount}</span>
          <span>Delivered: {deliveredCount}</span>
          <span>Fast Deliveries: {fastDeliveredCount}</span>
          <span>Bonus Points: {incentivePoints}</span>
          <span>Last Sync: {lastSyncedAt || '...'} </span>
        </div>
      </div>

      {!isRiderOnline && (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-[11px] font-black uppercase tracking-widest text-amber-700">You are offline. Switch online to process queued deliveries.</p>
        </div>
      )}

      {topClusters.length > 0 && (
        <div className="mb-6 rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[11px] font-black text-[#2874f0] uppercase tracking-widest">Route Batching by Pincode</p>
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Clustered drops: {Object.values(pincodeClusterMap).reduce((a, b) => a + b, 0)}</p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {topClusters.map(([pincode, count]) => (
              <div key={pincode} className="rounded-xl border border-blue-100 bg-white p-3">
                <p className="text-[10px] font-black uppercase tracking-wider text-gray-500">Pincode</p>
                <p className="text-base font-black text-gray-900 mt-1">{pincode}</p>
                <p className="text-[10px] font-black uppercase tracking-widest text-[#2874f0] mt-2">{count} nearby orders</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {orders.length === 0 ? (
        <div className="bg-white border border-gray-100 rounded-2xl p-10 text-center">
          <p className="text-sm text-gray-500 font-bold">No assigned deliveries found.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {prioritizedOrders.map((order) => {
            const product = Array.isArray(order.product) ? order.product[0] : order.product;
            const address = order.shipping_address || {};
            const current = order.order_status || 'assigned';
            const done = current === 'delivered';
            const sla = getSlaStatus(order);
            const orderAge = getOrderAgeMinutes(order.created_at);
            const pincode = String(address.pincode || '').trim();
            const clusterSize = pincode ? Number(pincodeClusterMap[pincode] || 0) : 0;
            const openStreetMapLink = getOpenStreetMapLink(address);

            return (
              <div key={order.id} className="bg-white border border-gray-100 rounded-2xl p-4 md:p-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    {product?.preview_image ? (
                      <img src={product.preview_image} alt={product?.title || 'product'} className="w-14 h-14 rounded-xl object-cover border border-gray-100" />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-gray-100"></div>
                    )}
                    <div className="min-w-0">
                      <p className="font-black text-sm truncate">{product?.title || 'Product'}</p>
                      <p className="text-[10px] text-gray-500 font-mono truncate">Order: {order.id}</p>
                      <p className="text-[10px] text-gray-500 font-mono truncate">Tracking: {order.tracking_id || 'N/A'}</p>
                      <p className="text-[10px] text-gray-500 font-black uppercase tracking-wider">Age: {orderAge} min</p>
                      {clusterSize > 1 && (
                        <p className="text-[10px] text-[#2874f0] font-black uppercase tracking-wider">Batchable with {clusterSize - 1} nearby drops</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-black uppercase px-3 py-1 rounded-full ${sla.tone}`}>
                      {sla.label}
                    </span>
                    <span className={`text-[10px] font-black uppercase px-3 py-1 rounded-full ${done ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>
                      {current.replaceAll('_', ' ')}
                    </span>
                    <button
                      onClick={() => moveStatus(order)}
                      disabled={!isRiderOnline || done || savingOrderId === order.id}
                      className="px-4 py-2 rounded-xl bg-[#2874f0] text-white text-[11px] font-black uppercase disabled:opacity-40"
                    >
                      {savingOrderId === order.id ? 'Updating...' : done ? 'Completed' : 'Move Next'}
                    </button>
                    {openStreetMapLink && (
                      <a
                        href={openStreetMapLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-white text-[#2874f0] border border-blue-100 text-[11px] font-black uppercase"
                      >
                        Navigate (OSM)
                      </a>
                    )}
                  </div>
                </div>

                <div className="mt-4 text-xs text-gray-700 bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <p className="font-bold">Deliver To</p>
                  <p>{address.full_name || '-'} | {address.phone || '-'}</p>
                  <p>{address.address_line_1 || '-'} {address.address_line_2 || ''}</p>
                  <p>{address.city || '-'}, {address.state || '-'} - {address.pincode || '-'}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
