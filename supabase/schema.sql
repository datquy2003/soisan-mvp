-- SoiSàn MVP - Supabase PostgreSQL Schema with strict Row-Level Security (RLS)
-- Chặng 3 & Chặng 4: Auth, Saved Shops, SKU History, Audit Sessions & VietQR Subscriptions

create extension if not exists "pgcrypto";

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'user' check (role in ('user', 'superadmin')),
  is_banned boolean not null default false,
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro', 'agency')),
  monthly_order_limit integer not null default 100,
  agency_brand_name text,
  plan_started_at timestamptz,
  plan_expires_at timestamptz,
  has_used_first_month_promo boolean not null default false,
  created_at timestamptz not null default now()
);

-- Prevent authenticated users from modifying privileged columns directly
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' then
    if new.role is distinct from old.role
       or new.plan_tier is distinct from old.plan_tier
       or new.monthly_order_limit is distinct from old.monthly_order_limit
       or new.is_banned is distinct from old.is_banned
       or new.plan_started_at is distinct from old.plan_started_at
       or new.plan_expires_at is distinct from old.plan_expires_at
       or new.has_used_first_month_promo is distinct from old.has_used_first_month_promo then
      raise exception 'Không có quyền tự thay đổi vai trò, gói cước, thời hạn hoặc trạng thái khuyến mãi.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_columns on public.profiles;
create trigger trg_protect_profile_privileged_columns
  before update on public.profiles
  for each row execute procedure public.protect_profile_privileged_columns();

-- Automatically create a profile row whenever a new user signs up via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, plan_tier, monthly_order_limit)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    'free',
    100
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Shops (1 user can manage multiple Shopee / TikTok Shop stores)
create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  platform text not null check (platform in ('shopee', 'tiktok')),
  custom_column_map jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 3. SKU Costs (COGS per shop)
create table if not exists public.sku_costs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  sku_code text not null,
  product_name text,
  cost_price numeric(14, 2) not null check (cost_price >= 0),
  effective_from date not null default current_date,
  updated_at timestamptz not null default now(),
  unique (shop_id, sku_code)
);

-- 4. Audit Sessions (Summary of each reconciliation run - raw Excel is NEVER stored)
create table if not exists public.audit_sessions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid references public.shops(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('shopee', 'tiktok')),
  file_name text not null,
  period_start date,
  period_end date,
  total_orders integer not null default 0,
  completed_orders integer not null default 0,
  returned_orders integer not null default 0,
  total_gmv numeric(16, 2) not null default 0,
  total_seller_voucher numeric(16, 2) not null default 0,
  total_fees numeric(16, 2) not null default 0,
  total_affiliate_fee numeric(16, 2) not null default 0,
  total_shipping_loss numeric(16, 2) not null default 0,
  total_tax_withheld numeric(16, 2) not null default 0,
  total_net_payout numeric(16, 2) not null default 0,
  total_cogs numeric(16, 2) not null default 0,
  ad_spend numeric(16, 2) not null default 0,
  total_net_profit numeric(16, 2) not null default 0,
  flagged_orders_count integer not null default 0,
  potential_leak_amount numeric(16, 2) not null default 0,
  created_at timestamptz not null default now()
);

-- 5. Reconciled Orders
create table if not exists public.reconciled_orders (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.audit_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  order_id text not null,
  sku_code text not null,
  product_name text,
  quantity integer not null default 1,
  order_status text not null,
  raw_status text,
  order_date date,
  settlement_date date,
  gmv numeric(14, 2) not null default 0,
  seller_voucher numeric(14, 2) not null default 0,
  platform_fee_fixed numeric(14, 2) not null default 0,
  platform_fee_payment numeric(14, 2) not null default 0,
  platform_fee_service numeric(14, 2) not null default 0,
  platform_fee_infra numeric(14, 2) not null default 0,
  total_platform_fees numeric(14, 2) not null default 0,
  affiliate_fee numeric(14, 2) not null default 0,
  shipping_diff numeric(14, 2) not null default 0,
  tax_withheld numeric(14, 2) not null default 0,
  net_payout numeric(14, 2) not null default 0,
  cogs numeric(14, 2) not null default 0,
  net_profit numeric(14, 2) not null default 0,
  flags jsonb not null default '[]'::jsonb,
  estimated_leak_amount numeric(14, 2) not null default 0,
  ticket_status text not null default 'open' check (ticket_status in ('open', 'submitted', 'refunded', 'ignored'))
);

-- 6. Subscriptions (VietQR via SePay / PayOS)
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_code text not null check (plan_code in ('pro', 'agency')),
  billing_months integer not null default 1 check (billing_months in (1, 3, 6, 12)),
  original_amount_vnd numeric(14, 2) not null default 0,
  discount_pct integer not null default 0,
  is_first_month_promo boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'active', 'expired', 'cancelled')),
  amount_vnd numeric(14, 2) not null,
  payment_ref text unique not null,
  provider_tx_id text,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

-- Indexes for fast filtering
create index if not exists idx_shops_user on public.shops(user_id);
create index if not exists idx_sku_costs_shop on public.sku_costs(shop_id, sku_code);
create index if not exists idx_audit_sessions_user on public.audit_sessions(user_id, created_at desc);
create index if not exists idx_reconciled_orders_session on public.reconciled_orders(session_id);
create index if not exists idx_reconciled_orders_flags on public.reconciled_orders using gin(flags);
create index if not exists idx_subscriptions_ref on public.subscriptions(payment_ref);

-- Enable Row-Level Security (RLS) on ALL tables
alter table public.profiles enable row level security;
alter table public.shops enable row level security;
alter table public.sku_costs enable row level security;
alter table public.audit_sessions enable row level security;
alter table public.reconciled_orders enable row level security;
alter table public.subscriptions enable row level security;

-- Strict Policies: Users can ONLY read/write their own business data
drop policy if exists "profiles_own_data" on public.profiles;
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "shops_own_data" on public.shops;
create policy "shops_own_data" on public.shops
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "sku_costs_own_data" on public.sku_costs;
create policy "sku_costs_own_data" on public.sku_costs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "audit_sessions_own_data" on public.audit_sessions;
create policy "audit_sessions_own_data" on public.audit_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "reconciled_orders_own_data" on public.reconciled_orders;
create policy "reconciled_orders_own_data" on public.reconciled_orders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "subscriptions_read_own" on public.subscriptions;
create policy "subscriptions_read_own" on public.subscriptions
  for select using (auth.uid() = user_id);

drop policy if exists "subscriptions_insert_own_pending" on public.subscriptions;
