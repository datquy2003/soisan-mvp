import type {
  AuditSessionRecord,
  PlanTier,
  ShopRecord,
  UserRole,
} from "@/lib/db/types";
import { PLANS } from "@/lib/payments/vietqr";

export type SessionLockReason = "shop_locked" | "session_limit";

export interface ShopLockState {
  maxShops: number;
  unlockedShopIds: ReadonlySet<string>;
  lockedShopIds: ReadonlySet<string>;
  unlockedShops: ShopRecord[];
  lockedShops: ShopRecord[];
  lockedCount: number;
}

export interface SessionLockState {
  maxSavedSessions: number;
  unlockedSessionIds: ReadonlySet<string>;
  lockedSessionIds: ReadonlySet<string>;
  lockReasonBySessionId: ReadonlyMap<string, SessionLockReason>;
  unlockedSessions: AuditSessionRecord[];
  lockedSessions: AuditSessionRecord[];
  lockedCount: number;
  lockedByShopCount: number;
  lockedByLimitCount: number;
}

/**
 * Deterministic newest-first comparator matching Postgres `ORDER BY created_at DESC, id DESC`.
 * Uses raw UTF-16/ASCII code-point comparison on `id` (never localeCompare) so TypeScript and
 * PostgreSQL always break identical-timestamp ties identically.
 */
export function compareNewestFirst<T extends { createdAt: string; id: string }>(
  a: T,
  b: T
): number {
  const timeA = Date.parse(a.createdAt);
  const timeB = Date.parse(b.createdAt);
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
    return timeB - timeA;
  }
  if (a.createdAt !== b.createdAt) {
    return b.createdAt > a.createdAt ? 1 : -1;
  }
  if (a.id === b.id) return 0;
  return b.id > a.id ? 1 : -1;
}

export function resolvePlanMaxShops(
  tier: PlanTier | undefined | null,
  role: UserRole | undefined | null
): number {
  if (role === "superadmin") return Number.POSITIVE_INFINITY;
  return PLANS[tier ?? "free"].maxShops;
}

export function resolvePlanMaxSavedSessions(
  tier: PlanTier | undefined | null,
  role: UserRole | undefined | null
): number {
  if (role === "superadmin") return Number.POSITIVE_INFINITY;
  const effectiveTier = tier ?? "free";
  if (effectiveTier === "pro" || effectiveTier === "agency") {
    return Number.POSITIVE_INFINITY;
  }
  return PLANS[effectiveTier].maxSavedSessions;
}

/**
 * Keeps the N newest shops active (`createdAt DESC, id DESC`) and locks older excess shops
 * whenever an account downgrades (Agency -> Pro, Agency/Pro -> Free) or its paid plan expires.
 * Never deletes data: upgrading/renewing unlocks all older shops automatically.
 */
export function computeShopLockState(
  shops: readonly ShopRecord[],
  tier: PlanTier | undefined | null,
  role: UserRole | undefined | null
): ShopLockState {
  const maxShops = resolvePlanMaxShops(tier, role);
  const sorted = [...shops].sort(compareNewestFirst);
  const unlockedShopIds = new Set<string>();
  const lockedShopIds = new Set<string>();
  const unlockedShops: ShopRecord[] = [];
  const lockedShops: ShopRecord[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const shop = sorted[i];
    if (i < maxShops) {
      unlockedShopIds.add(shop.id);
      unlockedShops.push(shop);
    } else {
      lockedShopIds.add(shop.id);
      lockedShops.push(shop);
    }
  }

  return {
    maxShops,
    unlockedShopIds,
    lockedShopIds,
    unlockedShops,
    lockedShops,
    lockedCount: lockedShops.length,
  };
}

/**
 * Locks audit sessions when downgraded or expired using two strict rules matching Migration 016:
 * 1. Any session belonging to a locked older shop is immediately locked (`"shop_locked"`).
 *    (Applies to Agency -> Pro where shops #6..#15 are locked, and Agency/Pro -> Free where shops #2+ are locked.)
 * 2. Among remaining shop-eligible sessions (unlocked shop or unassigned `shopId === null`),
 *    only the newest `maxSavedSessions` stay unlocked (Free: 2 newest; Pro/Agency/Admin: unlimited).
 *    Older excess sessions are locked (`"session_limit"`).
 */
export function computeSessionLockState(
  sessions: readonly AuditSessionRecord[],
  shops: readonly ShopRecord[],
  tier: PlanTier | undefined | null,
  role: UserRole | undefined | null,
  precomputedShopLock?: ShopLockState
): SessionLockState {
  const shopLock =
    precomputedShopLock ?? computeShopLockState(shops, tier, role);
  const maxSavedSessions = resolvePlanMaxSavedSessions(tier, role);
  const sorted = [...sessions].sort(compareNewestFirst);

  const unlockedSessionIds = new Set<string>();
  const lockedSessionIds = new Set<string>();
  const lockReasonBySessionId = new Map<string, SessionLockReason>();
  const unlockedSessions: AuditSessionRecord[] = [];
  const lockedSessions: AuditSessionRecord[] = [];

  let eligibleUnlockedCount = 0;
  let lockedByShopCount = 0;
  let lockedByLimitCount = 0;

  for (const session of sorted) {
    if (session.shopId && shopLock.lockedShopIds.has(session.shopId)) {
      lockedSessionIds.add(session.id);
      lockReasonBySessionId.set(session.id, "shop_locked");
      lockedSessions.push(session);
      lockedByShopCount += 1;
      continue;
    }

    if (eligibleUnlockedCount < maxSavedSessions) {
      unlockedSessionIds.add(session.id);
      unlockedSessions.push(session);
      eligibleUnlockedCount += 1;
    } else {
      lockedSessionIds.add(session.id);
      lockReasonBySessionId.set(session.id, "session_limit");
      lockedSessions.push(session);
      lockedByLimitCount += 1;
    }
  }

  return {
    maxSavedSessions,
    unlockedSessionIds,
    lockedSessionIds,
    lockReasonBySessionId,
    unlockedSessions,
    lockedSessions,
    lockedCount: lockedSessions.length,
    lockedByShopCount,
    lockedByLimitCount,
  };
}

export function getLockedShopActionMessage(
  tier: PlanTier | undefined | null
): string {
  const effectiveTier = tier ?? "free";
  const planName = PLANS[effectiveTier].name;
  const maxShops = PLANS[effectiveTier].maxShops;
  const upgradeTarget = effectiveTier === "pro" ? "Agency" : "Pro hoặc Agency";
  return `Gian hàng này đang tạm khóa vì gói ${planName} chỉ hỗ trợ ${maxShops} gian hàng mới nhất. Dữ liệu vẫn được giữ nguyên 100% — nâng cấp lên gói ${upgradeTarget} để mở khóa lại ngay hoặc xóa bớt gian hàng cũ.`;
}

export function getLockedSessionActionMessage(
  reason: SessionLockReason,
  tier: PlanTier | undefined | null
): string {
  const effectiveTier = tier ?? "free";
  const planName = PLANS[effectiveTier].name;
  const maxShops = PLANS[effectiveTier].maxShops;
  const maxSessions = PLANS[effectiveTier].maxSavedSessions;
  const upgradeTarget = effectiveTier === "pro" ? "Agency" : "Pro hoặc Agency";

  if (reason === "shop_locked") {
    return `Kỳ đối soát này đang tạm khóa vì thuộc gian hàng cũ vượt giới hạn ${maxShops} gian hàng của gói ${planName}. Dữ liệu vẫn được bảo toàn 100% — nâng cấp lên gói ${upgradeTarget} để mở khóa ngay.`;
  }
  return `Kỳ đối soát này đang tạm khóa vì gói ${planName} chỉ mở tối đa ${maxSessions} kỳ đối soát mới nhất. Dữ liệu vẫn được bảo toàn 100% — nâng cấp lên gói ${upgradeTarget} để xem không giới hạn hoặc xóa bớt kỳ cũ.`;
}
