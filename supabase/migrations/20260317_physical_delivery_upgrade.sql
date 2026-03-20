-- Physical commerce + delivery workflow upgrade
alter table public.orders
  add column if not exists shipping_address jsonb,
  add column if not exists order_status text default 'placed',
  add column if not exists payment_method text default 'online',
  add column if not exists delivery_slot text,
  add column if not exists tracking_id text,
  add column if not exists delivery_boy_id uuid,
  add column if not exists delivery_boy_name text,
  add column if not exists delivery_boy_phone text,
  add column if not exists delivery_notes text,
  add column if not exists delivery_assigned_at timestamptz,
  add column if not exists delivered_at timestamptz;

alter table public.products
  add column if not exists sku text,
  add column if not exists weight_grams integer,
  add column if not exists stock_qty integer default 0,
  add column if not exists requires_shipping boolean default true;

alter table public.users
  add column if not exists delivery_boy_status text default 'none',
  add column if not exists saved_addresses jsonb default '[]'::jsonb,
  add column if not exists preferred_delivery_slot text,
  add column if not exists delivery_boy_vehicle text,
  add column if not exists delivery_boy_license_link text,
  add column if not exists delivery_boy_rejection_reason text;

-- Optional: enable new delivery role values in user records.
-- Existing code checks role as plain text, so no enum migration required unless DB uses enum.

-- Ensure users.role check constraint accepts delivery_boy.
do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'users_role_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users drop constraint users_role_check;
  end if;

  alter table public.users
    add constraint users_role_check
    check (role in ('admin', 'user', 'seller', 'delivery_boy'));
exception
  when duplicate_object then
    null;
end
$$;

-- Seed default physical-commerce categories if DB category records are empty.
do $$
declare
  category_payload text;
  category_name_col text;
  category_img_col text;
begin
  category_payload := jsonb_build_array(
    jsonb_build_object('name', 'Fruits & Vegetables', 'img', 'https://cdn-icons-png.flaticon.com/128/3194/3194591.png'),
    jsonb_build_object('name', 'Dairy & Eggs', 'img', 'https://cdn-icons-png.flaticon.com/128/2674/2674505.png'),
    jsonb_build_object('name', 'Snacks & Drinks', 'img', 'https://cdn-icons-png.flaticon.com/128/3081/3081986.png'),
    jsonb_build_object('name', 'Bakery', 'img', 'https://cdn-icons-png.flaticon.com/128/685/685352.png'),
    jsonb_build_object('name', 'Personal Care', 'img', 'https://cdn-icons-png.flaticon.com/128/3405/3405807.png'),
    jsonb_build_object('name', 'Home Essentials', 'img', 'https://cdn-icons-png.flaticon.com/128/1046/1046857.png'),
    jsonb_build_object('name', 'Baby Care', 'img', 'https://cdn-icons-png.flaticon.com/128/3014/3014315.png'),
    jsonb_build_object('name', 'Pet Supplies', 'img', 'https://cdn-icons-png.flaticon.com/128/616/616430.png'),
    jsonb_build_object('name', 'Pharmacy', 'img', 'https://cdn-icons-png.flaticon.com/128/2966/2966485.png')
  )::text;

  -- Keep settings-backed categories in sync for storefront/admin category manager.
  if to_regclass('public.settings') is not null then
    begin
      insert into public.settings (key, value, updated_at)
      values ('product_categories', category_payload, now())
      on conflict (key) do update
        set value = excluded.value,
            updated_at = excluded.updated_at
      where coalesce(public.settings.value, '') = ''
        or public.settings.value = '[]';
    exception
      when undefined_column then
        insert into public.settings (key, value)
        values ('product_categories', category_payload)
        on conflict (key) do update
          set value = excluded.value
        where coalesce(public.settings.value, '') = ''
          or public.settings.value = '[]';
    end;
  end if;

  -- Seed public.categories table only when present and empty/missing records.
  if to_regclass('public.categories') is not null then
    select column_name into category_name_col
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'categories'
      and column_name in ('name', 'title', 'category_name')
    order by case
      when column_name = 'name' then 1
      when column_name = 'title' then 2
      else 3
    end
    limit 1;

    select column_name into category_img_col
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'categories'
      and column_name in ('img', 'image_url', 'icon_url', 'icon', 'image')
    order by case
      when column_name = 'img' then 1
      when column_name = 'image_url' then 2
      when column_name = 'icon_url' then 3
      when column_name = 'icon' then 4
      else 5
    end
    limit 1;

    if category_name_col is not null and category_img_col is not null then
      execute format(
        'insert into public.categories (%I, %I)
         select v.name, v.img
         from (values
           (''Fruits & Vegetables'', ''https://cdn-icons-png.flaticon.com/128/3194/3194591.png''),
           (''Dairy & Eggs'', ''https://cdn-icons-png.flaticon.com/128/2674/2674505.png''),
           (''Snacks & Drinks'', ''https://cdn-icons-png.flaticon.com/128/3081/3081986.png''),
           (''Bakery'', ''https://cdn-icons-png.flaticon.com/128/685/685352.png''),
           (''Personal Care'', ''https://cdn-icons-png.flaticon.com/128/3405/3405807.png''),
           (''Home Essentials'', ''https://cdn-icons-png.flaticon.com/128/1046/1046857.png''),
           (''Baby Care'', ''https://cdn-icons-png.flaticon.com/128/3014/3014315.png''),
           (''Pet Supplies'', ''https://cdn-icons-png.flaticon.com/128/616/616430.png''),
           (''Pharmacy'', ''https://cdn-icons-png.flaticon.com/128/2966/2966485.png'')
         ) as v(name, img)
         where not exists (
           select 1 from public.categories c
           where lower(c.%I) = lower(v.name)
         )',
        category_name_col,
        category_img_col,
        category_name_col
      );
    elsif category_name_col is not null then
      execute format(
        'insert into public.categories (%I)
         select v.name
         from (values
           (''Fruits & Vegetables''),
           (''Dairy & Eggs''),
           (''Snacks & Drinks''),
           (''Bakery''),
           (''Personal Care''),
           (''Home Essentials''),
           (''Baby Care''),
           (''Pet Supplies''),
           (''Pharmacy'')
         ) as v(name)
         where not exists (
           select 1 from public.categories c
           where lower(c.%I) = lower(v.name)
         )',
        category_name_col,
        category_name_col
      );
    end if;
  end if;
end
$$;
