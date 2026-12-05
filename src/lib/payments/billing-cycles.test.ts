import { describe, expect, it } from "vitest";
import {
  addExactMonths,
  calculateCyclePrice,
  computeSubscriptionWindow,
  evaluatePlanExpiry,
  EXPIRY_WARNING_THRESHOLD_MS,
  inferPlanCycleInfo,
  resolveInitialPricingHydration,
} from "@/lib/payments/vietqr";

describe("Rule 1 & Rule 2: Multi-Month Pricing & Strictly One-Time 1st-Month Promo", () => {
  it("calculates exact Pro prices (base 100.000đ/month) for 1st-time vs repeat users across 1/3/6/12m", () => {
    // 1 month FIRST TIME: -30% -> 70.000đ
    const p1First = calculateCyclePrice("pro", 1, true);
    expect(p1First.originalTotalVnd).toBe(100000);
    expect(p1First.discountPct).toBe(30);
    expect(p1First.discountAmountVnd).toBe(30000);
    expect(p1First.finalTotalVnd).toBe(70000);
    expect(p1First.isFirstMonthPromo).toBe(true);

    // 1 month REPEAT (2nd+ time): 0% -> full 100.000đ!
    const p1Repeat = calculateCyclePrice("pro", 1, false);
    expect(p1Repeat.originalTotalVnd).toBe(100000);
    expect(p1Repeat.discountPct).toBe(0);
    expect(p1Repeat.discountAmountVnd).toBe(0);
    expect(p1Repeat.finalTotalVnd).toBe(100000);
    expect(p1Repeat.isFirstMonthPromo).toBe(false);

    // 3 months: ALWAYS -15% off 300.000đ = 255.000đ (both 1st time and 10th time!)
    for (const elig of [true, false]) {
      const p3 = calculateCyclePrice("pro", 3, elig);
      expect(p3.originalTotalVnd).toBe(300000);
      expect(p3.discountPct).toBe(15);
      expect(p3.discountAmountVnd).toBe(45000);
      expect(p3.finalTotalVnd).toBe(255000);
      expect(p3.effectiveMonthlyVnd).toBe(85000);
      expect(p3.isFirstMonthPromo).toBe(false);
    }

    // 6 months: ALWAYS -20% off 600.000đ = 480.000đ
    for (const elig of [true, false]) {
      const p6 = calculateCyclePrice("pro", 6, elig);
      expect(p6.originalTotalVnd).toBe(600000);
      expect(p6.discountPct).toBe(20);
      expect(p6.discountAmountVnd).toBe(120000);
      expect(p6.finalTotalVnd).toBe(480000);
      expect(p6.effectiveMonthlyVnd).toBe(80000);
    }

    // 12 months: ALWAYS -25% off 1.200.000đ = 900.000đ
    for (const elig of [true, false]) {
      const p12 = calculateCyclePrice("pro", 12, elig);
      expect(p12.originalTotalVnd).toBe(1200000);
      expect(p12.discountPct).toBe(25);
      expect(p12.discountAmountVnd).toBe(300000);
      expect(p12.finalTotalVnd).toBe(900000);
      expect(p12.effectiveMonthlyVnd).toBe(75000);
    }
  });

  it("calculates exact Agency prices (base 200.000đ/month) for 1st-time vs repeat users across 1/3/6/12m", () => {
    // 1 month FIRST TIME: -30% -> 140.000đ
    const a1First = calculateCyclePrice("agency", 1, true);
    expect(a1First.originalTotalVnd).toBe(200000);
    expect(a1First.discountPct).toBe(30);
    expect(a1First.finalTotalVnd).toBe(140000);
    expect(a1First.isFirstMonthPromo).toBe(true);

    // 1 month REPEAT (2nd+ time): 0% -> full 200.000đ!
    const a1Repeat = calculateCyclePrice("agency", 1, false);
    expect(a1Repeat.originalTotalVnd).toBe(200000);
    expect(a1Repeat.discountPct).toBe(0);
    expect(a1Repeat.finalTotalVnd).toBe(200000);
    expect(a1Repeat.isFirstMonthPromo).toBe(false);

    // 3 / 6 / 12 months: ALWAYS 510.000đ (-15%) / 960.000đ (-20%) / 1.800.000đ (-25%)
    for (const elig of [true, false]) {
      expect(calculateCyclePrice("agency", 3, elig).finalTotalVnd).toBe(510000);
      expect(calculateCyclePrice("agency", 6, elig).finalTotalVnd).toBe(960000);
      expect(calculateCyclePrice("agency", 12, elig).finalTotalVnd).toBe(1800000);
    }
  });

  it("simulates multi-purchase user journey proving 1-month promo works ONLY ONCE while 3/6/12m work forever", () => {
    let hasUsedPromo = false;
    let activatedCount = 0;

    // 1st purchase: 1 month Pro -> gets 70.000đ
    const firstQuote = calculateCyclePrice(
      "pro",
      1,
      !hasUsedPromo && activatedCount === 0
    );
    expect(firstQuote.finalTotalVnd).toBe(70000);
    hasUsedPromo = true;
    activatedCount += 1;

    // 2nd purchase: 1 month Pro -> MUST be 100.000đ
    const secondQuote = calculateCyclePrice(
      "pro",
      1,
      !hasUsedPromo && activatedCount === 0
    );
    expect(secondQuote.finalTotalVnd).toBe(100000);

    // 3rd purchase: tries switching to 1 month Agency -> STILL no 30% promo (200.000đ full price!)
    const thirdQuote = calculateCyclePrice(
      "agency",
      1,
      !hasUsedPromo && activatedCount === 0
    );
    expect(thirdQuote.finalTotalVnd).toBe(200000);

    // 4th & 5th purchases: 3m and 12m Agency -> STILL gets 15% and 25% off!
    expect(
      calculateCyclePrice("agency", 3, !hasUsedPromo && activatedCount === 0)
        .finalTotalVnd
    ).toBe(510000);
    expect(
      calculateCyclePrice("agency", 12, !hasUsedPromo && activatedCount === 0)
        .finalTotalVnd
    ).toBe(1800000);
  });
});

describe("Rule 3: Exact Registration-to-Expiry Timestamps, Stacking & 24h Warning Popup", () => {
  it("preserves exact hour, minute, second, and millisecond and clamps end-of-month safely", () => {
    const start = new Date("2026-12-04T01:45:30.789Z");
    expect(addExactMonths(start, 1).toISOString()).toBe(
      "2027-01-04T01:45:30.789Z"
    );
    expect(addExactMonths(start, 3).toISOString()).toBe(
      "2027-03-04T01:45:30.789Z"
    );
    expect(addExactMonths(start, 6).toISOString()).toBe(
      "2027-06-04T01:45:30.789Z"
    );
    expect(addExactMonths(start, 12).toISOString()).toBe(
      "2027-12-04T01:45:30.789Z"
    );

    // Jan 31 + 1 month -> Feb 28 exact same HH:mm:ss
    const jan31 = new Date("2027-01-31T18:22:59.100Z");
    expect(addExactMonths(jan31, 1).toISOString()).toBe(
      "2027-02-28T18:22:59.100Z"
    );
  });

  it("stacks renewal months onto existing expiry when renewing same active tier early", () => {
    const originalStart = "2026-12-04T08:00:00.000Z";
    const existingEnd = "2027-01-04T08:00:00.000Z";
    // User renews 3 months when 14 hours remain (on Jan 3 18:00)
    const renewMoment = new Date("2027-01-03T18:00:00.000Z");

    const win = computeSubscriptionWindow({
      now: renewMoment,
      currentTier: "pro",
      currentStartedAt: originalStart,
      currentExpiresAt: existingEnd,
      incomingTier: "pro",
      billingMonths: 3,
    });

    expect(win.stackedRenewal).toBe(true);
    expect(win.bonusDaysAdded).toBe(3);
    expect(win.startsAt.toISOString()).toBe(originalStart);
    // Preserves the remaining 14 hours + adds 3 months + 3 early-renewal bonus days -> April 7 08:00:00.000Z!
    expect(win.endsAt.toISOString()).toBe("2027-04-07T08:00:00.000Z");
  });

  it("triggers 24h warning popup ONLY within (0, 24h] and auto-downgrades at exact 0ms expiry", () => {
    const expiresAt = "2027-01-04T12:00:00.000Z";
    const expMs = new Date(expiresAt).getTime();

    // 24h + 1s before expiry -> normal active, no warning popup yet
    const before24h = evaluatePlanExpiry({
      planTier: "pro",
      role: "user",
      planExpiresAt: expiresAt,
      now: new Date(expMs - EXPIRY_WARNING_THRESHOLD_MS - 1000),
    });
    expect(before24h.state).toBe("active");
    expect(before24h.shouldShow24hWarning).toBe(false);
    expect(before24h.effectiveTier).toBe("pro");

    // 23h 59m before expiry -> MUST show 24h warning popup while keeping Pro active!
    const inside24h = evaluatePlanExpiry({
      planTier: "pro",
      role: "user",
      planExpiresAt: expiresAt,
      now: new Date(expMs - EXPIRY_WARNING_THRESHOLD_MS + 60_000),
    });
    expect(inside24h.state).toBe("expiring_soon");
    expect(inside24h.shouldShow24hWarning).toBe(true);
    expect(inside24h.effectiveTier).toBe("pro");

    // 1 millisecond BEFORE expiry -> still active!
    const oneMsLeft = evaluatePlanExpiry({
      planTier: "agency",
      role: "user",
      planExpiresAt: expiresAt,
      now: new Date(expMs - 1),
    });
    expect(oneMsLeft.isExpired).toBe(false);
    expect(oneMsLeft.effectiveTier).toBe("agency");

    // Exact expiry timestamp (0ms remaining) -> IMMEDIATELY expired & downgraded to Free!
    const exactZero = evaluatePlanExpiry({
      planTier: "agency",
      role: "user",
      planExpiresAt: expiresAt,
      now: new Date(expMs),
    });
    expect(exactZero.state).toBe("expired");
    expect(exactZero.isExpired).toBe(true);
    expect(exactZero.effectiveTier).toBe("free");
    expect(exactZero.shouldShow24hWarning).toBe(false);

    // Superadmin never expires even if planExpiresAt is in the past
    const adminEval = evaluatePlanExpiry({
      planTier: "agency",
      role: "superadmin",
      planExpiresAt: "2020-01-01T00:00:00.000Z",
      now: new Date(expMs),
    });
    expect(adminEval.state).toBe("unlimited");
    expect(adminEval.isExpired).toBe(false);
    expect(adminEval.effectiveTier).toBe("agency");
  });

  it("infers exact billing cycle labels (1/3/6/12m & QA presets) for Admin, Pricing, and Dashboard badges", () => {
    const start = new Date("2026-12-04T16:12:39.879Z");

    for (const m of [1, 3, 6, 12] as const) {
      const end = addExactMonths(start, m);
      const info = inferPlanCycleInfo(start.toISOString(), end.toISOString());
      expect(info.months).toBe(m);
      expect(info.label).toBe(`${m} tháng`);
    }

    // QA presets: 12 hours and 1 minute
    const qa12h = inferPlanCycleInfo(
      start.toISOString(),
      new Date(start.getTime() + 12 * 3_600_000).toISOString()
    );
    expect(qa12h.label).toBe("12 giờ (QA)");

    const qa1m = inferPlanCycleInfo(
      start.toISOString(),
      new Date(start.getTime() + 60_000).toISOString()
    );
    expect(qa1m.label).toBe("1 phút (QA)");

    // Unlimited (no expiry date)
    expect(inferPlanCycleInfo(null, null).label).toBe("Không thời hạn");
  });

  it("never flashes fake -30% promo on F5 hard reload for VietQR-paid OR Admin-granted Pro/Agency accounts", () => {
    // 1. Cold F5 reload (both caches null) -> MUST hold skeleton (billingReady = false) & eligible = false!
    const coldF5 = resolveInitialPricingHydration({
      cachedProfile: null,
      cachedBillingCtx: null,
    });
    expect(coldF5.billingReady).toBe(false);
    expect(coldF5.eligibleForFirstMonthPromo).toBe(false);

    // 2. First visit from "/" -> "/pricing" where profile is already cached (Pro) but billingCtx not fetched yet
    const partialCachePro = resolveInitialPricingHydration({
      cachedProfile: { planTier: "pro", hasUsedFirstMonthPromo: true },
      cachedBillingCtx: null,
    });
    expect(partialCachePro.billingReady).toBe(false);
    expect(partialCachePro.eligibleForFirstMonthPromo).toBe(false);

    // 3. Brand-new Free user / Guest after billingCtx resolves -> shows -30% first-month promo cleanly
    const freshFree = resolveInitialPricingHydration({
      cachedProfile: { planTier: "free", hasUsedFirstMonthPromo: false },
      cachedBillingCtx: { eligibleForFirstMonthPromo: true, prorationCtx: null },
    });
    expect(freshFree.billingReady).toBe(true);
    expect(freshFree.eligibleForFirstMonthPromo).toBe(true);

    // 4. VietQR-paid Pro user -> base price 100.000đ (no -30% promo) + proration preserved
    const vietQrPro = resolveInitialPricingHydration({
      cachedProfile: { planTier: "pro", hasUsedFirstMonthPromo: true },
      cachedBillingCtx: {
        eligibleForFirstMonthPromo: false,
        prorationCtx: {
          currentTier: "pro",
          paidAmountVnd: 70000,
          startsAt: "2026-12-04T00:00:00.000Z",
          expiresAt: "2027-01-04T00:00:00.000Z",
        },
      },
    });
    expect(vietQrPro.billingReady).toBe(true);
    expect(vietQrPro.eligibleForFirstMonthPromo).toBe(false);
    expect(vietQrPro.prorationCtx?.paidAmountVnd).toBe(70000);

    // 5. Admin-granted Pro or Agency user (even if billingCtx somehow reported eligible=true) -> promo strictly blocked!
    const adminGrantedAgency = resolveInitialPricingHydration({
      cachedProfile: { planTier: "agency", hasUsedFirstMonthPromo: false },
      cachedBillingCtx: { eligibleForFirstMonthPromo: true, prorationCtx: null },
    });
    expect(adminGrantedAgency.billingReady).toBe(true);
    expect(adminGrantedAgency.eligibleForFirstMonthPromo).toBe(false);
  });
});
