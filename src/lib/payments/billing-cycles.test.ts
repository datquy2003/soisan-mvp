import { describe, expect, it } from "vitest";
import {
  addExactMonths,
  BILLING_CYCLES,
  calculateCyclePrice,
  computeProUnusedCreditVnd,
  computeSubscriptionWindow,
  evaluatePlanExpiry,
  EXPIRY_WARNING_THRESHOLD_MS,
  findRecommendedAgencyUpgradeCycle,
  inferPlanCycleInfo,
  resolveInitialPricingHydration,
} from "@/lib/payments/vietqr";

describe("Rule 1 & Rule 2: Multi-Month Pricing & Strictly One-Time 1st-Month Promo", () => {
  it("calculates exact Pro prices (base 79.000đ/month, floored to 1.000đ) for 1st-time vs repeat users across 1/3/6/12m", () => {
    // 1 month FIRST TIME: -40% off 79.000đ = 47.400đ -> floored to 47.000đ
    const p1First = calculateCyclePrice("pro", 1, true);
    expect(p1First.originalTotalVnd).toBe(79000);
    expect(p1First.discountPct).toBe(40);
    expect(p1First.discountAmountVnd).toBe(32000);
    expect(p1First.finalTotalVnd).toBe(47000);
    expect(p1First.isFirstMonthPromo).toBe(true);

    // 1 month REPEAT (2nd+ time): 0% -> full 79.000đ!
    const p1Repeat = calculateCyclePrice("pro", 1, false);
    expect(p1Repeat.originalTotalVnd).toBe(79000);
    expect(p1Repeat.discountPct).toBe(0);
    expect(p1Repeat.discountAmountVnd).toBe(0);
    expect(p1Repeat.finalTotalVnd).toBe(79000);
    expect(p1Repeat.isFirstMonthPromo).toBe(false);

    // 3 months: ALWAYS -15% off 237.000đ = 201.450đ -> floored to 201.000đ (67.000đ/tháng!)
    for (const elig of [true, false]) {
      const p3 = calculateCyclePrice("pro", 3, elig);
      expect(p3.originalTotalVnd).toBe(237000);
      expect(p3.discountPct).toBe(15);
      expect(p3.discountAmountVnd).toBe(36000);
      expect(p3.finalTotalVnd).toBe(201000);
      expect(p3.effectiveMonthlyVnd).toBe(67000);
      expect(p3.isFirstMonthPromo).toBe(false);
    }

    // 6 months: ALWAYS -20% off 474.000đ = 379.200đ -> floored to 379.000đ
    for (const elig of [true, false]) {
      const p6 = calculateCyclePrice("pro", 6, elig);
      expect(p6.originalTotalVnd).toBe(474000);
      expect(p6.discountPct).toBe(20);
      expect(p6.discountAmountVnd).toBe(95000);
      expect(p6.finalTotalVnd).toBe(379000);
      expect(p6.effectiveMonthlyVnd).toBe(Math.round(379000 / 6));
    }

    // 12 months: ALWAYS -25% off 948.000đ = 711.000đ
    for (const elig of [true, false]) {
      const p12 = calculateCyclePrice("pro", 12, elig);
      expect(p12.originalTotalVnd).toBe(948000);
      expect(p12.discountPct).toBe(25);
      expect(p12.discountAmountVnd).toBe(237000);
      expect(p12.finalTotalVnd).toBe(711000);
      expect(p12.effectiveMonthlyVnd).toBe(59250);
    }
  });

  it("calculates exact Agency prices (base 199.000đ/month, floored to 1.000đ) for 1st-time vs repeat users across 1/3/6/12m", () => {
    // 1 month FIRST TIME: -40% off 199.000đ = 119.400đ -> floored to 119.000đ
    const a1First = calculateCyclePrice("agency", 1, true);
    expect(a1First.originalTotalVnd).toBe(199000);
    expect(a1First.discountPct).toBe(40);
    expect(a1First.discountAmountVnd).toBe(80000);
    expect(a1First.finalTotalVnd).toBe(119000);
    expect(a1First.isFirstMonthPromo).toBe(true);

    // 1 month REPEAT (2nd+ time): 0% -> full 199.000đ!
    const a1Repeat = calculateCyclePrice("agency", 1, false);
    expect(a1Repeat.originalTotalVnd).toBe(199000);
    expect(a1Repeat.discountPct).toBe(0);
    expect(a1Repeat.finalTotalVnd).toBe(199000);
    expect(a1Repeat.isFirstMonthPromo).toBe(false);

    // 3 / 6 / 12 months: ALWAYS 507.000đ (-15%) / 955.000đ (-20%) / 1.791.000đ (-25%)
    for (const elig of [true, false]) {
      expect(calculateCyclePrice("agency", 3, elig).finalTotalVnd).toBe(507000);
      expect(calculateCyclePrice("agency", 6, elig).finalTotalVnd).toBe(955000);
      expect(calculateCyclePrice("agency", 12, elig).finalTotalVnd).toBe(1791000);
    }
  });

  it("simulates multi-purchase user journey proving 1-month promo works ONLY ONCE while 3/6/12m work forever", () => {
    let hasUsedPromo = false;
    let activatedCount = 0;

    // 1st purchase: 1 month Pro -> gets 47.000đ (-40%)
    const firstQuote = calculateCyclePrice(
      "pro",
      1,
      !hasUsedPromo && activatedCount === 0
    );
    expect(firstQuote.finalTotalVnd).toBe(47000);
    hasUsedPromo = true;
    activatedCount += 1;

    // 2nd purchase: 1 month Pro -> MUST be 79.000đ
    const secondQuote = calculateCyclePrice(
      "pro",
      1,
      !hasUsedPromo && activatedCount === 0
    );
    expect(secondQuote.finalTotalVnd).toBe(79000);

    // 3rd purchase: tries switching to 1 month Agency -> STILL no 40% promo (199.000đ full price!)
    const thirdQuote = calculateCyclePrice(
      "agency",
      1,
      !hasUsedPromo && activatedCount === 0
    );
    expect(thirdQuote.finalTotalVnd).toBe(199000);

    // 4th & 5th purchases: 3m and 12m Agency -> STILL gets 15% and 25% off!
    expect(
      calculateCyclePrice("agency", 3, !hasUsedPromo && activatedCount === 0)
        .finalTotalVnd
    ).toBe(507000);
    expect(
      calculateCyclePrice("agency", 12, !hasUsedPromo && activatedCount === 0)
        .finalTotalVnd
    ).toBe(1791000);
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

    const qa10s = inferPlanCycleInfo(
      start.toISOString(),
      new Date(start.getTime() + 10_000).toISOString()
    );
    expect(qa10s.label).toBe("10 giây (QA)");

    // Unlimited (no expiry date)
    expect(inferPlanCycleInfo(null, null).label).toBe("Không thời hạn");
  });

  it("never flashes fake -40% promo on F5 hard reload for VietQR-paid OR Admin-granted Pro/Agency accounts", () => {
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

    // 3. Brand-new Free user / Guest after billingCtx resolves -> shows -40% first-month promo cleanly
    const freshFree = resolveInitialPricingHydration({
      cachedProfile: { planTier: "free", hasUsedFirstMonthPromo: false },
      cachedBillingCtx: { eligibleForFirstMonthPromo: true, prorationCtx: null },
    });
    expect(freshFree.billingReady).toBe(true);
    expect(freshFree.eligibleForFirstMonthPromo).toBe(true);

    // 4. VietQR-paid Pro user -> base price 79.000đ (no -40% promo) + proration preserved
    const vietQrPro = resolveInitialPricingHydration({
      cachedProfile: { planTier: "pro", hasUsedFirstMonthPromo: true },
      cachedBillingCtx: {
        eligibleForFirstMonthPromo: false,
        prorationCtx: {
          currentTier: "pro",
          paidAmountVnd: 47000,
          startsAt: "2026-12-04T00:00:00.000Z",
          expiresAt: "2027-01-04T00:00:00.000Z",
        },
      },
    });
    expect(vietQrPro.billingReady).toBe(true);
    expect(vietQrPro.eligibleForFirstMonthPromo).toBe(false);
    expect(vietQrPro.prorationCtx?.paidAmountVnd).toBe(47000);

    // 5. Admin-granted Pro or Agency user (even if billingCtx somehow reported eligible=true) -> promo strictly blocked!
    const adminGrantedAgency = resolveInitialPricingHydration({
      cachedProfile: { planTier: "agency", hasUsedFirstMonthPromo: false },
      cachedBillingCtx: { eligibleForFirstMonthPromo: true, prorationCtx: null },
    });
    expect(adminGrantedAgency.billingReady).toBe(true);
    expect(adminGrantedAgency.eligibleForFirstMonthPromo).toBe(false);

    // 6. Confirmed unauthenticated guest (no auth cookie on SSR) -> renders immediately with 0 skeleton flicker!
    const confirmedGuest = resolveInitialPricingHydration({
      cachedProfile: null,
      cachedBillingCtx: null,
      isConfirmedGuest: true,
    });
    expect(confirmedGuest.billingReady).toBe(true);
    expect(confirmedGuest.eligibleForFirstMonthPromo).toBe(true);
    expect(confirmedGuest.prorationCtx).toBeNull();
  });

  it("sums exact unused Pro credit across multiple stacked active Pro renewals & warns on excess credit", () => {
    const now = new Date("2026-12-16T00:00:00.000Z");
    // Segment 1: Pro 1m (47k) Dec 1 -> Dec 31 (50% remaining = 23.500đ)
    // Segment 2: Stacked Pro 3m (201k) Dec 31 -> Mar 31 (future untouched period = 100% = 201.000đ)
    // Total raw unused credit MUST equal 224.500đ!
    const stackedCtx = {
      currentTier: "pro" as const,
      paidAmountVnd: 248000,
      startsAt: "2026-12-31T00:00:00.000Z",
      expiresAt: "2027-03-31T00:00:00.000Z",
      activeProSegments: [
        {
          paidAmountVnd: 201000,
          startsAt: "2026-12-31T00:00:00.000Z",
          expiresAt: "2027-03-31T00:00:00.000Z",
        },
        {
          paidAmountVnd: 47000,
          startsAt: "2026-12-01T00:00:00.000Z",
          expiresAt: "2026-12-31T00:00:00.000Z",
        },
      ],
      now,
    };

    expect(computeProUnusedCreditVnd(stackedCtx)).toBe(224500);

    // Upgrading stacked Pro (224.5k credit) to Agency 1m (199k) -> caps at 197k, flags 27.5k unapplied credit!
    const q1 = calculateCyclePrice("agency", 1, false, stackedCtx);
    expect(q1.rawProUnusedCreditVnd).toBe(224500);
    expect(q1.proratedCreditVnd).toBe(197000);
    expect(q1.unappliedProCreditVnd).toBe(27500);
    expect(q1.finalTotalVnd).toBe(2000);

    // Upgrading stacked Pro (224.5k credit) to Agency 3m (507k) -> 0đ wasted, pays 282.500đ!
    const q3 = calculateCyclePrice("agency", 3, false, stackedCtx);
    expect(q3.rawProUnusedCreditVnd).toBe(224500);
    expect(q3.proratedCreditVnd).toBe(224500);
    expect(q3.unappliedProCreditVnd).toBe(0);
    expect(q3.finalTotalVnd).toBe(282500);

    // Recommended lossless cycle for stacked Pro (224.5k) -> 3 months!
    expect(findRecommendedAgencyUpgradeCycle(stackedCtx, false)).toBe(3);

    // Pro 12m (711k credit on Day 1) -> Agency 1m (199k) & 3m (507k) forfeit credit; recommended lossless cycle = 6 months (955k)!
    const pro12mCtx = {
      currentTier: "pro" as const,
      paidAmountVnd: 711000,
      startsAt: "2026-12-01T00:00:00.000Z",
      expiresAt: "2027-12-01T00:00:00.000Z",
      now: new Date("2026-12-02T00:00:00.000Z"),
    };
    expect(
      calculateCyclePrice("agency", 1, false, pro12mCtx).unappliedProCreditVnd
    ).toBeGreaterThan(500000);
    expect(
      calculateCyclePrice("agency", 3, false, pro12mCtx).unappliedProCreditVnd
    ).toBeGreaterThan(200000);
    expect(
      calculateCyclePrice("agency", 6, false, pro12mCtx).unappliedProCreditVnd
    ).toBe(0);
    expect(
      calculateCyclePrice("agency", 12, false, pro12mCtx).unappliedProCreditVnd
    ).toBe(0);
    expect(findRecommendedAgencyUpgradeCycle(pro12mCtx, false)).toBe(6);

    // Confirm supported cycles are strictly [1, 3, 6, 12] (9 months is NOT a supported cycle)
    expect(BILLING_CYCLES).toEqual([1, 3, 6, 12]);
  });

  it("stacks Agency & Pro renewals across every cycle (12+12=24m, 12+6=18m, 12+3=15m, 12+1=13m, 1+3=4m, 3+6=9m, +3d/+6d bonuses, leap years & expiry)", () => {
    const startIso = "2026-12-20T19:32:13.002Z"; // 02:32:13 21/12/2026 VN
    const end12mIso = "2027-12-20T19:32:13.002Z";
    const renewNow = new Date("2026-12-22T18:00:00.000Z");

    // 1. Agency 12m + 12m = 24 tháng (spans 2028 leap year cleanly)
    const ag24 = computeSubscriptionWindow({
      now: renewNow,
      currentTier: "agency",
      currentStartedAt: startIso,
      currentExpiresAt: end12mIso,
      incomingTier: "agency",
      billingMonths: 12,
    });
    expect(ag24.stackedRenewal).toBe(true);
    expect(ag24.bonusDaysAdded).toBe(0);
    expect(ag24.startsAt.toISOString()).toBe(startIso);
    expect(ag24.endsAt.toISOString()).toBe("2028-12-20T19:32:13.002Z");
    expect(
      inferPlanCycleInfo(ag24.startsAt.toISOString(), ag24.endsAt.toISOString())
    ).toEqual({ months: 24, extraDays: 0, label: "24 tháng" });

    // Remaining duration for ~24m is ~729 days and exact-second expiry triggers cleanly
    const evalBefore24 = evaluatePlanExpiry({
      planTier: "agency",
      role: "user",
      planExpiresAt: ag24.endsAt.toISOString(),
      now: new Date(ag24.endsAt.getTime() - 1000),
    });
    expect(evalBefore24.isExpired).toBe(false);
    expect(evalBefore24.shouldShow24hWarning).toBe(true);
    expect(evalBefore24.effectiveTier).toBe("agency");

    const evalAtExpiry24 = evaluatePlanExpiry({
      planTier: "agency",
      role: "user",
      planExpiresAt: ag24.endsAt.toISOString(),
      now: new Date(ag24.endsAt.getTime()),
    });
    expect(evalAtExpiry24.isExpired).toBe(true);
    expect(evalAtExpiry24.effectiveTier).toBe("free");

    // 2. Agency 12m + 1m/3m/6m -> 13 tháng, 15 tháng, 18 tháng; +12m again -> 36 tháng
    for (const [addM, expectedLabel] of [
      [1, "13 tháng"],
      [3, "15 tháng"],
      [6, "18 tháng"],
    ] as const) {
      const w = computeSubscriptionWindow({
        now: renewNow,
        currentTier: "agency",
        currentStartedAt: startIso,
        currentExpiresAt: end12mIso,
        incomingTier: "agency",
        billingMonths: addM,
      });
      expect(
        inferPlanCycleInfo(w.startsAt.toISOString(), w.endsAt.toISOString())
          .label
      ).toBe(expectedLabel);
    }

    const ag36 = computeSubscriptionWindow({
      now: renewNow,
      currentTier: "agency",
      currentStartedAt: ag24.startsAt.toISOString(),
      currentExpiresAt: ag24.endsAt.toISOString(),
      incomingTier: "agency",
      billingMonths: 12,
    });
    expect(
      inferPlanCycleInfo(ag36.startsAt.toISOString(), ag36.endsAt.toISOString())
        .label
    ).toBe("36 tháng");

    // 3. Pro stacked cycles: 1+1=2m, 1+3=4m, 3+6=9m, 6+12=18m
    for (const [m1, m2, expected] of [
      [1, 1, "2 tháng"],
      [1, 3, "4 tháng"],
      [3, 6, "9 tháng"],
      [6, 12, "18 tháng"],
    ] as const) {
      const s0 = new Date("2026-12-01T00:00:00.000Z");
      const e1 = addExactMonths(s0, m1);
      const stacked = computeSubscriptionWindow({
        now: new Date("2026-12-05T00:00:00.000Z"),
        currentTier: "pro",
        currentStartedAt: s0.toISOString(),
        currentExpiresAt: e1.toISOString(),
        incomingTier: "pro",
        billingMonths: m2,
      });
      expect(
        inferPlanCycleInfo(
          stacked.startsAt.toISOString(),
          stacked.endsAt.toISOString()
        ).label
      ).toBe(expected);
    }

    // 4. Early-renewal +3 ngày bonus (1st & 2nd time inside 24h warning window)
    const early1 = computeSubscriptionWindow({
      now: new Date("2027-12-20T07:32:13.002Z"), // 12h before expiry
      currentTier: "agency",
      currentStartedAt: startIso,
      currentExpiresAt: end12mIso,
      incomingTier: "agency",
      billingMonths: 12,
    });
    expect(early1.bonusDaysAdded).toBe(3);
    expect(
      inferPlanCycleInfo(
        early1.startsAt.toISOString(),
        early1.endsAt.toISOString()
      )
    ).toEqual({ months: 24, extraDays: 3, label: "24 tháng + 3 ngày" });

    // Second early renewal right before early1 expires -> 36 tháng + 6 ngày (NEVER falls back to raw "1101 ngày"!)
    const early2 = computeSubscriptionWindow({
      now: new Date(early1.endsAt.getTime() - 6 * 3600 * 1000),
      currentTier: "agency",
      currentStartedAt: early1.startsAt.toISOString(),
      currentExpiresAt: early1.endsAt.toISOString(),
      incomingTier: "agency",
      billingMonths: 12,
    });
    expect(early2.bonusDaysAdded).toBe(3);
    expect(
      inferPlanCycleInfo(
        early2.startsAt.toISOString(),
        early2.endsAt.toISOString()
      )
    ).toEqual({ months: 36, extraDays: 6, label: "36 tháng + 6 ngày" });

    // 5. Month-end clamping (Jan 31 + 1m -> Feb 28, then +1m -> Mar 28) stays cleanly "2 tháng"
    const jan31 = new Date("2027-01-31T08:00:00.000Z");
    const feb28 = addExactMonths(jan31, 1);
    const mar28 = addExactMonths(feb28, 1);
    expect(inferPlanCycleInfo(jan31.toISOString(), feb28.toISOString()).label).toBe(
      "1 tháng"
    );
    expect(inferPlanCycleInfo(jan31.toISOString(), mar28.toISOString()).label).toBe(
      "2 tháng"
    );
  });
});
