-- Migration 016: Enforce Downgrade & Plan-Expiry Locks on Older Shops & Audit Sessions
-- When a user downgrades (Agency -> Pro, Agency/Pro -> Free) or a paid plan expires:
--   - Keeps ONLY the newest N shops active (Free: 1, Pro: 5, Agency: 15, Superadmin: unlimited)
--     ordered deterministically by (created_at DESC, id DESC).
--   - Locks ALL sessions belonging to locked older shops (for both Pro and Free).
--   - For Free tier (including expired Pro/Agency), keeps ONLY the 2 newest shop-eligible sessions active
--     and locks all older excess sessions.
--   - NEVER deletes data: renewing/upgrading unlocks all data automatically.
--   - Allows users to DELETE their own locked shops/sessions if they wish to free slots manually.
--   - Blocks direct PostgREST reads on `sku_costs` of locked shops and `reconciled_orders` of locked sessions,
--     and blocks all writes (UPDATE shops, INSERT/UPDATE/direct-DELETE sku_costs, INSERT/UPDATE audit_sessions
--     on locked shop/session, UPDATE reconciled_orders on locked session).

-- =========================================================================
-- 1. SECURITY INVOKER Set-Returning Helpers for Fast RLS InitPlan Evaluation
--    Uses only the caller's own RLS-visible rows in profiles/shops/audit_sessions.
-- =========================================================================
create or replace function public.current_user_unlocked_shop_ids()
returns setof uuid
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
  v_max integer;
begin
  if v_uid is null then
    return;
  end if;

  select plan_tier, role, is_banned, plan_expires_at
    into v_tier, v_role, v_banned, v_expires
    from public.profiles
    where id = v_uid;

  if coalesce(v_banned, false) then
    return;
  end if;

  if v_role = 'superadmin' then
    return query
      select s.id
      from public.shops s
      where s.user_id = v_uid;
    return;
  end if;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  v_max := case v_effective
    when 'agency' then 15
    when 'pro' then 5
    else 1
  end;

  return query
    select s.id
    from public.shops s
    where s.user_id = v_uid
    order by s.created_at desc, s.id desc
    limit v_max;
end;
$$;

grant execute on function public.current_user_unlocked_shop_ids() to authenticated;
revoke execute on function public.current_user_unlocked_shop_ids() from public, anon;

create or replace function public.current_user_unlocked_session_ids()
returns setof uuid
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
begin
  if v_uid is null then
    return;
  end if;

  select plan_tier, role, is_banned, plan_expires_at
    into v_tier, v_role, v_banned, v_expires
    from public.profiles
    where id = v_uid;

  if coalesce(v_banned, false) then
    return;
  end if;

  if v_role = 'superadmin' then
    return query
      select a.id
      from public.audit_sessions a
      where a.user_id = v_uid;
    return;
  end if;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);

  if v_effective in ('pro', 'agency') then
    return query
      select a.id
      from public.audit_sessions a
      where a.user_id = v_uid
        and (
          a.shop_id is null
          or a.shop_id in (select public.current_user_unlocked_shop_ids())
        );
    return;
  end if;

  -- Free (or expired paid plan): max 2 newest sessions among unlocked shop + unassigned
  return query
    select a.id
    from public.audit_sessions a
    where a.user_id = v_uid
      and (
        a.shop_id is null
        or a.shop_id in (select public.current_user_unlocked_shop_ids())
      )
    order by a.created_at desc, a.id desc
    limit 2;
end;
$$;

grant execute on function public.current_user_unlocked_session_ids() to authenticated;
revoke execute on function public.current_user_unlocked_session_ids() from public, anon;

-- =========================================================================
-- 2. Private Trigger Helpers (SECURITY DEFINER, strictly revoked from anon/auth)
-- =========================================================================
create or replace function public.is_shop_unlocked_for_user(
  p_user_id uuid,
  p_shop_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
  v_max integer;
begin
  if p_user_id is null or p_shop_id is null then
    return false;
  end if;

  select plan_tier, role, is_banned, plan_expires_at
    into v_tier, v_role, v_banned, v_expires
    from public.profiles
    where id = p_user_id;

  if coalesce(v_banned, false) then
    return false;
  end if;

  if v_role = 'superadmin' then
    return exists (
      select 1 from public.shops s
      where s.id = p_shop_id and s.user_id = p_user_id
    );
  end if;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  v_max := case v_effective
    when 'agency' then 15
    when 'pro' then 5
    else 1
  end;

  return exists (
    select 1
    from (
      select s.id
      from public.shops s
      where s.user_id = p_user_id
      order by s.created_at desc, s.id desc
      limit v_max
    ) top_shops
    where top_shops.id = p_shop_id
  );
end;
$$;

revoke all on function public.is_shop_unlocked_for_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_shop_unlocked_for_user(uuid, uuid) to service_role;

create or replace function public.is_session_unlocked_for_user(
  p_user_id uuid,
  p_session_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
  v_shop_id uuid;
begin
  if p_user_id is null or p_session_id is null then
    return false;
  end if;

  select plan_tier, role, is_banned, plan_expires_at
    into v_tier, v_role, v_banned, v_expires
    from public.profiles
    where id = p_user_id;

  if coalesce(v_banned, false) then
    return false;
  end if;

  select a.shop_id
    into v_shop_id
    from public.audit_sessions a
    where a.id = p_session_id and a.user_id = p_user_id;

  if not found then
    return false;
  end if;

  if v_role = 'superadmin' then
    return true;
  end if;

  if v_shop_id is not null and not public.is_shop_unlocked_for_user(p_user_id, v_shop_id) then
    return false;
  end if;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  if v_effective in ('pro', 'agency') then
    return true;
  end if;

  return exists (
    select 1
    from (
      select a.id
      from public.audit_sessions a
      where a.user_id = p_user_id
        and (
          a.shop_id is null
          or public.is_shop_unlocked_for_user(p_user_id, a.shop_id)
        )
      order by a.created_at desc, a.id desc
      limit 2
    ) top_sessions
    where top_sessions.id = p_session_id
  );
end;
$$;

revoke all on function public.is_session_unlocked_for_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_session_unlocked_for_user(uuid, uuid) to service_role;

-- =========================================================================
-- 3. Tighten Write Triggers to Block Mutations on Locked Shops & Sessions
--    (DELETE on locked shops / locked sessions remains allowed for self-cleanup!)
-- =========================================================================

-- 3A. Block UPDATE on locked shops (rename, platform change, column map edit)
create or replace function public.enforce_shop_update_unlocked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' then
    if not public.is_shop_unlocked_for_user(old.user_id, old.id) then
      raise exception 'Gian hàng này đang tạm khóa do vượt giới hạn của gói hiện tại. Vui lòng nâng cấp gói hoặc xóa bớt gian hàng cũ.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_shop_update_unlocked() from public, anon, authenticated;

drop trigger if exists trg_enforce_shop_update_unlocked on public.shops;
create trigger trg_enforce_shop_update_unlocked
  before update on public.shops
  for each row execute procedure public.enforce_shop_update_unlocked();

-- 3B. Upgrade sku_costs gate: require Pro/Agency active AND unlocked target shop
--     (Preserves parent shop ON DELETE CASCADE by checking if parent shop still exists on DELETE)
create or replace function public.enforce_pro_feature_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_shop_id uuid;
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
begin
  if auth.role() <> 'authenticated' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    v_uid := old.user_id;
    v_shop_id := old.shop_id;
    -- Allow FK ON DELETE CASCADE when the parent shop itself has already been deleted
    if not exists (select 1 from public.shops s where s.id = v_shop_id) then
      return old;
    end if;
  else
    v_uid := new.user_id;
    v_shop_id := new.shop_id;
  end if;

  select plan_tier, role, is_banned, plan_expires_at
    into v_tier, v_role, v_banned, v_expires
    from public.profiles
    where id = v_uid;

  if coalesce(v_banned, false) then
    raise exception 'Tài khoản đang bị cấm sử dụng.';
  end if;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  if v_effective not in ('pro', 'agency') then
    raise exception 'Tính năng này yêu cầu gói Chủ Shop (Pro) hoặc Kế toán (Agency) còn hiệu lực.';
  end if;

  if not public.is_shop_unlocked_for_user(v_uid, v_shop_id) then
    raise exception 'Gian hàng này đang tạm khóa do vượt giới hạn của gói hiện tại, không thể chỉnh sửa bảng giá vốn SKU.';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.enforce_pro_feature_gate() from public, anon, authenticated;

drop trigger if exists trg_enforce_sku_costs_pro on public.sku_costs;
create trigger trg_enforce_sku_costs_pro
  before insert or update or delete on public.sku_costs
  for each row execute procedure public.enforce_pro_feature_gate();

-- 3C. Upgrade enforce_session_quota: ALSO block inserting a new session into a locked shop!
create or replace function public.enforce_session_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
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

  if coalesce(v_banned, false) then
    raise exception 'Tài khoản đang bị cấm sử dụng.';
  end if;

  if new.shop_id is not null and not public.is_shop_unlocked_for_user(new.user_id, new.shop_id) then
    raise exception 'Gian hàng này đang tạm khóa do vượt giới hạn của gói hiện tại, không thể lưu kỳ đối soát mới vào đây.';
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

revoke all on function public.enforce_session_quota() from public, anon, authenticated;

-- 3D. Block UPDATE on locked audit_sessions (rename or re-attaching to a locked shop)
--     Allows FK ON DELETE SET NULL cascade cleanly when user deletes a locked parent shop.
create or replace function public.enforce_session_update_unlocked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' then
    -- Allow Postgres FK ON DELETE SET NULL when parent shop row has just been deleted
    if old.shop_id is not null
       and new.shop_id is null
       and new.file_name is not distinct from old.file_name
       and not exists (select 1 from public.shops s where s.id = old.shop_id) then
      return new;
    end if;

    if not public.is_session_unlocked_for_user(old.user_id, old.id) then
      raise exception 'Kỳ đối soát này đang tạm khóa do vượt giới hạn của gói hiện tại, không thể chỉnh sửa.';
    end if;
    if new.shop_id is not null
       and new.shop_id is distinct from old.shop_id
       and not public.is_shop_unlocked_for_user(old.user_id, new.shop_id) then
      raise exception 'Không thể gắn kỳ đối soát vào gian hàng đang tạm khóa.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_session_update_unlocked() from public, anon, authenticated;

drop trigger if exists trg_enforce_session_update_unlocked on public.audit_sessions;
create trigger trg_enforce_session_update_unlocked
  before update on public.audit_sessions
  for each row execute procedure public.enforce_session_update_unlocked();

-- 3E. Upgrade enforce_ticket_tracking_pro: ALSO block updating ticket_status on a locked session!
create or replace function public.enforce_ticket_tracking_pro()
returns trigger
language plpgsql
security definer
set search_path = ''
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

    if coalesce(v_banned, false) then
      raise exception 'Tài khoản đang bị cấm sử dụng.';
    end if;

    v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
    if v_effective = 'free' then
      raise exception 'Theo dõi tiến độ Ticket hoàn tiền là tính năng của gói Pro / Agency còn hiệu lực.';
    end if;

    if auth.role() = 'authenticated'
       and not public.is_session_unlocked_for_user(old.user_id, old.session_id) then
      raise exception 'Kỳ đối soát này đang tạm khóa theo gói hiện tại, không thể cập nhật tiến độ Ticket.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_ticket_tracking_pro() from public, anon, authenticated;

-- =========================================================================
-- 4. Lock Direct PostgREST Reads of Child Detail Tables (`sku_costs` & `reconciled_orders`)
--    for Locked Shops & Locked Sessions (while keeping `shops` & `audit_sessions` listable
--    so users can see their locked items and delete old ones if desired).
-- =========================================================================
drop policy if exists sku_costs_own_data on public.sku_costs;
create policy sku_costs_own_data on public.sku_costs
  for all
  to authenticated
  using (
    (select auth.uid()) = user_id
    and shop_id in (select public.current_user_unlocked_shop_ids())
  )
  with check (
    (select auth.uid()) = user_id
    and shop_id in (select public.current_user_unlocked_shop_ids())
  );

drop policy if exists reconciled_orders_own_data on public.reconciled_orders;
create policy reconciled_orders_own_data on public.reconciled_orders
  for all
  to authenticated
  using (
    (select auth.uid()) = user_id
    and session_id in (select public.current_user_unlocked_session_ids())
  )
  with check (
    (select auth.uid()) = user_id
    and session_id in (select public.current_user_unlocked_session_ids())
  );

-- 5. Supporting composite index for deterministic (user_id, created_at desc, id desc) ordering
create index if not exists idx_shops_user_created_id
  on public.shops (user_id, created_at desc, id desc);

create index if not exists idx_audit_sessions_user_created_id
  on public.audit_sessions (user_id, created_at desc, id desc);

-- Drop superseded narrower indexes so there are 0 duplicate-index advisor warnings
drop index if exists public.idx_shops_user_created;
drop index if exists public.idx_audit_sessions_user_created;
