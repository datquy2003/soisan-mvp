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
  tierBadge: "Pro & Agency" | "Độc quyền Agency" | "Tất cả gói";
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
      "Đua hạn khiếu nại 7 ngày (mở khóa thêm mốc 14 ngày ở gói Pro/Agency): gắn nhãn đếm ngược 'Hạn chót hôm nay' / 'Còn X ngày', lọc nhanh đơn sắp hết hạn, tự tắt nhắc khi đổi trạng thái Ticket và cảnh báo ngay trên Bảng điều khiển.",
      "Bộ công cụ gom đơn hàng loạt: Copy toàn bộ mã đơn & Copy mẫu Ticket (1 chạm) miễn phí, kèm nút Tải Excel khiếu nại (.xlsx có cột Hạn khiếu nại — gói Pro/Agency) và ô tích 'Chỉ gom đơn Chưa gửi Ticket' để tránh gửi trùng.",
      "Bấm vào bất kỳ mã đơn nào để mở Phiếu trượt bóc tách từng khoản thu/trừ (nhấn phím ESC để đóng) và cập nhật tiến độ Ticket (Chưa gửi / Đã gửi sàn / Đã được hoàn tiền).",
    ],
    quickTip:
      "Đổi trạng thái đơn sang 'Đã được hoàn tiền' khi sàn duyệt bồi hoàn — hệ thống tự cộng vào thẻ ROI 'Đã đòi lại từ sàn' trên Bảng điều khiển.",
  },
  {
    tabNumber: 4,
    name: "Sổ chi tiết đơn",
    goal: "Tra cứu, lọc và đối chiếu chi tiết đủ 21 cột kế toán ([1] đến [21]) cho mọi đơn hàng.",
    highlights: [
      "Đánh số liền mạch từ [1] Mã đơn hàng, [2] Ngày quyết toán, [3] SL, nhóm phí & thuế [4]–[14], [15] Giá vốn, [16] Tiền hàng đến [20] Lợi nhuận và [21] Trạng thái sàn — đồng bộ 100% với Excel xuất ra.",
      "Tìm kiếm nhanh theo Mã đơn hàng hoặc SKU, lọc theo trạng thái, bật/tắt 'Ẩn cột 0₫' và phân trang mượt kể cả file >1.000 đơn.",
      "Hiển thị rõ cột Tiền phải thu lý thuyết [17], Thực nhận [18] và Chênh lệch [19] = [17] - [18] để phát hiện ngay khoản trừ ẩn.",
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
        a: "Trên Shopee và TikTok Shop, nhiều khoản lệch cước ship / phí hoàn hàng chỉ được tiếp nhận khiếu nại trong cửa sổ ngắn (thường 7 ngày kể từ ngày quyết toán, một số loại đến 14–30 ngày). SoiSàn tự động đếm ngược hạn khiếu nại 7 ngày miễn phí (gói Pro/Agency mở thêm mốc 14 ngày & tải Excel gom khiếu nại hàng loạt), gắn nhãn 'Hạn chót hôm nay' / 'Còn X ngày' trên từng đơn, và hiện banner nhắc ngay trên Bảng điều khiển cho đến khi bạn đánh dấu 'Đã gửi sàn' hoặc 'Đã được hoàn tiền'.",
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

export function searchGuideContent(query: string): GuideSearchResults {
  const q = normalizeGuideQuery(query);
  if (!q) {
    return {
      steps: QUICK_STEPS,
      multiFileModes: MULTI_FILE_MODES,
      platforms: PLATFORM_EXPORT_GUIDES,
      reportTabs: REPORT_TABS_GUIDE,
      redFlags: RED_FLAG_RULES,
      proTools: PRO_AGENCY_TOOLS,
      faqs: ALL_FAQS,
      totalCount:
        QUICK_STEPS.length +
        MULTI_FILE_MODES.length +
        PLATFORM_EXPORT_GUIDES.length +
        REPORT_TABS_GUIDE.length +
        RED_FLAG_RULES.length +
        PRO_AGENCY_TOOLS.length +
        ALL_FAQS.length,
    };
  }

  const steps = QUICK_STEPS.filter((s) =>
    matchesNormalized(q, `buoc ${s.stepNumber}`, s.title, s.summary, s.tip)
  );
  const multiFileModes = MULTI_FILE_MODES.filter((m) =>
    matchesNormalized(q, m.badge, m.title, m.limitText, m.whenToUse, ...m.highlights)
  );
  const platforms = PLATFORM_EXPORT_GUIDES.filter((p) =>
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
  const reportTabs = REPORT_TABS_GUIDE.filter((t) =>
    matchesNormalized(
      q,
      `tab ${t.tabNumber}`,
      t.name,
      t.goal,
      t.quickTip,
      ...t.highlights
    )
  );
  const redFlags = RED_FLAG_RULES.filter((r) =>
    matchesNormalized(q, r.code, r.severityLabel, r.title, r.meaning, r.action)
  );
  const proTools = PRO_AGENCY_TOOLS.filter((t) =>
    matchesNormalized(q, t.tierBadge, t.title, t.summary, t.howToUse)
  );
  const faqs = ALL_FAQS.filter((f) => matchesNormalized(q, f.q, f.a));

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
