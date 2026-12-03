-- Migration 003: Server-Side Database Quota & Tier Enforcement Triggers
-- Chặn tuyệt đối ngay tại tầng PostgreSQL (kể cả khi có người cố tình gọi thẳng API qua Postman / DevTools)

-- 1. Nâng cấp trigger bảo vệ profiles: chặn luôn việc user Free/Pro tự sửa agency_brand_name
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
       or new.is_banned is distinct from old.is_banned then
      raise exception 'Không có quyền tự thay đổi vai trò, gói cước hoặc trạng thái khóa tài khoản.';
    end if;

    if new.agency_brand_name is distinct from old.agency_brand_name
       and old.plan_tier <> 'agency'
       and old.role <> 'superadmin' then
      raise exception 'Tính năng White-label thương hiệu chỉ dành cho gói Agency.';
    end if;
  end if;
  return new;
end;
$$;

-- 2. Chặn vượt số lượng Gian hàng (Free: 1, Pro: 3, Agency: 15, Superadmin: không giới hạn)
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
    when 'pro' then 3
    else 1
  end;

  select count(*) into v_count from public.shops where user_id = new.user_id;
  if v_count >= v_max then
    raise exception 'Đã đạt giới hạn tối đa % gian hàng của gói %.', v_max, upper(coalesce(v_tier, 'free'));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_shop_quota on public.shops;
create trigger trg_enforce_shop_quota
  before insert on public.shops
  for each row execute procedure public.enforce_shop_quota();

-- 3. Chặn vượt số kỳ lưu Lịch sử ở gói Free (Free: 2, Pro/Agency: không giới hạn)
create or replace function public.enforce_session_quota()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
  v_count integer;
begin
  select plan_tier, role, is_banned
    into v_tier, v_role, v_banned
    from public.profiles
    where id = new.user_id;

  if v_banned then
    raise exception 'Tài khoản đang bị cấm sử dụng.';
  end if;

  if v_role = 'superadmin' or v_tier in ('pro', 'agency') then
    return new;
  end if;

  select count(*) into v_count from public.audit_sessions where user_id = new.user_id;
  if v_count >= 2 then
    raise exception 'Gói Miễn phí chỉ lưu tối đa 2 kỳ lịch sử đối soát.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_session_quota on public.audit_sessions;
create trigger trg_enforce_session_quota
  before insert on public.audit_sessions
  for each row execute procedure public.enforce_session_quota();

-- 4. Chặn gói Free lưu Bảng giá vốn SKU cố định lên Cloud hoặc đổi trạng thái Ticket hoàn tiền
create or replace function public.enforce_pro_feature_gate()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
begin
  select plan_tier, role, is_banned
    into v_tier, v_role, v_banned
    from public.profiles
    where id = new.user_id;

  if v_banned then
    raise exception 'Tài khoản đang bị cấm sử dụng.';
  end if;

  if v_role = 'superadmin' or v_tier in ('pro', 'agency') then
    return new;
  end if;

  raise exception 'Tính năng này yêu cầu gói Chủ Shop (Pro) hoặc Kế toán (Agency).';
end;
$$;

drop trigger if exists trg_enforce_sku_costs_pro on public.sku_costs;
create trigger trg_enforce_sku_costs_pro
  before insert or update on public.sku_costs
  for each row execute procedure public.enforce_pro_feature_gate();

create or replace function public.enforce_ticket_tracking_pro()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
begin
  if new.ticket_status is distinct from old.ticket_status then
    select plan_tier, role into v_tier, v_role
      from public.profiles
      where id = new.user_id;

    if v_role <> 'superadmin' and coalesce(v_tier, 'free') = 'free' then
      raise exception 'Theo dõi tiến độ Ticket hoàn tiền là tính năng của gói Pro / Agency.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_ticket_tracking_pro on public.reconciled_orders;
create trigger trg_enforce_ticket_tracking_pro
  before update on public.reconciled_orders
  for each row execute procedure public.enforce_ticket_tracking_pro();
