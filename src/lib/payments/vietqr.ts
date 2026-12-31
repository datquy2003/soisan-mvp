import type {
  BillingCycleMonths,
  PaidPlanCode,
  PlanTier,
} from "@/lib/db/types";

export const BILLING_CYCLES: readonly BillingCycleMonths[] = [1, 3, 6, 12];

export const MULTI_MONTH_DISCOUNT_PCT: Record<BillingCycleMonths, number> = {
  1: 0, // 1 month gets 40% ONLY on first-ever registration; 0% thereafter
  3: 15, // Always -15% off base
  6: 20, // Always -20% off base
  12: 25, // Always -25% off base
};

export const FIRST_TIME_ONE_MONTH_DISCOUNT_PCT = 40;
export const EXPIRY_WARNING_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours (1 day)
export const EARLY_RENEWAL_BONUS_DAYS = 3; // +3 free days when renewing within 24h warning window
export const MIN_VIETQR_TRANSFER_VND = 2000; // Minimum payable bank transfer amount after prorated credit

export interface PlanDefinition {
  code: PlanTier;
  rank: number;
  name: string;
  /** Giá gốc 1 tháng (VNĐ) */
  priceVnd: number;
  monthlyOrderLimit: number;
  maxShops: number;
  maxSavedSessions: number;
  /** Số file tối đa trong 1 lượt gộp nhiều file của CÙNG 1 gian hàng */
  maxMergeFiles: number;
  /** Số file tối đa trong 1 lượt chạy hàng loạt nhiều shop (Batch) */
  maxBatchFiles: number;
  canSaveShopSkuCogs: boolean;
  canSaveShopColumnMap: boolean;
  canComparePeriods: boolean;
  canTrackTicketStatus: boolean;
  canUseExtendedClaimWindow: boolean;
  canExportAccountantExcel: boolean;
  canConsolidatedExport: boolean;
  canWhiteLabelExport: boolean;
  tagline: string;
  features: string[];
  highlighted?: boolean;
}

export const PLANS: Record<PlanTier, PlanDefinition> = {
  free: {
    code: "free",
    rank: 0,
    name: "Miễn phí (Free)",
    priceVnd: 0,
    monthlyOrderLimit: 50,
    maxShops: 1,
    maxSavedSessions: 2,
    maxMergeFiles: 1,
    maxBatchFiles: 1,
    canSaveShopSkuCogs: false,
    canSaveShopColumnMap: false,
    canComparePeriods: false,
    canTrackTicketStatus: false,
    canUseExtendedClaimWindow: false,
    canExportAccountantExcel: false,
    canConsolidatedExport: false,
    canWhiteLabelExport: false,
    tagline: "Trải nghiệm soi lỗi nhanh cho shop mới bắt đầu",
    features: [
      "Đối soát tối đa 50 đơn/lần & bắt trọn 7 luật Cờ Đỏ thất thoát",
      "Bắt đơn giao xong bị giam tiền quá 15 ngày & soi Chờ quyết toán",
      "Đua hạn khiếu nại 7 ngày & copy mẫu Ticket gửi sàn 1 chạm",
      "Bóc tách hóa đơn từng đơn & tách riêng Thuế sàn khấu trừ hộ (NĐ 117)",
      "Máy tính Điểm hòa vốn & định giá bán tránh bán lỗ ngầm",
      "Quản lý 1 gian hàng, lưu 2 kỳ • 100% xử lý trên trình duyệt, không lưu file gốc",
    ],
  },
  pro: {
    code: "pro",
    rank: 1,
    name: "Chủ Shop (Pro)",
    priceVnd: 79000,
    monthlyOrderLimit: 999999,
    maxShops: 5,
    maxSavedSessions: 999999,
    maxMergeFiles: 12,
    maxBatchFiles: 5,
    canSaveShopSkuCogs: true,
    canSaveShopColumnMap: true,
    canComparePeriods: true,
    canTrackTicketStatus: true,
    canUseExtendedClaimWindow: true,
    canExportAccountantExcel: true,
    canConsolidatedExport: false,
    canWhiteLabelExport: false,
    tagline: "Dành cho chủ shop Shopee & TikTok Shop bán đều hàng tháng",
    highlighted: true,
    features: [
      "Không giới hạn số đơn & lưu trữ không giới hạn kỳ lịch sử Cloud",
      "Bắt đơn giao xong bị giam tiền quá 15 ngày (không giới hạn đơn)",
      "Đua hạn khiếu nại 7/14 ngày + tải Excel gom khiếu nại hàng loạt",
      "Quản lý tối đa 5 gian hàng độc lập (Shopee + TikTok Shop)",
      "Gộp tối đa 12 file/lượt (cùng 1 shop) & chạy hàng loạt 5 shop cùng lúc",
      "Lưu riêng Bảng giá vốn SKU & mẫu ánh xạ cột Excel cho từng shop",
      "So sánh hiệu quả 2 kỳ A ↔ B & theo dõi ROI tiền đòi về từ sàn",
      "Theo dõi tiến độ Ticket hoàn tiền (Đã gửi / Đã hoàn) theo từng đơn",
      "Xuất Excel 4 Sheet & sổ kế toán 21 cột chuẩn gửi Kế toán",
    ],
  },
  agency: {
    code: "agency",
    rank: 2,
    name: "Kế toán / Agency",
    priceVnd: 199000,
    monthlyOrderLimit: 999999,
    maxShops: 15,
    maxSavedSessions: 999999,
    maxMergeFiles: 12,
    maxBatchFiles: 15,
    canSaveShopSkuCogs: true,
    canSaveShopColumnMap: true,
    canComparePeriods: true,
    canTrackTicketStatus: true,
    canUseExtendedClaimWindow: true,
    canExportAccountantExcel: true,
    canConsolidatedExport: true,
    canWhiteLabelExport: true,
    tagline: "Dành cho kế toán dịch vụ TMĐT & đội vận hành nhiều gian hàng",
    features: [
      "Toàn bộ quyền lợi gói Pro không giới hạn đơn & lịch sử Cloud",
      "Bắt đơn giao xong bị giam tiền quá 15 ngày cho mọi gian hàng",
      "Đua hạn khiếu nại 7/14 ngày cảnh báo tập trung đa gian hàng",
      "Quản lý tối đa 15 gian hàng độc lập cho nhiều khách hàng / thương hiệu",
      "Gộp tối đa 12 file/lượt (cùng 1 shop) & chạy hàng loạt tối đa 15 shop cùng lúc",
      "Lưu tách biệt Bảng giá vốn SKU & mẫu ánh xạ cột riêng cho cả 15 shop",
      "Độc quyền: Xuất Báo cáo Excel Gộp 3 Sheet (chọn theo nhóm shop / tháng)",
      "Độc quyền: White-label in tên công ty / dịch vụ kế toán lên file Excel gửi khách",
    ],
  },
};

export interface ActiveProSegment {
  paidAmountVnd: number;
  startsAt: string | null | undefined;
  expiresAt: string | null | undefined;
}

export interface ActiveProProrationContext {
  currentTier: PlanTier;
  paidAmountVnd: number;
  startsAt: string | null | undefined;
  expiresAt: string | null | undefined;
  /** Optional multi-segment list when user stacked multiple active Pro renewals before upgrading to Agency */
  activeProSegments?: ActiveProSegment[];
  now?: Date | string | number;
}

function resolveTimestampMs(value: Date | string | number | undefined): number {
  if (value === undefined) return Date.now();
  const ms =
    value instanceof Date
      ? value.getTime()
      : typeof value === "number"
        ? value
        : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : Date.now();
}

export interface CyclePriceQuote {
  planCode: PaidPlanCode;
  billingMonths: BillingCycleMonths;
  baseMonthlyVnd: number;
  originalTotalVnd: number;
  discountPct: number;
  discountAmountVnd: number;
  subtotalAfterDiscountVnd: number;
  /** Tổng giá trị gói Pro chưa dùng hết trước khi áp trần chu kỳ đích */
  rawProUnusedCreditVnd: number;
  /** Số tiền thừa gói Pro còn lại thực tế được bù trừ khi nâng cấp lên Agency */
  proratedCreditVnd: number;
  /** Phần tiền thừa gói Pro bị mất nếu chọn chu kỳ Agency ngắn hơn số dư Pro còn lại */
  unappliedProCreditVnd: number;
  finalTotalVnd: number;
  effectiveMonthlyVnd: number;
  isFirstMonthPromo: boolean;
  promoLabel: string | null;
}

function computeSingleProSegmentCreditVnd(
  seg: ActiveProSegment,
  nowMs: number
): number {
  if (seg.paidAmountVnd <= 0 || !seg.startsAt || !seg.expiresAt) return 0;

  const startMs = new Date(seg.startsAt).getTime();
  const endMs = new Date(seg.expiresAt).getTime();

  if (
    Number.isNaN(startMs) ||
    Number.isNaN(endMs) ||
    endMs <= startMs ||
    endMs <= nowMs
  ) {
    return 0;
  }

  // If nowMs < startMs (stacked future renewal period), ratio clamps cleanly to 1.0 (100% credit)
  const ratio = Math.min(1, Math.max(0, (endMs - nowMs) / (endMs - startMs)));
  return Math.floor(seg.paidAmountVnd * ratio);
}

/**
 * Calculates unused cash value of active paid Pro subscription(s) when upgrading mid-cycle to Agency.
 * Strictly bounded to [0, paidAmountVnd] per segment and supports stacked Pro renewals accurately.
 */
export function computeProUnusedCreditVnd(
  ctx?: ActiveProProrationContext | null
): number {
  if (!ctx || ctx.currentTier !== "pro") {
    return 0;
  }

  const nowMs = resolveTimestampMs(ctx.now);
  if (ctx.activeProSegments && ctx.activeProSegments.length > 0) {
    let total = 0;
    for (const seg of ctx.activeProSegments) {
      total += computeSingleProSegmentCreditVnd(seg, nowMs);
    }
    return total;
  }

  return computeSingleProSegmentCreditVnd(
    {
      paidAmountVnd: ctx.paidAmountVnd,
      startsAt: ctx.startsAt,
      expiresAt: ctx.expiresAt,
    },
    nowMs
  );
}

/**
 * Deterministic pricing calculator for 1 / 3 / 6 / 12 month cycles + optional Pro->Agency Prorated Credit:
 * - 1 month: -40% ONLY if eligibleForFirstMonthPromo === true; otherwise 0% (base price).
 * - 3 / 6 / 12 months: ALWAYS -15% / -20% / -25% off base price unlimited times!
 * - Discounted subtotals are floored cleanly to the nearest 1.000₫ (integer math, zero float drift)
 *   so VietQR bank transfer amounts stay crisp (e.g. Pro 79k -> 47k, Agency 199k -> 119k).
 * - Upgrade Pro -> Agency mid-cycle: deducts unused paid Pro value (keeping payable >= 2.000đ for VietQR).
 */
export function calculateCyclePrice(
  planCode: PaidPlanCode,
  billingMonths: BillingCycleMonths,
  eligibleForFirstMonthPromo: boolean,
  prorationCtx?: ActiveProProrationContext | null
): CyclePriceQuote {
  const baseMonthlyVnd = PLANS[planCode].priceVnd;
  const originalTotalVnd = baseMonthlyVnd * billingMonths;

  let discountPct = 0;
  let isFirstMonthPromo = false;
  let promoLabel: string | null = null;

  if (billingMonths === 1) {
    if (eligibleForFirstMonthPromo) {
      discountPct = FIRST_TIME_ONE_MONTH_DISCOUNT_PCT;
      isFirstMonthPromo = true;
      promoLabel = `Sale -${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% lần đăng ký đầu tiên`;
    }
  } else {
    discountPct = MULTI_MONTH_DISCOUNT_PCT[billingMonths];
    isFirstMonthPromo = false;
    promoLabel = `Tiết kiệm ${discountPct}% gói ${billingMonths} tháng`;
  }

  // Floor discounted totals cleanly to 1.000₫ using pure integer arithmetic (zero IEEE-754 drift)
  const subtotalAfterDiscountVnd =
    discountPct > 0
      ? Math.floor((originalTotalVnd * (100 - discountPct)) / 100_000) * 1000
      : originalTotalVnd;
  const discountAmountVnd = originalTotalVnd - subtotalAfterDiscountVnd;

  // Apply Pro -> Agency prorated credit ONLY when upgrading to Agency
  let rawProUnusedCreditVnd = 0;
  let proratedCreditVnd = 0;
  if (planCode === "agency" && prorationCtx) {
    rawProUnusedCreditVnd = computeProUnusedCreditVnd(prorationCtx);
    const maxDeductible = Math.max(
      0,
      subtotalAfterDiscountVnd - MIN_VIETQR_TRANSFER_VND
    );
    proratedCreditVnd = Math.min(rawProUnusedCreditVnd, maxDeductible);
  }
  const unappliedProCreditVnd = Math.max(
    0,
    rawProUnusedCreditVnd - proratedCreditVnd
  );

  const finalTotalVnd = subtotalAfterDiscountVnd - proratedCreditVnd;
  const effectiveMonthlyVnd = Math.round(finalTotalVnd / billingMonths);

  return {
    planCode,
    billingMonths,
    baseMonthlyVnd,
    originalTotalVnd,
    discountPct,
    discountAmountVnd,
    subtotalAfterDiscountVnd,
    rawProUnusedCreditVnd,
    proratedCreditVnd,
    unappliedProCreditVnd,
    finalTotalVnd,
    effectiveMonthlyVnd,
    isFirstMonthPromo,
    promoLabel,
  };
}

/**
 * Finds the smallest Agency billing cycle (1/3/6/12m) that absorbs 100% of the user's
 * remaining Pro credit without forfeiting any prepaid value (or null if none forfeits).
 */
export function findRecommendedAgencyUpgradeCycle(
  prorationCtx: ActiveProProrationContext | null | undefined,
  eligibleForFirstMonthPromo: boolean
): BillingCycleMonths | null {
  if (!prorationCtx) return null;
  for (const months of BILLING_CYCLES) {
    const q = calculateCyclePrice(
      "agency",
      months,
      eligibleForFirstMonthPromo,
      prorationCtx
    );
    if (q.unappliedProCreditVnd === 0) {
      return months;
    }
  }
  return 12;
}

/**
 * Adds exact calendar months while preserving exact UTC hours, minutes, seconds, and ms
 * (clamping end-of-month safely, e.g. Jan 31 + 1 month -> Feb 28/29 at exact same HH:mm:ss).
 */
export function addExactMonths(anchor: Date, months: number): Date {
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth();
  const d = anchor.getUTCDate();
  const hh = anchor.getUTCHours();
  const mm = anchor.getUTCMinutes();
  const ss = anchor.getUTCSeconds();
  const ms = anchor.getUTCMilliseconds();

  const targetMonthIndex = m + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;

  const maxDayInTargetMonth = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(d, maxDayInTargetMonth);

  return new Date(
    Date.UTC(targetYear, normalizedMonth, clampedDay, hh, mm, ss, ms)
  );
}

export function addExactDays(anchor: Date, days: number): Date {
  return new Date(anchor.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * Computes exact registration & expiration timestamps:
 * 1. Renewal Stacking: If renewing the SAME active tier before expiration, stacks new months onto currentExpiresAt.
 * 2. Early-Renewal +3 Days Bonus: If the user is currently on an active paid plan inside the <= 24h warning window
 *    and renews/upgrades before expiration, awards +3 bonus days automatically!
 */
export function computeSubscriptionWindow(params: {
  now: Date;
  currentTier: PlanTier | null | undefined;
  currentStartedAt: string | null | undefined;
  currentExpiresAt: string | null | undefined;
  incomingTier: PaidPlanCode;
  billingMonths: BillingCycleMonths;
}): {
  startsAt: Date;
  endsAt: Date;
  stackedRenewal: boolean;
  bonusDaysAdded: number;
} {
  const {
    now,
    currentTier,
    currentStartedAt,
    currentExpiresAt,
    incomingTier,
    billingMonths,
  } = params;

  const existingEnd = currentExpiresAt ? new Date(currentExpiresAt) : null;
  const existingStart = currentStartedAt ? new Date(currentStartedAt) : null;
  const msRemaining =
    existingEnd && !Number.isNaN(existingEnd.getTime())
      ? existingEnd.getTime() - now.getTime()
      : -1;

  const isCurrentlyActivePaid =
    (currentTier === "pro" || currentTier === "agency") && msRemaining > 0;

  // Never shorten an active higher-tier plan (e.g. active Agency receiving a stale Pro invoice)
  if (
    isCurrentlyActivePaid &&
    existingEnd &&
    currentTier &&
    PLANS[currentTier].rank > PLANS[incomingTier].rank
  ) {
    return {
      startsAt:
        existingStart && !Number.isNaN(existingStart.getTime())
          ? existingStart
          : now,
      endsAt: existingEnd,
      stackedRenewal: false,
      bonusDaysAdded: 0,
    };
  }

  // Qualifies for +3 free days ONLY if renewing/upgrading within (0, 24h] pre-expiry window!
  const qualifiesForEarlyBonus =
    isCurrentlyActivePaid && msRemaining <= EXPIRY_WARNING_THRESHOLD_MS;
  const bonusDaysAdded = qualifiesForEarlyBonus ? EARLY_RENEWAL_BONUS_DAYS : 0;

  if (isCurrentlyActivePaid && currentTier === incomingTier && existingEnd) {
    const baseEnd = addExactMonths(existingEnd, billingMonths);
    const finalEnd =
      bonusDaysAdded > 0 ? addExactDays(baseEnd, bonusDaysAdded) : baseEnd;
    return {
      startsAt:
        existingStart && !Number.isNaN(existingStart.getTime())
          ? existingStart
          : now,
      endsAt: finalEnd,
      stackedRenewal: true,
      bonusDaysAdded,
    };
  }

  const baseEnd = addExactMonths(now, billingMonths);
  const finalEnd =
    bonusDaysAdded > 0 ? addExactDays(baseEnd, bonusDaysAdded) : baseEnd;

  return {
    startsAt: now,
    endsAt: finalEnd,
    stackedRenewal: false,
    bonusDaysAdded,
  };
}

export type PlanLifecycleState =
  | "free"
  | "unlimited"
  | "active"
  | "expiring_soon"
  | "expired";

export interface PlanExpiryEvaluation {
  state: PlanLifecycleState;
  effectiveTier: PlanTier;
  msRemaining: number | null;
  shouldShow24hWarning: boolean;
  isExpired: boolean;
}

export function evaluatePlanExpiry(params: {
  planTier: PlanTier | null | undefined;
  role: "user" | "superadmin" | null | undefined;
  planExpiresAt: string | null | undefined;
  now?: Date | string | number;
}): PlanExpiryEvaluation {
  const nowMs = resolveTimestampMs(params.now);
  const rawTier = params.planTier ?? "free";

  if (params.role === "superadmin") {
    return {
      state: "unlimited",
      effectiveTier: rawTier === "free" ? "agency" : rawTier,
      msRemaining: null,
      shouldShow24hWarning: false,
      isExpired: false,
    };
  }

  if (rawTier === "free") {
    return {
      state: "free",
      effectiveTier: "free",
      msRemaining: null,
      shouldShow24hWarning: false,
      isExpired: false,
    };
  }

  if (!params.planExpiresAt) {
    return {
      state: "active",
      effectiveTier: rawTier,
      msRemaining: null,
      shouldShow24hWarning: false,
      isExpired: false,
    };
  }

  const expiresMs = new Date(params.planExpiresAt).getTime();
  if (Number.isNaN(expiresMs)) {
    return {
      state: "active",
      effectiveTier: rawTier,
      msRemaining: null,
      shouldShow24hWarning: false,
      isExpired: false,
    };
  }

  const msRemaining = expiresMs - nowMs;

  if (msRemaining <= 0) {
    return {
      state: "expired",
      effectiveTier: "free",
      msRemaining,
      shouldShow24hWarning: false,
      isExpired: true,
    };
  }

  if (msRemaining <= EXPIRY_WARNING_THRESHOLD_MS) {
    return {
      state: "expiring_soon",
      effectiveTier: rawTier,
      msRemaining,
      shouldShow24hWarning: true,
      isExpired: false,
    };
  }

  return {
    state: "active",
    effectiveTier: rawTier,
    msRemaining,
    shouldShow24hWarning: false,
    isExpired: false,
  };
}

export function formatExactDateTimeVn(iso: string | null | undefined): string {
  if (!iso) return "Không giới hạn";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "N/A";
  return d.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  });
}

export function formatRemainingDurationVn(ms: number): string {
  if (ms <= 0) return "Đã hết hạn";
  if (ms < 60_000) {
    return `${Math.max(1, Math.ceil(ms / 1_000))} giây`;
  }
  const totalMinutes = Math.floor(ms / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `${days} ngày ${hours} giờ`;
  }
  if (hours > 0) {
    return `${hours} giờ ${minutes} phút`;
  }
  return `${Math.max(1, minutes)} phút`;
}

/**
 * Infers the human-readable billing cycle duration (e.g. "12 tháng", "24 tháng",
 * "24 tháng + 3 ngày", "12 giờ (QA)") from exact planStartedAt & planExpiresAt timestamps
 * so Pricing, Dashboard, Profile, and Admin UIs always display stacked totals & bonus days accurately.
 */
export function inferPlanCycleInfo(
  startedAt: string | null | undefined,
  expiresAt: string | null | undefined
): { months: number | null; extraDays?: number; label: string } {
  if (!expiresAt) {
    return { months: null, label: "Không thời hạn" };
  }
  const end = new Date(expiresAt);
  if (Number.isNaN(end.getTime())) {
    return { months: null, label: "Không xác định" };
  }
  if (!startedAt) {
    return { months: null, label: "Có thời hạn" };
  }
  const start = new Date(startedAt);
  if (Number.isNaN(start.getTime())) {
    return { months: null, label: "Có thời hạn" };
  }

  const diffMs = end.getTime() - start.getTime();
  if (diffMs <= 0) {
    return { months: null, label: "Đã hết hạn" };
  }

  // Short QA windows (< 48 hours, including sub-minute 10s live countdowns)
  if (diffMs < 60_000) {
    return {
      months: null,
      label: `${Math.max(1, Math.round(diffMs / 1_000))} giây (QA)`,
    };
  }
  const diffMinutes = Math.round(diffMs / 60_000);
  if (diffMinutes < 90) {
    return { months: null, label: `${Math.max(1, diffMinutes)} phút (QA)` };
  }
  const diffHours = Math.round(diffMs / 3_600_000);
  if (diffHours < 48) {
    return { months: null, label: `${diffHours} giờ (QA)` };
  }

  const rawApproxMonths =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth()) +
    (end.getUTCDate() - start.getUTCDate()) / 30;
  const roundedMonths = Math.round(rawApproxMonths);

  // 1. Exact calendar-month match (supports stacked cycles up to 120 months / 10 years,
  //    absorbing negative Feb 28/29 month-end clamping up to -3 days without swallowing +3d bonuses!)
  if (roundedMonths >= 1 && roundedMonths <= 120) {
    const exactTarget = addExactMonths(start, roundedMonths);
    const signedDeltaDays =
      (end.getTime() - exactTarget.getTime()) / 86_400_000;
    if (signedDeltaDays >= -3.1 && signedDeltaDays <= 2.1) {
      return {
        months: roundedMonths,
        extraDays: 0,
        label: `${roundedMonths} tháng`,
      };
    }
  }

  // 2. Stacked calendar months + explicit early-renewal bonus days (e.g. "24 tháng + 3 ngày")
  let baseMonths = Math.max(1, Math.min(120, Math.floor(rawApproxMonths)));
  while (
    baseMonths > 1 &&
    addExactMonths(start, baseMonths).getTime() > end.getTime()
  ) {
    baseMonths -= 1;
  }
  while (
    baseMonths < 120 &&
    addExactMonths(start, baseMonths + 1).getTime() <= end.getTime()
  ) {
    baseMonths += 1;
  }
  const baseTarget = addExactMonths(start, baseMonths);
  const extraDays = Math.round(
    (end.getTime() - baseTarget.getTime()) / 86_400_000
  );
  if (extraDays === 0) {
    return { months: baseMonths, extraDays: 0, label: `${baseMonths} tháng` };
  }
  if (extraDays >= 1 && extraDays <= 27) {
    return {
      months: baseMonths,
      extraDays,
      label: `${baseMonths} tháng + ${extraDays} ngày`,
    };
  }

  const totalDays = Math.max(1, Math.round(diffMs / 86_400_000));
  return { months: null, label: `${totalDays} ngày` };
}

/**
 * Computes safe initial pricing UI hydration state to eliminate any 1-2s F5 flash
 * of fake "-40% Sale (47.000đ)" on paid or Admin-granted accounts.
 */
export function resolveInitialPricingHydration(params: {
  cachedProfile: {
    planTier: PlanTier;
    hasUsedFirstMonthPromo: boolean;
  } | null;
  cachedBillingCtx: {
    eligibleForFirstMonthPromo: boolean;
    prorationCtx: ActiveProProrationContext | null;
  } | null;
  isConfirmedGuest?: boolean;
}): {
  billingReady: boolean;
  eligibleForFirstMonthPromo: boolean;
  prorationCtx: ActiveProProrationContext | null;
} {
  const { cachedProfile, cachedBillingCtx, isConfirmedGuest = false } = params;

  if (cachedBillingCtx) {
    // Cross-check against profile so paid/admin-granted users never flash promo
    const profileBlocksPromo = Boolean(
      cachedProfile &&
        (cachedProfile.hasUsedFirstMonthPromo ||
          cachedProfile.planTier !== "free")
    );
    return {
      billingReady: true,
      eligibleForFirstMonthPromo:
        cachedBillingCtx.eligibleForFirstMonthPromo && !profileBlocksPromo,
      prorationCtx: cachedBillingCtx.prorationCtx,
    };
  }

  // Confirmed guest (zero auth cookies on SSR): render full pricing cards immediately
  // with zero skeleton flicker while keeping cold-F5 protection intact for logged-in users!
  if (isConfirmedGuest && !cachedProfile) {
    return {
      billingReady: true,
      eligibleForFirstMonthPromo: true,
      prorationCtx: null,
    };
  }

  // Cold reload (F5) or first navigation to /pricing for logged-in users: hold price cards
  // in skeleton until authoritative server billing context returns!
  return {
    billingReady: false,
    eligibleForFirstMonthPromo: false,
    prorationCtx: null,
  };
}

export type AdminAccountStatusKey = "banned" | "unverified" | "active";

export function deriveAdminAccountStatus(params: {
  isBanned: boolean;
  isEmailVerified: boolean;
}): {
  key: AdminAccountStatusKey;
  label: string;
  badgeClass: string;
} {
  if (params.isBanned) {
    return {
      key: "banned",
      label: "ĐÃ KHÓA (BANNED)",
      badgeClass: "bg-rose-100 text-rose-700",
    };
  }
  if (!params.isEmailVerified) {
    return {
      key: "unverified",
      label: "Chưa xác minh",
      badgeClass: "border border-amber-200 bg-amber-100 text-amber-800",
    };
  }
  return {
    key: "active",
    label: "Hoạt động",
    badgeClass: "bg-emerald-50 text-emerald-700",
  };
}

export function canAccessPlanFeature(
  planTier: PlanTier | undefined | null,
  role: "user" | "superadmin" | undefined | null,
  feature:
    | "canSaveShopSkuCogs"
    | "canSaveShopColumnMap"
    | "canComparePeriods"
    | "canTrackTicketStatus"
    | "canUseExtendedClaimWindow"
    | "canExportAccountantExcel"
    | "canConsolidatedExport"
    | "canWhiteLabelExport"
): boolean {
  if (role === "superadmin") return true;
  const tier = planTier ?? "free";
  return PLANS[tier][feature];
}

export interface MultiFileLimits {
  maxMergeFiles: number;
  maxBatchFiles: number;
  canMultiFile: boolean;
}

export function getMultiFileLimits(
  planTier: PlanTier | undefined | null,
  role: "user" | "superadmin" | undefined | null
): MultiFileLimits {
  if (role === "superadmin") {
    return {
      maxMergeFiles: PLANS.agency.maxMergeFiles,
      maxBatchFiles: PLANS.agency.maxBatchFiles,
      canMultiFile: true,
    };
  }
  const tier = planTier ?? "free";
  const spec = PLANS[tier];
  return {
    maxMergeFiles: spec.maxMergeFiles,
    maxBatchFiles: spec.maxBatchFiles,
    canMultiFile: spec.maxMergeFiles > 1 || spec.maxBatchFiles > 1,
  };
}

export function shouldUpgradePlanTier(
  currentTier: PlanTier | undefined | null,
  incomingTier: PaidPlanCode
): boolean {
  const curRank = PLANS[currentTier ?? "free"].rank;
  const nextRank = PLANS[incomingTier].rank;
  return nextRank >= curRank;
}

export function generatePaymentRef(planCode: PaidPlanCode): string {
  const prefix = planCode === "agency" ? "SOISANAG" : "SOISANPRO";
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 chars (exact power of 2 -> zero modulo bias)
  const randomBytes = new Uint8Array(6);
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    globalThis.crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i++) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = "";
  for (let i = 0; i < randomBytes.length; i++) {
    suffix += chars[randomBytes[i] & 31];
  }
  return `${prefix}${suffix}`;
}

/**
 * Verifies an incoming SePay webhook `accountNumber` matches the configured merchant bank account.
 * Ignores comparison safely if no real merchant account is configured (or payload omits accountNumber).
 */
export function matchesConfiguredBankAccount(
  incomingAccountNo: string | null | undefined,
  configuredAccountNo: string | null | undefined
): boolean {
  const cleanCfg = (configuredAccountNo ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (!cleanCfg || cleanCfg === "0123456789") return true;
  const cleanIncoming = (incomingAccountNo ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (!cleanIncoming) return true;
  return cleanIncoming === cleanCfg;
}

export function extractPaymentRefFromTransferContent(
  content: string
): string | null {
  if (!content) return null;
  const upper = content.toUpperCase();
  const match = upper.match(/SOISAN(?:PRO|AG)[A-Z0-9]{6}/);
  return match ? match[0] : null;
}

export interface VietQrConfig {
  bankCode: string;
  accountNo: string;
  accountName: string;
}

export function getVietQrConfig(): VietQrConfig {
  return {
    bankCode: process.env.NEXT_PUBLIC_VIETQR_BANK_CODE || "MB",
    accountNo: process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NO || "0123456789",
    accountName: process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NAME || "SOISAN VN",
  };
}

export function buildVietQrImageUrl(params: {
  amountVnd: number;
  paymentRef: string;
  config?: VietQrConfig;
}): string {
  const cfg = params.config ?? getVietQrConfig();
  const qs = new URLSearchParams({
    amount: String(Math.round(params.amountVnd)),
    addInfo: params.paymentRef,
    accountName: cfg.accountName,
  });
  return `https://img.vietqr.io/image/${encodeURIComponent(cfg.bankCode)}-${encodeURIComponent(cfg.accountNo)}-compact2.png?${qs.toString()}`;
}

export function verifySepayAuthHeader(
  authHeader: string | null,
  expectedSecret: string | undefined
): boolean {
  if (!authHeader || !expectedSecret) return false;
  const trimmed = authHeader.trim();
  const token = trimmed.replace(/^(Apikey|Bearer)\s+/i, "").trim();
  if (!token || token.length !== expectedSecret.length) return false;

  let diff = 0;
  for (let i = 0; i < token.length; i++) {
    diff |= token.charCodeAt(i) ^ expectedSecret.charCodeAt(i);
  }
  return diff === 0;
}
