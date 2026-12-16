import type { SkuSummary } from "@/lib/reconcile/types";

export interface PricingSimulatorInput {
  cogsUnit: number;
  fixedFeePerOrder: number;
  platformFeeAndTaxPct: number;
  adsPct: number;
  returnRatePct: number;
  targetNetMarginPct: number;
  currentSellingPrice?: number | null;
}

export interface PricingSimulatorResult {
  fixedCostPerUnit: number;
  totalVariablePct: number;
  breakEvenFeasible: boolean;
  exactBreakEvenPrice: number | null;
  breakEvenPrice: number | null;
  targetFeasible: boolean;
  exactTargetPrice: number | null;
  targetPrice: number | null;
  profitAtTargetPrice: number | null;
  currentNetProfitPerUnit: number | null;
  currentNetMarginPct: number | null;
  gapToBreakEven: number | null;
  gapToTarget: number | null;
}

function roundUpToThousand(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.ceil((value - 1e-6) / 1000) * 1000;
}

/**
 * Pure pricing & break-even calculator for Shopee / TikTok Shop SKUs.
 *
 * Price model:
 * NetProfit(P) = P * (1 - (platformFeeAndTaxPct + adsPct + returnRatePct) / 100) - (cogsUnit + fixedFeePerOrder)
 */
export function calculateSkuPricing(
  input: PricingSimulatorInput
): PricingSimulatorResult {
  const cogsUnit = Math.max(0, Number(input.cogsUnit) || 0);
  const fixedFeePerOrder = Math.max(0, Number(input.fixedFeePerOrder) || 0);
  const platformFeeAndTaxPct = Math.min(
    99.9,
    Math.max(0, Number(input.platformFeeAndTaxPct) || 0)
  );
  const adsPct = Math.min(99.9, Math.max(0, Number(input.adsPct) || 0));
  const returnRatePct = Math.min(
    99.9,
    Math.max(0, Number(input.returnRatePct) || 0)
  );
  const targetNetMarginPct = Math.min(
    95,
    Math.max(0, Number(input.targetNetMarginPct) || 0)
  );
  const currentPrice =
    input.currentSellingPrice && input.currentSellingPrice > 0
      ? Math.round(input.currentSellingPrice)
      : null;

  const fixedCostPerUnit = cogsUnit + fixedFeePerOrder;
  const totalVariablePct = Number(
    (platformFeeAndTaxPct + adsPct + returnRatePct).toFixed(2)
  );

  const breakEvenDenominator = 100 - totalVariablePct;
  const breakEvenFeasible = breakEvenDenominator > 0.01;
  const exactBreakEvenPrice = breakEvenFeasible
    ? fixedCostPerUnit / (breakEvenDenominator / 100)
    : null;
  const breakEvenPrice =
    exactBreakEvenPrice !== null ? roundUpToThousand(exactBreakEvenPrice) : null;

  const targetDenominator = 100 - (totalVariablePct + targetNetMarginPct);
  const targetFeasible = targetDenominator > 0.01;
  const exactTargetPrice = targetFeasible
    ? fixedCostPerUnit / (targetDenominator / 100)
    : null;
  const targetPrice =
    exactTargetPrice !== null ? roundUpToThousand(exactTargetPrice) : null;
  const profitAtTargetPrice =
    targetPrice !== null
      ? Math.round(
          targetPrice * (1 - totalVariablePct / 100) - fixedCostPerUnit
        )
      : null;

  let currentNetProfitPerUnit: number | null = null;
  let currentNetMarginPct: number | null = null;
  let gapToBreakEven: number | null = null;
  let gapToTarget: number | null = null;

  if (currentPrice !== null) {
    currentNetProfitPerUnit = Math.round(
      currentPrice * (1 - totalVariablePct / 100) - fixedCostPerUnit
    );
    currentNetMarginPct = Number(
      ((currentNetProfitPerUnit / currentPrice) * 100).toFixed(1)
    );
    if (breakEvenPrice !== null) {
      gapToBreakEven = breakEvenPrice - currentPrice;
    }
    if (targetPrice !== null) {
      gapToTarget = targetPrice - currentPrice;
    }
  }

  return {
    fixedCostPerUnit,
    totalVariablePct,
    breakEvenFeasible,
    exactBreakEvenPrice,
    breakEvenPrice,
    targetFeasible,
    exactTargetPrice,
    targetPrice,
    profitAtTargetPrice,
    currentNetProfitPerUnit,
    currentNetMarginPct,
    gapToBreakEven,
    gapToTarget,
  };
}

/**
 * Computes weighted average (Fees + Tax) / GMV across all SKUs in the current audit session.
 */
export function deriveDefaultShopFeePct(skuSummaries: SkuSummary[]): number {
  let gmv = 0;
  let cost = 0;
  for (const s of skuSummaries) {
    if (s.totalGmv > 0) {
      gmv += s.totalGmv;
      cost += s.totalFees + s.totalTaxWithheld;
    }
  }
  if (gmv <= 0) return 20;
  const pct = (cost / gmv) * 100;
  return Number(Math.min(80, Math.max(0, pct)).toFixed(1));
}

export interface SkuPricingPreset {
  skuCode: string;
  productName: string;
  cogsUnit: number;
  platformFeeAndTaxPct: number;
  returnRatePct: number;
  currentSellingPrice: number;
}

export function extractSkuPricingPreset(
  sku: SkuSummary,
  fallbackFeePct: number
): SkuPricingPreset {
  const units = Math.max(sku.unitsSold, sku.orderCount, 1);
  const currentSellingPrice =
    sku.totalGmv > 0 ? Math.round(sku.totalGmv / units) : 0;
  const platformFeeAndTaxPct =
    sku.totalGmv > 0
      ? Number(
          Math.min(
            80,
            Math.max(
              0,
              ((sku.totalFees + sku.totalTaxWithheld) / sku.totalGmv) * 100
            )
          ).toFixed(1)
        )
      : fallbackFeePct;
  const returnRatePct =
    sku.orderCount > 0
      ? Number(
          Math.min(50, (sku.returnedOrders / sku.orderCount) * 100).toFixed(1)
        )
      : 0;

  return {
    skuCode: sku.skuCode,
    productName: sku.productName,
    cogsUnit: sku.cogsUnit !== null ? sku.cogsUnit : 0,
    platformFeeAndTaxPct,
    returnRatePct,
    currentSellingPrice,
  };
}
