import React from "react";
import Link from "next/link";
import { FileText, ArrowLeft, Mail, ShieldCheck } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { getSiteUrl, SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/site-config";
import {
  EARLY_RENEWAL_BONUS_DAYS,
  FIRST_TIME_ONE_MONTH_DISCOUNT_PCT,
  PLANS,
} from "@/lib/payments/vietqr";
import { formatVnd } from "@/lib/reconcile/engine";

export const metadata = {
  title: "Điều khoản Sử dụng",
  description:
    "Điều khoản sử dụng dịch vụ, chính sách gói cước VietQR, gia hạn, bảo toàn dữ liệu khi hết hạn và giới hạn trách nhiệm của công cụ đối soát Shopee & TikTok Shop SoiSàn (soisan.io.vn).",
  alternates: {
    canonical: "/terms",
  },
};

export default function TermsOfServicePage() {
  const siteUrl = getSiteUrl();

  return (
    <div
      data-soisan-route="/terms"
      className="min-h-screen bg-slate-50 pb-16"
    >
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
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-0.5 text-xs font-extrabold text-amber-900">
              <FileText className="h-3.5 w-3.5" />
              Điều khoản dịch vụ chính thức
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Điều khoản Sử dụng — SoiSàn
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Cập nhật lần cuối: 02/01/2027 • Áp dụng cho website{" "}
              <span className="font-semibold text-slate-700">{siteUrl}</span>
            </p>
          </div>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              1. Phạm vi dịch vụ &amp; Tính độc lập của SoiSàn
            </h2>
            <p>
              <strong>SoiSàn</strong> ({siteUrl}) là công cụ phần mềm hỗ trợ chủ
              shop và kế toán thương mại điện tử đọc, chuẩn hóa và đối soát các
              file báo cáo doanh thu/quyết toán (.xlsx, .xls, .csv) xuất từ
              Shopee Việt Nam và TikTok Shop Việt Nam. SoiSàn hoạt động độc lập,{" "}
              <strong>không yêu cầu kết nối API sàn</strong> và không đại diện
              hay trực thuộc Shopee hoặc TikTok Shop.
            </p>
          </section>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              2. Tài khoản người dùng &amp; Trách nhiệm sử dụng
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                Bạn tự chịu trách nhiệm bảo mật thông tin đăng nhập (email, mật
                khẩu hoặc tài khoản Google liên kết) và tính hợp pháp của các
                file dữ liệu tải vào trình duyệt.
              </li>
              <li>
                Không sử dụng công cụ tự động hóa gây quá tải hệ thống, không
                can thiệp trái phép vào dữ liệu của người dùng khác và không tạo
                nhiều tài khoản ảo nhằm trục lợi ưu đãi lần đầu.
              </li>
              <li>
                SoiSàn có quyền tạm khóa tài khoản nếu phát hiện hành vi gian
                lận thanh toán hoặc tấn công phá hoại dịch vụ.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              3. Gói dịch vụ, Thanh toán VietQR &amp; Gia hạn
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Các gói hiện hành:</strong> Gói{" "}
                <strong>Miễn phí ({formatVnd(PLANS.free.priceVnd)})</strong>{" "}
                giới hạn {PLANS.free.monthlyOrderLimit} đơn/lần,{" "}
                {PLANS.free.maxShops} gian hàng, lưu tối đa{" "}
                {PLANS.free.maxSavedSessions} kỳ; gói{" "}
                <strong>
                  Chủ Shop Pro ({formatVnd(PLANS.pro.priceVnd)}/tháng)
                </strong>{" "}
                không giới hạn đơn, tối đa {PLANS.pro.maxShops} gian hàng; gói{" "}
                <strong>
                  Kế toán / Agency ({formatVnd(PLANS.agency.priceVnd)}/tháng)
                </strong>{" "}
                tối đa {PLANS.agency.maxShops} gian hàng kèm Excel Gộp 3 Sheet
                và White-label.
              </li>
              <li>
                <strong>Ưu đãi minh bạch:</strong> Giảm{" "}
                <strong>{FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}%</strong> cho chu kỳ
                1 tháng đầu tiên (áp dụng 1 lần duy nhất cho mỗi tài khoản chưa
                từng thanh toán gói trả phí); giảm cố định{" "}
                <strong>15% – 25%</strong> cho chu kỳ 3 / 6 / 12 tháng.
              </li>
              <li>
                <strong>Kích hoạt &amp; Nâng cấp:</strong> Thanh toán qua mã
                VietQR tự động kích hoạt sau vài giây khi chuyển đúng số tiền và
                nội dung giao dịch. Nâng cấp từ Pro lên Agency được tự động bù
                trừ phần giá trị ngày còn lại; gia hạn cùng gói được cộng dồn
                nối tiếp; gia hạn sớm trong khung 24 giờ trước hạn được thưởng
                thêm <strong>+{EARLY_RENEWAL_BONUS_DAYS} ngày miễn phí</strong>
                .
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              4. Chính sách hết hạn gói &amp; Bảo toàn dữ liệu
            </h2>
            <p>
              Khi gói Pro hoặc Agency hết hạn và chưa gia hạn, tài khoản sẽ tự
              động chuyển về hạn mức Miễn phí. Hệ thống chỉ{" "}
              <strong>tạm khóa truy cập</strong> các gian hàng cũ, kỳ đối soát
              cũ vượt quá hạn mức Miễn phí, các đơn từ thứ 51 trở đi trong kỳ và
              các tính năng dành riêng cho gói trả phí (Kho Giá vốn SKU Cloud,
              So sánh 2 kỳ, Đua hạn 14 ngày, Xuất Excel 4 Sheet).{" "}
              <strong>SoiSàn không tự ý xóa dữ liệu của bạn</strong>; toàn bộ dữ
              liệu đã lưu sẽ tự động mở khóa lại ngay khi bạn gia hạn gói.
            </p>
          </section>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              5. Hỗ trợ sự cố thanh toán &amp; Hoàn tiền
            </h2>
            <p>
              Vì gói cước là dịch vụ phần mềm số kích hoạt tức thì kèm bản dùng
              thử Miễn phí trước khi mua, các giao dịch đã kích hoạt thành công
              mặc định không hoàn lại. Tuy nhiên, SoiSàn hỗ trợ{" "}
              <strong>đối soát thủ công hoặc hoàn tiền 100%</strong> trong các
              trường hợp: chuyển nhầm dư tiền, chuyển trùng 2 lần cùng 1 đơn,
              hoặc lỗi kỹ thuật từ hệ thống khiến gói không thể kích hoạt. Vui
              lòng gửi email kèm ảnh biên lai chuyển khoản và mã tham chiếu trong
              vòng <strong>7 ngày</strong> kể từ thời điểm giao dịch.
            </p>
          </section>

          <section className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              6. Giới hạn trách nhiệm
            </h2>
            <p>
              Kết quả đối soát, cảnh báo Cờ Đỏ, ước tính thuế khấu trừ hộ và lợi
              nhuận ròng được tính toán dựa trên đúng file Excel bạn tải lên và
              giá vốn/chi phí Ads bạn nhập vào. Bạn cần rà soát lại số liệu thực
              tế trên Seller Center trước khi gửi yêu cầu khiếu nại chính thức
              cho sàn hoặc sử dụng làm chứng từ kê khai thuế với cơ quan nhà
              nước.
            </p>
          </section>

          <section className="space-y-2.5 border-t border-slate-100 pt-5 text-xs leading-relaxed text-slate-700 sm:text-sm">
            <h2 className="text-base font-extrabold text-slate-900">
              7. Bảo mật dữ liệu &amp; Liên hệ hỗ trợ
            </h2>
            <p>
              Việc thu thập và bảo vệ dữ liệu cá nhân được quy định chi tiết tại{" "}
              <Link
                href="/privacy"
                className="inline-flex items-center gap-1 font-bold text-orange-700 hover:underline"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Chính sách Bảo mật
              </Link>
              . Mọi thắc mắc về điều khoản hoặc hỗ trợ thanh toán, vui lòng liên
              hệ:
            </p>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
              <Mail className="h-4 w-4 shrink-0 text-orange-700" />
              <span className="text-xs font-semibold text-slate-700">
                Email hỗ trợ chính thức:
              </span>
              <a
                href={SUPPORT_MAILTO}
                className="text-xs font-extrabold text-orange-700 underline-offset-2 hover:underline sm:text-sm"
              >
                {SUPPORT_EMAIL}
              </a>
            </div>
          </section>
        </article>
      </main>
    </div>
  );
}
