# Runtime Checklist - Physical Commerce

## 0) Pre-Run Setup
1. Start app: npm run dev
2. Ensure Supabase env is set for app and API.
3. Create auth users by signup:
- admin@test.local
- seller@test.local
- delivery@test.local
- user@test.local
4. Run SQL seed utility in Supabase SQL Editor:
- supabase/_utils/seed_test_role_profiles.sql

## 1) Admin Flow
1. Login as admin@test.local.
2. Open Admin Dashboard and verify pages load:
- /admin/products
- /admin/orders
- /admin/users
- /admin/settings
3. In Admin Products:
- Edit product and confirm these fields save: SKU, stock_qty, weight_grams, requires_shipping, format, resolution.
4. In Admin Orders:
- Open Manage Delivery.
- Assign delivery boy and tracking id.
- Save and verify order_status updates to assigned.
5. In Admin Settings:
- Toggle COD setting.
- Set default delivery slot.
- Save and refresh to confirm persistence.

## 2) Seller Flow
1. Login as seller@test.local.
2. Create a product with:
- title, price, category, sku, stock, weight, requires_shipping=true
3. Verify product appears in seller product list.
4. Verify admin can review and enable it.

## 3) User Flow
1. Login as user@test.local.
2. Search a product and open product detail.
3. Add to cart.
4. Checkout with shipping address and delivery slot.
5. Place order with:
- Online payment path (if key configured)
- COD path (if COD enabled)
6. Open dashboard and verify:
- Order appears
- shipping timeline visible
- tracking id visible after admin assignment

## 4) Delivery Boy Flow
1. Login as delivery@test.local.
2. Open /delivery.
3. Verify assigned orders list loads.
4. Update status sequence:
- assigned -> out_for_delivery -> delivered
5. Verify user dashboard reflects updated status.

## 5) Data Integrity SQL Checks
Run in Supabase SQL editor after tests.

### Orders status and delivery assignment
select id, user_id, product_id, status, order_status, payment_method, delivery_slot,
       tracking_id, delivery_boy_id, delivery_boy_name, delivery_assigned_at, delivered_at
from public.orders
order by created_at desc
limit 30;

### Product physical fields
select id, title, sku, stock_qty, weight_grams, requires_shipping, is_enabled, is_verified
from public.products
order by created_at desc
limit 30;

### Role sanity
select email, role, seller_status, delivery_boy_status
from public.users
where lower(email) in ('admin@test.local','seller@test.local','delivery@test.local','user@test.local')
order by email;

## 6) Expected Pass Criteria
1. No route stuck on infinite loading.
2. No download/license-only action required to complete purchase.
3. Order lifecycle works with physical statuses.
4. Delivery assignment and tracking visible in admin + user + delivery views.
5. COD/slot settings affect checkout behavior.
6. Build and type-check remain green:
- npm run lint
- npm run build
