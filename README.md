# SoiSàn — Micro-SaaS Đối Soát Excel Shopee & TikTok Shop VN

Công cụ Micro-SaaS hoàn chỉnh (đủ 4 chặng MVP) giúp chủ shop Shopee & TikTok Shop Việt Nam phát hiện nhanh **đơn bán lỗ, thất thoát phí đơn hoàn, lệch cước vận chuyển**, theo dõi tiến độ **Ticket hoàn tiền**, và xuất **bảng kê thuế sàn khấu trừ** sạch đẹp gửi kế toán.

---

## Các tính năng đã hoàn thiện (Chặng 1 → Chặng 4)

### Chặng 1 & 2 — Core Engine & Dashboard 4 Tabs
- Tự động đọc & chuẩn hóa file Excel/CSV **Shopee** (tự bỏ qua 4–6 dòng metadata đầu sheet) và **TikTok Shop**, kèm **Column Mapper** khi sàn đổi tên cột.
- **6 luật Cờ Đỏ 100% logic thuần (Deterministic Rule Engine):**
  1. `NEGATIVE_PAYOUT`: Đơn âm tiền về ví.
  2. `RETURN_FEE_LEAK`: Đơn hoàn nghi ngờ chưa hoàn phí cố định/dịch vụ hoặc bị trừ cước hoàn.
  3. `NEGATIVE_PROFIT`: Đơn bán lỗ sau giá vốn SKU.
  4. `HIGH_FEE_RATIO`: Phí sàn + Affiliate vượt ngưỡng (mặc định 30%, chỉnh realtime).
  5. `SHIPPING_OVERCHARGE`: Chênh lệch cước vận chuyển Shop chịu.
  6. `MISSING_COGS`: SKU chưa nhập giá vốn.
- Copy mẫu **Ticket khiếu nại 1 chạm** + Xuất báo cáo **Excel 4 Sheet cho Kế toán**.
- Có sẵn nút **Demo 1 chạm** (Shopee 20 đơn & TikTok Shop 10 đơn).

### Chặng 3 — Supabase Auth, Gian hàng, Lịch sử & Theo dõi Ticket
- Trang `/login`: Đăng nhập / Đăng ký tài khoản Supabase Auth (tự động tạo hồ sơ `profiles` qua database trigger).
- Trang `/dashboard`: Quản lý nhiều gian hàng Shopee/TikTok, lưu bảng giá vốn SKU riêng cho từng gian hàng, xem tổng hợp lịch sử đối soát.
- Trang `/audit/[sessionId]`: Mở lại các kỳ đã đối soát và cập nhật **trạng thái Ticket hoàn tiền** (`Chưa gửi Ticket` → `Đã gửi sàn` → `Đã được hoàn tiền` → `Bỏ qua`).
- Hỗ trợ **Chế độ Cục bộ (Local Demo Mode)** tự động khi chưa cấu hình `.env.local` để test ngay lập tức.

### Chặng 4 — Thanh toán tự động VietQR (SePay / PayOS)
- Trang `/pricing`: Bảng giá 3 gói (`Miễn phí 0đ`, `Pro 299.000đ/tháng`, `Agency 799.000đ/tháng`) tạo mã **VietQR động** kèm mã nội dung chuyển khoản riêng (`SOISANPROxxxxxx`).
- API `/api/webhooks/sepay`: Webhook xác thực `Authorization: Apikey <SEPAY_WEBHOOK_SECRET>`, tự đối chiếu số tiền + mã chuyển khoản, kích hoạt gói 30 ngày và mở khóa không giới hạn đơn ngay lập tức.

---

## Hướng dẫn cấu hình để chạy Production (Supabase + SePay + Vercel)

### 1. Chạy thử ngay trên máy (chưa cần tài khoản Supabase)
```bash
npm install
npm run dev
```
Mở `http://localhost:3000`. App chạy mượt ở **Chế độ Cục bộ**.

### 2. Bật Supabase Cloud (Chặng 3)
1. Tạo 1 project miễn phí tại [supabase.com](https://supabase.com).
2. Vào **SQL Editor**, copy toàn bộ nội dung file `supabase/schema.sql` và bấm **Run** (đã bật sẵn Row-Level Security trên cả 6 bảng và trigger tự tạo profile).
3. Copy `.env.example` thành `.env.local` và điền `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

### 3. Bật Thanh toán tự động VietQR với SePay (Chặng 4)
1. Đăng ký tài khoản tại [sepay.vn](https://sepay.vn) và liên kết tài khoản ngân hàng nhận tiền (MB, VCB, ACB, TCB...).
2. Điền thông tin ngân hàng vào `.env.local` (`NEXT_PUBLIC_VIETQR_BANK_CODE`, `NEXT_PUBLIC_VIETQR_ACCOUNT_NO`, `NEXT_PUBLIC_VIETQR_ACCOUNT_NAME`, `SEPAY_WEBHOOK_SECRET`).
3. Sau khi deploy lên **Vercel**, cấu hình Webhook trong SePay trỏ tới:
   - **URL:** `https://<domain-cua-ban>.vercel.app/api/webhooks/sepay`
   - **Kiểu chứng thực:** API Key (`Authorization: Apikey <SEPAY_WEBHOOK_SECRET>`)

### 4. Chạy kiểm thử & Build
```bash
npm test
npm run typecheck
npm run build
```
