import { describe, expect, it } from "vitest";
import type { SkuSummary } from "@/lib/reconcile/types";
import {
  getSkuSetSignature,
  isSkuOrderOutOfSync,
  orderSkusByPinnedCodes,
} from "./sku-order";

function makeSku(skuCode: string, totalNetProfit: number): SkuSummary {
  return {
    skuCode,
    productName: `SP ${skuCode}`,
    orderCount: 2,
    unitsSold: 2,
    returnedOrders: 0,
    totalGmv: 300000,
    totalFees: 50000,
    totalTaxWithheld: 4500,
    totalNetPayout: 245500,
    cogsUnit: 100000,
    totalCogs: 200000,
    totalNetProfit,
    profitMargin: 0.1,
    missingCogs: false,
    isLosingMoney: totalNetProfit < 0,
  };
}

describe("SKU row order stability helpers", () => {
  it("computes an order-independent SKU set signature", () => {
    const listA = [makeSku("SKU-B", 100), makeSku("SKU-A", -50)];
    const listB = [makeSku("SKU-A", 200), makeSku("SKU-B", 100)];
    const listC = [makeSku("SKU-A", 200), makeSku("SKU-C", 50)];

    expect(getSkuSetSignature(listA)).toBe(getSkuSetSignature(listB));
    expect(getSkuSetSignature(listA)).not.toBe(getSkuSetSignature(listC));
    expect(getSkuSetSignature([])).toBe("");
  });

  it("keeps a row pinned at index 0 even when live profit sort moves it to the end", () => {
    const initial = [
      makeSku("SET-THE-THAO-NAM", -120000),
      makeSku("TUI-TOTE-CANVAS", -15000),
      makeSku("AO-POLO-DEN-L", 400000),
    ];
    const pinned = initial.map((s) => s.skuCode);

    // User edits COGS of SET-THE-THAO-NAM -> engine re-sorts it to last place
    const updatedLiveSorted = [
      makeSku("TUI-TOTE-CANVAS", -15000),
      makeSku("AO-POLO-DEN-L", 400000),
      makeSku("SET-THE-THAO-NAM", 500000),
    ];

    const stabilized = orderSkusByPinnedCodes(updatedLiveSorted, pinned);
    expect(stabilized.map((s) => s.skuCode)).toEqual(pinned);
    expect(stabilized[0].totalNetProfit).toBe(500000);
    expect(isSkuOrderOutOfSync(updatedLiveSorted, pinned)).toBe(true);
    expect(isSkuOrderOutOfSync(initial, pinned)).toBe(false);
  });
});
