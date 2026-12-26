import { describe, expect, it } from "vitest";
import type { AuditSessionRecord } from "@/lib/db/types";
import type { ReconciliationSummary, SkuSummary } from "@/lib/reconcile/types";
import {
  buildZaloSummaryText,
  compareAuditSessions,
  validateSessionRename,
} from "@/lib/reconcile/report-summary";

function makeSummary(
  overrides: Partial<ReconciliationSummary> = {}
): ReconciliationSummary {
  return {
    platform: "shopee",
    totalOrders: 120,
    truncatedByGuestLimit: false,
    originalRowCount: 120,
    completedOrders: 112,
    returnedOrders: 8,
    cancelledOrders: 0,
    adjustmentCount: 0,
    adjustmentCompensationTotal: 0,
    adjustmentDeductionTotal: 0,
    adjustmentNetTotal: 0,
    totalGmv: 100_000_000,
    returnedGmv: 0,
    totalSellerVoucher: 2_000_000,
    totalSellerCoinCashback: 0,
    totalReturnFee: 300_000,
    totalPlatformSubsidy: 0,
    totalPlatformFeeFixed: 8_000_000,
    totalPlatformFeePayment: 4_000_000,
    totalPlatformFeeService: 6_000_000,
    totalPlatformFeeInfra: 360_000,
    totalPlatformFees: 18_360_000,
    totalAffiliateFee: 1_640_000,
    totalShippingLoss: 500_000,
    totalTaxWithheld: 1_500_000,
    totalExpectedNetPayout: 76_500_000,
    totalNetPayout: 76_000_000,
    totalPayoutDiscrepancy: 500_000,
    payoutMismatchCount: 2,
    totalCogs: 50_000_000,
    adSpend: 5_000_000,
    totalNetProfit: 21_000_000,
    netMargin: 0.21,
    flaggedOrdersCount: 5,
    criticalFlagCount: 2,
    potentialLeakAmount: 1_250_000,
    missingCogsSkuCount: 0,
    periodStart: "01/11/2026",
    periodEnd: "30/11/2026",
    ...overrides,
  };
}

function makeSku(overrides: Partial<SkuSummary> = {}): SkuSummary {
  return {
    skuCode: "SKU-A",
    productName: "Sản phẩm A",
    orderCount: 10,
    unitsSold: 12,
    returnedOrders: 1,
    totalGmv: 3_000_000,
    totalFees: 700_000,
    totalTaxWithheld: 45_000,
    totalNetPayout: 2_255_000,
    cogsUnit: 250_000,
    totalCogs: 3_000_000,
    totalNetProfit: -745_000,
    profitMargin: -0.248,
    isLosingMoney: true,
    missingCogs: false,
    ...overrides,
  };
}

function makeSession(
  overrides: Partial<AuditSessionRecord> = {}
): AuditSessionRecord {
  return {
    id: "sess-a",
    shopId: "shop-1",
    shopName: "Shop Minh Anh",
    userId: "user-1",
    platform: "shopee",
    fileName: "T10_Shopee.xlsx",
    periodStart: "01/10/2026",
    periodEnd: "31/10/2026",
    totalOrders: 100,
    completedOrders: 94,
    returnedOrders: 6,
    totalGmv: 100_000_000,
    totalSellerVoucher: 1_000_000,
    totalFees: 18_000_000,
    totalAffiliateFee: 2_000_000,
    totalShippingLoss: 300_000,
    totalTaxWithheld: 1_500_000,
    totalNetPayout: 75_000_000,
    totalCogs: 45_000_000,
    adSpend: 5_000_000,
    totalNetProfit: 25_000_000,
    flaggedOrdersCount: 6,
    potentialLeakAmount: 1_500_000,
    createdAt: "2026-11-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("report-summary", () => {
  it("formats concise Zalo summary with key metrics and top losing SKUs", () => {
    const text = buildZaloSummaryText({
      title: "LeDatQuy Shopee T11",
      platform: "shopee",
      summary: makeSummary(),
      skuSummaries: [
        makeSku({ skuCode: "LO-NHIEU", totalNetProfit: -900_000, orderCount: 8 }),
        makeSku({ skuCode: "LAI-TOT", totalNetProfit: 2_400_000, isLosingMoney: false }),
        makeSku({ skuCode: "LO-NHE", totalNetProfit: -120_000, orderCount: 3 }),
      ],
    });

    expect(text).toContain("BÁO CÁO ĐỐI SOÁT SOISÀN — LeDatQuy Shopee T11");
    expect(text).toContain("Shopee VN");
    expect(text).toContain("01/11/2026 → 30/11/2026");
    expect(text).toContain("20,0% GMV");
    expect(text).toContain("76,0% GMV");
    expect(text).toContain("Top SKU đang lỗ nặng");
    expect(text).toContain("LO-NHIEU");
    expect(text).not.toContain("LAI-TOT");
  });

  it("keeps red-flag potentialLeakAmount separate from overdueHeldAmount (no double-counting)", () => {
    const text = buildZaloSummaryText({
      title: "Demo Shopee",
      platform: "shopee",
      summary: makeSummary({
        flaggedOrdersCount: 13,
        potentialLeakAmount: 461_255,
      }),
      unsettledResult: {
        fileName: "orders.xlsx",
        referenceDate: "2026-12-24",
        overdueThresholdDays: 15,
        totalOrderReportRows: 26,
        alreadySettledCount: 22,
        cancelledIgnoredCount: 0,
        overdueHeldCount: 2,
        overdueHeldAmount: 1_156_000,
        pendingNormalCount: 2,
        pendingNormalAmount: 420_000,
        totalUnsettledCount: 4,
        totalUnsettledAmount: 1_576_000,
        overdueOrders: [],
        pendingNormalOrders: [],
      },
    });

    expect(text).toContain("Thất thoát ước tính 461.255₫");
    expect(text).toContain("Đơn giam tiền >15 ngày: 2 đơn (1.156.000₫)");
    expect(text).not.toContain("1.617.255₫");
  });

  it("compares two audit sessions and flags improvements accurately", () => {
    const sessA = makeSession();
    const sessB = makeSession({
      id: "sess-b",
      fileName: "T11_Shopee.xlsx",
      totalGmv: 120_000_000,
      totalFees: 19_200_000,
      totalAffiliateFee: 2_400_000, // 21.6M / 120M = 18.0% vs 20.0% (-2.0 pts)
      totalNetPayout: 94_000_000,
      totalNetProfit: 32_000_000,
      flaggedOrdersCount: 3,
      potentialLeakAmount: 600_000,
    });

    const cmp = compareAuditSessions(sessA, sessB);
    const byId = Object.fromEntries(cmp.metrics.map((m) => [m.id, m]));

    expect(byId.gmv.delta).toBe(20_000_000);
    expect(byId.gmv.pctChange).toBeCloseTo(20, 4);
    expect(byId.gmv.isImprovement).toBe(true);

    expect(byId.feeRatioPct.valueA).toBeCloseTo(20, 4);
    expect(byId.feeRatioPct.valueB).toBeCloseTo(18, 4);
    expect(byId.feeRatioPct.delta).toBeCloseTo(-2, 4);
    expect(byId.feeRatioPct.isImprovement).toBe(true);

    expect(byId.flaggedOrders.delta).toBe(-3);
    expect(byId.flaggedOrders.isImprovement).toBe(true);

    expect(byId.leakAmount.delta).toBe(-900_000);
    expect(byId.leakAmount.isImprovement).toBe(true);
  });

  it("validates session rename strings", () => {
    expect(validateSessionRename("  ")).toEqual({
      ok: false,
      error: "Tên phiên đối soát cần ít nhất 2 ký tự.",
    });
    expect(validateSessionRename("a".repeat(121))).toEqual({
      ok: false,
      error: "Tên phiên đối soát tối đa 120 ký tự.",
    });
    expect(validateSessionRename("  Shopee   Tháng 12  ")).toEqual({
      ok: true,
      value: "Shopee Tháng 12",
    });
  });
});
