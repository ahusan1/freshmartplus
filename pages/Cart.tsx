import React, { useContext, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthContext } from '../App.tsx';
import { toast } from 'react-hot-toast';
import { supabase } from '../lib/supabase.ts';
import { clearPendingResumeAction, getCurrentPath, getPendingResumeAction, setPendingResumeAction, withQueryParams } from '../lib/loginRedirect.ts';
import { ensureRazorpayLoaded } from '../lib/razorpay.ts';
import { fetchAdminSettings } from '../lib/settingsManager.ts';
import { calculateEarningsBreakdown } from '../lib/earningsCalculator.ts';
import { SavedAddress, ShippingAddress } from '../types.ts';

const DEFAULT_ADDRESS = {
  full_name: '',
  phone: '',
  address_line_1: '',
  address_line_2: '',
  landmark: '',
  city: '',
  state: '',
  pincode: ''
};

const DELIVERY_SLOTS = [
  'Express in 30-45 mins',
  'Today 6 PM - 8 PM',
  'Tomorrow 7 AM - 9 AM'
];

const MAX_SUBSTITUTE_PRICE_DELTA_PERCENT = 25;
const AUTO_SUBSTITUTE_PRICE_DELTA_PERCENT = 6;
type SubstitutePreference = 'same_seller' | 'cheapest' | 'premium';

const resolveEtaFromPincode = (pincode: string, slot: string) => {
  const clean = String(pincode || '').replace(/\D/g, '');
  const localBand = clean.length === 6 ? Number(clean.slice(-2)) : null;

  if (slot === DELIVERY_SLOTS[1]) return { label: '2-4 hrs', zone: 'Scheduled lane' };
  if (slot === DELIVERY_SLOTS[2]) return { label: 'Next day 7-9 AM', zone: 'Morning lane' };

  if (localBand === null || Number.isNaN(localBand)) {
    return { label: '20-35 min', zone: 'Express lane' };
  }
  if (localBand <= 25) return { label: '12-22 min', zone: 'Hyperlocal lane' };
  if (localBand <= 60) return { label: '18-30 min', zone: 'Core lane' };
  return { label: '25-40 min', zone: 'Edge lane' };
};

export const Cart: React.FC = () => {
  const { cart, addToCart, removeFromCart, updateCartQuantity, clearCart, user, refreshPurchases } = useContext(AuthContext);
  const [processing, setProcessing] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<any | null>(null);
  const [replacementSuggestions, setReplacementSuggestions] = useState<Array<{ missingItem: any; substitute: any; reason: string }>>([]);
  const [replacementAudit, setReplacementAudit] = useState<Array<{ missingTitle: string; substituteTitle: string; quantity: number; deltaPercent: number; mode: 'auto' | 'manual' }>>([]);
  const [autoSubstituteEnabled, setAutoSubstituteEnabled] = useState(true);
  const [substitutePreference, setSubstitutePreference] = useState<SubstitutePreference>('same_seller');
  const [checkingSubstitutions, setCheckingSubstitutions] = useState(false);
  const [shippingAddress, setShippingAddress] = useState<ShippingAddress>(DEFAULT_ADDRESS);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [addressLabel, setAddressLabel] = useState('Home');
  const [selectedSlot, setSelectedSlot] = useState(DELIVERY_SLOTS[0]);
  const [paymentMethod, setPaymentMethod] = useState<'online' | 'cod'>('online');
  const [savingAddress, setSavingAddress] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  // Dynamic Price Calculations
  const subtotal = cart.reduce((acc, item) => acc + (Number(item.price || 0) * Number(item.quantity || 1)), 0);
  const originalTotal = cart.reduce((acc, item) => acc + (Number(item.original_price || item.price || 0) * Number(item.quantity || 1)), 0);
  const totalItems = cart.reduce((acc, item) => acc + Number(item.quantity || 1), 0);
  const savings = Math.max(0, originalTotal - subtotal);
  const couponDiscount = useMemo(() => {
    if (!appliedCoupon || subtotal <= 0) return 0;
    if (subtotal < Number(appliedCoupon.min_cart_value || 0)) return 0;
    const percentDiscount = Number(appliedCoupon.discount_percent || 0) > 0
      ? (subtotal * Number(appliedCoupon.discount_percent)) / 100
      : 0;
    const flatDiscount = Number(appliedCoupon.discount_amount || 0) > 0
      ? Number(appliedCoupon.discount_amount)
      : 0;
    let discount = percentDiscount > 0 ? percentDiscount : flatDiscount;
    const maxDiscount = Number(appliedCoupon.max_discount || 0);
    if (maxDiscount > 0) discount = Math.min(discount, maxDiscount);
    return Math.min(subtotal, Math.max(0, Number(discount.toFixed(2))));
  }, [appliedCoupon, subtotal]);
  const total = Math.max(0, Number((subtotal - couponDiscount).toFixed(2)));
  const etaPromise = resolveEtaFromPincode(shippingAddress.pincode, selectedSlot);
  const currentEta = etaPromise.label;
  const replacementSummary = useMemo(() => {
    return replacementAudit.reduce(
      (acc, entry) => {
        if (entry.mode === 'auto') acc.auto += 1;
        if (entry.mode === 'manual') acc.manual += 1;
        acc.qty += Number(entry.quantity || 0);
        return acc;
      },
      { auto: 0, manual: 0, qty: 0 }
    );
  }, [replacementAudit]);

  const applyCoupon = async () => {
    const normalizedCode = couponInput.trim().toUpperCase();
    if (!normalizedCode) {
      toast.error('Enter a coupon code');
      return;
    }

    setCouponLoading(true);
    try {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabase
        .from('coupons')
        .select('*')
        .eq('code', normalizedCode)
        .eq('is_active', true)
        .or(`valid_until.is.null,valid_until.gte.${nowIso}`)
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error('Invalid or expired coupon code');
      if (subtotal < Number(data.min_cart_value || 0)) {
        throw new Error(`Cart total should be at least ₹${Number(data.min_cart_value || 0)}`);
      }
      if (data.usage_limit && Number(data.used_count || 0) >= Number(data.usage_limit)) {
        throw new Error('Coupon usage limit reached');
      }

      setAppliedCoupon(data);
      toast.success(`Coupon ${normalizedCode} applied`);
    } catch (err: any) {
      setAppliedCoupon(null);
      toast.error(err.message || 'Unable to apply coupon');
    } finally {
      setCouponLoading(false);
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
  };

  const computePriceDeltaPercent = (basePrice: number, candidatePrice: number) => {
    const safeBase = Number(basePrice || 0);
    if (!Number.isFinite(safeBase) || safeBase <= 0) return 0;
    return Math.abs(((Number(candidatePrice || 0) - safeBase) / safeBase) * 100);
  };

  const hasBrandLikeMatch = (titleA: string, titleB: string) => {
    const normalize = (v: string) => String(v || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
    const aWords = normalize(titleA).split(/\s+/).filter(Boolean);
    const bWords = normalize(titleB).split(/\s+/).filter(Boolean);
    if (aWords.length === 0 || bWords.length === 0) return false;
    return aWords[0].length > 2 && aWords[0] === bWords[0];
  };

  const rankCandidate = (missingItem: any, candidate: any) => {
    const delta = computePriceDeltaPercent(Number(missingItem?.price || 0), Number(candidate?.price || 0));
    const sameSellerBoost = String(candidate?.seller_id || '') === String(missingItem?.seller_id || '') ? -8 : 0;
    if (substitutePreference === 'cheapest') {
      return Number(candidate?.price || 0) + delta * 0.25;
    }
    if (substitutePreference === 'premium') {
      return -(Number(candidate?.price || 0)) + delta * 0.2;
    }
    return delta + sameSellerBoost;
  };

  const ensureCartStockOrSuggest = async (): Promise<boolean> => {
    if (cart.length === 0) return false;

    setCheckingSubstitutions(true);
    try {
      const uniqueIds = [...new Set(cart.map((item) => item.id))];
      const { data: stockRows, error: stockError } = await supabase
        .from('products')
        .select('id,title,preview_image,price,original_price,category,seller_id,is_enabled,is_verified,stock_qty')
        .in('id', uniqueIds);

      if (stockError) throw stockError;

      const stockMap = new Map((stockRows || []).map((row: any) => [row.id, row]));
      const unavailable = cart.filter((item) => {
        const live = stockMap.get(item.id);
        if (!live) return true;
        if (live.is_enabled === false || live.is_verified === false) return true;
        const liveStock = Number(live.stock_qty ?? -1);
        if (Number.isFinite(liveStock) && liveStock >= 0 && liveStock <= 0) return true;
        const requestedQty = Math.max(1, Number(item.quantity || 1));
        if (Number.isFinite(liveStock) && liveStock >= 0 && requestedQty > liveStock) return true;
        return false;
      });

      if (unavailable.length === 0) {
        setReplacementSuggestions([]);
        return true;
      }

      const suggestionRows = await Promise.all(
        unavailable.map(async (missingItem) => {
          const { data: candidates, error } = await supabase
            .from('products')
            .select('id,title,preview_image,price,original_price,category,seller_id,is_enabled,is_verified,stock_qty')
            .eq('category', missingItem.category)
            .eq('is_enabled', true)
            .eq('is_verified', true)
            .gt('stock_qty', 0)
            .neq('id', missingItem.id)
            .order('created_at', { ascending: false })
            .limit(10);

          if (error || !candidates || candidates.length === 0) {
            return {
              missingItem,
              substitute: null,
              reason: 'No in-stock substitute found in this category'
            };
          }

          const guardedCandidates = [...candidates].filter((candidate: any) => {
            const delta = computePriceDeltaPercent(Number(missingItem.price || 0), Number(candidate.price || 0));
            return delta <= MAX_SUBSTITUTE_PRICE_DELTA_PERCENT;
          });

          if (guardedCandidates.length === 0) {
            return {
              missingItem,
              substitute: null,
              reason: `No substitute within ${MAX_SUBSTITUTE_PRICE_DELTA_PERCENT}% price guard`
            };
          }

          const nearest = guardedCandidates.sort(
            (a: any, b: any) => rankCandidate(missingItem, a) - rankCandidate(missingItem, b)
          )[0];
          const deltaPercent = computePriceDeltaPercent(Number(missingItem.price || 0), Number(nearest.price || 0));
          const autoSafe = autoSubstituteEnabled && hasBrandLikeMatch(missingItem.title, nearest.title) && deltaPercent <= AUTO_SUBSTITUTE_PRICE_DELTA_PERCENT;

          return {
            missingItem,
            substitute: nearest,
            reason: autoSafe ? 'Auto-swapped: close brand and price match' : `Current item is low or out of stock (${substitutePreference.replace('_', ' ')})`,
            autoSafe,
            deltaPercent
          };
        })
      );

      const autoRows = suggestionRows.filter((entry: any) => entry.substitute && entry.autoSafe);
      autoRows.forEach((entry: any) => {
        const qty = Math.max(1, Number(entry.missingItem?.quantity || 1));
        removeFromCart(entry.missingItem.id);
        for (let i = 0; i < qty; i++) {
          addToCart(entry.substitute);
        }
      });

      if (autoRows.length > 0) {
        setReplacementAudit((prev) => [
          ...autoRows.map((entry: any) => ({
            missingTitle: entry.missingItem.title,
            substituteTitle: entry.substitute.title,
            quantity: Math.max(1, Number(entry.missingItem?.quantity || 1)),
            deltaPercent: Number(Number(entry.deltaPercent || 0).toFixed(1)),
            mode: 'auto' as const,
          })),
          ...prev,
        ].slice(0, 8));
      }

      const validSuggestions = suggestionRows.filter((entry: any) => entry.substitute && !entry.autoSafe);
      setReplacementSuggestions(validSuggestions as Array<{ missingItem: any; substitute: any; reason: string }>);

      if (validSuggestions.length === 0 && autoRows.length === 0) {
        toast.error('Some products are unavailable and no substitute was found. Please update your cart.');
      } else if (validSuggestions.length > 0) {
        toast('We found instant substitutes for unavailable items.', { icon: '⚡' });
      } else {
        toast.success('Auto replacement applied for best matching items. Tap checkout again to continue.');
      }
      return false;
    } catch (error: any) {
      toast.error(error.message || 'Unable to validate stock right now');
      return false;
    } finally {
      setCheckingSubstitutions(false);
    }
  };

  const applySuggestedReplacement = (entry: { missingItem: any; substitute: any; reason: string }) => {
    const qty = Math.max(1, Number(entry.missingItem?.quantity || 1));
    const deltaPercent = computePriceDeltaPercent(Number(entry.missingItem?.price || 0), Number(entry.substitute?.price || 0));
    removeFromCart(entry.missingItem.id);
    for (let i = 0; i < qty; i++) {
      addToCart(entry.substitute);
    }
    setReplacementAudit((prev) => ([
      {
        missingTitle: entry.missingItem.title,
        substituteTitle: entry.substitute.title,
        quantity: qty,
        deltaPercent: Number(deltaPercent.toFixed(1)),
        mode: 'manual',
      },
      ...prev,
    ].slice(0, 8)));
    setReplacementSuggestions((prev) => prev.filter((item) => item.missingItem.id !== entry.missingItem.id));
    toast.success(`Replaced with ${entry.substitute.title}`);
  };

  React.useEffect(() => {
    if (replacementSuggestions.length === 0) return;
    const cartIds = new Set(cart.map((item) => item.id));
    setReplacementSuggestions((prev) => prev.filter((entry) => cartIds.has(entry.missingItem.id)));
  }, [cart]);

  React.useEffect(() => {
    try {
      const savedAuto = localStorage.getItem('dm_auto_substitute_enabled');
      const savedPref = localStorage.getItem('dm_substitute_preference') as SubstitutePreference | null;
      if (savedAuto !== null) setAutoSubstituteEnabled(savedAuto === '1');
      if (savedPref === 'same_seller' || savedPref === 'cheapest' || savedPref === 'premium') {
        setSubstitutePreference(savedPref);
      }
    } catch {
      // ignore local storage errors
    }
  }, []);

  React.useEffect(() => {
    localStorage.setItem('dm_auto_substitute_enabled', autoSubstituteEnabled ? '1' : '0');
  }, [autoSubstituteEnabled]);

  React.useEffect(() => {
    localStorage.setItem('dm_substitute_preference', substitutePreference);
  }, [substitutePreference]);

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem('dm_shipping_address');
      if (saved) {
        setShippingAddress({ ...DEFAULT_ADDRESS, ...JSON.parse(saved) });
      }

      const savedBook = localStorage.getItem('dm_saved_addresses');
      if (savedBook) {
        setSavedAddresses(JSON.parse(savedBook));
      }

      const savedSlot = localStorage.getItem('dm_delivery_slot');
      if (savedSlot) {
        setSelectedSlot(savedSlot);
      }

      const savedMethod = localStorage.getItem('dm_payment_method');
      if (savedMethod === 'cod' || savedMethod === 'online') {
        setPaymentMethod(savedMethod);
      }
    } catch {
      // ignore invalid local cache
    }
  }, []);

  React.useEffect(() => {
    if (!user?.id) return;

    const loadCheckoutProfile = async () => {
      const { data, error } = await supabase
        .from('users')
        .select('name, phone, saved_addresses, preferred_delivery_slot')
        .eq('id', user.id)
        .maybeSingle();

      if (error || !data) return;

      const profileAddresses = Array.isArray(data.saved_addresses)
        ? (data.saved_addresses as SavedAddress[])
        : [];

      if (profileAddresses.length > 0) {
        setSavedAddresses(profileAddresses);
        localStorage.setItem('dm_saved_addresses', JSON.stringify(profileAddresses));

        const defaultAddress = profileAddresses.find((entry) => entry.is_default) || profileAddresses[0];
        setShippingAddress((prev) => {
          const hasManualInput = Object.values(prev).some((value) => String(value || '').trim().length > 0);
          return hasManualInput
            ? prev
            : {
                ...DEFAULT_ADDRESS,
                ...defaultAddress,
                full_name: defaultAddress.full_name || data.name || user.name || '',
                phone: defaultAddress.phone || data.phone || user.phone || '',
              };
        });
      } else {
        setShippingAddress((prev) => ({
          ...prev,
          full_name: prev.full_name || data.name || user.name || '',
          phone: prev.phone || data.phone || user.phone || '',
        }));
      }

      if (data.preferred_delivery_slot) {
        setSelectedSlot(data.preferred_delivery_slot);
        localStorage.setItem('dm_delivery_slot', data.preferred_delivery_slot);
      }
    };

    loadCheckoutProfile();
  }, [user?.id]);

  React.useEffect(() => {
    localStorage.setItem('dm_shipping_address', JSON.stringify(shippingAddress));
  }, [shippingAddress]);

  React.useEffect(() => {
    localStorage.setItem('dm_saved_addresses', JSON.stringify(savedAddresses));
  }, [savedAddresses]);

  React.useEffect(() => {
    localStorage.setItem('dm_delivery_slot', selectedSlot);
  }, [selectedSlot]);

  React.useEffect(() => {
    localStorage.setItem('dm_payment_method', paymentMethod);
  }, [paymentMethod]);

  const normalizeAddress = (address: ShippingAddress): ShippingAddress => ({
    full_name: address.full_name.trim(),
    phone: address.phone.trim(),
    address_line_1: address.address_line_1.trim(),
    address_line_2: address.address_line_2?.trim() || '',
    landmark: address.landmark?.trim() || '',
    city: address.city.trim(),
    state: address.state.trim(),
    pincode: address.pincode.trim(),
  });

  const persistCheckoutProfile = async (addresses: SavedAddress[], slot: string) => {
    if (!user?.id) return;

    await supabase
      .from('users')
      .update({
        saved_addresses: addresses,
        preferred_delivery_slot: slot,
      })
      .eq('id', user.id);
  };

  const saveCurrentAddress = async () => {
    const normalized = normalizeAddress(shippingAddress);
    if (!normalized.full_name || !normalized.phone || !normalized.address_line_1 || !normalized.city || !normalized.state || !normalized.pincode) {
      toast.error('Complete the address before saving it');
      return;
    }

    setSavingAddress(true);
    try {
      const label = addressLabel.trim() || `Address ${savedAddresses.length + 1}`;
      const nextAddress: SavedAddress = {
        id: `address_${Date.now()}`,
        label,
        is_default: savedAddresses.length === 0,
        ...normalized,
      };

      const deduped = savedAddresses.filter((entry) => entry.label.toLowerCase() !== label.toLowerCase());
      const nextAddresses = [...deduped, nextAddress].slice(-5);
      setSavedAddresses(nextAddresses);
      await persistCheckoutProfile(nextAddresses, selectedSlot);
      toast.success('Address saved for faster checkout');
    } catch (error: any) {
      toast.error(error.message || 'Unable to save address right now');
    } finally {
      setSavingAddress(false);
    }
  };

  const useSavedAddress = (address: SavedAddress) => {
    setAddressLabel(address.label || 'Home');
    setShippingAddress({
      full_name: address.full_name || '',
      phone: address.phone || '',
      address_line_1: address.address_line_1 || '',
      address_line_2: address.address_line_2 || '',
      landmark: address.landmark || '',
      city: address.city || '',
      state: address.state || '',
      pincode: address.pincode || '',
    });
    toast.success(`${address.label} address selected`);
  };

  const createOrdersInstantly = async (paymentId: string, chosenPaymentMethod: 'online' | 'cod'): Promise<boolean> => {
    if (!user || !paymentId || cart.length === 0) return false;

    try {
      const feeSettings = await fetchAdminSettings();
      const requiredCounts = cart.reduce<Record<string, number>>((acc, item) => {
        acc[item.id] = (acc[item.id] || 0) + Math.max(1, Number(item.quantity || 1));
        return acc;
      }, {});

      const productIds = Object.keys(requiredCounts);
      const { data: existingRows } = await supabase
        .from('orders')
        .select('product_id')
        .eq('user_id', user.id)
        .eq('payment_id', paymentId)
        .in('product_id', productIds);

      const existingCounts = (existingRows || []).reduce<Record<string, number>>((acc, row: any) => {
        const key = String(row.product_id);
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});

      const pendingItems = cart.flatMap((item) => {
        const needed = Math.max(0, (requiredCounts[item.id] || 0) - (existingCounts[item.id] || 0));
        return Array.from({ length: needed }, () => ({ ...item, quantity: 1 }));
      });
      if (pendingItems.length === 0) return true;

      const pendingSubtotal = pendingItems.reduce((acc, item) => acc + Number(item.price || 0), 0);
      const replacementNotes = `sub_auto=${replacementSummary.auto};sub_manual=${replacementSummary.manual};sub_qty=${replacementSummary.qty};sub_pref=${substitutePreference};sub_auto_enabled=${autoSubstituteEnabled ? 1 : 0}`;
      const pendingCouponDiscount = Math.min(couponDiscount, pendingSubtotal);
      const pendingFinalTotal = Math.max(0, Number((pendingSubtotal - pendingCouponDiscount).toFixed(2)));
      const discountRatio = pendingSubtotal > 0 ? pendingCouponDiscount / pendingSubtotal : 0;
      let allocatedDiscount = 0;

      const enrichedRows = pendingItems.map((item, index) => {
        const unitPrice = Number(Number(item.price || 0).toFixed(2));
        let discountAmount = Number((unitPrice * discountRatio).toFixed(2));
        if (index === pendingItems.length - 1) {
          discountAmount = Number((pendingCouponDiscount - allocatedDiscount).toFixed(2));
        }
        discountAmount = Math.min(unitPrice, Math.max(0, discountAmount));
        allocatedDiscount = Number((allocatedDiscount + discountAmount).toFixed(2));

        const finalPrice = Number((unitPrice - discountAmount).toFixed(2));
        const earningsBreakdown = calculateEarningsBreakdown(finalPrice, feeSettings);

        return {
          user_id: user.id,
          product_id: item.id,
          seller_id: item.seller_id || null,
          payment_id: paymentId,
          status: 'paid',
          order_status: 'placed',
          unit_price: unitPrice,
          discount_amount: discountAmount,
          coupon_code: appliedCoupon?.code || null,
          final_price: finalPrice,
          payout_status: 'pending',
          seller_earnings: Number(earningsBreakdown.netEarnings.toFixed(2)),
          order_subtotal: Number(pendingSubtotal.toFixed(2)),
          order_discount_total: Number(pendingCouponDiscount.toFixed(2)),
          order_final_total: pendingFinalTotal,
          shipping_address: normalizeAddress(shippingAddress),
          payment_method: chosenPaymentMethod,
          delivery_slot: selectedSlot,
          delivery_notes: replacementNotes
        };
      });

      const { error: enrichedInsertError } = await supabase.from('orders').insert(enrichedRows);
      if (!enrichedInsertError) return true;

      const legacyRows = pendingItems.map(item => ({
        user_id: user.id,
        product_id: item.id,
        payment_id: paymentId,
        status: 'paid',
        shipping_address: normalizeAddress(shippingAddress),
        payment_method: chosenPaymentMethod,
        delivery_slot: selectedSlot,
        delivery_notes: replacementNotes
      }));

      const { error: legacyInsertError } = await supabase.from('orders').insert(legacyRows);
      return !legacyInsertError;
    } catch {
      return false;
    }
  };

  const handleCheckout = async () => {
    if (!user) {
      toast.error('Please login to place order');
      setPendingResumeAction({ type: 'autocheckout', path: location.pathname });
      const from = withQueryParams(getCurrentPath(location), { autocheckout: 1 });
      navigate('/login', { state: { from } });
      return;
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user || session.user.id !== user.id) {
      setPendingResumeAction({ type: 'autocheckout', path: location.pathname });
      const from = withQueryParams(getCurrentPath(location), { autocheckout: 1 });
      navigate('/login', { state: { from } });
      return;
    }

    if (cart.length === 0) return;

    const stockReady = await ensureCartStockOrSuggest();
    if (!stockReady) return;

    // Enforce min_order_amount
    try {
      const { data: minOrderSetting } = await supabase.from('settings').select('value').eq('key', 'min_order_amount').maybeSingle();
      const minAmount = parseFloat(minOrderSetting?.value || '0');
      if (minAmount > 0 && subtotal < minAmount) {
        toast.error(`Minimum order amount is ₹${minAmount.toLocaleString('en-IN')}. Add more items.`);
        return;
      }
    } catch { /* ignore, proceed */ }

    if (
      !shippingAddress.full_name ||
      !shippingAddress.phone ||
      !shippingAddress.address_line_1 ||
      !shippingAddress.city ||
      !shippingAddress.state ||
      !shippingAddress.pincode
    ) {
      toast.error('Please fill delivery address details');
      return;
    }

    await persistCheckoutProfile(savedAddresses, selectedSlot);

    if (paymentMethod === 'cod') {
      setProcessing(true);
      try {
        const codPaymentId = `cod_${Date.now()}`;
        const orderCreated = await createOrdersInstantly(codPaymentId, 'cod');
        if (!orderCreated) {
          throw new Error('Unable to place your cash on delivery order right now.');
        }

        clearCart();
        await refreshPurchases();
        toast.success('Cash on delivery order placed successfully');
        navigate(`/dashboard?payment_id=${encodeURIComponent(codPaymentId)}`);
      } catch (error: any) {
        toast.error(error.message || 'COD checkout failed');
      } finally {
        setProcessing(false);
      }
      return;
    }

    setProcessing(true);
    try {
      const sdkLoaded = await ensureRazorpayLoaded();
      if (!sdkLoaded) {
        throw new Error('Payment gateway failed to load. Please try again.');
      }

      // 1. Fetch Razorpay key
      const { data: keySetting } = await supabase
        .from('settings')
        .select('value')
        .eq('key', 'razorpay_key_id')
        .maybeSingle();

      if (!keySetting?.value || keySetting.value.includes('your_key_here')) {
        throw new Error('Payment gateway is not configured by the administrator.');
      }

      const options = {
        key: keySetting.value, 
        amount: Math.round(total * 100),
        currency: 'INR',
        name: 'Fresh Mart Checkout',
        description: `Order for ${totalItems} physical products`,
        notes: {
          user_id: user.id,
          product_ids: cart.map(item => item.id).join(','),
          coupon_code: appliedCoupon?.code || '',
          subtotal: subtotal.toFixed(2),
          coupon_discount: couponDiscount.toFixed(2),
          final_total: total.toFixed(2),
          shipping_name: shippingAddress.full_name,
          shipping_phone: shippingAddress.phone,
          shipping_city: shippingAddress.city,
          shipping_state: shippingAddress.state,
          shipping_pincode: shippingAddress.pincode,
          payment_method: 'online',
          delivery_slot: selectedSlot,
          sub_auto: String(replacementSummary.auto),
          sub_manual: String(replacementSummary.manual),
          sub_qty: String(replacementSummary.qty),
          sub_pref: substitutePreference,
          sub_auto_enabled: autoSubstituteEnabled ? '1' : '0'
        },
        handler: async (response: any) => {
          toast.success('Payment Successful! Creating your shipment order...');
          const paymentId = response?.razorpay_payment_id;
          let synced = false;

          if (paymentId) {
            const instantInsertOk = await createOrdersInstantly(paymentId, 'online');
            synced = instantInsertOk;
          }

          const startedAt = Date.now();
          const timeoutMs = 30000;

          const waitForOrderSync = async () => {
            if (!paymentId || !user?.id) return false;
            const { data, error } = await supabase
              .from('orders')
              .select('id')
              .eq('user_id', user.id)
              .eq('payment_id', paymentId)
              .limit(1);

            if (error) return false;
            return Boolean(data && data.length > 0);
          };

          while (!synced && Date.now() - startedAt < timeoutMs) {
            synced = await waitForOrderSync();
            if (!synced) {
              await new Promise((resolve) => setTimeout(resolve, 1500));
            }
          }

          clearCart();
          await refreshPurchases();
          if (!synced) {
            toast('Payment verified. Your shipment order may take a few more seconds to appear.', { icon: 'ℹ️' });
          }
          navigate(paymentId ? `/dashboard?payment_id=${encodeURIComponent(paymentId)}` : '/dashboard');
        },
        prefill: { 
          name: user.name, 
          email: user.email,
          contact: user.phone || ''
        },
        theme: { color: '#2874f0' },
        modal: {
          ondismiss: () => setProcessing(false)
        }
      };
      
      const rzp = new (window as any).Razorpay(options);
      rzp.open();
    } catch (err: any) {
      toast.error(err.message || 'Checkout failed');
      setProcessing(false);
    }
  };

  React.useEffect(() => {
    if (!user || processing || cart.length === 0) return;

    const shouldResumeCheckout = new URLSearchParams(location.search).get('autocheckout') === '1';
    if (!shouldResumeCheckout) return;

    const pendingAction = getPendingResumeAction();
    if (!pendingAction || pendingAction.type !== 'autocheckout' || pendingAction.path !== location.pathname) {
      return;
    }

    const cleanPath = withQueryParams(getCurrentPath(location), { autocheckout: null });
    navigate(cleanPath, { replace: true });
    clearPendingResumeAction();
    handleCheckout();
  }, [user, processing, cart.length, location.pathname, location.search, location.hash]);

  if (cart.length === 0) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center px-4 py-20 text-center bg-[#f8fafc]">
        {/* Back Button for Empty Cart */}
        <div className="fixed top-20 left-4 md:left-8 z-50">
          <button 
            onClick={() => navigate('/')}
            className="bg-white p-3 rounded-2xl text-gray-400 hover:text-[#2874f0] transition-all fk-shadow border border-gray-50 active:scale-90"
          >
            <i className="fas fa-arrow-left"></i>
          </button>
        </div>
        
        <div className="relative mb-10">
          <div className="w-48 h-48 md:w-64 md:h-64 bg-blue-50 rounded-full flex items-center justify-center animate-pulse">
            <i className="fas fa-shopping-basket text-blue-200 text-6xl md:text-8xl"></i>
          </div>
          <div className="absolute bottom-4 right-4 bg-white p-4 rounded-3xl shadow-2xl border border-gray-50">
            <i className="fas fa-search-plus text-[#2874f0] text-2xl"></i>
          </div>
        </div>
        <h2 className="text-3xl font-black text-gray-900 mb-3 tracking-tight italic">Your cart is empty!</h2>
        <p className="text-gray-400 font-bold uppercase tracking-widest text-xs mb-10 max-w-sm">
          Add groceries and daily essentials to start quick checkout.
        </p>
        <Link 
          to="/" 
          className="bg-gradient-to-r from-blue-600 to-blue-700 text-white px-12 py-5 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-2xl shadow-blue-500/30 hover:shadow-blue-500/50 transition-all active:scale-95"
        >
          Start Shopping
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-[#f1f3f6] min-h-screen py-6 md:py-10 pb-28 md:pb-10">
      <div className="max-w-7xl mx-auto px-4">
        {/* Navigation */}
        <div className="flex items-center gap-4 mb-8">
          <button 
            onClick={() => navigate('/')}
            className="bg-white p-3 rounded-2xl text-gray-400 hover:text-[#2874f0] transition-all fk-shadow border border-gray-50 active:scale-90"
          >
            <i className="fas fa-arrow-left"></i>
          </button>
          <div>
            <h1 className="text-2xl font-black text-gray-900 tracking-tight leading-none">Checkout</h1>
            <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mt-2 flex items-center gap-2">
              <i className="fas fa-lock text-green-500"></i> Secure Checkout Sequence
            </p>
          </div>
        </div>

        <div className="mb-6 rounded-3xl bg-gradient-to-r from-[#0f172a] via-[#1e3a8a] to-[#fb641b] text-white p-4 md:p-5 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/80">Instant Dispatch Lane</p>
              <h3 className="text-base md:text-xl font-black tracking-tight mt-1">ETA {currentEta} for this basket</h3>
                <p className="text-[10px] font-black uppercase tracking-widest text-white/80 mt-1">{etaPromise.zone} | pincode-aware routing</p>
            </div>
            <div className="flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-wider">
              <span className="bg-white/20 px-3 py-1 rounded-full">Priority pick-pack</span>
              <span className="bg-white/20 px-3 py-1 rounded-full">Live rider assignment</span>
              <span className="bg-white/20 px-3 py-1 rounded-full">No hidden delivery fee</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-8 items-start">
          {/* Cart Items List */}
          <div className="w-full lg:w-[65%] space-y-6">
            {replacementSuggestions.length > 0 && (
              <div className="bg-orange-50 border border-orange-100 rounded-[2rem] p-5 md:p-6">
                <div className="flex items-center justify-between gap-3 mb-4">
                  <h2 className="text-sm md:text-base font-black text-orange-700 uppercase tracking-widest flex items-center gap-2">
                    <i className="fas fa-repeat"></i>
                    Instant Substitutes Available
                  </h2>
                  <button
                    onClick={() => setReplacementSuggestions([])}
                    className="text-[10px] font-black uppercase tracking-wider text-orange-600 hover:underline"
                  >
                    Dismiss
                  </button>
                </div>
                <div className="space-y-3">
                  {replacementSuggestions.map((entry) => (
                    <div key={entry.missingItem.id} className="bg-white border border-orange-100 rounded-2xl p-3 md:p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                      <div>
                          <p className="text-xs font-black text-gray-900">
                            {entry.missingItem.title} <span className="text-gray-400">{'->'}</span> {entry.substitute.title}
                          </p>
                        <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider mt-1">{entry.reason}</p>
                        <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider mt-1">
                          Qty {Math.max(1, Number(entry.missingItem.quantity || 1))} | ₹{entry.missingItem.price} to ₹{entry.substitute.price}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => removeFromCart(entry.missingItem.id)}
                          className="px-3 py-2 rounded-xl border border-red-100 text-red-600 text-[10px] font-black uppercase tracking-widest"
                        >
                          Remove
                        </button>
                        <button
                          onClick={() => applySuggestedReplacement(entry)}
                          className="px-4 py-2 rounded-xl bg-[#ff9f00] text-white text-[10px] font-black uppercase tracking-widest"
                        >
                          Replace Instantly
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white border border-blue-100 rounded-[2rem] p-4 md:p-5">
              <div className="flex items-center justify-between gap-3 mb-3">
                <p className="text-[11px] font-black text-[#2874f0] uppercase tracking-widest">Substitute Preferences</p>
                <label className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-gray-600">
                  <input
                    type="checkbox"
                    checked={autoSubstituteEnabled}
                    onChange={(e) => setAutoSubstituteEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-gray-300 text-[#2874f0]"
                  />
                  Auto Substitute
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { key: 'same_seller', label: 'Same Seller First' },
                  { key: 'cheapest', label: 'Lowest Price First' },
                  { key: 'premium', label: 'Premium First' }
                ].map((option) => (
                  <button
                    key={option.key}
                    onClick={() => setSubstitutePreference(option.key as SubstitutePreference)}
                    className={`rounded-xl border px-3 py-2 text-[10px] font-black uppercase tracking-wider transition-all ${substitutePreference === option.key ? 'border-[#2874f0] bg-blue-50 text-[#2874f0]' : 'border-gray-200 bg-white text-gray-500 hover:border-blue-200'}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mt-3">
                  Auto swap works only for close brand + {'<='} {AUTO_SUBSTITUTE_PRICE_DELTA_PERCENT}% price delta.
              </p>
            </div>

            <div className="bg-white rounded-[2.5rem] fk-shadow border border-gray-50 overflow-hidden">
              <div className="p-6 md:p-8 border-b border-gray-50 flex items-center justify-between bg-gray-50/30">
                <h2 className="text-lg font-black text-gray-900 italic">My Cart ({totalItems} items)</h2>
                <div className="hidden sm:flex items-center gap-2 bg-blue-50 px-3 py-1.5 rounded-full">
                  <i className="fas fa-cloud-arrow-down text-[#2874f0] text-xs"></i>
                  <span className="text-[10px] font-black text-[#2874f0] uppercase tracking-tighter">Fast Physical Delivery Enabled</span>
                </div>
              </div>

              <div className="divide-y divide-gray-50">
                {cart.map((item) => {
                  const itemDiscount = Math.round(((item.original_price - item.price) / item.original_price) * 100);
                  const quantity = Math.max(1, Number(item.quantity || 1));
                  const lineTotal = Number(item.price || 0) * quantity;
                  return (
                    <div key={item.id} className="p-6 md:p-8 flex flex-col sm:flex-row gap-6 hover:bg-gray-50/20 transition-colors group">
                      <div 
                        className="w-full sm:w-32 h-32 flex-shrink-0 bg-white border border-gray-100 rounded-[1.5rem] p-4 flex items-center justify-center cursor-pointer overflow-hidden shadow-sm group-hover:rotate-1 transition-transform"
                        onClick={() => navigate(`/product/${item.id}`)}
                      >
                        <img 
                          src={item.preview_image} 
                          alt={item.title} 
                          loading="lazy"
                          decoding="async"
                          className="max-h-full max-w-full object-contain group-hover:scale-110 transition-transform duration-700" 
                        />
                      </div>
                      <div className="flex-grow flex flex-col justify-between py-1">
                        <div>
                          <div className="flex justify-between items-start gap-4">
                            <h3 
                              className="text-lg font-black text-gray-900 group-hover:text-[#2874f0] transition-colors cursor-pointer leading-tight truncate max-w-[280px]"
                              onClick={() => navigate(`/product/${item.id}`)}
                            >
                              {item.title}
                            </h3>
                            <button 
                              onClick={() => removeFromCart(item.id)}
                              className="w-10 h-10 rounded-2xl bg-gray-50 text-gray-300 hover:text-red-500 hover:bg-red-50 transition-all active:scale-90"
                              title="Remove item"
                            >
                              <i className="fas fa-trash-alt text-sm"></i>
                            </button>
                          </div>
                          <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-1 italic">{item.category}</p>
                          <div className="flex items-center gap-3 mt-4">
                            <span className="text-2xl font-black text-gray-900 tracking-tight">₹{lineTotal}</span>
                            {item.original_price > item.price && (
                              <div className="flex items-center gap-2">
                                <span className="text-sm text-gray-400 line-through font-bold opacity-60">₹{item.original_price}</span>
                                <span className="text-xs font-black text-[#388e3c] bg-green-50 px-2 py-0.5 rounded uppercase">{itemDiscount}% Off</span>
                              </div>
                            )}
                          </div>
                          <p className="text-[10px] text-gray-400 font-bold mt-1">₹{item.price} each</p>
                        </div>
                        <div className="mt-6 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 bg-gray-100 rounded-xl p-1">
                            <button
                              onClick={() => updateCartQuantity(item.id, Math.max(1, quantity - 1))}
                              className="w-7 h-7 rounded-lg bg-white text-gray-600 hover:text-[#2874f0]"
                              aria-label="Decrease quantity"
                            >
                              <i className="fas fa-minus text-xs"></i>
                            </button>
                            <span className="w-8 text-center text-xs font-black text-gray-800">{quantity}</span>
                            <button
                              onClick={() => updateCartQuantity(item.id, quantity + 1)}
                              className="w-7 h-7 rounded-lg bg-white text-gray-600 hover:text-[#2874f0]"
                              aria-label="Increase quantity"
                            >
                              <i className="fas fa-plus text-xs"></i>
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-gray-400 font-black uppercase tracking-tighter">
                            <i className="fas fa-check-circle text-green-500"></i> Packed with care by seller
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Quality Promise */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                { icon: 'fa-shield-halved', title: 'Secure Payments', desc: 'Trusted payment processing' },
                { icon: 'fa-box-open', title: 'Careful Packing', desc: 'Quality checked dispatch' },
                { icon: 'fa-truck-fast', title: 'Fast Delivery', desc: 'Live delivery updates' }
              ].map((item, i) => (
                <div key={i} className="bg-white p-5 rounded-[1.5rem] border border-gray-100 flex items-center gap-4 fk-shadow">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2874f0] flex items-center justify-center text-sm shadow-inner">
                    <i className={`fas ${item.icon}`}></i>
                  </div>
                  <div>
                    <p className="text-[11px] font-black text-gray-900 leading-none uppercase tracking-widest mb-1">{item.title}</p>
                    <p className="text-[10px] text-gray-400 font-bold uppercase tracking-tighter leading-none">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Pricing Details Sidebar */}
          <div className="w-full lg:w-[35%] sticky top-24">
            <div className="bg-white rounded-[2.5rem] fk-shadow border border-gray-50 overflow-hidden">
              <div className="p-8 border-b border-gray-50 bg-gray-50/30">
                <h2 className="text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] mb-1">Order Summary</h2>
                <p className="text-sm font-black text-gray-900 italic">Financial Breakdown</p>
              </div>
              
              <div className="p-8 space-y-5">
                <div className="flex justify-between items-center text-sm font-bold text-gray-600">
                  <span className="flex items-center gap-2">
                    Subtotal <span className="text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">{totalItems} items</span>
                  </span>
                  <span className="text-gray-900">₹{originalTotal}</span>
                </div>
                
                <div className="flex justify-between items-center text-sm font-bold">
                  <span className="text-gray-600">Bundle Discount</span>
                  <span className="text-[#388e3c] font-black">- ₹{savings}</span>
                </div>

                <div className="flex justify-between items-center text-sm font-bold">
                  <span className="text-gray-600">Delivery Fee</span>
                  <span className="text-[#388e3c] font-black uppercase tracking-tighter">Free Unlock</span>
                </div>

                <div className="rounded-2xl border border-gray-200 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Delivery Address</p>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={addressLabel}
                        onChange={(e) => setAddressLabel(e.target.value)}
                        placeholder="Home / Work"
                        className="w-24 px-2 py-1 rounded-lg border border-gray-200 text-[10px] font-black uppercase outline-none"
                      />
                      <button
                        onClick={saveCurrentAddress}
                        disabled={savingAddress}
                        className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2874f0] text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
                      >
                        {savingAddress ? '...' : 'Save'}
                      </button>
                    </div>
                  </div>
                  {savedAddresses.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {savedAddresses.map((address) => {
                        const isSelected =
                          shippingAddress.address_line_1 === address.address_line_1 &&
                          shippingAddress.pincode === address.pincode;

                        return (
                          <button
                            key={address.id}
                            onClick={() => useSavedAddress(address)}
                            className={`rounded-xl border px-3 py-2 text-left transition-all ${isSelected ? 'border-[#2874f0] bg-blue-50 text-[#2874f0]' : 'border-gray-200 bg-white text-gray-600 hover:border-blue-200'}`}
                          >
                            <p className="text-[10px] font-black uppercase tracking-widest">{address.label}</p>
                            <p className="text-[10px] font-bold max-w-[170px] truncate">{address.address_line_1}, {address.city}</p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={shippingAddress.full_name}
                      onChange={(e) => setShippingAddress((prev) => ({ ...prev, full_name: e.target.value }))}
                      placeholder="Full name"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold outline-none"
                    />
                    <input
                      type="text"
                      value={shippingAddress.phone}
                      onChange={(e) => setShippingAddress((prev) => ({ ...prev, phone: e.target.value }))}
                      placeholder="Phone"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold outline-none"
                    />
                    <input
                      type="text"
                      value={shippingAddress.address_line_1}
                      onChange={(e) => setShippingAddress((prev) => ({ ...prev, address_line_1: e.target.value }))}
                      placeholder="House / street"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold outline-none sm:col-span-2"
                    />
                    <input
                      type="text"
                      value={shippingAddress.address_line_2}
                      onChange={(e) => setShippingAddress((prev) => ({ ...prev, address_line_2: e.target.value }))}
                      placeholder="Area / locality (optional)"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold outline-none sm:col-span-2"
                    />
                    <input
                      type="text"
                      value={shippingAddress.city}
                      onChange={(e) => setShippingAddress((prev) => ({ ...prev, city: e.target.value }))}
                      placeholder="City"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold outline-none"
                    />
                    <input
                      type="text"
                      value={shippingAddress.state}
                      onChange={(e) => setShippingAddress((prev) => ({ ...prev, state: e.target.value }))}
                      placeholder="State"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold outline-none"
                    />
                    <input
                      type="text"
                      value={shippingAddress.pincode}
                      onChange={(e) => setShippingAddress((prev) => ({ ...prev, pincode: e.target.value }))}
                      placeholder="Pincode"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold outline-none"
                    />
                    <input
                      type="text"
                      value={shippingAddress.landmark}
                      onChange={(e) => setShippingAddress((prev) => ({ ...prev, landmark: e.target.value }))}
                      placeholder="Landmark (optional)"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold outline-none"
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-gray-200 p-3 space-y-3">
                  <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Choose Delivery Slot</p>
                  <div className="grid grid-cols-1 gap-2">
                    {DELIVERY_SLOTS.map((slot) => (
                      <button
                        key={slot}
                        onClick={() => setSelectedSlot(slot)}
                        className={`rounded-2xl border px-4 py-3 text-left transition-all ${selectedSlot === slot ? 'border-[#2874f0] bg-blue-50' : 'border-gray-200 bg-white hover:border-blue-200'}`}
                      >
                        <p className={`text-xs font-black ${selectedSlot === slot ? 'text-[#2874f0]' : 'text-gray-800'}`}>{slot}</p>
                        <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-1">
                          {slot === DELIVERY_SLOTS[0] ? 'Best for urgent groceries' : slot === DELIVERY_SLOTS[1] ? 'Same-day scheduled drop' : 'Morning doorstep delivery'}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-gray-200 p-3 space-y-3">
                  <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Payment Method</p>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      onClick={() => setPaymentMethod('online')}
                      className={`rounded-2xl border px-4 py-3 text-left transition-all ${paymentMethod === 'online' ? 'border-[#2874f0] bg-blue-50' : 'border-gray-200 bg-white hover:border-blue-200'}`}
                    >
                      <p className={`text-xs font-black ${paymentMethod === 'online' ? 'text-[#2874f0]' : 'text-gray-800'}`}>Pay Online</p>
                      <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-1">UPI, cards, netbanking via Razorpay</p>
                    </button>
                    <button
                      onClick={() => setPaymentMethod('cod')}
                      className={`rounded-2xl border px-4 py-3 text-left transition-all ${paymentMethod === 'cod' ? 'border-[#fb641b] bg-orange-50' : 'border-gray-200 bg-white hover:border-orange-200'}`}
                    >
                      <p className={`text-xs font-black ${paymentMethod === 'cod' ? 'text-[#fb641b]' : 'text-gray-800'}`}>Cash on Delivery</p>
                      <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-1">Pay at doorstep after shipment arrives</p>
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-gray-200 p-3 space-y-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Coupon code"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold uppercase outline-none"
                    />
                    <button
                      onClick={applyCoupon}
                      disabled={couponLoading}
                      className="px-4 py-2 rounded-xl bg-[#2874f0] text-white text-[10px] font-black uppercase tracking-wider disabled:opacity-50"
                    >
                      {couponLoading ? '...' : 'Apply'}
                    </button>
                  </div>
                  {appliedCoupon && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-green-700 font-black uppercase">{appliedCoupon.code} applied</span>
                      <button onClick={removeCoupon} className="text-red-500 font-black uppercase text-[10px]">Remove</button>
                    </div>
                  )}
                </div>

                {couponDiscount > 0 && (
                  <div className="flex justify-between items-center text-sm font-bold">
                    <span className="text-gray-600">Coupon Discount</span>
                    <span className="text-[#388e3c] font-black">- ₹{couponDiscount}</span>
                  </div>
                )}

                {replacementAudit.length > 0 && (
                  <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-3 space-y-2">
                    <p className="text-[10px] font-black text-[#2874f0] uppercase tracking-widest">Replacement Audit</p>
                    <div className="space-y-1.5">
                      {replacementAudit.slice(0, 4).map((entry, index) => (
                        <div key={`${entry.missingTitle}-${entry.substituteTitle}-${index}`} className="text-[10px] font-bold text-gray-600 flex items-center justify-between gap-2">
                          <span className="truncate">{entry.missingTitle} {'->'} {entry.substituteTitle} x{entry.quantity}</span>
                          <span className={`shrink-0 px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${entry.mode === 'auto' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                            {entry.mode} {entry.deltaPercent}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-6 mt-2 border-t border-dashed border-gray-200">
                  <div className="flex justify-between items-center">
                    <span className="text-lg font-black text-gray-900 italic tracking-tight">Net Payable</span>
                    <span className="text-3xl font-black text-[#2874f0] tracking-tight">₹{total}</span>
                  </div>
                </div>

                {savings > 0 && (
                  <div className="bg-green-50/50 p-4 rounded-2xl border border-green-100 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-green-100 text-green-600 flex items-center justify-center shrink-0">
                      <i className="fas fa-tags text-xs"></i>
                    </div>
                    <p className="text-[11px] font-black text-green-700 leading-tight">
                      Great Choice! You're saving <span className="text-lg">₹{savings}</span> on this basket.
                    </p>
                  </div>
                )}
                
                <button 
                  onClick={handleCheckout}
                  disabled={processing || checkingSubstitutions}
                  className="w-full bg-[#fb641b] hover:bg-[#e65a18] text-white py-5 rounded-2xl font-black text-sm uppercase tracking-[0.1em] shadow-2xl shadow-orange-500/20 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-3 mt-4"
                >
                  {processing || checkingSubstitutions ? (
                    <i className="fas fa-circle-notch fa-spin"></i>
                  ) : (
                    <>
                      <i className={`fas ${paymentMethod === 'cod' ? 'fa-money-bill-wave' : 'fa-shield-check'}`}></i>
                      {paymentMethod === 'cod' ? 'Place COD Order' : 'Confirm & Pay Securely'}
                    </>
                  )}
                </button>

                <p className="text-[10px] text-center text-gray-400 font-bold uppercase tracking-widest mt-4">
                  {paymentMethod === 'cod' ? `Slot reserved: ${selectedSlot}` : 'Secured by 256-bit SSL encryption'}
                </p>
              </div>
            </div>

            {/* Cart Footer */}
            <div className="mt-8 px-8 text-center">
              <p className="text-[11px] text-gray-400 font-bold uppercase leading-relaxed">
                By clicking confirm, you agree to Fresh Mart's delivery terms and refund policy for physical products.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 md:hidden z-[90] border-t border-gray-200 bg-white/95 backdrop-blur-sm px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Payable Now</p>
            <p className="text-lg font-black text-[#2874f0] leading-none">₹{total}</p>
            <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wide">ETA {currentEta}</p>
          </div>
          <button
            onClick={handleCheckout}
            disabled={processing || checkingSubstitutions}
            className="flex-1 bg-[#fb641b] text-white rounded-2xl py-3 font-black text-xs uppercase tracking-[0.14em] shadow-lg disabled:opacity-50"
          >
            {processing || checkingSubstitutions ? 'Checking stock...' : paymentMethod === 'cod' ? 'Place COD Order' : 'Pay & Place Order'}
          </button>
        </div>
      </div>
    </div>
  );
};
