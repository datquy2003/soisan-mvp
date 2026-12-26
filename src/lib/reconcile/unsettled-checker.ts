import * as XLSX from "xlsx";
import {
  normalizeHeaderText,
  parseDateString,
  parseVndNumber,
} from "@/lib/parsers/common";
import {
  assertExcelBufferSize,
  assertExcelRowCount,
} from "@/lib/security/excel-safety";
import type { Locale } from "@/lib/i18n/types";
import type {
  Platform,
  UnsettledCrossCheckResult,
  UnsettledOrderItem,
} from "@/lib/reconcile/types";

const ORDER_ID_ALIASES = [
  "ma don hang",
  "order id",
  "order sn",
  "id don hang",
];

const STATUS_ALIASES = [
  "trang thai don hang",
  "order status",
  "trang thai",
  "order substatus",
];

const ORDER_DATE_ALIASES = [
  "ngay dat hang",
  "created time",
  "order creation date",
  "thoi gian tao don",
];

const DELIVERED_DATE_ALIASES = [
  "thoi gian hoan thanh don hang",
  "ngay giao hang",
  "delivered time",
  "rts time",
  "ngay hoan thanh",
];

const ORDER_LEVEL_AMOUNT_ALIASES = [
  "tong gia tri don hang",
  "tong so tien nguoi mua thanh toan",
  "order amount",
];

const LINE_ITEM_AMOUNT_ALIASES = [
  "gia san pham",
  "sku subtotal after discount",
  "merchandise subtotal",
];

const AMOUNT_ALIASES = [
  ...ORDER_LEVEL_AMOUNT_ALIASES,
  ...LINE_ITEM_AMOUNT_ALIASES,
];

function isLineItemAmountHeader(columnName: string | null): boolean {
  if (!columnName) return false;
  const norm = normalizeHeaderText(columnName);
  const matchesOrderLevel = ORDER_LEVEL_AMOUNT_ALIASES.some(
    (alias) => norm === alias || norm.includes(alias)
  );
  if (matchesOrderLevel) return false;
  return LINE_ITEM_AMOUNT_ALIASES.some(
    (alias) => norm === alias || norm.includes(alias)
  );
}

const SKU_ALIASES = [
  "sku phan loai hang",
  "seller sku",
  "ma sku",
  "sku san pham",
  "sku",
];

const PRODUCT_ALIASES = ["ten san pham", "product name", "san pham"];

function findBestHeader(headers: string[], aliases: string[]): string | null {
  const normList = headers.map((h) => ({ raw: h, norm: normalizeHeaderText(h) }));
  for (const alias of aliases) {
    const exact = normList.find((h) => h.norm === alias);
    if (exact) return exact.raw;
  }
  for (const alias of aliases) {
    const partial = normList.find(
      (h) => h.norm.length > 0 && (h.norm.includes(alias) || alias.includes(h.norm))
    );
    if (partial) return partial.raw;
  }
  return null;
}

function classifyOrderReportStatus(
  rawStatus: string
): "delivered" | "in_transit" | "cancelled_or_returned" {
  const v = normalizeHeaderText(rawStatus);
  if (
    v.includes("huy") ||
    v.includes("cancel") ||
    v.includes("tra hang") ||
    v.includes("hoan tien") ||
    v.includes("return") ||
    v.includes("refund") ||
    v.includes("that bai")
  ) {
    return "cancelled_or_returned";
  }
  if (
    v.includes("hoan thanh") ||
    v.includes("da giao") ||
    v.includes("completed") ||
    v.includes("delivered") ||
    v.includes("nguoi mua xac nhan")
  ) {
    return "delivered";
  }
  return "in_transit";
}

function diffDays(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${toIso}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / (24 * 60 * 60 * 1000)));
}

/**
 * Cross-checks an Order Report (.xlsx / .csv) against the settled Order IDs from the Income/Settlement report.
 * Surfaces:
 * 1. Normal Pending Unsettled orders (in-transit or delivered <= thresholdDays ago)
 * 2. OVERDUE HELD orders (delivered/completed > thresholdDays ago, still absent from Settlement report!)
 */
export function analyzeUnsettledOrders(params: {
  orderReportData: ArrayBuffer | Uint8Array;
  fileName: string;
  settledOrderIds: Set<string>;
  platform?: Platform;
  overdueThresholdDays?: number;
  referenceDateIso?: string;
  locale?: Locale;
}): UnsettledCrossCheckResult {
  const {
    orderReportData,
    fileName,
    settledOrderIds,
    overdueThresholdDays = 15,
    referenceDateIso,
    locale = "vi",
  } = params;

  assertExcelBufferSize(orderReportData, undefined, locale);
  const isCsv = fileName.trim().toLowerCase().endsWith(".csv");
  const wb = XLSX.read(orderReportData, {
    type: "array",
    codepage: 65001,
    raw: isCsv,
  });

  const ws = wb.Sheets[wb.SheetNames[0]];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: "",
    blankrows: true,
  });
  assertExcelRowCount(matrix.length, undefined, locale);

  // Detect header row within first 20 rows
  let headerIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(20, matrix.length); i++) {
    const cells = (matrix[i] || []).map((c) => String(c ?? "").trim());
    let score = 0;
    if (findBestHeader(cells, ORDER_ID_ALIASES)) score += 3;
    if (findBestHeader(cells, STATUS_ALIASES)) score += 2;
    if (findBestHeader(cells, AMOUNT_ALIASES)) score += 2;
    if (score > bestScore) {
      bestScore = score;
      headerIdx = i;
    }
  }

  const headers = (matrix[headerIdx] || []).map((c, idx) => {
    const t = String(c ?? "").trim();
    return t || `Col_${idx + 1}`;
  });

  const orderIdCol = findBestHeader(headers, ORDER_ID_ALIASES);
  if (!orderIdCol) {
    throw new Error(
      locale === "en"
        ? "Invalid or corrupted Order Report — missing 'Order ID' / 'Mã đơn hàng' column. Please upload the Order List exported from Seller Center."
        : "File Đơn hàng không hợp lệ hoặc bị hỏng — không tìm thấy cột 'Mã đơn hàng' / 'Order ID'. Vui lòng chọn đúng File Danh sách Đơn hàng xuất từ Seller Center."
    );
  }
  const statusCol = findBestHeader(headers, STATUS_ALIASES);
  const orderDateCol = findBestHeader(headers, ORDER_DATE_ALIASES);
  const deliveredDateCol = findBestHeader(headers, DELIVERED_DATE_ALIASES);
  const amountCol = findBestHeader(headers, AMOUNT_ALIASES);
  const isLineItemAmountCol = isLineItemAmountHeader(amountCol);
  const skuCol = findBestHeader(headers, SKU_ALIASES);
  const productCol = findBestHeader(headers, PRODUCT_ALIASES);

  // Deduplicate multi-line SKU rows belonging to the same Order ID by summing amounts (or taking order total)
  const orderMap = new Map<
    string,
    {
      orderId: string;
      skuCode: string;
      productName: string;
      rawStatus: string;
      orderDate: string;
      deliveredDate: string;
      amount: number;
    }
  >();

  let maxSeenDate = "";

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r] || [];
    const rowObj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      rowObj[h] = rowArr[i] ?? "";
    });

    const orderId = orderIdCol ? String(rowObj[orderIdCol] ?? "").trim() : "";
    if (!orderId) continue;
    const normId = normalizeHeaderText(orderId);
    if (normId === "tong" || normId === "total") continue;

    const rawStatus = statusCol
      ? String(rowObj[statusCol] ?? "").trim()
      : "Hoàn thành";
    const orderDate = orderDateCol ? parseDateString(rowObj[orderDateCol]) : "";
    const deliveredDate = deliveredDateCol
      ? parseDateString(rowObj[deliveredDateCol])
      : "";
    const effectiveDate = deliveredDate || orderDate;
    if (effectiveDate && effectiveDate > maxSeenDate) {
      maxSeenDate = effectiveDate;
    }

    const amount = amountCol ? Math.abs(parseVndNumber(rowObj[amountCol])) : 0;
    const skuCode =
      (skuCol ? String(rowObj[skuCol] ?? "").trim() : "") || "N/A";
    const productName =
      (productCol ? String(rowObj[productCol] ?? "").trim() : "") || skuCode;

    const existing = orderMap.get(orderId);
    if (!existing) {
      orderMap.set(orderId, {
        orderId,
        skuCode,
        productName,
        rawStatus,
        orderDate,
        deliveredDate,
        amount,
      });
    } else {
      if (isLineItemAmountCol) {
        existing.amount += amount;
      } else {
        existing.amount = Math.max(existing.amount, amount);
      }
      if (!existing.deliveredDate && deliveredDate) {
        existing.deliveredDate = deliveredDate;
      }
      if (!existing.orderDate && orderDate) {
        existing.orderDate = orderDate;
      }
    }
  }

  if (orderMap.size === 0) {
    throw new Error(
      "File Đơn hàng không chứa dòng dữ liệu đơn hàng hợp lệ nào để đối chiếu."
    );
  }

  const refDate =
    referenceDateIso && maxSeenDate
      ? referenceDateIso > maxSeenDate
        ? referenceDateIso
        : maxSeenDate
      : referenceDateIso || maxSeenDate || new Date().toISOString().slice(0, 10);

  let alreadySettledCount = 0;
  let cancelledIgnoredCount = 0;
  const overdueOrders: UnsettledOrderItem[] = [];
  const pendingNormalOrders: UnsettledOrderItem[] = [];

  for (const item of orderMap.values()) {
    if (settledOrderIds.has(item.orderId)) {
      alreadySettledCount++;
      continue;
    }

    const kind = classifyOrderReportStatus(item.rawStatus);
    if (kind === "cancelled_or_returned") {
      cancelledIgnoredCount++;
      continue;
    }

    const anchorDate = item.deliveredDate || item.orderDate || refDate;
    const daysElapsed = diffDays(anchorDate, refDate);
    const isOverdueHeld =
      kind === "delivered" && daysElapsed > overdueThresholdDays;

    const entry: UnsettledOrderItem = {
      orderId: item.orderId,
      skuCode: item.skuCode,
      productName: item.productName,
      orderStatus: item.rawStatus,
      orderDate: item.orderDate,
      deliveredDate: item.deliveredDate,
      estimatedAmount: item.amount,
      daysSinceDelivered: daysElapsed,
      isOverdueHeld,
    };

    if (isOverdueHeld) {
      overdueOrders.push(entry);
    } else {
      pendingNormalOrders.push(entry);
    }
  }

  overdueOrders.sort((a, b) => b.daysSinceDelivered - a.daysSinceDelivered);
  pendingNormalOrders.sort((a, b) => b.estimatedAmount - a.estimatedAmount);

  const overdueHeldAmount = overdueOrders.reduce(
    (s, o) => s + o.estimatedAmount,
    0
  );
  const pendingNormalAmount = pendingNormalOrders.reduce(
    (s, o) => s + o.estimatedAmount,
    0
  );

  return {
    fileName,
    referenceDate: refDate,
    overdueThresholdDays,
    totalOrderReportRows: orderMap.size,
    alreadySettledCount,
    cancelledIgnoredCount,
    pendingNormalCount: pendingNormalOrders.length,
    pendingNormalAmount,
    overdueHeldCount: overdueOrders.length,
    overdueHeldAmount,
    totalUnsettledCount: overdueOrders.length + pendingNormalOrders.length,
    totalUnsettledAmount: overdueHeldAmount + pendingNormalAmount,
    overdueOrders,
    pendingNormalOrders,
  };
}
