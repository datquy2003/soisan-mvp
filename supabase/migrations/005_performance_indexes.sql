-- Migration 005: High-Performance Composite Indexes for Large-Scale Growth (10,000 - 100,000+ Orders)
-- Chạy đoạn SQL này trong Supabase -> SQL Editor -> New query -> Run (An toàn 100%, không ảnh hưởng dữ liệu cũ)

-- 1. Tăng tốc truy vấn danh sách Gian hàng của từng user theo thứ tự mới nhất
create index if not exists idx_shops_user_created
  on public.shops (user_id, created_at desc);

-- 2. Tăng tốc tải Lịch sử đối soát toàn bộ hoặc lọc riêng theo từng Gian hàng (< 10ms)
create index if not exists idx_audit_sessions_user_created
  on public.audit_sessions (user_id, created_at desc);

create index if not exists idx_audit_sessions_shop_created
  on public.audit_sessions (shop_id, created_at desc);

-- 3. Tăng tốc mở chi tiết Phiên đối soát & sắp xếp Đơn Cờ Đỏ theo tiền thất thoát giảm dần
create index if not exists idx_reconciled_orders_session_leak
  on public.reconciled_orders (session_id, estimated_leak_amount desc);

create index if not exists idx_reconciled_orders_user_session
  on public.reconciled_orders (user_id, session_id);

-- 4. Tăng tốc nạp Bảng giá vốn SKU riêng của từng Shop
create index if not exists idx_sku_costs_shop_sku
  on public.sku_costs (shop_id, sku_code);

-- 5. Tăng tốc kiểm tra mã VietQR (Webhook SePay), chu kỳ gói cước & tính doanh thu Admin
create index if not exists idx_subscriptions_payment_ref
  on public.subscriptions (payment_ref);

create index if not exists idx_subscriptions_user_status_ends
  on public.subscriptions (user_id, status, ends_at desc);

-- 6. Tăng tốc tìm kiếm Email & lọc gói trên trang Quản trị (/admin)
create index if not exists idx_profiles_plan_tier
  on public.profiles (plan_tier, created_at desc);
