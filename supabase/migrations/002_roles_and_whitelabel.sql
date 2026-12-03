-- Migration 002: Superadmin Role, Ban System, White-label Branding & Privilege Protection
-- Chạy đoạn SQL này trong Supabase -> SQL Editor -> New query -> Run

-- 1. Add new columns to public.profiles safely
alter table public.profiles
  add column if not exists role text not null default 'user' check (role in ('user', 'superadmin')),
  add column if not exists is_banned boolean not null default false,
  add column if not exists agency_brand_name text;

-- 2. Security Trigger: Prevent normal authenticated users from self-promoting role/plan_tier/ban status via client API
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  -- Only restrict calls made via browser/authenticated JWT; service_role & SQL Editor bypass this
  if auth.role() = 'authenticated' then
    if new.role is distinct from old.role
       or new.plan_tier is distinct from old.plan_tier
       or new.monthly_order_limit is distinct from old.monthly_order_limit
       or new.is_banned is distinct from old.is_banned then
      raise exception 'Không có quyền tự thay đổi vai trò, gói cước hoặc trạng thái khóa tài khoản.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_columns on public.profiles;
create trigger trg_protect_profile_privileged_columns
  before update on public.profiles
  for each row execute procedure public.protect_profile_privileged_columns();

-- 3. Tighten profiles RLS: users can read and update own safe fields (full_name, agency_brand_name), never delete directly
drop policy if exists "profiles_own_data" on public.profiles;
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;

create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- =========================================================================
-- 4. CẤP QUYỀN SUPERADMIN CHO TÀI KHOẢN CỦA BẠN (Thay email của bạn vào dưới):
-- =========================================================================
-- update public.profiles
-- set role = 'superadmin', plan_tier = 'agency', monthly_order_limit = 999999
-- where email = 'THAY_EMAIL_CUA_BAN@gmail.com';
