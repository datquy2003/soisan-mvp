import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { PLANS } from "@/lib/payments/vietqr";
import {
  buildAccountantWorkbook,
  buildConsolidatedAgencyWorkbook,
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

    expect(PLANS.pro.maxShops).toBe(3);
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
});
