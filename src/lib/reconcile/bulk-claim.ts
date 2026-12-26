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
