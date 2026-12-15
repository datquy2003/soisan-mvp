"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Search,
  Upload,
  Package,
  FileWarning,
  FileSpreadsheet,
  CheckCircle2,
  ArrowRight,
  Clock,
  SlidersHorizontal,
  Store,
  HelpCircle,
  Sparkles,
  Download,
  Eye,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";

type GuideSection = "all" | "steps" | "export" | "features" | "faq";

const SECTION_TABS: { id: GuideSection; label: string }[] = [
  { id: "all", label: "Tất cả (Đọc 60 giây)" },
  { id: "steps", label: "1. Quy trình 3 bước" },
  { id: "export", label: "2. Cách lấy file từ Sàn" },
  { id: "features", label: "3. Ý nghĩa 5 Tab & Cờ Đỏ" },
  { id: "faq", label: "4. Hỏi đáp nhanh" },
];

const QUICK_STEPS = [
  {
    step: "Bước 1",
    title: "Chọn Gian hàng & Thả file Quyết toán",
    desc: "Chọn đúng shop ở khung đầu trang (để tự nạp giá vốn cũ), sau đó kéo thả 1 file hoặc nhiều file Doanh thu / Quyết toán (.xlsx, .csv) xuất từ Shopee hoặc TikTok Shop.",
    tip: "Mẹo Pro/Agency: Kéo thả nhiều file cùng lúc để Gộp tối đa 12 file/shop (lọc trùng đơn tự động) hoặc Chạy hàng loạt nhiều shop (Pro 5 file • Agency 15 file).",
    icon: Upload,
    color: "bg-slate-900 text-white",
  },
  {
    step: "Bước 2",
    title: "Điền Giá vốn SKU & Chi phí Ads",
    desc: "Mở Tab 2 nhập giá vốn từng mã SKU (hoặc tải file Excel giá vốn lên 1 lần) và nhập tổng tiền Quảng cáo ở Tab 1.",
    tip: "Hệ thống lập tức trừ phí sàn + Affiliate + thuế + giá vốn + Ads để hiện Lãi/Lỗ ròng thật đến từng đồng.",
    icon: Package,
    color: "bg-indigo-600 text-white",
  },
  {
    step: "Bước 3",
    title: "Copy Ticket đòi tiền & Xuất Excel Kế toán",
    desc: "Qua Tab 3 bấm Copy mẫu Ticket 1 chạm gửi Hỗ trợ sàn đòi lại phí/ship bị trừ sai. Soi chi tiết từng đơn tại Tab 4 và tải file Excel 4 Sheet ở Tab 5 gửi kế toán kê thuế.",
    tip: "Bấm Lưu phiên đối soát để theo dõi đơn nào Đã gửi sàn / Đã hoàn tiền về ví.",
    icon: FileWarning,
    color: "bg-emerald-600 text-white",
  },
];

const PLATFORM_GUIDES = [
  {
    platform: "Shopee Việt Nam",
    badgeCls: "bg-orange-600 text-white",
    borderCls: "border-orange-200",
    requiredTitle: "File Quyết toán (Bắt buộc)",
    requiredPath:
      "Kênh Người Bán → Tài chính → Doanh thu → Tab Đã thanh toán → Chọn ngày → Xuất (.xlsx)",
    optionalTitle: "File Đơn hàng (Tùy chọn — Bắt đơn giam >15 ngày)",
    optionalPath:
      "Kênh Người Bán → Quản lý đơn hàng → Tất cả → Chọn khoảng ngày → Xuất (.xlsx)",
    sampleCode: "shopee" as const,
  },
  {
    platform: "TikTok Shop VN",
    badgeCls: "bg-slate-900 text-white",
    borderCls: "border-slate-300",
    requiredTitle: "File Quyết toán / Settlement (Bắt buộc)",
    requiredPath:
      "Seller Center → Tài chính (Finance) → Giao dịch / Quyết toán (Transactions / Settlements) → Xuất (.xlsx / .csv)",
    optionalTitle: "File Đơn hàng (Tùy chọn — Bắt đơn giam >15 ngày)",
    optionalPath:
      "Seller Center → Đơn hàng (Orders) → Quản lý đơn hàng (Manage Orders) → Xuất (.xlsx / .csv)",
    sampleCode: "tiktok" as const,
  },
];

const FEATURE_LOOKUP = [
  {
    tag: "Tab 1 • Dòng tiền",
    title: "Đã quyết toán vs Chờ quyết toán & Biểu đồ ngày Sale",
    meaning:
      "Xem ngay thực nhận còn bao nhiêu % so với GMV, ngày Sale nào âm lãi ròng (dưới vạch đỏ 0₫) và tách riêng khoản Đền bù / Phạt ngoài đơn.",
    action: "Chuyển nút 'Theo Ngày đặt đơn' ở thanh lọc ngày để soi riêng đợt Mega Sale 11/11, 12/12.",
  },
  {
    tag: "Tab 2 • Giá vốn SKU",
    title: "Phát hiện SKU bán lỗ do chồng Voucher + Affiliate",
    meaning:
      "Xếp các mã SKU đang âm tiền lên đầu bảng để chủ shop biết mã nào đang 'càng chạy đơn càng lỗ vốn'.",
    action: "Tải file mẫu Giá vốn 2 cột (.xlsx), điền giá nhập rồi bấm Import để cập nhật hàng loạt.",
  },
  {
    tag: "Tab 3 • Cờ Đỏ",
    title: "Đơn hoàn chưa hoàn phí & Lệch cước vận chuyển",
    meaning:
      "Đơn trả hàng nhưng sàn vẫn thu phí cố định/dịch vụ, hoặc đơn bị trừ lố tiền ship do đơn vị vận chuyển cân sai trọng lượng quy đổi.",
    action: "Bấm 'Copy mẫu Ticket (1 chạm)' và gửi khiếu nại trên Seller Center trong vòng 15–30 ngày.",
  },
  {
    tag: "Tab 3 • Miễn phí",
    title: "Đơn giao thành công quá 15 ngày chưa về tiền",
    meaning:
      "Đơn đã Hoàn thành / Đã giao trong File Đơn hàng quá 15 ngày nhưng chưa hề xuất hiện trong File Quyết toán.",
    action: "Dùng nút 'Copy Ticket đòi giải ngân (>15 ngày)' gửi sàn kiểm tra giải ngân ngay.",
  },
  {
    tag: "Tab 1, 3, 4, 5 • Chi tiết",
    title: "Phiếu trượt Bóc tách Từng Đơn Hàng & Sổ 21 cột",
    meaning:
      "Xem hóa đơn dọc từng khoản thu/trừ của 1 mã đơn y hệt Seller Center kèm Giá vốn & Lãi/Lỗ ròng thật, hoặc rà soát đồng loạt mọi đơn trên Sổ chi tiết 21 cột ở Tab 4.",
    action: "Bấm chuột trực tiếp vào bất kỳ dòng mã đơn nào trong bảng (bấm phím ESC để đóng).",
  },
  {
    tag: "Tab 5 & Agency",
    title: "Thuế sàn khấu trừ hộ (1.5%) & Xuất Excel Kế toán",
    meaning:
      "Tổng hợp riêng thuế GTGT + TNCN sàn đã nộp thay và xuất sổ 4 Sheet sạch đẹp (hoặc gộp 3 Sheet đa shop cho gói Agency).",
    action: "Tải file .xlsx ở Tab 5 gửi thẳng cho kế toán đối chiếu sao kê ngân hàng cuối tháng.",
  },
];

const FAQ_ITEMS = [
  {
    q: "File Excel doanh thu của shop có bị lưu lên máy chủ không?",
    a: "Không. Toàn bộ quá trình đọc và bóc tách file Excel/CSV diễn ra 100% ngay trên trình duyệt máy tính của bạn. Chỉ khi bạn chủ động bấm 'Lưu phiên đối soát' thì bảng kết quả đã chuẩn hóa mới lưu vào tài khoản cá nhân để theo dõi Ticket.",
  },
  {
    q: "Làm sao để tháng sau soi file không phải nhập lại Giá vốn SKU từ đầu?",
    a: "Vào mục 'Lịch sử & Shop' tạo Gian hàng riêng (ví dụ Shop Shopee A, Shop TikTok B). Trước khi tải file, chọn đúng gian hàng ở khung nổi bật đầu trang — với gói Pro/Agency, hệ thống tự động nhớ và nạp lại toàn bộ Giá vốn SKU của shop đó.",
  },
  {
    q: "Sàn cập nhật mẫu Excel làm đổi tên cột thì xử lý thế nào?",
    a: "Sau khi tải file lên, bấm nút 'Sửa cột' ở góc trên bên phải màn hình. Bạn có thể chọn lại Sheet hoặc nối cột thủ công trong vài giây mà không cần sửa file Excel gốc.",
  },
  {
    q: "Nên chọn lọc theo 'Ngày quyết toán' hay 'Ngày đặt đơn'?",
    a: "Chọn 'Theo Ngày quyết toán' khi cần khớp tiền về ví / sao kê ngân hàng với kế toán. Chọn 'Theo Ngày đặt đơn' khi muốn kiểm tra chiến dịch Mega Sale hôm đó thực chất lời hay lỗ.",
  },
  {
    q: "Khiếu nại đòi lại phí hoàn / lệch ship trên sàn có thời hạn bao lâu?",
    a: "Thông thường Shopee và TikTok Shop chỉ tiếp nhận khiếu nại cước vận chuyển và phí quyết toán trong vòng 15–30 ngày kể từ ngày đơn hoàn thành quyết toán. Vì vậy nên đối soát định kỳ tối thiểu 2 lần/tháng.",
  },
];

function matchesQuery(q: string, ...fields: string[]): boolean {
  if (!q) return true;
  const norm = q.toLowerCase();
  return fields.some((f) => f.toLowerCase().includes(norm));
}

export default function UserGuidePage() {
  const [section, setSection] = useState<GuideSection>("all");
  const [search, setSearch] = useState("");

  const trimmedQuery = search.trim();

  const filteredSteps = useMemo(
    () =>
      QUICK_STEPS.filter((s) =>
        matchesQuery(trimmedQuery, s.step, s.title, s.desc, s.tip)
      ),
    [trimmedQuery]
  );

  const filteredPlatforms = useMemo(
    () =>
      PLATFORM_GUIDES.filter((p) =>
        matchesQuery(
          trimmedQuery,
          p.platform,
          p.requiredTitle,
          p.requiredPath,
          p.optionalTitle,
          p.optionalPath
        )
      ),
    [trimmedQuery]
  );

  const filteredFeatures = useMemo(
    () =>
      FEATURE_LOOKUP.filter((f) =>
        matchesQuery(trimmedQuery, f.tag, f.title, f.meaning, f.action)
      ),
    [trimmedQuery]
  );

  const filteredFaqs = useMemo(
    () => FAQ_ITEMS.filter((item) => matchesQuery(trimmedQuery, item.q, item.a)),
    [trimmedQuery]
  );

  const showSteps = (section === "all" || section === "steps") && filteredSteps.length > 0;
  const showExport =
    (section === "all" || section === "export") && filteredPlatforms.length > 0;
  const showFeatures =
    (section === "all" || section === "features") && filteredFeatures.length > 0;
  const showFaq = (section === "all" || section === "faq") && filteredFaqs.length > 0;

  const nothingFound = !showSteps && !showExport && !showFeatures && !showFaq;

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <AppHeader />

      <main className="mx-auto max-w-5xl px-4 pt-8 sm:px-6">
        {/* Compact Hero + Search */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-0.5 text-xs font-extrabold text-indigo-800">
                <BookOpen className="h-3.5 w-3.5" />
                Sổ tay Hướng dẫn nhanh — Đọc 1 phút làm được ngay
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Cách sử dụng SoiSàn từ A–Z (Ngắn gọn &amp; Dễ tra cứu)
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-600">
                Dành cho chủ shop &amp; kế toán mới dùng lần đầu hoặc cần tra cứu nhanh đường dẫn xuất file, ý nghĩa Cờ Đỏ.
              </p>
            </div>

            <Link
              href="/"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-slate-800"
            >
              <Sparkles className="h-4 w-4 text-amber-400" />
              Mở trang Soi file ngay
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Search & Section Filter Bar */}
          <div className="mt-5 flex flex-col justify-between gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-center">
            <div className="flex flex-wrap gap-1.5">
              {SECTION_TABS.map((t) => {
                const active = section === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSection(t.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? "bg-slate-900 text-white shadow-2xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tra cứu nhanh: giá vốn, 15 ngày, thuế..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-1.5 pl-8 pr-3 text-xs font-medium text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        {nothingFound && (
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-600">
            Không tìm thấy mục hướng dẫn nào khớp từ khóa{" "}
            <strong>&ldquo;{search}&rdquo;</strong>.{" "}
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSection("all");
              }}
              className="font-bold text-indigo-600 underline"
            >
              Xem lại toàn bộ sổ tay
            </button>
          </div>
        )}

        {/* BLOCK 1: 3-Step Quick Workflow */}
        {showSteps && (
          <section className="mt-6">
            <div className="mb-3 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <h2 className="text-base font-extrabold text-slate-900">
                1. Quy trình chuẩn 3 bước (Chỉ mất 30 giây)
              </h2>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {filteredSteps.map((s) => {
                const Icon = s.icon;
                return (
                  <div
                    key={s.step}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                  >
                    <div>
                      <div className="mb-3 flex items-center justify-between">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-extrabold ${s.color}`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {s.step}
                        </span>
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {s.title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                        {s.desc}
                      </p>
                    </div>
                    <div className="mt-3.5 rounded-xl bg-slate-50 p-2.5 text-[11px] font-medium text-slate-700">
                      💡 {s.tip}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* BLOCK 2: Exact Export Paths on Shopee & TikTok Shop */}
        {showExport && (
          <section className="mt-8">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
                <h2 className="text-base font-extrabold text-slate-900">
                  2. Đường dẫn tải đúng file Excel trên Shopee &amp; TikTok Shop
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  void import("@/lib/samples/generator").then((m) =>
                    m.downloadSampleSkuCogsExcel()
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                Tải file Mẫu Giá vốn SKU (.xlsx)
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {filteredPlatforms.map((p) => (
                <div
                  key={p.platform}
                  className={`rounded-2xl border bg-white p-5 shadow-xs ${p.borderCls}`}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <span
                      className={`rounded-lg px-3 py-1 text-xs font-extrabold ${p.badgeCls}`}
                    >
                      {p.platform}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void import("@/lib/samples/generator").then((m) =>
                            m.downloadSampleExcel(p.sampleCode)
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Download className="h-3 w-3" />
                        Mẫu Quyết toán
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void import("@/lib/samples/generator").then((m) =>
                            m.downloadSampleOrderReportExcel(p.sampleCode)
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Download className="h-3 w-3" />
                        Mẫu Đơn hàng
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                      <div className="font-extrabold text-emerald-950">
                        ✓ {p.requiredTitle}
                      </div>
                      <div className="mt-1 font-medium text-slate-700">
                        {p.requiredPath}
                      </div>
                    </div>

                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
                      <div className="flex items-center gap-1.5 font-extrabold text-indigo-950">
                        <Clock className="h-3.5 w-3.5 text-indigo-600" />
                        {p.optionalTitle}
                      </div>
                      <div className="mt-1 font-medium text-slate-700">
                        {p.optionalPath}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* BLOCK 3: Quick Lookup of 5 Tabs, Red Flags & Shortcuts */}
        {showFeatures && (
          <section className="mt-8">
            <div className="mb-3 flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-rose-600" />
              <h2 className="text-base font-extrabold text-slate-900">
                3. Tra cứu nhanh 5 Tab báo cáo, Cờ Đỏ &amp; Thao tác tắt
              </h2>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              {filteredFeatures.map((f) => (
                <div
                  key={f.title}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-slate-700">
                    {f.tag}
                  </span>
                  <h3 className="mt-2 text-sm font-extrabold text-slate-900">
                    {f.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {f.meaning}
                  </p>
                  <div className="mt-2.5 flex items-start gap-1.5 border-t border-slate-100 pt-2 text-[11px] font-semibold text-indigo-700">
                    <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>Cách dùng: {f.action}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* BLOCK 4: Short FAQ */}
        {showFaq && (
          <section className="mt-8">
            <div className="mb-3 flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-amber-600" />
              <h2 className="text-base font-extrabold text-slate-900">
                4. Câu hỏi thường gặp (Giải đáp ngắn gọn)
              </h2>
            </div>

            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-xs">
              {filteredFaqs.map((item) => (
                <div key={item.q} className="p-4 sm:px-5">
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900">
                    • {item.q}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {item.a}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Bottom Quick Action Bar */}
        <div className="mt-8 flex flex-col items-center justify-between gap-4 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-emerald-50 p-5 sm:flex-row">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900">
                Chưa có sẵn file Excel thật trên máy?
              </div>
              <p className="text-xs text-slate-600">
                Quay lại trang chủ bấm nút <strong>&ldquo;Demo Shopee Đầy Đủ&rdquo;</strong> để trải nghiệm thử toàn bộ tính năng chỉ trong 3 giây!
              </p>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-indigo-700"
          >
            Bắt đầu Soi file / Chạy Demo
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </main>
    </div>
  );
}
