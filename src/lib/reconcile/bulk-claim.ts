import { formatVnd } from "@/lib/reconcile/engine";
import {
  DEFAULT_CLAIM_WINDOW_DAYS,
  evaluateClaimDeadline,
  formatIsoDateVi,
} from "@/lib/reconcile/claim-deadline";
import { TICKET_STATUS_META, type TicketStatus } from "@/lib/db/types";
import { triggerBlobDownload } from "@/lib/files/mobile-file-io";
import { sanitizeExcelText } from "@/lib/security/excel-safety";
import type { FlagCode, Platform, ReconciledOrder } from "@/lib/reconcile/types";

export const DEFAULT_CLAIMABLE_FLAG_CODES: FlagCode[] = [
  "PAYOUT_MISMATCH",
  "RETURN_FEE_LEAK",
  "SHIPPING_OVERCHARGE",
  "NEGATIVE_PAYOUT",
];

export interface SelectClaimableOrdersOptions {
  flaggedOrders: ReconciledOrder[];
  filterCode?: FlagCode;
  ticketStatusByOrderId?: Record<string, TicketStatus>;
  onlyOpenTickets?: boolean;
}

/**
 * Selects flagged orders eligible for bulk claim, optionally narrowing to a specific FlagCode
 * and/or excluding orders whose ticket is already submitted, refunded, or ignored.
 */
export function selectClaimableOrders({
  flaggedOrders,
  filterCode,
  ticketStatusByOrderId,
  onlyOpenTickets = false,
}: SelectClaimableOrdersOptions): ReconciledOrder[] {
  const claimableCodes = filterCode
    ? [filterCode]
    : DEFAULT_CLAIMABLE_FLAG_CODES;

  return flaggedOrders
    .filter((o) => {
      const hasMatchingFlag = o.flags.some((f) =>
        claimableCodes.includes(f.code)
      );
      if (!hasMatchingFlag) return false;
      if (onlyOpenTickets && ticketStatusByOrderId) {
        const currentStatus = ticketStatusByOrderId[o.orderId] ?? "open";
        if (currentStatus !== "open") return false;
      }
      return true;
    })
    .sort((a, b) => b.estimatedLeakAmount - a.estimatedLeakAmount);
}

/**
 * Formats ALL claimable order IDs (no 30-row cap) into a dual-format clipboard block:
 * comma-separated line for Seller Center batch forms + itemized lines for reference.
 */
export function buildBulkOrderIdListText(
  orders: ReconciledOrder[],
  platform: Platform
): string {
  const platformName = platform === "shopee" ? "Shopee" : "TikTok Shop";
  if (orders.length === 0) {
    return `[SOISÀN] Không có mã đơn nào cần khiếu nại trên ${platformName}.`;
  }

  const totalLeak = orders.reduce((sum, o) => sum + o.estimatedLeakAmount, 0);
  const commaIds = orders.map((o) => o.orderId).join(", ");
  const itemizedLines = orders
    .map((o, idx) => {
      const reasons = o.flags.map((f) => f.title).join("; ");
      return `${idx + 1}. ${o.orderId} | Lệch ${formatVnd(o.estimatedLeakAmount)} | ${reasons}`;
    })
    .join("\n");

  return [
    `[SOISÀN] DANH SÁCH MÃ ĐƠN KHIẾU NẠI ${platformName.toUpperCase()} (${orders.length} đơn — Tổng lệch: ${formatVnd(totalLeak)})`,
    "",
    "Copy nhanh (cách nhau bằng dấu phẩy):",
    commaIds,
    "",
    "Chi tiết từng đơn:",
    itemizedLines,
  ].join("\n");
}

export interface BulkClaimExcelRow {
  STT: number | string;
  "Mã đơn hàng": string;
  "Mã SKU": string;
  "Tên sản phẩm": string;
  "Ngày đặt": string;
  "Ngày quyết toán": string;
  "Trạng thái đơn": string;
  GMV: number;
  "Tổng phí sàn + Aff": number;
  "Chênh lệch ship": number;
  "Thực nhận về ví": number;
  "Ước tính lệch / Cần đòi": number;
  "Lý do Cờ Đỏ": string;
  "Hạn khiếu nại": string;
  "Trạng thái Ticket": string;
}

export function buildBulkClaimRows(
  orders: ReconciledOrder[],
  ticketStatusByOrderId?: Record<string, TicketStatus>,
  windowDays: number = DEFAULT_CLAIM_WINDOW_DAYS
): BulkClaimExcelRow[] {
  const rows: BulkClaimExcelRow[] = orders.map((o, idx) => {
    const statusKey = ticketStatusByOrderId?.[o.orderId] ?? "open";
    const deadline = evaluateClaimDeadline({
      settlementDate: o.settlementDate,
      completedDate: o.completedDate,
      orderDate: o.orderDate,
      flags: o.flags,
      ticketStatus: statusKey,
      windowDays,
    });
    const deadlineCell =
      statusKey !== "open"
        ? "Đã xử lý"
        : deadline
          ? `${deadline.shortLabel} (${formatIsoDateVi(deadline.deadlineDate)})`
          : "-";

    return {
      STT: idx + 1,
      "Mã đơn hàng": sanitizeExcelText(o.orderId),
      "Mã SKU": sanitizeExcelText(o.skuCode),
      "Tên sản phẩm": sanitizeExcelText(o.productName),
      "Ngày đặt": sanitizeExcelText(o.orderDate || "N/A"),
      "Ngày quyết toán": sanitizeExcelText(o.settlementDate || "N/A"),
      "Trạng thái đơn": sanitizeExcelText(o.rawStatus),
      GMV: o.gmv,
      "Tổng phí sàn + Aff": o.totalFeesWithAffiliate,
      "Chênh lệch ship": o.shippingDiff,
      "Thực nhận về ví": o.netPayout,
      "Ước tính lệch / Cần đòi": o.estimatedLeakAmount,
      "Lý do Cờ Đỏ": sanitizeExcelText(o.flags.map((f) => f.title).join("; ")),
      "Hạn khiếu nại": sanitizeExcelText(deadlineCell),
      "Trạng thái Ticket": TICKET_STATUS_META[statusKey].label,
    };
  });

  if (orders.length > 0) {
    rows.push({
      STT: "TỔNG",
      "Mã đơn hàng": `${orders.length} đơn`,
      "Mã SKU": "",
      "Tên sản phẩm": "",
      "Ngày đặt": "",
      "Ngày quyết toán": "",
      "Trạng thái đơn": "",
      GMV: orders.reduce((s, o) => s + o.gmv, 0),
      "Tổng phí sàn + Aff": orders.reduce(
        (s, o) => s + o.totalFeesWithAffiliate,
        0
      ),
      "Chênh lệch ship": orders.reduce((s, o) => s + o.shippingDiff, 0),
      "Thực nhận về ví": orders.reduce((s, o) => s + o.netPayout, 0),
      "Ước tính lệch / Cần đòi": orders.reduce(
        (s, o) => s + o.estimatedLeakAmount,
        0
      ),
      "Lý do Cờ Đỏ": "",
      "Hạn khiếu nại": "",
      "Trạng thái Ticket": "",
    });
  }

  return rows;
}

export async function exportBulkClaimExcel(
  orders: ReconciledOrder[],
  platform: Platform,
  ticketStatusByOrderId?: Record<string, TicketStatus>,
  windowDays: number = DEFAULT_CLAIM_WINDOW_DAYS
): Promise<{ fileName: string; rowCount: number }> {
  const XLSX = await import("xlsx");
  const rows = buildBulkClaimRows(orders, ticketStatusByOrderId, windowDays);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [
    { wch: 7 },
    { wch: 22 },
    { wch: 16 },
    { wch: 28 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
    { wch: 16 },
    { wch: 22 },
    { wch: 36 },
    { wch: 26 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Don_Khieu_Nai");

  const bytes = XLSX.write(wb, {
    bookType: "xlsx",
    type: "array",
  }) as ArrayBuffer;
  const blob = new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `SoiSan_GomDonKhieuNai_${platform}_${dateStamp}.xlsx`;
  triggerBlobDownload(blob, fileName);

  return { fileName, rowCount: orders.length };
}

export type RedFlagsFilterKey =
  | FlagCode
  | "ALL"
  | "ADJUSTMENTS"
  | "DEADLINE_SOON";

export interface RedFlagsEmptyFilterView {
  title: string;
  description: string;
  tone: "amber" | "emerald" | "slate";
  showJumpToSkus: boolean;
}

const FILTER_LABELS_VI: Record<RedFlagsFilterKey, string> = {
  ALL: "Tất cả cờ đỏ",
  PAYOUT_MISMATCH: "Lệch tiền sàn trả",
  RETURN_FEE_LEAK: "Đơn hoàn chưa hoàn phí",
  NEGATIVE_PAYOUT: "Âm tiền về ví",
  NEGATIVE_PROFIT: "Đơn bán lỗ",
  SHIPPING_OVERCHARGE: "Lệch phí ship",
  HIGH_FEE_RATIO: "Phí sàn + Aff cao",
  MISSING_COGS: "Thiếu giá vốn",
  ADJUSTMENTS: "Đền bù / Phạt ngoài đơn",
  DEADLINE_SOON: "Đơn sắp hết hạn khiếu nại",
};

/**
 * Pure empty-state copy helper when a Red Flags filter pill has 0 matching orders.
 * Explicitly guides sellers to Tab 2 when `NEGATIVE_PROFIT` is 0 because SKU COGS are missing.
 */
export function describeRedFlagsEmptyFilter(params: {
  filter: RedFlagsFilterKey;
  missingCogsSkuCount: number;
}): RedFlagsEmptyFilterView {
  const { filter, missingCogsSkuCount } = params;

  if (filter === "NEGATIVE_PROFIT") {
    if (missingCogsSkuCount > 0) {
      return {
        tone: "amber",
        title: `Chưa phát hiện đơn bán lỗ — còn ${missingCogsSkuCount} mã SKU chưa nhập Giá vốn`,
        description:
          "Cờ 'Đơn bán lỗ' chỉ tính cho đơn giao thành công đã có Giá vốn (Thực nhận < Giá vốn × SL). Hãy sang Tab 2 nhập Giá vốn SKU để hệ thống tự bắt chính xác các đơn đang bán lỗ ròng.",
        showJumpToSkus: true,
      };
    }
    return {
      tone: "emerald",
      title: "Không có đơn bán lỗ trong kỳ này",
      description:
        "Toàn bộ đơn giao thành công đã nhập đủ giá vốn và đều có Thực nhận ≥ Giá vốn (đơn hoàn/hủy bị trừ tiền được tách riêng ở mục 'Âm tiền về ví').",
      showJumpToSkus: false,
    };
  }

  if (filter === "HIGH_FEE_RATIO") {
    return {
      tone: "emerald",
      title: "Không có đơn vượt ngưỡng Phí sàn + Affiliate",
      description:
        "Toàn bộ đơn giao thành công trong kỳ đều có tỷ lệ tổng phí nằm trong ngưỡng cảnh báo bạn đang cài đặt.",
      showJumpToSkus: false,
    };
  }

  if (filter === "ADJUSTMENTS") {
    return {
      tone: "slate",
      title: "Không có khoản Đền bù / Phạt ngoài đơn",
      description:
        "Kỳ đối soát này không phát sinh bút toán đền bù hư hỏng hoặc phạt vi phạm ngoài đơn hàng.",
      showJumpToSkus: false,
    };
  }

  const label = FILTER_LABELS_VI[filter] ?? "bộ lọc này";
  return {
    tone: "emerald",
    title: `Không có đơn nào thuộc mục "${label}"`,
    description:
      "Chưa ghi nhận bất thường nào thuộc nhóm này trong kỳ đối soát hiện tại.",
    showJumpToSkus: false,
  };
}

export interface ClaimTicketPanelState {
  mode: "show_ticket" | "internal_advisory" | "empty_claimable";
  title?: string;
  description?: string;
  showSwitchToAllClaimable: boolean;
  showJumpToSkus: boolean;
}

/**
 * Determines whether to show the full Platform Claim Ticket generator or a compact
 * contextual notice (prevents rendering nonsensical "0 đơn hàng / 0₫" refund tickets
 * or suggesting a platform refund ticket for internal COGS/margin flags).
 */
export function describeClaimTicketPanelState(params: {
  filter: RedFlagsFilterKey;
  claimableCount: number;
  allClaimableCount: number;
  hasTicketTracking: boolean;
  onlyOpenTickets: boolean;
}): ClaimTicketPanelState {
  const {
    filter,
    claimableCount,
    allClaimableCount,
    hasTicketTracking,
    onlyOpenTickets,
  } = params;

  if (filter === "NEGATIVE_PROFIT") {
    return {
      mode: "internal_advisory",
      title: "Đơn bán lỗ là lỗ nội bộ sau giá vốn — không dùng mẫu Ticket đòi sàn",
      description:
        "Các đơn bán lỗ phát sinh do giá bán sau phí sàn thấp hơn giá vốn nhập hàng. Bạn nên điều chỉnh giá bán bằng Máy tính Điểm hòa vốn ở Tab 2, hoặc chuyển sang 'Tất cả cờ đỏ' nếu muốn tạo Ticket đòi tiền sai phí.",
      showSwitchToAllClaimable: allClaimableCount > 0,
      showJumpToSkus: true,
    };
  }

  if (filter === "HIGH_FEE_RATIO") {
    return {
      mode: "internal_advisory",
      title: "Phí sàn + Affiliate cao là cảnh báo biên lợi nhuận (chưa mặc định sai phí)",
      description:
        "Nhóm này giúp rà soát đơn bị hoa hồng Affiliate hoặc gói dịch vụ ăn sâu vào biên lãi. Để tạo mẫu Ticket khiếu nại tiền sàn tính sai, hãy chọn 'Tất cả cờ đỏ' hoặc từng nhóm lỗi phí cụ thể.",
      showSwitchToAllClaimable: allClaimableCount > 0,
      showJumpToSkus: false,
    };
  }

  if (filter === "ADJUSTMENTS") {
    return {
      mode: "internal_advisory",
      title: "Đền bù / Phạt ngoài đơn là bút toán điều chỉnh độc lập",
      description:
        "Bấm vào từng dòng điều chỉnh để xem chi tiết chứng từ, hoặc chuyển về 'Tất cả cờ đỏ' để gom mẫu Ticket khiếu nại phí theo mã đơn hàng.",
      showSwitchToAllClaimable: allClaimableCount > 0,
      showJumpToSkus: false,
    };
  }

  if (claimableCount === 0) {
    return {
      mode: "empty_claimable",
      title: "Không có đơn cần tạo mẫu Ticket khiếu nại trong mục đang lọc",
      description:
        hasTicketTracking && onlyOpenTickets
          ? 'Tất cả đơn trong bộ lọc này đã được đánh dấu gửi Ticket / xử lý xong, hoặc mục đang lọc có 0 đơn cần đòi sàn. Bỏ chọn ô "Chỉ gom đơn Chưa gửi Ticket" để xem lại toàn bộ.'
          : "Mục bạn đang lọc hiện có 0 đơn sai phí cần khiếu nại với sàn.",
      showSwitchToAllClaimable: filter !== "ALL" && allClaimableCount > 0,
      showJumpToSkus: false,
    };
  }

  return {
    mode: "show_ticket",
    showSwitchToAllClaimable: false,
    showJumpToSkus: false,
  };
}
