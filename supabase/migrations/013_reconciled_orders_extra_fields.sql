-- 013_reconciled_orders_extra_fields.sql
-- Preserve extended settlement breakdown fields on saved audit sessions so
-- reopening /audit/[sessionId] reproduces exact [11], [12], [14] and completedDate values.

ALTER TABLE public.reconciled_orders
  ADD COLUMN IF NOT EXISTS completed_date text,
  ADD COLUMN IF NOT EXISTS seller_coin_cashback numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS return_fee numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS platform_subsidy numeric NOT NULL DEFAULT 0;
