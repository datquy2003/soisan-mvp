-- 014_db_security_and_rls_perf.sql
-- Hardens SECURITY DEFINER trigger function privileges, upgrades all 8 RLS policies to
-- (select auth.uid()) InitPlan evaluation with TO authenticated, drops redundant duplicate
-- indexes, and adds covering index for sku_costs(user_id) FK.

-- 1. Revoke unnecessary direct RPC EXECUTE grants on SECURITY DEFINER trigger functions
REVOKE EXECUTE ON FUNCTION public.enforce_not_banned_write() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_pro_feature_gate() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_reconciled_order_insert_guard() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_session_quota() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_shop_quota() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_ticket_tracking_pro() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_profile_privileged_columns() FROM PUBLIC, anon, authenticated;

-- 2. Upgrade all 8 RLS policies to InitPlan (select auth.uid()) + TO authenticated
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = id)
  WITH CHECK ((select auth.uid()) = id);

DROP POLICY IF EXISTS shops_own_data ON public.shops;
CREATE POLICY shops_own_data ON public.shops
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS sku_costs_own_data ON public.sku_costs;
CREATE POLICY sku_costs_own_data ON public.sku_costs
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND EXISTS (
      SELECT 1
      FROM public.shops s
      WHERE s.id = sku_costs.shop_id
        AND s.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS audit_sessions_own_data ON public.audit_sessions;
CREATE POLICY audit_sessions_own_data ON public.audit_sessions
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      shop_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.shops s
        WHERE s.id = audit_sessions.shop_id
          AND s.user_id = (select auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS reconciled_orders_own_data ON public.reconciled_orders;
CREATE POLICY reconciled_orders_own_data ON public.reconciled_orders
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND EXISTS (
      SELECT 1
      FROM public.audit_sessions a
      WHERE a.id = reconciled_orders.session_id
        AND a.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS subscriptions_read_own ON public.subscriptions;
CREATE POLICY subscriptions_read_own ON public.subscriptions
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS support_reports_select_own ON public.support_reports;
CREATE POLICY support_reports_select_own ON public.support_reports
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- 3. Drop redundant duplicate indexes (unique constraints & named indexes already cover them)
DROP INDEX IF EXISTS public.idx_audit_sessions_user;
DROP INDEX IF EXISTS public.idx_sku_costs_shop;
DROP INDEX IF EXISTS public.idx_sku_costs_shop_sku;
DROP INDEX IF EXISTS public.idx_subscriptions_payment_ref;
DROP INDEX IF EXISTS public.idx_subscriptions_ref;

-- 4. Add covering index for foreign key sku_costs(user_id)
CREATE INDEX IF NOT EXISTS idx_sku_costs_user_id ON public.sku_costs (user_id);
