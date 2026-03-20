import React, { useState, useContext, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AuthContext } from '../App.tsx';
import { supabase, robustFetch } from '../lib/supabase.ts';
import { toast } from 'react-hot-toast';
import { getCurrentPath } from '../lib/loginRedirect.ts';

export const ApplySeller: React.FC = () => {
  const { user, loading: authLoading } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string>('none');
  const [storeNameError, setStoreNameError] = useState('');

  const [formData, setFormData] = useState({
    full_name: '', contact_email: '', phone_number: '', address: '',
    city: '', district: '', state: '', pincode: '',
    store_name: '', store_logo: '', document_link: '',
    upi_id: '', bank_account_no: '', bank_ifsc: '', bank_name: ''
  });

  const checkTimeout = useRef<any>(null);

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!user) {
      toast.error('Please login to apply');
      navigate('/login', { state: { from: getCurrentPath(location) } });
      return;
    }
    const checkStatus = async () => {
      const { data } = await robustFetch<any>(supabase.from('users').select('seller_status, email, name, phone').eq('id', user.id).single());
      if (data) {
        setStatus(data.seller_status || 'none');
        if (data.seller_status === 'approved' || user.role === 'seller') navigate('/seller/products');
        setFormData(prev => ({ ...prev, full_name: data.name || '', contact_email: data.email || '', phone_number: data.phone || '' }));
      }
    };
    checkStatus();
  }, [authLoading, user, navigate, location]);

  const checkStoreNameUniqueness = async (name: string) => {
    if (!name.trim()) { setStoreNameError(''); return; }
    const { data } = await supabase.from('users').select('id').eq('store_name', name).neq('id', user?.id).maybeSingle();
    if (data) setStoreNameError('This store name is already taken. Please choose a unique name.');
    else setStoreNameError('');
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
    if (name === 'store_name') {
      if (checkTimeout.current) clearTimeout(checkTimeout.current);
      checkTimeout.current = setTimeout(() => checkStoreNameUniqueness(value), 600);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (storeNameError) return toast.error("Please fix the store name error first.");
    setLoading(true);
    try {
      const { error } = await supabase.from('users').update({ seller_status: 'pending', ...formData }).eq('id', user?.id);
      if (error) throw error;
      toast.success('Application submitted successfully!');
      setStatus('pending');
    } catch (err: any) { toast.error(err.message || 'Failed to submit application'); } 
    finally { setLoading(false); }
  };

  if (status === 'pending') {
    return (
      <div className="min-h-screen bg-[#f1f3f6] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center shadow-xl border border-gray-100">
           <div className="w-20 h-20 bg-amber-50 rounded-full flex items-center justify-center text-amber-500 text-3xl mx-auto mb-6"><i className="fas fa-clock"></i></div>
           <h2 className="text-2xl font-black text-gray-900 mb-2">Application Under Review</h2>
           <p className="text-sm text-gray-500 mb-6 font-medium">Your KYC and seller application is currently being reviewed.</p>
           <button onClick={() => navigate('/')} className="w-full bg-gray-100 text-gray-700 font-black text-xs uppercase tracking-widest py-3.5 rounded-xl hover:bg-gray-200">Back to Store</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f1f3f6] py-10 px-4">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8 text-center md:text-left">
           <span className="text-[#fb641b] font-black uppercase tracking-widest text-[10px] mb-2 flex justify-center md:justify-start items-center gap-2"><i className="fas fa-rocket"></i> Partner Program</span>
           <h1 className="text-3xl md:text-4xl font-black text-gray-900 leading-tight">Seller KYC Application</h1>
        </div>

        <form onSubmit={handleSubmit} className="bg-white rounded-[2rem] shadow-sm border border-gray-100 p-6 md:p-10 space-y-8">
           {/* Section 1: Personal */}
           <div>
             <h3 className="text-lg font-black border-b pb-3 mb-5"><i className="fas fa-user text-[#2874f0]"></i> Personal Information</h3>
             <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <input required name="full_name" value={formData.full_name} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Full Name" />
                <input required name="contact_email" value={formData.contact_email} onChange={handleChange} type="email" className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Email" />
                <input required name="phone_number" value={formData.phone_number} onChange={handleChange} type="tel" className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Phone Number" />
             </div>
           </div>

           {/* Section 2: Location */}
           <div>
             <h3 className="text-lg font-black border-b pb-3 mb-5"><i className="fas fa-map-marker-alt text-[#2874f0]"></i> Location Details</h3>
             <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <input required name="address" value={formData.address} onChange={handleChange} className="md:col-span-2 w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Full Address" />
                <input required name="city" value={formData.city} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="City" />
                <input required name="district" value={formData.district} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="District" />
                <input required name="state" value={formData.state} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="State" />
                <input required name="pincode" value={formData.pincode} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Pincode" />
             </div>
           </div>

           {/* Section 3: Business & KYC */}
           <div>
             <h3 className="text-lg font-black border-b pb-3 mb-5"><i className="fas fa-store text-[#2874f0]"></i> Store & Identity</h3>
             <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
                <div>
                  <input required name="store_name" value={formData.store_name} onChange={handleChange} className={`w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 text-sm font-bold ${storeNameError ? 'focus:ring-red-500 border-red-500' : 'focus:ring-[#2874f0]'}`} placeholder="Unique Store Name" />
                  {storeNameError && <p className="text-xs text-red-500 mt-1 font-bold">{storeNameError}</p>}
                </div>
                <div>
                  <input required name="store_logo" value={formData.store_logo} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Store Logo URL (Image Link)" />
                  {formData.store_logo && (
                    <div className="mt-3 p-3 bg-gray-50 rounded-xl border border-gray-200 flex items-center justify-center h-24">
                      <img src={formData.store_logo} alt="Logo Preview" className="max-h-20 max-w-20 object-contain rounded" onError={(e) => {e.currentTarget.src = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22%3E%3Crect fill=%22%23e5e7eb%22 width=%22100%22 height=%22100%22/%3E%3Ctext x=%2250%25%22 y=%2250%25%22 text-anchor=%22middle%22 dy=%22.3em%22 fill=%22%239ca3af%22 font-size=%2220%22%3EInvalid URL%3C/text%3E%3C/svg%3E'}} />
                    </div>
                  )}
                </div>
                <input required name="document_link" value={formData.document_link} onChange={handleChange} className="md:col-span-2 w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="ID Proof Link (Aadhaar/PAN/Voter - GDrive Link)" />
             </div>
           </div>

           {/* Section 4: Payment Details */}
           <div>
             <h3 className="text-lg font-black border-b pb-3 mb-5"><i className="fas fa-bank text-[#2874f0]"></i> Payout Details (Fill Both)</h3>
             <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <input required name="upi_id" value={formData.upi_id} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="UPI ID (e.g. 9876543210@ybl)" />
                <input required name="bank_account_no" value={formData.bank_account_no} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Bank Account Number" />
                <input required name="bank_ifsc" value={formData.bank_ifsc} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold uppercase" placeholder="IFSC Code" />
                <input required name="bank_name" value={formData.bank_name} onChange={handleChange} className="w-full px-4 py-3 bg-gray-50 rounded-xl outline-none focus:ring-2 focus:ring-[#2874f0] text-sm font-bold" placeholder="Bank Name" />
             </div>
           </div>

           <div className="pt-6 border-t flex flex-col items-center">
             <button type="submit" disabled={loading || !!storeNameError} className="w-full max-w-sm bg-[#2874f0] text-white font-black py-4 rounded-xl hover:bg-[#1a5abf] disabled:opacity-50 transition-all uppercase text-sm tracking-widest shadow-xl shadow-blue-500/30">
               {loading ? 'Submitting...' : 'Submit Application'}
             </button>
           </div>
        </form>
      </div>
    </div>
  );
};
