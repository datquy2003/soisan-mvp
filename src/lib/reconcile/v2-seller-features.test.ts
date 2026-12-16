import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import {
  extractNormalizedOrders,
  parseExcelWorkbook,
} from "@/lib/parsers/common";
import {
  filterOrdersByDateRange,
  reconcileOrders,
} from "@/lib/reconcile/engine";
import { analyzeUnsettledOrders } from "@/lib/reconcile/unsettled-checker";
import {
  generateClaimTicket,
  generateOverdueUnsettledTicket,
} from "@/lib/reconcile/ticket-templates";
import {
  SAMPLE_SKU_COSTS,
  generateSampleOrderReportBytes,
  generateShopeeSampleWorkbookBytes,
  generateTikTokSampleWorkbookBytes,
} from "@/lib/samples/generator";
import { buildAccountantWorkbook } from "@/lib/export/accountant-xlsx";
import { canAccessPlanFeature, PLANS } from "@/lib/payments/vietqr";

describe("v2.0 Feature #1: Per-Order Financial Waterfall & Single-Order Ticket", () => {
  it("computes exact order-level fee breakdown, payout, COGS, profit margin, and single-order ticket", () => {
    const bytes = generateShopeeSampleWorkbookBytes(false);
    const preview = parseExcelWorkbook(bytes, "shopee.xlsx", "shopee");
    const normalized = extractNormalizedOrders(
      preview.rawRows,
      preview.suggestedMapping,
      "shopee"
    );
    const result = reconcileOrders(normalized, {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
    });

    const first = result.orders.find((o) => o.orderId === "261101ABC101")!;
    expect(first).toBeDefined();
    expect(first.totalPlatformFees).toBe(
      first.platformFeeFixed +
        first.platformFeePayment +
        first.platformFeeService +
        first.platformFeeInfra
    );
    expect(first.totalFeesWithAffiliate).toBe(
      first.totalPlatformFees + first.affiliateFee
    );
    expect(first.totalCogs).toBe(115000);
    expect(first.netProfit).toBe(first.netPayout - first.totalCogs);

    // Single-order claim ticket for a leaked return order
    const leaked = result.orders.find((o) => o.orderId === "261106ABC106")!;
    const singleTicket = generateClaimTicket("shopee", [leaked]);
    expect(singleTicket.orderCount).toBe(1);
    expect(singleTicket.body).toContain("261106ABC106");
    expect(singleTicket.totalClaimAmount).toBe(leaked.estimatedLeakAmount);
  });
});

describe("v2.0 Feature #2 & #3: Date Range Filter, Date-Anchor Switcher & Daily Trend Chart", () => {
  const bytes = generateShopeeSampleWorkbookBytes(true);
  const preview = parseExcelWorkbook(bytes, "shopee_v2.xlsx", "shopee");
  const normalized = extractNormalizedOrders(
    preview.rawRows,
    preview.suggestedMapping,
    "shopee"
  );

  it("filters accurately by 7d, 15d, and custom date windows across settlementDate vs orderDate", () => {
    const allFiltered = filterOrdersByDateRange(normalized, {
      field: "settlementDate",
      preset: "all",
      fromDate: "",
      toDate: "",
    });
    expect(allFiltered.length).toBe(22);

    // Max settlementDate in Shopee sample is 2026-11-28 -> 7d keeps >= 2026-11-22
    const last7d = filterOrdersByDateRange(normalized, {
      field: "settlementDate",
      preset: "7d",
      fromDate: "",
      toDate: "",
    });
    expect(last7d.length).toBeGreaterThan(0);
    expect(last7d.length).toBeLessThan(22);
    expect(last7d.every((o) => o.settlementDate >= "2026-11-22")).toBe(true);

    // 15d keeps >= 2026-11-14
    const last15d = filterOrdersByDateRange(normalized, {
      field: "settlementDate",
      preset: "15d",
      fromDate: "",
      toDate: "",
    });
    expect(last15d.length).toBeGreaterThan(last7d.length);
    expect(last15d.every((o) => o.settlementDate >= "2026-11-14")).toBe(true);

    // Custom window by orderDate (e.g. Sale days 2026-11-04 to 2026-11-11)
    const saleWindow = filterOrdersByDateRange(normalized, {
      field: "orderDate",
      preset: "custom",
      fromDate: "2026-11-04",
      toDate: "2026-11-11",
    });
    expect(saleWindow.length).toBe(8);
    expect(
      saleWindow.every(
        (o) => o.orderDate >= "2026-11-04" && o.orderDate <= "2026-11-11"
      )
    ).toBe(true);
  });

  it("aggregates dailyTrends chronologically and switches date anchor cleanly", () => {
    const bySettlement = reconcileOrders(normalized, {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
      adSpend: 200000,
      dateField: "settlementDate",
    });

    const byOrderDate = reconcileOrders(normalized, {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
      adSpend: 200000,
      dateField: "orderDate",
    });

    // Dates must be sorted ascending
    for (let i = 1; i < bySettlement.dailyTrends.length; i++) {
      expect(
        bySettlement.dailyTrends[i - 1].date <= bySettlement.dailyTrends[i].date
      ).toBe(true);
    }

    // Period start differs when anchored by orderDate (2026-11-01) vs settlementDate (2026-11-05)
    expect(bySettlement.summary.periodStart).toBe("2026-11-05");
    expect(byOrderDate.summary.periodStart).toBe("2026-11-01");

    // Sum of daily trend GMV & netPayout equals summary totals
    const sumTrendGmv = bySettlement.dailyTrends.reduce((s, d) => s + d.gmv, 0);
    const sumTrendPayout = bySettlement.dailyTrends.reduce(
      (s, d) => s + d.netPayout,
      0
    );
    const sumTrendProfitPreAds = bySettlement.dailyTrends.reduce(
      (s, d) => s + d.netProfit,
      0
    );

    expect(sumTrendGmv).toBe(bySettlement.summary.totalGmv);
    expect(sumTrendPayout).toBe(bySettlement.summary.totalNetPayout);
    expect(sumTrendProfitPreAds - bySettlement.summary.adSpend).toBe(
      bySettlement.summary.totalNetProfit
    );
  });
});

describe("v2.0 Feature #4: Unsettled vs Settled Cross-Check & >15-Day Overdue Held Orders (Free/Pro/Agency)", () => {
  it("detects Shopee >15-day overdue held orders, normal pending orders, and ignores settled & cancelled rows", () => {
    const incomeBytes = generateShopeeSampleWorkbookBytes(true);
    const incomePreview = parseExcelWorkbook(
      incomeBytes,
      "shopee_income.xlsx",
      "shopee"
    );
    const settledOrders = extractNormalizedOrders(
      incomePreview.rawRows,
      incomePreview.suggestedMapping,
      "shopee"
    );
    const settledIds = new Set(settledOrders.map((o) => o.orderId));

    const orderReportBytes = generateSampleOrderReportBytes("shopee");
    const check = analyzeUnsettledOrders({
      orderReportData: orderReportBytes,
      fileName: "Mau_DanhSach_DonHang_Shopee_VN.xlsx",
      settledOrderIds: settledIds,
      platform: "shopee",
    });

    expect(check.alreadySettledCount).toBe(3);
    expect(check.cancelledIgnoredCount).toBe(1);
    expect(check.pendingNormalCount).toBe(2);
    expect(check.pendingNormalAmount).toBe(289000 + 149000);

    // 2 overdue held orders (>15 days delivered & absent from Settlement report)
    expect(check.overdueHeldCount).toBe(2);
    expect(check.overdueHeldAmount).toBe(698000 + 458000);
    expect(check.overdueOrders.map((o) => o.orderId)).toEqual([
      "261029GIAM901",
      "261101GIAM902",
    ]);
    expect(check.overdueOrders.every((o) => o.daysSinceDelivered > 15)).toBe(
      true
    );

    // Claim ticket for overdue >15d orders
    const ticket = generateOverdueUnsettledTicket("shopee", check.overdueOrders);
    expect(ticket.orderCount).toBe(2);
    expect(ticket.totalClaimAmount).toBe(1156000);
    expect(ticket.body).toContain("261029GIAM901");
    expect(ticket.body).toContain("261101GIAM902");
  });

  it("detects TikTok Shop >15-day overdue held orders and parses UTF-8 CSV Order Reports with dot thousands", () => {
    const incomeBytes = generateTikTokSampleWorkbookBytes(true);
    const incomePreview = parseExcelWorkbook(
      incomeBytes,
      "tiktok_settlement.xlsx",
      "tiktok"
    );
    const settledOrders = extractNormalizedOrders(
      incomePreview.rawRows,
      incomePreview.suggestedMapping,
      "tiktok"
    );
    const settledIds = new Set(settledOrders.map((o) => o.orderId));

    const ttOrderBytes = generateSampleOrderReportBytes("tiktok");
    const ttCheck = analyzeUnsettledOrders({
      orderReportData: ttOrderBytes,
      fileName: "Mau_OrderList_TikTokShop_VN.xlsx",
      settledOrderIds: settledIds,
      platform: "tiktok",
    });

    expect(ttCheck.alreadySettledCount).toBe(2);
    expect(ttCheck.overdueHeldCount).toBe(1);
    expect(ttCheck.overdueOrders[0].orderId).toBe("578900099901");
    expect(ttCheck.overdueHeldAmount).toBe(658000);
    expect(ttCheck.pendingNormalCount).toBe(1);

    // Verify UTF-8 CSV Order Report without BOM + Vietnamese dot thousands ("550.000")
    const csvContent = [
      "Mã đơn hàng,Trạng thái Đơn hàng,Ngày đặt hàng,Thời gian hoàn thành đơn hàng,SKU phân loại hàng,Tổng giá trị đơn hàng",
      'SPCSV001,Hoàn thành,2026-10-10,2026-10-15,AO-POLO-DEN-L,"550.000"',
      'SPCSV002,Đang giao,2026-11-25,,AO-POLO-DEN-L,"289.000"',
    ].join("\n");
    const csvBytes = new TextEncoder().encode(csvContent);

    const csvCheck = analyzeUnsettledOrders({
      orderReportData: csvBytes,
      fileName: "orders_export.csv",
      settledOrderIds: new Set(),
      platform: "shopee",
      referenceDateIso: "2026-11-28",
    });

    expect(csvCheck.overdueHeldCount).toBe(1);
    expect(csvCheck.overdueOrders[0].orderId).toBe("SPCSV001");
    expect(csvCheck.overdueOrders[0].estimatedAmount).toBe(550000);
    expect(csvCheck.pendingNormalCount).toBe(1);
    expect(csvCheck.pendingNormalAmount).toBe(289000);
  });

  it("keeps >15-day held detection advertised on Free plan while preserving strict Pro/Agency locks", () => {
    expect(
      PLANS.free.features.some((f) => f.includes("15 ngày"))
    ).toBe(true);

    // Strict tier locks remain 100% intact (no cross-tier leak!)
    expect(canAccessPlanFeature("free", "user", "canExportAccountantExcel")).toBe(false);
    expect(canAccessPlanFeature("free", "user", "canSaveShopSkuCogs")).toBe(false);
    expect(canAccessPlanFeature("free", "user", "canTrackTicketStatus")).toBe(false);
    expect(canAccessPlanFeature("free", "user", "canConsolidatedExport")).toBe(false);
    expect(canAccessPlanFeature("free", "user", "canWhiteLabelExport")).toBe(false);

    expect(canAccessPlanFeature("pro", "user", "canExportAccountantExcel")).toBe(true);
    expect(canAccessPlanFeature("pro", "user", "canConsolidatedExport")).toBe(false);
    expect(canAccessPlanFeature("pro", "user", "canWhiteLabelExport")).toBe(false);

    expect(canAccessPlanFeature("agency", "user", "canConsolidatedExport")).toBe(true);
    expect(canAccessPlanFeature("agency", "user", "canWhiteLabelExport")).toBe(true);
  });
});

describe("v2.0 Feature #5: Dedicated Adjustments / Compensation / Penalties Breakdown", () => {
  it("separates Shopee & TikTok adjustments from SKU sold units and COGS while keeping wallet payout exact", () => {
    const baseBytes = generateShopeeSampleWorkbookBytes(false);
    const basePreview = parseExcelWorkbook(baseBytes, "base.xlsx", "shopee");
    const baseResult = reconcileOrders(
      extractNormalizedOrders(
        basePreview.rawRows,
        basePreview.suggestedMapping,
        "shopee"
      ),
      { platform: "shopee", skuCosts: SAMPLE_SKU_COSTS }
    );

    const withAdjBytes = generateShopeeSampleWorkbookBytes(true);
    const adjPreview = parseExcelWorkbook(withAdjBytes, "with_adj.xlsx", "shopee");
    const adjResult = reconcileOrders(
      extractNormalizedOrders(
        adjPreview.rawRows,
        adjPreview.suggestedMapping,
        "shopee"
      ),
      { platform: "shopee", skuCosts: SAMPLE_SKU_COSTS }
    );

    // 2 adjustments (+65k compensation, -35k penalty => +30k net)
    expect(adjResult.summary.adjustmentCount).toBe(2);
    expect(adjResult.summary.adjustmentCompensationTotal).toBe(65000);
    expect(adjResult.summary.adjustmentDeductionTotal).toBe(35000);
    expect(adjResult.summary.adjustmentNetTotal).toBe(30000);
    expect(adjResult.adjustmentOrders.length).toBe(2);

    // Crucial invariant: SKU sold units and totalCogs MUST NOT change when adjustments are present!
    expect(adjResult.summary.totalCogs).toBe(baseResult.summary.totalCogs);
    const baseKaki = baseResult.skuSummaries.find(
      (s) => s.skuCode === "QUAN-KAKI-BE-32"
    )!;
    const adjKaki = adjResult.skuSummaries.find(
      (s) => s.skuCode === "QUAN-KAKI-BE-32"
    )!;
    expect(adjKaki.unitsSold).toBe(baseKaki.unitsSold);
    expect(adjKaki.orderCount).toBe(baseKaki.orderCount);

    // Wallet netPayout reflects +30,000₫ net adjustment accurately
    expect(adjResult.summary.totalNetPayout).toBe(
      baseResult.summary.totalNetPayout + 30000
    );

    // Export workbook still produces valid 4-sheet workbook including adjustment summary row
    const wb = buildAccountantWorkbook(adjResult);
    expect(wb.SheetNames.length).toBe(4);
    const overviewMatrix = XLSX.utils.sheet_to_json<unknown[]>(
      wb.Sheets["Tong_Quan_Dong_Tien"],
      { header: 1 }
    );
    const hasAdjRow = overviewMatrix.some((r) =>
      String(r[0] ?? "").includes("Đền bù / Phạt ngoài đơn")
    );
    expect(hasAdjRow).toBe(true);

    // Also verify TikTok adjustments (+80k, -25k => +55k)
    const ttBytes = generateTikTokSampleWorkbookBytes(true);
    const ttPreview = parseExcelWorkbook(ttBytes, "tt_adj.xlsx", "tiktok");
    const ttResult = reconcileOrders(
      extractNormalizedOrders(
        ttPreview.rawRows,
        ttPreview.suggestedMapping,
        "tiktok"
      ),
      { platform: "tiktok", skuCosts: SAMPLE_SKU_COSTS }
    );
    expect(ttResult.summary.adjustmentCount).toBe(2);
    expect(ttResult.summary.adjustmentCompensationTotal).toBe(80000);
    expect(ttResult.summary.adjustmentDeductionTotal).toBe(25000);
    expect(ttResult.summary.adjustmentNetTotal).toBe(55000);
  });

  it("throws a clear error when attaching a corrupt or missing-column Order Report file", () => {
    const corruptBytes = new TextEncoder().encode(
      "CORRUPT_TEXT_NOT_AN_ORDER_REPORT_12345"
    );
    expect(() =>
      analyzeUnsettledOrders({
        orderReportData: corruptBytes,
        fileName: "QA_Invalid_Corrupt.xlsx",
        settledOrderIds: new Set(["261101ABC101"]),
        platform: "shopee",
      })
    ).toThrow(/Mã đơn hàng|Order ID/i);
  });
});
