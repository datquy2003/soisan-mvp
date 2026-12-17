-- Migration 009: Comprehensive Database Security Hardening (RLS, Expiry-Aware Quotas, URL/Avatar Guards & Replay Protection)
-- Chạy 1 lần trong Supabase -> SQL Editor -> New query -> Run (100% idempotent, an toàn nếu chạy lại)

-- =========================================================================
-- 1. Helper giải mã gói hiệu lực thực tế (có xét cả plan_expires_at!)
-- =========================================================================
create or replace function public.resolve_effective_plan_tier(
  p_tier text,
  p_role text,
  p_expires_at timestamptz
)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_role = 'superadmin' then 'agency'
    when p_tier in ('pro', 'agency')
         and (p_expires_at is null or p_expires_at > now())
      then p_tier
    else 'free'
  end;
$$;

-- =========================================================================
-- 2. Đóng lỗ hổng INSERT trực tiếp vào support_reports từ trình duyệt (PostgREST)
--    Mọi báo cáo bắt buộc đi qua Server API /api/support-reports (có rate-limit & chống trùng lặp)
-- =========================================================================
drop policy if exists "support_reports_insert_own" on public.support_reports;

-- =========================================================================
-- 3. Siết chặt Trigger bảo vệ bảng profiles trước thao tác trực tiếp qua PostgREST:
--    - Chặn user bị khóa tự cập nhật hồ sơ
--    - Chặn tự nâng quyền / đổi gói / đổi ngày hết hạn / reset promo
--    - Chặn user hết hạn gói Agency tự sửa agency_brand_name
--    - Kiểm tra định dạng an toàn cho shopee_url, tiktok_url, avatar_url, full_name, phone
-- =========================================================================
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_effective_tier text;
begin
  if auth.role() = 'authenticated' then
    if old.is_banned then
      raise exception 'Tài khoản đang bị cấm sử dụng, không thể cập nhật thông tin.';
    end if;

    if new.role is distinct from old.role
       or new.plan_tier is distinct from old.plan_tier
       or new.monthly_order_limit is distinct from old.monthly_order_limit
       or new.is_banned is distinct from old.is_banned
       or new.plan_started_at is distinct from old.plan_started_at
       or new.plan_expires_at is distinct from old.plan_expires_at
       or new.has_used_first_month_promo is distinct from old.has_used_first_month_promo then
      raise exception 'Không có quyền tự thay đổi gói cước, thời hạn sử dụng hoặc trạng thái khuyến mãi.';
    end if;

    v_effective_tier := public.resolve_effective_plan_tier(
      old.plan_tier,
      old.role,
      old.plan_expires_at
    );

    if new.agency_brand_name is distinct from old.agency_brand_name then
      if v_effective_tier <> 'agency' then
        raise exception 'Tính năng White-label thương hiệu chỉ dành cho gói Agency còn hiệu lực.';
      end if;
      if new.agency_brand_name is not null and length(new.agency_brand_name) > 120 then
        raise exception 'Tên thương hiệu White-label tối đa 120 ký tự.';
      end if;
    end if;

    if new.full_name is distinct from old.full_name
       and new.full_name is not null
       and length(new.full_name) > 80 then
      raise exception 'Tên hiển thị tối đa 80 ký tự.';
    end if;

    if new.phone is distinct from old.phone
       and new.phone is not null
       and new.phone <> ''
       and new.phone !~ '^\+?[0-9]{9,15}$' then
      raise exception 'Số điện thoại không hợp lệ.';
    end if;

    if new.shopee_url is distinct from old.shopee_url
       and new.shopee_url is not null
       and new.shopee_url <> '' then
      if length(new.shopee_url) > 500 or new.shopee_url !~* '^https?://[^/\s]+\.[^/\s]+' then
        raise exception 'Link Shopee không hợp lệ vì lý do bảo mật.';
      end if;
    end if;

    if new.tiktok_url is distinct from old.tiktok_url
       and new.tiktok_url is not null
       and new.tiktok_url <> '' then
      if length(new.tiktok_url) > 500 or new.tiktok_url !~* '^https?://[^/\s]+\.[^/\s]+' then
        raise exception 'Link TikTok Shop không hợp lệ vì lý do bảo mật.';
      end if;
    end if;

    if new.avatar_url is distinct from old.avatar_url
       and new.avatar_url is not null
       and new.avatar_url <> '' then
      if length(new.avatar_url) > 160000 then
        raise exception 'Ảnh đại diện vượt quá dung lượng cho phép.';
      end if;
      if not (
        new.avatar_url ~* '^https://[^/\s]+\.[^/\s]+'
        or new.avatar_url ~* '^data:image/(webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$'
      ) then
        raise exception 'Định dạng ảnh đại diện không hợp lệ (chỉ nhận HTTPS hoặc JPG/PNG/WebP).';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_columns on public.profiles;
create trigger trg_protect_profile_privileged_columns
  before update on public.profiles
  for each row execute procedure public.protect_profile_privileged_columns();

-- =========================================================================
-- 4. Cập nhật toàn bộ Quota Trigger để kiểm tra ĐÚNG plan_expires_at & is_banned
-- =========================================================================
create or replace function public.enforce_shop_quota()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
  v_count integer;
  v_max integer;
begin
  select plan_tier, role, is_banned, plan_expires_at
    into v_tier, v_role, v_banned, v_expires
    from public.profiles
    where id = new.user_id;

  if v_banned then
    raise exception 'Tài khoản đang bị cấm sử dụng.';
  end if;

  if v_role = 'superadmin' then
    return new;
  end if;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  v_max := case v_effective
    when 'agency' then 15
    when 'pro' then 5
    else 1
  end;

  select count(*) into v_count from public.shops where user_id = new.user_id;
  if v_count >= v_max then
    raise exception 'Đã đạt giới hạn tối đa % gian hàng của gói %.', v_max, upper(coalesce(v_effective, 'free'));
  end if;

  return new;
end;
$$;

create or replace function public.enforce_session_quota()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
  v_count integer;
begin
  select plan_tier, role, is_banned, plan_expires_at
    into v_tier, v_role, v_banned, v_expires
    from public.profiles
    where id = new.user_id;

  if v_banned then
    raise exception 'Tài khoản đang bị cấm sử dụng.';
  end if;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  if v_effective in ('pro', 'agency') then
    return new;
  end if;

  select count(*) into v_count from public.audit_sessions where user_id = new.user_id;
  if v_count >= 2 then
    raise exception 'Gói Miễn phí chỉ lưu tối đa 2 kỳ lịch sử đối soát.';
  end if;

  return new;
end;
$$;

create or replace function public.enforce_pro_feature_gate()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
begin
  select plan_tier, role, is_banned, plan_expires_at
    into v_tier, v_role, v_banned, v_expires
    from public.profiles
    where id = new.user_id;

  if v_banned then
    raise exception 'Tài khoản đang bị cấm sử dụng.';
  end if;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  if v_effective in ('pro', 'agency') then
    return new;
  end if;

  raise exception 'Tính năng này yêu cầu gói Chủ Shop (Pro) hoặc Kế toán (Agency) còn hiệu lực.';
end;
$$;

create or replace function public.enforce_ticket_tracking_pro()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
begin
  if new.ticket_status is distinct from old.ticket_status then
    select plan_tier, role, is_banned, plan_expires_at
      into v_tier, v_role, v_banned, v_expires
      from public.profiles
      where id = new.user_id;

    if v_banned then
      raise exception 'Tài khoản đang bị cấm sử dụng.';
    end if;

    v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
    if v_effective = 'free' then
      raise exception 'Theo dõi tiến độ Ticket hoàn tiền là tính năng của gói Pro / Agency còn hiệu lực.';
    end if;
  end if;
  return new;
end;
$$;

-- =========================================================================
-- 5. Siết RLS sở hữu liên bảng (chặn gán shop_id / session_id của người khác)
-- =========================================================================
drop policy if exists "sku_costs_own_data" on public.sku_costs;
create policy "sku_costs_own_data" on public.sku_costs
  for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.shops s
      where s.id = shop_id and s.user_id = auth.uid()
    )
  );

drop policy if exists "audit_sessions_own_data" on public.audit_sessions;
create policy "audit_sessions_own_data" on public.audit_sessions
  for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (
      shop_id is null
      or exists (
        select 1 from public.shops s
        where s.id = shop_id and s.user_id = auth.uid()
      )
    )
  );

drop policy if exists "reconciled_orders_own_data" on public.reconciled_orders;
create policy "reconciled_orders_own_data" on public.reconciled_orders
  for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.audit_sessions a
      where a.id = session_id and a.user_id = auth.uid()
    )
  );

-- =========================================================================
-- 6. Chống phát lại cùng 1 mã giao dịch ngân hàng (provider_tx_id) ở Webhook SePay
-- =========================================================================
create unique index if not exists idx_subscriptions_unique_provider_tx_id
  on public.subscriptions (provider_tx_id)
  where provider_tx_id is not null and provider_tx_id <> '';
