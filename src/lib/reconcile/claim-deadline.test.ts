import { describe, expect, it } from "vitest";
import {
  addCalendarDaysIso,
  buildClaimDeadlinePostgrestOrFilter,
  evaluateClaimDeadline,
  formatIsoDateVi,
  getClaimDeadlineCutoffIso,
  getVietnamTodayIso,
  summarizeClaimDeadlines,
  summarizeDashboardClaimAlerts,
  type DashboardDeadlineOrderRow,
} from "@/lib/reconcile/claim-deadline";
import type { ReconciledOrder } from "@/lib/reconcile/types";

function makeFlaggedOrder(
  orderId: string,
  overrides: Partial<ReconciledOrder> = {}
): ReconciledOrder {
  return {
    orderId,
    skuCode: `SKU-${orderId}`,
    productName: `SP ${orderId}`,
    quantity: 1,
    orderDate: "2026-12-18",
    completedDate: "2026-12-19",
    settlementDate: "2026-12-20",
    orderStatus: "completed",
    rawStatus: "Hoàn thành",
    gmv: 200_000,
    sellerVoucher: 0,
    sellerCoinCashback: 0,
    returnFee: 0,
    platformSubsidy: 0,
    platformFeeFixed: 16_000,
    platformFeePayment: 10_000,
    platformFeeService: 10_000,
    platformFeeInfra: 3_000,
    totalPlatformFees: 39_000,
    affiliateFee: 0,
    totalFeesWithAffiliate: 39_000,
    feeRatio: 0.195,
    shippingDiff: 0,
    taxWithheld: 3_000,
    expectedNetPayout: 158_000,
    netPayout: 138_000,
    payoutDiscrepancy: 20_000,
    cogsUnit: 80_000,
    totalCogs: 80_000,
    netProfit: 58_000,
    profitMargin: 0.29,
    flags: [
      {
        code: "PAYOUT_MISMATCH",
        severity: "critical",
        title: "Lệch tiền sàn trả",
        detail: "Thiếu 20.000đ",
        estimatedLoss: 20_000,
      },
    ],
    hasActionableFlag: true,
    estimatedLeakAmount: 20_000,
    ...overrides,
  };
}

describe("claim-deadline tracker (Đua hạn 7 ngày)", () => {
  it("computes Vietnam UTC+7 date cleanly without early-morning UTC drift", () => {
    // 2026-12-26 02:30 VN == 2026-12-25 19:30 UTC
    const earlyMorningVn = new Date("2026-12-25T19:30:00.000Z");
    expect(getVietnamTodayIso(earlyMorningVn)).toBe("2026-12-26");
    expect(addCalendarDaysIso("2026-12-26", 7)).toBe("2027-01-02");
    expect(formatIsoDateVi("2026-12-26")).toBe("26/12/2026");
  });

  it("classifies urgent (0..2d), soon (3..7d), expired (<0d), and clamps future dates", () => {
    const todayIso = "2026-12-26";
    const claimFlags = [{ code: "PAYOUT_MISMATCH" as const }];

    // Exact deadline day (7 days ago -> 0 days left)
    const todayDeadline = evaluateClaimDeadline({
      settlementDate: "2026-12-19",
      flags: claimFlags,
      windowDays: 7,
      todayIso,
    });
    expect(todayDeadline?.tier).toBe("urgent");
    expect(todayDeadline?.daysRemaining).toBe(0);
    expect(todayDeadline?.shortLabel).toBe("Hạn chót hôm nay");
    expect(todayDeadline?.deadlineDate).toBe("2026-12-26");

    // 2 days remaining -> urgent
    const twoDaysLeft = evaluateClaimDeadline({
      settlementDate: "2026-12-21",
      flags: claimFlags,
      windowDays: 7,
      todayIso,
    });
    expect(twoDaysLeft?.tier).toBe("urgent");
    expect(twoDaysLeft?.daysRemaining).toBe(2);
    expect(twoDaysLeft?.shortLabel).toBe("Còn 2 ngày");

    // 5 days remaining -> soon
    const fiveDaysLeft = evaluateClaimDeadline({
      settlementDate: "2026-12-24",
      flags: claimFlags,
      windowDays: 7,
      todayIso,
    });
    expect(fiveDaysLeft?.tier).toBe("soon");
    expect(fiveDaysLeft?.daysRemaining).toBe(5);
    expect(fiveDaysLeft?.shortLabel).toBe("Còn 5 ngày");

    // 10 days ago -> expired by 3 days under 7d window, but still 4 days left under 14d window
    const expired7d = evaluateClaimDeadline({
      settlementDate: "2026-12-16",
      flags: claimFlags,
      windowDays: 7,
      todayIso,
    });
    expect(expired7d?.tier).toBe("expired");
    expect(expired7d?.daysRemaining).toBe(-3);
    expect(expired7d?.shortLabel).toBe("Quá hạn 3 ngày");
    expect(expired7d?.isWithinWindow).toBe(false);

    const open14d = evaluateClaimDeadline({
      settlementDate: "2026-12-16",
      flags: claimFlags,
      windowDays: 14,
      todayIso,
    });
    expect(open14d?.tier).toBe("soon");
    expect(open14d?.daysRemaining).toBe(4);
    expect(open14d?.isWithinWindow).toBe(true);

    // Future date clamps to full window
    const futureDate = evaluateClaimDeadline({
      settlementDate: "2026-12-30",
      flags: claimFlags,
      windowDays: 7,
      todayIso,
    });
    expect(futureDate?.daysRemaining).toBe(7);
    expect(futureDate?.tier).toBe("soon");
  });

  it("ignores non-claimable flags and already-handled ticket statuses", () => {
    const todayIso = "2026-12-26";

    expect(
      evaluateClaimDeadline({
        settlementDate: "2026-12-24",
        flags: [{ code: "NEGATIVE_PROFIT" }, { code: "HIGH_FEE_RATIO" }],
        todayIso,
      })
    ).toBeNull();

    expect(
      evaluateClaimDeadline({
        settlementDate: "2026-12-24",
        flags: [{ code: "RETURN_FEE_LEAK" }],
        ticketStatus: "submitted",
        todayIso,
      })
    ).toBeNull();

    expect(
      evaluateClaimDeadline({
        settlementDate: "2026-12-24",
        flags: [{ code: "SHIPPING_OVERCHARGE" }],
        ticketStatus: "refunded",
        todayIso,
      })
    ).toBeNull();
  });

  it("falls back cleanly from settlementDate -> completedDate -> orderDate and rejects invalid calendar dates", () => {
    const res = evaluateClaimDeadline({
      settlementDate: "2026-02-31", // impossible calendar date -> falls back to completedDate!
      completedDate: "2026-12-23",
      orderDate: "2026-12-18",
      flags: [{ code: "NEGATIVE_PAYOUT" }],
      windowDays: 7,
      todayIso: "2026-12-26",
    });
    expect(res?.anchorSource).toBe("completedDate");
    expect(res?.daysRemaining).toBe(4);
  });

  it("sorts active deadline orders by nearest deadline ASC then leak amount DESC", () => {
    const todayIso = "2026-12-26";
    const orders = [
      makeFlaggedOrder("ORD-SOON", {
        settlementDate: "2026-12-24", // 5d left
        estimatedLeakAmount: 90_000,
      }),
      makeFlaggedOrder("ORD-URGENT-SMALL", {
        settlementDate: "2026-12-20", // 1d left
        estimatedLeakAmount: 15_000,
      }),
      makeFlaggedOrder("ORD-URGENT-BIG", {
        settlementDate: "2026-12-20", // 1d left
        estimatedLeakAmount: 65_000,
      }),
      makeFlaggedOrder("ORD-TODAY", {
        settlementDate: "2026-12-19", // 0d left
        estimatedLeakAmount: 30_000,
      }),
      makeFlaggedOrder("ORD-SUBMITTED", {
        settlementDate: "2026-12-19",
        estimatedLeakAmount: 100_000,
      }),
      makeFlaggedOrder("ORD-EXPIRED", {
        settlementDate: "2026-12-10", // expired
        estimatedLeakAmount: 50_000,
      }),
    ];

    const summary = summarizeClaimDeadlines(orders, {
      ticketStatusByOrderId: { "ORD-SUBMITTED": "submitted" },
      windowDays: 7,
      todayIso,
    });

    expect(summary.urgentOrders.map((o) => o.orderId)).toEqual([
      "ORD-TODAY",
      "ORD-URGENT-BIG",
      "ORD-URGENT-SMALL",
    ]);
    expect(summary.soonOrders.map((o) => o.orderId)).toEqual(["ORD-SOON"]);
    expect(summary.expiredOrders.map((o) => o.orderId)).toEqual(["ORD-EXPIRED"]);
    expect(summary.urgentAmount).toBe(110_000);
    expect(summary.activeAmount).toBe(200_000);
    expect(summary.nearestDaysRemaining).toBe(0);
  });

  it("aggregates Dashboard session alerts cleanly and excludes expired or submitted orders", () => {
    const rows: DashboardDeadlineOrderRow[] = [
      {
        sessionId: "sess-B",
        orderId: "O1",
        settlementDate: "2026-12-24", // 5d left (soon)
        flags: [{ code: "SHIPPING_OVERCHARGE" }],
        estimatedLeakAmount: 40_000,
        ticketStatus: "open",
      },
      {
        sessionId: "sess-A",
        orderId: "O2",
        settlementDate: "2026-12-20", // 1d left (urgent)
        flags: [{ code: "PAYOUT_MISMATCH" }],
        estimatedLeakAmount: 55_000,
        ticketStatus: "open",
      },
      {
        sessionId: "sess-A",
        orderId: "O3",
        settlementDate: "2026-12-22", // 3d left (soon)
        flags: [{ code: "RETURN_FEE_LEAK" }],
        estimatedLeakAmount: 25_000,
        ticketStatus: "open",
      },
      {
        sessionId: "sess-A",
        orderId: "O4",
        settlementDate: "2026-12-20",
        flags: [{ code: "PAYOUT_MISMATCH" }],
        estimatedLeakAmount: 99_000,
        ticketStatus: "submitted", // excluded
      },
      {
        sessionId: "sess-OLD",
        orderId: "O5",
        settlementDate: "2026-11-01", // expired -> excluded from active alert
        flags: [{ code: "RETURN_FEE_LEAK" }],
        estimatedLeakAmount: 80_000,
        ticketStatus: "open",
      },
    ];

    const alerts = summarizeDashboardClaimAlerts(rows, {
      windowDays: 7,
      todayIso: "2026-12-26",
    });

    expect(alerts.totalUrgentCount).toBe(1);
    expect(alerts.totalSoonCount).toBe(2);
    expect(alerts.totalActiveCount).toBe(3);
    expect(alerts.totalActiveAmount).toBe(120_000);
    expect(alerts.nearestDaysRemaining).toBe(1);
    expect(alerts.bySession.map((s) => s.sessionId)).toEqual(["sess-A", "sess-B"]);
    expect(alerts.bySessionId["sess-A"].activeAmount).toBe(80_000);
    expect(alerts.bySessionId["sess-OLD"]).toBeUndefined();
  });

  it("builds bounded PostgREST date cutoff filters covering settlement_date -> completed_date -> order_date fallback", () => {
    expect(getClaimDeadlineCutoffIso(7, "2026-12-28")).toBe("2026-12-20");
    expect(getClaimDeadlineCutoffIso(14, "2026-12-28")).toBe("2026-12-13");

    expect(
      buildClaimDeadlinePostgrestOrFilter({
        windowDays: 7,
        todayIso: "2026-12-28",
        includeCompletedDate: true,
      })
    ).toBe(
      "settlement_date.gte.2026-12-20,and(settlement_date.is.null,completed_date.gte.2026-12-20),and(settlement_date.is.null,completed_date.is.null,order_date.gte.2026-12-20)"
    );

    expect(
      buildClaimDeadlinePostgrestOrFilter({
        windowDays: 7,
        todayIso: "2026-12-28",
        includeCompletedDate: false,
      })
    ).toBe(
      "settlement_date.gte.2026-12-20,and(settlement_date.is.null,order_date.gte.2026-12-20)"
    );
  });
});
