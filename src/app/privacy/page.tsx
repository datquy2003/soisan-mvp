import React from "react";
import Link from "next/link";
import { ShieldCheck, ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";

export const metadata = {
  title: "Chính sách Bảo mật — SoiSàn",
  description:
    "Chính sách bảo mật dữ liệu và quyền riêng tư của ứng dụng đối soát thương mại điện tử SoiSàn.",
};

export default function PrivacyPolicyPage() {
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL || "https://soisan-mvp.vercel.app"
  ).replace(/\/+$/, "");

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <AppHeader />
      <main className="mx-auto max-w-3xl px-4 pt-8 sm:px-6">
        <div className="mb-5">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-extrabold text-slate-800 shadow-2xs hover:bg-slate-900 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại SoiSàn
          </Link>
        </div>

        <article className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          <div className="border-b border-slate-100 pb-5">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-extrabold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" />
              Cam kết bảo mật dữ liệu nhà bán hàng
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Chính sách Bảo mật &amp; Quyền riêng tư — SoiSàn
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Cập nhật lần cuối: 05/12/2026 • Áp dụng cho website{" "}
              <span className="font-semibold text-slate-700">
                {siteUrl}
              </span>
            </p>
          </div>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              1. Dữ liệu chúng tôi thu thập khi bạn đăng nhập
            </h2>
            <p>
              Khi bạn tạo tài khoản hoặc sử dụng tính năng{" "}
              <strong>Đăng nhập bằng Google (Gmail)</strong>, SoiSàn chỉ tiếp
              nhận thông tin cơ bản gồm <strong>địa chỉ email</strong> và{" "}
              <strong>tên hiển thị</strong> để định danh tài khoản, đồng bộ danh
              sách gian hàng, bảng giá vốn SKU và lịch sử đối soát riêng của bạn.
            </p>
          </section>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              2. Bảo mật tuyệt đối file Excel doanh thu của Shop
            </h2>
            <p>
              Toàn bộ thao tác đọc và phân tích file Excel/CSV doanh thu từ
              Shopee hoặc TikTok Shop diễn ra{" "}
              <strong>100% trực tiếp trên trình duyệt của bạn</strong>. SoiSàn{" "}
              <strong>không tải lên hay lưu trữ file Excel gốc</strong> lên máy
              chủ. Dữ liệu đã chuẩn hóa chỉ được lưu vào tài khoản riêng có bảo
              vệ Row Level Security (RLS) khi bạn chủ động bấm nút{" "}
              <em>&ldquo;Lưu phiên đối soát&rdquo;</em>.
            </p>
          </section>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              3. Mục đích sử dụng &amp; Không chia sẻ bên thứ ba
            </h2>
            <p>
              Chúng tôi sử dụng thông tin tài khoản duy nhất cho mục đích cung
              cấp dịch vụ đối soát tài chính, kích hoạt gói cước và hỗ trợ kỹ
              thuật. SoiSàn cam kết không bán, cho thuê hay chia sẻ dữ liệu kinh
              doanh hoặc thông tin cá nhân của khách hàng cho bất kỳ bên thứ ba
              nào.
            </p>
          </section>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              4. Quyền kiểm soát &amp; xóa dữ liệu của bạn
            </h2>
            <p>
              Bạn có toàn quyền xóa gian hàng, xóa từng kỳ lịch sử đối soát bất
              kỳ lúc nào trong mục <strong>Lịch sử &amp; Shop</strong>, đăng xuất
              xóa sạch phiên làm việc trên trình duyệt, hoặc yêu cầu xóa vĩnh
              viễn tài khoản và toàn bộ dữ liệu liên quan qua bộ phận hỗ trợ của
              SoiSàn.
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
