import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { supabase } from '../../lib/supabase';

export const AdminNavbar: React.FC = () => {
  const location = useLocation();
  const path = location.pathname;
  const [supportUnread, setSupportUnread] = useState(0);
  const [showSellerDropdown, setShowSellerDropdown] = useState(false);

  const isActive = (route: string) => {
    if (route === '/admin' && path === '/admin') return true;
    if (route !== '/admin' && path.startsWith(route)) return true;
    return false;
  };

  const isSellerDetailPage = path.includes('/admin/sellers/') && !path.endsWith('/admin/sellers');

  const links = [
    { to: '/admin', label: 'Ops Board', icon: 'fa-chart-pie' },
    { to: '/admin/products', label: 'Inventory', icon: 'fa-box' },
    { to: '/admin/content', label: 'Content', icon: 'fa-image' },
    { to: '/admin/support', label: 'Admin/Support', icon: 'fa-headset' },
    { to: '/admin/sellers', label: 'Sellers', icon: 'fa-store', hasDropdown: true },
    { to: '/admin/payouts', label: 'Payouts', icon: 'fa-money-bill-transfer' },
    { to: '/admin/wallet', label: 'Wallet', icon: 'fa-wallet' },
    { to: '/admin/orders', label: 'Order Pipeline', icon: 'fa-coins' },
    { to: '/admin/delivery-partners', label: 'Delivery Partners', icon: 'fa-truck-fast' },
    { to: '/admin/promotions', label: 'Ads', icon: 'fa-bullhorn' },
    { to: '/admin/create-campaign', label: 'Create Ad', icon: 'fa-rocket' },
    { to: '/admin/coupons', label: 'Coupons', icon: 'fa-ticket-alt' },
    { to: '/admin/users', label: 'Customers', icon: 'fa-users' },
    { to: '/admin/settings', label: 'Settings', icon: 'fa-sliders' },
  ];

  const sellerManagementPages = [
    { path: '/overview', label: 'Overview', icon: 'fa-eye' },
    { path: '/products', label: 'Products', icon: 'fa-box' },
    { path: '/sales', label: 'Sales', icon: 'fa-shopping-cart' },
    { path: '/ads', label: 'Ads', icon: 'fa-megaphone' },
    { path: '/transactions', label: 'Transactions', icon: 'fa-exchange-alt' },
  ];

  const getAdminSeenStorageKey = (ticketId: string) => `support_admin_seen_${ticketId}`;
  const getLocalAdminSeenAt = (ticketId: string) => localStorage.getItem(getAdminSeenStorageKey(ticketId));

  const loadAdminSupportUnread = async () => {
    const { data: tickets } = await supabase
      .from('support_tickets')
      .select('id, admin_last_seen_at, status')
      .neq('status', 'closed');

    if (!tickets || tickets.length === 0) {
      setSupportUnread(0);
      return;
    }

    const unreadCounts = await Promise.all(
      tickets.map(async (ticket: any) => {
        let query = supabase
          .from('support_messages')
          .select('id', { count: 'exact', head: true })
          .eq('ticket_id', ticket.id)
          .eq('is_admin_reply', false);

        const cutoff = ticket.admin_last_seen_at || getLocalAdminSeenAt(ticket.id);
        if (cutoff) {
          query = query.gt('created_at', cutoff);
        }

        const { count } = await query;
        return count || 0;
      })
    );

    setSupportUnread(unreadCounts.reduce((sum, count) => sum + count, 0));
  };

  useEffect(() => {
    loadAdminSupportUnread();
    const interval = setInterval(loadAdminSupportUnread, 15000);
    const refresh = () => loadAdminSupportUnread();
    const messageChannel = supabase
      .channel('navbar_admin_support_unread')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'support_messages'
        },
        (payload) => {
          if (!payload.new?.is_admin_reply) {
            loadAdminSupportUnread();
          }
        }
      )
      .subscribe();

    window.addEventListener('support-unread-updated', refresh);

    return () => {
      clearInterval(interval);
      window.removeEventListener('support-unread-updated', refresh);
      supabase.removeChannel(messageChannel);
    };
  }, []);

  return (
    <div className="bg-white/80 backdrop-blur-md border-b border-gray-200/50 sticky top-14 md:top-16 z-[90] shadow-sm">
      <div className="max-w-7xl mx-auto px-4">
        <div className="pt-2 text-[10px] font-black uppercase tracking-widest text-[#2874f0]">Quick Commerce Admin</div>
        <div className="flex items-center justify-between overflow-x-auto no-scrollbar py-3">
          <div className="flex items-center gap-1 md:gap-2 relative">
            {links.map((link: any) => {
              const active = isActive(link.to);
              const isSellersLink = link.to === '/admin/sellers';
              
              if (isSellersLink && isSellerDetailPage) {
                return (
                  <div key={link.to} className="relative group">
                    <button
                      onClick={() => setShowSellerDropdown(!showSellerDropdown)}
                      className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-[11px] font-black uppercase tracking-widest whitespace-nowrap transition-all duration-300 ${
                        isSellerDetailPage
                          ? 'bg-[#2874f0] text-white shadow-md shadow-blue-500/20'
                          : 'bg-transparent text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                      }`}
                    >
                      <i className={`fas ${link.icon} text-xs ${isSellerDetailPage ? 'text-white' : 'text-gray-400'}`}></i>
                      <span className={isSellerDetailPage ? 'block' : 'hidden sm:block'}>{link.label}</span>
                      <i className={`fas fa-chevron-down text-[8px] transition-transform ${showSellerDropdown ? 'rotate-180' : ''}`}></i>
                    </button>
                    
                    {showSellerDropdown && (
                      <div className="absolute top-full mt-2 left-0 bg-white rounded-xl shadow-lg border border-gray-200 py-2 min-w-[200px] z-[200]">
                        {sellerManagementPages.map((page) => {
                          const pagePath = path.split('/').slice(0, -1).join('') + page.path;
                          const isPageActive = path.endsWith(page.path);
                          return (
                            <Link
                              key={page.path}
                              to={pagePath}
                              onClick={() => setShowSellerDropdown(false)}
                              className={`flex items-center gap-3 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all ${
                                isPageActive
                                  ? 'bg-blue-50 text-[#2874f0] border-l-4 border-[#2874f0]'
                                  : 'text-gray-600 hover:bg-gray-50'
                              }`}
                            >
                              <i className={`fas ${page.icon}`}></i>
                              <span>{page.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }
              
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-[11px] font-black uppercase tracking-widest whitespace-nowrap transition-all duration-300 ${
                    active
                      ? 'bg-[#2874f0] text-white shadow-md shadow-blue-500/20 scale-105'
                      : 'bg-transparent text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                  }`}
                >
                  <i className={`fas ${link.icon} text-xs ${active ? 'text-white' : 'text-gray-400'}`}></i>
                  <span className={active ? 'block' : 'hidden sm:block'}>{link.label}</span>
                  {link.to === '/admin/support' && supportUnread > 0 && (
                    <span className={`text-[9px] font-black rounded-full px-1.5 py-0.5 ${
                      active ? 'bg-white text-[#2874f0]' : 'bg-red-500 text-white'
                    }`}>
                      {supportUnread}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
          <Link 
            to="/" 
            className="hidden md:flex items-center gap-2 px-4 py-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-full text-[10px] font-black text-gray-600 hover:text-[#2874f0] uppercase tracking-tighter transition-colors ml-4 shrink-0"
          >
            <i className="fas fa-external-link-alt"></i>
            Live Store
          </Link>
        </div>
      </div>
    </div>
  );
};
