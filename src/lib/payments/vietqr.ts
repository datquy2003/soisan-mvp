import type {
  BillingCycleMonths,
  PaidPlanCode,
  PlanTier,
} from "@/lib/db/types";

export const BILLING_CYCLES: readonly BillingCycleMonths[] = [1, 3, 6, 12];

export const MULTI_MONTH_DISCOUNT_PCT: Record<BillingCycleMonths, number> = {
  1: 0, // 1 month gets 30% ONLY on first-ever registration; 0% thereafter
  3: 15, // Always -15% off base
  6: 20, // Always -20% off base
  12: 25, // Always -25% off base
};

export const FIRST_TIME_ONE_MONTH_DISCOUNT_PCT = 30;
export const EXPIRY_WARNING_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours (1 day)

export interface PlanDefinition {
  code: PlanTier;
  rank: number;
  name: string;
  /** Giá gốc 1 tháng (VNĐ) */
  priceVnd: number;
  monthlyOrderLimit: number;
  maxShops: number;
  maxSavedSessions: number;
  canSaveShopSkuCogs: boolean;
  canTrackTicketStatus: boolean;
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
    monthlyOrderLimit: 100,
    maxShops: 1,
    maxSavedSessions: 2,
    canSaveShopSkuCogs: false,
    canTrackTicketStatus: false,
    canExportAccountantExcel: false,
    canConsolidatedExport: false,
    canWhiteLabelExport: false,
    tagline: "Trải nghiệm soi lỗi nhanh cho shop mới bắt đầu",
    features: [
      "Đối soát tối đa 100 đơn/lần",
      "Quản lý 1 gian hàng & lưu tối đa 2 kỳ lịch sử",
      "Đầy đủ 6 luật gắn Cờ Đỏ thất thoát",
      "Copy mẫu Ticket khiếu nại 1 chạm",
    ],
  },
  pro: {
    code: "pro",
    rank: 1,
    name: "Chủ Shop (Pro)",
    priceVnd: 10000,
    monthlyOrderLimit: 999999,
    maxShops: 3,
    maxSavedSessions: 999999,
    canSaveShopSkuCogs: true,
    canTrackTicketStatus: true,
    canExportAccountantExcel: true,
    canConsolidatedExport: false,
    canWhiteLabelExport: false,
    tagline: "Dành cho chủ shop Shopee & TikTok Shop bán đều hàng tháng",
    highlighted: true,
    features: [
      "Không giới hạn số đơn & số kỳ lưu lịch sử Cloud",
      "Quản lý tối đa 3 gian hàng độc lập (Shopee + TikTok)",
      "Lưu riêng Bảng giá vốn SKU cho từng gian hàng",
      "Theo dõi tiến độ Ticket hoàn tiền (Đã gửi / Đã hoàn)",
      "Xuất file Excel 4 Sheet chuẩn gửi Kế toán",
    ],
  },
  agency: {
    code: "agency",
    rank: 2,
    name: "Kế toán / Agency",
    priceVnd: 20000,
    monthlyOrderLimit: 999999,
    maxShops: 15,
    maxSavedSessions: 999999,
    canSaveShopSkuCogs: true,
    canTrackTicketStatus: true,
    canExportAccountantExcel: true,
    canConsolidatedExport: true,
    canWhiteLabelExport: true,
    tagline: "Dành cho kế toán dịch vụ TMĐT & đội vận hành nhiều gian hàng",
    features: [
      "Toàn bộ tính năng gói Pro không giới hạn đơn",
      "Quản lý tối đa 15 gian hàng độc lập cho nhiều khách",
      "Độc quyền: Xuất Báo cáo Excel Gộp toàn bộ gian hàng (3 Sheet)",
      "Độc quyền: White-label in tên công ty/kế toán lên file Excel gửi khách",
    ],
  },
};

export interface CyclePriceQuote {
  planCode: PaidPlanCode;
  billingMonths: BillingCycleMonths;
  baseMonthlyVnd: number;
  originalTotalVnd: number;
  discountPct: number;
  discountAmountVnd: number;
  finalTotalVnd: number;
  effectiveMonthlyVnd: number;
  isFirstMonthPromo: boolean;
  promoLabel: string | null;
}

/**
 * Deterministic pricing calculator for 1 / 3 / 6 / 12 month cycles:
 * - 1 month: -30% ONLY if eligibleForFirstMonthPromo === true (never registered any paid plan before); otherwise 0% (base price).
 * - 3 / 6 / 12 months: ALWAYS -15% / -20% / -25% off base price regardless of how many times user has subscribed!
 */
export function calculateCyclePrice(
  planCode: PaidPlanCode,
  billingMonths: BillingCycleMonths,
  eligibleForFirstMonthPromo: boolean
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
      promoLabel = "Sale -30% lần đăng ký đầu tiên";
    } else {
      discountPct = 0;
      isFirstMonthPromo = false;
      promoLabel = null;
    }
  } else {
    discountPct = MULTI_MONTH_DISCOUNT_PCT[billingMonths];
    isFirstMonthPromo = false;
    promoLabel = `Tiết kiệm ${discountPct}% gói ${billingMonths} tháng`;
  }

  const finalTotalVnd = Math.round(
    (originalTotalVnd * (100 - discountPct)) / 100
  );
  const discountAmountVnd = originalTotalVnd - finalTotalVnd;
  const effectiveMonthlyVnd = Math.round(finalTotalVnd / billingMonths);

  return {
    planCode,
    billingMonths,
    baseMonthlyVnd,
    originalTotalVnd,
    discountPct,
    discountAmountVnd,
    finalTotalVnd,
    effectiveMonthlyVnd,
    isFirstMonthPromo,
    promoLabel,
  };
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

  // Days in target month
  const maxDayInTargetMonth = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(d, maxDayInTargetMonth);

  return new Date(
    Date.UTC(targetYear, normalizedMonth, clampedDay, hh, mm, ss, ms)
  );
}

/**
 * Computes exact registration & expiration timestamps.
 * - If user is renewing the SAME active tier before expiration, stacks new months onto currentExpiresAt
 *   so the user never loses remaining hours/days!
 * - If user is upgrading (Free -> Pro/Agency, or Pro -> Agency) or already expired, starts immediately at `now`.
 */
export function computeSubscriptionWindow(params: {
  now: Date;
  currentTier: PlanTier | null | undefined;
  currentStartedAt: string | null | undefined;
  currentExpiresAt: string | null | undefined;
  incomingTier: PaidPlanCode;
  billingMonths: BillingCycleMonths;
}): { startsAt: Date; endsAt: Date; stackedRenewal: boolean } {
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
  const isCurrentlyActive =
    existingEnd !== null &&
    !Number.isNaN(existingEnd.getTime()) &&
    existingEnd.getTime() > now.getTime();

  // Stack onto current expiry if renewing the same active tier
  if (isCurrentlyActive && currentTier === incomingTier && existingEnd) {
    return {
      startsAt:
        existingStart && !Number.isNaN(existingStart.getTime())
          ? existingStart
          : now,
      endsAt: addExactMonths(existingEnd, billingMonths),
      stackedRenewal: true,
    };
  }

  return {
    startsAt: now,
    endsAt: addExactMonths(now, billingMonths),
    stackedRenewal: false,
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

/**
 * Evaluates exact to-the-millisecond subscription state:
 * - Superadmin: never expires ("unlimited")
 * - Paid user with planExpiresAt === null (legacy/manual permanent): "active"
 * - Paid user with 0 < remaining <= 24h: "expiring_soon" (triggers 1-day warning popup!)
 * - Paid user with remaining <= 0: "expired" (effectiveTier immediately drops to "free"!)
 */
export function evaluatePlanExpiry(params: {
  planTier: PlanTier | null | undefined;
  role: "user" | "superadmin" | null | undefined;
  planExpiresAt: string | null | undefined;
  now?: Date;
}): PlanExpiryEvaluation {
  const nowMs = (params.now ?? new Date()).getTime();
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

export function canAccessPlanFeature(
  planTier: PlanTier | undefined | null,
  role: "user" | "superadmin" | undefined | null,
  feature:
    | "canSaveShopSkuCogs"
    | "canTrackTicketStatus"
    | "canExportAccountantExcel"
    | "canConsolidatedExport"
    | "canWhiteLabelExport"
): boolean {
  if (role === "superadmin") return true;
  const tier = planTier ?? "free";
  return PLANS[tier][feature];
}

export function shouldUpgradePlanTier(
  currentTier: PlanTier | undefined | null,
  incomingTier: PaidPlanCode
): boolean {
  const curRank = PLANS[currentTier ?? "free"].rank;
  const nextRank = PLANS[incomingTier].rank;
  return nextRank >= curRank;
}

/**
 * Generates a unique, bank-transfer-safe reference string (alphanumeric uppercase).
 * Example: SOISANPRO7K9M2A
 */
export function generatePaymentRef(planCode: PaidPlanCode): string {
  const prefix = planCode === "agency" ? "SOISANAG" : "SOISANPRO";
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}${suffix}`;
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
