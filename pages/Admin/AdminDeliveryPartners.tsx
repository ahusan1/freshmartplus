import React, { useEffect, useMemo, useState } from 'react';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';

type TabType = 'pending' | 'approved' | 'rejected';

export const AdminDeliveryPartners: React.FC = () => {
  const [tab, setTab] = useState<TabType>('pending');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchDeliveryUsers = async () => {
    setLoading(true);
    try {
      const { data } = await robustFetch(
        supabase
          .from('users')
          .select('*')
          .or('delivery_boy_status.in.(pending,approved,rejected),role.eq.delivery_boy')
          .order('created_at', { ascending: false })
      );
      setUsers(data || []);
    } catch (err) {
      toast.error('Failed to load delivery partners');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDeliveryUsers();
  }, []);

  const stats = useMemo(() => {
    const pending = users.filter((u) => u.delivery_boy_status === 'pending').length;
    const approved = users.filter((u) => u.delivery_boy_status === 'approved' || u.role === 'delivery_boy').length;
    const rejected = users.filter((u) => u.delivery_boy_status === 'rejected').length;
    return { pending, approved, rejected };
  }, [users]);

  const filtered = useMemo(() => {
    const base = users.filter((u) => {
      if (tab === 'pending') return u.delivery_boy_status === 'pending';
      if (tab === 'approved') return u.delivery_boy_status === 'approved' || u.role === 'delivery_boy';
      return u.delivery_boy_status === 'rejected';
    });

    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((u) =>
      [u.full_name, u.name, u.email, u.phone_number, u.delivery_boy_vehicle]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [users, tab, search]);

  const updateDeliveryStatus = async (userId: string, status: 'approved' | 'rejected', reason?: string) => {
    const payload: any = {
      delivery_boy_status: status,
      delivery_boy_rejection_reason: status === 'rejected' ? reason || 'Application rejected by admin' : null,
      role: status === 'approved' ? 'delivery_boy' : 'user'
    };

    try {
      const { error } = await supabase.from('users').update(payload).eq('id', userId);
      if (error) throw error;
      toast.success(status === 'approved' ? 'Delivery partner approved' : 'Application rejected');
      setSelected(null);
      setRejectReason('');
      fetchDeliveryUsers();
    } catch (err: any) {
      toast.error(err.message || 'Unable to update status');
    }
  };

  if (loading) {
    return (
      <div className="py-32 flex justify-center">
        <i className="fas fa-circle-notch fa-spin text-4xl text-[#2874f0]"></i>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 pb-20 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-black text-gray-900 italic">
            <i className="fas fa-truck-fast mr-2"></i>Delivery Partners
          </h1>
          <p className="text-xs md:text-sm text-gray-500 font-bold uppercase tracking-widest mt-2">
            Review applications and manage approved delivery staff
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 text-center">
          <p className="text-3xl font-black text-yellow-700">{stats.pending}</p>
          <p className="text-xs font-bold text-gray-600 uppercase tracking-wide">Pending Applications</p>
        </div>
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-center">
          <p className="text-3xl font-black text-emerald-700">{stats.approved}</p>
          <p className="text-xs font-bold text-gray-600 uppercase tracking-wide">Approved Partners</p>
        </div>
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-center">
          <p className="text-3xl font-black text-red-700">{stats.rejected}</p>
          <p className="text-xs font-bold text-gray-600 uppercase tracking-wide">Rejected</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
        <div className="flex flex-wrap gap-2 mb-4">
          {[
            { key: 'pending', label: `Pending (${stats.pending})` },
            { key: 'approved', label: `Approved (${stats.approved})` },
            { key: 'rejected', label: `Rejected (${stats.rejected})` }
          ].map((item) => (
            <button
              key={item.key}
              onClick={() => setTab(item.key as TabType)}
              className={`px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest transition ${
                tab === item.key ? 'bg-[#2874f0] text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, email, phone, vehicle"
          className="w-full md:max-w-md px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2874f0]"
        />
      </div>

      <div className="space-y-4">
        {filtered.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 font-medium">
            No records found.
          </div>
        ) : (
          filtered.map((u) => (
            <div key={u.id} className="bg-white border border-gray-200 rounded-2xl p-5">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <h3 className="text-lg font-black text-gray-900">{u.full_name || u.name || 'Unnamed User'}</h3>
                  <p className="text-xs text-gray-500 font-bold">{u.email || 'No email'} • {u.phone_number || 'No phone'}</p>
                  <p className="text-xs text-gray-600 mt-2">
                    Vehicle: <span className="font-bold">{u.delivery_boy_vehicle || 'Not provided'}</span>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`text-[10px] px-3 py-1 rounded-full font-black uppercase ${
                    (u.delivery_boy_status === 'approved' || u.role === 'delivery_boy')
                      ? 'bg-emerald-100 text-emerald-700'
                      : u.delivery_boy_status === 'pending'
                      ? 'bg-yellow-100 text-yellow-700'
                      : 'bg-red-100 text-red-700'
                  }`}>
                    {u.delivery_boy_status || (u.role === 'delivery_boy' ? 'approved' : 'none')}
                  </span>

                  <button
                    onClick={() => setSelected(u)}
                    className="px-4 py-2 rounded-lg bg-blue-50 text-blue-700 text-[10px] font-black uppercase tracking-widest hover:bg-blue-100"
                  >
                    Review
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black text-gray-900">Delivery Partner Review</h2>
              <button onClick={() => setSelected(null)} className="text-gray-500 hover:text-gray-700">
                <i className="fas fa-times text-xl"></i>
              </button>
            </div>

            <div className="space-y-2 text-sm text-gray-700">
              <p><span className="font-black">Name:</span> {selected.full_name || selected.name || 'N/A'}</p>
              <p><span className="font-black">Email:</span> {selected.email || 'N/A'}</p>
              <p><span className="font-black">Phone:</span> {selected.phone_number || 'N/A'}</p>
              <p><span className="font-black">Vehicle:</span> {selected.delivery_boy_vehicle || 'N/A'}</p>
              <p>
                <span className="font-black">License:</span>{' '}
                {selected.delivery_boy_license_link ? (
                  <a
                    href={selected.delivery_boy_license_link}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 hover:underline"
                  >
                    View Document
                  </a>
                ) : (
                  'N/A'
                )}
              </p>
            </div>

            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Optional rejection reason"
              className="w-full min-h-24 px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-300"
            />

            <div className="flex gap-3">
              <button
                onClick={() => updateDeliveryStatus(selected.id, 'rejected', rejectReason)}
                className="flex-1 py-3 rounded-lg bg-red-50 text-red-700 font-black text-[10px] uppercase tracking-widest hover:bg-red-100"
              >
                Reject Application
              </button>
              <button
                onClick={() => updateDeliveryStatus(selected.id, 'approved')}
                className="flex-1 py-3 rounded-lg bg-emerald-600 text-white font-black text-[10px] uppercase tracking-widest hover:bg-emerald-700"
              >
                Approve Partner
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};