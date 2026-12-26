import type { Locale } from "@/lib/i18n/types";
import { getShopSkuCosts, saveAuditSession } from "@/lib/db/audit-service";
import type { ShopRecord } from "@/lib/db/types";
import { applySavedShopColumnMap } from "@/lib/parsers/column-mapper-helpers";
import { suggestShopForFileName } from "@/lib/parsers/multi-file-helpers";
import { reconcileOrders } from "@/lib/reconcile/engine";
import type { Platform } from "@/lib/reconcile/types";

export type BatchItemStatus = "pending" | "processing" | "saved" | "error";

export interface BatchItemSummary {
  totalOrders: number;
  totalGmv: number;
  totalNetProfit: number;
  flaggedOrdersCount: number;
  potentialLeakAmount: number;
}

export interface BatchQueueItem {
  id: string;
  file: File;
  detectedPlatform: Platform;
  platform: Platform;
  shopId: string;
  autoMatchedShop: boolean;
  rowCount: number | null;
  status: BatchItemStatus;
  error?: string;
  savedSessionId?: string;
  summary?: BatchItemSummary;
}

export interface BatchInspectionResult {
  detectedPlatform: Platform;
  suggestedShopId: string;
  autoMatchedShop: boolean;
  rowCount: number | null;
  inspectError?: string;
}

/**
 * Lightweight header-only inspection for a staged batch file:
 * auto-detects Shopee vs TikTok Shop from column aliases and suggests a matching shop by filename.
 * Does NOT retain workbook bytes or raw rows in memory.
 */
export async function inspectBatchFile(
  file: File,
  shops: readonly ShopRecord[],
  fallbackPlatform: Platform,
  locale: Locale = "vi"
): Promise<BatchInspectionResult> {
  try {
    const [buffer, commonMod] = await Promise.all([
      file.arrayBuffer(),
      import("@/lib/parsers/common"),
    ]);
    const parsed = commonMod.parseExcelWorkbook(
      new Uint8Array(buffer),
      file.name
    );

    const hasMatchedAnyCore = Boolean(
      parsed.suggestedMapping.orderId ||
        parsed.suggestedMapping.gmv ||
        parsed.suggestedMapping.netPayout
    );
    const detectedPlatform: Platform = hasMatchedAnyCore
      ? parsed.detectedPlatform
      : fallbackPlatform;

    const matchedShop = suggestShopForFileName(
      file.name,
      detectedPlatform,
      shops
    );

    return {
      detectedPlatform,
      suggestedShopId: matchedShop?.id ?? "",
      autoMatchedShop: Boolean(matchedShop),
      rowCount: parsed.rawRows.length,
    };
  } catch (err) {
    return {
      detectedPlatform: fallbackPlatform,
      suggestedShopId: "",
      autoMatchedShop: false,
      rowCount: null,
      inspectError:
        err instanceof Error
          ? err.message
          : locale === "en"
            ? "Could not preview file format."
            : "Không thể đọc trước định dạng file.",
    };
  }
}

export type SingleBatchRunOutcome =
  | {
      ok: true;
      savedSessionId: string;
      summary: BatchItemSummary;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Parse, load shop-specific SKU COGS, reconcile, and save a single file inside a Batch run.
 * Failures are isolated per file so 1 bad spreadsheet never aborts the rest of the queue.
 */
export async function processSingleBatchItem(params: {
  item: BatchQueueItem;
  shops: readonly ShopRecord[];
  guestRowLimit: number | null;
  locale?: Locale;
}): Promise<SingleBatchRunOutcome> {
  const { item, shops, guestRowLimit, locale = "vi" } = params;
  const isEn = locale === "en";
  try {
    const [buffer, commonMod] = await Promise.all([
      item.file.arrayBuffer(),
      import("@/lib/parsers/common"),
    ]);

    const parsed = commonMod.parseExcelWorkbook(
      new Uint8Array(buffer),
      item.file.name,
      item.platform
    );

    if (parsed.rawRows.length === 0) {
      return {
        ok: false,
        error: isEn
          ? "Empty file or no order rows found."
          : "File trống hoặc không có dòng dữ liệu đơn hàng.",
      };
    }

    const targetShop = shops.find((s) => s.id === item.shopId) ?? null;
    const { mapping: resolvedMapping } = applySavedShopColumnMap(
      parsed.suggestedMapping,
      targetShop?.customColumnMap,
      parsed.headers
    );

    const missingCols: string[] = [];
    if (!resolvedMapping.orderId) {
      missingCols.push(isEn ? "Order ID" : "Mã đơn hàng");
    }
    if (!resolvedMapping.gmv) {
      missingCols.push(isEn ? "Revenue (GMV)" : "Doanh thu (GMV)");
    }
    if (!resolvedMapping.netPayout) {
      missingCols.push(isEn ? "Net Payout" : "Tiền thực nhận");
    }

    if (missingCols.length > 0) {
      return {
        ok: false,
        error: isEn
          ? `Missing required columns: ${missingCols.join(", ")}.`
          : `Thiếu cột bắt buộc: ${missingCols.join(", ")}.`,
      };
    }

    const orders = commonMod.extractNormalizedOrders(
      parsed.rawRows,
      resolvedMapping,
      item.platform
    );

    if (orders.length === 0) {
      return {
        ok: false,
        error: isEn
          ? "Could not extract any valid orders from this file."
          : "Không trích xuất được đơn hàng hợp lệ nào từ file này.",
      };
    }

    const skuCosts = targetShop ? await getShopSkuCosts(targetShop.id) : {};
    const reconciled = reconcileOrders(orders, {
      platform: item.platform,
      skuCosts,
      guestRowLimit,
      locale,
    });

    const saved = await saveAuditSession({
      shopId: targetShop?.id ?? null,
      shopName: targetShop?.name,
      fileName: item.file.name,
      result: reconciled,
    });

    return {
      ok: true,
      savedSessionId: saved.id,
      summary: {
        totalOrders: reconciled.summary.totalOrders,
        totalGmv: reconciled.summary.totalGmv,
        totalNetProfit: reconciled.summary.totalNetProfit,
        flaggedOrdersCount: reconciled.summary.flaggedOrdersCount,
        potentialLeakAmount: reconciled.summary.potentialLeakAmount,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : isEn
            ? "Could not reconcile or save this file."
            : "Không thể đối soát hoặc lưu file này.",
    };
  }
}
