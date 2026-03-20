-- Run this after creating auth users via Signup page.
-- It upgrades those accounts into role-based test users in public.users.

-- Recommended test emails:
-- admin@test.local
-- seller@test.local
-- delivery@test.local
-- user@test.local

do $$
declare
  v_admin_id uuid;
  v_seller_id uuid;
  v_delivery_id uuid;
  v_user_id uuid;
begin
  select id into v_admin_id from auth.users where lower(email) = 'admin@test.local' limit 1;
  select id into v_seller_id from auth.users where lower(email) = 'seller@test.local' limit 1;
  select id into v_delivery_id from auth.users where lower(email) = 'delivery@test.local' limit 1;
  select id into v_user_id from auth.users where lower(email) = 'user@test.local' limit 1;

  if v_admin_id is not null then
    insert into public.users (id, email, name, role, seller_status, delivery_boy_status, is_blocked)
    values (v_admin_id, 'admin@test.local', 'Test Admin', 'admin', 'none', 'none', false)
    on conflict (id) do update
      set role = 'admin',
          name = excluded.name,
          is_blocked = false;
  end if;

  if v_seller_id is not null then
    insert into public.users (id, email, name, role, seller_status, delivery_boy_status, is_blocked)
    values (v_seller_id, 'seller@test.local', 'Test Seller', 'seller', 'approved', 'none', false)
    on conflict (id) do update
      set role = 'seller',
          seller_status = 'approved',
          name = excluded.name,
          is_blocked = false;
  end if;

  if v_delivery_id is not null then
    insert into public.users (id, email, name, role, seller_status, delivery_boy_status, is_blocked)
    values (v_delivery_id, 'delivery@test.local', 'Test Delivery', 'delivery_boy', 'none', 'approved', false)
    on conflict (id) do update
      set role = 'delivery_boy',
          delivery_boy_status = 'approved',
          name = excluded.name,
          is_blocked = false;
  end if;

  if v_user_id is not null then
    insert into public.users (id, email, name, role, seller_status, delivery_boy_status, is_blocked)
    values (v_user_id, 'user@test.local', 'Test User', 'user', 'none', 'none', false)
    on conflict (id) do update
      set role = 'user',
          name = excluded.name,
          is_blocked = false;
  end if;
end
$$;

-- Verification
select id, email, role, seller_status, delivery_boy_status, is_blocked
from public.users
where lower(email) in ('admin@test.local', 'seller@test.local', 'delivery@test.local', 'user@test.local')
order by email;
