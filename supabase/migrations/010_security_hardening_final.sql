-- Migration 010: Final DB Security Hardening (Free 50-Order Cap & Banned-User Write Guard)
-- Chạy 1 lần trong Supabase -> SQL Editor -> New query -> Run (100% idempotent, an toàn nếu chạy lại)

-- =========================================================================
-- 1. Helper kiểm tra nhanh tài khoản đang bị khóa (is_banned)
-- =========================================================================
create or replace function public.is_profile_banned(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select is_banned from public.profiles where id = p_user_id),
    false
  );
$$;

-- Chỉ cho phép trigger/postgres nội bộ gọi is_profile_banned, không lộ qua PostgREST RPC cho anon/authenticated
revoke all on function public.is_profile_banned(uuid) from public, anon, authenticated;
grant execute on function public.is_profile_banned(uuid) to service_role;

-- =========================================================================
-- 2. Siết enforce_session_quota: gói Free tối đa 2 kỳ & tối đa 50 đơn/kỳ
-- =========================================================================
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

  if coalesce(new.total_orders, 0) > 50 then
    raise exception 'Gói Miễn phí chỉ cho phép lưu tối đa 50 đơn hàng mỗi phiên đối soát.';
  end if;

  select count(*) into v_count from public.audit_sessions where user_id = new.user_id;
  if v_count >= 2 then
    raise exception 'Gói Miễn phí chỉ lưu tối đa 2 kỳ lịch sử đối soát.';
  end if;

  return new;
end;
$$;

-- =========================================================================
-- 3. Chặn gói Free lưu vượt 50 dòng đơn hàng/phiên trực tiếp vào reconciled_orders
--    và chặn tài khoản bị khóa chèn mới đơn hàng
-- =========================================================================
create or replace function public.enforce_reconciled_order_insert_guard()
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
  v_row_count integer;
begin
  if auth.role() <> 'authenticated' then
    return new;
  end if;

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

  select count(*) into v_row_count
    from public.reconciled_orders
    where session_id = new.session_id;

  if v_row_count >= 50 then
    raise exception 'Gói Miễn phí chỉ cho phép lưu tối đa 50 đơn hàng trong mỗi phiên đối soát.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_reconciled_order_insert_guard on public.reconciled_orders;
create trigger trg_enforce_reconciled_order_insert_guard
  before insert on public.reconciled_orders
  for each row execute procedure public.enforce_reconciled_order_insert_guard();

-- =========================================================================
-- 4. Chặn tài khoản đang bị khóa (is_banned) gửi UPDATE / DELETE trực tiếp qua PostgREST
--    (Không ảnh hưởng thao tác Superadmin / Service Role / cascade delete hệ thống)
-- =========================================================================
create or replace function public.enforce_not_banned_write()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' then
    if public.is_profile_banned(old.user_id) then
      raise exception 'Tài khoản đang bị cấm sử dụng, không thể thay đổi hoặc xóa dữ liệu.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_shops_block_banned_write on public.shops;
create trigger trg_shops_block_banned_write
  before update or delete on public.shops
  for each row execute procedure public.enforce_not_banned_write();

drop trigger if exists trg_audit_sessions_block_banned_write on public.audit_sessions;
create trigger trg_audit_sessions_block_banned_write
  before update or delete on public.audit_sessions
  for each row execute procedure public.enforce_not_banned_write();

drop trigger if exists trg_sku_costs_block_banned_write on public.sku_costs;
create trigger trg_sku_costs_block_banned_write
  before update or delete on public.sku_costs
  for each row execute procedure public.enforce_not_banned_write();

drop trigger if exists trg_reconciled_orders_block_banned_write on public.reconciled_orders;
create trigger trg_reconciled_orders_block_banned_write
  before update or delete on public.reconciled_orders
  for each row execute procedure public.enforce_not_banned_write();
