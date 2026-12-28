import { describe, expect, it } from "vitest";
import {
  aggregateAdminOverview,
  chunkArray,
  fetchAllAuthUsers,
  fetchAllSupabasePages,
  type RawAdminProfileRow,
} from "@/lib/db/pagination-helpers";
import { reconcileOrders } from "@/lib/reconcile/engine";
import type { NormalizedOrder } from "@/lib/reconcile/types";

describe("PostgREST & Admin multi-page pagination helpers", () => {
  it("fetches all rows across multiple 1,000-row pages without truncating at 1,000 (1,200 & 2,500 rows)", async () => {
    const totalRows = 2500;
    const dataset = Array.from({ length: totalRows }, (_, idx) => ({
      id: `order-${idx + 1}`,
      amount: idx + 1,
    }));

    const requestedRanges: Array<[number, number]> = [];
    const res = await fetchAllSupabasePages(async (from, to) => {
      requestedRanges.push([from, to]);
      return {
        data: dataset.slice(from, to + 1),
        error: null,
      };
    });

    expect(res.error).toBeNull();
    expect(res.truncated).toBe(false);
    expect(res.data).toHaveLength(2500);
    expect(res.data[0].id).toBe("order-1");
    expect(res.data[1199].id).toBe("order-1200");
    expect(res.data[2499].id).toBe("order-2500");
    expect(requestedRanges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("handles exact 1,000-row boundary cleanly (stops on empty second page)", async () => {
    const dataset = Array.from({ length: 1000 }, (_, idx) => ({ id: idx }));
    let calls = 0;

    const res = await fetchAllSupabasePages(async (from, to) => {
      calls += 1;
      return { data: dataset.slice(from, to + 1), error: null };
    });

    expect(res.error).toBeNull();
    expect(res.truncated).toBe(false);
    expect(res.data).toHaveLength(1000);
    expect(calls).toBe(2);
  });

  it("surfaces error immediately if a subsequent page fails", async () => {
    const res = await fetchAllSupabasePages(
      async (from) => {
        if (from === 0) {
          return {
            data: Array.from({ length: 10 }, (_, i) => ({ id: i })),
            error: null,
          };
        }
        return { data: null, error: { message: "transient db timeout" } };
      },
      { pageSize: 10 }
    );

    expect(res.error?.message).toBe("transient db timeout");
    expect(res.data).toHaveLength(10);
  });

  it("respects maxPages safety cap to prevent runaway infinite loops", async () => {
    const res = await fetchAllSupabasePages(
      async () => ({
        data: Array.from({ length: 5 }, (_, i) => ({ id: i })),
        error: null,
      }),
      { pageSize: 5, maxPages: 3 }
    );

    expect(res.error).toBeNull();
    expect(res.truncated).toBe(true);
    expect(res.data).toHaveLength(15);
  });

  it("fetches all Supabase Auth users across multiple pages (>1,000 users)", async () => {
    const totalAuthUsers = 1350;
    const allUsers = Array.from({ length: totalAuthUsers }, (_, i) => ({
      id: `user-${i + 1}`,
      email_confirmed_at: i % 10 === 0 ? null : "2026-01-01T00:00:00Z",
    }));

    const pagesCalled: number[] = [];
    const res = await fetchAllAuthUsers(async (page, perPage) => {
      pagesCalled.push(page);
      const start = (page - 1) * perPage;
      return {
        data: { users: allUsers.slice(start, start + perPage) },
        error: null,
      };
    });

    expect(res.error).toBeNull();
    expect(res.truncated).toBe(false);
    expect(res.users).toHaveLength(1350);
    expect(pagesCalled).toEqual([1, 2]);
  });

  it("chunks large arrays cleanly for bulk updates", () => {
    const chunks = chunkArray(
      Array.from({ length: 1205 }, (_, i) => `id-${i}`),
      500
    );
    expect(chunks.map((c) => c.length)).toEqual([500, 500, 205]);
  });

  it("aggregates Admin overview accurately beyond 1,000 users, shops, sessions & subscriptions", () => {
    const now = new Date("2026-12-20T00:00:00Z");
    const futureIso = "2027-06-01T00:00:00Z";
    const pastIso = "2026-11-01T00:00:00Z";

    const profiles: RawAdminProfileRow[] = Array.from(
      { length: 1250 },
      (_, i) => {
        const isSelf = i === 0;
        const isExpiredPro = i >= 1 && i <= 50; // 50 expired pro -> should become free & flagged
        const isActivePro = i >= 51 && i <= 350; // 300 active pro
        const isActiveAgency = i >= 351 && i <= 550; // 200 active agency
        const isBanned = i >= 1200; // 50 banned

        return {
          id: `u-${i}`,
          email: `user${i}@example.com`,
          full_name: `User ${i}`,
          role: isSelf ? "superadmin" : "user",
          is_banned: isBanned,
          plan_tier: isSelf
            ? "agency"
            : isExpiredPro || isActivePro
              ? "pro"
              : isActiveAgency
                ? "agency"
                : "free",
          monthly_order_limit: null,
          agency_brand_name: "",
          plan_started_at: "2026-01-01T00:00:00Z",
          plan_expires_at: isSelf
            ? null
            : isExpiredPro
              ? pastIso
              : isActivePro || isActiveAgency
                ? futureIso
                : null,
          has_used_first_month_promo: isActivePro || isActiveAgency,
          created_at: "2026-01-01T00:00:00Z",
        };
      }
    );

    const authUsers = profiles.map((p, i) => ({
      id: p.id,
      // 100 non-banned unverified (indices 600..699) + 50 banned unverified (1200..1249)
      email_confirmed_at:
        (i >= 600 && i < 700) || i >= 1200 ? null : "2026-01-01T00:00:00Z",
      app_metadata: { providers: i % 2 === 0 ? ["email"] : ["google"] },
    }));

    const shops = Array.from({ length: 1400 }, (_, i) => ({
      user_id: `u-${i % 1250}`,
    }));

    const sessions = Array.from({ length: 1500 }, (_, i) => ({
      user_id: `u-${i % 1250}`,
      total_gmv: 1_000_000,
      potential_leak_amount: 25_000,
    }));

    const subscriptions = Array.from({ length: 1100 }, () => ({
      amount_vnd: 100_000,
    }));

    const activeReports = [
      { id: "r-1", status: "open" },
      { id: "r-2", status: "open" },
      { id: "r-3", status: "in_progress" },
    ];

    const overview = aggregateAdminOverview({
      profiles,
      shops,
      sessions,
      subscriptions,
      authUsers,
      activeReports,
      currentUserId: "u-0",
      now,
    });

    expect(overview.stats.totalUsers).toBe(1250);
    expect(overview.expiredUserIds).toHaveLength(50);
    expect(overview.stats.proUsers).toBe(300);
    // 200 active agency + u-0 superadmin (agency, no expiry)
    expect(overview.stats.agencyUsers).toBe(201);
    expect(overview.stats.bannedUsers).toBe(50);
    // Unverified excludes banned users
    expect(overview.stats.unverifiedUsers).toBe(100);
    expect(overview.stats.totalSessions).toBe(1500);
    expect(overview.stats.totalGmv).toBe(1_500_000_000);
    expect(overview.stats.totalLeakCaught).toBe(37_500_000);
    expect(overview.stats.totalRevenueVnd).toBe(110_000_000);
    expect(overview.stats.openReportsCount).toBe(2);
    expect(overview.stats.inProgressReportsCount).toBe(1);
    expect(overview.users[0].isSelf).toBe(true);
    expect(overview.users[0].shopCount).toBe(2); // u-0 appears at i=0 and i=1250
    expect(overview.users[0].sessionCount).toBe(2);
    // Expired Pro user (u-1) must be normalized cleanly to Free with cleared expiry timestamps
    expect(overview.users[1].planTier).toBe("free");
    expect(overview.users[1].planStartedAt).toBeNull();
    expect(overview.users[1].planExpiresAt).toBeNull();
  });

  it("reconciles 10,000 orders cleanly and quickly (< 2 seconds)", () => {
    const orders: NormalizedOrder[] = Array.from({ length: 10_000 }, (_, i) => ({
      orderId: `PERF26${String(i + 1).padStart(6, "0")}`,
      skuCode: `SKU-${(i % 40) + 1}`,
      productName: `San pham ${(i % 40) + 1}`,
      quantity: 1,
      orderStatus: i % 25 === 0 ? "returned" : "completed",
      rawStatus: i % 25 === 0 ? "Trả hàng/Hoàn tiền" : "Hoàn thành",
      orderDate: "2026-12-01",
      settlementDate: "2026-12-05",
      gmv: 250_000,
      sellerVoucher: 10_000,
      platformFeeFixed: 15_000,
      platformFeePayment: 10_000,
      platformFeeService: 12_000,
      platformFeeInfra: 3_000,
      affiliateFee: 5_000,
      shippingDiff: i % 50 === 0 ? -25_000 : 0,
      taxWithheld: 3_750,
      netPayout: i % 25 === 0 ? -15_000 : 191_250,
    }));

    const t0 = performance.now();
    const res = reconcileOrders(orders, {
      platform: "shopee",
      skuCosts: { "SKU-1": 80_000 },
      adSpend: 5_000_000,
      highFeeRatioThreshold: 0.3,
    });
    const elapsedMs = performance.now() - t0;

    expect(res.summary.totalOrders).toBe(10_000);
    expect(res.orders).toHaveLength(10_000);
    expect(res.summary.flaggedOrdersCount).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(2000);
  });

  it("maps user contact info (phone, safe Shopee/TikTok links) and tracks DB-seen admin reports", () => {
    const overview = aggregateAdminOverview({
      profiles: [
        {
          id: "u-contact",
          email: "shop@soisan.io.vn",
          full_name: "Shop Liên Hệ",
          phone: "0912345678",
          shopee_url: "https://shopee.vn/myshop",
          tiktok_url: "javascript:alert(1)",
          role: "user",
          is_banned: false,
          plan_tier: "pro",
          monthly_order_limit: null,
          agency_brand_name: "",
          plan_started_at: "2026-12-01T00:00:00Z",
          plan_expires_at: "2027-01-01T00:00:00Z",
          has_used_first_month_promo: true,
          created_at: "2026-12-01T00:00:00Z",
        },
      ],
      shops: [],
      sessions: [],
      subscriptions: [],
      authUsers: [
        {
          id: "u-contact",
          email_confirmed_at: "2026-12-01T00:00:00Z",
          app_metadata: { providers: ["email"] },
        },
      ],
      activeReports: [
        { id: "rep-seen", status: "open", admin_seen_at: "2026-12-20T00:00:00Z" },
        { id: "rep-unread", status: "open", admin_seen_at: null },
        { id: "rep-prog", status: "in_progress", admin_seen_at: "2026-12-20T00:00:00Z" },
      ],
      currentUserId: "admin-1",
      now: new Date("2026-12-20T00:00:00Z"),
    });

    expect(overview.users[0].phone).toBe("0912345678");
    expect(overview.users[0].shopeeUrl).toBe("https://shopee.vn/myshop");
    // Unsafe javascript: URL MUST be stripped to ""
    expect(overview.users[0].tiktokUrl).toBe("");
    expect(overview.stats.openReportsCount).toBe(2);
    expect(overview.stats.unreadOpenReportsCount).toBe(1);
    expect(overview.stats.unreadOpenReportIds).toEqual(["rep-unread"]);
    expect(overview.stats.inProgressReportsCount).toBe(1);
  });

  it("produces identical Admin stats and per-user counts when fed SQL RPC precomputedAggregates", () => {
    const profiles: RawAdminProfileRow[] = [
      {
        id: "u-1",
        email: "agency@soisan.io.vn",
        full_name: "Agency Shop",
        role: "user",
        is_banned: false,
        plan_tier: "agency",
        monthly_order_limit: null,
        agency_brand_name: "Agency Brand",
        plan_started_at: "2026-12-01T00:00:00Z",
        plan_expires_at: "2027-12-01T00:00:00Z",
        has_used_first_month_promo: true,
        created_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "u-2",
        email: "free@soisan.io.vn",
        full_name: "Free Shop",
        role: "user",
        is_banned: false,
        plan_tier: "free",
        monthly_order_limit: 50,
        agency_brand_name: "",
        plan_started_at: null,
        plan_expires_at: null,
        has_used_first_month_promo: false,
        created_at: "2026-12-05T00:00:00Z",
      },
    ];

    const fromSql = aggregateAdminOverview({
      profiles,
      precomputedAggregates: {
        shopCounts: { "u-1": 15, "u-2": 1 },
        sessionCounts: { "u-1": 28, "u-2": 2 },
        totalSessions: 30,
        totalGmv: 8_096_665_000,
        totalLeakCaught: 317_741_096,
        totalRevenueVnd: 199_000,
      },
      authUsers: [
        { id: "u-1", email_confirmed_at: "2026-12-01T00:00:00Z" },
        { id: "u-2", email_confirmed_at: "2026-12-05T00:00:00Z" },
      ],
      activeReports: [],
      currentUserId: "admin-1",
      now: new Date("2026-12-28T00:00:00Z"),
    });

    expect(fromSql.users[0].shopCount).toBe(15);
    expect(fromSql.users[0].sessionCount).toBe(28);
    expect(fromSql.users[1].shopCount).toBe(1);
    expect(fromSql.users[1].sessionCount).toBe(2);
    expect(fromSql.stats.totalSessions).toBe(30);
    expect(fromSql.stats.totalGmv).toBe(8_096_665_000);
    expect(fromSql.stats.totalLeakCaught).toBe(317_741_096);
    expect(fromSql.stats.totalRevenueVnd).toBe(199_000);
  });
});
