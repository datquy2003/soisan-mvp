import { describe, expect, it } from "vitest";
import {
  canAccessPlanFeature,
  PLANS,
  shouldUpgradePlanTier,
} from "@/lib/payments/vietqr";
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
    expect(PLANS.free.monthlyOrderLimit).toBe(100);
    expect(PLANS.free.maxShops).toBe(1);
    expect(PLANS.free.maxSavedSessions).toBe(2);
  });

  it("grants Pro features to Pro tier while keeping Agency-exclusive features locked", () => {
    expect(canAccessPlanFeature("pro", "user", "canSaveShopSkuCogs")).toBe(true);
    expect(canAccessPlanFeature("pro", "user", "canTrackTicketStatus")).toBe(true);
    expect(canAccessPlanFeature("pro", "user", "canExportAccountantExcel")).toBe(true);
    expect(canAccessPlanFeature("pro", "user", "canConsolidatedExport")).toBe(false);
    expect(canAccessPlanFeature("pro", "user", "canWhiteLabelExport")).toBe(false);
    expect(PLANS.pro.maxShops).toBe(3);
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
