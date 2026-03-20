import React from 'react';
import { Link, useLocation } from 'react-router-dom';

export const SellerNavbar: React.FC = () => {
  const location = useLocation();
  const path = location.pathname;

  const isActive = (route: string) => path.startsWith(route);

  const links = [
    { to: '/seller/products', label: 'Catalog Ops', icon: 'fa-box' },
    { to: '/seller/sales', label: 'Order Flow', icon: 'fa-chart-line' },
    { to: '/seller/wallet', label: 'Payout Ops', icon: 'fa-wallet' },
    { to: '/seller/ads', label: 'Boost Sales', icon: 'fa-bullhorn' },
    { to: '/seller/profile', label: 'Store Profile', icon: 'fa-store' },
  ];

  return (
    <div className="bg-white/80 backdrop-blur-md border-b border-gray-200/50 sticky top-14 md:top-16 z-[90] shadow-sm">
      <div className="max-w-7xl mx-auto px-4">
        <div className="pt-2 text-[10px] font-black uppercase tracking-widest text-[#2874f0]">Quick Seller Panel</div>
        <div className="flex items-center overflow-x-auto no-scrollbar py-3 gap-2">
          {links.map((link) => {
            const active = isActive(link.to);
            return (
              <Link
                key={link.to}
                to={link.to}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-[11px] font-black uppercase tracking-widest whitespace-nowrap transition-all duration-300 ${
                  active ? 'bg-[#ff9f00] text-white shadow-md scale-105' : 'bg-transparent text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                }`}
              >
                <i className={`fas ${link.icon} text-xs ${active ? 'text-white' : 'text-gray-400'}`}></i>
                <span>{link.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
};
