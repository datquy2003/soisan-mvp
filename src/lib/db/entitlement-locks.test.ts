import { describe, expect, it } from "vitest";
import {
  applyPersistentPlanLockTransition,
  compareNewestFirst,
  compareOrderIdAsc,
  computeDashboardUnlockedKpis,
  formatShopQuotaBadgeText,
  resolveEffectiveEntitlementLimits,
  resolveEntitlementLockState,
  simulateDeleteShopWithLocks,
  summarizeCappedOrderSlice,
} from "@/lib/db/entitlement-locks";
import type {
  AuditSessionRecord,
  PlanTier,
  SavedOrderRecord,
  ShopRecord,
  UserRole,
} from "@/lib/db/types";
import { canAccessPlanFeature } from "@/lib/payments/vietqr";
import { suggestShopForFileName } from "@/lib/parsers/multi-file-helpers";

function makeProfile(opts: {
  planTier: PlanTier;
  role?: UserRole;
  planExpiresAt?: string | null;
  isBanned?: boolean;
}) {
  return {
    planTier: opts.planTier,
    role: opts.role ?? "user",
    planExpiresAt: opts.planExpiresAt ?? null,
    isBanned: opts.isBanned ?? false,
  };
}

function makeShop(
  num: number,
  createdAt: string,
  opts?: { id?: string; lockedAt?: string | null }
): ShopRecord {
  return {
    id:
      opts?.id ??
      `00000000-0000-0000-0000-${String(num).padStart(12, "0")}`,
    userId: "user-1",
    name: `LeDatQuy${num}`,
    platform: num % 2 === 0 ? "shopee" : "tiktok",
    customColumnMap: {},
    createdAt,
    lockedAt: opts?.lockedAt ?? null,
  };
}

function makeSession(params: {
  num: number;
  shopId: string | null;
  createdAt: string;
  totalOrders?: number;
  totalGmv?: number;
  totalNetProfit?: number;
  potentialLeakAmount?: number;
  adSpend?: number;
  lockedAt?: string | null;
  id?: string;
}): AuditSessionRecord {
  const totalOrders = params.totalOrders ?? 1000;
  const totalGmv = params.totalGmv ?? 300_000_000;
  const adSpend = params.adSpend ?? 20_000_000;
  const totalNetProfit = params.totalNetProfit ?? 180_000_000;
  const potentialLeakAmount = params.potentialLeakAmount ?? 15_000_000;
  return {
    id:
      params.id ??
      `11111111-1111-1111-1111-${String(params.num).padStart(12, "0")}`,
    shopId: params.shopId,
    shopName: params.shopId ? `Shop-${params.shopId.slice(-2)}` : undefined,
    userId: "user-1",
    platform: "tiktok",
    fileName: `Session_${params.num}.xlsx`,
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    totalOrders,
    completedOrders: totalOrders - 10,
    returnedOrders: 10,
    totalGmv,
    totalSellerVoucher: 0,
    totalFees: 40_000_000,
    totalAffiliateFee: 10_000_000,
    totalShippingLoss: 1_000_000,
    totalTaxWithheld: 4_500_000,
    totalNetPayout: totalNetProfit + 50_000_000 + adSpend,
    totalCogs: 50_000_000,
    adSpend,
    totalNetProfit,
    flaggedOrdersCount: 120,
    potentialLeakAmount,
    createdAt: params.createdAt,
    lockedAt: params.lockedAt ?? null,
  };
}

describe("entitlement-locks — 5-Section Master Plan (1A-i, 2A-2, 3A-1, Gaps #2/#3/#4)", () => {
  const NOW = "2026-12-30T12:00:00.000Z";
  const STAMP_T1 = "2026-12-30T12:00:01.000Z";
  const STAMP_T2 = "2026-12-30T12:05:00.000Z";

  it("sorts deterministically by created_at DESC, id DESC matching Postgres ASCII/UUID order", () => {
    const a = {
      createdAt: "2026-12-15T10:00:00.000Z",
      id: "00000000-0000-0000-0000-000000000009",
    };
    const b = {
      createdAt: "2026-12-15T10:00:00.000Z",
      id: "00000000-0000-0000-0000-00000000000a",
    };
    expect([a, b].sort(compareNewestFirst)[0].id).toBe(b.id);
    expect([b, a].sort(compareOrderIdAsc)[0].id).toBe(a.id);
  });

  it("Policy 1A-i: when Shop #1 has ONLY 1 session and Shop #2/#3 have 6 sessions, NEVER borrows from Shop #2/#3", () => {
    const shop1 = makeShop(3, "2026-12-20T10:00:00Z"); // newest (#1)
    const shop2 = makeShop(2, "2026-12-18T10:00:00Z"); // #2
    const shop3 = makeShop(1, "2026-12-15T10:00:00Z"); // #3

    const sessions = [
      makeSession({
        num: 10,
        shopId: shop1.id,
        createdAt: "2026-12-21T10:00:00Z",
      }),
      // Shop #2 has 2 sessions (even with newer timestamps than Shop #1's session!)
      makeSession({
        num: 9,
        shopId: shop2.id,
        createdAt: "2026-12-22T10:00:00Z",
      }),
      makeSession({
        num: 8,
        shopId: shop2.id,
        createdAt: "2026-12-19T10:00:00Z",
      }),
      // Shop #3 has 4 sessions
      makeSession({
        num: 7,
        shopId: shop3.id,
        createdAt: "2026-12-17T10:00:00Z",
      }),
      makeSession({
        num: 6,
        shopId: shop3.id,
        createdAt: "2026-12-16T10:00:00Z",
      }),
      makeSession({
        num: 5,
        shopId: shop3.id,
        createdAt: "2026-12-15T12:00:00Z",
      }),
      makeSession({
        num: 4,
        shopId: shop3.id,
        createdAt: "2026-12-15T11:00:00Z",
      }),
    ];

    const transitioned = applyPersistentPlanLockTransition({
      profile: makeProfile({ planTier: "free" }),
      shops: [shop1, shop2, shop3],
      sessions,
      allowUnlock: false,
      stampIso: STAMP_T1,
      now: NOW,
    });

    const state = resolveEntitlementLockState({
      profile: makeProfile({ planTier: "free" }),
      shops: transitioned.shops,
      sessions: transitioned.sessions,
      now: NOW,
    });

    expect(state.unlockedShops.map((s) => s.id)).toEqual([shop1.id]);
    expect(state.lockedShops.map((s) => s.id)).toEqual([shop2.id, shop3.id]);
    // Critical: ONLY Shop #1's single session is unlocked; ZERO sessions leak from Shop #2/#3!
    expect(state.unlockedSessions.map((s) => s.id)).toEqual([sessions[0].id]);
    expect(state.lockedSessions).toHaveLength(6);
  });

  it("Policy 1A-i: prioritizes Shop #1 sessions up to 2, allows independent Chưa gắn shop ONLY for remaining slot", () => {
    const shop1 = makeShop(2, "2026-12-20T10:00:00Z");
    const shop2 = makeShop(1, "2026-12-10T10:00:00Z");

    // Subcase A: Shop #1 has 1 session, Shop #2 has 2 sessions, Chưa gắn shop has 2 sessions
    const sShop1 = makeSession({
      num: 1,
      shopId: shop1.id,
      createdAt: "2026-12-20T12:00:00Z",
    });
    const sShop2 = makeSession({
      num: 2,
      shopId: shop2.id,
      createdAt: "2026-12-25T12:00:00Z",
    });
    const sUnassignedNew = makeSession({
      num: 3,
      shopId: null,
      createdAt: "2026-12-24T12:00:00Z",
    });
    const sUnassignedOld = makeSession({
      num: 4,
      shopId: null,
      createdAt: "2026-12-11T12:00:00Z",
    });

    const stateA = resolveEntitlementLockState({
      profile: makeProfile({ planTier: "free" }),
      shops: [shop1, shop2],
      sessions: [sShop2, sUnassignedNew, sShop1, sUnassignedOld],
      now: NOW,
    });
    expect(stateA.unlockedSessions.map((s) => s.id).sort()).toEqual(
      [sShop1.id, sUnassignedNew.id].sort()
    );

    // Subcase B: Shop #1 has 3 sessions + 1 newer Chưa gắn shop -> Shop #1's newest 2 win both slots!
    const sShop1Newer = makeSession({
      num: 5,
      shopId: shop1.id,
      createdAt: "2026-12-23T12:00:00Z",
    });
    const sShop1Oldest = makeSession({
      num: 6,
      shopId: shop1.id,
      createdAt: "2026-12-19T12:00:00Z",
    });
    const stateB = resolveEntitlementLockState({
      profile: makeProfile({ planTier: "free" }),
      shops: [shop1, shop2],
      sessions: [
        sUnassignedNew,
        sShop1Newer,
        sShop1,
        sShop1Oldest,
        sShop2,
      ],
      now: NOW,
    });
    expect(stateB.unlockedSessions.map((s) => s.id)).toEqual([
      sShop1Newer.id,
      sShop1.id,
    ]);
    expect(stateB.lockedSessionIds.has(sShop1Oldest.id)).toBe(true);
    expect(stateB.lockedSessionIds.has(sUnassignedNew.id)).toBe(true);
  });

  it("Full Lifecycle: Agency (14 shops, 28 sessions) -> Pro -> Free -> Delete Shop #1 (ZERO Promotion!) -> Delete Locked Shop #2 (Cascade!) -> Re-upgrade Pro -> Agency", () => {
    // Seed 14 shops & 28 sessions (2 per shop) on active Agency
    const shops: ShopRecord[] = [];
    const sessions: AuditSessionRecord[] = [];
    for (let i = 14; i >= 1; i--) {
      const shop = makeShop(
        i,
        `2026-12-${String(i).padStart(2, "0")}T10:00:00.000Z`
      );
      shops.push(shop);
      sessions.push(
        makeSession({
          num: i * 2,
          shopId: shop.id,
          createdAt: `2026-12-${String(i).padStart(2, "0")}T12:00:00.000Z`,
        }),
        makeSession({
          num: i * 2 - 1,
          shopId: shop.id,
          createdAt: `2026-12-${String(i).padStart(2, "0")}T11:00:00.000Z`,
        })
      );
    }

    // 1. Downgrade Agency -> Pro (active): keeps newest 5 shops (14..10) & their 10 sessions; locks 9 older shops (9..1) & 18 sessions
    const afterAgencyToPro = applyPersistentPlanLockTransition({
      profile: makeProfile({
        planTier: "pro",
        planExpiresAt: "2027-01-30T12:00:00.000Z",
      }),
      shops,
      sessions,
      allowUnlock: false,
      stampIso: STAMP_T1,
      now: NOW,
    });
    const proState = resolveEntitlementLockState({
      profile: makeProfile({
        planTier: "pro",
        planExpiresAt: "2027-01-30T12:00:00.000Z",
      }),
      shops: afterAgencyToPro.shops,
      sessions: afterAgencyToPro.sessions,
      now: NOW,
    });
    expect(proState.unlockedShops).toHaveLength(5);
    expect(proState.lockedShops).toHaveLength(9);
    expect(proState.unlockedSessions).toHaveLength(10);
    expect(proState.lockedSessions).toHaveLength(18);
    expect(
      formatShopQuotaBadgeText({
        totalShops: 14,
        unlockedShops: 5,
        lockedShops: 9,
        maxShops: 5,
        isSuperadmin: false,
      })
    ).toBe("Đang dùng 14 / 5 gian hàng (5 mở · 9 đang khóa)");

    // Also verify MultiFile auto-match NEVER suggests a locked shop on Agency -> Pro!
    const matchedLocked = suggestShopForFileName(
      "T11_LeDatQuy3_TikTok.xlsx",
      "tiktok",
      afterAgencyToPro.shops
    );
    expect(matchedLocked?.name).not.toBe("LeDatQuy3");

    // 2. Pro expires (or downgrades Pro -> Free): keeps ONLY Shop #14 (1 shop) & its 2 sessions; locks 13 shops & 26 sessions
    const afterProToFree = applyPersistentPlanLockTransition({
      profile: makeProfile({ planTier: "free" }),
      shops: afterAgencyToPro.shops,
      sessions: afterAgencyToPro.sessions,
      allowUnlock: false,
      stampIso: STAMP_T2,
      now: NOW,
    });
    const freeState = resolveEntitlementLockState({
      profile: makeProfile({ planTier: "free" }),
      shops: afterProToFree.shops,
      sessions: afterProToFree.sessions,
      now: NOW,
    });
    expect(freeState.unlockedShops.map((s) => s.name)).toEqual(["LeDatQuy14"]);
    expect(freeState.lockedShops).toHaveLength(13);
    expect(freeState.unlockedSessions).toHaveLength(2);
    expect(freeState.lockedSessions).toHaveLength(26);
    expect(freeState.cappedFreeSessionIds.size).toBe(2);

    // 3. Rule 3.1 (ZERO PROMOTION): User deletes unlocked Shop #14 (`Shop #1`) on Free!
    // Shop #13..#1 MUST stay 100% locked even if sync-expiry / allowUnlock=false runs again!
    const afterDeleteActiveShop1 = simulateDeleteShopWithLocks({
      shopId: shops[0].id, // LeDatQuy14
      shops: afterProToFree.shops,
      sessions: afterProToFree.sessions,
    });
    const rerunNoPromote = applyPersistentPlanLockTransition({
      profile: makeProfile({ planTier: "free" }),
      shops: afterDeleteActiveShop1.shops,
      sessions: afterDeleteActiveShop1.sessions,
      allowUnlock: false,
      stampIso: STAMP_T2,
      now: NOW,
    });
    const afterDeleteState = resolveEntitlementLockState({
      profile: makeProfile({ planTier: "free" }),
      shops: rerunNoPromote.shops,
      sessions: rerunNoPromote.sessions,
      now: NOW,
    });
    expect(afterDeleteState.unlockedShops).toHaveLength(0);
    expect(afterDeleteState.lockedShops).toHaveLength(13);
    // The 2 already-unlocked sessions of Shop #14 detached to `Chưa gắn shop` and stay <= 2; all 26 locked sessions remain locked!
    expect(afterDeleteState.unlockedSessions).toHaveLength(2);
    expect(afterDeleteState.lockedSessions).toHaveLength(26);

    // 4. Rule 3.2 (NO ORPHAN LEAK): User deletes locked Shop #13 (`shops[1]`)!
    // Its 2 locked child sessions MUST be cascade-deleted (NOT turned into `Chưa gắn shop`)!
    const afterDeleteLockedShop = simulateDeleteShopWithLocks({
      shopId: shops[1].id, // LeDatQuy13 (locked)
      shops: rerunNoPromote.shops,
      sessions: rerunNoPromote.sessions,
    });
    expect(afterDeleteLockedShop.shops).toHaveLength(12);
    expect(afterDeleteLockedShop.sessions).toHaveLength(26); // 28 - 2 cascade-deleted!

    // 5. Re-upgrade Free -> Pro (`allowUnlock: true`): unlocks newest 5 remaining shops (12..8) & their 10 sessions + 2 unassigned = 12 unlocked!
    const afterReUpgradePro = applyPersistentPlanLockTransition({
      profile: makeProfile({
        planTier: "pro",
        planExpiresAt: "2027-03-30T12:00:00.000Z",
      }),
      shops: afterDeleteLockedShop.shops,
      sessions: afterDeleteLockedShop.sessions,
      allowUnlock: true,
      stampIso: STAMP_T2,
      now: NOW,
    });
    const reProState = resolveEntitlementLockState({
      profile: makeProfile({
        planTier: "pro",
        planExpiresAt: "2027-03-30T12:00:00.000Z",
      }),
      shops: afterReUpgradePro.shops,
      sessions: afterReUpgradePro.sessions,
      now: NOW,
    });
    expect(reProState.unlockedShops).toHaveLength(5);
    expect(reProState.lockedShops).toHaveLength(7);
    expect(reProState.unlockedSessions).toHaveLength(12);
    expect(reProState.lockedSessions).toHaveLength(14);

    // 6. Upgrade Pro -> Agency (`allowUnlock: true`): unlocks ALL 12 remaining shops & ALL 26 remaining sessions!
    const afterReUpgradeAgency = applyPersistentPlanLockTransition({
      profile: makeProfile({
        planTier: "agency",
        planExpiresAt: "2027-06-30T12:00:00.000Z",
      }),
      shops: afterReUpgradePro.shops,
      sessions: afterReUpgradePro.sessions,
      allowUnlock: true,
      stampIso: STAMP_T2,
      now: NOW,
    });
    const reAgencyState = resolveEntitlementLockState({
      profile: makeProfile({
        planTier: "agency",
        planExpiresAt: "2027-06-30T12:00:00.000Z",
      }),
      shops: afterReUpgradeAgency.shops,
      sessions: afterReUpgradeAgency.sessions,
      now: NOW,
    });
    expect(reAgencyState.unlockedShops).toHaveLength(12);
    expect(reAgencyState.lockedShops).toHaveLength(0);
    expect(reAgencyState.unlockedSessions).toHaveLength(26);
    expect(reAgencyState.lockedSessions).toHaveLength(0);
  });

  it("Instant Real-Time Expiry Fallback: locks excess shops & sessions 1ms after planExpiresAt even before DB sync-expiry stamps locked_at", () => {
    const shops = [1, 2, 3].map((i) =>
      makeShop(i, `2026-12-0${i}T10:00:00.000Z`, { lockedAt: null })
    );
    const sessions = shops.map((s, idx) =>
      makeSession({
        num: idx + 1,
        shopId: s.id,
        createdAt: `2026-12-0${idx + 1}T12:00:00.000Z`,
        lockedAt: null,
      })
    );

    const stateAfterExpiry = resolveEntitlementLockState({
      profile: makeProfile({
        planTier: "pro",
        planExpiresAt: "2026-12-30T11:59:59.999Z", // expired 1ms before NOW
      }),
      shops,
      sessions,
      now: NOW,
    });

    expect(stateAfterExpiry.limits.effectiveTier).toBe("free");
    expect(stateAfterExpiry.limits.isExpired).toBe(true);
    expect(stateAfterExpiry.unlockedShops).toHaveLength(1);
    expect(stateAfterExpiry.lockedShops).toHaveLength(2);
    expect(stateAfterExpiry.unlockedSessions).toHaveLength(1); // Only Shop #3's 1 session; Shop #1/#2 sessions blocked!
    expect(stateAfterExpiry.lockedSessions).toHaveLength(2);
  });

  it("Section 2 (2A-2): computes 50-order Free slice summary accurately (excludes returned GMV & excludes full-period Ads to prevent artificial negative profit)", () => {
    const session = makeSession({
      num: 1,
      shopId: null,
      createdAt: NOW,
      totalOrders: 100,
      adSpend: 25_000_000, // huge full-period adSpend across 100 orders
    });

    const orders: SavedOrderRecord[] = [];
    for (let i = 1; i <= 80; i++) {
      const isReturned = i % 10 === 0;
      orders.push({
        id: `22222222-2222-2222-2222-${String(i).padStart(12, "0")}`,
        sessionId: session.id,
        orderId: `ORD-${i}`,
        skuCode: "SKU-1",
        productName: "Áo Thun",
        quantity: 1,
        orderStatus: isReturned ? "returned" : "completed",
        rawStatus: isReturned ? "Hoàn tiền" : "Hoàn thành",
        orderDate: "2026-11-10",
        settlementDate: "2026-11-15",
        gmv: 200_000,
        sellerVoucher: 0,
        platformFeeFixed: 10_000,
        platformFeePayment: 5_000,
        platformFeeService: 5_000,
        platformFeeInfra: 3_000,
        totalPlatformFees: 23_000,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 3_000,
        netPayout: isReturned ? -5_000 : 174_000,
        cogs: isReturned ? 0 : 80_000,
        netProfit: isReturned ? -5_000 : 94_000,
        flags: isReturned
          ? [
              {
                code: "RETURN_FEE_LEAK",
                severity: "critical",
                title: "Đơn hoàn sót phí",
                detail: "Sót 5.000đ",
                estimatedLoss: 5_000,
              },
            ]
          : [],
        estimatedLeakAmount: isReturned ? 5_000 : 0,
        ticketStatus: "open",
      });
    }

    // Shuffle input orders to verify deterministic ORDER BY id ASC slicing
    const slice = summarizeCappedOrderSlice({
      session,
      orders: [...orders].reverse(),
      maxOrders: 50,
    });

    // In first 50 orders (1..50): 5 returned (10,20,30,40,50) and 45 completed
    expect(slice.visibleOrders).toBe(50);
    expect(slice.originalTotalOrders).toBe(100);
    expect(slice.completedOrders).toBe(45);
    expect(slice.returnedOrders).toBe(5);
    expect(slice.totalGmv).toBe(45 * 200_000); // 9.000.000₫ (returned GMV excluded!)
    expect(slice.totalNetPayout).toBe(45 * 174_000 + 5 * -5_000); // 7.805.000₫
    expect(slice.totalCogs).toBe(45 * 80_000); // 3.600.000₫
    expect(slice.totalNetProfit).toBe(7_805_000 - 3_600_000); // +4.205.000₫ (NOT -20.795.000₫!)
    expect(slice.flaggedOrdersCount).toBe(5);
    expect(slice.potentialLeakAmount).toBe(25_000);
    expect(slice.excludedFullPeriodAdSpend).toBe(25_000_000);

    // Dashboard KPI aggregation holds awaitingCappedSlices=true until slice arrives, then matches exact 50-order total
    const lockedSess = makeSession({
      num: 2,
      shopId: null,
      createdAt: "2026-11-01T00:00:00Z",
      lockedAt: STAMP_T1,
    });
    const pendingKpis = computeDashboardUnlockedKpis({
      scopedSessions: [session, lockedSess],
      unlockedSessionIds: new Set([session.id]),
      unlockedShopCount: 1,
      lockedShopCount: 13,
      maxOrdersPerSession: 50,
      cappedSlicesById: {},
    });
    expect(pendingKpis.awaitingCappedSlices).toBe(true);
    expect(pendingKpis.totalGmv).toBe(0); // Never flashes 300.000.000₫!

    const resolvedKpis = computeDashboardUnlockedKpis({
      scopedSessions: [session, lockedSess],
      unlockedSessionIds: new Set([session.id]),
      unlockedShopCount: 1,
      lockedShopCount: 13,
      maxOrdersPerSession: 50,
      cappedSlicesById: { [session.id]: slice },
    });
    expect(resolvedKpis.awaitingCappedSlices).toBe(false);
    expect(resolvedKpis.unlockedSessionCount).toBe(1);
    expect(resolvedKpis.lockedSessionCount).toBe(1);
    expect(resolvedKpis.totalGmv).toBe(9_000_000);
    expect(resolvedKpis.totalNetProfit).toBe(4_205_000);
    expect(resolvedKpis.totalLeak).toBe(25_000);
    expect(resolvedKpis.excludedAdSpendTotal).toBe(25_000_000);
  });

  it("Section 4: enforces Gaps #2 (So sánh 2 kỳ), #3 (customColumnMap), and #4 (SKU Cloud read) across Free / Pro / Agency / Superadmin", () => {
    const freeLimits = resolveEffectiveEntitlementLimits(
      makeProfile({ planTier: "free" }),
      NOW
    );
    expect(freeLimits.canComparePeriods).toBe(false);
    expect(freeLimits.canPersistShopColumnMap).toBe(false);
    expect(freeLimits.canReadShopSkuCloud).toBe(false);
    expect(canAccessPlanFeature("free", "user", "canComparePeriods")).toBe(
      false
    );
    expect(canAccessPlanFeature("free", "user", "canSaveShopColumnMap")).toBe(
      false
    );

    const proLimits = resolveEffectiveEntitlementLimits(
      makeProfile({
        planTier: "pro",
        planExpiresAt: "2027-02-01T00:00:00.000Z",
      }),
      NOW
    );
    expect(proLimits.canComparePeriods).toBe(true);
    expect(proLimits.canPersistShopColumnMap).toBe(true);
    expect(proLimits.canReadShopSkuCloud).toBe(true);

    const superadminLimits = resolveEffectiveEntitlementLimits(
      makeProfile({ planTier: "free", role: "superadmin" }),
      NOW
    );
    expect(superadminLimits.canComparePeriods).toBe(true);
    expect(superadminLimits.canPersistShopColumnMap).toBe(true);
    expect(superadminLimits.canReadShopSkuCloud).toBe(true);
  });
});
