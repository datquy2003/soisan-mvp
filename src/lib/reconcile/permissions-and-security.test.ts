import { describe, expect, it } from "vitest";
import {
  canAccessPlanFeature,
  PLANS,
  shouldUpgradePlanTier,
} from "@/lib/payments/vietqr";
import { reconcileOrders } from "@/lib/reconcile/engine";
import type { NormalizedOrder } from "@/lib/reconcile/types";
import { POST as sepayWebhookPost } from "@/app/api/webhooks/sepay/route";

describe("Role & Tier Feature Matrix Enforcement (Guest / Free / Pro / Agency / Superadmin)", () => {
  it("locks all paid features strictly for Guest (null) and Free users", () => {
    for (const tier of [null, undefined, "free" as const]) {
      expect(canAccessPlanFeature(tier, "user", "canSaveShopSkuCogs")).toBe(false);
      expect(canAccessPlanFeature(tier, "user", "canTrackTicketStatus")).toBe(false);
      expect(canAccessPlanFeature(tier, "user", "canExportAccountantExcel")).toBe(false);
      expect(canAccessPlanFeature(tier, "user", "canConsolidatedExport")).toBe(false);
      expect(canAccessPlanFeature(tier, "user", "canWhiteLabelExport")).toBe(false);
    }
    expect(PLANS.free.monthlyOrderLimit).toBe(50);
    expect(PLANS.free.maxShops).toBe(1);
    expect(PLANS.free.maxSavedSessions).toBe(2);
  });

  it("caps Free/Guest reconciliation strictly at 50 orders per file", () => {
    const orders: NormalizedOrder[] = Array.from({ length: 65 }, (_, i) => ({
      orderId: `261201ORD${String(i + 1).padStart(3, "0")}`,
      orderDate: "2026-12-01",
      settlementDate: "2026-12-05",
      skuCode: "SKU-FREE-TEST",
      productName: "Sản phẩm test giới hạn Free",
      quantity: 1,
      rawStatus: "Hoàn thành",
      orderStatus: "completed",
      gmv: 100000,
      sellerVoucher: 0,
      platformFeeFixed: 8000,
      platformFeePayment: 4000,
      platformFeeService: 6000,
      platformFeeInfra: 3000,
      affiliateFee: 0,
      shippingDiff: 0,
      taxWithheld: 1500,
      netPayout: 77500,
    }));

    const freeRes = reconcileOrders(orders, {
      platform: "shopee",
      guestRowLimit: PLANS.free.monthlyOrderLimit,
    });
    expect(freeRes.summary.totalOrders).toBe(50);
    expect(freeRes.orders).toHaveLength(50);
    expect(freeRes.summary.truncatedByGuestLimit).toBe(true);
    expect(freeRes.summary.originalRowCount).toBe(65);

    const paidRes = reconcileOrders(orders, {
      platform: "shopee",
      guestRowLimit: null,
    });
    expect(paidRes.summary.totalOrders).toBe(65);
    expect(paidRes.summary.truncatedByGuestLimit).toBe(false);
  });

  it("grants Pro features to Pro tier while keeping Agency-exclusive features locked", () => {
    expect(canAccessPlanFeature("pro", "user", "canSaveShopSkuCogs")).toBe(true);
    expect(canAccessPlanFeature("pro", "user", "canTrackTicketStatus")).toBe(true);
    expect(canAccessPlanFeature("pro", "user", "canExportAccountantExcel")).toBe(true);
    expect(canAccessPlanFeature("pro", "user", "canConsolidatedExport")).toBe(false);
    expect(canAccessPlanFeature("pro", "user", "canWhiteLabelExport")).toBe(false);
    expect(PLANS.pro.maxShops).toBe(5);
    expect(PLANS.pro.priceVnd).toBe(100000);
  });

  it("grants full Agency features including Multi-shop Consolidated Export & White-label", () => {
    expect(canAccessPlanFeature("agency", "user", "canSaveShopSkuCogs")).toBe(true);
    expect(canAccessPlanFeature("agency", "user", "canTrackTicketStatus")).toBe(true);
    expect(canAccessPlanFeature("agency", "user", "canExportAccountantExcel")).toBe(true);
    expect(canAccessPlanFeature("agency", "user", "canConsolidatedExport")).toBe(true);
    expect(canAccessPlanFeature("agency", "user", "canWhiteLabelExport")).toBe(true);
    expect(PLANS.agency.maxShops).toBe(15);
    expect(PLANS.agency.priceVnd).toBe(200000);
  });

  it("grants Superadmin unrestricted access regardless of base planTier", () => {
    expect(canAccessPlanFeature("free", "superadmin", "canSaveShopSkuCogs")).toBe(true);
    expect(canAccessPlanFeature("free", "superadmin", "canTrackTicketStatus")).toBe(true);
    expect(canAccessPlanFeature("free", "superadmin", "canExportAccountantExcel")).toBe(true);
    expect(canAccessPlanFeature("free", "superadmin", "canConsolidatedExport")).toBe(true);
    expect(canAccessPlanFeature("free", "superadmin", "canWhiteLabelExport")).toBe(true);
  });

  it("prevents accidental plan downgrade (Agency -> Pro) in webhook logic", () => {
    expect(shouldUpgradePlanTier("free", "pro")).toBe(true);
    expect(shouldUpgradePlanTier("free", "agency")).toBe(true);
    expect(shouldUpgradePlanTier("pro", "pro")).toBe(true);
    expect(shouldUpgradePlanTier("pro", "agency")).toBe(true);
    expect(shouldUpgradePlanTier("agency", "agency")).toBe(true);
    // Crucial anti-downgrade check:
    expect(shouldUpgradePlanTier("agency", "pro")).toBe(false);
  });
});

describe("SePay Webhook Endpoint Security", () => {
  it("rejects unauthorized webhook calls without valid SEPAY_WEBHOOK_SECRET", async () => {
    process.env.SEPAY_WEBHOOK_SECRET = "test_secret_abc";
    const req = new Request("https://soisan-mvp.vercel.app/api/webhooks/sepay", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Apikey wrong_key",
      },
      body: JSON.stringify({ transferType: "in", transferAmount: 5000 }),
    });

    const res = await sepayWebhookPost(req);
    expect(res.status).toBe(401);
  });
});
