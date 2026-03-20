import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { supabase } from '../../lib/supabase.ts';

type Coupon = {
  id: string;
  code: string;
  description?: string | null;
  discount_percent?: number | null;
  discount_amount?: number | null;
  max_discount?: number | null;
  min_cart_value?: number | null;
  usage_limit?: number | null;
  used_count?: number | null;
  is_active: boolean;
  valid_until?: string | null;
  created_at: string;
};

const initialForm = {
  code: '',
  description: '',
  mode: 'percent' as 'percent' | 'flat',
  discountValue: 10,
  maxDiscount: 300,
  minCartValue: 0,
  usageLimit: 0,
  validUntil: '',
  isActive: true,
};

export const CouponsList: React.FC = () => {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(initialForm);

  const filteredCoupons = useMemo(
    () =>
      coupons.filter((c) => {
        const q = search.toLowerCase();
        return (
          c.code.toLowerCase().includes(q) ||
          (c.description || '').toLowerCase().includes(q)
        );
      }),
    [coupons, search],
  );

  const resetForm = () => {
    setForm(initialForm);
    setEditingId(null);
  };

  const fetchCoupons = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('coupons')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      toast.error(error.message || 'Failed to load coupons');
      setLoading(false);
      return;
    }
    setCoupons((data || []) as Coupon[]);
    setLoading(false);
  };

  useEffect(() => {
    fetchCoupons();
  }, []);

  const startEdit = (coupon: Coupon) => {
    setEditingId(coupon.id);
    const percent = Number(coupon.discount_percent || 0);
    const flat = Number(coupon.discount_amount || 0);
    setForm({
      code: coupon.code,
      description: coupon.description || '',
      mode: percent > 0 ? 'percent' : 'flat',
      discountValue: percent > 0 ? percent : flat,
      maxDiscount: Number(coupon.max_discount || 0),
      minCartValue: Number(coupon.min_cart_value || 0),
      usageLimit: Number(coupon.usage_limit || 0),
      validUntil: coupon.valid_until ? coupon.valid_until.slice(0, 16) : '',
      isActive: coupon.is_active,
    });
  };

  const buildPayload = () => {
    const code = form.code.trim().toUpperCase();
    if (!code) throw new Error('Coupon code is required');
    if (Number(form.discountValue) <= 0) throw new Error('Discount must be greater than 0');

    return {
      code,
      description: form.description.trim() || null,
      discount_percent: form.mode === 'percent' ? Number(form.discountValue) : 0,
      discount_amount: form.mode === 'flat' ? Number(form.discountValue) : 0,
      max_discount: Number(form.maxDiscount || 0),
      min_cart_value: Number(form.minCartValue || 0),
      usage_limit: Number(form.usageLimit || 0) || null,
      is_active: form.isActive,
      valid_until: form.validUntil ? new Date(form.validUntil).toISOString() : null,
      updated_at: new Date().toISOString(),
    };
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = buildPayload();

      if (editingId) {
        const { error } = await supabase.from('coupons').update(payload).eq('id', editingId);
        if (error) throw error;
        toast.success('Coupon updated');
      } else {
        const { error } = await supabase.from('coupons').insert({
          ...payload,
          used_count: 0,
        });
        if (error) throw error;
        toast.success('Coupon created');
      }
      resetForm();
      fetchCoupons();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save coupon');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (coupon: Coupon) => {
    const { error } = await supabase
      .from('coupons')
      .update({ is_active: !coupon.is_active, updated_at: new Date().toISOString() })
      .eq('id', coupon.id);
    if (error) {
      toast.error(error.message || 'Failed to update status');
      return;
    }
    toast.success(`Coupon ${coupon.is_active ? 'disabled' : 'enabled'}`);
    fetchCoupons();
  };

  const removeCoupon = async (couponId: string) => {
    const { error } = await supabase.from('coupons').delete().eq('id', couponId);
    if (error) {
      toast.error(error.message || 'Failed to delete coupon');
      return;
    }
    toast.success('Coupon deleted');
    if (editingId === couponId) resetForm();
    fetchCoupons();
  };

  if (loading) return <div className="flex justify-center py-20"><i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-7xl mx-auto px-4 pb-20">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-gray-900 tracking-tight italic">Coupon Engine</h1>
          <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mt-1">Create and control promo codes</p>
        </div>
        <div className="bg-white border border-gray-100 rounded-2xl px-4 py-3 text-xs font-black text-gray-700">
          {coupons.length} Total Coupons
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white rounded-3xl border border-gray-100 p-6 md:p-8 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-gray-900 uppercase tracking-widest">{editingId ? 'Edit Coupon' : 'Create Coupon'}</h2>
            {editingId && (
              <button onClick={resetForm} className="text-[10px] font-black uppercase text-gray-500 hover:text-gray-900">Cancel</button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Code</label>
              <input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-black text-sm outline-none"
                placeholder="WELCOME10"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Mode</label>
              <select
                value={form.mode}
                onChange={(e) => setForm({ ...form, mode: e.target.value as 'percent' | 'flat' })}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-black text-sm outline-none"
              >
                <option value="percent">Percent</option>
                <option value="flat">Flat Amount</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">
                Discount {form.mode === 'percent' ? '(%)' : '(₹)'}
              </label>
              <input
                type="number"
                min="1"
                value={form.discountValue}
                onChange={(e) => setForm({ ...form, discountValue: Number(e.target.value) })}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-black text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Max Discount (₹)</label>
              <input
                type="number"
                min="0"
                value={form.maxDiscount}
                onChange={(e) => setForm({ ...form, maxDiscount: Number(e.target.value) })}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-black text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Min Cart (₹)</label>
              <input
                type="number"
                min="0"
                value={form.minCartValue}
                onChange={(e) => setForm({ ...form, minCartValue: Number(e.target.value) })}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-black text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Usage Limit (0 = Unlimited)</label>
              <input
                type="number"
                min="0"
                value={form.usageLimit}
                onChange={(e) => setForm({ ...form, usageLimit: Number(e.target.value) })}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-black text-sm outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Expiry (Optional)</label>
              <input
                type="datetime-local"
                value={form.validUntil}
                onChange={(e) => setForm({ ...form, validUntil: e.target.value })}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-black text-sm outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Description</label>
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-bold text-sm outline-none"
                placeholder="Optional internal note"
              />
            </div>
          </div>

          <label className="flex items-center justify-between bg-gray-50 border border-gray-200 rounded-xl px-4 py-3">
            <span className="text-xs font-black text-gray-700 uppercase tracking-widest">Active</span>
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="w-5 h-5 accent-[#2874f0]"
            />
          </label>

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full bg-[#2874f0] text-white py-4 rounded-xl text-xs font-black uppercase tracking-widest disabled:opacity-50"
          >
            {saving ? 'Saving...' : editingId ? 'Update Coupon' : 'Create Coupon'}
          </button>
        </div>

        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="p-6 border-b bg-gray-50/40">
            <div className="relative">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search coupon code or description..."
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 bg-white font-bold text-xs outline-none"
              />
              <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-gray-300"></i>
            </div>
          </div>
          <div className="divide-y divide-gray-50 max-h-[700px] overflow-y-auto">
            {filteredCoupons.map((coupon) => (
              <div key={coupon.id} className="p-5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-sm font-black text-gray-900">{coupon.code}</span>
                    <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${coupon.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
                      {coupon.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 font-bold truncate">
                    {Number(coupon.discount_percent || 0) > 0 ? `${coupon.discount_percent}% off` : `₹${coupon.discount_amount || 0} off`}
                    {' '}| Used {coupon.used_count || 0}
                    {coupon.usage_limit ? ` / ${coupon.usage_limit}` : ''}
                    {' '}| Min ₹{coupon.min_cart_value || 0}
                  </p>
                  {coupon.valid_until && (
                    <p className="text-[10px] text-gray-400 font-bold mt-1">Expires: {new Date(coupon.valid_until).toLocaleString()}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => startEdit(coupon)} className="w-9 h-9 rounded-lg border border-gray-200 text-gray-500 hover:text-[#2874f0]">
                    <i className="fas fa-pen text-xs"></i>
                  </button>
                  <button onClick={() => toggleActive(coupon)} className="w-9 h-9 rounded-lg border border-gray-200 text-gray-500 hover:text-emerald-600">
                    <i className={`fas ${coupon.is_active ? 'fa-toggle-on' : 'fa-toggle-off'} text-sm`}></i>
                  </button>
                  <button onClick={() => removeCoupon(coupon.id)} className="w-9 h-9 rounded-lg border border-red-100 text-red-400 hover:text-red-600">
                    <i className="fas fa-trash text-xs"></i>
                  </button>
                </div>
              </div>
            ))}
            {filteredCoupons.length === 0 && (
              <div className="py-16 text-center text-gray-400">
                <i className="fas fa-ticket-alt text-3xl mb-3"></i>
                <p className="text-xs font-black uppercase tracking-widest">No coupons found</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
