import type { AuditSessionRecord } from "@/lib/db/types";
import { formatVnd } from "@/lib/reconcile/engine";
import { formatDecimalVi } from "@/lib/reconcile/formatters";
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
}

export function buildZaloSummaryText(input: BuildZaloSummaryInput): string {
  const {
    title,
    platform,
    periodLabel,
    summary,
    skuSummaries = [],
    unsettledResult,
  } = input;

  const platformName = platform === "shopee" ? "Shopee VN" : "TikTok Shop VN";
  const resolvedPeriod =
    periodLabel?.trim() ||
    (summary.periodStart || summary.periodEnd
      ? `${summary.periodStart || "N/A"} → ${summary.periodEnd || "N/A"}`
      : "Chưa xác định");

  const payoutPct =
    summary.totalGmv > 0
      ? formatDecimalVi((summary.totalNetPayout / summary.totalGmv) * 100, 1)
      : "0,0";
  const feeTotalWithAff = summary.totalPlatformFees + summary.totalAffiliateFee;
  const feePct =
    summary.totalGmv > 0
      ? formatDecimalVi((feeTotalWithAff / summary.totalGmv) * 100, 1)
      : "0,0";
  const netMarginPct = formatDecimalVi(summary.netMargin * 100, 1);

  const returnedGmvSuffix =
    summary.returnedGmv > 0
      ? ` (+ ${formatVnd(summary.returnedGmv)} đơn hoàn)`
      : "";

  const lines: string[] = [
    `📊 BÁO CÁO ĐỐI SOÁT SOISÀN — ${title.trim() || "Phiên đối soát"}`,
    `• Sàn: ${platformName} | Kỳ: ${resolvedPeriod}`,
    `• Tổng đơn: ${summary.totalOrders} đơn (${summary.completedOrders} thành công, ${summary.returnedOrders} hoàn)`,
    `• Doanh thu bán thành công (GMV): ${formatVnd(summary.totalGmv)}${returnedGmvSuffix}`,
    `• Thực nhận về ví: ${formatVnd(summary.totalNetPayout)} (${payoutPct}% GMV)`,
    `• Phí sàn + Affiliate: ${formatVnd(feeTotalWithAff)} (${feePct}% GMV)`,
    `• Lợi nhuận ròng: ${formatVnd(summary.totalNetProfit)} (Biên ròng ${netMarginPct}%)`,
    `• Cảnh báo cờ đỏ: ${summary.flaggedOrdersCount} đơn — Thất thoát ước tính ${formatVnd(summary.potentialLeakAmount)}`,
  ];

  if (unsettledResult && unsettledResult.overdueHeldCount > 0) {
    lines.push(
      `• Đơn giam tiền >15 ngày: ${unsettledResult.overdueHeldCount} đơn (${formatVnd(unsettledResult.overdueHeldAmount)})`
    );
  }

  const losingSkus = [...skuSummaries]
    .filter((s) => s.totalNetProfit < 0)
    .sort((a, b) => a.totalNetProfit - b.totalNetProfit)
    .slice(0, 3);

  if (losingSkus.length > 0) {
    lines.push("• Top SKU đang lỗ nặng:");
    for (const sku of losingSkus) {
      lines.push(
        `  - ${sku.skuCode}: ${formatVnd(sku.totalNetProfit)} (${sku.orderCount} đơn)`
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
  sessionB: AuditSessionRecord
): SessionComparisonResult {
  const feePctA = calcFeeRatioPct(sessionA);
  const feePctB = calcFeeRatioPct(sessionB);

  return {
    sessionA,
    sessionB,
    metrics: [
      buildComparisonMetric(
        "gmv",
        "Doanh thu gộp (GMV)",
        sessionA.totalGmv,
        sessionB.totalGmv,
        "vnd",
        true
      ),
      buildComparisonMetric(
        "netPayout",
        "Thực nhận về ví",
        sessionA.totalNetPayout,
        sessionB.totalNetPayout,
        "vnd",
        true
      ),
      buildComparisonMetric(
        "feeRatioPct",
        "Tỷ lệ Phí + Aff / GMV",
        feePctA,
        feePctB,
        "pct",
        false
      ),
      buildComparisonMetric(
        "netProfit",
        "Lợi nhuận ròng",
        sessionA.totalNetProfit,
        sessionB.totalNetProfit,
        "vnd",
        true
      ),
      buildComparisonMetric(
        "flaggedOrders",
        "Đơn cờ đỏ",
        sessionA.flaggedOrdersCount,
        sessionB.flaggedOrdersCount,
        "count",
        false
      ),
      buildComparisonMetric(
        "leakAmount",
        "Thất thoát phát hiện",
        sessionA.potentialLeakAmount,
        sessionB.potentialLeakAmount,
        "vnd",
        false
      ),
    ],
  };
}

export function validateSessionRename(
  rawName: string
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = rawName.trim().replace(/\s+/g, " ");
  if (trimmed.length < 2) {
    return {
      ok: false,
      error: "Tên phiên đối soát cần ít nhất 2 ký tự.",
    };
  }
  if (trimmed.length > 120) {
    return {
      ok: false,
      error: "Tên phiên đối soát tối đa 120 ký tự.",
    };
  }
  return { ok: true, value: trimmed };
}
