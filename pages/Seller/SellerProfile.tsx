import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../../App.tsx';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

export const SellerProfile: React.FC = () => {
  const { user } = useContext(AuthContext);
  const [formData, setFormData] = useState({ 
    store_name: '', store_logo: '', upi_id: '', bank_account_no: '', bank_ifsc: '', bank_name: '' 
  });
  const [canEdit, setCanEdit] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    const fetchProfile = async () => {
      if(!user?.id) return;
      const { data } = await robustFetch<any>(supabase.from('users').select('*').eq('id', user.id).single());
      if(data) {
        setFormData({
          store_name: data.store_name || '',
          store_logo: data.store_logo || '', 
          upi_id: data.upi_id || '', 
          bank_account_no: data.bank_account_no || '', 
          bank_ifsc: data.bank_ifsc || '', 
          bank_name: data.bank_name || ''
        });
        setCanEdit(data.can_edit_profile || false);
        setIsVerified(data.is_verified_seller || false);
      }
      setFetching(false);
    };
    fetchProfile();
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return toast.error("Editing is currently locked by Administration.");
    setLoading(true);
    try {
      const { error } = await supabase.from('users').update(formData).eq('id', user?.id);
      if(error) throw error;
      toast.success("Profile Details Updated Successfully!");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (fetching) return <div className="py-20 flex justify-center"><i className="fas fa-circle-notch fa-spin text-3xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-3xl mx-auto px-4">
      <form onSubmit={handleSave} className="bg-white p-6 md:p-8 rounded-[2rem] shadow-sm border border-gray-100">
         <div className="flex flex-col md:flex-row md:justify-between md:items-center mb-8 border-b border-gray-100 pb-5 gap-4">
            <h2 className="text-2xl font-black flex items-center gap-3 text-gray-900">
              <i className="fas fa-store text-[#2874f0]"></i> Store Configuration
              {isVerified && <svg width="24" height="24" style={{fill: '#0073e6'}} viewBox="0 0 24 24"><path d="M23,12L20.56,9.22L20.9,5.54L17.29,4.72L15.4,1.54L12,3L8.6,1.54L6.71,4.72L3.1,5.53L3.44,9.21L1,12L3.44,14.78L3.1,18.47L6.71,19.29L8.6,22.47L12,21L15.4,22.46L17.29,19.28L20.9,18.46L20.56,14.78L23,12M10,17L6,13L7.41,11.59L10,14.17L16.59,7.58L18,9L10,17Z"></path></svg>}
            </h2>
            {canEdit ? (
                <span className="bg-emerald-50 text-emerald-600 text-[10px] font-black uppercase tracking-widest px-4 py-2 rounded-full border border-emerald-100 flex items-center gap-1 w-fit"><i className="fas fa-unlock"></i> Editing Enabled</span>
            ) : (
                <span className="bg-red-50 text-red-500 text-[10px] font-black uppercase tracking-widest px-4 py-2 rounded-full border border-red-100 flex items-center gap-1 w-fit"><i className="fas fa-lock"></i> Locked by Admin</span>
            )}
         </div>
         
         <div className="space-y-6">
           <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
               <div className="md:col-span-2">
                 <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Store / Brand Name</label>
                 <input required disabled={!canEdit} value={formData.store_name} onChange={e=>setFormData({...formData, store_name: e.target.value})} className="w-full p-4 bg-gray-50 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-[#2874f0] border border-gray-200 disabled:opacity-50 disabled:bg-gray-100 disabled:cursor-not-allowed transition-all" />
               </div>
               <div className="md:col-span-2">
                 <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Store Logo URL</label>
                 <div className="flex gap-4 items-center">
                    {formData.store_logo && (
                        <img src={formData.store_logo} alt="Logo" className="w-12 h-12 rounded-xl object-cover border border-gray-200" />
                    )}
                    <input required disabled={!canEdit} value={formData.store_logo} onChange={e=>setFormData({...formData, store_logo: e.target.value})} className="w-full p-4 bg-gray-50 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-[#2874f0] border border-gray-200 disabled:opacity-50 disabled:bg-gray-100 disabled:cursor-not-allowed transition-all" placeholder="https://example.com/logo.png" />
                 </div>
               </div>
           </div>
           
           <div className="pt-4 border-t border-gray-100">
               <h3 className="text-sm font-black mb-4 text-gray-800 flex items-center gap-2"><i className="fas fa-money-check-dollar text-[#2874f0]"></i> Payout Details</h3>
               <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                 <div className="md:col-span-2">
                    <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">UPI ID</label>
                    <input required disabled={!canEdit} value={formData.upi_id} onChange={e=>setFormData({...formData, upi_id: e.target.value})} className="w-full p-4 bg-gray-50 rounded-xl font-bold text-sm outline-none border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed focus:ring-2 focus:ring-[#2874f0] transition-all" />
                 </div>
                 <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Bank Account No.</label>
                    <input required disabled={!canEdit} value={formData.bank_account_no} onChange={e=>setFormData({...formData, bank_account_no: e.target.value})} className="w-full p-4 bg-gray-50 rounded-xl font-bold text-sm outline-none border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed focus:ring-2 focus:ring-[#2874f0] transition-all" />
                 </div>
                 <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">IFSC Code</label>
                    <input required disabled={!canEdit} value={formData.bank_ifsc} onChange={e=>setFormData({...formData, bank_ifsc: e.target.value})} className="w-full p-4 bg-gray-50 rounded-xl font-bold text-sm outline-none border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed uppercase focus:ring-2 focus:ring-[#2874f0] transition-all" />
                 </div>
                 <div className="md:col-span-2">
                    <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Bank Name</label>
                    <input required disabled={!canEdit} value={formData.bank_name} onChange={e=>setFormData({...formData, bank_name: e.target.value})} className="w-full p-4 bg-gray-50 rounded-xl font-bold text-sm outline-none border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed focus:ring-2 focus:ring-[#2874f0] transition-all" />
                 </div>
               </div>
           </div>

           {canEdit && (
             <button disabled={loading} type="submit" className="w-full py-4 bg-[#2874f0] text-white font-black text-xs uppercase tracking-widest rounded-xl mt-6 shadow-xl shadow-blue-500/30 disabled:opacity-70 hover:bg-[#1a5abf] transition-all flex justify-center items-center gap-2">
               {loading ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-save"></i>}
               {loading ? 'Saving Changes...' : 'Save Profile Changes'}
             </button>
           )}
           {!canEdit && (
               <p className="text-[10px] text-center text-gray-400 font-bold uppercase tracking-widest mt-4">Contact Admin if you need to update your payout information.</p>
           )}
         </div>
      </form>
    </div>
  );
};
