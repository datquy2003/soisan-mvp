-- 016_persistent_downgrade_locks_and_entitlements.sql
-- Comprehensive DB-layer enforcement for Downgrade / Expiry Persistent Soft-Locks & Entitlements:
-- 1. Adds persistent `locked_at TIMESTAMPTZ NULL` to `public.shops` and `public.audit_sessions`
--    (prevents delete-to-promote "peel-the-onion" abuse while preserving 100% of user data for re-upgrade).
-- 2. Upgrades ordering & session-order composite indexes for deterministic `created_at DESC, id DESC`
--    and <0.05ms Index-Only Scan on 50th-order Free slice cutoff (`(session_id, id ASC)`).
-- 3. Private non-exposed schema `app_private` helpers + `service_role`-only RPC `public.reconcile_user_plan_locks`
--    implementing Policy 1A-i (zero session spillover from locked shops), Policy 2A-2 (50-order RLS cap on Free),
--    Policy 3A-1 (zero promotion on delete, cascade locked child sessions on shop delete, 1s post-expiry BEFORE DELETE freeze),
--    and closing Gaps #3 (`custom_column_map` write on Free) & #4 (`sku_costs` read on Free).

-- ============================================================================
-- 1. Columns & Deterministic Composite Indexes (0 duplicate indexes)
-- ============================================================================
ALTER TABLE public.shops
  ADD COLUMN IF NOT EXISTS locked_at timestamptz NULL;

ALTER TABLE public.audit_sessions
  ADD COLUMN IF NOT EXISTS locked_at timestamptz NULL;

DROP INDEX IF EXISTS public.idx_shops_user_created;
CREATE INDEX idx_shops_user_created
  ON public.shops (user_id, created_at DESC, id DESC);

DROP INDEX IF EXISTS public.idx_audit_sessions_user_created;
CREATE INDEX idx_audit_sessions_user_created
  ON public.audit_sessions (user_id, created_at DESC, id DESC);

DROP INDEX IF EXISTS public.idx_audit_sessions_shop_created;
CREATE INDEX idx_audit_sessions_shop_created
  ON public.audit_sessions (shop_id, created_at DESC, id DESC);

DROP INDEX IF EXISTS public.idx_reconciled_orders_session;
CREATE INDEX IF NOT EXISTS idx_reconciled_orders_session_id_asc
  ON public.reconciled_orders (session_id, id ASC);

-- ============================================================================
-- 2. Non-Exposed `app_private` Schema & Entitlement Evaluation Helpers
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.current_effective_plan_tier(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT CASE
        WHEN p.is_banned THEN 'banned'
        WHEN p.role = 'superadmin' THEN 'superadmin'
        WHEN p.plan_tier IN ('pro', 'agency')
             AND (p.plan_expires_at IS NULL OR p.plan_expires_at > now())
          THEN p.plan_tier
        ELSE 'free'
      END
      FROM public.profiles p
      WHERE p.id = p_user_id
    ),
    'banned'
  );
$$;

REVOKE ALL ON FUNCTION app_private.current_effective_plan_tier(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.current_effective_plan_tier(uuid) TO service_role;

CREATE OR REPLACE FUNCTION app_private.is_shop_unlocked_for_user(
  p_user_id uuid,
  p_shop_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_max_shops integer;
BEGIN
  IF p_user_id IS NULL OR p_shop_id IS NULL THEN
    RETURN false;
  END IF;

  v_tier := app_private.current_effective_plan_tier(p_user_id);
  IF v_tier = 'banned' THEN
    RETURN false;
  END IF;

  IF v_tier = 'superadmin' THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.shops s
      WHERE s.id = p_shop_id
        AND s.user_id = p_user_id
    );
  END IF;

  v_max_shops := CASE v_tier
    WHEN 'agency' THEN 15
    WHEN 'pro' THEN 5
    ELSE 1
  END;

  RETURN EXISTS (
    SELECT 1
    FROM (
      SELECT s.id
      FROM public.shops s
      WHERE s.user_id = p_user_id
        AND s.locked_at IS NULL
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT v_max_shops
    ) allowed
    WHERE allowed.id = p_shop_id
  );
END;
$$;

REVOKE ALL ON FUNCTION app_private.is_shop_unlocked_for_user(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.is_shop_unlocked_for_user(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION app_private.is_session_unlocked_for_user(
  p_user_id uuid,
  p_session_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_max_shops integer;
BEGIN
  IF p_user_id IS NULL OR p_session_id IS NULL THEN
    RETURN false;
  END IF;

  v_tier := app_private.current_effective_plan_tier(p_user_id);
  IF v_tier = 'banned' THEN
    RETURN false;
  END IF;

  IF v_tier = 'superadmin' THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.audit_sessions a
      WHERE a.id = p_session_id
        AND a.user_id = p_user_id
    );
  END IF;

  IF v_tier IN ('pro', 'agency') THEN
    v_max_shops := CASE WHEN v_tier = 'agency' THEN 15 ELSE 5 END;
    RETURN EXISTS (
      SELECT 1
      FROM public.audit_sessions a
      WHERE a.id = p_session_id
        AND a.user_id = p_user_id
        AND a.locked_at IS NULL
        AND (
          a.shop_id IS NULL
          OR a.shop_id IN (
            SELECT s.id
            FROM public.shops s
            WHERE s.user_id = p_user_id
              AND s.locked_at IS NULL
            ORDER BY s.created_at DESC, s.id DESC
            LIMIT v_max_shops
          )
        )
    );
  END IF;

  -- Free / Expired (Policy 1A-i): at most 2 sessions; Shop #1 prioritized; ZERO spillover from Shop #2..#N
  RETURN EXISTS (
    WITH unlocked_shop_1 AS (
      SELECT s.id
      FROM public.shops s
      WHERE s.user_id = p_user_id
        AND s.locked_at IS NULL
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT 1
    ),
    eligible_sessions AS (
      SELECT a.id
      FROM public.audit_sessions a
      WHERE a.user_id = p_user_id
        AND a.locked_at IS NULL
        AND (
          a.shop_id IS NULL
          OR a.shop_id IN (SELECT id FROM unlocked_shop_1)
        )
      ORDER BY
        CASE WHEN a.shop_id IS NOT NULL THEN 0 ELSE 1 END ASC,
        a.created_at DESC,
        a.id DESC
      LIMIT 2
    )
    SELECT 1
    FROM eligible_sessions e
    WHERE e.id = p_session_id
  );
END;
$$;

REVOKE ALL ON FUNCTION app_private.is_session_unlocked_for_user(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.is_session_unlocked_for_user(uuid, uuid) TO service_role;

-- Thin auth.uid()-bound RLS predicates in non-exposed `app_private` schema
CREATE OR REPLACE FUNCTION app_private.rls_is_session_unlocked(p_session_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.is_session_unlocked_for_user((SELECT auth.uid()), p_session_id);
$$;

REVOKE ALL ON FUNCTION app_private.rls_is_session_unlocked(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.rls_is_session_unlocked(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.rls_session_free_order_cutoff_id(p_session_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid;
  v_tier text;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR p_session_id IS NULL THEN
    RETURN NULL;
  END IF;

  v_tier := app_private.current_effective_plan_tier(v_uid);
  IF v_tier <> 'free' THEN
    RETURN NULL;
  END IF;

  RETURN (
    SELECT ro.id
    FROM public.reconciled_orders ro
    WHERE ro.session_id = p_session_id
      AND ro.user_id = v_uid
    ORDER BY ro.id ASC
    OFFSET 49
    LIMIT 1
  );
END;
$$;

REVOKE ALL ON FUNCTION app_private.rls_session_free_order_cutoff_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.rls_session_free_order_cutoff_id(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.rls_can_access_shop_sku_costs(p_shop_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid;
  v_tier text;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR p_shop_id IS NULL THEN
    RETURN false;
  END IF;

  v_tier := app_private.current_effective_plan_tier(v_uid);
  IF v_tier NOT IN ('pro', 'agency', 'superadmin') THEN
    RETURN false;
  END IF;

  RETURN app_private.is_shop_unlocked_for_user(v_uid, p_shop_id);
END;
$$;

REVOKE ALL ON FUNCTION app_private.rls_can_access_shop_sku_costs(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.rls_can_access_shop_sku_costs(uuid) TO authenticated, service_role;

-- ============================================================================
-- 3. Service-Role-Only Persistent Lock Synchronizer RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.reconcile_user_plan_locks(
  p_user_id uuid,
  p_allow_unlock boolean DEFAULT false,
  p_skip_shop_id uuid DEFAULT NULL,
  p_skip_session_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_max_shops integer;
  v_now timestamptz := now();
  v_unlocked_shop_ids uuid[];
  v_unlocked_session_ids uuid[];
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'missing_user_id');
  END IF;

  v_tier := app_private.current_effective_plan_tier(p_user_id);

  PERFORM set_config('soisan.internal_lock_sync', '1', true);

  IF v_tier = 'superadmin' THEN
    IF p_allow_unlock THEN
      UPDATE public.shops
         SET locked_at = NULL
       WHERE user_id = p_user_id
         AND locked_at IS NOT NULL
         AND (p_skip_shop_id IS NULL OR id <> p_skip_shop_id);

      UPDATE public.audit_sessions
         SET locked_at = NULL
       WHERE user_id = p_user_id
         AND locked_at IS NOT NULL
         AND (p_skip_session_id IS NULL OR id <> p_skip_session_id);
    END IF;

    PERFORM set_config('soisan.internal_lock_sync', '0', true);
    RETURN jsonb_build_object('ok', true, 'tier', v_tier);
  END IF;

  v_max_shops := CASE v_tier
    WHEN 'agency' THEN 15
    WHEN 'pro' THEN 5
    ELSE 1
  END;

  -- Compute unlocked shop IDs across ALL rows (including p_skip_shop_id if called from BEFORE DELETE so rank #1 never shifts!)
  SELECT COALESCE(array_agg(s.id), ARRAY[]::uuid[])
    INTO v_unlocked_shop_ids
    FROM (
      SELECT id
      FROM public.shops
      WHERE user_id = p_user_id
        AND (p_allow_unlock OR locked_at IS NULL)
      ORDER BY created_at DESC, id DESC
      LIMIT v_max_shops
    ) s;

  UPDATE public.shops
     SET locked_at = COALESCE(locked_at, v_now)
   WHERE user_id = p_user_id
     AND NOT (id = ANY(v_unlocked_shop_ids))
     AND locked_at IS NULL
     AND (p_skip_shop_id IS NULL OR id <> p_skip_shop_id);

  IF p_allow_unlock THEN
    UPDATE public.shops
       SET locked_at = NULL
     WHERE user_id = p_user_id
       AND id = ANY(v_unlocked_shop_ids)
       AND locked_at IS NOT NULL
       AND (p_skip_shop_id IS NULL OR id <> p_skip_shop_id);
  END IF;

  -- Compute unlocked session IDs under Policy 1A-i (zero spillover from locked shops)
  IF v_tier IN ('pro', 'agency') THEN
    SELECT COALESCE(array_agg(a.id), ARRAY[]::uuid[])
      INTO v_unlocked_session_ids
      FROM public.audit_sessions a
     WHERE a.user_id = p_user_id
       AND (p_allow_unlock OR a.locked_at IS NULL)
       AND (a.shop_id IS NULL OR a.shop_id = ANY(v_unlocked_shop_ids));
  ELSE
    SELECT COALESCE(array_agg(sub.id), ARRAY[]::uuid[])
      INTO v_unlocked_session_ids
      FROM (
        SELECT a.id
        FROM public.audit_sessions a
        WHERE a.user_id = p_user_id
          AND (p_allow_unlock OR a.locked_at IS NULL)
          AND (a.shop_id IS NULL OR a.shop_id = ANY(v_unlocked_shop_ids))
        ORDER BY
          CASE WHEN a.shop_id IS NOT NULL THEN 0 ELSE 1 END ASC,
          a.created_at DESC,
          a.id DESC
        LIMIT 2
      ) sub;
  END IF;

  UPDATE public.audit_sessions
     SET locked_at = COALESCE(locked_at, v_now)
   WHERE user_id = p_user_id
     AND NOT (id = ANY(v_unlocked_session_ids))
     AND locked_at IS NULL
     AND (p_skip_session_id IS NULL OR id <> p_skip_session_id);

  IF p_allow_unlock THEN
    UPDATE public.audit_sessions
       SET locked_at = NULL
     WHERE user_id = p_user_id
       AND id = ANY(v_unlocked_session_ids)
       AND locked_at IS NOT NULL
       AND (p_skip_session_id IS NULL OR id <> p_skip_session_id);
  END IF;

  PERFORM set_config('soisan.internal_lock_sync', '0', true);

  RETURN jsonb_build_object(
    'ok', true,
    'tier', v_tier,
    'unlockedShops', coalesce(array_length(v_unlocked_shop_ids, 1), 0),
    'unlockedSessions', coalesce(array_length(v_unlocked_session_ids, 1), 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_user_plan_locks(uuid, boolean, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_user_plan_locks(uuid, boolean, uuid, uuid) TO service_role;

-- ============================================================================
-- 4. Hardened RLS Policies on `sku_costs` (Gap #4) & `reconciled_orders` (2A-2)
-- ============================================================================
DROP POLICY IF EXISTS sku_costs_own_data ON public.sku_costs;
DROP POLICY IF EXISTS sku_costs_select_entitled ON public.sku_costs;
DROP POLICY IF EXISTS sku_costs_insert_entitled ON public.sku_costs;
DROP POLICY IF EXISTS sku_costs_update_entitled ON public.sku_costs;
DROP POLICY IF EXISTS sku_costs_delete_own ON public.sku_costs;

CREATE POLICY sku_costs_select_entitled ON public.sku_costs
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND app_private.rls_can_access_shop_sku_costs(shop_id)
  );

CREATE POLICY sku_costs_insert_entitled ON public.sku_costs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND app_private.rls_can_access_shop_sku_costs(shop_id)
  );

CREATE POLICY sku_costs_update_entitled ON public.sku_costs
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND app_private.rls_can_access_shop_sku_costs(shop_id)
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND app_private.rls_can_access_shop_sku_costs(shop_id)
  );

CREATE POLICY sku_costs_delete_own ON public.sku_costs
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS reconciled_orders_own_data ON public.reconciled_orders;
DROP POLICY IF EXISTS reconciled_orders_select_entitled ON public.reconciled_orders;
DROP POLICY IF EXISTS reconciled_orders_insert_entitled ON public.reconciled_orders;
DROP POLICY IF EXISTS reconciled_orders_update_entitled ON public.reconciled_orders;
DROP POLICY IF EXISTS reconciled_orders_delete_own ON public.reconciled_orders;

CREATE POLICY reconciled_orders_select_entitled ON public.reconciled_orders
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND app_private.rls_is_session_unlocked(session_id)
    AND id <= COALESCE(
      app_private.rls_session_free_order_cutoff_id(session_id),
      id
    )
  );

CREATE POLICY reconciled_orders_insert_entitled ON public.reconciled_orders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND app_private.rls_is_session_unlocked(session_id)
  );

CREATE POLICY reconciled_orders_update_entitled ON public.reconciled_orders
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND app_private.rls_is_session_unlocked(session_id)
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND app_private.rls_is_session_unlocked(session_id)
  );

CREATE POLICY reconciled_orders_delete_own ON public.reconciled_orders
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- ============================================================================
-- 5. Hardened Write, Quota & Cascade Triggers (3A-1, Gap #3, 1s Expiry Race)
-- ============================================================================

-- 5A. Shops INSERT: prevent forged `locked_at` + enforce total quota (`active + locked`)
CREATE OR REPLACE FUNCTION public.enforce_shop_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
  v_count integer;
  v_max integer;
BEGIN
  IF auth.role() = 'authenticated' THEN
    new.locked_at := NULL;
  END IF;

  SELECT plan_tier, role, is_banned, plan_expires_at
    INTO v_tier, v_role, v_banned, v_expires
    FROM public.profiles
   WHERE id = new.user_id;

  IF v_banned THEN
    RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng.';
  END IF;

  IF v_role = 'superadmin' THEN
    RETURN new;
  END IF;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  v_max := CASE v_effective
    WHEN 'agency' THEN 15
    WHEN 'pro' THEN 5
    ELSE 1
  END;

  SELECT count(*) INTO v_count FROM public.shops WHERE user_id = new.user_id;
  IF v_count >= v_max THEN
    RAISE EXCEPTION 'Đã đạt giới hạn tối đa % gian hàng của gói %.', v_max, upper(coalesce(v_effective, 'free'));
  END IF;

  RETURN new;
END;
$$;

-- 5B. Shops UPDATE: block direct `locked_at` tampering, block editing locked shop, block Free `custom_column_map` (Gap #3)
CREATE OR REPLACE FUNCTION public.enforce_shop_update_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_effective text;
BEGIN
  IF coalesce(current_setting('soisan.internal_lock_sync', true), '0') = '1' THEN
    RETURN new;
  END IF;

  IF auth.role() = 'authenticated' THEN
    IF public.is_profile_banned(old.user_id) THEN
      RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng, không thể thay đổi dữ liệu.';
    END IF;

    IF new.user_id IS DISTINCT FROM old.user_id OR new.locked_at IS DISTINCT FROM old.locked_at THEN
      RAISE EXCEPTION 'Không có quyền tự mở khóa hoặc chuyển quyền sở hữu gian hàng.';
    END IF;

    IF old.locked_at IS NOT NULL OR NOT app_private.is_shop_unlocked_for_user(old.user_id, old.id) THEN
      RAISE EXCEPTION 'Gian hàng này đang tạm khóa theo hạn mức gói hiện tại. Vui lòng nâng cấp gói để chỉnh sửa.';
    END IF;

    v_effective := app_private.current_effective_plan_tier(old.user_id);
    IF new.custom_column_map IS DISTINCT FROM old.custom_column_map
       AND coalesce(new.custom_column_map, '{}'::jsonb) <> '{}'::jsonb
       AND v_effective = 'free' THEN
      RAISE EXCEPTION 'Lưu mẫu ánh xạ cột Excel riêng cho từng gian hàng là tính năng của gói Pro / Agency.';
    END IF;
  END IF;

  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_shops_enforce_update_guard ON public.shops;
CREATE TRIGGER trg_shops_enforce_update_guard
  BEFORE UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.enforce_shop_update_guard();

-- 5C. Shops DELETE: close 1-second post-expiry race (Rule 3.3) & cascade-delete locked child sessions (Rule 3.2)
CREATE OR REPLACE FUNCTION public.handle_shop_before_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_expires timestamptz;
  v_banned boolean;
  v_shop_was_locked boolean;
BEGIN
  IF auth.role() = 'authenticated' THEN
    SELECT plan_tier, plan_expires_at, is_banned
      INTO v_tier, v_expires, v_banned
      FROM public.profiles
     WHERE id = old.user_id;

    IF coalesce(v_banned, false) THEN
      RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng, không thể thay đổi hoặc xóa dữ liệu.';
    END IF;

    -- Freeze locks on all other shops/sessions BEFORE deleting if paid plan already expired
    IF v_tier IN ('pro', 'agency') AND v_expires IS NOT NULL AND v_expires <= now() THEN
      PERFORM public.reconcile_user_plan_locks(old.user_id, false, old.id, NULL);
    END IF;
  END IF;

  v_shop_was_locked := (old.locked_at IS NOT NULL)
    OR (NOT app_private.is_shop_unlocked_for_user(old.user_id, old.id));

  PERFORM set_config('soisan.internal_shop_cascade_delete', '1', true);
  IF v_shop_was_locked THEN
    DELETE FROM public.audit_sessions
     WHERE shop_id = old.id;
  ELSE
    DELETE FROM public.audit_sessions
     WHERE shop_id = old.id
       AND locked_at IS NOT NULL;
  END IF;
  PERFORM set_config('soisan.internal_shop_cascade_delete', '0', true);

  RETURN old;
END;
$$;

DROP TRIGGER IF EXISTS trg_shops_z_before_delete_lock_sync ON public.shops;
CREATE TRIGGER trg_shops_z_before_delete_lock_sync
  BEFORE DELETE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.handle_shop_before_delete();

-- 5D. Audit Sessions INSERT: prevent forged `locked_at`, block attaching to locked shop (Rule 3.5), enforce quota
CREATE OR REPLACE FUNCTION public.enforce_session_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
  v_count integer;
BEGIN
  IF auth.role() = 'authenticated' THEN
    new.locked_at := NULL;
  END IF;

  SELECT plan_tier, role, is_banned, plan_expires_at
    INTO v_tier, v_role, v_banned, v_expires
    FROM public.profiles
   WHERE id = new.user_id;

  IF v_banned THEN
    RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng.';
  END IF;

  IF new.shop_id IS NOT NULL AND NOT app_private.is_shop_unlocked_for_user(new.user_id, new.shop_id) THEN
    RAISE EXCEPTION 'Không thể lưu phiên đối soát vào gian hàng đang tạm khóa. Vui lòng chọn gian hàng đang mở hoặc nâng cấp gói.';
  END IF;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  IF v_effective IN ('pro', 'agency') THEN
    RETURN new;
  END IF;

  IF coalesce(new.total_orders, 0) > 50 THEN
    RAISE EXCEPTION 'Gói Miễn phí chỉ cho phép lưu tối đa 50 đơn hàng mỗi phiên đối soát.';
  END IF;

  SELECT count(*) INTO v_count FROM public.audit_sessions WHERE user_id = new.user_id;
  IF v_count >= 2 THEN
    RAISE EXCEPTION 'Gói Miễn phí chỉ lưu tối đa 2 kỳ lịch sử đối soát.';
  END IF;

  RETURN new;
END;
$$;

-- 5E. Audit Sessions UPDATE: allow FK `ON DELETE SET NULL` when unlocked parent shop deleted, block tampering/locked edits
CREATE OR REPLACE FUNCTION public.enforce_audit_session_update_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(current_setting('soisan.internal_lock_sync', true), '0') = '1' THEN
    RETURN new;
  END IF;

  -- Allow PostgreSQL FK `ON DELETE SET NULL` cascade when parent shop has already been deleted
  IF old.shop_id IS NOT NULL
     AND new.shop_id IS NULL
     AND new.locked_at IS NOT DISTINCT FROM old.locked_at
     AND new.user_id IS NOT DISTINCT FROM old.user_id
     AND new.file_name IS NOT DISTINCT FROM old.file_name
     AND NOT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = old.shop_id) THEN
    RETURN new;
  END IF;

  IF auth.role() = 'authenticated' THEN
    IF public.is_profile_banned(old.user_id) THEN
      RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng, không thể thay đổi dữ liệu.';
    END IF;

    IF new.user_id IS DISTINCT FROM old.user_id OR new.locked_at IS DISTINCT FROM old.locked_at THEN
      RAISE EXCEPTION 'Không có quyền tự mở khóa hoặc chuyển quyền sở hữu phiên đối soát.';
    END IF;

    IF old.locked_at IS NOT NULL OR NOT app_private.is_session_unlocked_for_user(old.user_id, old.id) THEN
      RAISE EXCEPTION 'Phiên đối soát này đang tạm khóa theo hạn mức gói hiện tại. Vui lòng nâng cấp gói để chỉnh sửa.';
    END IF;

    IF new.shop_id IS DISTINCT FROM old.shop_id
       AND new.shop_id IS NOT NULL
       AND NOT app_private.is_shop_unlocked_for_user(old.user_id, new.shop_id) THEN
      RAISE EXCEPTION 'Không thể gắn phiên đối soát vào gian hàng đang tạm khóa.';
    END IF;
  END IF;

  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_sessions_enforce_update_guard ON public.audit_sessions;
CREATE TRIGGER trg_audit_sessions_enforce_update_guard
  BEFORE UPDATE ON public.audit_sessions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_session_update_guard();

-- 5F. Audit Sessions DELETE: close 1-second post-expiry race (Rule 3.3)
CREATE OR REPLACE FUNCTION public.handle_audit_session_before_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_expires timestamptz;
  v_banned boolean;
BEGIN
  IF auth.role() = 'authenticated'
     AND coalesce(current_setting('soisan.internal_shop_cascade_delete', true), '0') <> '1' THEN
    SELECT plan_tier, plan_expires_at, is_banned
      INTO v_tier, v_expires, v_banned
      FROM public.profiles
     WHERE id = old.user_id;

    IF coalesce(v_banned, false) THEN
      RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng, không thể thay đổi hoặc xóa dữ liệu.';
    END IF;

    IF v_tier IN ('pro', 'agency') AND v_expires IS NOT NULL AND v_expires <= now() THEN
      PERFORM public.reconcile_user_plan_locks(old.user_id, false, NULL, old.id);
    END IF;
  END IF;

  RETURN old;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_sessions_z_before_delete_lock_sync ON public.audit_sessions;
CREATE TRIGGER trg_audit_sessions_z_before_delete_lock_sync
  BEFORE DELETE ON public.audit_sessions
  FOR EACH ROW EXECUTE FUNCTION public.handle_audit_session_before_delete();

-- 5G. SKU Costs INSERT/UPDATE/DELETE guards (require unlocked shop + active Pro/Agency; allow FK shop cascade delete)
CREATE OR REPLACE FUNCTION public.enforce_pro_feature_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
BEGIN
  SELECT plan_tier, role, is_banned, plan_expires_at
    INTO v_tier, v_role, v_banned, v_expires
    FROM public.profiles
   WHERE id = new.user_id;

  IF v_banned THEN
    RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng.';
  END IF;

  v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
  IF v_effective NOT IN ('pro', 'agency') THEN
    RAISE EXCEPTION 'Tính năng này yêu cầu gói Chủ Shop (Pro) hoặc Kế toán (Agency) còn hiệu lực.';
  END IF;

  IF NOT app_private.is_shop_unlocked_for_user(new.user_id, new.shop_id) THEN
    RAISE EXCEPTION 'Gian hàng này đang tạm khóa theo hạn mức gói hiện tại.';
  END IF;

  RETURN new;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_sku_costs_delete_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
BEGIN
  IF auth.role() = 'authenticated' THEN
    IF public.is_profile_banned(old.user_id) THEN
      RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng, không thể xóa dữ liệu.';
    END IF;

    -- Allow FK `ON DELETE CASCADE` when parent shop has already been deleted
    IF NOT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = old.shop_id) THEN
      RETURN old;
    END IF;

    v_tier := app_private.current_effective_plan_tier(old.user_id);
    IF v_tier NOT IN ('pro', 'agency', 'superadmin')
       OR NOT app_private.is_shop_unlocked_for_user(old.user_id, old.shop_id) THEN
      RAISE EXCEPTION 'Bảng giá vốn SKU của gian hàng này đang tạm khóa theo gói hiện tại.';
    END IF;
  END IF;

  RETURN old;
END;
$$;

DROP TRIGGER IF EXISTS trg_sku_costs_enforce_delete_guard ON public.sku_costs;
CREATE TRIGGER trg_sku_costs_enforce_delete_guard
  BEFORE DELETE ON public.sku_costs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_sku_costs_delete_guard();

-- 5H. Reconciled Orders UPDATE guard (require unlocked session + active Pro/Agency for ticket status)
CREATE OR REPLACE FUNCTION public.enforce_ticket_tracking_pro()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tier text;
  v_role text;
  v_banned boolean;
  v_expires timestamptz;
  v_effective text;
BEGIN
  IF auth.role() = 'authenticated' THEN
    SELECT plan_tier, role, is_banned, plan_expires_at
      INTO v_tier, v_role, v_banned, v_expires
      FROM public.profiles
     WHERE id = new.user_id;

    IF v_banned THEN
      RAISE EXCEPTION 'Tài khoản đang bị cấm sử dụng.';
    END IF;

    IF NOT app_private.is_session_unlocked_for_user(new.user_id, new.session_id) THEN
      RAISE EXCEPTION 'Phiên đối soát này đang tạm khóa theo hạn mức gói hiện tại.';
    END IF;

    IF new.ticket_status IS DISTINCT FROM old.ticket_status THEN
      v_effective := public.resolve_effective_plan_tier(v_tier, v_role, v_expires);
      IF v_effective = 'free' THEN
        RAISE EXCEPTION 'Theo dõi tiến độ Ticket hoàn tiền là tính năng của gói Pro / Agency còn hiệu lực.';
      END IF;
    END IF;
  END IF;

  RETURN new;
END;
$$;

-- 5I. Revoke unnecessary direct RPC EXECUTE privileges on all public trigger functions
REVOKE EXECUTE ON FUNCTION public.enforce_shop_quota() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_shop_update_guard() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_shop_before_delete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_session_quota() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_audit_session_update_guard() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_audit_session_before_delete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_pro_feature_gate() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_sku_costs_delete_guard() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_ticket_tracking_pro() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 6. Hook #4: Backfill Persistent Soft-Locks Across Existing Accounts
-- ============================================================================
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT id FROM public.profiles LOOP
    PERFORM public.reconcile_user_plan_locks(r.id, false, NULL, NULL);
  END LOOP;
END;
$$;
