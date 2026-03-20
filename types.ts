export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'user' | 'seller' | 'delivery_boy';
  created_at: string;
  phone?: string;
  is_blocked?: boolean;
  
  // Seller & KYC fields
  seller_status?: 'none' | 'pending' | 'approved' | 'rejected';
  delivery_boy_status?: 'none' | 'pending' | 'approved' | 'rejected';
  delivery_boy_vehicle?: string;
  delivery_boy_license_link?: string;
  delivery_boy_rejection_reason?: string;
  store_name?: string;
  payment_info?: string;
  wallet_balance?: number;
  wallet_frozen?: boolean;
  wallet_freeze_reason?: string;
  saved_addresses?: SavedAddress[];
  preferred_delivery_slot?: string;
  full_name?: string;
  contact_email?: string;
  phone_number?: string;
  address?: string;
  city?: string;
  district?: string;
  state?: string;
  pincode?: string;
  document_link?: string;

  // Seller payout details
  upi_id?: string;
  bank_account_no?: string;
  bank_ifsc?: string;
  bank_name?: string;
  store_logo?: string;
  seller_rejection_reason?: string;
}

export interface Product {
  id: string;
  title: string;
  description: string;
  price: number;
  original_price: number;
  category: string;
  format: string;
  resolution: string;
  preview_image: string;
  preview_images?: string[]; // Multiple preview images
  file_url: string;
  sku?: string;
  weight_grams?: number;
  stock_qty?: number;
  requires_shipping?: boolean;
  is_enabled: boolean;
  created_at: string;
  views?: number;
  seller_id?: string;
  is_verified?: boolean;
  is_featured?: boolean;
  featured_until?: string;
  ad_impressions?: number;
  ad_clicks?: number;
  rejection_reason?: string;
  reviewed_at?: string;
  reviewed_by?: string;
  seller?: {
    id?: string;
    name?: string;
    store_name?: string;
  };
}

export interface ShippingAddress {
  full_name: string;
  phone: string;
  address_line_1: string;
  address_line_2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
}

export interface SavedAddress extends ShippingAddress {
  id: string;
  label: string;
  is_default?: boolean;
}

export interface AppSetting {
  key: string;
  value: string;
  updated_at?: string;
}

export interface Order {
  id: string;
  user_id: string;
  product_id: string;
  payment_id: string;
  status: string;
  created_at: string;
  unit_price: number;
  final_price: number;
  discount_amount: number;
  coupon_code: string | null;
  license_active?: boolean;
  download_limit?: number | null;
  download_count?: number;
  payout_status?: 'pending' | 'released';
  seller_earnings?: number;
  shipping_address?: ShippingAddress;
  payment_method?: 'online' | 'cod';
  delivery_slot?: string;
  order_status?: 'placed' | 'packed' | 'assigned' | 'out_for_delivery' | 'delivered' | 'cancelled' | 'returned';
  tracking_id?: string;
  delivery_boy_id?: string;
  delivery_boy_name?: string;
  delivery_boy_phone?: string;
  delivery_notes?: string;
  delivery_assigned_at?: string;
  delivered_at?: string;
}

export interface Withdrawal {
  id: string;
  seller_id: string;
  amount: number;
  status: 'pending' | 'completed' | 'rejected';
  payment_ref?: string;
  created_at: string;
  seller?: {
    name: string;
    payment_info: string;
  };
}
