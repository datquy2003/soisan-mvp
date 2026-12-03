-- Migration 004: Multi-Month Billing Cycles (1/3/6/12m), One-Time 1st-Month Promo & Exact Expiry Timestamps
-- Chạy đoạn SQL này trong Supabase -> SQL Editor -> New query -> Run

-- 1. Bổ sung cột theo dõi thời gian đăng ký - hết hạn chính xác từng giây & cờ đã dùng sale 30% tháng đầu
alter table public.profiles
  add column if not exists plan_started_at timestamptz,
  add column if not exists plan_expires_at timestamptz,
  add column if not exists has_used_first_month_promo boolean not null default false;

-- 2. Bổ sung thông tin chu kỳ tháng & chiết khấu vào bảng subscriptions
alter table public.subscriptions
  add column if not exists billing_months integer not null default 1 check (billing_months in (1, 3, 6, 12)),
  add column if not exists original_amount_vnd numeric(14, 2) not null default 0,
  add column if not exists discount_pct integer not null default 0,
  add column if not exists is_first_month_promo boolean not null default false;

-- Cập nhật cờ has_used_first_month_promo cho các tài khoản đã từng kích hoạt gói trước đó
update public.profiles p
set has_used_first_month_promo = true
where exists (
  select 1 from public.subscriptions s
  where s.user_id = p.id and s.status in ('active', 'expired')
);

-- Đồng bộ plan_started_at / plan_expires_at cho các tài khoản đang có gói active
update public.profiles p
set
  plan_started_at = sub.starts_at,
  plan_expires_at = sub.ends_at
from (
  select distinct on (user_id) user_id, starts_at, ends_at
  from public.subscriptions
  where status = 'active' and ends_at is not null
  order by user_id, ends_at desc
) sub
where p.id = sub.user_id and p.plan_expires_at is null;

-- 3. Khóa bảo mật: Chặn tuyệt đối user tự sửa ngày hết hạn hoặc tự reset cờ khuyến mãi lần đầu từ trình duyệt
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' then
    if new.role is distinct from old.role
       or new.plan_tier is distinct from old.plan_tier
       or new.monthly_order_limit is distinct from old.monthly_order_limit
       or new.is_banned is distinct from old.is_banned
       or new.plan_started_at is distinct from old.plan_started_at
       or new.plan_expires_at is distinct from old.plan_expires_at
       or new.has_used_first_month_promo is distinct from old.has_used_first_month_promo then
      raise exception 'Không có quyền tự thay đổi gói cước, thời hạn sử dụng hoặc trạng thái khuyến mãi.';
    end if;

    if new.agency_brand_name is distinct from old.agency_brand_name
       and old.plan_tier <> 'agency'
       and old.role <> 'superadmin' then
      raise exception 'Tính năng White-label thương hiệu chỉ dành cho gói Agency.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_columns on public.profiles;
create trigger trg_protect_profile_privileged_columns
  before update on public.profiles
  for each row execute procedure public.protect_profile_privileged_columns();

-- 4. Chặn client tự tạo dòng subscriptions giả mạo giá tiền (chỉ Server API /api/subscriptions/checkout mới được tạo)
drop policy if exists "subscriptions_insert_own_pending" on public.subscriptions;
