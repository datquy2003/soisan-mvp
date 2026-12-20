-- Migration 011: Ensure ALL Quota, Pro-Feature, Ticket-Tracking & Banned-Write Triggers Are Bound
-- Root cause: Migrations 009 & 010 updated trigger functions with `create or replace function`,
-- assuming Migration 003 had already created the `CREATE TRIGGER` bindings.
-- Running this idempotent migration guarantees 100% of DB-layer quota & security triggers
-- and performance indexes are actively attached on live Supabase.

-- 1. Bind Shop Quota Trigger (Free=1, Pro=5, Agency=15, Superadmin=∞; expiry & ban aware)
drop trigger if exists trg_enforce_shop_quota on public.shops;
create trigger trg_enforce_shop_quota
  before insert on public.shops
  for each row execute procedure public.enforce_shop_quota();

-- 2. Bind Session Quota Trigger (Free max 2 sessions & max 50 orders/session; expiry & ban aware)
drop trigger if exists trg_enforce_session_quota on public.audit_sessions;
create trigger trg_enforce_session_quota
  before insert on public.audit_sessions
  for each row execute procedure public.enforce_session_quota();

-- 3. Bind Pro Feature Gate on SKU Costs (Pro/Agency active only; ban aware)
drop trigger if exists trg_enforce_sku_costs_pro on public.sku_costs;
create trigger trg_enforce_sku_costs_pro
  before insert or update on public.sku_costs
  for each row execute procedure public.enforce_pro_feature_gate();

-- 4. Bind Pro Ticket Tracking Gate on Reconciled Orders (Pro/Agency active only; ban aware)
drop trigger if exists trg_enforce_ticket_tracking_pro on public.reconciled_orders;
create trigger trg_enforce_ticket_tracking_pro
  before update on public.reconciled_orders
  for each row execute procedure public.enforce_ticket_tracking_pro();

-- 5. Re-verify Free 50-row Reconciled Orders Insert Guard (Migration 010)
drop trigger if exists trg_enforce_reconciled_order_insert_guard on public.reconciled_orders;
create trigger trg_enforce_reconciled_order_insert_guard
  before insert on public.reconciled_orders
  for each row execute procedure public.enforce_reconciled_order_insert_guard();

-- 6. Re-verify Banned-User Write Guard on UPDATE/DELETE (Migration 010)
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

-- 7. Re-verify Privileged Profile Columns & URL/Avatar Protection Trigger (Migration 009)
drop trigger if exists trg_protect_profile_privileged_columns on public.profiles;
create trigger trg_protect_profile_privileged_columns
  before update on public.profiles
  for each row execute procedure public.protect_profile_privileged_columns();

-- 8. Ensure is_profile_banned RPC stays private (service_role only, 0 anon/auth exposure)
revoke all on function public.is_profile_banned(uuid) from public, anon, authenticated;
grant execute on function public.is_profile_banned(uuid) to service_role;

-- 9. Ensure Core Performance Indexes Exist (Migration 005 idempotent safety)
create index if not exists idx_shops_user_created
  on public.shops (user_id, created_at desc);

create index if not exists idx_audit_sessions_user_created
  on public.audit_sessions (user_id, created_at desc);

create index if not exists idx_audit_sessions_shop_created
  on public.audit_sessions (shop_id, created_at desc)
  where shop_id is not null;

create index if not exists idx_reconciled_orders_session_leak
  on public.reconciled_orders (session_id, estimated_leak_amount desc);

create index if not exists idx_sku_costs_shop_sku
  on public.sku_costs (shop_id, sku_code);

create index if not exists idx_subscriptions_user_created
  on public.subscriptions (user_id, created_at desc);
