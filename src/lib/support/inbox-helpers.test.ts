import { describe, expect, it, beforeEach, vi } from "vitest";
import type { SupportReportRecord } from "@/lib/db/types";
import {
  ADMIN_QUICK_REPLIES,
  computeAdminInboxCounts,
  countUnreadAdminReportIds,
  countUnreadUserReplies,
  isDuplicateReportSubmission,
  markAdminReportsSeen,
  markUserRepliesSeen,
  resolveAdminBadgeCountsFromStats,
  sortAdminReports,
} from "@/lib/support/inbox-helpers";

function makeReport(
  overrides: Partial<SupportReportRecord> = {}
): SupportReportRecord {
  return {
    id: "rep-1",
    userId: "user-1",
    userEmail: "shop@example.com",
    userName: "Shop Test",
    userPhone: "",
    planTier: "free",
    category: "excel_parse",
    title: "Lỗi đọc file Shopee",
    description: "File xuất từ Shopee bị thiếu cột doanh thu khi tải lên.",
    pagePath: "/",
    status: "open",
    adminReply: null,
    repliedAt: null,
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
    ...overrides,
  };
}

describe("inbox-helpers", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const customEvents: CustomEvent[] = [];
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
      dispatchEvent: (ev: CustomEvent) => {
        customEvents.push(ev);
        return true;
      },
    });
  });

  it("provides 4 concise Vietnamese quick reply templates", () => {
    expect(ADMIN_QUICK_REPLIES.length).toBe(4);
    for (const tpl of ADMIN_QUICK_REPLIES) {
      expect(tpl.label.length).toBeGreaterThan(5);
      expect(tpl.text.length).toBeGreaterThan(20);
    }
  });

  it("splits open vs unread open vs in_progress accurately", () => {
    const list = [
      makeReport({ id: "r1", status: "open" }),
      makeReport({ id: "r2", status: "open" }),
      makeReport({ id: "r3", status: "in_progress" }),
      makeReport({ id: "r4", status: "resolved" }),
    ];

    expect(computeAdminInboxCounts(list, new Set(["r1"]))).toEqual({
      totalOpen: 2,
      unreadOpen: 1,
      inProgress: 1,
    });
    expect(computeAdminInboxCounts(list, new Set(["r1", "r2"]))).toEqual({
      totalOpen: 2,
      unreadOpen: 0,
      inProgress: 1,
    });
  });

  it("sorts unread open + Agency/Pro reports ahead of seen/free/closed reports", () => {
    const freeOpenSeen = makeReport({
      id: "free-seen",
      planTier: "free",
      status: "open",
      createdAt: "2026-12-16T12:00:00.000Z",
    });
    const agencyOpenUnread = makeReport({
      id: "agency-unread",
      planTier: "agency",
      status: "open",
      createdAt: "2026-12-16T09:00:00.000Z",
    });
    const proOpenUnread = makeReport({
      id: "pro-unread",
      planTier: "pro",
      status: "open",
      createdAt: "2026-12-16T11:00:00.000Z",
    });
    const inProgress = makeReport({
      id: "in-prog",
      planTier: "agency",
      status: "in_progress",
      createdAt: "2026-12-16T13:00:00.000Z",
    });

    const sorted = sortAdminReports(
      [freeOpenSeen, inProgress, proOpenUnread, agencyOpenUnread],
      new Set(["free-seen"])
    );

    expect(sorted.map((r) => r.id)).toEqual([
      "agency-unread",
      "pro-unread",
      "free-seen",
      "in-prog",
    ]);
  });

  it("persists admin seen state and clears unread count to 0", () => {
    expect(countUnreadAdminReportIds("admin-1", ["r1", "r2"])).toBe(2);
    markAdminReportsSeen("admin-1", ["r1", "r2"]);
    expect(countUnreadAdminReportIds("admin-1", ["r1", "r2"])).toBe(0);
    expect(countUnreadAdminReportIds("admin-1", ["r1", "r2", "r3"])).toBe(1);
  });

  it("tracks unread user replies keyed by reply timestamp", () => {
    const rWithReply = makeReport({
      id: "rep-10",
      status: "resolved",
      adminReply: "Đã xử lý xong.",
      repliedAt: "2026-12-16T14:00:00.000Z",
    });
    const rWithoutReply = makeReport({
      id: "rep-11",
      status: "open",
      adminReply: null,
    });

    expect(countUnreadUserReplies("u1", [rWithReply, rWithoutReply])).toBe(1);
    markUserRepliesSeen("u1", [rWithReply, rWithoutReply]);
    expect(countUnreadUserReplies("u1", [rWithReply, rWithoutReply])).toBe(0);

    // If Admin posts an updated reply later, badge returns!
    const rUpdatedReply = {
      ...rWithReply,
      adminReply: "Bổ sung hướng dẫn mới.",
      repliedAt: "2026-12-16T15:00:00.000Z",
    };
    expect(countUnreadUserReplies("u1", [rUpdatedReply])).toBe(1);
  });

  it("detects duplicate submissions inside 10-minute cooldown window", () => {
    const now = Date.parse("2026-12-16T12:00:00.000Z");
    const existing = [
      {
        title: "  Lỗi   đọc file Shopee ",
        description: "File bị thiếu cột  doanh thu",
        createdAt: "2026-12-16T11:55:00.000Z",
      },
    ];

    expect(
      isDuplicateReportSubmission(
        existing,
        "lỗi đọc file shopee",
        "File bị thiếu cột doanh thu",
        now
      )
    ).toBe(true);

    // Different description is allowed
    expect(
      isDuplicateReportSubmission(
        existing,
        "Lỗi đọc file Shopee",
        "Đơn hàng mới tháng 12 bị thiếu mã vận đơn",
        now
      )
    ).toBe(false);

    // Outside 10-minute window is allowed
    const later = Date.parse("2026-12-16T12:12:00.000Z");
    expect(
      isDuplicateReportSubmission(
        existing,
        "Lỗi đọc file Shopee",
        "File bị thiếu cột doanh thu",
        later
      )
    ).toBe(false);
  });

  it("resolves admin badge counts consistently from stats for both Header and /admin", () => {
    expect(
      resolveAdminBadgeCountsFromStats("admin-99", {
        openReportIds: ["rep-a", "rep-b"],
        openReportsCount: 2,
        inProgressReportsCount: 1,
      })
    ).toEqual({ unreadOpen: 2, inProgress: 1 });

    markAdminReportsSeen("admin-99", ["rep-a"]);
    expect(
      resolveAdminBadgeCountsFromStats("admin-99", {
        openReportIds: ["rep-a", "rep-b"],
        openReportsCount: 2,
        inProgressReportsCount: 1,
      })
    ).toEqual({ unreadOpen: 1, inProgress: 1 });

    // Falls back cleanly to openReportsCount when openReportIds is omitted
    expect(
      resolveAdminBadgeCountsFromStats("admin-99", {
        openReportsCount: 3,
        inProgressReportsCount: 2,
      })
    ).toEqual({ unreadOpen: 3, inProgress: 2 });

    expect(resolveAdminBadgeCountsFromStats("admin-99", null)).toEqual({
      unreadOpen: 0,
      inProgress: 0,
    });
  });

  it("respects DB-persisted userSeenReplyAt & adminSeenAt even after localStorage is wiped on logout/login", () => {
    // Empty localStorage (simulates fresh session after signOutUser() wiped all soisan_* keys)
    const seenInDbReply = makeReport({
      id: "rep-db-1",
      status: "resolved",
      adminReply: "Đã kiểm tra xong cho bạn.",
      repliedAt: "2026-12-22T10:00:00.000Z",
      userSeenReplyAt: "2026-12-22T10:05:00.000Z",
    });
    expect(countUnreadUserReplies("u1", [seenInDbReply])).toBe(0);

    // If Admin later sends a newer reply (repliedAt > userSeenReplyAt), badge reappears!
    const newerReplyAfterSeen = makeReport({
      ...seenInDbReply,
      adminReply: "Cập nhật thêm bước xử lý mới.",
      repliedAt: "2026-12-22T12:00:00.000Z",
    });
    expect(countUnreadUserReplies("u1", [newerReplyAfterSeen])).toBe(1);

    // Admin seen state stored in DB `adminSeenAt` stays 0 unread even with empty localStorage
    const adminReports = [
      makeReport({
        id: "open-seen-db",
        status: "open",
        adminSeenAt: "2026-12-22T10:01:00.000Z",
      }),
      makeReport({
        id: "open-unread-db",
        status: "open",
        adminSeenAt: null,
      }),
    ];
    expect(computeAdminInboxCounts(adminReports, new Set())).toEqual({
      totalOpen: 2,
      unreadOpen: 1,
      inProgress: 0,
    });
    expect(
      resolveAdminBadgeCountsFromStats("admin-fresh-login", {
        openReportIds: ["open-seen-db", "open-unread-db"],
        unreadOpenReportIds: ["open-unread-db"],
        openReportsCount: 2,
        unreadOpenReportsCount: 1,
        inProgressReportsCount: 0,
      })
    ).toEqual({ unreadOpen: 1, inProgress: 0 });
  });
});
