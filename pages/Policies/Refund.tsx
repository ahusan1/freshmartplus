
import React from 'react';
import { useNavigate } from 'react-router-dom';

export const RefundPolicy: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="bg-[#f8fafc] min-h-screen py-10 md:py-20">
      <div className="max-w-4xl mx-auto px-6">
        <button 
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-[#2874f0] font-black text-xs uppercase tracking-widest mb-10 hover:underline"
        >
          <i className="fas fa-arrow-left"></i> Back
        </button>

        <div className="bg-white rounded-[3rem] p-8 md:p-16 shadow-xl border border-gray-100">
          <div className="flex items-center gap-4 mb-8">
            <div className="w-14 h-14 bg-orange-50 text-orange-600 rounded-2xl flex items-center justify-center text-2xl">
              <i className="fas fa-truck-fast"></i>
            </div>
            <div>
              <h1 className="text-3xl font-black text-gray-900 tracking-tight">Shipping & Refunds</h1>
              <p className="text-[10px] text-gray-400 font-black uppercase tracking-[0.2em] mt-1">Physical Order Policy</p>
            </div>
          </div>

          <div className="prose prose-orange max-w-none space-y-10 text-gray-600 font-medium leading-relaxed">
            <section>
              <h2 className="text-xl font-black text-gray-900 mb-4 italic">Shipping Timeline</h2>
              <p>
                Fresh Mart ships physical products. Delivery timelines depend on seller dispatch speed, service area and slot availability. After successful payment verification, you will receive:
              </p>
              <ul className="list-disc pl-5 mt-4 space-y-2">
                <li>An order confirmation screen with shipment details.</li>
                <li>Live tracking access via your "My Orders" dashboard.</li>
                <li>Delivery updates as your order is packed, assigned and delivered.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-black text-gray-900 mb-4 italic">Refund Policy</h2>
              <p>
                Refunds for physical products are evaluated based on order status, condition at delivery and seller policy. Damaged, missing or incorrect items may qualify for refund, replacement or wallet credit after review.
              </p>
              <p className="mt-4">
                Exceptions may be considered in the following rare circumstances:
              </p>
              <ul className="list-disc pl-5 mt-2 space-y-2">
                <li>The delivered item is damaged, expired or unusable.</li>
                <li>The product delivered is materially different from the listing.</li>
                <li>An item is missing from the order at delivery handoff.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-black text-gray-900 mb-4 italic">Technical Support</h2>
              <p>
                If you face issues with delivery, packing or received items, our support team is available 24/7. Please provide your Order ID and a brief description of the issue.
              </p>
            </section>

            <div className="bg-orange-50 p-6 rounded-2xl border border-orange-100 flex items-start gap-4">
               <i className="fas fa-triangle-exclamation text-orange-600 mt-1"></i>
               <p className="text-xs text-orange-800 font-bold leading-relaxed">
                 Please review product images, pack size, quantity and delivery details before placing your order.
               </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

