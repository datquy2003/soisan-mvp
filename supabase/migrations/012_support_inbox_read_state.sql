-- Migration 012: Persistent DB Read State & Partial Indexes for Support Inbox
-- Chạy 1 lần trong Supabase -> SQL Editor -> New query -> Run (100% idempotent, an toàn nếu chạy lại)

-- 1. Persistent read timestamps on public.support_reports so unread badges
--    never reappear after logout/login or across different browsers/devices.
alter table public.support_reports
  add column if not exists admin_seen_at timestamptz;

alter table public.support_reports
  add column if not exists user_seen_reply_at timestamptz;

-- 2. Partial indexes for O(1) ~1-2ms unread badge counts (AppHeader / Admin Inbox)
create index if not exists idx_support_reports_admin_unread
  on public.support_reports (created_at desc)
  where status = 'open' and admin_seen_at is null;

create index if not exists idx_support_reports_user_unread
  on public.support_reports (user_id, replied_at desc)
  where admin_reply is not null;
