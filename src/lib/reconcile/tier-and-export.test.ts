import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { canAccessPlanFeature, PLANS } from "@/lib/payments/vietqr";
import {
  buildAccountantExcelFileName,
  buildAccountantWorkbook,
  buildConsolidatedAgencyExcelFileName,
  buildConsolidatedAgencyWorkbook,
  buildSelectedOrdersExcelFileName,
  countDistinctAssignedShops,
  extractAvailableExportMonths,
  filterAgencyExportSessions,
  UNASSIGNED_SHOP_KEY,
} from "@/lib/export/accountant-xlsx";
import {
  extractNormalizedOrders,
  parseExcelWorkbook,
} from "@/lib/parsers/common";
import { reconcileOrders } from "@/lib/reconcile/engine";
import {
  SAMPLE_SKU_COSTS,
  generateShopeeSampleWorkbookBytes,
} from "@/lib/samples/generator";
import type { AuditSessionRecord, ShopRecord } from "@/lib/db/types";

describe("Tier Quotas & Agency Export Features", () => {
  it("defines strictly tiered limits across Free, Pro, and Agency", () => {
    expect(PLANS.free.maxShops).toBe(1);
    expect(PLANS.free.maxSavedSessions).toBe(2);
    expect(PLANS.free.canConsolidatedExport).toBe(false);
    expect(PLANS.free.canWhiteLabelExport).toBe(false);

    expect(PLANS.pro.maxShops).toBe(5);
    expect(PLANS.pro.monthlyOrderLimit).toBeGreaterThan(10000);
    expect(PLANS.pro.canConsolidatedExport).toBe(false);

    expect(PLANS.agency.maxShops).toBe(15);
    expect(PLANS.agency.canConsolidatedExport).toBe(true);
    expect(PLANS.agency.canWhiteLabelExport).toBe(true);
  });

  it("embeds Agency White-label brand name into exported 4-sheet workbook header", () => {
    const bytes = generateShopeeSampleWorkbookBytes();
    const preview = parseExcelWorkbook(bytes, "sample.xlsx", "shopee");
    const orders = extractNormalizedOrders(
      preview.rawRows,
      preview.suggestedMapping,
      "shopee"
    );
    const result = reconcileOrders(orders, {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
    });

    const wb = buildAccountantWorkbook(result, "Ke Toan Minh Anh");
    const sheet = wb.Sheets["Tong_Quan_Dong_Tien"];
    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 });

    expect(String(rows[0][0])).toContain("KE TOAN MINH ANH");
    expect(String(rows[1][1])).toBe("Ke Toan Minh Anh");
  });

  it("builds a 3-sheet Consolidated Multi-Shop Agency workbook accurately", () => {
    const shops: ShopRecord[] = [
      {
        id: "shop-1",
        userId: "u-1",
        name: "Tomahawk Shopee",
        platform: "shopee",
        customColumnMap: {},
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "shop-2",
        userId: "u-1",
        name: "Tomahawk TikTok",
        platform: "tiktok",
        customColumnMap: {},
        createdAt: "2026-12-01T00:00:00Z",
      },
    ];

    const sessions: AuditSessionRecord[] = [
      {
        id: "s-1",
        shopId: "shop-1",
        shopName: "Tomahawk Shopee",
        userId: "u-1",
        platform: "shopee",
        fileName: "shopee_t11.xlsx",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        totalOrders: 20,
        completedOrders: 17,
        returnedOrders: 3,
        totalGmv: 6503000,
        totalSellerVoucher: 310000,
        totalFees: 1200000,
        totalAffiliateFee: 250000,
        totalShippingLoss: 90000,
        totalTaxWithheld: 95000,
        totalNetPayout: 4558000,
        totalCogs: 3500000,
        adSpend: 250000,
        totalNetProfit: 808000,
        flaggedOrdersCount: 5,
        potentialLeakAmount: 420000,
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "s-2",
        shopId: "shop-2",
        shopName: "Tomahawk TikTok",
        userId: "u-1",
        platform: "tiktok",
        fileName: "tiktok_t11.xlsx",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        totalOrders: 10,
        completedOrders: 8,
        returnedOrders: 2,
        totalGmv: 3000000,
        totalSellerVoucher: 100000,
        totalFees: 450000,
        totalAffiliateFee: 300000,
        totalShippingLoss: 50000,
        totalTaxWithheld: 45000,
        totalNetPayout: 2055000,
        totalCogs: 1500000,
        adSpend: 100000,
        totalNetProfit: 455000,
        flaggedOrdersCount: 3,
        potentialLeakAmount: 180000,
        createdAt: "2026-12-02T00:00:00Z",
      },
    ];

    const wb = buildConsolidatedAgencyWorkbook(
      sessions,
      shops,
      "Cong Ty Ke Toan ABC"
    );

    expect(wb.SheetNames).toEqual([
      "Tong_Hop_Toan_He_Thong",
      "So_Sanh_Tung_Gian_Hang",
      "Danh_Sach_Ky_Doi_Soat",
    ]);

    const compareRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets["So_Sanh_Tung_Gian_Hang"]
    );
    expect(compareRows.length).toBe(2);
    expect(compareRows[0]["Tên Gian Hàng"]).toBe("Tomahawk Shopee");
    expect(compareRows[1]["Tên Gian Hàng"]).toBe("Tomahawk TikTok");
  });

  it("filters Agency consolidated export strictly by selected client shops & month without leaking other clients", () => {
    const shops: ShopRecord[] = [
      {
        id: "shop-a-sp",
        userId: "u-1",
        name: "Khách A - Shopee",
        platform: "shopee",
        customColumnMap: {},
        createdAt: "2026-11-01T00:00:00Z",
      },
      {
        id: "shop-a-tt",
        userId: "u-1",
        name: "Khách A - TikTok",
        platform: "tiktok",
        customColumnMap: {},
        createdAt: "2026-11-01T00:00:00Z",
      },
      {
        id: "shop-b-sp",
        userId: "u-1",
        name: "Khách B - Shopee",
        platform: "shopee",
        customColumnMap: {},
        createdAt: "2026-11-01T00:00:00Z",
      },
    ];

    const baseSession = {
      userId: "u-1",
      completedOrders: 10,
      returnedOrders: 1,
      totalSellerVoucher: 50000,
      totalFees: 200000,
      totalAffiliateFee: 50000,
      totalShippingLoss: 20000,
      totalTaxWithheld: 30000,
      totalNetPayout: 1200000,
      totalCogs: 700000,
      adSpend: 100000,
      flaggedOrdersCount: 2,
      potentialLeakAmount: 80000,
    };

    const sessions: AuditSessionRecord[] = [
      {
        ...baseSession,
        id: "s-a1",
        shopId: "shop-a-sp",
        shopName: "Khách A - Shopee",
        platform: "shopee",
        fileName: "khach_a_sp_t11.xlsx",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        totalOrders: 11,
        totalGmv: 2000000,
        totalNetProfit: 400000,
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        ...baseSession,
        id: "s-a2",
        shopId: "shop-a-tt",
        shopName: "Khách A - TikTok",
        platform: "tiktok",
        fileName: "khach_a_tt_t11.xlsx",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        totalOrders: 9,
        totalGmv: 1500000,
        totalNetProfit: 300000,
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        ...baseSession,
        id: "s-a3-dec",
        shopId: "shop-a-sp",
        shopName: "Khách A - Shopee",
        platform: "shopee",
        fileName: "khach_a_sp_t12.xlsx",
        periodStart: "2026-12-01",
        periodEnd: "2026-12-10",
        totalOrders: 5,
        totalGmv: 900000,
        totalNetProfit: 180000,
        createdAt: "2026-12-11T00:00:00Z",
      },
      {
        ...baseSession,
        id: "s-b1",
        shopId: "shop-b-sp",
        shopName: "Khách B - Shopee",
        platform: "shopee",
        fileName: "khach_b_sp_t11.xlsx",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        totalOrders: 40,
        totalGmv: 9000000,
        totalNetProfit: 2100000,
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        ...baseSession,
        id: "s-unassigned",
        shopId: null,
        platform: "shopee",
        fileName: "khong_gan_shop.xlsx",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        totalOrders: 4,
        totalGmv: 500000,
        totalNetProfit: 100000,
        createdAt: "2026-12-01T00:00:00Z",
      },
    ];

    expect(extractAvailableExportMonths(sessions)).toEqual([
      "2026-12",
      "2026-11",
    ]);

    // Client A only, Month 2026-11 only -> MUST exclude Client B, December session, and unassigned!
    const clientANov = filterAgencyExportSessions(sessions, {
      selectedShopKeys: ["shop-a-sp", "shop-a-tt"],
      monthFilter: "2026-11",
    });
    expect(clientANov.map((s) => s.id)).toEqual(["s-a1", "s-a2"]);

    // Unassigned filter works cleanly too
    const onlyUnassigned = filterAgencyExportSessions(sessions, {
      selectedShopKeys: [UNASSIGNED_SHOP_KEY],
      monthFilter: "ALL",
    });
    expect(onlyUnassigned.map((s) => s.id)).toEqual(["s-unassigned"]);

    // Export workbook for Client A must ONLY count 2 shops (NEVER leak 3 total agency shops!) and include Client A scope label
    const wb = buildConsolidatedAgencyWorkbook(
      clientANov,
      shops,
      "Ke Toan Te Tinh Viet",
      { reportScopeLabel: "Khách hàng A - Tháng 11/2026" }
    );

    const summaryRows = XLSX.utils.sheet_to_json<(string | number)[]>(
      wb.Sheets["Tong_Hop_Toan_He_Thong"],
      { header: 1 }
    );
    const scopeRow = summaryRows.find((r) => r[0] === "Phạm vi / Khách hàng");
    const shopCountRow = summaryRows.find(
      (r) => r[0] === "Số gian hàng trong báo cáo"
    );
    const gmvRow = summaryRows.find((r) => r[0] === "Tổng Doanh thu gộp (GMV)");

    expect(scopeRow?.[1]).toBe("Khách hàng A - Tháng 11/2026");
    expect(shopCountRow?.[1]).toBe(2);
    expect(gmvRow?.[1]).toBe(3500000);

    const compareRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets["So_Sanh_Tung_Gian_Hang"]
    );
    expect(compareRows.map((r) => r["Tên Gian Hàng"])).toEqual([
      "Khách A - Shopee",
      "Khách A - TikTok",
    ]);

    // BUG-07 regression: unassigned sessions (shopId === null) must NEVER be counted as real shops!
    expect(countDistinctAssignedShops(onlyUnassigned)).toBe(0);
    expect(
      countDistinctAssignedShops([sessions[0], ...onlyUnassigned])
    ).toBe(1);

    const wbUnassignedOnly = buildConsolidatedAgencyWorkbook(
      onlyUnassigned,
      [],
      "Agency Test"
    );
    const unassignedSummary = XLSX.utils.sheet_to_json<(string | number)[]>(
      wbUnassignedOnly.Sheets["Tong_Hop_Toan_He_Thong"],
      { header: 1 }
    );
    const unassignedShopCountRow = unassignedSummary.find(
      (r) => r[0] === "Số gian hàng trong báo cáo"
    );
    expect(unassignedShopCountRow?.[1]).toBe(0);
  });

  it("restricts 14-day claim window and claim Excel strictly to Pro/Agency/Superadmin (QA3-01)", () => {
    expect(canAccessPlanFeature(null, null, "canUseExtendedClaimWindow")).toBe(
      false
    );
    expect(canAccessPlanFeature("free", "user", "canUseExtendedClaimWindow")).toBe(
      false
    );
    expect(canAccessPlanFeature("pro", "user", "canUseExtendedClaimWindow")).toBe(
      true
    );
    expect(
      canAccessPlanFeature("agency", "user", "canUseExtendedClaimWindow")
    ).toBe(true);
    expect(
      canAccessPlanFeature("free", "superadmin", "canUseExtendedClaimWindow")
    ).toBe(true);
  });

  it("generates clean white-label Excel filenames preserving Vietnamese Đ/đ and exact platform segment (QA3-02)", () => {
    expect(
      buildAccountantExcelFileName(
        "shopee",
        "BaoCao_DoiSoat",
        "công ty cà phê",
        "2026-12-27"
      )
    ).toBe("cong_ty_ca_phe_BaoCao_DoiSoat_Shopee_2026-12-27.xlsx");

    expect(
      buildAccountantExcelFileName(
        "tiktok",
        "BaoCao_DoiSoat",
        "Công ty Đại Phát!",
        "2026-12-27"
      )
    ).toBe("Cong_ty_Dai_Phat_BaoCao_DoiSoat_TikTokShop_2026-12-27.xlsx");

    expect(
      buildSelectedOrdersExcelFileName("shopee", 5, "Đại lý Đạt Quý", "2026-12-28")
    ).toBe("Dai_ly_Dat_Quy_ChiTiet_5Don_Shopee_2026-12-28.xlsx");

    expect(
      buildConsolidatedAgencyExcelFileName(
        "Công ty Đại Phát",
        { reportScopeLabel: "Khách Đặng" },
        "2026-12-28"
      )
    ).toBe("Cong_ty_Dai_Phat_BaoCao_Gop_Khach_Dang_2026-12-28.xlsx");
  });
});
