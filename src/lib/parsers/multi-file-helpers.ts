import type { Locale } from "@/lib/i18n/types";
import type { ShopRecord } from "@/lib/db/types";
import type { NormalizedOrder, Platform } from "@/lib/reconcile/types";

const SUPPORTED_EXTENSIONS = [".xlsx", ".xls", ".csv"] as const;

export function isSupportedSpreadsheetFileName(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function filterSupportedSpreadsheetFiles<T extends { name: string }>(
  files: readonly T[]
): { supported: T[]; unsupportedNames: string[] } {
  const supported: T[] = [];
  const unsupportedNames: string[] = [];
  for (const file of files) {
    if (isSupportedSpreadsheetFileName(file.name)) {
      supported.push(file);
    } else {
      unsupportedNames.push(file.name);
    }
  }
  return { supported, unsupportedNames };
}

/**
 * Normalize Vietnamese/ASCII text for resilient filename <-> shop name matching.
 */
export function normalizeMatchText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\.(xlsx|xls|csv)$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Infers marketplace platform from filename keywords before Excel bytes are parsed.
 */
export function inferPlatformFromFileName(
  fileName: string,
  fallback: Platform
): Platform {
  const norm = normalizeMatchText(fileName);
  const compact = norm.replace(/\s+/g, "");
  if (compact.includes("tiktok") || compact.includes("ttshop")) {
    return "tiktok";
  }
  if (compact.includes("shopee")) {
    return "shopee";
  }
  return fallback;
}

/**
 * Composite fingerprint for cross-file duplicate detection.
 * Includes SKU, quantity, dates, GMV, netPayout, and status so legitimate multi-SKU rows
 * belonging to the same orderId are NEVER accidentally dropped.
 */
export function makeOrderDedupeKey(order: NormalizedOrder): string {
  return [
    order.orderId.trim().toLowerCase(),
    order.skuCode.trim().toLowerCase(),
    String(order.quantity),
    order.orderDate || "",
    order.settlementDate || "",
    String(order.gmv),
    String(order.netPayout),
    order.orderStatus,
  ].join("|");
}

export interface OrderBatchInput {
  fileName: string;
  orders: NormalizedOrder[];
}

export interface PerFileMergeStat {
  fileName: string;
  parsedRows: number;
  addedRows: number;
  skippedDuplicates: number;
}

export interface MergedOrdersResult {
  orders: NormalizedOrder[];
  totalInputRows: number;
  duplicateRowsSkipped: number;
  perFileStats: PerFileMergeStat[];
}

/**
 * Merge NormalizedOrder arrays from multiple Excel files belonging to the same shop.
 * - Preserves ALL rows within any single file (including multi-SKU lines or identical adjustment rows).
 * - Deduplicates overlapping rows across DIFFERENT files (e.g. Week 1 & Week 2 overlapping dates).
 */
export function mergeNormalizedOrderBatches(
  batches: readonly OrderBatchInput[]
): MergedOrdersResult {
  const merged: NormalizedOrder[] = [];
  const priorMaxCounts = new Map<string, number>();
  const perFileStats: PerFileMergeStat[] = [];
  let totalInputRows = 0;
  let duplicateRowsSkipped = 0;

  for (const batch of batches) {
    const fileSeenCounts = new Map<string, number>();
    let addedRows = 0;
    let fileDuplicates = 0;

    for (const order of batch.orders) {
      totalInputRows += 1;
      const key = makeOrderDedupeKey(order);
      const countInThisFile = (fileSeenCounts.get(key) ?? 0) + 1;
      fileSeenCounts.set(key, countInThisFile);

      const maxSeenEarlier = priorMaxCounts.get(key) ?? 0;
      if (countInThisFile <= maxSeenEarlier) {
        fileDuplicates += 1;
        duplicateRowsSkipped += 1;
      } else {
        merged.push(order);
        addedRows += 1;
      }
    }

    for (const [key, count] of fileSeenCounts.entries()) {
      const prev = priorMaxCounts.get(key) ?? 0;
      if (count > prev) {
        priorMaxCounts.set(key, count);
      }
    }

    perFileStats.push({
      fileName: batch.fileName,
      parsedRows: batch.orders.length,
      addedRows,
      skippedDuplicates: fileDuplicates,
    });
  }

  return {
    orders: merged,
    totalInputRows,
    duplicateRowsSkipped,
    perFileStats,
  };
}

/**
 * Builds a concise, human-readable filename label for a merged reconciliation session.
 */
export function buildMergedSessionFileName(
  fileNames: readonly string[],
  platform: Platform,
  locale: Locale = "vi"
): string {
  const platformTag = platform === "shopee" ? "Shopee" : "TikTok";
  if (fileNames.length === 0) {
    return locale === "en"
      ? `Merged_${platformTag}.xlsx`
      : `Gop_file_${platformTag}.xlsx`;
  }
  if (fileNames.length === 1) return fileNames[0];

  const firstBase = fileNames[0]
    .replace(/\.(xlsx|xls|csv)$/i, "")
    .slice(0, 32)
    .trim();
  const extraCount = fileNames.length - 1;
  return locale === "en"
    ? `Merged ${fileNames.length} ${platformTag} files (${firstBase} +${extraCount})`
    : `Gộp ${fileNames.length} file ${platformTag} (${firstBase} +${extraCount})`;
}

/**
 * Best-effort auto-suggestion matching an Excel filename to one of the user's saved shops.
 * Prefers exact normalized token/substring hits and prioritizes shops on the detected platform.
 */
export function suggestShopForFileName(
  fileName: string,
  detectedPlatform: Platform,
  shops: readonly ShopRecord[]
): ShopRecord | null {
  if (shops.length === 0) return null;

  const normFile = normalizeMatchText(fileName);
  const compactFile = normFile.replace(/\s+/g, "");
  const fileTokens = new Set(
    normFile.split(" ").filter((t) => t.length >= 2)
  );

  let bestShop: ShopRecord | null = null;
  let bestScore = 0;

  for (const shop of shops) {
    const normShop = normalizeMatchText(shop.name);
    if (!normShop) continue;
    const compactShop = normShop.replace(/\s+/g, "");
    const shopTokens = normShop.split(" ").filter((t) => t.length >= 2);

    let score = 0;

    // 1. Exact whole-word/compact boundary match (avoids "LeDatQuy1" falsely beating "LeDatQuy15")
    const escapedCompact = compactShop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const boundaryRe = new RegExp(
      `(?:^|[^a-z0-9])${escapedCompact}(?:$|[^a-z0-9])`
    );
    if (boundaryRe.test(normFile)) {
      score += 100 + compactShop.length;
    } else if (compactShop.length >= 4 && compactFile.includes(compactShop)) {
      // Check next character isn't a digit extending a numeric suffix (e.g. shop1 inside shop15)
      const lastShopChar = compactShop[compactShop.length - 1] ?? "";
      const hasNonExtendingHit = /\d/.test(lastShopChar)
        ? new RegExp(`${escapedCompact}(?!\\d)`).test(compactFile)
        : true;
      if (hasNonExtendingHit) {
        score += 70 + compactShop.length;
      }
    } else if (shopTokens.length > 0) {
      let matchedTokens = 0;
      for (const tok of shopTokens) {
        if (fileTokens.has(tok)) matchedTokens += 1;
      }
      if (matchedTokens > 0) {
        const ratio = matchedTokens / shopTokens.length;
        if (ratio >= 0.5) {
          score += Math.round(50 * ratio) + matchedTokens * 5;
        }
      }
    }

    if (score === 0) continue;

    // Prefer shops on the same platform when scores are close
    if (shop.platform === detectedPlatform) {
      score += 20;
    }

    if (score > bestScore) {
      bestScore = score;
      bestShop = shop;
    }
  }

  return bestScore > 0 ? bestShop : null;
}

export interface MultiFileLimitCheck {
  allowedCount: number;
  excessCount: number;
  withinLimit: boolean;
}

export function checkMultiFileLimit(
  fileCount: number,
  maxFiles: number
): MultiFileLimitCheck {
  const safeMax = Math.max(1, maxFiles);
  const safeCount = Math.max(0, fileCount);
  const allowedCount = Math.min(safeCount, safeMax);
  const excessCount = Math.max(0, safeCount - safeMax);
  return {
    allowedCount,
    excessCount,
    withinLimit: excessCount === 0,
  };
}
