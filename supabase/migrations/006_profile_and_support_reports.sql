-- Migration 006: User Profile Shop Info (Avatar, Phone, Shopee/TikTok Links) & Support Issue Reports
-- Run once in Supabase SQL Editor (100% idempotent, safe to re-run).

-- 1. Extend public.profiles with optional shop/contact info
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists shopee_url text;
alter table public.profiles add column if not exists tiktok_url text;

-- 2. Create support_reports table for user issue reporting -> Admin inbox
create table if not exists public.support_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  user_email text not null,
  user_name text not null,
  user_phone text,
  plan_tier text not null default 'free',
  category text not null check (
    category in (
      'excel_parse',
      'reconcile_math',
      'billing_payment',
      'account_auth',
      'feature_request',
      'other'
    )
  ),
  title text not null,
  description text not null,
  page_path text,
  status text not null default 'open' check (
    status in ('open', 'in_progress', 'resolved', 'closed')
  ),
  admin_reply text,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Enable strict Row-Level Security (RLS)
alter table public.support_reports enable row level security;

drop policy if exists "support_reports_select_own" on public.support_reports;
create policy "support_reports_select_own"
  on public.support_reports
  for select
  using (auth.uid() = user_id);

drop policy if exists "support_reports_insert_own" on public.support_reports;
create policy "support_reports_insert_own"
  on public.support_reports
  for insert
  with check (auth.uid() = user_id);

-- 4. Performance indexes for fast Admin inbox & User report history
create index if not exists idx_support_reports_status_created
  on public.support_reports (status, created_at desc);

create index if not exists idx_support_reports_user_created
  on public.support_reports (user_id, created_at desc);
