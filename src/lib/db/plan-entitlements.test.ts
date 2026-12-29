import { describe, expect, it } from "vitest";
import {
  compareNewestFirst,
  computeSessionLockState,
  computeShopLockState,
  getLockedSessionActionMessage,
  getLockedShopActionMessage,
} from "@/lib/db/plan-entitlements";
import { evaluatePlanExpiry } from "@/lib/payments/vietqr";
import type { AuditSessionRecord, ShopRecord } from "@/lib/db/types";

function makeShop(index: number, createdAt: string, id?: string): ShopRecord {
  return {
    id: id ?? `shop-${String(index).padStart(2, "0")}`,
    userId: "user-1",
    name: `LeDatQuy${index}`,
    platform: index % 2 === 0 ? "tiktok" : "shopee",
    customColumnMap: {},
    createdAt,
  };
}

function makeSession(
  index: number,
  shopId: string | null,
  createdAt: string,
  id?: string
): AuditSessionRecord {
  return {
    id: id ?? `sess-${String(index).padStart(2, "0")}`,
    shopId,
    shopName: shopId ? `Shop ${shopId}` : undefined,
    userId: "user-1",
    platform: "tiktok",
    fileName: `T11_Session_${index}.xlsx`,
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    totalOrders: 1000,
    completedOrders: 950,
    returnedOrders: 50,
    totalGmv: 300_000_000,
    totalSellerVoucher: 10_000_000,
    totalFees: 40_000_000,
    totalAffiliateFee: 15_000_000,
    totalShippingLoss: 2_000_000,
    totalTaxWithheld: 4_500_000,
    totalNetPayout: 228_500_000,
    totalCogs: 100_000_000,
    adSpend: 0,
    totalNetProfit: 128_500_000,
    flaggedOrdersCount: 50,
    potentialLeakAmount: 5_000_000,
    createdAt,
  };
}

describe("plan-entitlements (downgrade & expiry locking)", () => {
  // Build 15 shops (shop-01 oldest -> shop-15 newest) & 28 sessions (including unassigned)
  const shops15: ShopRecord[] = Array.from({ length: 15 }, (_, idx) => {
    const num = idx + 1;
    return makeShop(
      num,
      `2026-12-15T00:00:${String(num).padStart(2, "0")}.000Z`
    );
  });

  // 2 sessions per shop for shop-01..shop-13 (26), 1 for shop-14, 1 for shop-15 + 1 unassigned = 29
  const sessions29: AuditSessionRecord[] = [
    ...Array.from({ length: 13 }, (_, idx) => {
      const shopNum = idx + 1;
      const shopId = `shop-${String(shopNum).padStart(2, "0")}`;
      return [
        makeSession(
          shopNum * 2 - 1,
          shopId,
          `2026-12-16T01:${String(shopNum).padStart(2, "0")}:00.000Z`
        ),
        makeSession(
          shopNum * 2,
          shopId,
          `2026-12-16T02:${String(shopNum).padStart(2, "0")}:00.000Z`
        ),
      ];
    }).flat(),
    makeSession(27, "shop-14", "2026-12-16T02:20:00.000Z"),
    makeSession(28, "shop-15", "2026-12-16T02:25:00.000Z"),
    makeSession(29, null, "2026-12-16T02:26:00.000Z"),
  ];

  it("Agency -> Free: keeps ONLY 1 newest shop & 2 newest shop-eligible sessions unlocked", () => {
    const shopLock = computeShopLockState(shops15, "free", "user");
    expect(shopLock.maxShops).toBe(1);
    expect(shopLock.unlockedShops.map((s) => s.id)).toEqual(["shop-15"]);
    expect(shopLock.lockedCount).toBe(14);
    expect(shopLock.lockedShopIds.has("shop-14")).toBe(true);
    expect(shopLock.lockedShopIds.has("shop-01")).toBe(true);

    const sessionLock = computeSessionLockState(
      sessions29,
      shops15,
      "free",
      "user",
      shopLock
    );
    expect(sessionLock.unlockedSessions.map((s) => s.id)).toEqual([
      "sess-29",
      "sess-28",
    ]);
    expect(sessionLock.lockedCount).toBe(27);
    expect(sessionLock.lockedByShopCount).toBe(27);
    expect(sessionLock.lockedByLimitCount).toBe(0);
    expect(sessionLock.lockReasonBySessionId.get("sess-27")).toBe("shop_locked");
  });

  it("Free with >2 sessions on the 1 newest shop: locks older sessions by session_limit", () => {
    const shopOnly = [shops15[14]]; // shop-15 only
    const fiveSessions = [
      makeSession(1, "shop-15", "2026-12-10T00:00:00.000Z"),
      makeSession(2, "shop-15", "2026-12-11T00:00:00.000Z"),
      makeSession(3, "shop-15", "2026-12-12T00:00:00.000Z"),
      makeSession(4, "shop-15", "2026-12-13T00:00:00.000Z"),
      makeSession(5, "shop-15", "2026-12-14T00:00:00.000Z"),
    ];
    const sessLock = computeSessionLockState(
      fiveSessions,
      shopOnly,
      "free",
      "user"
    );
    expect(sessLock.unlockedSessions.map((s) => s.id)).toEqual([
      "sess-05",
      "sess-04",
    ]);
    expect(sessLock.lockedByLimitCount).toBe(3);
    expect(sessLock.lockedByShopCount).toBe(0);
    expect(sessLock.lockReasonBySessionId.get("sess-03")).toBe("session_limit");
    expect(sessLock.lockReasonBySessionId.get("sess-01")).toBe("session_limit");
  });

  it("Agency -> Pro: keeps 5 newest shops unlocked, locks 10 oldest shops & ALL their sessions", () => {
    const shopLock = computeShopLockState(shops15, "pro", "user");
    expect(shopLock.maxShops).toBe(5);
    expect(shopLock.unlockedShops.map((s) => s.id)).toEqual([
      "shop-15",
      "shop-14",
      "shop-13",
      "shop-12",
      "shop-11",
    ]);
    expect(shopLock.lockedCount).toBe(10);
    expect(shopLock.lockedShopIds.has("shop-10")).toBe(true);
    expect(shopLock.lockedShopIds.has("shop-01")).toBe(true);

    const sessionLock = computeSessionLockState(
      sessions29,
      shops15,
      "pro",
      "user",
      shopLock
    );
    // shop-11, shop-12, shop-13 (2 each = 6) + shop-14 (1) + shop-15 (1) + unassigned (1) = 9 unlocked
    expect(sessionLock.unlockedSessions.length).toBe(9);
    // shop-01..shop-10 (2 each = 20) MUST be locked by shop_locked!
    expect(sessionLock.lockedCount).toBe(20);
    expect(sessionLock.lockedByShopCount).toBe(20);
    expect(sessionLock.lockedByLimitCount).toBe(0);
    expect(sessionLock.lockedSessionIds.has("sess-20")).toBe(true); // shop-10
    expect(sessionLock.unlockedSessionIds.has("sess-21")).toBe(true); // shop-11
    expect(sessionLock.unlockedSessionIds.has("sess-29")).toBe(true); // unassigned
  });

  it("Expired Agency or Pro automatically resolves to Free and locks excess shops & sessions", () => {
    const expiryEval = evaluatePlanExpiry({
      planTier: "agency",
      role: "user",
      planExpiresAt: "2026-12-20T00:00:00.000Z",
      now: new Date("2026-12-20T00:00:01.000Z"),
    });
    expect(expiryEval.isExpired).toBe(true);
    expect(expiryEval.effectiveTier).toBe("free");

    const shopLock = computeShopLockState(
      shops15,
      expiryEval.effectiveTier,
      "user"
    );
    const sessionLock = computeSessionLockState(
      sessions29,
      shops15,
      expiryEval.effectiveTier,
      "user",
      shopLock
    );
    expect(shopLock.unlockedShops.length).toBe(1);
    expect(shopLock.lockedCount).toBe(14);
    expect(sessionLock.unlockedSessions.length).toBe(2);
    expect(sessionLock.lockedCount).toBe(27);
  });

  it("Re-upgrading / renewing back to Agency unlocks 100% of shops & sessions with zero data loss", () => {
    const shopLock = computeShopLockState(shops15, "agency", "user");
    const sessionLock = computeSessionLockState(
      sessions29,
      shops15,
      "agency",
      "user",
      shopLock
    );
    expect(shopLock.lockedCount).toBe(0);
    expect(shopLock.unlockedShops.length).toBe(15);
    expect(sessionLock.lockedCount).toBe(0);
    expect(sessionLock.unlockedSessions.length).toBe(29);
  });

  it("Superadmin is never locked even when planTier is free", () => {
    const shopLock = computeShopLockState(shops15, "free", "superadmin");
    const sessionLock = computeSessionLockState(
      sessions29,
      shops15,
      "free",
      "superadmin",
      shopLock
    );
    expect(shopLock.lockedCount).toBe(0);
    expect(sessionLock.lockedCount).toBe(0);
  });

  it("Deleting the newest shop while on Free slides the next newest shop into the unlocked slot", () => {
    const afterDelete = shops15.filter((s) => s.id !== "shop-15");
    const shopLock = computeShopLockState(afterDelete, "free", "user");
    expect(shopLock.unlockedShops.map((s) => s.id)).toEqual(["shop-14"]);
    expect(shopLock.lockedCount).toBe(13);
  });

  it("Identical timestamps break ties deterministically by id DESC (matching PostgreSQL)", () => {
    const sameTs = "2026-12-15T12:00:00.000Z";
    const sA = makeShop(1, sameTs, "11111111-1111-4111-8111-111111111111");
    const sB = makeShop(2, sameTs, "99999999-9999-4999-8999-999999999999");
    expect([sA, sB].sort(compareNewestFirst).map((s) => s.id)).toEqual([
      sB.id,
      sA.id,
    ]);
    const lock = computeShopLockState([sA, sB], "free", "user");
    expect(lock.unlockedShops.map((s) => s.id)).toEqual([sB.id]);
    expect(lock.lockedShops.map((s) => s.id)).toEqual([sA.id]);
  });

  it("Returns clear Vietnamese upgrade messages for locked shops and sessions", () => {
    expect(getLockedShopActionMessage("free")).toContain("1 gian hàng mới nhất");
    expect(getLockedShopActionMessage("pro")).toContain("5 gian hàng mới nhất");
    expect(getLockedSessionActionMessage("shop_locked", "pro")).toContain(
      "thuộc gian hàng cũ vượt giới hạn 5 gian hàng"
    );
    expect(getLockedSessionActionMessage("session_limit", "free")).toContain(
      "2 kỳ đối soát mới nhất"
    );
  });
});
