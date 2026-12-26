import type { AuditSessionRecord } from "@/lib/db/types";
import { formatDecimal } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/types";
import { formatVnd } from "@/lib/reconcile/engine";
import type {
  Platform,
  ReconciliationSummary,
  SkuSummary,
  UnsettledCrossCheckResult,
} from "@/lib/reconcile/types";

export interface BuildZaloSummaryInput {
  title: string;
  platform: Platform;
  periodLabel?: string;
  summary: ReconciliationSummary;
  skuSummaries?: SkuSummary[];
  unsettledResult?: UnsettledCrossCheckResult | null;
  locale?: Locale;
}

export function buildZaloSummaryText(input: BuildZaloSummaryInput): string {
  const {
    title,
    platform,
    periodLabel,
    summary,
    skuSummaries = [],
    unsettledResult,
    locale = "vi",
  } = input;
  const isEn = locale === "en";

  const platformName = platform === "shopee" ? "Shopee VN" : "TikTok Shop VN";
  const resolvedPeriod =
    periodLabel?.trim() ||
    (summary.periodStart || summary.periodEnd
      ? `${summary.periodStart || "N/A"} → ${summary.periodEnd || "N/A"}`
      : isEn
        ? "Unspecified"
        : "Chưa xác định");

  const payoutPct =
    summary.totalGmv > 0
      ? formatDecimal((summary.totalNetPayout / summary.totalGmv) * 100, 1, locale)
      : formatDecimal(0, 1, locale);
  const feeTotalWithAff = summary.totalPlatformFees + summary.totalAffiliateFee;
  const feePct =
    summary.totalGmv > 0
      ? formatDecimal((feeTotalWithAff / summary.totalGmv) * 100, 1, locale)
      : formatDecimal(0, 1, locale);
  const netMarginPct = formatDecimal(summary.netMargin * 100, 1, locale);

  const returnedGmvSuffix =
    summary.returnedGmv > 0
      ? isEn
        ? ` (+ ${formatVnd(summary.returnedGmv, locale)} returned)`
        : ` (+ ${formatVnd(summary.returnedGmv, locale)} đơn hoàn)`
      : "";

  const lines: string[] = isEn
    ? [
        `📊 SOISÀN RECONCILIATION SUMMARY — ${title.trim() || "Reconciliation Session"}`,
        `• Platform: ${platformName} | Period: ${resolvedPeriod}`,
        `• Total orders: ${summary.totalOrders} (${summary.completedOrders} delivered, ${summary.returnedOrders} returned)`,
        `• Delivered GMV: ${formatVnd(summary.totalGmv, locale)}${returnedGmvSuffix}`,
        `• Net wallet payout: ${formatVnd(summary.totalNetPayout, locale)} (${payoutPct}% GMV)`,
        `• Platform + Affiliate fees: ${formatVnd(feeTotalWithAff, locale)} (${feePct}% GMV)`,
        `• Real net profit: ${formatVnd(summary.totalNetProfit, locale)} (Net margin ${netMarginPct}%)`,
        `• Red flag alerts: ${summary.flaggedOrdersCount} orders — Est. discrepancy ${formatVnd(summary.potentialLeakAmount, locale)}`,
      ]
    : [
        `📊 BÁO CÁO ĐỐI SOÁT SOISÀN — ${title.trim() || "Phiên đối soát"}`,
        `• Sàn: ${platformName} | Kỳ: ${resolvedPeriod}`,
        `• Tổng đơn: ${summary.totalOrders} đơn (${summary.completedOrders} thành công, ${summary.returnedOrders} hoàn)`,
        `• Doanh thu bán thành công (GMV): ${formatVnd(summary.totalGmv, locale)}${returnedGmvSuffix}`,
        `• Thực nhận về ví: ${formatVnd(summary.totalNetPayout, locale)} (${payoutPct}% GMV)`,
        `• Phí sàn + Affiliate: ${formatVnd(feeTotalWithAff, locale)} (${feePct}% GMV)`,
        `• Lợi nhuận ròng: ${formatVnd(summary.totalNetProfit, locale)} (Biên ròng ${netMarginPct}%)`,
        `• Cảnh báo cờ đỏ: ${summary.flaggedOrdersCount} đơn — Thất thoát ước tính ${formatVnd(summary.potentialLeakAmount, locale)}`,
      ];

  if (unsettledResult && unsettledResult.overdueHeldCount > 0) {
    lines.push(
      isEn
        ? `• Unsettled orders held >15 days: ${unsettledResult.overdueHeldCount} orders (${formatVnd(unsettledResult.overdueHeldAmount, locale)})`
        : `• Đơn giam tiền >15 ngày: ${unsettledResult.overdueHeldCount} đơn (${formatVnd(unsettledResult.overdueHeldAmount, locale)})`
    );
  }

  const losingSkus = [...skuSummaries]
    .filter((s) => s.totalNetProfit < 0)
    .sort((a, b) => a.totalNetProfit - b.totalNetProfit)
    .slice(0, 3);

  if (losingSkus.length > 0) {
    lines.push(isEn ? "• Top losing SKUs:" : "• Top SKU đang lỗ nặng:");
    for (const sku of losingSkus) {
      lines.push(
        isEn
          ? `  - ${sku.skuCode}: ${formatVnd(sku.totalNetProfit, locale)} (${sku.orderCount} orders)`
          : `  - ${sku.skuCode}: ${formatVnd(sku.totalNetProfit, locale)} (${sku.orderCount} đơn)`
      );
    }
  }

  return lines.join("\n");
}

export interface SessionComparisonMetric {
  id:
    | "gmv"
    | "netPayout"
    | "feeRatioPct"
    | "netProfit"
    | "flaggedOrders"
    | "leakAmount";
  label: string;
  valueA: number;
  valueB: number;
  delta: number;
  pctChange: number | null;
  unit: "vnd" | "pct" | "count";
  isImprovement: boolean | null;
}

export interface SessionComparisonResult {
  sessionA: AuditSessionRecord;
  sessionB: AuditSessionRecord;
  metrics: SessionComparisonMetric[];
}

function calcFeeRatioPct(session: AuditSessionRecord): number {
  if (session.totalGmv <= 0) return 0;
  return ((session.totalFees + session.totalAffiliateFee) / session.totalGmv) * 100;
}

function buildComparisonMetric(
  id: SessionComparisonMetric["id"],
  label: string,
  valueA: number,
  valueB: number,
  unit: SessionComparisonMetric["unit"],
  higherIsBetter: boolean
): SessionComparisonMetric {
  const delta = valueB - valueA;
  const pctChange =
    unit === "pct"
      ? delta
      : valueA !== 0
        ? (delta / Math.abs(valueA)) * 100
        : null;

  let isImprovement: boolean | null = null;
  if (Math.abs(delta) > 0.0001) {
    isImprovement = higherIsBetter ? delta > 0 : delta < 0;
  }

  return {
    id,
    label,
    valueA,
    valueB,
    delta,
    pctChange,
    unit,
    isImprovement,
  };
}

/**
 * Compares Session A (baseline/older) -> Session B (target/newer).
 */
export function compareAuditSessions(
  sessionA: AuditSessionRecord,
  sessionB: AuditSessionRecord,
  locale: Locale = "vi"
): SessionComparisonResult {
  const isEn = locale === "en";
  const feePctA = calcFeeRatioPct(sessionA);
  const feePctB = calcFeeRatioPct(sessionB);

  return {
    sessionA,
    sessionB,
    metrics: [
      buildComparisonMetric(
        "gmv",
        isEn ? "Gross Merchandise Value (GMV)" : "Doanh thu gộp (GMV)",
        sessionA.totalGmv,
        sessionB.totalGmv,
        "vnd",
        true
      ),
      buildComparisonMetric(
        "netPayout",
        isEn ? "Net Wallet Payout" : "Thực nhận về ví",
        sessionA.totalNetPayout,
        sessionB.totalNetPayout,
        "vnd",
        true
      ),
      buildComparisonMetric(
        "feeRatioPct",
        isEn ? "Platform + Aff Fee / GMV" : "Tỷ lệ Phí + Aff / GMV",
        feePctA,
        feePctB,
        "pct",
        false
      ),
      buildComparisonMetric(
        "netProfit",
        isEn ? "Real Net Profit" : "Lợi nhuận ròng",
        sessionA.totalNetProfit,
        sessionB.totalNetProfit,
        "vnd",
        true
      ),
      buildComparisonMetric(
        "flaggedOrders",
        isEn ? "Red Flag Orders" : "Đơn cờ đỏ",
        sessionA.flaggedOrdersCount,
        sessionB.flaggedOrdersCount,
        "count",
        false
      ),
      buildComparisonMetric(
        "leakAmount",
        isEn ? "Detected Discrepancy / Loss" : "Thất thoát phát hiện",
        sessionA.potentialLeakAmount,
        sessionB.potentialLeakAmount,
        "vnd",
        false
      ),
    ],
  };
}

export function validateSessionRename(
  rawName: string,
  locale: Locale = "vi"
): { ok: true; value: string } | { ok: false; error: string } {
  const isEn = locale === "en";
  const trimmed = rawName.trim().replace(/\s+/g, " ");
  if (trimmed.length < 2) {
    return {
      ok: false,
      error: isEn
        ? "Session name must be at least 2 characters."
        : "Tên phiên đối soát cần ít nhất 2 ký tự.",
    };
  }
  if (trimmed.length > 120) {
    return {
      ok: false,
      error: isEn
        ? "Session name can be at most 120 characters."
        : "Tên phiên đối soát tối đa 120 ký tự.",
    };
  }
  return { ok: true, value: trimmed };
}
