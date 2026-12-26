import { describe, expect, it } from "vitest";
import {
  ALL_FAQS,
  FAQ_GROUPS,
  GUIDE_TABS,
  MULTI_FILE_MODES,
  normalizeGuideQuery,
  PLATFORM_EXPORT_GUIDES,
  PRO_AGENCY_TOOLS,
  QUICK_STEPS,
  RED_FLAG_RULES,
  REPORT_TABS_GUIDE,
  searchGuideContent,
} from "./guide-content";
import { PLANS } from "@/lib/payments/vietqr";

describe("Guide content structure, parity & accent-insensitive search", () => {
  it("organizes /guide into 5 focused tabs without a cluttered dump-all default tab", () => {
    expect(GUIDE_TABS.map((t) => t.id)).toEqual([
      "start",
      "export",
      "tabs-flags",
      "pro-agency",
      "faq",
    ]);
    expect(QUICK_STEPS).toHaveLength(3);
    expect(PLATFORM_EXPORT_GUIDES.map((p) => p.id)).toEqual([
      "shopee",
      "tiktok",
    ]);
  });

  it("documents all 5 report tabs in exact UI order and all 7 Red Flag rules from the engine", () => {
    expect(REPORT_TABS_GUIDE.map((t) => t.tabNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(REPORT_TABS_GUIDE.map((t) => t.name)).toEqual([
      "Tổng quan",
      "Giá vốn SKU",
      "Cờ Đỏ & Ticket",
      "Sổ chi tiết đơn",
      "Thuế & Xuất Excel",
    ]);

    expect(RED_FLAG_RULES).toHaveLength(7);
    expect(RED_FLAG_RULES.map((r) => r.code)).toEqual([
      "NEGATIVE_PAYOUT",
      "RETURN_FEE_LEAK",
      "PAYOUT_MISMATCH",
      "NEGATIVE_PROFIT",
      "HIGH_FEE_RATIO",
      "SHIPPING_OVERCHARGE",
      "MISSING_COGS",
    ]);
  });

  it("keeps FAQ pricing & quota numbers strictly synced with live PLANS definitions", () => {
    const billingFaq = ALL_FAQS.find((f) => f.id === "faq-pricing");
    expect(billingFaq).toBeDefined();
    expect(billingFaq!.a).toContain("79.000");
    expect(billingFaq!.a).toContain("47.000");
    expect(billingFaq!.a).toContain("199.000");
    expect(billingFaq!.a).toContain("119.000");
    expect(billingFaq!.a).toContain("40%");
    expect(billingFaq!.a).toContain(String(PLANS.free.monthlyOrderLimit));

    expect(FAQ_GROUPS).toHaveLength(3);
    expect(PRO_AGENCY_TOOLS.length).toBeGreaterThanOrEqual(6);

    // BUG-26 & BUG-27 regressions: batch uses "shop" unit synced with PLANS & exact Demo TikTok Shop label
    const batchMode = MULTI_FILE_MODES.find((m) => m.id === "batch");
    expect(batchMode?.limitText).toBe(
      `Pro: ${PLANS.pro.maxBatchFiles} shop • Agency: ${PLANS.agency.maxBatchFiles} shop / lượt`
    );
    expect(QUICK_STEPS[0].summary).toContain(".xlsx, .xls, .csv");
    expect(QUICK_STEPS[0].tip).toContain("Demo TikTok Shop");
  });

  it("supports Vietnamese accent-insensitive cross-tab search for new features", () => {
    expect(normalizeGuideQuery("Điểm Hòa Vốn & Đền Bù")).toBe(
      "diem hoa von & den bu"
    );

    const zalo = searchGuideContent("zalo");
    expect(zalo.reportTabs.some((t) => t.tabNumber === 1)).toBe(true);

    const breakeven = searchGuideContent("hoa von");
    expect(breakeven.reportTabs.some((t) => t.tabNumber === 2)).toBe(true);
    expect(breakeven.proTools.some((t) => t.id === "pricing-sim")).toBe(true);

    const proration = searchGuideContent("bu tru");
    expect(proration.faqs.some((f) => f.id === "faq-proration")).toBe(true);

    const overdue = searchGuideContent("15 ngay");
    expect(overdue.platforms.length).toBe(2);
    expect(overdue.reportTabs.some((t) => t.tabNumber === 3)).toBe(true);

    // Multi-word token matching: "đua hạn 7 ngày" matches "Đua hạn khiếu nại 7 ngày" in both Tab 3 and FAQ
    const claim7d = searchGuideContent("đua hạn 7 ngày");
    expect(claim7d.reportTabs.some((t) => t.tabNumber === 3)).toBe(true);
    expect(claim7d.faqs.some((f) => f.id === "faq-claim-window")).toBe(true);

    const notFound = searchGuideContent("tu-khoa-khong-ton-tai-xyz");
    expect(notFound.totalCount).toBe(0);
  });
});
