import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const AdminSellerSales: React.FC = () => {
  const { sellerId } = useParams();
  const navigate = useNavigate();
  const [seller, setSeller] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortBy, setSortBy] = useState('latest');
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  const [stats, setStats] = useState({ total: 0, pending: 0, completed: 0, revenue: 0, commission: 0 });

  useEffect(() => {
    if (sellerId) fetchData();
  }, [sellerId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [sellerRes, ordersRes] = await Promise.all([
        robustFetch(supabase.from('users').select('*').eq('id', sellerId).single()),
        robustFetch(supabase.from('orders').select('*').eq('seller_id', sellerId).order('created_at', {ascending: false}))
      ]);
      setSeller(sellerRes.data);
      setOrders(ordersRes.data || []);

      const ordersData = (ordersRes.data || []) as any[];
      const revenue = ordersData.reduce((sum: number, o: any) => sum + (o.total_amount || 0), 0);
      const commission = revenue * 0.1;
      
      setStats({
        total: ordersData.length,
        pending: ordersData.filter((o: any) => o.status === 'pending').length,
        completed: ordersData.filter((o: any) => o.status === 'completed').length,
        revenue: revenue,
        commission: commission
      });
    } catch (err) {
      toast.error('Failed to load data');
      navigate('/admin/sellers');
    }
    setLoading(false);
  };

  const updateOrderStatus = async (orderId: string, newStatus: string) => {
    try {
      const { error } = await supabase.from('orders').update({ status: newStatus }).eq('id', orderId);
      if (error) throw error;
      toast.success(`Order status updated to ${newStatus}`);
      fetchData();
      setSelectedOrder(null);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const getFilteredOrders = () => {
    let filtered = orders;
    if (filterStatus !== 'all') filtered = filtered.filter(o => o.status === filterStatus);
    if (dateRange.from) filtered = filtered.filter(o => new Date(o.created_at) >= new Date(dateRange.from));
    if (dateRange.to) filtered = filtered.filter(o => new Date(o.created_at) <= new Date(dateRange.to));
    
    if (sortBy === 'latest') return filtered.reverse();
    if (sortBy === 'amount-high') return filtered.sort((a: any, b: any) => (b.total_amount || 0) - (a.total_amount || 0));
    if (sortBy === 'amount-low') return filtered.sort((a: any, b: any) => (a.total_amount || 0) - (b.total_amount || 0));
    return filtered;
  };

  const filteredOrders = getFilteredOrders();
  const statusColors: any = {
    pending: 'bg-yellow-100 text-yellow-700',
    processing: 'bg-blue-100 text-blue-700',
    completed: 'bg-emerald-100 text-emerald-700',
    cancelled: 'bg-red-100 text-red-700',
  };

  if (loading) return <div className="py-32 flex justify-center"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
        <div>
          <h1 className="text-3xl font-black text-gray-900"><i className="fas fa-shopping-cart mr-2"></i>Sales & Orders</h1>
          <p className="text-gray-500 mt-1">{seller?.store_name}</p>
        </div>
        <button onClick={() => navigate(-1)} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg font-black text-[10px] uppercase hover:bg-gray-200">
          <i className="fas fa-arrow-left mr-2"></i>Back
        </button>
      </div>

      {/* Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl border border-blue-200 p-4">
          <i className="fas fa-list text-2xl text-blue-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Total Orders</p>
          <p className="text-3xl font-black text-blue-700">{stats.total}</p>
        </div>
        <div className="bg-gradient-to-br from-yellow-50 to-yellow-100 rounded-xl border border-yellow-200 p-4">
          <i className="fas fa-hourglass-half text-2xl text-yellow-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Pending</p>
          <p className="text-3xl font-black text-yellow-700">{stats.pending}</p>
        </div>
        <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 rounded-xl border border-emerald-200 p-4">
          <i className="fas fa-check-circle text-2xl text-emerald-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Completed</p>
          <p className="text-3xl font-black text-emerald-700">{stats.completed}</p>
        </div>
        <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-xl border border-purple-200 p-4">
          <i className="fas fa-indian-rupee-sign text-2xl text-purple-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Total Revenue</p>
          <p className="text-2xl font-black text-purple-700">₹{stats.revenue.toLocaleString()}</p>
        </div>
        <div className="bg-gradient-to-br from-orange-50 to-orange-100 rounded-xl border border-orange-200 p-4">
          <i className="fas fa-percent text-2xl text-orange-600 mb-2"></i>
          <p className="text-sm text-gray-600 mb-1">Commission</p>
          <p className="text-2xl font-black text-orange-700">₹{stats.commission.toLocaleString()}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">Filter By Status</label>
            <select 
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            >
              <option value="all">All Orders</option>
              <option value="pending">Pending</option>
              <option value="processing">Processing</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">Sort By</label>
            <select 
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            >
              <option value="latest">Latest First</option>
              <option value="amount-high">Highest Amount</option>
              <option value="amount-low">Lowest Amount</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">From Date</label>
            <input 
              type="date"
              value={dateRange.from}
              onChange={e => setDateRange({...dateRange, from: e.target.value})}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            />
          </div>
          <div>
            <label className="block text-xs font-black text-gray-600 uppercase mb-2">To Date</label>
            <input 
              type="date"
              value={dateRange.to}
              onChange={e => setDateRange({...dateRange, to: e.target.value})}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
            />
          </div>
        </div>
      </div>

      {/* Orders List */}
      <div className="space-y-4">
        {filteredOrders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
            <i className="fas fa-box-open text-4xl text-gray-300 mb-3 block"></i>
            <p className="text-gray-400 font-medium">No orders found</p>
          </div>
        ) : (
          filteredOrders.map((order) => (
            <div key={order.id} className="bg-white rounded-2xl border border-gray-200 p-6 hover:shadow-lg transition cursor-pointer" onClick={() => setSelectedOrder(order)}>
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="text-lg font-black text-gray-900">Order #{order.id.slice(0, 8).toUpperCase()}</h3>
                    <span className={`text-[8px] font-black px-2 py-1 rounded-full uppercase ${statusColors[order.status] || 'bg-gray-100 text-gray-700'}`}>
                      {order.status}
                    </span>
                  </div>
                  <p className="text-sm text-gray-500">{new Date(order.created_at).toLocaleString()}</p>
                  <div className="mt-3 space-y-1">
                    <p className="text-sm"><span className="font-bold text-gray-600">Customer:</span> {order.customer_name || 'N/A'}</p>
                    <p className="text-sm"><span className="font-bold text-gray-600">Items:</span> {order.items?.length || 0} item(s)</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-black text-[#2874f0]">₹{Number(order.total_amount || 0).toLocaleString()}</p>
                  <p className="text-xs text-gray-500 mt-2">Commission: ₹{(order.total_amount * 0.1).toLocaleString()}</p>
                  {order.tracking_number && <p className="text-xs text-gray-500">Track: {order.tracking_number}</p>}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Order Details Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-96 overflow-y-auto shadow-xl">
            <div className="p-6 border-b border-gray-200 sticky top-0 bg-white flex items-center justify-between">
              <h2 className="text-2xl font-black text-gray-900">Order #{selectedOrder.id.slice(0, 8).toUpperCase()}</h2>
              <button onClick={() => setSelectedOrder(null)} className="text-gray-500 hover:text-gray-700"><i className="fas fa-times text-2xl"></i></button>
            </div>
            <div className="p-6 space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-black text-gray-600 uppercase mb-1">Status</p>
                  <span className={`text-sm font-black px-3 py-1 rounded-full uppercase inline-block ${statusColors[selectedOrder.status]}`}>
                    {selectedOrder.status}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-black text-gray-600 uppercase mb-1">Date</p>
                  <p className="text-sm font-bold">{new Date(selectedOrder.created_at).toLocaleString()}</p>
                </div>
              </div>

              <div>
                <p className="text-xs font-black text-gray-600 uppercase mb-2">Order Items</p>
                <div className="space-y-2">
                  {selectedOrder.items?.map((item: any, idx: number) => (
                    <div key={idx} className="p-3 bg-gray-50 rounded-lg flex justify-between">
                      <div>
                        <p className="font-bold">{item.name}</p>
                        <p className="text-sm text-gray-500">Qty: {item.quantity}</p>
                      </div>
                      <p className="font-black">₹{(item.price * item.quantity).toLocaleString()}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-black text-gray-600 uppercase mb-2">Payment & Commission</p>
                <div className="space-y-2 p-3 bg-blue-50 rounded-lg">
                  <div className="flex justify-between">
                    <span className="font-bold">Subtotal:</span>
                    <span>₹{Number(selectedOrder.total_amount).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-red-600">
                    <span className="font-bold">Commission (10%):</span>
                    <span>-₹{(selectedOrder.total_amount * 0.1).toLocaleString()}</span>
                  </div>
                  <div className="border-t pt-2 flex justify-between font-black">
                    <span>Seller Receives:</span>
                    <span className="text-emerald-600">₹{(selectedOrder.total_amount * 0.9).toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {selectedOrder.status === 'pending' && (
                <div className="flex gap-3">
                  <button onClick={() => updateOrderStatus(selectedOrder.id, 'processing')} className="flex-1 py-3 px-4 bg-blue-500 text-white rounded-lg font-black text-[10px] uppercase hover:bg-blue-600">
                    Start Processing
                  </button>
                  <button onClick={() => updateOrderStatus(selectedOrder.id, 'cancelled')} className="flex-1 py-3 px-4 bg-red-500 text-white rounded-lg font-black text-[10px] uppercase hover:bg-red-600">
                    Cancel Order
                  </button>
                </div>
              )}
              {selectedOrder.status === 'processing' && (
                <button onClick={() => updateOrderStatus(selectedOrder.id, 'completed')} className="w-full py-3 px-4 bg-emerald-500 text-white rounded-lg font-black text-[10px] uppercase hover:bg-emerald-600">
                  Mark Complete
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
