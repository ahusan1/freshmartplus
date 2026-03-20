import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const AdminDashboard: React.FC = () => {
  const [stats, setStats] = useState({
    totalRevenue: 0,
    gmv: 0,
    ordersCount: 0,
    usersCount: 0,
    productsCount: 0,
    deliveredCount: 0,
    activeDeliveries: 0,
    conversionRate: 0,
    avgDeliveryMinutes: 0,
    substitutionOrders: 0,
    autoSubstitutions: 0,
    manualSubstitutions: 0,
  });
  const [loading, setLoading] = useState(true);
  const [setupError, setSetupError] = useState(false);
  const [exporting, setExporting] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      const [ordersResponse, usersResponse, productsResponse, settingsResponse] = await Promise.all([
        supabase.from('orders').select('id,payment_id,created_at,delivered_at,final_price, unit_price, order_status, delivery_notes, product:products(price,original_price)'),
        supabase.from('users').select('*', { count: 'exact' }),
        supabase.from('products').select('*', { count: 'exact' }),
        supabase.from('settings').select('key').limit(1)
      ]);

      if (settingsResponse.error && settingsResponse.error.message.includes('not found')) {
        setSetupError(true);
      }

      const totalRevenue = (ordersResponse.data || []).reduce((acc, order: any) => {
        const product = Array.isArray(order.product) ? order.product[0] : order.product;
        return acc + (order.final_price ?? order.unit_price ?? product?.price ?? 0);
      }, 0);
      const gmv = (ordersResponse.data || []).reduce((acc, order: any) => {
        const product = Array.isArray(order.product) ? order.product[0] : order.product;
        return acc + (order.unit_price ?? product?.original_price ?? product?.price ?? order.final_price ?? 0);
      }, 0);
      const deliveredCount = (ordersResponse.data || []).filter((order: any) => order.order_status === 'delivered').length;
      const activeDeliveries = (ordersResponse.data || []).filter((order: any) => ['assigned', 'out_for_delivery'].includes(String(order.order_status || ''))).length;
      const deliveredOrders = (ordersResponse.data || []).filter((order: any) => order.order_status === 'delivered' && order.delivered_at && order.created_at);
      const avgDeliveryMinutes = deliveredOrders.length > 0
        ? deliveredOrders.reduce((sum: number, order: any) => {
            const created = new Date(order.created_at).getTime();
            const delivered = new Date(order.delivered_at).getTime();
            if (!Number.isFinite(created) || !Number.isFinite(delivered) || delivered <= created) return sum;
            return sum + Math.floor((delivered - created) / 60000);
          }, 0) / deliveredOrders.length
        : 0;
      const usersCount = usersResponse.count || 0;
      const conversionRate = usersCount > 0 ? (ordersResponse.data?.length || 0) / usersCount * 100 : 0;

      const groupedByPayment = new Map<string, any>();
      (ordersResponse.data || []).forEach((order: any) => {
        const key = String(order.payment_id || order.id);
        if (!groupedByPayment.has(key)) groupedByPayment.set(key, order);
      });

      let substitutionOrders = 0;
      let autoSubstitutions = 0;
      let manualSubstitutions = 0;

      groupedByPayment.forEach((order: any) => {
        const notes = String(order.delivery_notes || '');
        const autoMatch = notes.match(/sub_auto=(\d+)/i);
        const manualMatch = notes.match(/sub_manual=(\d+)/i);
        const autoCount = Number(autoMatch?.[1] || 0);
        const manualCount = Number(manualMatch?.[1] || 0);

        if (autoCount > 0 || manualCount > 0) {
          substitutionOrders += 1;
          autoSubstitutions += autoCount;
          manualSubstitutions += manualCount;
        }
      });

      setStats({
        totalRevenue: totalRevenue,
        gmv,
        ordersCount: ordersResponse.data?.length || 0,
        usersCount,
        productsCount: productsResponse.count || 0,
        deliveredCount,
        activeDeliveries,
        conversionRate,
        avgDeliveryMinutes,
        substitutionOrders,
        autoSubstitutions,
        manualSubstitutions,
      });
    } catch (err) {
      console.error("Dashboard fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();

    const channel = supabase
      .channel('admin-dashboard-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, fetchStats)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, fetchStats)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, fetchStats)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchStats]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, created_at, status, order_status, payment_id, final_price, unit_price, coupon_code, product:products(title), user:users!orders_user_id_fkey(email, name)')
        .order('created_at', { ascending: false });
      if (error) throw error;
      const rows = (data || []).map((o: any) => [
        o.id,
        new Date(o.created_at).toLocaleString(),
        o.status,
        o.order_status,
        o.payment_id || '',
        o.final_price ?? o.unit_price ?? '',
        o.coupon_code || '',
        (Array.isArray(o.product) ? o.product[0] : o.product)?.title || '',
        (Array.isArray(o.user) ? o.user[0] : o.user)?.email || '',
        (Array.isArray(o.user) ? o.user[0] : o.user)?.name || ''
      ]);
      const header = ['Order ID','Date','Status','Order Status','Payment ID','Amount','Coupon','Product','User Email','User Name'];
      const csv = [header, ...rows].map(r => r.map((v: any) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fresh-mart-orders-${new Date().toISOString().slice(0,10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Orders exported successfully');
    } catch (err: any) {
      toast.error('Export failed: ' + (err.message || 'Unknown error'));
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <div className="flex justify-center py-32"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 pb-20">
      
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8 md:mb-10 mt-4 md:mt-8">
        <div>
          <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight italic">Control Center</h1>
          <div className="flex items-center gap-2 mt-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-green-500"></span>
            </span>
            <p className="text-[10px] md:text-xs text-gray-500 font-bold uppercase tracking-widest">
              Live System Status: Operational
            </p>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <button onClick={handleExport} disabled={exporting} className="bg-white hover:bg-gray-50 px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-black text-gray-600 uppercase tracking-widest transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50">
             {exporting ? <i className="fas fa-circle-notch fa-spin"></i> : <i className="fas fa-download"></i>} Export Data
          </button>
        </div>
      </div>

      <div className="mb-8 rounded-2xl bg-gradient-to-r from-[#2874f0] to-[#145fe2] text-white px-4 md:px-6 py-4 flex flex-wrap items-center gap-3 md:gap-4 shadow-md">
        <span className="text-[10px] font-black uppercase tracking-[0.16em]">Quick Commerce Operations</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Orders: {stats.ordersCount}</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">GMV: ₹{Math.round(stats.gmv).toLocaleString('en-IN')}</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Delivered: {stats.deliveredCount}</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Active delivery: {stats.activeDeliveries}</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Conversion: {stats.conversionRate.toFixed(1)}%</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Avg delivery: {Math.round(stats.avgDeliveryMinutes)} min</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Fulfillment: {stats.ordersCount > 0 ? Math.round((stats.deliveredCount / stats.ordersCount) * 100) : 0}%</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Sub Orders: {stats.substitutionOrders}</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Auto Subs: {stats.autoSubstitutions}</span>
        <span className="text-[10px] font-bold uppercase tracking-wider">Manual Subs: {stats.manualSubstitutions}</span>
      </div>

      {/* Error Alert */}
      {setupError && (
        <div className="mb-10 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 p-6 md:p-8 rounded-[2rem] flex flex-col md:flex-row items-center gap-6 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500 opacity-10 blur-3xl rounded-full"></div>
          <div className="w-14 h-14 bg-white text-amber-600 rounded-2xl flex items-center justify-center shrink-0 shadow-sm text-xl border border-amber-100 z-10">
            <i className="fas fa-exclamation-triangle animate-pulse"></i>
          </div>
          <div className="flex-grow text-center md:text-left z-10">
            <h4 className="font-black text-lg md:text-xl text-gray-900 tracking-tight mb-1">Database Sync Required</h4>
            <p className="text-xs md:text-sm text-amber-800/80 font-medium">Core system tables are missing. Initializing the database is required to unlock full features.</p>
          </div>
          <Link to="/admin/settings" className="w-full md:w-auto bg-amber-600 text-white px-8 py-3.5 rounded-xl font-black text-xs uppercase tracking-widest hover:bg-amber-700 transition-all shadow-md z-10 text-center">
            Initialize DB
          </Link>
        </div>
      )}

      {/* Top Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6 mb-12">
        
        {/* Highlighted Revenue Card */}
        <div className="bg-gradient-to-br from-[#2874f0] to-[#1a5abf] p-6 md:p-8 rounded-[2rem] shadow-xl shadow-blue-500/20 flex flex-col justify-between relative overflow-hidden group">
          <div className="absolute -right-6 -top-6 text-white opacity-10 text-9xl group-hover:scale-110 transition-transform duration-500">
             <i className="fas fa-chart-line"></i>
          </div>
          <div className="w-12 h-12 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white text-lg mb-6 shadow-inner z-10">
            <i className="fas fa-indian-rupee-sign"></i>
          </div>
          <div className="z-10">
            <p className="text-blue-100 font-black uppercase text-[10px] tracking-[0.2em] mb-1">Net Revenue</p>
            <h3 className="text-3xl md:text-4xl font-black text-white tracking-tighter">
              ₹{stats.totalRevenue.toLocaleString('en-IN')}
            </h3>
          </div>
        </div>

        {/* Standard Metric Cards */}
        {[
          { label: 'Total Orders', val: stats.ordersCount, icon: 'fa-receipt', color: 'text-emerald-500', bg: 'bg-emerald-50' },
          { label: 'Registered Users', val: stats.usersCount, icon: 'fa-users', color: 'text-indigo-500', bg: 'bg-indigo-50' },
          { label: 'Live Products', val: stats.productsCount, icon: 'fa-box-open', color: 'text-purple-500', bg: 'bg-purple-50' }
        ].map((stat, i) => (
          <div key={i} className="bg-white p-6 md:p-8 rounded-[2rem] border border-gray-100 shadow-sm hover:shadow-xl hover:border-gray-200 transition-all duration-300 flex flex-col justify-between group">
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg mb-6 ${stat.bg} ${stat.color} transition-transform group-hover:scale-110`}>
              <i className={`fas ${stat.icon}`}></i>
            </div>
            <div>
              <p className="text-gray-400 font-black uppercase text-[10px] tracking-[0.2em] mb-1">{stat.label}</p>
              <h3 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tighter">{stat.val}</h3>
            </div>
          </div>
        ))}
      </div>

      {/* Main Modules Section */}
      <div className="bg-white rounded-[2rem] md:rounded-[3rem] p-6 md:p-10 border border-gray-100 shadow-sm relative overflow-hidden">
        {/* Subtle Background Accent */}
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#2874f0] to-transparent opacity-20"></div>

        <div className="flex items-center justify-between mb-8 px-2">
           <h3 className="text-lg md:text-xl font-black text-gray-900 flex items-center gap-3 uppercase tracking-tight">
             <i className="fas fa-grid-2 text-[#2874f0]"></i>
             Operations Hub
           </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5">
          {[
            { to: '/admin/products', title: 'Inventory Vault', desc: 'Manage Physical Catalog', icon: 'fa-layer-group', color: 'text-blue-600', iconBg: 'bg-blue-50' },
            { to: '/admin/orders', title: 'Sales Ledger', desc: 'View Transactions', icon: 'fa-file-invoice-dollar', color: 'text-emerald-600', iconBg: 'bg-emerald-50' },
            { to: '/admin/users', title: 'Customer Base', desc: 'Manage Users & Access', icon: 'fa-users-gear', color: 'text-indigo-600', iconBg: 'bg-indigo-50' },
            { to: '/admin/delivery-partners', title: 'Delivery Partners', desc: 'Manage Delivery Boys', icon: 'fa-truck', color: 'text-amber-600', iconBg: 'bg-amber-50' },
            { to: '/admin/coupons', title: 'Marketing', desc: 'Promo Codes & Offers', icon: 'fa-ticket-alt', color: 'text-pink-600', iconBg: 'bg-pink-50' },
            { to: '/admin/support', title: 'Live Support', desc: 'Resolve User Issues', icon: 'fa-headset', color: 'text-orange-600', iconBg: 'bg-orange-50' },
            { to: '/admin/settings', title: 'Store Config', desc: 'Payments & Layouts', icon: 'fa-sliders', color: 'text-slate-700', iconBg: 'bg-slate-100' }
          ].map((item, i) => (
            <Link 
              key={i} 
              to={item.to} 
              className="p-6 bg-gray-50 border border-transparent rounded-[2rem] hover:bg-white hover:border-blue-100 hover:shadow-[0_8px_30px_rgb(40,116,240,0.08)] transition-all duration-300 group flex items-start gap-5"
            >
              <div className={`w-14 h-14 ${item.iconBg} ${item.color} rounded-2xl flex items-center justify-center shrink-0 shadow-sm group-hover:rotate-6 transition-transform`}>
                <i className={`fas ${item.icon} text-xl`}></i>
              </div>
              <div className="flex flex-col pt-1">
                <h4 className="font-black text-base text-gray-900 mb-1 group-hover:text-[#2874f0] transition-colors">{item.title}</h4>
                <p className="text-gray-500 text-[10px] md:text-[11px] font-bold uppercase tracking-widest">{item.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>

    </div>
  );
};
