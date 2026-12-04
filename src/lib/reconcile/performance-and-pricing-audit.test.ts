import { describe, expect, it, beforeEach } from "vitest";
import { deriveAdminAccountStatus, PLANS } from "@/lib/payments/vietqr";
import {
  filterOrdersByDateRange,
  reconcileOrders,
} from "@/lib/reconcile/engine";
import { SAMPLE_SKU_COSTS } from "@/lib/samples/generator";
import type { NormalizedOrder } from "@/lib/reconcile/types";
import {
  createShop,
  deleteAuditSession,
  deleteShop,
  getCurrentProfile,
  invalidateAllClientCaches,
  listAuditSessions,
  listAuditSessionsByShop,
  listShops,
  peekCachedAdminSnapshot,
  peekCachedProfile,
  peekCachedSessionDetail,
  peekCachedSessions,
  peekCachedShops,
  saveAuditSession,
  signOutUser,
  simulateLocalProUpgrade,
} from "@/lib/db/audit-service";

describe("Pricing Hero Feature Highlight Across All 3 Plans (Free / Pro / Agency)", () => {
  it("explicitly showcases 'Bắt đơn giao xong bị giam tiền quá 15 ngày' on Free, Pro, and Agency cards", () => {
    const targetPhrase = "Bắt đơn giao xong bị giam tiền quá 15 ngày";

    expect(
      PLANS.free.features.some((f) => f.includes(targetPhrase))
    ).toBe(true);
    expect(
      PLANS.pro.features.some((f) => f.includes(targetPhrase))
    ).toBe(true);
    expect(
      PLANS.agency.features.some((f) => f.includes(targetPhrase))
    ).toBe(true);
  });
});

describe("SWR Cache Consistency, Quota Enforcement & End-to-End Lifecycle (User -> Pro -> Agency -> Admin)", () => {
  beforeEach(() => {
    invalidateAllClientCaches();
  });

  it("populates 0ms SWR cache on read, mutates synchronously on write, and wipes cleanly on invalidation", async () => {
    expect(peekCachedProfile()).toBeNull();
    expect(peekCachedShops()).toBeNull();

    const prof = await getCurrentProfile();
    expect(prof).not.toBeNull();
    expect(peekCachedProfile()?.email).toBe("demo@soisan.vn");

    const initialShops = await listShops();
    expect(Array.isArray(initialShops)).toBe(true);
    expect(peekCachedShops()).toEqual(initialShops);

    // Create a shop -> cache updates immediately without needing extra fetch
    const createdShop = await createShop("Shop Thời Trang Test", "shopee");
    expect(peekCachedShops()?.some((s) => s.id === createdShop.id)).toBe(true);

    // Save an audit session tied to this shop -> session & detail caches populate immediately
    const sampleOrder: NormalizedOrder = {
      orderId: "ORD-PERF-001",
      skuCode: "AO-POLO-DEN-L",
      productName: "Áo Polo Nam",
      quantity: 1,
      orderDate: "2026-11-10",
      settlementDate: "2026-11-15",
      orderStatus: "completed",
      rawStatus: "Hoàn thành",
      gmv: 289000,
      sellerVoucher: 10000,
      platformFeeFixed: 20000,
      platformFeePayment: 12000,
      platformFeeService: 15000,
      platformFeeInfra: 3000,
      affiliateFee: 14000,
      shippingDiff: 0,
      taxWithheld: 4335,
      netPayout: 210665,
    };
    const recResult = reconcileOrders([sampleOrder], {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
    });

    const saved = await saveAuditSession({
      shopId: createdShop.id,
      shopName: createdShop.name,
      fileName: "test_perf.xlsx",
      result: recResult,
    });

    expect(peekCachedSessions()?.some((s) => s.id === saved.id)).toBe(true);
    expect(peekCachedSessionDetail(saved.id)?.orders.length).toBe(1);

    const byShop = await listAuditSessionsByShop(createdShop.id);
    expect(byShop.some((s) => s.id === saved.id)).toBe(true);

    // Delete session & shop -> caches evict immediately
    await deleteAuditSession(saved.id);
    expect(peekCachedSessions()?.some((s) => s.id === saved.id)).toBe(false);
    expect(peekCachedSessionDetail(saved.id)).toBeNull();

    await deleteShop(createdShop.id);
    expect(peekCachedShops()?.some((s) => s.id === createdShop.id)).toBe(false);

    // Upgrade simulation updates profileCache immediately
    const upgraded = simulateLocalProUpgrade("agency", 12);
    expect(upgraded.planTier).toBe("agency");
    expect(peekCachedProfile()?.planTier).toBe("agency");

    // Full sign-out clears EVERY cache cleanly (profile, shops, sessions, admin snapshot)
    await signOutUser();
    expect(peekCachedProfile()).toBeNull();
    expect(peekCachedShops()).toBeNull();
    expect(peekCachedSessions()).toBeNull();
    expect(peekCachedAdminSnapshot()).toBeNull();

    // Ensure listAuditSessions still recovers cleanly after cache clear
    const afterClear = await listAuditSessions();
    expect(Array.isArray(afterClear)).toBe(true);
  });

  it("classifies Admin account status accurately: Banned > Chưa xác minh > Hoạt động", () => {
    const unverified = deriveAdminAccountStatus({
      isBanned: false,
      isEmailVerified: false,
    });
    expect(unverified.key).toBe("unverified");
    expect(unverified.label).toBe("Chưa xác minh");

    const active = deriveAdminAccountStatus({
      isBanned: false,
      isEmailVerified: true,
    });
    expect(active.key).toBe("active");
    expect(active.label).toBe("Hoạt động");

    // Banned overrides unverified
    const bannedUnverified = deriveAdminAccountStatus({
      isBanned: true,
      isEmailVerified: false,
    });
    expect(bannedUnverified.key).toBe("banned");
    expect(bannedUnverified.label).toBe("ĐÃ KHÓA (BANNED)");
  });
});

describe("High-Volume Scalability Benchmark (5,000 Orders Reconciliation & Date Filtering)", () => {
  it("reconciles and date-filters 5,000 orders in under 250ms with exact mathematical accuracy", () => {
    const skuKeys = Object.keys(SAMPLE_SKU_COSTS);
    const largeDataset: NormalizedOrder[] = [];

    for (let i = 0; i < 5000; i++) {
      const day = String((i % 28) + 1).padStart(2, "0");
      const isReturn = i % 25 === 0;
      const isAdjustment = i % 250 === 1;
      const gmv = isAdjustment ? 0 : 250000 + (i % 5) * 50000;
      const fixedFee = isAdjustment ? 0 : Math.round(gmv * 0.08);
      const paymentFee = isAdjustment ? 0 : Math.round(gmv * 0.05);
      const serviceFee = isAdjustment ? 0 : Math.round(gmv * 0.06);
      const infraFee = isAdjustment ? 0 : 3000;
      const affFee = isAdjustment ? 0 : i % 3 === 0 ? Math.round(gmv * 0.1) : 0;
      const shipDiff = i % 20 === 0 ? -18000 : 0;
      const tax = isAdjustment ? 0 : Math.round(gmv * 0.015);
      const netPayout = isAdjustment
        ? i % 500 === 1
          ? 50000
          : -30000
        : isReturn
          ? -(fixedFee + Math.abs(shipDiff))
          : gmv -
            fixedFee -
            paymentFee -
            serviceFee -
            infraFee -
            affFee +
            shipDiff -
            tax;

      largeDataset.push({
        orderId: `BIG-ORD-${String(i + 1).padStart(5, "0")}`,
        skuCode: skuKeys[i % skuKeys.length],
        productName: `Sản phẩm #${(i % skuKeys.length) + 1}`,
        quantity: (i % 2) + 1,
        orderDate: `2026-11-${day}`,
        settlementDate: `2026-11-${day}`,
        orderStatus: isAdjustment
          ? "adjustment"
          : isReturn
            ? "returned"
            : "completed",
        rawStatus: isAdjustment
          ? "Điều chỉnh đền bù"
          : isReturn
            ? "Trả hàng/Hoàn tiền"
            : "Hoàn thành",
        gmv,
        sellerVoucher: 0,
        platformFeeFixed: fixedFee,
        platformFeePayment: paymentFee,
        platformFeeService: serviceFee,
        platformFeeInfra: infraFee,
        affiliateFee: affFee,
        shippingDiff: shipDiff,
        taxWithheld: tax,
        netPayout,
      });
    }

    const t0 = performance.now();
    const filtered15d = filterOrdersByDateRange(largeDataset, {
      field: "settlementDate",
      preset: "15d",
      fromDate: "",
      toDate: "",
    });
    const fullResult = reconcileOrders(largeDataset, {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
      adSpend: 5_000_000,
    });
    const elapsedMs = performance.now() - t0;

    expect(fullResult.summary.totalOrders).toBe(5000);
    expect(filtered15d.length).toBeGreaterThan(2000);
    expect(filtered15d.length).toBeLessThan(5000);
    expect(fullResult.dailyTrends.length).toBe(28);
    expect(fullResult.summary.adjustmentCount).toBe(20);
    expect(fullResult.summary.totalNetProfit).toBe(
      fullResult.summary.totalNetPayout -
        fullResult.summary.totalCogs -
        fullResult.summary.adSpend
    );
    // Must stay blazingly fast (< 250ms for 5,000 orders)
    expect(elapsedMs).toBeLessThan(250);
  });
});
