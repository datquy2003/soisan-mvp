import type {
  AuditSessionRecord,
  PlanTier,
  SavedOrderRecord,
  ShopRecord,
  UserProfile,
} from "@/lib/db/types";
import { evaluatePlanExpiry, PLANS } from "@/lib/payments/vietqr";

export interface EffectiveEntitlementLimits {
  effectiveTier: PlanTier;
  isSuperadmin: boolean;
  isBanned: boolean;
  isExpired: boolean;
  maxShops: number;
  maxSavedSessions: number;
  /** Maximum visible orders per session (50 on Free/expired; null = unlimited on Pro/Agency/Superadmin) */
  maxOrdersPerSession: number | null;
  canComparePeriods: boolean;
  canPersistShopColumnMap: boolean;
  canReadShopSkuCloud: boolean;
}

export interface EntitlementLockResolution {
  limits: EffectiveEntitlementLimits;
  unlockedShopIds: Set<string>;
  lockedShopIds: Set<string>;
  unlockedSessionIds: Set<string>;
  lockedSessionIds: Set<string>;
  unlockedShops: ShopRecord[];
  lockedShops: ShopRecord[];
  unlockedSessions: AuditSessionRecord[];
  lockedSessions: AuditSessionRecord[];
  /** Unlocked sessions on Free/expired whose original totalOrders exceed maxOrdersPerSession (50) */
  cappedFreeSessionIds: Set<string>;
  hasAnyLockedData: boolean;
}

export interface FreeCappedSessionSliceSummary {
  sessionId: string;
  visibleOrders: number;
  originalTotalOrders: number;
  completedOrders: number;
  returnedOrders: number;
  totalGmv: number;
  totalNetPayout: number;
  totalCogs: number;
  /**
   * Net profit of the 50-order slice BEFORE full-period adSpend (`totalNetPayout - totalCogs`).
   * Full-period adSpend belongs to all N orders (e.g. 1,000 orders) and is excluded on capped
   * 50-order slices to avoid artificial deep-negative distortion, accompanied by a clear `!` UI note.
   */
  totalNetProfit: number;
  flaggedOrdersCount: number;
  potentialLeakAmount: number;
  excludedFullPeriodAdSpend: number;
}

export interface DashboardUnlockedKpiSummary {
  unlockedSessionCount: number;
  lockedSessionCount: number;
  unlockedShopCount: number;
  lockedShopCount: number;
  totalGmv: number;
  totalNetProfit: number;
  totalLeak: number;
  cappedSessionCount: number;
  excludedAdSpendTotal: number;
  /** True while waiting for 50-order slice rows of unlocked Free >50-order sessions (prevents 1-frame flash of full totals) */
  awaitingCappedSlices: boolean;
  hasHiddenOrCappedData: boolean;
}

/**
 * Deterministic descending sort matching PostgreSQL `ORDER BY created_at DESC, id DESC` bit-for-bit.
 * Uses raw code-point comparison on canonical lowercase UUID strings (never `localeCompare`).
 */
export function compareNewestFirst(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string }
): number {
  const aMs = Date.parse(a.createdAt);
  const bMs = Date.parse(b.createdAt);
  if (Number.isFinite(aMs) && Number.isFinite(bMs)) {
    if (bMs !== aMs) return bMs - aMs;
  } else if (a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? 1 : -1;
  }
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * Deterministic ascending order ID sort matching PostgreSQL `ORDER BY id ASC` (`uuid_ops`).
 */
export function compareOrderIdAsc(
  a: { id: string },
  b: { id: string }
): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Evaluates live effective tier & quota limits (respecting exact-second `planExpiresAt` and `superadmin`).
 */
export function resolveEffectiveEntitlementLimits(
  profile:
    | Pick<UserProfile, "planTier" | "role" | "planExpiresAt" | "isBanned">
    | null
    | undefined,
  now?: Date | string | number
): EffectiveEntitlementLimits {
  const isSuperadmin = profile?.role === "superadmin";
  const isBanned = Boolean(profile?.isBanned);
  const expiryEval = evaluatePlanExpiry({
    planTier: profile?.planTier ?? "free",
    role: profile?.role ?? "user",
    planExpiresAt: profile?.planExpiresAt ?? null,
    now,
  });

  if (isSuperadmin) {
    return {
      effectiveTier: expiryEval.effectiveTier,
      isSuperadmin: true,
      isBanned,
      isExpired: false,
      maxShops: Number.POSITIVE_INFINITY,
      maxSavedSessions: Number.POSITIVE_INFINITY,
      maxOrdersPerSession: null,
      canComparePeriods: true,
      canPersistShopColumnMap: true,
      canReadShopSkuCloud: true,
    };
  }

  const tier = expiryEval.effectiveTier;
  const spec = PLANS[tier];
  const isPaidActive = tier === "pro" || tier === "agency";

  return {
    effectiveTier: tier,
    isSuperadmin: false,
    isBanned,
    isExpired: expiryEval.isExpired,
    maxShops: spec.maxShops,
    maxSavedSessions: isPaidActive
      ? Number.POSITIVE_INFINITY
      : spec.maxSavedSessions,
    maxOrdersPerSession: isPaidActive ? null : PLANS.free.monthlyOrderLimit,
    canComparePeriods: spec.canComparePeriods,
    canPersistShopColumnMap: spec.canSaveShopColumnMap,
    canReadShopSkuCloud: spec.canSaveShopSkuCogs,
  };
}

/**
 * Selects which shops and sessions remain unlocked under Policy 1A-i + 3A-1:
 * - Free / Expired: newest 1 shop (`Shop #1`) + at most 2 newest sessions belonging to `Shop #1`
 *   (or `Chưa gắn shop` `shopId === null` ONLY if `Shop #1` has < 2 sessions; ZERO spillover from locked `Shop #2..#N`!).
 * - Pro (active): newest 5 shops (`Shop #1..#5`) + all sessions of `Shop #1..#5` and `Chưa gắn shop`;
 *   `Shop #6..#N` and 100% of their sessions stay locked.
 * - Agency (active): newest 15 shops (`Shop #1..#15`) + all their sessions and `Chưa gắn shop`.
 * - Superadmin: all shops and all sessions unlocked.
 *
 * Respects persistent `lockedAt` stamps from PostgreSQL (so deleting `Shop #1` NEVER promotes `Shop #2`),
 * while also applying instant client-side fallback locks the very millisecond `planExpiresAt <= now`
 * before `/api/subscriptions/sync-expiry` finishes writing `locked_at` to DB.
 */
export function resolveEntitlementLockState(params: {
  profile:
    | Pick<UserProfile, "planTier" | "role" | "planExpiresAt" | "isBanned">
    | null
    | undefined;
  shops: readonly ShopRecord[];
  sessions: readonly AuditSessionRecord[];
  now?: Date | string | number;
}): EntitlementLockResolution {
  const limits = resolveEffectiveEntitlementLimits(params.profile, params.now);

  // 1. Resolve unlocked vs locked shops
  const unlockedShopIds = new Set<string>();
  const lockedShopIds = new Set<string>();

  if (limits.isSuperadmin) {
    for (const s of params.shops) {
      unlockedShopIds.add(s.id);
    }
  } else {
    const candidateUnlockedShops = params.shops
      .filter((s) => !s.lockedAt)
      .sort(compareNewestFirst);

    for (let i = 0; i < candidateUnlockedShops.length; i++) {
      const s = candidateUnlockedShops[i];
      if (i < limits.maxShops) {
        unlockedShopIds.add(s.id);
      } else {
        lockedShopIds.add(s.id);
      }
    }

    for (const s of params.shops) {
      if (s.lockedAt) {
        lockedShopIds.add(s.id);
      }
    }
  }

  // 2. Resolve unlocked vs locked sessions (Policy 1A-i: NEVER borrow sessions from locked shops!)
  const unlockedSessionIds = new Set<string>();
  const lockedSessionIds = new Set<string>();

  if (limits.isSuperadmin) {
    for (const sess of params.sessions) {
      unlockedSessionIds.add(sess.id);
    }
  } else {
    const knownShopIds = new Set(params.shops.map((s) => s.id));
    const eligibleCandidates: AuditSessionRecord[] = [];

    for (const sess of params.sessions) {
      if (sess.lockedAt) {
        lockedSessionIds.add(sess.id);
        continue;
      }
      if (sess.shopId) {
        // If session belongs to a locked shop (or unknown/inaccessible shop when shops are loaded), lock it!
        const parentLocked =
          lockedShopIds.has(sess.shopId) ||
          (knownShopIds.size > 0 && !unlockedShopIds.has(sess.shopId));
        if (parentLocked) {
          lockedSessionIds.add(sess.id);
          continue;
        }
      }
      eligibleCandidates.push(sess);
    }

    if (Number.isFinite(limits.maxSavedSessions)) {
      // Policy 1A-i priority on Free: unlocked Shop #1's newest sessions first,
      // then independent `Chưa gắn shop` (`shopId === null`) if slots remain (up to 2 total).
      eligibleCandidates.sort((a, b) => {
        const aAssigned = a.shopId ? 0 : 1;
        const bAssigned = b.shopId ? 0 : 1;
        if (aAssigned !== bAssigned) return aAssigned - bAssigned;
        return compareNewestFirst(a, b);
      });

      for (let i = 0; i < eligibleCandidates.length; i++) {
        const sess = eligibleCandidates[i];
        if (i < limits.maxSavedSessions) {
          unlockedSessionIds.add(sess.id);
        } else {
          lockedSessionIds.add(sess.id);
        }
      }
    } else {
      for (const sess of eligibleCandidates) {
        unlockedSessionIds.add(sess.id);
      }
    }
  }

  // Preserve original display order (already newest-first) for UI lists
  const unlockedShops = params.shops.filter((s) => unlockedShopIds.has(s.id));
  const lockedShops = params.shops.filter((s) => lockedShopIds.has(s.id));
  const unlockedSessions = params.sessions.filter((s) =>
    unlockedSessionIds.has(s.id)
  );
  const lockedSessions = params.sessions.filter((s) =>
    lockedSessionIds.has(s.id)
  );

  const cappedFreeSessionIds = new Set<string>();
  if (limits.maxOrdersPerSession !== null) {
    for (const sess of unlockedSessions) {
      if (sess.totalOrders > limits.maxOrdersPerSession) {
        cappedFreeSessionIds.add(sess.id);
      }
    }
  }

  return {
    limits,
    unlockedShopIds,
    lockedShopIds,
    unlockedSessionIds,
    lockedSessionIds,
    unlockedShops,
    lockedShops,
    unlockedSessions,
    lockedSessions,
    cappedFreeSessionIds,
    hasAnyLockedData:
      lockedShopIds.size > 0 ||
      lockedSessionIds.size > 0 ||
      cappedFreeSessionIds.size > 0,
  };
}

/**
 * Pure mirror of PostgreSQL `reconcile_user_plan_locks(p_user_id, p_allow_unlock)` state transition:
 * - When `allowUnlock === false` (downgrade, expiry, post-expiry BEFORE DELETE freeze, backfill):
 *   ONLY stamps `lockedAt` on excess items; NEVER clears an existing `lockedAt` (enforcing Zero Promotion / Cấm đôn suất).
 * - When `allowUnlock === true` (paid upgrade or renewal via SePay / Admin grant):
 *   Re-evaluates across ALL rows so eligible existing shops & sessions unlock up to the new tier's quota.
 */
export function applyPersistentPlanLockTransition(params: {
  profile: Pick<
    UserProfile,
    "planTier" | "role" | "planExpiresAt" | "isBanned"
  >;
  shops: readonly ShopRecord[];
  sessions: readonly AuditSessionRecord[];
  allowUnlock: boolean;
  stampIso: string;
  now?: Date | string | number;
}): {
  shops: ShopRecord[];
  sessions: AuditSessionRecord[];
} {
  const limits = resolveEffectiveEntitlementLimits(params.profile, params.now);

  if (limits.isSuperadmin && params.allowUnlock) {
    return {
      shops: params.shops.map((s) => ({ ...s, lockedAt: null })),
      sessions: params.sessions.map((s) => ({ ...s, lockedAt: null })),
    };
  }

  // Step 1: Determine which shops should be unlocked after transition
  const shopPool = params.allowUnlock
    ? [...params.shops].sort(compareNewestFirst)
    : params.shops.filter((s) => !s.lockedAt).sort(compareNewestFirst);

  const targetUnlockedShopIds = new Set<string>(
    shopPool.slice(0, limits.maxShops).map((s) => s.id)
  );

  const nextShops: ShopRecord[] = params.shops.map((s) => {
    if (targetUnlockedShopIds.has(s.id)) {
      return { ...s, lockedAt: null };
    }
    return { ...s, lockedAt: s.lockedAt ?? params.stampIso };
  });

  // Step 2: Determine which sessions should be unlocked after transition (Policy 1A-i)
  const sessionCandidates = params.sessions.filter((sess) => {
    if (!params.allowUnlock && sess.lockedAt) return false;
    if (sess.shopId && !targetUnlockedShopIds.has(sess.shopId)) return false;
    return true;
  });

  let targetUnlockedSessionIds: Set<string>;
  if (Number.isFinite(limits.maxSavedSessions)) {
    sessionCandidates.sort((a, b) => {
      const aAssigned = a.shopId ? 0 : 1;
      const bAssigned = b.shopId ? 0 : 1;
      if (aAssigned !== bAssigned) return aAssigned - bAssigned;
      return compareNewestFirst(a, b);
    });
    targetUnlockedSessionIds = new Set(
      sessionCandidates.slice(0, limits.maxSavedSessions).map((s) => s.id)
    );
  } else {
    targetUnlockedSessionIds = new Set(sessionCandidates.map((s) => s.id));
  }

  const nextSessions: AuditSessionRecord[] = params.sessions.map((sess) => {
    if (targetUnlockedSessionIds.has(sess.id)) {
      return { ...sess, lockedAt: null };
    }
    return { ...sess, lockedAt: sess.lockedAt ?? params.stampIso };
  });

  return { shops: nextShops, sessions: nextSessions };
}

/**
 * Simulates deleting a shop under Rule 3.1 (Zero Promotion) + Rule 3.2 (Cascade Locked Child Sessions):
 * - Never clears `lockedAt` on any remaining shop or session.
 * - If the deleted shop was locked, 100% of its child sessions are deleted (never turned into `Chưa gắn shop`).
 * - If the deleted shop was unlocked, any locked older child sessions (#3+) are deleted, while unlocked
 *   child sessions detach cleanly (`shopId = null`, `shopName = undefined`).
 */
export function simulateDeleteShopWithLocks(params: {
  shopId: string;
  shops: readonly ShopRecord[];
  sessions: readonly AuditSessionRecord[];
}): {
  shops: ShopRecord[];
  sessions: AuditSessionRecord[];
} {
  const targetShop = params.shops.find((s) => s.id === params.shopId);
  if (!targetShop) {
    return { shops: [...params.shops], sessions: [...params.sessions] };
  }

  const shopWasLocked = Boolean(targetShop.lockedAt);
  const nextShops = params.shops.filter((s) => s.id !== params.shopId);
  const nextSessions: AuditSessionRecord[] = [];

  for (const sess of params.sessions) {
    if (sess.shopId !== params.shopId) {
      nextSessions.push(sess);
      continue;
    }
    if (shopWasLocked || Boolean(sess.lockedAt)) {
      // Rule 3.2: cascade-delete locked child sessions so they never become orphaned `Chưa gắn shop`
      continue;
    }
    nextSessions.push({
      ...sess,
      shopId: null,
      shopName: undefined,
    });
  }

  return { shops: nextShops, sessions: nextSessions };
}

/**
 * Computes exact financial summary for a Free-capped 50-order slice (`ORDER BY id ASC LIMIT 50`),
 * matching `reconcileOrders` with `adSpend = 0` to the exact `1₫`.
 */
export function summarizeCappedOrderSlice(params: {
  session: Pick<AuditSessionRecord, "id" | "totalOrders" | "adSpend">;
  orders: ReadonlyArray<
    Pick<
      SavedOrderRecord,
      | "id"
      | "orderStatus"
      | "gmv"
      | "netPayout"
      | "cogs"
      | "flags"
      | "estimatedLeakAmount"
    >
  >;
  maxOrders?: number;
}): FreeCappedSessionSliceSummary {
  const cap = params.maxOrders ?? PLANS.free.monthlyOrderLimit;
  const sorted = [...params.orders].sort(compareOrderIdAsc).slice(0, cap);

  let completedOrders = 0;
  let returnedOrders = 0;
  let totalGmv = 0;
  let totalNetPayout = 0;
  let totalCogs = 0;
  let flaggedOrdersCount = 0;
  let potentialLeakAmount = 0;

  for (const o of sorted) {
    if (o.orderStatus === "completed") {
      completedOrders += 1;
      totalGmv += Number(o.gmv) || 0;
      totalCogs += Number(o.cogs) || 0;
    } else if (o.orderStatus === "returned" || o.orderStatus === "cancelled") {
      returnedOrders += 1;
    }
    totalNetPayout += Number(o.netPayout) || 0;
    if (Array.isArray(o.flags) && o.flags.length > 0) {
      flaggedOrdersCount += 1;
    }
    potentialLeakAmount += Number(o.estimatedLeakAmount) || 0;
  }

  return {
    sessionId: params.session.id,
    visibleOrders: sorted.length,
    originalTotalOrders: params.session.totalOrders,
    completedOrders,
    returnedOrders,
    totalGmv,
    totalNetPayout,
    totalCogs,
    totalNetProfit: totalNetPayout - totalCogs,
    flaggedOrdersCount,
    potentialLeakAmount,
    excludedFullPeriodAdSpend: Math.max(0, Number(params.session.adSpend) || 0),
  };
}

/**
 * Aggregates Dashboard / Shop Detail KPIs strictly across UNLOCKED sessions only,
 * substituting 50-order Free slice summaries (with `adSpend = 0` on capped slices) whenever applicable.
 */
export function computeDashboardUnlockedKpis(params: {
  scopedSessions: readonly AuditSessionRecord[];
  unlockedSessionIds: ReadonlySet<string>;
  unlockedShopCount: number;
  lockedShopCount: number;
  maxOrdersPerSession: number | null;
  cappedSlicesById?: Readonly<Record<string, FreeCappedSessionSliceSummary>>;
}): DashboardUnlockedKpiSummary {
  let unlockedSessionCount = 0;
  let lockedSessionCount = 0;
  let totalGmv = 0;
  let totalNetProfit = 0;
  let totalLeak = 0;
  let cappedSessionCount = 0;
  let excludedAdSpendTotal = 0;
  let awaitingCappedSlices = false;

  for (const s of params.scopedSessions) {
    if (!params.unlockedSessionIds.has(s.id)) {
      lockedSessionCount += 1;
      continue;
    }

    unlockedSessionCount += 1;
    const isCapped =
      params.maxOrdersPerSession !== null &&
      s.totalOrders > params.maxOrdersPerSession;

    if (isCapped) {
      cappedSessionCount += 1;
      const slice = params.cappedSlicesById?.[s.id];
      if (!slice) {
        // Hold KPI skeleton until 50-row slice resolves so full 1,000-order numbers NEVER flash
        awaitingCappedSlices = true;
        continue;
      }
      totalGmv += slice.totalGmv;
      totalNetProfit += slice.totalNetProfit;
      totalLeak += slice.potentialLeakAmount;
      excludedAdSpendTotal += slice.excludedFullPeriodAdSpend;
    } else {
      totalGmv += s.totalGmv;
      totalNetProfit += s.totalNetProfit;
      totalLeak += s.potentialLeakAmount;
    }
  }

  return {
    unlockedSessionCount,
    lockedSessionCount,
    unlockedShopCount: params.unlockedShopCount,
    lockedShopCount: params.lockedShopCount,
    totalGmv,
    totalNetProfit,
    totalLeak,
    cappedSessionCount,
    excludedAdSpendTotal,
    awaitingCappedSlices,
    hasHiddenOrCappedData: lockedSessionCount > 0 || cappedSessionCount > 0,
  };
}

/**
 * Formats concise quota counter text distinguishing unlocked vs locked items
 * e.g. `Đang dùng 14 / 1 gian hàng (1 mở · 13 đang khóa)` or `Đang dùng 1 / 1 gian hàng`.
 */
export function formatShopQuotaBadgeText(params: {
  totalShops: number;
  unlockedShops: number;
  lockedShops: number;
  maxShops: number;
  isSuperadmin: boolean;
}): string {
  if (params.isSuperadmin || !Number.isFinite(params.maxShops)) {
    return `Đang dùng ${params.totalShops} / ∞ gian hàng (Quyền Admin)`;
  }
  if (params.lockedShops > 0) {
    return `Đang dùng ${params.totalShops} / ${params.maxShops} gian hàng (${params.unlockedShops} mở · ${params.lockedShops} đang khóa)`;
  }
  return `Đang dùng ${params.totalShops} / ${params.maxShops} gian hàng`;
}
