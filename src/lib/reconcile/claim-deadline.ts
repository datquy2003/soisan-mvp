import type { TicketStatus } from "@/lib/db/types";
import type { FlagCode, ReconciledOrder } from "@/lib/reconcile/types";

export const DEFAULT_CLAIM_WINDOW_DAYS = 7;
export const CLAIM_WINDOW_OPTIONS = [7, 14] as const;
export type ClaimWindowDays = (typeof CLAIM_WINDOW_OPTIONS)[number];
export const CLAIM_URGENT_THRESHOLD_DAYS = 2;

const CLAIMABLE_FLAG_SET = new Set<string>([
  "PAYOUT_MISMATCH",
  "RETURN_FEE_LEAK",
  "SHIPPING_OVERCHARGE",
  "NEGATIVE_PAYOUT",
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type ClaimDeadlineTier = "urgent" | "soon" | "expired";

export interface ClaimDeadlineInfo {
  anchorDate: string;
  anchorSource: "settlementDate" | "completedDate" | "orderDate";
  anchorLabel: string;
  deadlineDate: string;
  windowDays: number;
  daysElapsed: number;
  daysRemaining: number;
  tier: ClaimDeadlineTier;
  shortLabel: string;
  isWithinWindow: boolean;
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in Vietnam timezone (UTC+7)
 * so early-morning checks (00:00-06:59 VN) never suffer UTC off-by-one drift.
 */
export function getVietnamTodayIso(now: Date = new Date()): string {
  const vnMs = now.getTime() + 7 * 60 * 60 * 1000;
  return new Date(vnMs).toISOString().slice(0, 10);
}

/**
 * Validates and normalizes an ISO date prefix (YYYY-MM-DD).
 */
export function normalizeIsoDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim().slice(0, 10);
  if (!ISO_DATE_RE.test(trimmed)) return null;
  const parsed = Date.parse(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed)) return null;
  // Reject overflowed impossible calendar dates like "2026-02-31" -> "2026-03-03"
  return new Date(parsed).toISOString().slice(0, 10) === trimmed
    ? trimmed
    : null;
}

/**
 * Adds deltaDays calendar days to an ISO date (YYYY-MM-DD).
 */
export function addCalendarDaysIso(dateIso: string, deltaDays: number): string {
  const baseMs = Date.parse(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(baseMs)) return dateIso;
  return new Date(baseMs + deltaDays * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Calendar day difference (toIso - fromIso) in integer days.
 */
export function diffCalendarDays(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(`${fromIso}T00:00:00Z`);
  const toMs = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return 0;
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

/**
 * Earliest anchor date (YYYY-MM-DD) that could still fall inside the claim deadline
 * window (includes a 1-day safety buffer so boundary dates are never missed).
 */
export function getClaimDeadlineCutoffIso(
  windowDays: number = DEFAULT_CLAIM_WINDOW_DAYS,
  todayIso: string = getVietnamTodayIso()
): string {
  const safeWindow = Math.max(1, Math.round(windowDays));
  return addCalendarDaysIso(todayIso, -(safeWindow + 1));
}

/**
 * Builds a PostgREST `.or(...)` predicate matching ONLY open flagged orders whose
 * effective deadline anchor date (settlement_date -> completed_date -> order_date)
 * is >= cutoffIso. Prevents downloading tens of thousands of expired historical rows.
 */
export function buildClaimDeadlinePostgrestOrFilter(params?: {
  windowDays?: number;
  todayIso?: string;
  includeCompletedDate?: boolean;
}): string {
  const cutoff = getClaimDeadlineCutoffIso(
    params?.windowDays ?? DEFAULT_CLAIM_WINDOW_DAYS,
    params?.todayIso ?? getVietnamTodayIso()
  );
  const includeCompleted = params?.includeCompletedDate ?? true;
  if (includeCompleted) {
    return `settlement_date.gte.${cutoff},and(settlement_date.is.null,completed_date.gte.${cutoff}),and(settlement_date.is.null,completed_date.is.null,order_date.gte.${cutoff})`;
  }
  return `settlement_date.gte.${cutoff},and(settlement_date.is.null,order_date.gte.${cutoff})`;
}

/**
 * Formats YYYY-MM-DD -> DD/MM/YYYY for Vietnamese UI display.
 */
export function formatIsoDateVi(dateIso: string): string {
  const normalized = normalizeIsoDate(dateIso);
  if (!normalized) return dateIso || "N/A";
  const [y, m, d] = normalized.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * True if an order has at least one dispute-worthy platform red flag
 * (excludes MISSING_COGS, NEGATIVE_PROFIT, HIGH_FEE_RATIO).
 */
export function hasClaimableRedFlag(
  flags: readonly { code: FlagCode | string }[] | null | undefined
): boolean {
  if (!Array.isArray(flags) || flags.length === 0) return false;
  return flags.some((f) => CLAIMABLE_FLAG_SET.has(f.code));
}

/**
 * Evaluates claim deadline status for a single flagged order.
 * Returns null if:
 * - The order has no claimable platform discrepancy flag
 * - The ticket is already handled (`submitted`, `refunded`, or `ignored`)
 * - No valid settlement/completed/order date exists
 */
export function evaluateClaimDeadline(params: {
  settlementDate?: string | null;
  completedDate?: string | null;
  orderDate?: string | null;
  flags: readonly { code: FlagCode | string }[];
  ticketStatus?: TicketStatus;
  windowDays?: number;
  todayIso?: string;
}): ClaimDeadlineInfo | null {
  const {
    settlementDate,
    completedDate,
    orderDate,
    flags,
    ticketStatus = "open",
    windowDays = DEFAULT_CLAIM_WINDOW_DAYS,
    todayIso = getVietnamTodayIso(),
  } = params;

  if (!hasClaimableRedFlag(flags)) return null;
  if (ticketStatus !== "open") return null;

  const sDate = normalizeIsoDate(settlementDate);
  const cDate = normalizeIsoDate(completedDate);
  const oDate = normalizeIsoDate(orderDate);

  let anchorDate: string | null = null;
  let anchorSource: ClaimDeadlineInfo["anchorSource"] = "settlementDate";
  let anchorLabel = "Ngày quyết toán";

  if (sDate) {
    anchorDate = sDate;
    anchorSource = "settlementDate";
    anchorLabel = "Ngày quyết toán";
  } else if (cDate) {
    anchorDate = cDate;
    anchorSource = "completedDate";
    anchorLabel = "Ngày hoàn thành";
  } else if (oDate) {
    anchorDate = oDate;
    anchorSource = "orderDate";
    anchorLabel = "Ngày đặt đơn";
  }

  if (!anchorDate) return null;

  const safeWindow = Math.max(1, Math.round(windowDays));
  const rawElapsed = diffCalendarDays(anchorDate, todayIso);
  const daysElapsed = Math.max(0, rawElapsed);
  const daysRemaining = safeWindow - daysElapsed;
  const deadlineDate = addCalendarDaysIso(anchorDate, safeWindow);

  let tier: ClaimDeadlineTier;
  let shortLabel: string;

  if (daysRemaining < 0) {
    tier = "expired";
    const overdue = Math.abs(daysRemaining);
    shortLabel =
      overdue > 30 ? "Quá hạn >30 ngày" : `Quá hạn ${overdue} ngày`;
  } else if (daysRemaining === 0) {
    tier = "urgent";
    shortLabel = "Hạn chót hôm nay";
  } else if (daysRemaining <= CLAIM_URGENT_THRESHOLD_DAYS) {
    tier = "urgent";
    shortLabel = `Còn ${daysRemaining} ngày`;
  } else {
    tier = "soon";
    shortLabel = `Còn ${daysRemaining} ngày`;
  }

  return {
    anchorDate,
    anchorSource,
    anchorLabel,
    deadlineDate,
    windowDays: safeWindow,
    daysElapsed,
    daysRemaining,
    tier,
    shortLabel,
    isWithinWindow: tier === "urgent" || tier === "soon",
  };
}

export interface ClaimDeadlineSummary {
  urgentOrders: ReconciledOrder[];
  soonOrders: ReconciledOrder[];
  activeDeadlineOrders: ReconciledOrder[];
  expiredOrders: ReconciledOrder[];
  urgentAmount: number;
  soonAmount: number;
  activeAmount: number;
  expiredAmount: number;
  nearestDaysRemaining: number | null;
  deadlineByOrderKey: Map<string, ClaimDeadlineInfo>;
}

export function getClaimOrderKey(
  order: Pick<ReconciledOrder, "orderId" | "skuCode">
): string {
  return `${order.orderId}::${order.skuCode}`;
}

/**
 * Single-pass O(N) deadline classification and urgency sort for Tab 3 (RedFlagsTab).
 */
export function summarizeClaimDeadlines(
  flaggedOrders: readonly ReconciledOrder[],
  options?: {
    ticketStatusByOrderId?: Record<string, TicketStatus>;
    windowDays?: number;
    todayIso?: string;
  }
): ClaimDeadlineSummary {
  const windowDays = options?.windowDays ?? DEFAULT_CLAIM_WINDOW_DAYS;
  const todayIso = options?.todayIso ?? getVietnamTodayIso();
  const ticketMap = options?.ticketStatusByOrderId;

  const urgentPairs: Array<{ order: ReconciledOrder; info: ClaimDeadlineInfo }> = [];
  const soonPairs: Array<{ order: ReconciledOrder; info: ClaimDeadlineInfo }> = [];
  const expiredOrders: ReconciledOrder[] = [];
  const deadlineByOrderKey = new Map<string, ClaimDeadlineInfo>();

  let urgentAmount = 0;
  let soonAmount = 0;
  let expiredAmount = 0;
  let nearestDaysRemaining: number | null = null;

  for (const order of flaggedOrders) {
    const ticketStatus: TicketStatus = ticketMap?.[order.orderId] ?? "open";
    const info = evaluateClaimDeadline({
      settlementDate: order.settlementDate,
      completedDate: order.completedDate,
      orderDate: order.orderDate,
      flags: order.flags,
      ticketStatus,
      windowDays,
      todayIso,
    });
    if (!info) continue;

    deadlineByOrderKey.set(getClaimOrderKey(order), info);
    const leak = Math.max(0, Number(order.estimatedLeakAmount) || 0);

    if (info.tier === "urgent") {
      urgentPairs.push({ order, info });
      urgentAmount += leak;
      if (
        nearestDaysRemaining === null ||
        info.daysRemaining < nearestDaysRemaining
      ) {
        nearestDaysRemaining = info.daysRemaining;
      }
    } else if (info.tier === "soon") {
      soonPairs.push({ order, info });
      soonAmount += leak;
      if (
        nearestDaysRemaining === null ||
        info.daysRemaining < nearestDaysRemaining
      ) {
        nearestDaysRemaining = info.daysRemaining;
      }
    } else {
      expiredOrders.push(order);
      expiredAmount += leak;
    }
  }

  const sortUrgency = (
    a: { order: ReconciledOrder; info: ClaimDeadlineInfo },
    b: { order: ReconciledOrder; info: ClaimDeadlineInfo }
  ) => {
    if (a.info.daysRemaining !== b.info.daysRemaining) {
      return a.info.daysRemaining - b.info.daysRemaining;
    }
    return b.order.estimatedLeakAmount - a.order.estimatedLeakAmount;
  };

  urgentPairs.sort(sortUrgency);
  soonPairs.sort(sortUrgency);

  const urgentOrders = urgentPairs.map((p) => p.order);
  const soonOrders = soonPairs.map((p) => p.order);
  const activeDeadlineOrders = [...urgentOrders, ...soonOrders];

  return {
    urgentOrders,
    soonOrders,
    activeDeadlineOrders,
    expiredOrders,
    urgentAmount,
    soonAmount,
    activeAmount: urgentAmount + soonAmount,
    expiredAmount,
    nearestDaysRemaining,
    deadlineByOrderKey,
  };
}

export interface DashboardDeadlineOrderRow {
  sessionId: string;
  orderId: string;
  orderDate?: string | null;
  completedDate?: string | null;
  settlementDate?: string | null;
  flags: readonly { code: string }[];
  estimatedLeakAmount: number;
  ticketStatus: TicketStatus;
}

export interface SessionClaimDeadlineAlert {
  sessionId: string;
  urgentCount: number;
  soonCount: number;
  activeCount: number;
  activeAmount: number;
  nearestDaysRemaining: number;
}

export interface DashboardClaimDeadlineAlerts {
  windowDays: number;
  totalUrgentCount: number;
  totalSoonCount: number;
  totalActiveCount: number;
  totalActiveAmount: number;
  nearestDaysRemaining: number | null;
  bySession: SessionClaimDeadlineAlert[];
  bySessionId: Record<string, SessionClaimDeadlineAlert>;
}

/**
 * Pure Dashboard aggregator: groups open claimable orders still inside the 7-day
 * claim window by session so users can jump directly to urgent sessions.
 */
export function summarizeDashboardClaimAlerts(
  rows: readonly DashboardDeadlineOrderRow[],
  options?: {
    windowDays?: number;
    todayIso?: string;
  }
): DashboardClaimDeadlineAlerts {
  const windowDays = options?.windowDays ?? DEFAULT_CLAIM_WINDOW_DAYS;
  const todayIso = options?.todayIso ?? getVietnamTodayIso();

  const map = new Map<string, SessionClaimDeadlineAlert>();
  let totalUrgentCount = 0;
  let totalSoonCount = 0;
  let totalActiveAmount = 0;
  let nearestDaysRemaining: number | null = null;

  for (const row of rows) {
    if (!row.sessionId) continue;
    const info = evaluateClaimDeadline({
      settlementDate: row.settlementDate,
      completedDate: row.completedDate,
      orderDate: row.orderDate,
      flags: row.flags,
      ticketStatus: row.ticketStatus,
      windowDays,
      todayIso,
    });
    if (!info || !info.isWithinWindow) continue;

    const leak = Math.max(0, Number(row.estimatedLeakAmount) || 0);
    const cur = map.get(row.sessionId) ?? {
      sessionId: row.sessionId,
      urgentCount: 0,
      soonCount: 0,
      activeCount: 0,
      activeAmount: 0,
      nearestDaysRemaining: info.daysRemaining,
    };

    if (info.tier === "urgent") {
      cur.urgentCount += 1;
      totalUrgentCount += 1;
    } else {
      cur.soonCount += 1;
      totalSoonCount += 1;
    }

    cur.activeCount += 1;
    cur.activeAmount += leak;
    if (info.daysRemaining < cur.nearestDaysRemaining) {
      cur.nearestDaysRemaining = info.daysRemaining;
    }
    map.set(row.sessionId, cur);

    totalActiveAmount += leak;
    if (
      nearestDaysRemaining === null ||
      info.daysRemaining < nearestDaysRemaining
    ) {
      nearestDaysRemaining = info.daysRemaining;
    }
  }

  const bySession = Array.from(map.values()).sort((a, b) => {
    if (a.nearestDaysRemaining !== b.nearestDaysRemaining) {
      return a.nearestDaysRemaining - b.nearestDaysRemaining;
    }
    return b.activeAmount - a.activeAmount;
  });

  const bySessionId: Record<string, SessionClaimDeadlineAlert> = {};
  for (const item of bySession) {
    bySessionId[item.sessionId] = item;
  }

  return {
    windowDays,
    totalUrgentCount,
    totalSoonCount,
    totalActiveCount: totalUrgentCount + totalSoonCount,
    totalActiveAmount,
    nearestDaysRemaining,
    bySession,
    bySessionId,
  };
}
