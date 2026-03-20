import React, { useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AuthContext } from '../App.tsx';
import { supabase } from '../lib/supabase.ts';
import { toast } from 'react-hot-toast';
import { getCurrentPath } from '../lib/loginRedirect.ts';

export const ApplyDeliveryBoy: React.FC = () => {
  const { user, loading: authLoading } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('none');
  const [rejectionReason, setRejectionReason] = useState('');

  const [formData, setFormData] = useState({
    full_name: '',
    phone_number: '',
    city: '',
    state: '',
    pincode: '',
    address: '',
    delivery_boy_vehicle: '',
    delivery_boy_license_link: ''
  });

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!user) {
      toast.error('Please login to apply as delivery partner');
      navigate('/login', { state: { from: getCurrentPath(location) } });
      return;
    }

    const fetchStatus = async () => {
      const { data, error } = await supabase
        .from('users')
        .select('name,phone,city,state,pincode,address,delivery_boy_status,delivery_boy_vehicle,delivery_boy_license_link,delivery_boy_rejection_reason,role')
        .eq('id', user.id)
        .maybeSingle();

      if (error || !data) return;

      if (data.role === 'delivery_boy') {
        navigate('/delivery');
        return;
      }

      setStatus(data.delivery_boy_status || 'none');
      setRejectionReason(data.delivery_boy_rejection_reason || '');
      setFormData((prev) => ({
        ...prev,
        full_name: data.name || '',
        phone_number: data.phone || '',
        city: data.city || '',
        state: data.state || '',
        pincode: data.pincode || '',
        address: data.address || '',
        delivery_boy_vehicle: data.delivery_boy_vehicle || '',
        delivery_boy_license_link: data.delivery_boy_license_link || ''
      }));
    };

    fetchStatus();
  }, [authLoading, user, navigate, location]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;

    setLoading(true);
    try {
      const { error } = await supabase
        .from('users')
        .update({
          delivery_boy_status: 'pending',
          delivery_boy_rejection_reason: null,
          name: formData.full_name,
          phone: formData.phone_number,
          city: formData.city,
          state: formData.state,
          pincode: formData.pincode,
          address: formData.address,
          delivery_boy_vehicle: formData.delivery_boy_vehicle,
          delivery_boy_license_link: formData.delivery_boy_license_link,
        })
        .eq('id', user.id);

      if (error) throw error;

      setStatus('pending');
      toast.success('Delivery partner request submitted');
    } catch (err: any) {
      toast.error(err.message || 'Failed to submit application');
    } finally {
      setLoading(false);
    }
  };

  if (status === 'pending') {
    return (
      <div className="min-h-screen bg-[#f1f3f6] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center shadow-xl border border-gray-100">
          <div className="w-20 h-20 bg-amber-50 rounded-full flex items-center justify-center text-amber-500 text-3xl mx-auto mb-6"><i className="fas fa-clock"></i></div>
          <h2 className="text-2xl font-black text-gray-900 mb-2">Approval Pending</h2>
          <p className="text-sm text-gray-500 mb-6 font-medium">Admin will review your delivery partner request soon.</p>
          <button onClick={() => navigate('/')} className="w-full bg-gray-100 text-gray-700 font-black text-xs uppercase tracking-widest py-3.5 rounded-xl hover:bg-gray-200">Back to Store</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f1f3f6] py-10 px-4">
      <div className="max-w-3xl mx-auto">
        <div className="mb-8 text-center md:text-left">
          <span className="text-[#fb641b] font-black uppercase tracking-widest text-[10px] mb-2 flex justify-center md:justify-start items-center gap-2"><i className="fas fa-motorcycle"></i> Partner Program</span>
          <h1 className="text-3xl md:text-4xl font-black text-gray-900 leading-tight">Delivery Partner Application</h1>
        </div>

        {status === 'rejected' && rejectionReason && (
          <div className="mb-6 bg-red-50 border border-red-100 text-red-700 rounded-2xl p-4 text-sm font-bold">
            Rejected: {rejectionReason}
          </div>
        )}

        <form onSubmit={handleSubmit} className="bg-white rounded-[2rem] shadow-sm border border-gray-100 p-6 md:p-10 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <input required value={formData.full_name} onChange={(e) => setFormData((prev) => ({ ...prev, full_name: e.target.value }))} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Full Name" />
            <input required value={formData.phone_number} onChange={(e) => setFormData((prev) => ({ ...prev, phone_number: e.target.value }))} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Phone Number" />
            <input required value={formData.city} onChange={(e) => setFormData((prev) => ({ ...prev, city: e.target.value }))} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="City" />
            <input required value={formData.state} onChange={(e) => setFormData((prev) => ({ ...prev, state: e.target.value }))} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="State" />
            <input required value={formData.pincode} onChange={(e) => setFormData((prev) => ({ ...prev, pincode: e.target.value }))} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Pincode" />
            <input required value={formData.delivery_boy_vehicle} onChange={(e) => setFormData((prev) => ({ ...prev, delivery_boy_vehicle: e.target.value }))} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Vehicle (Bike/Scooter)" />
            <input required value={formData.delivery_boy_license_link} onChange={(e) => setFormData((prev) => ({ ...prev, delivery_boy_license_link: e.target.value }))} className="md:col-span-2 w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Driving License Link" />
            <input required value={formData.address} onChange={(e) => setFormData((prev) => ({ ...prev, address: e.target.value }))} className="md:col-span-2 w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Full Address" />
          </div>

          <div className="pt-2 flex justify-center">
            <button type="submit" disabled={loading} className="w-full max-w-sm bg-[#2874f0] text-white font-black py-4 rounded-xl hover:bg-[#1a5abf] disabled:opacity-50 transition-all uppercase text-sm tracking-widest shadow-xl shadow-blue-500/30">
              {loading ? 'Submitting...' : 'Submit Application'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
