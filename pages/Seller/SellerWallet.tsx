import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../../App.tsx';
import { supabase, robustFetch } from '../../lib/supabase.ts';
import { toast } from 'react-hot-toast';
import { calculateEarningsBreakdown, FeeSettings } from '../../lib/earningsCalculator.ts';

const MIN_WITHDRAWAL_AMOUNT = 100;
const MIN_TOPUP_AMOUNT = 50;
const MAX_TOPUP_AMOUNT = 50000;

interface Transaction {
  id: string; type: 'credit' | 'debit'; amount: number; date: string; status: string; description: string;
  payout_details?: string; payment_ref?: string; reason?: string; original_id?: string; razorpay_payment_id?: string;
}

export const SellerWallet: React.FC = () => {
  const { user } = useContext(AuthContext);
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'bank'>('upi');
  const [processing, setProcessing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'credit' | 'debit'>('all');
  const [sellerData, setSellerData] = useState<any>(null);
  const [isFrozen, setIsFrozen] = useState(false);
  const [freezeReason, setFreezeReason] = useState<string>('');
  const [cancellingWithdrawal, setCancellingWithdrawal] = useState<string | null>(null);
  const [topupAmount, setTopupAmount] = useState('');
  const [topupProcessing, setTopupProcessing] = useState(false);
  const [feeSettings, setFeeSettings] = useState<FeeSettings>({
    platformFeePercentage: 20,
    sellerCommissionPercentage: 80,
    taxPercentage: 0,
    paymentGatewayFeePercentage: 2.36,
  });
  const [expandedBreakdown, setExpandedBreakdown] = useState<string | null>(null);
  const [salesWithBreakdown, setSalesWithBreakdown] = useState<any[]>([]);

  const fetchWalletData = async () => {
    if (!user?.id) return;
    setLoading(true);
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

      const { data: u } = await robustFetch<any>(supabase.from('users').select('*').eq('id', user.id).single());
      setBalance(u?.wallet_balance || 0);
      setSellerData(u);
      setIsFrozen(u?.wallet_frozen || false);
      
      // Get freeze reason directly from user record
      if (u?.wallet_frozen) {
        setFreezeReason(u?.wallet_freeze_reason || 'No reason provided');
      } else {
        setFreezeReason('');
      }

      const { data: wData, error: wError } = await robustFetch<any[]>(
        supabase.from('withdrawals')
        .select('id, seller_id, amount, status, payout_method, payout_details, payment_ref, reason, created_at')
        .eq('seller_id', user.id)
        .order('created_at', { ascending: false })
      );
      
      if (wError) {
        console.error('Withdrawals fetch error:', wError);
      }
      
      const { data: myProducts } = await robustFetch<any[]>(supabase.from('products').select('id, title').eq('seller_id', user.id));

      const { data: logData, error: logError } = await robustFetch<any[]>(
        supabase
          .from('admin_wallet_logs')
          .select('id, seller_id, amount, type, reason, razorpay_payment_id, admin_id, created_at')
          .eq('seller_id', user.id)
          .order('created_at', { ascending: false })
      );
      if (logError) {
        console.warn('Admin wallet logs fetch error:', logError);
      }
      console.log('💾 Admin wallet logs fetched:', logData?.length || 0, 'records');

      let ordersData: any[] = [];
      if (myProducts && myProducts.length > 0) {
        const productIds = myProducts.map(p => p.id);
        const { data: oData } = await robustFetch<any[]>(supabase.from('orders').select('*, product:products(title)').in('product_id', productIds).eq('status', 'paid'));
        if (oData) ordersData = oData;
      }

      // Calculate breakdown for each sale
      const salesBreakdownList = ordersData.map(o => {
        const salePrice = o.final_price || o.unit_price || 0;
        const breakdown = calculateEarningsBreakdown(salePrice, feeSettings || {
          platformFeePercentage: 20,
          sellerCommissionPercentage: 80,
          taxPercentage: 0,
          paymentGatewayFeePercentage: 2.36,
        });
        return {
          ...o,
          breakdown,
          title: Array.isArray(o.product) ? o.product[0]?.title : o.product?.title,
        };
      });
      setSalesWithBreakdown(salesBreakdownList);

      const allTransactions: Transaction[] = [];
      
      if (wData) {
        wData.forEach(w => {
            allTransactions.push({ 
                id: w.id, original_id: w.id, type: 'debit', amount: w.amount, date: w.created_at, status: w.status, 
                description: `Withdrawal via ${w.payout_method?.toUpperCase() || 'Bank'}`,
                payout_details: w.payout_details, payment_ref: w.payment_ref, reason: w.reason
            });
        });
      }
      
      if (ordersData) {
        ordersData.forEach(o => {
            const title = Array.isArray(o.product) ? o.product[0]?.title : o.product?.title;
            // Only add to transactions if admin has released payment
            if (o.payout_status === 'released') {
              const earnedAmount = Number(o.seller_earnings) || 0;
              if (earnedAmount > 0) {
                allTransactions.push({ 
                    id: o.id, type: 'credit', amount: earnedAmount, 
                    date: o.created_at, status: 'completed', description: `Sale: ${title || 'Product'}` 
                });
              }
            }
        });
      }

      if (logData) {
        console.log('📝 Processing', logData.length, 'logs');
        logData.forEach((log, idx) => {
          const logType = log.type === 'credit' ? 'credit' : 'debit';
          const fallbackReason = log.type === 'freeze'
            ? 'Wallet frozen by admin'
            : log.type === 'unfreeze'
              ? 'Wallet unfrozen by admin'
              : 'Wallet update';

          console.log(`  Log ${idx + 1}:`, {
            id: log.id,
            type: logType,
            amount: log.amount,
            reason: log.reason,
            created_at: log.created_at
          });

          allTransactions.push({
            id: log.id,
            type: logType,
            amount: Number(log.amount || 0),
            date: log.created_at,
            status: 'completed',
            description: log.reason || fallbackReason,
            razorpay_payment_id: log.razorpay_payment_id
          });
        });
      } else {
        console.log('⚠️ No logs data available');
      }

      allTransactions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setTransactions(allTransactions);
      console.log('Seller Wallet - Total Transactions:', allTransactions.length, {
        withdrawals: wData?.length || 0,
        sales: ordersData?.length || 0,
        wallet_logs: logData?.length || 0
      });
    } catch (err) { 
      console.error('Error fetching wallet data:', err); 
    } finally { 
      setLoading(false); 
    }
  };

  useEffect(() => { fetchWalletData(); }, [user]);

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Check if wallet is frozen
    if (isFrozen) {
      toast.error('Your wallet is frozen by admin. Withdrawals are not allowed.');
      return;
    }
    
    const amt = Number(amount);
    if (amt < MIN_WITHDRAWAL_AMOUNT) return toast.error(`Minimum ₹${MIN_WITHDRAWAL_AMOUNT} required`);
    if (amt > balance) return toast.error("Insufficient balance");
    
    if (paymentMethod === 'upi' && !sellerData?.upi_id) return toast.error("Please add UPI ID in your Profile first.");
    if (paymentMethod === 'bank' && !sellerData?.bank_account_no) return toast.error("Please add Bank Details in your Profile first.");

    // Format the current details to save them permanently in the history
    const details = paymentMethod === 'upi' 
        ? `UPI ID: ${sellerData.upi_id}` 
        : `A/C: ${sellerData.bank_account_no} | IFSC: ${sellerData.bank_ifsc} | Bank: ${sellerData.bank_name}`;

    setProcessing(true);
    try {
      const { error } = await supabase.from('withdrawals').insert({ 
          seller_id: user?.id, amount: amt, status: 'pending', payout_method: paymentMethod, payout_details: details 
      });
      if (error) throw error;
      
      const newBal = balance - amt;
      await supabase.from('users').update({ wallet_balance: newBal }).eq('id', user?.id);
      
      toast.success(`Withdrawal Requested Successfully!`);
      setAmount(''); fetchWalletData(); 
    } catch (err: any) { toast.error(err.message); } finally { setProcessing(false); }
  };

  const cancelWithdrawal = async (wId: string, amt: number) => {
      if (isFrozen) {
        toast.error('Your wallet is frozen. Cannot cancel withdrawals.');
        return;
      }
      
      if (cancellingWithdrawal) {
        toast.error('Already processing another cancellation...');
        return;
      }
      
      if(!window.confirm("Are you sure you want to cancel this request?")) return;
      
      setCancellingWithdrawal(wId);
      try {
          // Step 1: Verify withdrawal exists and is still PENDING
          const { data: withdrawal, error: fetchErr } = await supabase
            .from('withdrawals')
            .select('id, status, amount')
            .eq('id', wId)
            .single();
          
          if (fetchErr || !withdrawal) {
            console.error('Fetch error:', fetchErr);
            throw new Error('Withdrawal request not found');
          }
          
          console.log('Current withdrawal status:', withdrawal.status);
          
          // Step 2: CHECK STATUS - prevent cancelling non-pending withdrawals
          if (withdrawal.status !== 'pending') {
            toast.error(`Cannot cancel. Already ${withdrawal.status}.`);
            setCancellingWithdrawal(null);
            return;
          }
          
          // Step 3: Update withdrawal status to 'cancelled'
          const { error: cancelErr } = await supabase
            .from('withdrawals')
            .update({ status: 'cancelled', reason: 'Cancelled by seller' })
            .eq('id', wId);
          
          if (cancelErr) {
            console.error('Update error:', cancelErr);
            throw new Error('Cannot update withdrawal: ' + cancelErr.message);
          }
          
          // Step 4: Wait a moment for database to sync
          await new Promise(resolve => setTimeout(resolve, 500));
          
          // Step 5: Verify withdrawal was actually updated
          const { data: verifyWithdrawal, error: verifyErr } = await supabase
            .from('withdrawals')
            .select('status')
            .eq('id', wId)
            .single();
          
          console.log('Verify result:', verifyWithdrawal);
          
          if (verifyErr) {
            console.error('Verify error:', verifyErr);
            throw new Error('Could not verify cancellation');
          }
          
          if (verifyWithdrawal?.status !== 'cancelled') {
            console.error('Status is still:', verifyWithdrawal?.status);
            throw new Error('Withdrawal was not cancelled. Check permissions or try again.');
          }
          
          // Step 6: Get current wallet balance
          const { data: userBal, error: balErr } = await supabase
            .from('users')
            .select('wallet_balance')
            .eq('id', user?.id)
            .single();
          
          if (balErr) throw new Error('Cannot fetch wallet');
          
          // Step 7: Update wallet
          const newBal = (userBal?.wallet_balance || 0) + amt;
          const { error: walletErr } = await supabase
            .from('users')
            .update({ wallet_balance: newBal })
            .eq('id', user?.id);
          
          if (walletErr) throw new Error('Failed to refund wallet');
          
          toast.success("Withdrawn cancelled. Amount refunded!");
          fetchWalletData();
          
      } catch (err: any) {
          toast.error(err.message || 'Failed to cancel withdrawal');
          console.error('Cancel error:', err);
      } finally {
          setCancellingWithdrawal(null);
      }
  };

  const handleWalletTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const amt = Number(topupAmount);
    if (amt < MIN_TOPUP_AMOUNT) return toast.error(`Minimum ₹${MIN_TOPUP_AMOUNT} required`);
    if (amt > MAX_TOPUP_AMOUNT) return toast.error("Maximum ₹50,000 per transaction");
    
    setTopupProcessing(true);
    try {
      // Fetch Razorpay key from settings
      const { data: keySetting } = await supabase
        .from('settings')
        .select('value')
        .eq('key', 'razorpay_key_id')
        .maybeSingle();

      if (!keySetting?.value || keySetting.value.includes('your_key_here')) {
        toast.error('Payment gateway is not configured by administrator');
        setTopupProcessing(false);
        return;
      }

      // Load Razorpay script
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      document.body.appendChild(script);

      script.onload = async () => {
        try {
          const razorpay = (window as any).Razorpay;
          
          const options = {
            key: keySetting.value,
            amount: amt * 100, // Convert to paise
            currency: 'INR',
            name: 'Fresh Mart',
            description: 'Wallet Top-up',
            notes: {
              user_id: user?.id,
              wallet_topup: 'true'
            },
            handler: async (response: any) => {
              try {
                console.log('🔔 Payment handler triggered:', {
                  payment_id: response.razorpay_payment_id,
                  user_id: user?.id,
                  amount: amt
                });

                if (!user?.id) {
                  toast.error('User not authenticated');
                  setTopupProcessing(false);
                  return;
                }

                // Step 1: Fetch current balance
                const { data: userData, error: fetchErr } = await supabase
                  .from('users')
                  .select('wallet_balance')
                  .eq('id', user.id)
                  .single();

                if (fetchErr || !userData) {
                  console.error('❌ Fetch failed:', fetchErr);
                  toast.error('Failed to fetch wallet');
                  setTopupProcessing(false);
                  return;
                }

                const newBalance = Number(userData.wallet_balance || 0) + amt;
                console.log('💵 Current balance:', userData.wallet_balance, '→ New balance:', newBalance);

                // Step 2: Update wallet balance
                const { error: updateErr } = await supabase
                  .from('users')
                  .update({ wallet_balance: newBalance })
                  .eq('id', user.id);

                if (updateErr) {
                  console.error('❌ Update failed:', updateErr);
                  toast.error('Wallet update failed: ' + updateErr.message);
                  setTopupProcessing(false);
                  return;
                }

                console.log('✅ Wallet balance updated');

                // Step 3: Verify update
                const { data: verifyData }: any = await supabase
                  .from('users')
                  .select('wallet_balance')
                  .eq('id', user.id)
                  .single();

                console.log('🔍 Verify balance:', verifyData?.wallet_balance);

                // Step 4: Log transaction (non-critical)
                console.log('📝 Attempting to insert into admin_wallet_logs:', {
                  seller_id: user.id,
                  type: 'credit',
                  amount: amt,
                  razorpay_payment_id: response.razorpay_payment_id
                });

                await supabase
                  .from('admin_wallet_logs')
                  .insert({
                    seller_id: user.id,
                    type: 'credit',
                    amount: amt,
                    reason: `Wallet top-up via Razorpay`,
                    razorpay_payment_id: response.razorpay_payment_id,
                    admin_id: null
                  })
                  .then(({ error: logErr, data: logData }) => {
                    if (logErr) {
                      console.error('❌ Log insert error:', logErr);
                    } else {
                      console.log('✅ Log inserted successfully:', logData);
                    }
                  }, (err: any) => {
                    console.error('❌ Log insert exception:', err);
                  });

                // Step 5: Refresh and show success
                toast.success(`✅ ₹${amt} added to wallet!`);
                setTopupAmount('');
                setTopupProcessing(false);
                
                setTimeout(() => {
                  fetchWalletData();
                }, 500);

                console.log('🎉 Payment completed successfully!');
              } catch (err: any) {
                console.error('❌ Error:', err);
                toast.error('Error: ' + (err.message || 'Unknown error'));
                setTopupProcessing(false);
              }
            },
            prefill: {
              email: sellerData?.email || '',
              contact: sellerData?.phone || ''
            },
            theme: {
              color: '#2874f0'
            },
            modal: {
              ondismiss: () => {
                setTopupProcessing(false);
                toast.error('Payment cancelled');
              }
            }
          };

          const razorpayInstance = new razorpay(options);
          razorpayInstance.open();
        } catch (err) {
          console.error('Razorpay error:', err);
          toast.error('Failed to open payment gateway');
          setTopupProcessing(false);
        }
      };

      script.onerror = () => {
        toast.error('Failed to load Razorpay SDK');
        setTopupProcessing(false);
      };
    } catch (err: any) {
      toast.error(err.message || 'Failed to initiate top-up');
      setTopupProcessing(false);
    }
  };

  const filteredTransactions = transactions.filter(t => filter === 'all' || t.type === filter);
  
  console.log('Seller Wallet Render:', {
    totalTransactions: transactions.length,
    filteredTransactions: filteredTransactions.length,
    currentFilter: filter,
    loading
  });

  if (loading) return <div className="py-20 flex justify-center"><i className="fas fa-circle-notch fa-spin text-3xl text-[#2874f0]"></i></div>;

  return (
    <div className="max-w-6xl mx-auto px-4 pb-12">

      {/* Wallet Frozen Alert */}
      {isFrozen && (
        <div className="mb-8 bg-gradient-to-r from-red-500 to-orange-500 rounded-[2rem] p-6 text-white shadow-xl border-2 border-red-600">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center flex-shrink-0">
              <i className="fas fa-lock text-2xl"></i>
            </div>
            <div className="flex-1">
              <h3 className="text-xl font-black mb-2 flex items-center gap-2">
                <i className="fas fa-exclamation-triangle"></i>
                Wallet Frozen by Administrator
              </h3>
              <p className="text-sm font-bold opacity-90 mb-3">
                Your wallet has been frozen. You cannot make withdrawals or cancel pending requests until it is unfrozen.
              </p>
              {freezeReason && (
                <div className="bg-white/20 backdrop-blur rounded-xl p-4 border border-white/30">
                  <p className="text-[10px] font-black uppercase tracking-widest opacity-80 mb-1">Admin Provided Reason</p>
                  <p className="text-sm font-bold">{freezeReason}</p>
                </div>
              )}
              <p className="text-xs font-bold opacity-75 mt-3">
                <i className="fas fa-info-circle mr-1"></i>
                Please contact support or admin for assistance to resolve this issue.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left: Wallet Actions */}
        <div className="lg:col-span-1 space-y-6">
          
          {/* Top-up Card */}
          <div className="bg-gradient-to-br from-emerald-500 to-green-600 p-8 rounded-[2rem] text-white shadow-xl relative overflow-hidden">
            <i className="fas fa-plus-circle absolute -right-6 -bottom-6 text-9xl opacity-10 rotate-12"></i>
            <div className="relative z-10">
              <h3 className="text-xs font-bold uppercase mb-3 text-green-100">
                <i className="fas fa-wallet mr-2"></i> 
                Add Money to Wallet
              </h3>
              <p className="text-[10px] text-green-50 mb-4 font-medium">Quickly top-up your wallet balance</p>
              
              <form onSubmit={handleWalletTopup} className="flex flex-col gap-3">
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-300">₹</span>
                  <input 
                    type="number" 
                    value={topupAmount} 
                    onChange={e => setTopupAmount(e.target.value)} 
                    placeholder={`Min. ${MIN_TOPUP_AMOUNT}`} 
                    className="w-full pl-8 pr-4 py-3 rounded-xl text-sm font-bold text-gray-900 outline-none bg-white focus:ring-2 focus:ring-green-300 transition-all" 
                    required 
                    disabled={topupProcessing} 
                    min={MIN_TOPUP_AMOUNT}
                    max={MAX_TOPUP_AMOUNT}
                  />
                </div>
                <p className="text-[9px] text-green-50 opacity-75">₹{MIN_TOPUP_AMOUNT} - ₹{MAX_TOPUP_AMOUNT.toLocaleString()} per transaction</p>
                <button 
                  type="submit" 
                  disabled={topupProcessing || !topupAmount} 
                  className="w-full bg-white text-green-600 py-3 rounded-xl font-black text-xs uppercase hover:bg-gray-50 disabled:opacity-70 disabled:cursor-not-allowed transition-all shadow-md mt-2"
                >
                  {topupProcessing ? <><i className="fas fa-circle-notch fa-spin mr-2"></i>Processing...</> : <><i className="fas fa-credit-card mr-2"></i>Pay with Razorpay</>}
                </button>
              </form>
            </div>
          </div>

          {/* Withdraw Card */}
          <div className={`bg-gradient-to-br ${isFrozen ? 'from-gray-500 to-gray-600' : 'from-[#2874f0] to-[#1a5abf]'} p-8 rounded-[2rem] text-white shadow-xl relative overflow-hidden transition-all`}>
            <i className="fas fa-wallet absolute -right-6 -bottom-6 text-9xl opacity-10 rotate-12"></i>
            <div className="relative z-10">
              <div className="flex items-center justify-between mb-2">
                <p className={`text-[10px] font-black uppercase tracking-[0.2em] ${isFrozen ? 'text-gray-200' : 'text-blue-200'}`}>Available Balance</p>
                {isFrozen && (
                  <div className="bg-red-500/30 border border-red-400/40 px-2 py-1 rounded-lg flex items-center gap-1">
                    <i className="fas fa-lock text-[10px]"></i>
                    <span className="text-[9px] font-black uppercase tracking-wide">Frozen</span>
                  </div>
                )}
              </div>
              <h2 className="text-5xl font-black mb-8">₹{balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}</h2>
              
              <div className="bg-white/10 p-5 rounded-2xl backdrop-blur-sm border border-white/20">
                <h3 className="text-xs font-bold uppercase mb-3 text-blue-100">
                  <i className="fas fa-money-bill-transfer mr-2"></i> 
                  Request Payout
                  {isFrozen && <i className="fas fa-lock ml-2 text-orange-300"></i>}
                </h3>
                {isFrozen && (
                  <div className="bg-red-500/20 border border-red-400/30 rounded-xl p-3 mb-3">
                    <p className="text-[10px] font-black uppercase tracking-wide text-red-100">
                      <i className="fas fa-ban mr-1"></i> Withdrawals Disabled
                    </p>
                  </div>
                )}
                <form onSubmit={handleWithdraw} className="flex flex-col gap-3">
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-500">₹</span>
                    <input type="number" value={amount} onChange={e => setAmount(e.target.value)} placeholder={`Min. ${MIN_WITHDRAWAL_AMOUNT}`} min={MIN_WITHDRAWAL_AMOUNT} className="w-full pl-8 pr-4 py-3 rounded-xl text-sm font-bold text-gray-900 outline-none bg-white focus:ring-2 focus:ring-blue-300 transition-all" required disabled={processing} />
                  </div>
                  <div className="flex bg-white/20 p-1 rounded-lg">
                    <button type="button" onClick={() => setPaymentMethod('upi')} className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-all ${paymentMethod === 'upi' ? 'bg-white text-[#2874f0]' : 'text-white hover:bg-white/10'}`}>UPI</button>
                    <button type="button" onClick={() => setPaymentMethod('bank')} className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-all ${paymentMethod === 'bank' ? 'bg-white text-[#2874f0]' : 'text-white hover:bg-white/10'}`}>Bank Transfer</button>
                  </div>
                  <button type="submit" disabled={processing || balance < MIN_WITHDRAWAL_AMOUNT || isFrozen} className="w-full bg-white text-[#2874f0] py-3 rounded-xl font-black text-xs uppercase hover:bg-gray-50 disabled:opacity-70 disabled:cursor-not-allowed transition-all shadow-md mt-2">
                    {processing ? <i className="fas fa-circle-notch fa-spin"></i> : isFrozen ? <><i className="fas fa-lock mr-2"></i>Wallet Frozen</> : `Withdraw via ${paymentMethod.toUpperCase()}`}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>

        {/* Right: History */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-[2rem] p-6 border border-gray-100 shadow-sm h-full min-h-[500px] flex flex-col">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4 border-b border-gray-100 pb-4">
              <div>
                <h3 className="font-black text-xl italic text-gray-800">Transaction History</h3>
                <p className="text-xs text-gray-500 font-medium">Track your earnings and withdrawals</p>
              </div>
              <div className="flex bg-gray-100 p-1 rounded-xl">
                <button onClick={() => setFilter('all')} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${filter === 'all' ? 'bg-white text-gray-900 shadow' : 'text-gray-500'}`}>All</button>
                <button onClick={() => setFilter('credit')} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${filter === 'credit' ? 'bg-white text-emerald-600 shadow' : 'text-gray-500'}`}>Credits</button>
                <button onClick={() => setFilter('debit')} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${filter === 'debit' ? 'bg-white text-red-600 shadow' : 'text-gray-500'}`}>Debits</button>
              </div>
            </div>

            <div className="flex-grow overflow-y-auto space-y-4 custom-scrollbar pr-2">
              {filteredTransactions.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-gray-400 py-12">
                  <i className="fas fa-receipt text-4xl mb-3 opacity-20"></i>
                  <p className="text-sm font-bold">No transactions found</p>
                </div>
              ) : (
                filteredTransactions.map(t => (
                  <div key={t.id} className="flex flex-col p-4 bg-gray-50/50 hover:bg-gray-50 rounded-2xl border border-gray-100 transition-colors">
                    
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                            <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm ${t.type === 'credit' ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                                <i className={`fas ${t.type === 'credit' ? 'fa-arrow-down' : 'fa-arrow-up'}`}></i>
                            </div>
                            <div>
                                <p className="font-bold text-sm text-gray-800 line-clamp-1">{t.description}</p>
                                <div className="flex items-center gap-2 mt-0.5">
                                    <p className="text-[10px] text-gray-500 font-medium">{new Date(t.date).toLocaleString()}</p>
                                    <span className="text-gray-300">•</span>
                                    <span className="text-[10px] font-mono text-gray-400">ID: {t.id.split('-')[0]}</span>
                                </div>
                            </div>
                        </div>
                        <div className="text-right pl-4">
                            <p className={`font-black text-sm md:text-base ${t.type === 'credit' ? 'text-emerald-600' : 'text-red-600'}`}>
                                {t.type === 'credit' ? '+' : '-'} ₹{t.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </p>
                            <span className={`inline-block mt-1 text-[9px] font-black uppercase px-2 py-0.5 rounded ${
                                t.status === 'completed' || t.status === 'released' ? 'bg-emerald-100/50 text-emerald-700' : t.status === 'pending' ? 'bg-amber-100 text-amber-700' : t.status === 'approved' ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'
                            }`}>
                                {t.status === 'released' ? 'completed' : t.status}
                            </span>
                        </div>
                    </div>

                    {/* Additional Details For Withdrawals (Debits) */}
                    {t.type === 'debit' && (
                        <div className="mt-3 pt-3 border-t border-gray-100/80">
                            {t.payout_details && (
                                <p className="text-[11px] font-mono text-gray-600 bg-white p-2 rounded-lg border border-gray-100 mb-2">
                                    <strong className="text-gray-400 uppercase tracking-widest text-[9px]">To:</strong> {t.payout_details}
                                </p>
                            )}
                            
                            {t.status === 'completed' && t.payment_ref && (
                                <p className="text-[10px] font-black text-emerald-600 flex items-center gap-1">
                                    <i className="fas fa-check-circle"></i> Bank Ref: {t.payment_ref}
                                </p>
                            )}

                            {(t.status === 'rejected' || t.status === 'cancelled') && t.reason && (
                                <p className="text-[10px] font-black text-red-500 flex items-center gap-1">
                                    <i className="fas fa-info-circle"></i> Reason: {t.reason}
                                </p>
                            )}

                            {t.status === 'pending' && (
                                <div className="flex justify-end mt-2">
                                    <button 
                                      onClick={() => cancelWithdrawal(t.original_id!, t.amount)} 
                                      disabled={isFrozen || cancellingWithdrawal === t.original_id}
                                      className="text-[10px] font-black uppercase text-red-500 hover:text-red-600 hover:underline px-3 py-1 disabled:opacity-40 disabled:cursor-not-allowed disabled:no-underline"
                                      title={isFrozen ? 'Wallet is frozen - cannot cancel' : 'Cancel this withdrawal request'}
                                    >
                                        {cancellingWithdrawal === t.original_id ? <><i className="fas fa-circle-notch fa-spin mr-1"></i>Cancelling...</> : isFrozen ? <><i className="fas fa-lock mr-1"></i>Locked</> : 'Cancel Request'}
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Additional Details For Wallet Top-ups (Credits with razorpay_payment_id) */}
                    {t.type === 'credit' && t.razorpay_payment_id && (
                        <div className="mt-3 pt-3 border-t border-gray-100/80">
                            <p className="text-[10px] font-black text-blue-600 flex items-center gap-1">
                                <i className="fas fa-receipt"></i> Payment ID: <span className="font-mono">{t.razorpay_payment_id}</span>
                            </p>
                        </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
