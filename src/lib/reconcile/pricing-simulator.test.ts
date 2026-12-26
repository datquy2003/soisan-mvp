import { describe, expect, it } from "vitest";
import type { SkuSummary } from "@/lib/reconcile/types";
import {
  calculateSkuPricing,
  deriveDefaultShopFeePct,
  extractSkuPricingPreset,
} from "@/lib/reconcile/pricing-simulator";

describe("pricing-simulator", () => {
  it("calculates exact break-even price, target margin price, and gap from current price", () => {
    // Fixed cost = 100,000 + 3,000 = 103,000
    // Variable = 20% fee + 10% ads + 0% return = 30%
    // Break-even exact = 103,000 / 0.70 = 147,142.85 -> 148,000
    // Target margin 20% => denom = 50% => exact = 206,000 -> 206,000
    const res = calculateSkuPricing({
      cogsUnit: 100_000,
      fixedFeePerOrder: 3_000,
      platformFeeAndTaxPct: 20,
      adsPct: 10,
      returnRatePct: 0,
      targetNetMarginPct: 20,
      currentSellingPrice: 140_000,
    });

    expect(res.fixedCostPerUnit).toBe(103_000);
    expect(res.totalVariablePct).toBe(30);
    expect(res.breakEvenFeasible).toBe(true);
    expect(res.breakEvenPrice).toBe(148_000);
    expect(res.targetFeasible).toBe(true);
    expect(res.targetPrice).toBe(206_000);
    expect(res.profitAtTargetPrice).toBe(41_200);
    expect(res.currentNetProfitPerUnit).toBe(-5_000);
    expect(res.gapToBreakEven).toBe(8_000);
    expect(res.gapToTarget).toBe(66_000);
  });

  it("handles infeasible >=100% variable + target margin safely without NaN or Infinity", () => {
    const res = calculateSkuPricing({
      cogsUnit: 80_000,
      fixedFeePerOrder: 3_000,
      platformFeeAndTaxPct: 60,
      adsPct: 40,
      returnRatePct: 5,
      targetNetMarginPct: 15,
    });

    expect(res.breakEvenFeasible).toBe(false);
    expect(res.breakEvenPrice).toBeNull();
    expect(res.targetFeasible).toBe(false);
    expect(res.targetPrice).toBeNull();

    // Break-even feasible (85%), target 20% infeasible (105%)
    const partial = calculateSkuPricing({
      cogsUnit: 80_000,
      fixedFeePerOrder: 0,
      platformFeeAndTaxPct: 50,
      adsPct: 35,
      returnRatePct: 0,
      targetNetMarginPct: 20,
    });
    expect(partial.breakEvenFeasible).toBe(true);
    expect(partial.breakEvenPrice).toBe(534_000); // ceil(80,000 / 0.15 = 533,333.3) -> 534,000
    expect(partial.targetFeasible).toBe(false);
    expect(partial.targetPrice).toBeNull();
  });

  it("derives weighted shop fee percentage and SKU row preset accurately", () => {
    const skus: SkuSummary[] = [
      {
        skuCode: "AO-01",
        productName: "Áo thun",
        orderCount: 10,
        unitsSold: 10,
        returnedOrders: 1,
        totalGmv: 2_000_000,
        totalFees: 400_000,
        totalTaxWithheld: 30_000,
        totalNetPayout: 1_570_000,
        cogsUnit: 120_000,
        totalCogs: 1_200_000,
        totalNetProfit: 370_000,
        profitMargin: 0.185,
        isLosingMoney: false,
        missingCogs: false,
      },
      {
        skuCode: "QUAN-02",
        productName: "Quần jeans",
        orderCount: 10,
        unitsSold: 10,
        returnedOrders: 0,
        totalGmv: 3_000_000,
        totalFees: 555_000,
        totalTaxWithheld: 45_000,
        totalNetPayout: 2_400_000,
        cogsUnit: null,
        totalCogs: 0,
        totalNetProfit: 2_400_000,
        profitMargin: 0.8,
        isLosingMoney: false,
        missingCogs: true,
      },
    ];

    // Total GMV 5M, Total Fee+Tax = 430k + 600k = 1.03M => 20.6%
    const shopFee = deriveDefaultShopFeePct(skus);
    expect(shopFee).toBe(20.6);

    const preset = extractSkuPricingPreset(skus[0], shopFee);
    expect(preset).toEqual({
      skuCode: "AO-01",
      productName: "Áo thun",
      cogsUnit: 120_000,
      platformFeeAndTaxPct: 21.5,
      returnRatePct: 10,
      currentSellingPrice: 200_000,
    });
  });

  it("computes exact unit selling price from completed GMV / unitsSold even with returned orders", () => {
    const skuWithReturns: SkuSummary = {
      skuCode: "QUAN-01",
      productName: "Quần Kaki",
      orderCount: 4, // 2 completed (3 units) + 2 returned
      unitsSold: 3,
      returnedOrders: 2,
      totalGmv: 900_000, // completed GMV only -> 300,000đ/SP
      returnedGmv: 600_000,
      totalFees: 210_000,
      totalTaxWithheld: 13_500,
      totalNetPayout: 636_500,
      cogsUnit: 160_000,
      totalCogs: 480_000,
      totalNetProfit: 156_500,
      profitMargin: 156_500 / 900_000,
      isLosingMoney: false,
      missingCogs: false,
    };

    const preset = extractSkuPricingPreset(skuWithReturns, 20);
    expect(preset.currentSellingPrice).toBe(300_000);
    expect(preset.returnRatePct).toBe(50);

    // SKU with zero completed unitsSold should not fabricate a selling price
    const allReturnedPreset = extractSkuPricingPreset(
      { ...skuWithReturns, unitsSold: 0, totalGmv: 0 },
      20
    );
    expect(allReturnedPreset.currentSellingPrice).toBe(0);
    expect(allReturnedPreset.platformFeeAndTaxPct).toBe(20);
  });
});
