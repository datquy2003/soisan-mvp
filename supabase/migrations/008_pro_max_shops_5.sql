-- Migration 008: Upgrade Pro plan max shops quota from 3 to 5 shops
-- Run once in Supabase SQL Editor (100% idempotent, safe to re-run).

create or replace function public.enforce_shop_quota()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
  v_count integer;
  v_max integer;
begin
  select plan_tier, role, is_banned
    into v_tier, v_role, v_banned
    from public.profiles
    where id = new.user_id;

  if v_banned then
    raise exception 'Tài khoản đang bị cấm sử dụng.';
  end if;

  if v_role = 'superadmin' then
    return new;
  end if;

  v_max := case v_tier
    when 'agency' then 15
    when 'pro' then 5
    else 1
  end;

  select count(*) into v_count from public.shops where user_id = new.user_id;
  if v_count >= v_max then
    raise exception 'Đã đạt giới hạn tối đa % gian hàng của gói %.', v_max, upper(coalesce(v_tier, 'free'));
  end if;

  return new;
end;
$$;
