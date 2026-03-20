import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../../App.tsx';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { calculateEarningsBreakdown, FeeSettings } from '../../lib/earningsCalculator.ts';

export const SellerSales: React.FC = () => {
  const { user } = useContext(AuthContext);
  const [sales, setSales] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [fastPackingMode, setFastPackingMode] = useState<boolean>(() => localStorage.getItem('dm_fast_packing_mode') === '1');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [feeSettings, setFeeSettings] = useState<FeeSettings>({
    platformFeePercentage: 20,
    sellerCommissionPercentage: 80,
    taxPercentage: 0,
    paymentGatewayFeePercentage: 2.36,
  });

  useEffect(() => {
    const fetchSales = async () => {
      if (!user?.id) return;
      
      try {
        // Fetch admin fee settings
        const { data: settingsData } = await robustFetch<any[]>(
          supabase.from('settings').select('key, value')
        );
        
        if (settingsData) {
          const settings = {
            platformFeePercentage: parseFloat(settingsData.find(s => s.key === 'platform_fee_percentage')?.value || '20'),
            sellerCommissionPercentage: parseFloat(settingsData.find(s => s.key === 'seller_commission_percentage')?.value || '80'),
            taxPercentage: parseFloat(settingsData.find(s => s.key === 'tax_percentage')?.value || '0'),
            paymentGatewayFeePercentage: parseFloat(settingsData.find(s => s.key === 'payment_gateway_fee_percentage')?.value || '2.36'),
          };
          setFeeSettings(settings);
        }
        
        // Step 1: Fetch seller's product IDs
        const { data: myProducts } = await robustFetch<any[]>(
            supabase.from('products').select('id').eq('seller_id', user.id)
        );

        if (!myProducts || myProducts.length === 0) {
            setSales([]);
            setLoading(false);
            return;
        }

        const productIds = myProducts.map(p => p.id);

        // Step 2: Fetch successful orders for those products
        const { data: ordersData } = await robustFetch<any[]>(
          supabase.from('orders')
          .select('*, product:products(*), user:users!orders_user_id_fkey(*)')
          .in('product_id', productIds)
          .eq('status', 'paid') 
          .order('created_at', { ascending: false })
        );

        const baseOrders = ordersData || [];

        // Step 3: Resolve released payouts from admin wallet logs
        const { data: releaseLogs } = await robustFetch<any[]>(
          supabase
            .from('admin_wallet_logs')
            .select('id, amount, reason, created_at, seller_id, type')
            .eq('seller_id', user.id)
            .eq('type', 'credit')
            .order('created_at', { ascending: false })
            .limit(1000)
        );

        const releaseMap = new Map<string, number>();
        (releaseLogs || []).forEach((log) => {
          const reason = String(log.reason || '');
          const match = reason.match(/order\s+([a-f0-9-]{8,})/i);
          const orderId = match?.[1];
          if (orderId && !releaseMap.has(orderId)) {
            releaseMap.set(orderId, Number(log.amount || 0));
          }
        });

        const normalizedOrders = baseOrders.map((order) => {
          const releasedAmount = releaseMap.get(order.id);
          if (releasedAmount !== undefined) {
            return {
              ...order,
              payout_status: 'released',
              seller_earnings: releasedAmount,
            };
          }
          return {
            ...order,
            payout_status: order?.payout_status || 'pending',
          };
        });

        const groupedMap = new Map<string, any>();
        normalizedOrders.forEach((order) => {
          const productData = Array.isArray(order.product) ? order.product[0] : order.product;
          const buyerData = Array.isArray(order.user) ? order.user[0] : order.user;
          const key = `${order.payment_id || order.id}::${order.product_id || productData?.id || 'unknown'}::${order.user_id || buyerData?.id || 'nouser'}`;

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

          // A grouped sale is released only when all underlying rows are released.
          if (existing.payout_status === 'released' && order.payout_status !== 'released') {
            existing.payout_status = 'pending';
          }
        });

        setSales(Array.from(groupedMap.values()));
      } catch (err) {
        console.error("Error fetching sales:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchSales();
  }, [user]);

  useEffect(() => {
    localStorage.setItem('dm_fast_packing_mode', fastPackingMode ? '1' : '0');
  }, [fastPackingMode]);

  const toggleDetails = (orderId: string) => {
    setExpandedOrderId(prev => prev === orderId ? null : orderId);
  };

  const resolveEarningsForSale = (sale: any): number => {
    const finalPrice = Number(sale?.final_price || sale?.unit_price || 0);
    const serverEarnings = Number(sale?.seller_earnings || 0);

    if (serverEarnings > 0) return serverEarnings;
    if (finalPrice <= 0) return 0;

    const breakdown = calculateEarningsBreakdown(finalPrice, feeSettings);
    return breakdown.netEarnings;
  };

  const getPrepMinutes = (createdAt: string) => {
    const t = new Date(createdAt || '').getTime();
    if (!Number.isFinite(t) || t <= 0) return 0;
    return Math.max(0, Math.floor((Date.now() - t) / 60000));
  };

  const getPackingPriority = (sale: any) => {
    const age = getPrepMinutes(sale.created_at);
    if (age >= 20) return { label: 'High', tone: 'bg-red-50 text-red-700 border-red-200' };
    if (age >= 10) return { label: 'Medium', tone: 'bg-amber-50 text-amber-700 border-amber-200' };
    return { label: 'Normal', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  };

  const markPacked = async (sale: any) => {
    const ids = Array.isArray(sale?.order_ids) && sale.order_ids.length > 0 ? sale.order_ids : [sale.id];
    setUpdatingOrderId(sale.id);
    try {
      const { error } = await supabase.from('orders').update({ order_status: 'packed' }).in('id', ids);
      if (error) throw error;
      setSales((prev) => prev.map((row) => (row.id === sale.id ? { ...row, order_status: 'packed' } : row)));
      toast.success('Order marked packed');
    } catch (err: any) {
      toast.error(err.message || 'Unable to mark packed');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const totalGroupedSales = sales.length;
  const totalUnitsSold = sales.reduce((sum, s) => sum + Math.max(1, Number(s.quantity || 1)), 0);
  const totalSellerEarnings = sales.reduce((sum, s) => sum + resolveEarningsForSale(s), 0);
  const releasedOrders = sales.filter((s) => s.payout_status === 'released').length;
  const pendingOrders = totalGroupedSales - releasedOrders;
  const releasedEarnings = sales
    .filter((s) => s.payout_status === 'released')
    .reduce((sum, s) => sum + resolveEarningsForSale(s), 0);
  const pendingEarnings = Math.max(0, totalSellerEarnings - releasedEarnings);

  if (loading) return (
    <div className="py-20 flex justify-center">
      <i className="fas fa-circle-notch fa-spin text-3xl text-[#2874f0]"></i>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
        <div>
          <h1 className="text-3xl font-black italic">Sales History</h1>
          <p className="text-sm text-gray-500 font-medium mt-1">Track your product sales and revenue breakdowns.</p>
        </div>
        <div className="flex items-center gap-2 bg-white border border-blue-100 rounded-xl px-3 py-2">
          <label className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-[#2874f0]">
            <input
              type="checkbox"
              checked={fastPackingMode}
              onChange={(e) => setFastPackingMode(e.target.checked)}
              className="w-4 h-4 text-[#2874f0] border-gray-300 rounded"
            />
            Fast Packing Mode
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2 w-full md:w-auto">
          <div className="bg-[#2874f0]/10 text-[#2874f0] px-4 py-2 rounded-xl text-sm font-bold border border-[#2874f0]/20 text-center">
            Orders: {totalGroupedSales}
          </div>
          <div className="bg-indigo-50 text-indigo-700 px-4 py-2 rounded-xl text-sm font-bold border border-indigo-100 text-center">
            Units: {totalUnitsSold}
          </div>
          <div className="bg-emerald-50 text-emerald-700 px-4 py-2 rounded-xl text-sm font-bold border border-emerald-100 text-center">
            Earnings: ₹{totalSellerEarnings.toFixed(2)}
          </div>
          <div className="bg-teal-50 text-teal-700 px-4 py-2 rounded-xl text-sm font-bold border border-teal-100 text-center">
            Released: {releasedOrders} (₹{releasedEarnings.toFixed(2)})
          </div>
          <div className="bg-amber-50 text-amber-700 px-4 py-2 rounded-xl text-sm font-bold border border-amber-100 text-center">
            Pending: {pendingOrders} (₹{pendingEarnings.toFixed(2)})
          </div>
        </div>
      </div>

      <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 overflow-hidden p-2 sm:p-6">
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[600px]">
            <thead className="bg-gray-50 text-[10px] font-black uppercase text-gray-400">
              <tr>
                <th className="px-4 py-3 rounded-tl-xl">Date</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Buyer</th>
                <th className="px-4 py-3 text-right">Your Earnings</th>
                <th className="px-4 py-3 text-center rounded-tr-xl">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sales.map(s => {
                const productData = Array.isArray(s.product) ? s.product[0] : s.product;
                const buyerData = Array.isArray(s.user) ? s.user[0] : s.user;
                
                const finalPrice = Number(s.final_price || s.unit_price || 0);
                // Always try to use server-calculated seller_earnings first
                let earnings = resolveEarningsForSale(s);
                let totalFees = 0;
                
                if (earnings > 0) {
                  // Have server-calculated value
                  totalFees = finalPrice - earnings;
                } else if (finalPrice > 0) {
                  // Recalculate using current fee settings
                  const breakdown = calculateEarningsBreakdown(finalPrice, feeSettings);
                  earnings = breakdown.netEarnings;
                  totalFees = breakdown.platformFee + breakdown.paymentGatewayFee;
                }
                
                const isExpanded = expandedOrderId === s.id;
                const prepMinutes = getPrepMinutes(s.created_at);
                const priority = getPackingPriority(s);
                
                return (
                  <React.Fragment key={s.id}>
                    {/* Main Row */}
                    <tr className={`hover:bg-blue-50/30 transition-colors ${isExpanded ? 'bg-blue-50/10' : ''}`}>
                      <td className="px-4 py-4 text-xs font-bold text-gray-600">
                        {new Date(s.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-4 font-bold text-sm text-[#2874f0]">
                        <div className="flex items-center gap-2">
                          <span>{productData?.title || 'Unknown Product'}</span>
                          <span className="text-[9px] bg-indigo-50 text-indigo-600 border border-indigo-100 px-2 py-0.5 rounded font-black uppercase tracking-widest">
                            Qty {Math.max(1, Number(s.quantity || 1))}
                          </span>
                          <span className={`text-[9px] border px-2 py-0.5 rounded font-black uppercase tracking-widest ${priority.tone}`}>
                            {priority.label}
                          </span>
                        </div>
                        <div className="mt-1 text-[9px] font-black uppercase tracking-wider text-gray-500">Prep timer: {prepMinutes} min</div>
                      </td>
                      <td className="px-4 py-4 text-xs text-gray-600">
                        {buyerData?.name || 'Guest'}
                      </td>
                      <td className="px-4 py-4 text-right font-black text-emerald-600">
                        ₹{earnings.toFixed(2)}
                        <div className="text-[9px] text-gray-400 mt-0.5 font-bold uppercase">
                          {s.payout_status === 'released' ? (
                            <span className="text-emerald-500"><i className="fas fa-check-circle mr-1"></i>Wallet</span>
                          ) : (
                            <span className="text-amber-500"><i className="fas fa-clock mr-1"></i>Pending</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {fastPackingMode && String(s.order_status || 'placed') !== 'packed' && (
                            <button
                              onClick={() => markPacked(s)}
                              disabled={updatingOrderId === s.id}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100 text-[9px] font-black uppercase tracking-wider disabled:opacity-50"
                            >
                              {updatingOrderId === s.id ? '...' : 'Mark Packed'}
                            </button>
                          )}
                          <button 
                            onClick={() => toggleDetails(s.id)}
                            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${isExpanded ? 'bg-[#2874f0] text-white rotate-180' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                          >
                            <i className="fas fa-chevron-down text-xs"></i>
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Expanded Details Row */}
                    {isExpanded && (
                      <tr className="bg-gray-50/50">
                        <td colSpan={5} className="px-6 py-6 border-l-4 border-[#2874f0]">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {/* Order & Buyer Info */}
                            <div className="space-y-3">
                              <h4 className="text-xs font-black uppercase text-gray-400 tracking-wider mb-2">Order Information</h4>
                              <div className="flex justify-between text-sm">
                                <span className="text-gray-500">Order ID:</span>
                                <span className="font-mono text-[11px] font-bold text-gray-700 bg-gray-200 px-2 py-0.5 rounded break-all">{s.id}</span>
                              </div>
                              <div className="flex justify-between text-sm">
                                <span className="text-gray-500">Payment ID:</span>
                                <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded break-all">{s.payment_id || 'N/A'}</span>
                              </div>
                              <div className="flex justify-between text-sm">
                                <span className="text-gray-500">Quantity:</span>
                                <span className="font-bold text-gray-700">{Math.max(1, Number(s.quantity || 1))}</span>
                              </div>
                              <div className="flex justify-between text-sm">
                                <span className="text-gray-500">Exact Time:</span>
                                <span className="font-medium text-gray-700">{new Date(s.created_at).toLocaleTimeString()}</span>
                              </div>
                            </div>

                            {/* Financial Breakdown */}
                            <div className="space-y-3">
                              <h4 className="text-xs font-black uppercase text-gray-400 tracking-wider mb-2 flex items-center gap-2"><i className="fas fa-receipt"></i> Revenue Breakdown</h4>
                              <div className="flex justify-between text-sm bg-white p-3 rounded-lg border border-gray-100">
                                <span className="text-gray-500 font-medium">Amount Paid by Buyer:</span>
                                <span className="font-bold text-gray-700">₹{finalPrice.toFixed(2)}</span>
                              </div>
                              {earnings > 0 ? (
                                <>
                                  {/* Fee Breakdown Section */}
                                  <div className="bg-gradient-to-br from-amber-50 to-orange-50 p-4 rounded-lg border border-amber-100 space-y-2">
                                    <p className="text-[10px] font-black text-amber-700 uppercase tracking-wider mb-3">💰 Fee Breakdown</p>
                                    {feeSettings.taxPercentage > 0 && (
                                      <div className="flex justify-between text-[12px]">
                                        <span className="text-gray-600 font-medium">Tax ({feeSettings.taxPercentage}%)</span>
                                        <span className="font-bold text-red-600">-₹{(finalPrice * feeSettings.taxPercentage / 100).toFixed(2)}</span>
                                      </div>
                                    )}
                                    <div className="flex justify-between text-[12px]">
                                      <span className="text-gray-600 font-medium">Platform Fee ({feeSettings.platformFeePercentage}%)</span>
                                      <span className="font-bold text-amber-600">-₹{(finalPrice * feeSettings.platformFeePercentage / 100).toFixed(2)}</span>
                                    </div>
                                    <div className="flex justify-between text-[12px]">
                                      <span className="text-gray-600 font-medium">Payment Gateway Fee ({feeSettings.paymentGatewayFeePercentage}%)</span>
                                      <span className="font-bold text-indigo-600">-₹{(finalPrice * feeSettings.paymentGatewayFeePercentage / 100).toFixed(2)}</span>
                                    </div>
                                    <div className="pt-2 mt-2 border-t border-amber-200 flex justify-between text-sm">
                                      <span className="font-bold text-gray-800">Total Deductions:</span>
                                      <span className="font-bold text-red-600">-₹{totalFees.toFixed(2)}</span>
                                    </div>
                                  </div>
                                </>
                              ) : (
                                <div className="text-xs text-amber-600 px-3 py-2 bg-amber-50 rounded border border-amber-200">
                                  <i className="fas fa-exclamation-circle mr-1"></i>
                                  Admin hasn't processed this order yet
                                </div>
                              )}
                              <div className="pt-2 mt-2 border-t border-gray-300 flex justify-between text-sm bg-gradient-to-r from-emerald-50 to-green-50 p-3 rounded-lg border border-emerald-200">
                                <span className="font-bold text-gray-800">Your Net Earnings:</span>
                                <span className="font-black text-emerald-600 text-base">₹{earnings.toFixed(2)}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                )
              })}
              {sales.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center">
                    <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-gray-100 text-gray-400 mb-4 text-2xl">
                      <i className="fas fa-chart-line"></i>
                    </div>
                    <p className="text-gray-500 font-medium">No sales yet.</p>
                    <p className="text-xs text-gray-400 mt-1">Keep promoting your products to get your first sale!</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
