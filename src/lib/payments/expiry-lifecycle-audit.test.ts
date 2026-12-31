import { describe, expect, it } from "vitest";
import {
  calculateCyclePrice,
  canAccessPlanFeature,
  computeProUnusedCreditVnd,
  computeSubscriptionWindow,
  evaluatePlanExpiry,
  formatRemainingDurationVn,
  PLANS,
} from "./vietqr";

describe("Complete 12h / 24h Pre-Expiry Popup & Exact-Second Expiration Audit (Pro & Agency)", () => {
  const baseNow = new Date("2026-12-10T10:00:00.000Z");

  it("triggers 24h warning popup & +3 bonus days at EXACTLY 12 hours remaining for BOTH Pro and Agency", () => {
    const expiresIn12h = new Date(
      baseNow.getTime() + 12 * 60 * 60 * 1000
    ).toISOString();

    for (const tier of ["pro", "agency"] as const) {
      const ev = evaluatePlanExpiry({
        planTier: tier,
        role: "user",
        planExpiresAt: expiresIn12h,
        now: baseNow,
      });

      expect(ev.isExpired).toBe(false);
      expect(ev.effectiveTier).toBe(tier);
      expect(ev.shouldShow24hWarning).toBe(true);
      expect(ev.msRemaining).toBe(12 * 60 * 60 * 1000);
      expect(formatRemainingDurationVn(ev.msRemaining!)).toBe("12 giờ 0 phút");

      // Paid features still fully active during the 12h warning window
      expect(
        canAccessPlanFeature(ev.effectiveTier, "user", "canExportAccountantExcel")
      ).toBe(true);

      // Renewing during the 12h warning window MUST grant +3 bonus days stacked cleanly onto expiresIn12h
      const win = computeSubscriptionWindow({
        now: baseNow,
        currentTier: tier,
        currentStartedAt: new Date(
          baseNow.getTime() - 29.5 * 24 * 60 * 60 * 1000
        ).toISOString(),
        currentExpiresAt: expiresIn12h,
        incomingTier: tier,
        billingMonths: 1,
      });
      expect(win.bonusDaysAdded).toBe(3);
      expect(win.stackedRenewal).toBe(true);
      // Stacked from expiresIn12h (keeps the remaining 12h + 1 month + 3 bonus days!)
      expect(win.endsAt.getTime()).toBeGreaterThan(
        new Date(expiresIn12h).getTime() + 33 * 24 * 60 * 60 * 1000
      );
    }
  });

  it("does NOT show popup at 24h + 1s remaining, and DOES show popup at 23h 59m 59s and 1m remaining", () => {
    const over24h = new Date(
      baseNow.getTime() + 24 * 60 * 60 * 1000 + 1000
    ).toISOString();
    const under24h = new Date(
      baseNow.getTime() + 24 * 60 * 60 * 1000 - 1000
    ).toISOString();
    const oneMin = new Date(baseNow.getTime() + 60 * 1000).toISOString();

    expect(
      evaluatePlanExpiry({
        planTier: "pro",
        role: "user",
        planExpiresAt: over24h,
        now: baseNow,
      }).shouldShow24hWarning
    ).toBe(false);

    expect(
      evaluatePlanExpiry({
        planTier: "pro",
        role: "user",
        planExpiresAt: under24h,
        now: baseNow,
      }).shouldShow24hWarning
    ).toBe(true);

    const oneMinEval = evaluatePlanExpiry({
      planTier: "agency",
      role: "user",
      planExpiresAt: oneMin,
      now: baseNow,
    });
    expect(oneMinEval.shouldShow24hWarning).toBe(true);
    expect(oneMinEval.isExpired).toBe(false);
    expect(formatRemainingDurationVn(oneMinEval.msRemaining!)).toBe("1 phút");

    // 10-second live QA countdown ticks second-by-second ("10 giây" -> ... -> "1 giây" -> "Đã hết hạn")
    for (const tier of ["pro", "agency"] as const) {
      const tenSecIso = new Date(baseNow.getTime() + 10_000).toISOString();
      const at10s = evaluatePlanExpiry({
        planTier: tier,
        role: "user",
        planExpiresAt: tenSecIso,
        now: baseNow,
      });
      expect(at10s.shouldShow24hWarning).toBe(true);
      expect(at10s.isExpired).toBe(false);
      expect(at10s.effectiveTier).toBe(tier);
      expect(formatRemainingDurationVn(at10s.msRemaining!)).toBe("10 giây");
      expect(formatRemainingDurationVn(9_100)).toBe("10 giây");
      expect(formatRemainingDurationVn(9_000)).toBe("9 giây");
      expect(formatRemainingDurationVn(1_000)).toBe("1 giây");
      expect(formatRemainingDurationVn(200)).toBe("1 giây");
      expect(formatRemainingDurationVn(0)).toBe("Đã hết hạn");
    }
  });

  it("STRICTLY terminates Pro & Agency to Free at exact expiry second (0ms & -1s) and re-locks ALL paid features", () => {
    const exactNowIso = baseNow.toISOString();
    const oneSecAgoIso = new Date(baseNow.getTime() - 1000).toISOString();

    for (const tier of ["pro", "agency"] as const) {
      for (const expiryIso of [exactNowIso, oneSecAgoIso]) {
        const ev = evaluatePlanExpiry({
          planTier: tier,
          role: "user",
          planExpiresAt: expiryIso,
          now: baseNow,
        });

        expect(ev.isExpired).toBe(true);
        expect(ev.effectiveTier).toBe("free");
        expect(ev.shouldShow24hWarning).toBe(false);
        expect(ev.msRemaining).toBeLessThanOrEqual(0);

        // Verify ALL 5 paid features immediately lock back down
        expect(
          canAccessPlanFeature(ev.effectiveTier, "user", "canSaveShopSkuCogs")
        ).toBe(false);
        expect(
          canAccessPlanFeature(ev.effectiveTier, "user", "canTrackTicketStatus")
        ).toBe(false);
        expect(
          canAccessPlanFeature(
            ev.effectiveTier,
            "user",
            "canExportAccountantExcel"
          )
        ).toBe(false);
        expect(
          canAccessPlanFeature(
            ev.effectiveTier,
            "user",
            "canConsolidatedExport"
          )
        ).toBe(false);
        expect(
          canAccessPlanFeature(ev.effectiveTier, "user", "canWhiteLabelExport")
        ).toBe(false);

        // Free quotas re-enforced immediately
        expect(PLANS[ev.effectiveTier].monthlyOrderLimit).toBe(50);
        expect(PLANS[ev.effectiveTier].maxShops).toBe(1);
        expect(PLANS[ev.effectiveTier].maxSavedSessions).toBe(2);
      }
    }

    // Expired Pro MUST yield 0đ unused proration credit
    expect(
      computeProUnusedCreditVnd({
        currentTier: "pro",
        paidAmountVnd: 100000,
        startsAt: "2026-11-10T10:00:00.000Z",
        expiresAt: oneSecAgoIso,
        now: baseNow,
      })
    ).toBe(0);

    // Renewing AFTER expiry starts cleanly from now with 0 bonus days
    const postExpiryWin = computeSubscriptionWindow({
      now: baseNow,
      currentTier: "pro",
      currentStartedAt: "2026-11-10T10:00:00.000Z",
      currentExpiresAt: oneSecAgoIso,
      incomingTier: "pro",
      billingMonths: 1,
    });
    expect(postExpiryWin.stackedRenewal).toBe(false);
    expect(postExpiryWin.bonusDaysAdded).toBe(0);
    expect(postExpiryWin.startsAt.toISOString()).toBe(baseNow.toISOString());
  });

  it("never expires Superadmin accounts even if planExpiresAt is in the past", () => {
    const pastIso = new Date(baseNow.getTime() - 86_400_000).toISOString();
    const ev = evaluatePlanExpiry({
      planTier: "agency",
      role: "superadmin",
      planExpiresAt: pastIso,
      now: baseNow,
    });
    expect(ev.isExpired).toBe(false);
    expect(ev.shouldShow24hWarning).toBe(false);
    expect(ev.effectiveTier).toBe("agency");
  });

  it("handles JSON-serialized ISO string `now` safely in computeProUnusedCreditVnd & evaluatePlanExpiry (prevents /pricing crash for paid Pro users)", () => {
    const startIso = "2026-12-01T00:00:00.000Z";
    const endIso = "2026-12-31T00:00:00.000Z";
    const midIso = "2026-12-16T00:00:00.000Z"; // Exactly 50% remaining

    const creditFromStringNow = computeProUnusedCreditVnd({
      currentTier: "pro",
      paidAmountVnd: 47000,
      startsAt: startIso,
      expiresAt: endIso,
      now: midIso,
    });
    expect(creditFromStringNow).toBe(23500);

    const quoteFromSerializedCtx = calculateCyclePrice("agency", 1, false, {
      currentTier: "pro",
      paidAmountVnd: 47000,
      startsAt: startIso,
      expiresAt: endIso,
      now: midIso,
    });
    expect(quoteFromSerializedCtx.proratedCreditVnd).toBe(23500);
    expect(quoteFromSerializedCtx.finalTotalVnd).toBe(175500);

    const evFromStringNow = evaluatePlanExpiry({
      planTier: "pro",
      role: "user",
      planExpiresAt: endIso,
      now: midIso,
    });
    expect(evFromStringNow.isExpired).toBe(false);
    expect(evFromStringNow.effectiveTier).toBe("pro");
  });

  it("grants +3 early-renewal bonus days when upgrading Pro -> Agency inside <=24h window", () => {
    const expiresIn6h = new Date(
      baseNow.getTime() + 6 * 60 * 60 * 1000
    ).toISOString();

    const win = computeSubscriptionWindow({
      now: baseNow,
      currentTier: "pro",
      currentStartedAt: new Date(
        baseNow.getTime() - 29.75 * 24 * 60 * 60 * 1000
      ).toISOString(),
      currentExpiresAt: expiresIn6h,
      incomingTier: "agency",
      billingMonths: 1,
    });
    expect(win.stackedRenewal).toBe(false);
    expect(win.bonusDaysAdded).toBe(3);
    expect(win.startsAt.toISOString()).toBe(baseNow.toISOString());
    // 1 month from Dec 10 = Jan 10 + 3 bonus days = Jan 13 10:00:00.000Z
    expect(win.endsAt.toISOString()).toBe("2027-01-13T10:00:00.000Z");
  });
});
