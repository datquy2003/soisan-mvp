import { formatVnd } from "@/lib/reconcile/engine";
import {
  DEFAULT_CLAIM_WINDOW_DAYS,
  evaluateClaimDeadline,
  formatIsoDateVi,
} from "@/lib/reconcile/claim-deadline";
import { getTicketStatusLabel, type TicketStatus } from "@/lib/db/types";
import { triggerBlobDownload } from "@/lib/files/mobile-file-io";
import type { Locale } from "@/lib/i18n/types";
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
  platform: Platform,
  locale: Locale = "vi"
): string {
  const isEn = locale === "en";
  const platformName = platform === "shopee" ? "Shopee" : "TikTok Shop";
  if (orders.length === 0) {
    return isEn
      ? `[SOISÀN] No claimable order IDs on ${platformName}.`
      : `[SOISÀN] Không có mã đơn nào cần khiếu nại trên ${platformName}.`;
  }

  const totalLeak = orders.reduce((sum, o) => sum + o.estimatedLeakAmount, 0);
  const commaIds = orders.map((o) => o.orderId).join(", ");
  const itemizedLines = orders
    .map((o, idx) => {
      const reasons = o.flags.map((f) => f.title).join("; ");
      return isEn
        ? `${idx + 1}. ${o.orderId} | Diff ${formatVnd(o.estimatedLeakAmount, locale)} | ${reasons}`
        : `${idx + 1}. ${o.orderId} | Lệch ${formatVnd(o.estimatedLeakAmount, locale)} | ${reasons}`;
    })
    .join("\n");

  if (isEn) {
    return [
      `[SOISÀN] ${platformName.toUpperCase()} CLAIMABLE ORDER IDS (${orders.length} orders — Total Est. Diff: ${formatVnd(totalLeak, locale)})`,
      "",
      "Quick copy (comma-separated):",
      commaIds,
      "",
      "Itemized breakdown:",
      itemizedLines,
    ].join("\n");
  }

  return [
    `[SOISÀN] DANH SÁCH MÃ ĐƠN KHIẾU NẠI ${platformName.toUpperCase()} (${orders.length} đơn — Tổng lệch: ${formatVnd(totalLeak, locale)})`,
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
  windowDays: number = DEFAULT_CLAIM_WINDOW_DAYS,
  locale: Locale = "vi"
): BulkClaimExcelRow[] {
  const isEn = locale === "en";
  const rows: BulkClaimExcelRow[] = orders.map((o, idx) => {
    const statusKey = ticketStatusByOrderId?.[o.orderId] ?? "open";
    const deadline = evaluateClaimDeadline({
      settlementDate: o.settlementDate,
      completedDate: o.completedDate,
      orderDate: o.orderDate,
      flags: o.flags,
      ticketStatus: statusKey,
      windowDays,
      locale,
    });
    const deadlineCell =
      statusKey !== "open"
        ? isEn
          ? "Handled"
          : "Đã xử lý"
        : deadline
          ? `${deadline.shortLabel} (${formatIsoDateVi(deadline.deadlineDate, locale)})`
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
      "Trạng thái Ticket": getTicketStatusLabel(statusKey, locale),
    };
  });

  if (orders.length > 0) {
    rows.push({
      STT: isEn ? "TOTAL" : "TỔNG",
      "Mã đơn hàng": isEn ? `${orders.length} orders` : `${orders.length} đơn`,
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
  windowDays: number = DEFAULT_CLAIM_WINDOW_DAYS,
  locale: Locale = "vi"
): Promise<{ fileName: string; rowCount: number }> {
  const isEn = locale === "en";
  const XLSX = await import("xlsx");
  const rows = buildBulkClaimRows(orders, ticketStatusByOrderId, windowDays, locale);
  const sheetRows: Record<string, string | number>[] = isEn
    ? rows.map((r) => ({
        No: r.STT,
        "Order ID": r["Mã đơn hàng"],
        SKU: r["Mã SKU"],
        "Product Name": r["Tên sản phẩm"],
        "Order Date": r["Ngày đặt"],
        "Settlement Date": r["Ngày quyết toán"],
        "Order Status": r["Trạng thái đơn"],
        GMV: r.GMV,
        "Platform + Aff Fees": r["Tổng phí sàn + Aff"],
        "Shipping Diff": r["Chênh lệch ship"],
        "Net Payout": r["Thực nhận về ví"],
        "Est. Discrepancy / Claim": r["Ước tính lệch / Cần đòi"],
        "Red Flag Reason": r["Lý do Cờ Đỏ"],
        "Claim Deadline": r["Hạn khiếu nại"],
        "Ticket Status": r["Trạng thái Ticket"],
      }))
    : (rows as unknown as Record<string, string | number>[]);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetRows);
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
  XLSX.utils.book_append_sheet(wb, ws, isEn ? "Claim_Orders" : "Don_Khieu_Nai");

  const bytes = XLSX.write(wb, {
    bookType: "xlsx",
    type: "array",
  }) as ArrayBuffer;
  const blob = new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = isEn
    ? `SoiSan_ClaimOrders_${platform}_${dateStamp}.xlsx`
    : `SoiSan_GomDonKhieuNai_${platform}_${dateStamp}.xlsx`;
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

const FILTER_LABELS_EN: Record<RedFlagsFilterKey, string> = {
  ALL: "All Red Flags",
  PAYOUT_MISMATCH: "Payout Mismatch",
  RETURN_FEE_LEAK: "Unrefunded Return Fees",
  NEGATIVE_PAYOUT: "Negative Payout",
  NEGATIVE_PROFIT: "Losing Orders",
  SHIPPING_OVERCHARGE: "Shipping Overcharge",
  HIGH_FEE_RATIO: "High Platform + Aff Fees",
  MISSING_COGS: "Missing COGS",
  ADJUSTMENTS: "Adjustments / Penalties",
  DEADLINE_SOON: "Claim Deadline Soon",
};

/**
 * Pure empty-state copy helper when a Red Flags filter pill has 0 matching orders.
 * Explicitly guides sellers to Tab 2 when `NEGATIVE_PROFIT` is 0 because SKU COGS are missing.
 */
export function describeRedFlagsEmptyFilter(params: {
  filter: RedFlagsFilterKey;
  missingCogsSkuCount: number;
  locale?: Locale;
}): RedFlagsEmptyFilterView {
  const { filter, missingCogsSkuCount, locale = "vi" } = params;
  const isEn = locale === "en";

  if (filter === "NEGATIVE_PROFIT") {
    if (missingCogsSkuCount > 0) {
      return isEn
        ? {
            tone: "amber",
            title: `No losing orders detected yet — ${missingCogsSkuCount} SKUs are still missing COGS`,
            description:
              "The 'Losing Orders' flag only evaluates delivered orders with COGS entered (Net Payout < COGS × Qty). Go to Tab 2 to enter SKU COGS so SoiSàn can accurately detect net-loss orders.",
            showJumpToSkus: true,
          }
        : {
            tone: "amber",
            title: `Chưa phát hiện đơn bán lỗ — còn ${missingCogsSkuCount} mã SKU chưa nhập Giá vốn`,
            description:
              "Cờ 'Đơn bán lỗ' chỉ tính cho đơn giao thành công đã có Giá vốn (Thực nhận < Giá vốn × SL). Hãy sang Tab 2 nhập Giá vốn SKU để hệ thống tự bắt chính xác các đơn đang bán lỗ ròng.",
            showJumpToSkus: true,
          };
    }
    return isEn
      ? {
          tone: "emerald",
          title: "No losing orders in this period",
          description:
            "All delivered orders have COGS entered and Net Payout ≥ COGS (returned/cancelled deductions are tracked separately under 'Negative Payout').",
          showJumpToSkus: false,
        }
      : {
          tone: "emerald",
          title: "Không có đơn bán lỗ trong kỳ này",
          description:
            "Toàn bộ đơn giao thành công đã nhập đủ giá vốn và đều có Thực nhận ≥ Giá vốn (đơn hoàn/hủy bị trừ tiền được tách riêng ở mục 'Âm tiền về ví').",
          showJumpToSkus: false,
        };
  }

  if (filter === "HIGH_FEE_RATIO") {
    return isEn
      ? {
          tone: "emerald",
          title: "No orders exceed the Platform + Affiliate Fee threshold",
          description:
            "Every delivered order in this period stays within your configured fee ratio alert threshold.",
          showJumpToSkus: false,
        }
      : {
          tone: "emerald",
          title: "Không có đơn vượt ngưỡng Phí sàn + Affiliate",
          description:
            "Toàn bộ đơn giao thành công trong kỳ đều có tỷ lệ tổng phí nằm trong ngưỡng cảnh báo bạn đang cài đặt.",
          showJumpToSkus: false,
        };
  }

  if (filter === "ADJUSTMENTS") {
    return isEn
      ? {
          tone: "slate",
          title: "No standalone Adjustments / Penalties",
          description:
            "No out-of-order compensation or violation penalty entries were recorded in this settlement period.",
          showJumpToSkus: false,
        }
      : {
          tone: "slate",
          title: "Không có khoản Đền bù / Phạt ngoài đơn",
          description:
            "Kỳ đối soát này không phát sinh bút toán đền bù hư hỏng hoặc phạt vi phạm ngoài đơn hàng.",
          showJumpToSkus: false,
        };
  }

  const label = isEn
    ? (FILTER_LABELS_EN[filter] ?? "this filter")
    : (FILTER_LABELS_VI[filter] ?? "bộ lọc này");
  return isEn
    ? {
        tone: "emerald",
        title: `No orders under "${label}"`,
        description:
          "No anomalies were found in this category for the current settlement period.",
        showJumpToSkus: false,
      }
    : {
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
  locale?: Locale;
}): ClaimTicketPanelState {
  const {
    filter,
    claimableCount,
    allClaimableCount,
    hasTicketTracking,
    onlyOpenTickets,
    locale = "vi",
  } = params;
  const isEn = locale === "en";

  if (filter === "NEGATIVE_PROFIT") {
    return isEn
      ? {
          mode: "internal_advisory",
          title: "Losing orders reflect internal COGS margin — not a platform refund claim",
          description:
            "These losses occur because net payout after fees is lower than your purchase cost. Adjust pricing using the Break-Even Calculator in Tab 2, or switch to 'All Red Flags' to generate fee claim tickets.",
          showSwitchToAllClaimable: allClaimableCount > 0,
          showJumpToSkus: true,
        }
      : {
          mode: "internal_advisory",
          title: "Đơn bán lỗ là lỗ nội bộ sau giá vốn — không dùng mẫu Ticket đòi sàn",
          description:
            "Các đơn bán lỗ phát sinh do giá bán sau phí sàn thấp hơn giá vốn nhập hàng. Bạn nên điều chỉnh giá bán bằng Máy tính Điểm hòa vốn ở Tab 2, hoặc chuyển sang 'Tất cả cờ đỏ' nếu muốn tạo Ticket đòi tiền sai phí.",
          showSwitchToAllClaimable: allClaimableCount > 0,
          showJumpToSkus: true,
        };
  }

  if (filter === "HIGH_FEE_RATIO") {
    return isEn
      ? {
          mode: "internal_advisory",
          title: "High Platform + Affiliate Fees is a margin alert (not automatically an overcharge)",
          description:
            "Use this view to spot orders where affiliate commissions or service bundles erode margin. To draft a platform fee dispute ticket, switch to 'All Red Flags' or a specific fee error filter.",
          showSwitchToAllClaimable: allClaimableCount > 0,
          showJumpToSkus: false,
        }
      : {
          mode: "internal_advisory",
          title: "Phí sàn + Affiliate cao là cảnh báo biên lợi nhuận (chưa mặc định sai phí)",
          description:
            "Nhóm này giúp rà soát đơn bị hoa hồng Affiliate hoặc gói dịch vụ ăn sâu vào biên lãi. Để tạo mẫu Ticket khiếu nại tiền sàn tính sai, hãy chọn 'Tất cả cờ đỏ' hoặc từng nhóm lỗi phí cụ thể.",
          showSwitchToAllClaimable: allClaimableCount > 0,
          showJumpToSkus: false,
        };
  }

  if (filter === "ADJUSTMENTS") {
    return isEn
      ? {
          mode: "internal_advisory",
          title: "Adjustments / Penalties are standalone ledger entries",
          description:
            "Click any row to inspect adjustment details, or switch back to 'All Red Flags' to bundle order-level fee claim tickets.",
          showSwitchToAllClaimable: allClaimableCount > 0,
          showJumpToSkus: false,
        }
      : {
          mode: "internal_advisory",
          title: "Đền bù / Phạt ngoài đơn là bút toán điều chỉnh độc lập",
          description:
            "Bấm vào từng dòng điều chỉnh để xem chi tiết chứng từ, hoặc chuyển về 'Tất cả cờ đỏ' để gom mẫu Ticket khiếu nại phí theo mã đơn hàng.",
          showSwitchToAllClaimable: allClaimableCount > 0,
          showJumpToSkus: false,
        };
  }

  if (claimableCount === 0) {
    return isEn
      ? {
          mode: "empty_claimable",
          title: "No claimable orders in the current filter",
          description:
            hasTicketTracking && onlyOpenTickets
              ? 'All orders in this filter are already marked submitted/resolved, or there are 0 claimable fee errors here. Uncheck "Only bundle Not Submitted orders" to review all orders.'
              : "This filter currently has 0 fee-discrepancy orders eligible for a platform claim.",
          showSwitchToAllClaimable: filter !== "ALL" && allClaimableCount > 0,
          showJumpToSkus: false,
        }
      : {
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
