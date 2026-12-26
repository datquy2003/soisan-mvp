import type { Locale } from "@/lib/i18n/types";
import {
  calculateCyclePrice,
  EARLY_RENEWAL_BONUS_DAYS,
  FIRST_TIME_ONE_MONTH_DISCOUNT_PCT,
  MULTI_MONTH_DISCOUNT_PCT,
  PLANS,
} from "@/lib/payments/vietqr";
import { formatVnd } from "@/lib/reconcile/engine";
import type { FlagCode, FlagSeverity } from "@/lib/reconcile/types";

export type GuideTabId =
  | "start"
  | "export"
  | "tabs-flags"
  | "pro-agency"
  | "faq";

export interface GuideTabDef {
  id: GuideTabId;
  shortLabel: string;
  label: string;
  subtitle: string;
}

export interface QuickStepItem {
  id: string;
  stepNumber: number;
  title: string;
  summary: string;
  tip: string;
}

export interface MultiFileModeItem {
  id: "merge" | "batch";
  badge: string;
  title: string;
  limitText: string;
  whenToUse: string;
  highlights: string[];
}

export interface PlatformExportGuide {
  id: "shopee" | "tiktok";
  platform: string;
  badgeCls: string;
  borderCls: string;
  requiredTitle: string;
  requiredPathSteps: string[];
  requiredFileHint: string;
  optionalTitle: string;
  optionalPathSteps: string[];
  optionalFileHint: string;
}

export interface ReportTabGuideItem {
  tabNumber: number;
  name: string;
  goal: string;
  highlights: string[];
  quickTip: string;
}

export interface RedFlagGuideItem {
  code: FlagCode;
  severity: FlagSeverity;
  severityLabel: string;
  title: string;
  meaning: string;
  action: string;
}

export interface ProAgencyToolItem {
  id: string;
  tierKey?: "all" | "pro_agency" | "agency_only";
  tierBadge: string;
  title: string;
  summary: string;
  howToUse: string;
  href: string;
  ctaLabel: string;
}

export interface FaqItem {
  id: string;
  groupId: "security" | "usage" | "billing";
  q: string;
  a: string;
}

export interface FaqGroup {
  id: "security" | "usage" | "billing";
  title: string;
  items: FaqItem[];
}

// Single-source-of-truth pricing values synced directly from PLANS & calculateCyclePrice
const PRO_FIRST_VND = formatVnd(calculateCyclePrice("pro", 1, true).finalTotalVnd);
const PRO_BASE_VND = formatVnd(PLANS.pro.priceVnd);
const AGENCY_FIRST_VND = formatVnd(
  calculateCyclePrice("agency", 1, true).finalTotalVnd
);
const AGENCY_BASE_VND = formatVnd(PLANS.agency.priceVnd);

export const GUIDE_TABS: GuideTabDef[] = [
  {
    id: "start",
    shortLabel: "1. Bắt đầu nhanh",
    label: "1. Bắt đầu nhanh",
    subtitle: "3 bước soi file xong trong 30 giây + tải nhiều file an toàn",
  },
  {
    id: "export",
    shortLabel: "2. Lấy file từ Sàn",
    label: "2. Cách lấy file từ Sàn",
    subtitle: "Đường dẫn tải đúng file Quyết toán & Đơn hàng trên Shopee, TikTok",
  },
  {
    id: "tabs-flags",
    shortLabel: "3. 5 Tab & 7 Cờ Đỏ",
    label: "3. 5 Tab báo cáo & 7 Cờ Đỏ",
    subtitle: "Hiểu nhanh từng màn hình kết quả và cách đòi tiền từ sàn",
  },
  {
    id: "pro-agency",
    shortLabel: "4. Công cụ Pro & Agency",
    label: "4. Công cụ Pro & Agency",
    subtitle: "Định giá hòa vốn, gom Ticket, theo dõi ROI & báo cáo đa shop",
  },
  {
    id: "faq",
    shortLabel: "5. Hỏi đáp (FAQ)",
    label: "5. Hỏi đáp & Gói cước",
    subtitle: "Bảo mật file, xử lý lỗi, bù trừ nâng gói & quy tắc hết hạn",
  },
];

export const QUICK_STEPS: QuickStepItem[] = [
  {
    id: "step-1",
    stepNumber: 1,
    title: "Chọn Gian hàng & Thả file Quyết toán",
    summary:
      "Chọn đúng shop ở đầu trang (để tự nạp giá vốn cũ), rồi kéo thả 1 hoặc nhiều file Quyết toán / Doanh thu (.xlsx, .xls, .csv) xuất từ Shopee hoặc TikTok Shop.",
    tip: "Chưa có file thật? Bấm nút 'Demo Shopee' hoặc 'Demo TikTok Shop' ngay ở trang chủ để xem thử đủ 5 Tab trong 3 giây.",
  },
  {
    id: "step-2",
    stepNumber: 2,
    title: "Nhập Giá vốn SKU & Chi phí Ads",
    summary:
      "Qua Tab 2 nhập giá vốn (hoặc Import file Excel 2 cột), và điền tiền Quảng cáo (Ads) ở Tab 1 để tính Lãi/Lỗ ròng thật đến từng đồng.",
    tip: "Khi gõ sửa giá vốn trực tiếp, dòng SKU sẽ đứng yên không bị nhảy vị trí — nhập xong bấm 'Sắp xếp lại theo lãi/lỗ'.",
  },
  {
    id: "step-3",
    stepNumber: 3,
    title: "Gom đơn khiếu nại & Xuất Excel Kế toán",
    summary:
      "Mở Tab 3 để gom mã đơn Cờ Đỏ gửi Ticket đòi sàn trong 1 chạm, rà soát Sổ chi tiết tại Tab 4 và tải báo cáo Excel 4 Sheet ở Tab 5.",
    tip: "Nhớ bấm 'Lưu phiên đối soát' trước khi rời trang — hệ thống có 3 lớp cảnh báo chống mất dữ liệu chưa lưu.",
  },
];

export const MULTI_FILE_MODES: MultiFileModeItem[] = [
  {
    id: "merge",
    badge: "Cùng 1 Gian hàng",
    title: "Gộp thành 1 kỳ (Merge)",
    limitText: `Pro & Agency: tối đa ${PLANS.pro.maxMergeFiles} file / lượt`,
    whenToUse:
      "Khi sàn chia nhỏ doanh thu theo tuần (Tuần 1–4) hoặc tách nhiều file trong cùng 1 tháng của 1 shop.",
    highlights: [
      "Tự động gộp chung vào 1 báo cáo tổng thể của shop.",
      "Tự động lọc bỏ các mã đơn bị trùng giữa các file.",
      "Bỏ qua an toàn file lỗi/thiếu cột mà không làm hỏng các file hợp lệ còn lại.",
    ],
  },
  {
    id: "batch",
    badge: "Nhiều Gian hàng",
    title: "Chạy hàng loạt nhiều shop (Batch)",
    limitText: `Pro: ${PLANS.pro.maxBatchFiles} shop • Agency: ${PLANS.agency.maxBatchFiles} shop / lượt`,
    whenToUse:
      `Khi chủ shop nhiều gian hàng hoặc kế toán cần chạy 1 lượt báo cáo cho ${PLANS.pro.maxBatchFiles}–${PLANS.agency.maxBatchFiles} shop Shopee & TikTok cùng lúc.`,
    highlights: [
      "Tự động nhận diện từng file thuộc Shopee hay TikTok Shop.",
      "Tự động gợi ý gắn đúng Gian hàng nếu tên file trùng tên shop đã lưu.",
      "Bấm 'Chạy & Lưu hàng loạt' 1 lần là có ngay lịch sử đầy đủ cho từng shop.",
    ],
  },
];

export const PLATFORM_EXPORT_GUIDES: PlatformExportGuide[] = [
  {
    id: "shopee",
    platform: "Shopee Việt Nam",
    badgeCls: "bg-orange-600 text-white",
    borderCls: "border-orange-200",
    requiredTitle: "1. File Quyết toán / Doanh thu (Bắt buộc)",
    requiredPathSteps: [
      "Kênh Người Bán",
      "Tài chính",
      "Doanh thu",
      "Tab Đã thanh toán",
      "Chọn khoảng ngày",
      "Xuất (.xlsx)",
    ],
    requiredFileHint:
      "Chứa đầy đủ cột Mã đơn hàng, Doanh thu, các loại phí sàn, thuế và Tổng tiền đã thanh toán về ví.",
    optionalTitle: "2. File Danh sách Đơn hàng (Tùy chọn — Soi đơn giam >15 ngày)",
    optionalPathSteps: [
      "Kênh Người Bán",
      "Quản lý đơn hàng",
      "Tất cả",
      "Chọn khoảng ngày",
      "Xuất (.xlsx)",
    ],
    optionalFileHint:
      "Kẹp thêm ở Tab 1 để đối chiếu chéo, tìm các đơn đã giao thành công >15 ngày nhưng chưa về tiền quyết toán.",
  },
  {
    id: "tiktok",
    platform: "TikTok Shop VN",
    badgeCls: "bg-slate-900 text-white",
    borderCls: "border-slate-300",
    requiredTitle: "1. File Quyết toán / Settlement (Bắt buộc)",
    requiredPathSteps: [
      "Seller Center",
      "Tài chính (Finance)",
      "Giao dịch / Quyết toán",
      "Chọn kỳ",
      "Xuất (.xlsx / .csv)",
    ],
    requiredFileHint:
      "Tự động đọc chuẩn định dạng phí âm/dương và GMV sau voucher theo mẫu TikTok Shop Việt Nam.",
    optionalTitle: "2. File Đơn hàng / Orders (Tùy chọn — Soi đơn giam >15 ngày)",
    optionalPathSteps: [
      "Seller Center",
      "Đơn hàng (Orders)",
      "Quản lý đơn hàng (Manage Orders)",
      "Xuất (.xlsx / .csv)",
    ],
    optionalFileHint:
      "Kẹp thêm ở Tab 1 để phát hiện đơn đã hoàn thành giao hàng quá 15 ngày mà chưa có dòng quyết toán.",
  },
];

export const REPORT_TABS_GUIDE: ReportTabGuideItem[] = [
  {
    tabNumber: 1,
    name: "Tổng quan",
    goal: "Nhìn toàn cảnh Dòng tiền thực nhận, Lãi/Lỗ ròng và đơn bị giam tiền.",
    highlights: [
      "4 thẻ KPI lớn (GMV chỉ tính đơn bán thành công, tách riêng giá trị đơn hoàn/hủy) + biểu đồ xu hướng theo ngày & phân rã từng loại phí sàn, Affiliate, thuế.",
      "Nhập Chi phí Ads & kéo Ngưỡng gắn cờ Phí sàn + Aff (%) trực quan ngay đầu bảng — khi lọc khoảng ngày có nhập Ads, hệ thống sẽ hiện lưu ý nhắc điều chỉnh Ads cho khớp ngày.",
      "Kẹp thêm File Đơn hàng để bắt đơn giao xong >15 ngày chưa về tiền, và bấm 'Copy tóm tắt gửi Zalo' gửi báo cáo 1 chạm.",
    ],
    quickTip:
      "Mỗi lần mở lại một phiên đối soát cũ trong Lịch sử, hệ thống luôn mở mặc định ở Tab 1 Tổng quan để bạn nắm số ngay.",
  },
  {
    tabNumber: 2,
    name: "Giá vốn SKU",
    goal: "Tìm mã hàng bán chạy nhưng lỗ ngầm và tính giá bán có lãi.",
    highlights: [
      "Tự động xếp các mã SKU đang lỗ ròng lên đầu bảng (tách riêng dòng Điều chỉnh ngoài đơn và không tính nhầm giá vốn cho đơn hoàn).",
      "Import hàng loạt giá vốn từ file Excel 2 cột (Mã SKU, Giá vốn) hoặc gõ trực tiếp — dòng không bị nhảy khi đang gõ, bấm 'Sắp xếp lại theo lãi/lỗ' khi xong.",
      "Bấm nút 'Định giá' trên từng mã SKU để mở Máy tính Điểm hòa vốn & Định giá bán theo biên lãi mong muốn.",
    ],
    quickTip:
      "Với gói Pro/Agency, giá vốn bạn nhập sẽ tự động lưu riêng theo từng Gian hàng để kỳ sau không phải gõ lại.",
  },
  {
    tabNumber: 3,
    name: "Cờ Đỏ & Ticket",
    goal: "Gom nhanh toàn bộ đơn thất thoát để khiếu nại sàn thu hồi tiền.",
    highlights: [
      "Lọc tự động mọi đơn vi phạm 7 luật Cờ Đỏ + bảng riêng đơn giao xong bị giam tiền >15 ngày.",
      "Đua hạn khiếu nại 7 ngày (tùy chọn 7 / 14 ngày từ ngày quyết toán): gắn nhãn đếm ngược 'Hạn chót hôm nay' / 'Còn X ngày', lọc nhanh đơn sắp hết hạn, tự tắt nhắc khi đổi trạng thái Ticket và cảnh báo ngay trên Bảng điều khiển.",
      "Bộ 3 nút gom đơn hàng loạt: Copy toàn bộ mã đơn, Tải Excel khiếu nại (.xlsx kèm cột Hạn khiếu nại), và Copy mẫu Ticket (1 chạm) — có ô tích 'Chỉ gom đơn Chưa gửi Ticket' để tránh gửi trùng.",
      "Bấm vào bất kỳ mã đơn nào để mở Phiếu trượt bóc tách từng khoản thu/trừ (nhấn phím ESC để đóng) và cập nhật tiến độ Ticket (Chưa gửi / Đã gửi sàn / Đã được hoàn tiền).",
    ],
    quickTip:
      "Đổi trạng thái đơn sang 'Đã được hoàn tiền' khi sàn duyệt bồi hoàn — hệ thống tự cộng vào thẻ ROI 'Đã đòi lại từ sàn' trên Bảng điều khiển.",
  },
  {
    tabNumber: 4,
    name: "Sổ chi tiết đơn",
    goal: "Tra cứu, lọc và đối chiếu chi tiết 21 cột kế toán cho mọi đơn hàng.",
    highlights: [
      "Tìm kiếm nhanh theo Mã đơn hàng hoặc SKU, lọc theo trạng thái và phân trang mượt kể cả file >1.000 đơn.",
      "Hiển thị rõ cột Tiền phải thu lý thuyết [17], Thực nhận [18] và Chênh lệch [17] - [18] để phát hiện ngay khoản trừ ẩn.",
    ],
    quickTip:
      "Rất tiện khi cần kiểm tra lại từng đơn hàng cụ thể lúc đối chiếu sao kê ví Shopee/TikTok.",
  },
  {
    tabNumber: 5,
    name: "Thuế & Xuất Excel",
    goal: "Tổng hợp thuế sàn khấu trừ hộ và xuất báo cáo chuẩn gửi Kế toán.",
    highlights: [
      "Tách rõ số thuế GTGT + TNCN sàn khấu trừ hộ theo Nghị định 117/2025/NĐ-CP (thường 1% GTGT + 0,5% TNCN = 1,5% với hàng hóa cá nhân/hộ kinh doanh) đọc trực tiếp từ file sàn và tổng hợp bảng kê chi tiết theo đơn.",
      "Xuất file Báo cáo Excel 4 Sheet Kế toán (.xlsx) sạch công thức (an toàn chống lỗi hiển thị ký tự đặc biệt).",
      "Gói Agency tự động in tên thương hiệu / đại lý thuế của bạn (White-label) lên đầu báo cáo gửi khách.",
    ],
    quickTip:
      `Gói Free xem đầy đủ 5 Tab với tối đa ${PLANS.free.monthlyOrderLimit} đơn/lần; nâng cấp Pro hoặc Agency để mở khóa không giới hạn đơn & tải Excel 4 Sheet.`,
  },
];

export const RED_FLAG_RULES: RedFlagGuideItem[] = [
  {
    code: "NEGATIVE_PAYOUT",
    severity: "critical",
    severityLabel: "Nghiêm trọng",
    title: "Đơn âm tiền về ví",
    meaning:
      "Tiền thực nhận < 0₫ trên đơn hàng — sàn cấn trừ ngược vào số dư ví của shop (các khoản phạt/điều chỉnh ngoài đơn được tách riêng vào mục Đền bù / Phạt ngoài đơn để tránh trùng lặp).",
    action: "Kiểm tra ngay phiếu chi tiết đơn và tạo Ticket đòi sàn nếu bị trừ sai.",
  },
  {
    code: "RETURN_FEE_LEAK",
    severity: "critical",
    severityLabel: "Nghiêm trọng",
    title: "Đơn hoàn chưa hoàn phí / trừ cước hoàn",
    meaning:
      "Đơn trả hàng/hoàn tiền nhưng sàn vẫn thu phí cố định, phí thanh toán, phí dịch vụ, phí hạ tầng, hoa hồng Affiliate, phí hoàn hàng hoặc tiền ship.",
    action: "Gom nhóm đơn này bằng nút 'Tải Excel khiếu nại' và gửi Hỗ trợ sàn đòi hoàn phí.",
  },
  {
    code: "PAYOUT_MISMATCH",
    severity: "critical",
    severityLabel: "Nghiêm trọng",
    title: "Lệch tiền sàn trả (Sàn trả thiếu)",
    meaning:
      "Tiền phải thu lý thuyết [17] lớn hơn số sàn thực trả [18] — dấu hiệu có khoản trừ ẩn hoặc cột mới.",
    action: "Mở Tab 4 xem cột lệch [17] - [18] hoặc bấm 'Sửa cột' để kiểm tra cột phí chưa ánh xạ.",
  },
  {
    code: "NEGATIVE_PROFIT",
    severity: "high",
    severityLabel: "Ưu tiên cao",
    title: "Đơn bán lỗ ròng sau giá vốn",
    meaning:
      "Thực nhận về ví thấp hơn Giá vốn SKU (thường do chồng mã giảm giá + phí Affiliate cao).",
    action: "Mở Tab 2 bấm nút 'Định giá' trên mã SKU đó để tính lại giá bán tối thiểu có lãi.",
  },
  {
    code: "HIGH_FEE_RATIO",
    severity: "medium",
    severityLabel: "Cảnh báo",
    title: "Phí sàn + Affiliate vượt ngưỡng",
    meaning:
      "Tổng phí sàn + hoa hồng Affiliate vượt quá mức % bạn thiết lập ở thanh kéo Tab 1 (mặc định 30%).",
    action: "Rà soát lại mức hoa hồng Affiliate hoặc gói Freeship Xtra / Voucher Xtra đang bật.",
  },
  {
    code: "SHIPPING_OVERCHARGE",
    severity: "medium",
    severityLabel: "Cảnh báo",
    title: "Chênh lệch cước vận chuyển",
    meaning:
      "Shop bị trừ thêm cước ship do đơn vị vận chuyển đo sai cân nặng / kích thước quy đổi.",
    action: "Chụp ảnh thực tế kiện hàng + cân nặng và gửi Ticket khiếu nại chênh lệch cước.",
  },
  {
    code: "MISSING_COGS",
    severity: "info",
    severityLabel: "Nhắc nhập",
    title: "Chưa nhập giá vốn SKU",
    meaning:
      "Mã SKU chưa có giá nhập nên Lãi ròng đang tạm tính bằng Tiền thực nhận về ví.",
    action: "Sang Tab 2 nhập giá vốn hoặc Import file Excel giá vốn để xem lãi ròng chính xác.",
  },
];

export const PRO_AGENCY_TOOLS: ProAgencyToolItem[] = [
  {
    id: "pricing-sim",
    tierBadge: "Tất cả gói",
    title: "Máy tính Điểm hòa vốn & Định giá SKU",
    summary:
      "Tự động lấy sẵn Giá vốn, % Phí sàn + Thuế và % Tỷ lệ hoàn thực tế của từng SKU để tính chính xác giá bán hòa vốn & giá bán đạt mục tiêu lãi (ví dụ 20%–30%).",
    howToUse: "Vào Tab 2 (Giá vốn SKU) → bấm nút 'Định giá' ở cuối dòng SKU cần tính.",
    href: "/",
    ctaLabel: "Mở trang Soi file",
  },
  {
    id: "bulk-claim",
    tierBadge: "Pro & Agency",
    title: "Gom đơn khiếu nại 1 chạm & Theo dõi ROI",
    summary:
      "Copy toàn bộ mã đơn lỗi, tải file Excel danh sách khiếu nại và theo dõi trạng thái từng đơn (Chưa gửi / Đã gửi sàn / Đã được hoàn tiền) để tự tính tổng tiền ĐÃ ĐÒI LẠI TỪ SÀN.",
    howToUse:
      "Dùng bộ 3 nút ở Tab 3 (tích 'Chỉ gom đơn Chưa gửi Ticket') và xem tổng ROI tại Bảng điều khiển.",
    href: "/dashboard",
    ctaLabel: "Xem Bảng điều khiển",
  },
  {
    id: "compare-periods",
    tierBadge: "Tất cả gói",
    title: "So sánh hiệu quả 2 kỳ đối soát (Kỳ A ↔ Kỳ B)",
    summary:
      "Đặt 2 kỳ cạnh nhau để thấy ngay % tăng/giảm GMV, Thực nhận, Tỷ lệ phí sàn, Lợi nhuận ròng và Thất thoát — hỗ trợ nút ↔ đảo chiều so sánh trong 1 bấm.",
    howToUse: "Vào mục 'Lịch sử & Shop' → chọn 2 kỳ ở khung So sánh hiệu quả 2 kỳ.",
    href: "/dashboard",
    ctaLabel: "Mở So sánh 2 kỳ",
  },
  {
    id: "shop-mgmt",
    tierBadge: "Pro & Agency",
    title: "Quản lý Gian hàng & Lịch sử thông minh",
    summary:
      "Lọc nhanh gian hàng theo Shopee / TikTok, phân trang gọn 6 shop/trang, cho phép sửa tên & đổi sàn trực tiếp, đổi tên phiên đối soát inline, tìm kiếm & xóa hàng loạt.",
    howToUse:
      `Vào 'Lịch sử & Shop' để quản lý toàn bộ shop (Pro tối đa ${PLANS.pro.maxShops} shop • Agency tối đa ${PLANS.agency.maxShops} shop).`,
    href: "/dashboard",
    ctaLabel: "Quản lý Gian hàng",
  },
  {
    id: "agency-suite",
    tierBadge: "Độc quyền Agency",
    title: "Xuất Excel Gộp 3 Sheet & White-label thương hiệu",
    summary:
      "Gộp số liệu nhiều gian hàng theo tháng hoặc theo nhóm khách chọn lọc ra 1 file Excel 3 Sheet tổng hợp, kèm in tên công ty / đại lý kế toán của bạn lên báo cáo.",
    howToUse:
      "Vào 'Lịch sử & Shop' → khung Bộ công cụ Kế toán / Agency để lưu tên thương hiệu và xuất gộp.",
    href: "/pricing",
    ctaLabel: "Xem quyền lợi Agency",
  },
  {
    id: "theme-support",
    tierBadge: "Tất cả gói",
    title: "Chế độ Sáng / Tối & Báo cáo sự cố 2 chiều",
    summary:
      "Chuyển đổi Light / Dark Mode bảo vệ mắt khi làm việc ban đêm (tự nhớ khi tải lại trang) và gửi báo cáo sự cố kèm nhận phản hồi trực tiếp từ đội kỹ thuật ngay trên web.",
    howToUse:
      "Bấm biểu tượng Mặt trăng/Mặt trời trên thanh tiêu đề hoặc mở menu tài khoản → 'Báo cáo sự cố'.",
    href: "/profile?tab=reports",
    ctaLabel: "Mở Hồ sơ & Hỗ trợ",
  },
];

export const FAQ_GROUPS: FaqGroup[] = [
  {
    id: "security",
    title: "Bảo mật & Dữ liệu file Excel",
    items: [
      {
        id: "faq-privacy",
        groupId: "security",
        q: "File Excel doanh thu của shop có bị tải lên máy chủ người khác không?",
        a: "Không. Toàn bộ quá trình đọc và bóc tách file Excel/CSV diễn ra 100% ngay trên trình duyệt của bạn. Chỉ khi bạn chủ động bấm 'Lưu phiên đối soát', kết quả đã chuẩn hóa mới được lưu vào tài khoản cá nhân có bảo mật phân quyền riêng (Row-Level Security).",
      },
      {
        id: "faq-wrong-file",
        groupId: "security",
        q: "Nếu lỡ thả nhầm File Đơn hàng vào ô Quyết toán hoặc file bị thiếu cột thì sao?",
        a: "Hệ thống tự động kiểm tra và báo rõ bằng tiếng Việt nếu file sai định dạng, rỗng hoặc thiếu cột bắt buộc (Mã đơn hàng, Doanh thu, Thực nhận), đồng thời mở cửa sổ 'Sửa cột' để bạn chọn lại đúng Sheet hoặc ghép cột trong vài giây — không bao giờ làm hỏng báo cáo hiện tại.",
      },
      {
        id: "faq-unsaved",
        groupId: "security",
        q: "Đang soi file chưa kịp Lưu mà lỡ bấm chuyển tab hoặc nút Back trình duyệt có bị mất không?",
        a: "SoiSàn bảo vệ bằng 3 lớp cảnh báo tự động: khi bạn bấm 'Quay lại' trong trang, bấm chuyển sang tab khác trên thanh menu, hoặc bấm nút Back (←) của trình duyệt lúc dữ liệu chưa lưu, hệ thống đều hiện hộp thoại xác nhận trước khi rời đi.",
      },
    ],
  },
  {
    id: "usage",
    title: "Thao tác soi file & Đối chiếu số liệu",
    items: [
      {
        id: "faq-sku-remember",
        groupId: "usage",
        q: "Làm sao để tháng sau soi file không phải nhập lại Giá vốn SKU từ đầu?",
        a: "Hãy vào 'Lịch sử & Shop' tạo Gian hàng riêng (ví dụ Shop Shopee A, Shop TikTok B). Trước khi thả file ở trang chủ, chọn đúng gian hàng đó — với gói Pro/Agency, toàn bộ bảng Giá vốn SKU sẽ tự động lưu và nạp lại ngay lập tức.",
      },
      {
        id: "faq-date-filter",
        groupId: "usage",
        q: "Nên chọn lọc theo 'Ngày quyết toán' hay 'Ngày đặt đơn'?",
        a: "Chọn 'Theo Ngày quyết toán' khi cần khớp tiền về ví / sao kê ngân hàng cuối tháng với kế toán. Chọn 'Theo Ngày đặt đơn' khi muốn đo chiến dịch Mega Sale (11/11, 12/12...) thực chất lời hay lỗ.",
      },
      {
        id: "faq-claim-window",
        groupId: "usage",
        q: "Đua hạn khiếu nại 7 ngày hoạt động thế nào và khiếu nại sàn có thời hạn bao lâu?",
        a: "Trên Shopee và TikTok Shop, nhiều khoản lệch cước ship / phí hoàn hàng chỉ được tiếp nhận khiếu nại trong cửa sổ ngắn (thường 7 ngày kể từ ngày quyết toán, một số loại đến 14–30 ngày). SoiSàn tự động đếm ngược hạn khiếu nại 7 ngày (có thể chuyển nhanh sang 14 ngày ngay ở Tab 3), gắn nhãn 'Hạn chót hôm nay' / 'Còn X ngày' trên từng đơn, in sẵn cột Hạn khiếu nại trong file Excel khiếu nại, và hiện banner nhắc ngay trên Bảng điều khiển cho đến khi bạn đánh dấu 'Đã gửi sàn' hoặc 'Đã được hoàn tiền'.",
      },
    ],
  },
  {
    id: "billing",
    title: "Gói cước, Nâng cấp bù trừ & Hết hạn",
    items: [
      {
        id: "faq-pricing",
        groupId: "billing",
        q: "Giá các gói Pro / Agency và ưu đãi giảm giá tính như thế nào?",
        a: `Gói Free miễn phí trọn đời (tối đa ${PLANS.free.monthlyOrderLimit} đơn/lần, ${PLANS.free.maxShops} shop). Gói Pro giá gốc ${PRO_BASE_VND}/tháng (giảm ${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% tháng đầu chỉ còn ${PRO_FIRST_VND}); gói Agency giá gốc ${AGENCY_BASE_VND}/tháng (giảm ${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% tháng đầu chỉ còn ${AGENCY_FIRST_VND}). Ngoài ra chu kỳ 3 / 6 / 12 tháng luôn giảm cố định ${MULTI_MONTH_DISCOUNT_PCT[3]}% / ${MULTI_MONTH_DISCOUNT_PCT[6]}% / ${MULTI_MONTH_DISCOUNT_PCT[12]}% không giới hạn số lần.`,
      },
      {
        id: "faq-proration",
        groupId: "billing",
        q: "Đang dùng gói Pro muốn nâng lên Agency giữa kỳ thì có bị mất tiền gói cũ không?",
        a: "Không mất. Hệ thống tự động tính phần tiền thừa chưa dùng của gói Pro (kể cả khi bạn đã gia hạn cộng dồn nhiều kỳ Pro) và khấu trừ thẳng vào giá nâng cấp Agency. Nếu số dư Pro còn lớn hơn chu kỳ ngắn, trang Bảng giá sẽ cảnh báo rõ và gợi ý nút chuyển sang chu kỳ phù hợp (ví dụ 6 tháng) để bù trừ trọn 100%.",
      },
      {
        id: "faq-expiry",
        groupId: "billing",
        q: "Khi gói sắp hết hạn hoặc hết hạn thì dữ liệu đã lưu có bị mất không?",
        a: `Dữ liệu lịch sử và gian hàng của bạn được giữ nguyên an toàn, không bị xóa. Trước khi hết hạn 24 giờ, hệ thống hiện thông báo nhắc gia hạn sớm — nếu gia hạn trong khung 24h này bạn được cộng dồn nối tiếp thời gian và tặng thêm +${EARLY_RENEWAL_BONUS_DAYS} ngày miễn phí. Khi quá hạn, tài khoản tự động chuyển về gói Free (tạm khóa tính năng Pro/Agency) và mở khóa lại ngay khi bạn gia hạn qua VietQR.`,
      },
    ],
  },
];

export const ALL_FAQS: FaqItem[] = FAQ_GROUPS.flatMap((g) => g.items);

// ===================== ENGLISH GUIDE CONTENT (SCOPED TO /guide) =====================
const PRO_FIRST_VND_EN = formatVnd(
  calculateCyclePrice("pro", 1, true).finalTotalVnd,
  "en"
);
const PRO_BASE_VND_EN = formatVnd(PLANS.pro.priceVnd, "en");
const AGENCY_FIRST_VND_EN = formatVnd(
  calculateCyclePrice("agency", 1, true).finalTotalVnd,
  "en"
);
const AGENCY_BASE_VND_EN = formatVnd(PLANS.agency.priceVnd, "en");

const GUIDE_TABS_EN: GuideTabDef[] = [
  {
    id: "start",
    shortLabel: "1. Quick Start",
    label: "1. Quick Start",
    subtitle: "Reconcile in 30 seconds + safe multi-file upload workflows",
  },
  {
    id: "export",
    shortLabel: "2. Export from Platforms",
    label: "2. How to Export Platform Files",
    subtitle: "Exact paths to download Settlement & Order reports on Shopee and TikTok Shop",
  },
  {
    id: "tabs-flags",
    shortLabel: "3. 5 Tabs & 7 Red Flags",
    label: "3. 5 Report Tabs & 7 Red Flag Rules",
    subtitle: "Understand every report screen and how to recover overcharged fees",
  },
  {
    id: "pro-agency",
    shortLabel: "4. Pro & Agency Tools",
    label: "4. Pro & Agency Power Tools",
    subtitle: "Break-even pricing, bulk claims, ROI tracking & multi-shop reports",
  },
  {
    id: "faq",
    shortLabel: "5. FAQ",
    label: "5. FAQ & Billing",
    subtitle: "File security, error handling, prorated upgrades & expiry rules",
  },
];

const QUICK_STEPS_EN: QuickStepItem[] = [
  {
    id: "step-1",
    stepNumber: 1,
    title: "Select Shop & Drop Settlement File",
    summary:
      "Pick your shop at the top (to auto-load saved SKU COGS), then drop 1 or multiple Settlement / Income files (.xlsx, .xls, .csv) exported from Shopee or TikTok Shop.",
    tip: "Don't have a real file handy? Click 'Demo Shopee' or 'Demo TikTok Shop' on the home page to explore all 5 Tabs in 3 seconds.",
  },
  {
    id: "step-2",
    stepNumber: 2,
    title: "Enter SKU COGS & Ad Spend",
    summary:
      "Open Tab 2 to enter unit COGS (or bulk-import a 2-column Excel file), and enter your Ad Spend in Tab 1 to calculate true net profit down to the dong.",
    tip: "While typing unit COGS inline, SKU rows stay pinned so nothing jumps under your cursor — click 'Re-sort by Profit/Loss' when done.",
  },
  {
    id: "step-3",
    stepNumber: 3,
    title: "Bundle Claim Tickets & Export Accountant Excel",
    summary:
      "Use Tab 3 to bundle Red-Flagged order IDs into a 1-tap platform claim ticket, inspect the 21-column ledger in Tab 4, and download the 4-Sheet Excel report in Tab 5.",
    tip: "Remember to click 'Save Session' before leaving — SoiSàn protects unsaved data with 3-layer exit warnings.",
  },
];

const MULTI_FILE_MODES_EN: MultiFileModeItem[] = [
  {
    id: "merge",
    badge: "Same Shop",
    title: "Merge into 1 Period (Merge)",
    limitText: `Pro & Agency: up to ${PLANS.pro.maxMergeFiles} files / run`,
    whenToUse:
      "When a platform splits income into weekly files (Weeks 1–4) or multiple files within the same month for 1 shop.",
    highlights: [
      "Automatically combines all files into a single consolidated report for that shop.",
      "Automatically deduplicates overlapping Order IDs across weekly exports.",
      "Safely skips invalid/missing-column files without disrupting valid files.",
    ],
  },
  {
    id: "batch",
    badge: "Multiple Shops",
    title: "Multi-Shop Batch Run (Batch)",
    limitText: `Pro: ${PLANS.pro.maxBatchFiles} shops • Agency: ${PLANS.agency.maxBatchFiles} shops / run`,
    whenToUse:
      `When multi-store sellers or e-commerce accountants need to reconcile ${PLANS.pro.maxBatchFiles}–${PLANS.agency.maxBatchFiles} Shopee & TikTok shops in one go.`,
    highlights: [
      "Auto-detects whether each file belongs to Shopee or TikTok Shop.",
      "Auto-suggests the matching saved shop based on filename.",
      "Click 'Run & Save Batch' once to generate complete Cloud history for every shop.",
    ],
  },
];

const PLATFORM_EXPORT_GUIDES_EN: PlatformExportGuide[] = [
  {
    id: "shopee",
    platform: "Shopee Vietnam",
    badgeCls: "bg-orange-600 text-white",
    borderCls: "border-orange-200",
    requiredTitle: "1. Settlement / Income Report (Required)",
    requiredPathSteps: [
      "Seller Center",
      "Finance",
      "My Income",
      "Released Tab",
      "Select Date Range",
      "Export (.xlsx)",
    ],
    requiredFileHint:
      "Contains Order ID, GMV, all 4 platform fees, withheld taxes, and Total Released Payout.",
    optionalTitle: "2. Order List Report (Optional — Detect Held Orders >15d)",
    optionalPathSteps: [
      "Seller Center",
      "My Orders",
      "All",
      "Select Date Range",
      "Export (.xlsx)",
    ],
    optionalFileHint:
      "Attach in Tab 1 to cross-check and catch delivered orders held unsettled for more than 15 days.",
  },
  {
    id: "tiktok",
    platform: "TikTok Shop VN",
    badgeCls: "bg-slate-900 text-white",
    borderCls: "border-slate-300",
    requiredTitle: "1. Settlement Statement (Required)",
    requiredPathSteps: [
      "Seller Center",
      "Finance",
      "Transactions / Settlements",
      "Select Period",
      "Export (.xlsx / .csv)",
    ],
    requiredFileHint:
      "Automatically parses signed fee columns and Subtotal after seller discounts per TikTok Shop VN format.",
    optionalTitle: "2. Orders Report (Optional — Detect Held Orders >15d)",
    optionalPathSteps: [
      "Seller Center",
      "Orders",
      "Manage Orders",
      "Export (.xlsx / .csv)",
    ],
    optionalFileHint:
      "Attach in Tab 1 to catch completed orders delivered over 15 days ago that are still missing from settlements.",
  },
];

const REPORT_TABS_GUIDE_EN: ReportTabGuideItem[] = [
  {
    tabNumber: 1,
    name: "Overview",
    goal: "Get an instant view of Net Wallet Payout, Real Net Profit, and held funds.",
    highlights: [
      "4 hero KPI cards (GMV counts delivered orders only; returned/cancelled value is tracked separately) + daily trend chart and fee/tax breakdown.",
      "Enter Ad Spend and slide the High Fee + Affiliate threshold right at the top — when filtering by date range with Ad Spend entered, SoiSàn reminds you to adjust Ad Spend to match.",
      "Attach an Order List to catch orders held >15 days and click 'Copy Chat Summary' for 1-tap Zalo/Telegram sharing.",
    ],
    quickTip:
      "Whenever you reopen a saved session from History, SoiSàn opens Tab 1 Overview by default so you see top-line metrics immediately.",
  },
  {
    tabNumber: 2,
    name: "SKU COGS",
    goal: "Spot bestselling SKUs that are secretly losing money and price for profit.",
    highlights: [
      "Automatically sorts net-loss SKUs to the top (isolates standalone adjustments and assigns 0₫ COGS to returned/cancelled orders).",
      "Bulk-import unit COGS from a 2-column Excel file (SKU, COGS) or edit inline — rows stay stationary while typing; click 'Re-sort by Profit/Loss' once finished.",
      "Click 'Pricing' on any SKU row to open the Break-Even & Target Margin Calculator pre-filled with real fee + tax rates.",
    ],
    quickTip:
      "On Pro/Agency plans, entered COGS automatically save per shop in the Cloud so you never re-type them next month.",
  },
  {
    tabNumber: 3,
    name: "Red Flags & Tickets",
    goal: "Bundle all leaky/overcharged orders into platform claim tickets fast.",
    highlights: [
      "Automatically flags orders matching any of the 7 Red Flag rules + dedicated table for delivered orders held unpaid >15 days.",
      "7-day Claim Deadline tracker (switchable between 7 / 14 days from settlement date): displays 'Due today' / 'Xd left' countdown badges, filters expiring orders, auto-clears alerts once marked Submitted/Refunded, and shows Dashboard alerts.",
      "3 bulk claim actions: Copy All Order IDs, Download Claim Excel (.xlsx with Claim Deadline column), and Copy Claim Ticket (1-tap) — with an optional 'Only bundle Not Submitted orders' filter to avoid duplicate tickets.",
      "Click any order row to inspect the itemized fee drawer (press ESC to close) and update ticket progress (Not Submitted / Submitted / Refunded).",
    ],
    quickTip:
      "Mark orders as 'Refunded' when the platform reimburses you — SoiSàn automatically adds them to your 'Recovered From Platforms' ROI card on Dashboard.",
  },
  {
    tabNumber: 4,
    name: "Order Ledger",
    goal: "Search, filter, and audit every order across 21 numbered accounting columns.",
    highlights: [
      "Fast search by Order ID or SKU, status filters, and smooth pagination even for >1,000-order files.",
      "Clearly compares Expected Payout [17], Actual Payout [18], and Discrepancy [19] = [17] − [18] to surface hidden deductions immediately.",
    ],
    quickTip:
      "Select specific rows via checkboxes to copy a targeted claim ticket or export only those selected orders to Excel.",
  },
  {
    tabNumber: 5,
    name: "Tax & Export",
    goal: "Summarize platform-withheld taxes and download accountant-ready Excel reports.",
    highlights: [
      "Isolates VAT + PIT withheld by the platform under Decree 117/2025/ND-CP (typically 1% VAT + 0.5% PIT = 1.5% for household/individual sellers) directly from settlement data.",
      "Exports a clean, formula-safe 4-Sheet Accountant Excel workbook (.xlsx) protected against spreadsheet formula injection.",
      "Agency plan automatically prints your company / accounting firm name (White-label) on exported client workbooks.",
    ],
    quickTip:
      `Free plan previews all 5 Tabs for up to ${PLANS.free.monthlyOrderLimit} orders/run; upgrade to Pro or Agency for unlimited orders and 4-Sheet Excel exports.`,
  },
];

const RED_FLAG_RULES_EN: RedFlagGuideItem[] = [
  {
    code: "NEGATIVE_PAYOUT",
    severity: "critical",
    severityLabel: "Critical",
    title: "Negative Wallet Payout",
    meaning:
      "Net payout < 0₫ on an order — the platform debited your seller wallet balance (standalone adjustments/penalties are tracked separately to avoid double counting).",
    action: "Inspect the order detail drawer and submit a platform dispute ticket if deducted incorrectly.",
  },
  {
    code: "RETURN_FEE_LEAK",
    severity: "critical",
    severityLabel: "Critical",
    title: "Returned Order With Unrefunded Fees / Return Shipping",
    meaning:
      "Order was returned/refunded yet the platform still charged commission, payment, service, infrastructure, affiliate, return handling, or return shipping fees.",
    action: "Use 'Download Claim Excel' to bundle these orders and request fee reimbursement from Seller Support.",
  },
  {
    code: "PAYOUT_MISMATCH",
    severity: "critical",
    severityLabel: "Critical",
    title: "Platform Payout Mismatch (Underpaid)",
    meaning:
      "Expected payout [17] exceeds Actual Payout [18] by ≥ 1,000₫ — indicates hidden deductions or unmapped columns.",
    action: "Check Discrepancy [19] in Tab 4 or click 'Columns' to verify all fee columns are mapped.",
  },
  {
    code: "NEGATIVE_PROFIT",
    severity: "high",
    severityLabel: "High Priority",
    title: "Net Loss Order After COGS",
    meaning:
      "Net wallet payout is lower than SKU COGS (commonly caused by stacked Seller Vouchers + high Affiliate commissions).",
    action: "Open Tab 2 and click 'Pricing' on that SKU to compute a profitable minimum selling price.",
  },
  {
    code: "HIGH_FEE_RATIO",
    severity: "medium",
    severityLabel: "Warning",
    title: "High Platform + Affiliate Fee Ratio",
    meaning:
      "Total platform fees + Affiliate commission exceed your configured threshold in Tab 1 (default 30%).",
    action: "Review Affiliate commission rates or enrolled Freeship Xtra / Voucher Xtra packages.",
  },
  {
    code: "SHIPPING_OVERCHARGE",
    severity: "medium",
    severityLabel: "Warning",
    title: "Shipping Fee Overcharge",
    meaning:
      "Extra shipping fee was deducted due to carrier weight/dimension miscalculation.",
    action: "Take photos of the parcel on a scale with dimensions and file a shipping discrepancy ticket.",
  },
  {
    code: "MISSING_COGS",
    severity: "info",
    severityLabel: "Reminder",
    title: "Missing SKU COGS",
    meaning:
      "This SKU has no purchase cost entered yet, so Net Profit temporarily equals Net Payout.",
    action: "Go to Tab 2 to enter unit COGS or import your Excel COGS sheet for accurate profit.",
  },
];

const PRO_AGENCY_TOOLS_EN: ProAgencyToolItem[] = [
  {
    id: "pricing-sim",
    tierKey: "all",
    tierBadge: "All Plans",
    title: "SKU Break-Even & Target Price Calculator",
    summary:
      "Pre-fills each SKU's unit COGS, actual Platform Fee + Tax %, and return rate to calculate exact break-even price and target-margin selling price (e.g. 20%–30%).",
    howToUse: "Go to Tab 2 (SKU COGS) → click 'Pricing' at the end of any SKU row.",
    href: "/",
    ctaLabel: "Open Audit Tool",
  },
  {
    id: "bulk-claim",
    tierKey: "pro_agency",
    tierBadge: "Pro & Agency",
    title: "1-Tap Bulk Claims & Refund ROI Tracker",
    summary:
      "Copy all faulty Order IDs, export Claim Excel files, and track ticket progress (Not Submitted / Submitted / Refunded) to automatically sum your RECOVERED MONEY on Dashboard.",
    howToUse:
      "Use the 3 bulk action buttons in Tab 3 (check 'Only bundle Not Submitted orders') and monitor ROI on Dashboard.",
    href: "/dashboard",
    ctaLabel: "Open Dashboard",
  },
  {
    id: "compare-periods",
    tierKey: "all",
    tierBadge: "All Plans",
    title: "2-Period Comparison (Period A ↔ Period B)",
    summary:
      "Place 2 sessions side-by-side to instantly see % changes in GMV, Net Payout, Fee Ratio, Real Net Profit, and Discrepancies — with 1-click ↔ swap.",
    howToUse: "Open 'History & Shops' → select 2 sessions in the Period Comparison card.",
    href: "/dashboard",
    ctaLabel: "Open Comparison",
  },
  {
    id: "shop-mgmt",
    tierKey: "pro_agency",
    tierBadge: "Pro & Agency",
    title: "Smart Shop & Audit History Management",
    summary:
      "Filter shops by Shopee/TikTok, clean pagination (6 shops/page), inline shop rename/platform edit, inline session rename, search, and bulk delete.",
    howToUse:
      `Open 'History & Shops' to manage all your stores (Pro up to ${PLANS.pro.maxShops} shops • Agency up to ${PLANS.agency.maxShops} shops).`,
    href: "/dashboard",
    ctaLabel: "Manage Shops",
  },
  {
    id: "agency-suite",
    tierKey: "agency_only",
    tierBadge: "Agency Exclusive",
    title: "3-Sheet Consolidated Multi-Shop Excel & White-Label",
    summary:
      "Consolidate data across multiple stores by month or selected client group into a single 3-sheet Excel workbook branded with your company / accounting firm name.",
    howToUse:
      "Open 'History & Shops' → Agency Toolkit card to save your White-label brand and export consolidated reports.",
    href: "/pricing",
    ctaLabel: "View Agency Plan",
  },
  {
    id: "theme-support",
    tierKey: "all",
    tierBadge: "All Plans",
    title: "Light / Dark Mode & Two-Way Support Inbox",
    summary:
      "Switch between Light and Dark Mode for late-night auditing (persisted automatically) and submit bug reports with direct replies from the SoiSàn team.",
    howToUse:
      "Click the Moon/Sun icon in the header or open your account menu → 'Report Issue'.",
    href: "/profile?tab=reports",
    ctaLabel: "Open Profile & Support",
  },
];

const FAQ_GROUPS_EN: FaqGroup[] = [
  {
    id: "security",
    title: "File Security & Excel Privacy",
    items: [
      {
        id: "faq-privacy",
        groupId: "security",
        q: "Are my shop's revenue Excel files uploaded to anyone's server?",
        a: "No. All Excel/CSV parsing and reconciliation runs 100% inside your browser. Normalized results are only saved to your private account (protected by Postgres Row-Level Security) when you explicitly click 'Save Session'.",
      },
      {
        id: "faq-wrong-file",
        groupId: "security",
        q: "What if I accidentally drop an Order List into the Settlement box or a file has missing columns?",
        a: "SoiSàn automatically detects invalid, empty, or missing-column files (Order ID, GMV, Net Payout) and opens the Column Mapper modal so you can pick the right sheet or map columns in seconds — without breaking your active report.",
      },
      {
        id: "faq-unsaved",
        groupId: "security",
        q: "Will I lose unsaved reconciliation work if I click another tab or browser Back?",
        a: "SoiSàn protects unsaved sessions with 3 automatic warning layers: clicking 'Back' inside the page, clicking another header link, or pressing browser Back (←) will all prompt for confirmation before leaving.",
      },
    ],
  },
  {
    id: "usage",
    title: "Reconciliation Workflow & Numbers",
    items: [
      {
        id: "faq-sku-remember",
        groupId: "usage",
        q: "How do I avoid re-entering SKU COGS every month?",
        a: "Create a dedicated shop in 'History & Shops' (e.g. Shopee Store A, TikTok Store B) and select it before dropping files on the home page. On Pro/Agency plans, your entire SKU COGS table saves and reloads automatically per shop.",
      },
      {
        id: "faq-date-filter",
        groupId: "usage",
        q: "Should I filter by 'Settlement Date' or 'Order Date'?",
        a: "Use 'Settlement Date' when reconciling wallet payouts and monthly bank statements with accounting. Use 'Order Date' when measuring whether a Mega Sale campaign (11/11, 12/12...) actually made profit.",
      },
      {
        id: "faq-claim-window",
        groupId: "usage",
        q: "How does the 7-day Claim Deadline tracker work?",
        a: "On Shopee and TikTok Shop, shipping and return fee disputes often have tight claim windows (typically 7 days from settlement date, up to 14–30 days for certain claims). SoiSàn counts down 7 days automatically (toggleable to 14 days in Tab 3), shows 'Due today' / 'Xd left' badges, includes the deadline column in exported Claim Excel files, and displays Dashboard alerts until marked 'Submitted' or 'Refunded'.",
      },
    ],
  },
  {
    id: "billing",
    title: "Plans, Prorated Upgrades & Expiry",
    items: [
      {
        id: "faq-pricing",
        groupId: "billing",
        q: "How are Pro / Agency plans and cycle discounts priced?",
        a: `Free is free forever (up to ${PLANS.free.monthlyOrderLimit} orders/run, ${PLANS.free.maxShops} shop). Pro starts at ${PRO_BASE_VND_EN}/month (-${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% first month = ${PRO_FIRST_VND_EN}); Agency starts at ${AGENCY_BASE_VND_EN}/month (-${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% first month = ${AGENCY_FIRST_VND_EN}). Multi-month cycles of 3 / 6 / 12 months always save ${MULTI_MONTH_DISCOUNT_PCT[3]}% / ${MULTI_MONTH_DISCOUNT_PCT[6]}% / ${MULTI_MONTH_DISCOUNT_PCT[12]}% unlimited times.`,
      },
      {
        id: "faq-proration",
        groupId: "billing",
        q: "If I upgrade from Pro to Agency mid-cycle, do I lose my remaining Pro balance?",
        a: "No. SoiSàn automatically calculates your prorated credit (unused cash value of your active Pro plan, including stacked Pro renewals) and deducts it directly from your Agency upgrade price. If your unused Pro credit exceeds a short cycle, Pricing warns you and suggests the smallest cycle that applies 100% credit.",
      },
      {
        id: "faq-expiry",
        groupId: "billing",
        q: "Will my saved shops or history be deleted when my plan expires?",
        a: `Never. Your shops and audit history remain safely stored. Within 24 hours before expiry, SoiSàn shows an early-renewal banner — renewing in that 24h window stacks your remaining time plus +${EARLY_RENEWAL_BONUS_DAYS} bonus free days. Once expired, the account simply reverts to Free (locking Pro/Agency actions) and unlocks instantly upon VietQR renewal.`,
      },
    ],
  },
];

const ALL_FAQS_EN: FaqItem[] = FAQ_GROUPS_EN.flatMap((g) => g.items);

export interface GuideBundle {
  tabs: GuideTabDef[];
  quickSteps: QuickStepItem[];
  multiFileModes: MultiFileModeItem[];
  platforms: PlatformExportGuide[];
  reportTabs: ReportTabGuideItem[];
  redFlags: RedFlagGuideItem[];
  proTools: ProAgencyToolItem[];
  faqGroups: FaqGroup[];
  allFaqs: FaqItem[];
}

export function getGuideBundle(locale: Locale = "vi"): GuideBundle {
  if (locale === "en") {
    return {
      tabs: GUIDE_TABS_EN,
      quickSteps: QUICK_STEPS_EN,
      multiFileModes: MULTI_FILE_MODES_EN,
      platforms: PLATFORM_EXPORT_GUIDES_EN,
      reportTabs: REPORT_TABS_GUIDE_EN,
      redFlags: RED_FLAG_RULES_EN,
      proTools: PRO_AGENCY_TOOLS_EN,
      faqGroups: FAQ_GROUPS_EN,
      allFaqs: ALL_FAQS_EN,
    };
  }
  return {
    tabs: GUIDE_TABS,
    quickSteps: QUICK_STEPS,
    multiFileModes: MULTI_FILE_MODES,
    platforms: PLATFORM_EXPORT_GUIDES,
    reportTabs: REPORT_TABS_GUIDE,
    redFlags: RED_FLAG_RULES,
    proTools: PRO_AGENCY_TOOLS.map((t) => ({
      ...t,
      tierKey:
        t.tierBadge === "Độc quyền Agency"
          ? "agency_only"
          : t.tierBadge === "Pro & Agency"
            ? "pro_agency"
            : "all",
    })),
    faqGroups: FAQ_GROUPS,
    allFaqs: ALL_FAQS,
  };
}

/**
 * Strips Vietnamese diacritics and normalizes case so searching "hoa von", "bu tru",
 * or "co do" matches "hòa vốn", "bù trừ", and "Cờ Đỏ" effortlessly.
 */
export function normalizeGuideQuery(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function matchesNormalized(normQuery: string, ...fields: string[]): boolean {
  if (!normQuery) return true;
  const combined = fields.map((f) => normalizeGuideQuery(f)).join(" ");
  if (combined.includes(normQuery)) return true;
  const tokens = normQuery.split(/\s+/).filter(Boolean);
  return tokens.length > 1 && tokens.every((tok) => combined.includes(tok));
}

export interface GuideSearchResults {
  steps: QuickStepItem[];
  multiFileModes: MultiFileModeItem[];
  platforms: PlatformExportGuide[];
  reportTabs: ReportTabGuideItem[];
  redFlags: RedFlagGuideItem[];
  proTools: ProAgencyToolItem[];
  faqs: FaqItem[];
  totalCount: number;
}

export function searchGuideContent(
  query: string,
  locale: Locale = "vi"
): GuideSearchResults {
  const bundle = getGuideBundle(locale);
  const q = normalizeGuideQuery(query);
  if (!q) {
    return {
      steps: bundle.quickSteps,
      multiFileModes: bundle.multiFileModes,
      platforms: bundle.platforms,
      reportTabs: bundle.reportTabs,
      redFlags: bundle.redFlags,
      proTools: bundle.proTools,
      faqs: bundle.allFaqs,
      totalCount:
        bundle.quickSteps.length +
        bundle.multiFileModes.length +
        bundle.platforms.length +
        bundle.reportTabs.length +
        bundle.redFlags.length +
        bundle.proTools.length +
        bundle.allFaqs.length,
    };
  }

  const steps = bundle.quickSteps.filter((s) =>
    matchesNormalized(
      q,
      `buoc ${s.stepNumber}`,
      `step ${s.stepNumber}`,
      s.title,
      s.summary,
      s.tip
    )
  );
  const multiFileModes = bundle.multiFileModes.filter((m) =>
    matchesNormalized(q, m.badge, m.title, m.limitText, m.whenToUse, ...m.highlights)
  );
  const platforms = bundle.platforms.filter((p) =>
    matchesNormalized(
      q,
      p.platform,
      p.requiredTitle,
      p.requiredFileHint,
      ...p.requiredPathSteps,
      p.optionalTitle,
      p.optionalFileHint,
      ...p.optionalPathSteps
    )
  );
  const reportTabs = bundle.reportTabs.filter((t) =>
    matchesNormalized(
      q,
      `tab ${t.tabNumber}`,
      t.name,
      t.goal,
      t.quickTip,
      ...t.highlights
    )
  );
  const redFlags = bundle.redFlags.filter((r) =>
    matchesNormalized(q, r.code, r.severityLabel, r.title, r.meaning, r.action)
  );
  const proTools = bundle.proTools.filter((t) =>
    matchesNormalized(q, t.tierBadge, t.title, t.summary, t.howToUse)
  );
  const faqs = bundle.allFaqs.filter((f) => matchesNormalized(q, f.q, f.a));

  return {
    steps,
    multiFileModes,
    platforms,
    reportTabs,
    redFlags,
    proTools,
    faqs,
    totalCount:
      steps.length +
      multiFileModes.length +
      platforms.length +
      reportTabs.length +
      redFlags.length +
      proTools.length +
      faqs.length,
  };
}
