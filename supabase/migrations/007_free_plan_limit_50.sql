-- Migration 007: Update Free plan order limit from 100 to 50 orders per audit
-- Run once in Supabase SQL Editor (100% idempotent, safe to re-run).

-- 1. Update default column value for future profiles
alter table public.profiles
  alter column monthly_order_limit set default 50;

-- 2. Update new-user trigger to assign 50 orders for Free tier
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
    50
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 3. Sync existing Free-tier profiles to 50 orders
update public.profiles
set monthly_order_limit = 50
where plan_tier = 'free'
  and role <> 'superadmin'
  and monthly_order_limit <> 50;
