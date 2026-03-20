import React, { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import { supabase } from '../../lib/supabase.ts';
import { AppSetting } from '../../types.ts';

export const AdminSettings: React.FC = () => {
  const [settings, setSettings] = useState<AppSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tempKey, setTempKey] = useState('');
  const [defaultDeliverySlot, setDefaultDeliverySlot] = useState('');
  const [codEnabled, setCodEnabled] = useState(true);
  const [tableError, setTableError] = useState<string | null>(null);

  const [platformFee, setPlatformFee] = useState('20');
  const [minOrderAmount, setMinOrderAmount] = useState('');
  const [taxPercentage, setTaxPercentage] = useState('');
  const [sellerCommission, setSellerCommission] = useState('80');
  const [orderExpiryDays, setOrderExpiryDays] = useState('30');
  const [paymentGatewayFee, setPaymentGatewayFee] = useState('2.36');

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setTableError(null);
    try {
      const { data: setData, error: setError } = await supabase.from('settings').select('*');
      if (setError) { setTableError(setError.message); return; }
      
      const currentSettings = setData || [];
      setSettings(currentSettings);
      
      const rzp = currentSettings.find(s => s.key === 'razorpay_key_id');
      if (rzp) setTempKey(rzp.value);

      const slot = currentSettings.find(s => s.key === 'default_delivery_slot');
      if (slot) setDefaultDeliverySlot(slot.value);

      const cod = currentSettings.find(s => s.key === 'cod_enabled');
      setCodEnabled(cod ? String(cod.value).toLowerCase() !== 'false' : true);

      const pf = currentSettings.find(s => s.key === 'platform_fee_percentage');
      if (pf) setPlatformFee(pf.value);

      const minOrder = currentSettings.find(s => s.key === 'min_order_amount');
      if (minOrder) setMinOrderAmount(minOrder.value);

      const tax = currentSettings.find(s => s.key === 'tax_percentage');
      if (tax) setTaxPercentage(tax.value);

      const sc = currentSettings.find(s => s.key === 'seller_commission_percentage');
      if (sc) setSellerCommission(sc.value);

      const oed = currentSettings.find(s => s.key === 'order_expiry_days');
      if (oed) setOrderExpiryDays(oed.value);

      const pgf = currentSettings.find(s => s.key === 'payment_gateway_fee_percentage');
      if (pgf) setPaymentGatewayFee(pgf.value);

    } catch (err: any) {
      toast.error('Failed to load settings');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (tempKey.trim() !== '') {
        await supabase.from('settings').upsert({ 
          key: 'razorpay_key_id', value: tempKey.trim(), updated_at: new Date().toISOString() 
        }, { onConflict: 'key' });
      }

      await supabase.from('settings').upsert({
        key: 'default_delivery_slot', value: defaultDeliverySlot.trim(), updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

      await supabase.from('settings').upsert({
        key: 'cod_enabled', value: codEnabled ? 'true' : 'false', updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

      await supabase.from('settings').upsert({
        key: 'platform_fee_percentage', value: platformFee.trim(), updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

      if (minOrderAmount.trim()) {
        await supabase.from('settings').upsert({
          key: 'min_order_amount', value: minOrderAmount.trim(), updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
      }

      if (taxPercentage.trim()) {
        await supabase.from('settings').upsert({
          key: 'tax_percentage', value: taxPercentage.trim(), updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
      }

      await supabase.from('settings').upsert({
        key: 'seller_commission_percentage', value: sellerCommission.trim(), updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

      await supabase.from('settings').upsert({
        key: 'order_expiry_days', value: orderExpiryDays.trim(), updated_at: new Date().toISOString()
      }, { onConflict: 'key' });

      await supabase.from('settings').upsert({
        key: 'payment_gateway_fee_percentage', value: paymentGatewayFee.trim(), updated_at: new Date().toISOString()
      }, { onConflict: 'key' });
      
      toast.success('Settings Updated & Saved!');
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };


  if (loading) return <div className="flex justify-center py-20"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;
  if (tableError) return <div className="text-center py-20 text-red-500 font-bold">Database Error: {tableError}</div>;

  return (
    <div className="max-w-5xl mx-auto px-4 pb-20">
      <div className="mb-12">
        <h1 className="text-3xl font-black text-gray-900 tracking-tight italic">Store Settings</h1>
        <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mt-1">Manage payment gateway, fees, and order settings</p>
      </div>

      <div className="bg-white rounded-[3rem] p-8 md:p-14 border border-gray-100 shadow-sm space-y-16">
        
        {/* PAYMENT SETTINGS */}
        <div>
          <h2 className="text-xl font-black flex items-center gap-3 text-gray-900 italic mb-6">
            <i className="fas fa-credit-card text-[#2874f0]"></i> Payment Gateway
          </h2>
          <div className="max-w-2xl">
            <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Razorpay Live Key ID</label>
            <div className="relative">
              <input type="text" value={tempKey} onChange={(e) => setTempKey(e.target.value)} className="w-full px-6 py-4 rounded-2xl border border-gray-200 focus:border-[#2874f0] bg-gray-50 outline-none text-gray-900 font-black text-sm" placeholder="rzp_live_..." />
            </div>
          </div>
        </div>

        {/* PLATFORM FEE & COMMISSION SETTINGS */}
        <div className="pt-10 border-t border-gray-50">
          <h2 className="text-xl font-black flex items-center gap-3 text-gray-900 italic mb-6">
            <i className="fas fa-coins text-amber-500"></i> Platform Fee & Commission
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Platform Fee % (Charged to Seller)</label>
              <div className="relative flex items-end gap-2">
                <input 
                  type="number" 
                  min="0" 
                  max="100"
                  step="0.1"
                  value={platformFee} 
                  onChange={(e) => setPlatformFee(e.target.value)} 
                  className="flex-grow px-6 py-4 rounded-2xl border border-amber-200 focus:border-amber-500 bg-amber-50/30 outline-none text-gray-900 font-black text-sm" 
                  placeholder="20" 
                />
                <span className="text-2xl font-black text-amber-600 pb-4">%</span>
              </div>
              <p className="text-[10px] text-gray-400 font-bold mt-2">This percentage is deducted from each order and goes to the platform (you). Example: 20% platform fee means seller gets 80%.</p>
            </div>

            <div>
              <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Seller Commission % (Seller Earnings)</label>
              <div className="relative flex items-end gap-2">
                <input 
                  type="number" 
                  min="0" 
                  max="100"
                  step="0.1"
                  value={sellerCommission} 
                  onChange={(e) => setSellerCommission(e.target.value)} 
                  className="flex-grow px-6 py-4 rounded-2xl border border-emerald-200 focus:border-emerald-500 bg-emerald-50/30 outline-none text-gray-900 font-black text-sm" 
                  placeholder="80" 
                />
                <span className="text-2xl font-black text-emerald-600 pb-4">%</span>
              </div>
              <p className="text-[10px] text-gray-400 font-bold mt-2">This is what the seller keeps from each sale. Should be = 100 - Platform Fee %</p>
            </div>
          </div>

          {/* Commission Breakdown */}
          <div className="mt-6 p-6 bg-gradient-to-r from-amber-50 to-emerald-50 rounded-2xl border border-amber-100">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-3">Commission Breakdown Example (₹100 order):</p>
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-white rounded-xl p-3 shadow-sm border border-gray-100">
                <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest">Order Amount</p>
                <p className="text-xl font-black text-gray-900 mt-1">₹100</p>
              </div>
              <div className="bg-emerald-100/40 rounded-xl p-3 shadow-sm border border-emerald-200">
                <p className="text-[10px] text-emerald-700 font-bold uppercase tracking-widest">Seller Gets</p>
                <p className="text-xl font-black text-emerald-700 mt-1">₹{(100 * parseInt(sellerCommission) / 100).toFixed(1)}</p>
              </div>
              <div className="bg-amber-100/40 rounded-xl p-3 shadow-sm border border-amber-200">
                <p className="text-[10px] text-amber-700 font-bold uppercase tracking-widest">Platform Gets</p>
                <p className="text-xl font-black text-amber-700 mt-1">₹{(100 * parseInt(platformFee) / 100).toFixed(1)}</p>
              </div>
            </div>
          </div>
        </div>

        {/* GLOBAL ORDER SETTINGS */}
        <div className="pt-10 border-t border-gray-50">
          <h2 className="text-xl font-black flex items-center gap-3 text-gray-900 italic mb-6">
            <i className="fas fa-truck text-green-500"></i> Global Order Settings
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Cash On Delivery</label>
              <button
                type="button"
                onClick={() => setCodEnabled((prev) => !prev)}
                className={`w-full px-6 py-4 rounded-2xl border outline-none text-sm font-black transition-all flex items-center justify-between ${codEnabled ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-red-300 bg-red-50 text-red-700'}`}
              >
                <span>{codEnabled ? 'Enabled Globally' : 'Disabled Globally'}</span>
                <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-xs ${codEnabled ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'}`}>
                  {codEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
              <p className="text-[10px] text-gray-400 font-bold mt-2">When disabled, customers can only pay online.</p>
            </div>

            <div>
              <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Default Delivery Slot</label>
              <div className="relative">
                <input 
                  type="text"
                  value={defaultDeliverySlot} 
                  onChange={(e) => setDefaultDeliverySlot(e.target.value)} 
                  className="w-full px-6 py-4 rounded-2xl border border-gray-200 focus:border-[#2874f0] bg-gray-50 outline-none text-gray-900 font-black text-sm" 
                  placeholder="Today 6PM - 9PM" 
                />
              </div>
              <p className="text-[10px] text-gray-400 font-bold mt-2">Shown as pre-selected slot during checkout if user has no preference.</p>
            </div>

            <div>
              <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Order Expiry (Days)</label>
              <div className="relative">
                <input 
                  type="number" 
                  min="1"
                  value={orderExpiryDays} 
                  onChange={(e) => setOrderExpiryDays(e.target.value)} 
                  className="w-full px-6 py-4 rounded-2xl border border-gray-200 focus:border-[#2874f0] bg-gray-50 outline-none text-gray-900 font-black text-sm" 
                  placeholder="30" 
                />
              </div>
              <p className="text-[10px] text-gray-400 font-bold mt-2">Days after which orders are marked as overdue for payment tracking.</p>
            </div>

            <div>
              <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Minimum Order Amount (₹)</label>
              <div className="relative">
                <input 
                  type="number" 
                  min="0"
                  step="0.01"
                  value={minOrderAmount} 
                  onChange={(e) => setMinOrderAmount(e.target.value)} 
                  className="w-full px-6 py-4 rounded-2xl border border-gray-200 focus:border-[#2874f0] bg-gray-50 outline-none text-gray-900 font-black text-sm" 
                  placeholder="Leave blank for no minimum..." 
                />
              </div>
              <p className="text-[10px] text-gray-400 font-bold mt-2">Minimum purchase amount allowed (optional).</p>
            </div>

            <div>
              <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Tax Percentage (%)</label>
              <div className="relative flex items-end gap-2">
                <input 
                  type="number" 
                  min="0"
                  max="100"
                  step="0.1"
                  value={taxPercentage} 
                  onChange={(e) => setTaxPercentage(e.target.value)} 
                  className="flex-grow px-6 py-4 rounded-2xl border border-gray-200 focus:border-[#2874f0] bg-gray-50 outline-none text-gray-900 font-black text-sm" 
                  placeholder="Leave blank if no tax..." 
                />
                <span className="text-2xl font-black text-gray-600 pb-4">%</span>
              </div>
              <p className="text-[10px] text-gray-400 font-bold mt-2">GST or other local tax applied to orders.</p>
            </div>

            <div>
              <label className="block text-[11px] font-black text-gray-400 mb-2 uppercase tracking-widest">Payment Gateway Fee (%)</label>
              <div className="relative flex items-end gap-2">
                <input 
                  type="number" 
                  min="0"
                  max="100"
                  step="0.01"
                  value={paymentGatewayFee} 
                  onChange={(e) => setPaymentGatewayFee(e.target.value)} 
                  className="flex-grow px-6 py-4 rounded-2xl border border-indigo-200 focus:border-indigo-500 bg-indigo-50/30 outline-none text-gray-900 font-black text-sm" 
                  placeholder="2.36" 
                />
                <span className="text-2xl font-black text-indigo-600 pb-4">%</span>
              </div>
              <p className="text-[10px] text-gray-400 font-bold mt-2">Razorpay or payment processor fees (e.g., 2.36% for Razorpay). Deducted from seller earnings.</p>
            </div>
          </div>
        </div>

        {/* SAVE BUTTON */}
        <div className="pt-10 border-t border-gray-50 flex justify-center md:justify-end">
          <button onClick={handleSave} disabled={saving} className="w-full md:w-auto bg-[#2874f0] hover:bg-[#1a5abf] disabled:bg-gray-200 text-white font-black px-12 py-5 rounded-2xl transition-all shadow-xl shadow-blue-500/20 flex items-center justify-center gap-3 active:scale-95 uppercase text-xs tracking-widest">
            {saving ? <i className="fas fa-circle-notch fa-spin"></i> : <i className="fas fa-cloud-arrow-up"></i>} 
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>

      </div>
    </div>
  );
};
