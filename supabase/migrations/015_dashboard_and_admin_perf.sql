-- 015_dashboard_and_admin_perf.sql
-- Level-2 safe performance optimization for /dashboard and /admin:
-- 1. Partial composite index on reconciled_orders for 7-day Claim Deadline queries
--    (eliminates scanning tens of thousands of expired historical orders).
-- 2. Partial covering index on reconciled_orders for Refunded ROI stats (Index-Only Scan).
-- 3. Partial covering index on subscriptions for Admin revenue SUM.
-- 4. Service-role-only SQL aggregate RPC `get_admin_dashboard_aggregates()` replacing
--    full-table downloads of shops, audit_sessions, and subscriptions in /admin.

-- 1. Partial index for Dashboard 7-day Claim Deadline ("Đua hạn khiếu nại")
CREATE INDEX IF NOT EXISTS idx_reconciled_orders_user_open_claim_date
  ON public.reconciled_orders (user_id, settlement_date DESC, order_date DESC)
  WHERE ticket_status = 'open' AND estimated_leak_amount > 0;

-- 2. Partial covering index for Dashboard Refunded ROI tracker ("Đã đòi lại từ sàn")
CREATE INDEX IF NOT EXISTS idx_reconciled_orders_user_refunded
  ON public.reconciled_orders (user_id, session_id)
  INCLUDE (estimated_leak_amount)
  WHERE ticket_status = 'refunded';

-- 3. Partial covering index for Admin paid subscription revenue aggregation
CREATE INDEX IF NOT EXISTS idx_subscriptions_active_expired_amount
  ON public.subscriptions (status)
  INCLUDE (amount_vnd)
  WHERE status IN ('active', 'expired');

-- 4. Server-only Admin aggregate RPC (strictly revoked from PUBLIC/anon/authenticated;
--    granted ONLY to service_role for Next.js server-side Superadmin handlers).
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_aggregates()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'shopCounts', COALESCE(
      (
        SELECT jsonb_object_agg(user_id::text, cnt)
        FROM (
          SELECT user_id, COUNT(*)::int AS cnt
          FROM public.shops
          GROUP BY user_id
        ) s
      ),
      '{}'::jsonb
    ),
    'sessionCounts', COALESCE(
      (
        SELECT jsonb_object_agg(user_id::text, cnt)
        FROM (
          SELECT user_id, COUNT(*)::int AS cnt
          FROM public.audit_sessions
          GROUP BY user_id
        ) a
      ),
      '{}'::jsonb
    ),
    'totalSessions', COALESCE(
      (SELECT COUNT(*)::int FROM public.audit_sessions),
      0
    ),
    'totalGmv', COALESCE(
      (SELECT SUM(COALESCE(total_gmv, 0))::double precision FROM public.audit_sessions),
      0
    ),
    'totalLeakCaught', COALESCE(
      (SELECT SUM(COALESCE(potential_leak_amount, 0))::double precision FROM public.audit_sessions),
      0
    ),
    'totalRevenueVnd', COALESCE(
      (
        SELECT SUM(COALESCE(amount_vnd, 0))::double precision
        FROM public.subscriptions
        WHERE status IN ('active', 'expired')
      ),
      0
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_admin_dashboard_aggregates() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_aggregates() TO service_role;
