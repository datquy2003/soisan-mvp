import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { normalizeTikTokStatus } from "@/lib/parsers/tiktok";
import {
  extractNormalizedOrders,
  parseExcelWorkbook,
} from "@/lib/parsers/common";
import { reconcileOrders } from "@/lib/reconcile/engine";
import { computeSubscriptionWindow } from "@/lib/payments/vietqr";
import { analyzeUnsettledOrders } from "@/lib/reconcile/unsettled-checker";
import {
  buildAccountantWorkbook,
  buildConsolidatedAgencyWorkbook,
} from "@/lib/export/accountant-xlsx";
import {
  SAMPLE_SKU_COSTS,
  generateShopeeSampleWorkbookBytes,
  generateTikTokSampleWorkbookBytes,
} from "@/lib/samples/generator";
import type { AuditSessionRecord, ShopRecord } from "@/lib/db/types";
import type { NormalizedOrder } from "@/lib/reconcile/types";

describe("Financial Algorithm Accuracy Regression Suite", () => {
  it("classifies Vietnamese TikTok 'Hoàn thành' as completed, not returned", () => {
    expect(normalizeTikTokStatus("Hoàn thành")).toBe("completed");
    expect(normalizeTikTokStatus("Đã hoàn thành")).toBe("completed");
    expect(normalizeTikTokStatus("Đã giao")).toBe("completed");
    expect(normalizeTikTokStatus("Order")).toBe("completed");
    expect(normalizeTikTokStatus("Hoàn tiền")).toBe("returned");
    expect(normalizeTikTokStatus("Trả hàng/Hoàn tiền")).toBe("returned");
    expect(normalizeTikTokStatus("Hoàn hàng")).toBe("returned");
    expect(normalizeTikTokStatus("Refund")).toBe("returned");
    expect(normalizeTikTokStatus("Đã hủy")).toBe("cancelled");
    expect(normalizeTikTokStatus("Điều chỉnh / Bồi thường")).toBe("adjustment");
  });

  it("excludes returned/cancelled orders from totalGmv while tracking returnedGmv separately and matching exact 1.50% tax ratio", () => {
    const shopeeBytes = generateShopeeSampleWorkbookBytes(true);
    const spPreview = parseExcelWorkbook(shopeeBytes, "shopee.xlsx", "shopee");
    const spOrders = extractNormalizedOrders(
      spPreview.rawRows,
      spPreview.suggestedMapping,
      "shopee"
    );
    const spResult = reconcileOrders(spOrders, {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
      adSpend: 250_000,
    });

    // Shopee demo: 17 completed orders sum to 5,686,000đ; 3 returned orders sum to 817,000đ
    expect(spResult.summary.totalGmv).toBe(5_686_000);
    expect(spResult.summary.returnedGmv).toBe(817_000);
    expect(spResult.summary.totalTaxWithheld / spResult.summary.totalGmv).toBeCloseTo(
      0.015,
      4
    );

    // Adjustment penalty row must NOT trigger NEGATIVE_PAYOUT red flag (kept in dedicated Adjustments breakdown)
    const adjPenalty = spResult.orders.find(
      (o) => o.orderId === "ADJ-SP-261127-02"
    )!;
    expect(adjPenalty.orderStatus).toBe("adjustment");
    expect(adjPenalty.netPayout).toBe(-35_000);
    expect(adjPenalty.flags).toEqual([]);
    expect(adjPenalty.hasActionableFlag).toBe(false);

    // TikTok demo: completed GMV only -> exact 1.50% tax ratio
    const ttBytes = generateTikTokSampleWorkbookBytes(true);
    const ttPreview = parseExcelWorkbook(ttBytes, "tiktok.xlsx", "tiktok");
    const ttOrders = extractNormalizedOrders(
      ttPreview.rawRows,
      ttPreview.suggestedMapping,
      "tiktok"
    );
    const ttResult = reconcileOrders(ttOrders, {
      platform: "tiktok",
      skuCosts: SAMPLE_SKU_COSTS,
    });
    expect(ttResult.summary.returnedGmv).toBeGreaterThan(0);
    expect(ttResult.summary.totalTaxWithheld / ttResult.summary.totalGmv).toBeCloseTo(
      0.015,
      4
    );
  });

  it("prioritizes completed rows for negative fee sign detection and auto-negates positive seller-paid shipping charges", () => {
    const headers = [
      "Mã đơn hàng",
      "Trạng thái đơn hàng",
      "Mã SKU",
      "Giá sản phẩm",
      "Phí cố định",
      "Phí vận chuyển người bán chịu",
      "Tổng số tiền đã thanh toán",
    ];
    // 1 completed order (-10000 fee, +15000 positive seller-paid shipping charge)
    // + 1 returned order (+10000 fee refund, 0 shipping)
    // Tie in total row sign counts (1 neg vs 1 pos), so completed-row priority MUST flip fee sign!
    const rows = [
      ["ORD-1", "Hoàn thành", "SKU-1", 100_000, -10_000, 15_000, 75_000],
      ["ORD-2", "Trả hàng/Hoàn tiền", "SKU-1", 100_000, 10_000, 0, 10_000],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([headers, ...rows]),
      "Doanh thu"
    );
    const bytes = new Uint8Array(
      XLSX.write(wb, { type: "array", bookType: "xlsx" })
    );

    const preview = parseExcelWorkbook(bytes, "tiny_tie.xlsx", "shopee");
    const orders = extractNormalizedOrders(
      preview.rawRows,
      preview.suggestedMapping,
      "shopee"
    );

    expect(orders[0].platformFeeFixed).toBe(10_000);
    expect(orders[0].shippingDiff).toBe(-15_000);
    expect(orders[1].platformFeeFixed).toBe(-10_000);
  });

  it("catches payment, infra, and affiliate fee leaks on returned orders in RETURN_FEE_LEAK", () => {
    const orders: NormalizedOrder[] = [
      {
        orderId: "RET-INFRA-AFF",
        skuCode: "SKU-A",
        productName: "SP A",
        quantity: 1,
        orderDate: "2026-12-01",
        settlementDate: "2026-12-05",
        orderStatus: "returned",
        rawStatus: "Trả hàng/Hoàn tiền",
        gmv: 300_000,
        sellerVoucher: 0,
        platformFeeFixed: 0,
        platformFeePayment: 4_500,
        platformFeeService: 0,
        platformFeeInfra: 3_000,
        affiliateFee: 18_000,
        shippingDiff: 0,
        taxWithheld: 0,
        netPayout: -25_500,
      },
    ];

    const res = reconcileOrders(orders, { platform: "shopee" });
    const leakFlag = res.orders[0].flags.find(
      (f) => f.code === "RETURN_FEE_LEAK"
    );
    expect(leakFlag).toBeDefined();
    expect(leakFlag!.estimatedLoss).toBe(25_500);
    expect(leakFlag!.detail).toContain("phí thanh toán");
    expect(leakFlag!.detail).toContain("phí hạ tầng");
    expect(leakFlag!.detail).toContain("hoa hồng Affiliate");
  });

  it("sums multi-SKU line-item amounts without double-counting order-level totals and honors later settlement referenceDateIso", () => {
    // Case A: Line-item column ("SKU Subtotal After Discount") -> MUST sum rows of same orderId
    const lineWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      lineWb,
      XLSX.utils.aoa_to_sheet([
        [
          "Order ID",
          "Order Status",
          "Created Time",
          "Delivered Time",
          "Seller SKU",
          "SKU Subtotal After Discount",
        ],
        ["MULTI-1", "Delivered", "2026-10-01", "2026-10-05", "SKU-1", 120_000],
        ["MULTI-1", "Delivered", "2026-10-01", "2026-10-05", "SKU-2", 180_000],
      ]),
      "Orders"
    );
    const lineBytes = new Uint8Array(
      XLSX.write(lineWb, { type: "array", bookType: "xlsx" })
    );
    const lineRes = analyzeUnsettledOrders({
      orderReportData: lineBytes,
      fileName: "orders_line.xlsx",
      settledOrderIds: new Set(),
      referenceDateIso: "2026-11-01", // Later than maxSeenDate 2026-10-05 -> 27 days held!
    });
    expect(lineRes.overdueHeldCount).toBe(1);
    expect(lineRes.overdueHeldAmount).toBe(300_000);
    expect(lineRes.overdueOrders[0].daysSinceDelivered).toBe(27);

    // Case B: Order-level column ("Tổng giá trị đơn hàng") -> MUST NOT double-count repeated order total
    const orderWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      orderWb,
      XLSX.utils.aoa_to_sheet([
        [
          "Mã đơn hàng",
          "Trạng thái Đơn hàng",
          "Ngày đặt hàng",
          "Thời gian hoàn thành đơn hàng",
          "SKU phân loại hàng",
          "Tổng giá trị đơn hàng",
        ],
        ["MULTI-2", "Hoàn thành", "2026-10-01", "2026-10-05", "SKU-1", 450_000],
        ["MULTI-2", "Hoàn thành", "2026-10-01", "2026-10-05", "SKU-2", 450_000],
      ]),
      "Orders"
    );
    const orderBytes = new Uint8Array(
      XLSX.write(orderWb, { type: "array", bookType: "xlsx" })
    );
    const orderRes = analyzeUnsettledOrders({
      orderReportData: orderBytes,
      fileName: "orders_total.xlsx",
      settledOrderIds: new Set(),
      referenceDateIso: "2026-11-01",
    });
    expect(orderRes.overdueHeldCount).toBe(1);
    expect(orderRes.overdueHeldAmount).toBe(450_000);
  });

  it("includes [11]/[12]/[14] rows in Accountant Sheet 1 and 'Chi phí Ads' column in Agency Sheet 2", () => {
    const orders: NormalizedOrder[] = [
      {
        orderId: "ORD-X1",
        skuCode: "SKU-1",
        productName: "SP 1",
        quantity: 1,
        orderDate: "2026-12-01",
        settlementDate: "2026-12-05",
        orderStatus: "completed",
        rawStatus: "Hoàn thành",
        gmv: 200_000,
        sellerVoucher: 10_000,
        sellerCoinCashback: 5_000,
        returnFee: 0,
        platformSubsidy: 15_000,
        platformFeeFixed: 16_000,
        platformFeePayment: 10_000,
        platformFeeService: 10_000,
        platformFeeInfra: 3_000,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 3_000,
        netPayout: 158_000,
      },
      {
        orderId: "ORD-X2",
        skuCode: "SKU-1",
        productName: "SP 1",
        quantity: 1,
        orderDate: "2026-12-02",
        settlementDate: "2026-12-06",
        orderStatus: "returned",
        rawStatus: "Trả hàng/Hoàn tiền",
        gmv: 200_000,
        sellerVoucher: 0,
        sellerCoinCashback: 0,
        returnFee: 20_000,
        platformSubsidy: 0,
        platformFeeFixed: 0,
        platformFeePayment: 0,
        platformFeeService: 0,
        platformFeeInfra: 0,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 0,
        netPayout: -20_000,
      },
    ];

    const res = reconcileOrders(orders, {
      platform: "shopee",
      skuCosts: { "SKU-1": 80_000 },
      adSpend: 25_000,
    });
    const wb = buildAccountantWorkbook(res);
    const sheet1 = XLSX.utils.sheet_to_json<unknown[]>(
      wb.Sheets["Tong_Quan_Dong_Tien"],
      { header: 1 }
    );
    const labels = sheet1.map((r) => String(r[0] ?? ""));
    expect(labels.some((l) => l.includes("Sàn trợ giá"))).toBe(true);
    expect(labels.some((l) => l.includes("Hoàn xu người bán"))).toBe(true);
    expect(labels.some((l) => l.includes("Phí hoàn hàng"))).toBe(true);
    expect(labels.some((l) => l.includes("Doanh thu đơn hoàn"))).toBe(true);

    // Agency consolidated Sheet 2 includes "Chi phí Ads"
    const shops: ShopRecord[] = [
      {
        id: "shop-1",
        userId: "u1",
        name: "Shop Thời Trang",
        platform: "shopee",
        customColumnMap: {},
        createdAt: "2026-12-01T00:00:00Z",
      },
    ];
    const sessions: AuditSessionRecord[] = [
      {
        id: "sess-1",
        shopId: "shop-1",
        shopName: "Shop Thời Trang",
        userId: "u1",
        platform: "shopee",
        fileName: "T12.xlsx",
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
        totalOrders: 50,
        completedOrders: 48,
        returnedOrders: 2,
        totalGmv: 10_000_000,
        totalSellerVoucher: 0,
        totalFees: 1_800_000,
        totalAffiliateFee: 200_000,
        totalShippingLoss: 0,
        totalTaxWithheld: 150_000,
        totalNetPayout: 7_850_000,
        totalCogs: 4_000_000,
        adSpend: 1_200_000,
        totalNetProfit: 2_650_000,
        flaggedOrdersCount: 2,
        potentialLeakAmount: 80_000,
        createdAt: "2026-12-31T00:00:00Z",
      },
    ];
    const agencyWb = buildConsolidatedAgencyWorkbook(sessions, shops, "ACME");
    const sheet2 = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      agencyWb.Sheets["So_Sanh_Tung_Gian_Hang"]
    );
    expect(sheet2[0]["Chi phí Ads"]).toBe(1_200_000);
    expect(sheet2[0]["Biên ròng (%)"]).toBe("26,5%");
  });

  it("never shortens an active Agency plan if a stale lower-tier Pro window is evaluated", () => {
    const now = new Date("2026-12-26T10:00:00.000Z");
    const agencyStart = "2026-12-01T10:00:00.000Z";
    const agencyEnd = "2027-12-01T10:00:00.000Z";

    const win = computeSubscriptionWindow({
      now,
      currentTier: "agency",
      currentStartedAt: agencyStart,
      currentExpiresAt: agencyEnd,
      incomingTier: "pro",
      billingMonths: 1,
    });

    expect(win.startsAt.toISOString()).toBe(agencyStart);
    expect(win.endsAt.toISOString()).toBe(agencyEnd);
    expect(win.stackedRenewal).toBe(false);
    expect(win.bonusDaysAdded).toBe(0);
  });

  it("does not mark return-only SKUs (unitsSold=0) as missing COGS and flags them as losing money accurately", () => {
    const orders: NormalizedOrder[] = [
      {
        orderId: "RET-ONLY-SKU-1",
        skuCode: "SKU-ONLY-RETURN",
        productName: "SP Chỉ Có Đơn Hoàn",
        quantity: 1,
        orderDate: "2026-12-01",
        settlementDate: "2026-12-05",
        orderStatus: "returned",
        rawStatus: "Trả hàng/Hoàn tiền",
        gmv: 250_000,
        sellerVoucher: 0,
        platformFeeFixed: 0,
        platformFeePayment: 0,
        platformFeeService: 0,
        platformFeeInfra: 0,
        affiliateFee: 0,
        shippingDiff: -22_000,
        taxWithheld: 0,
        netPayout: -22_000,
      },
    ];

    const res = reconcileOrders(orders, { platform: "shopee", skuCosts: {} });
    expect(res.summary.missingCogsSkuCount).toBe(0);
    expect(res.skuSummaries[0].missingCogs).toBe(false);
    expect(res.skuSummaries[0].isLosingMoney).toBe(true);
    expect(res.skuSummaries[0].totalGmv).toBe(0);
    expect(res.skuSummaries[0].returnedGmv).toBe(250_000);
    expect(res.skuSummaries[0].totalNetProfit).toBe(-22_000);
  });

  it("marks TikTok sellerVoucher as a reference row in Sheet 1 so accountants never double-deduct it from TikTok GMV", () => {
    const ttBytes = generateTikTokSampleWorkbookBytes(true);
    const ttPreview = parseExcelWorkbook(ttBytes, "tiktok.xlsx", "tiktok");
    const ttOrders = extractNormalizedOrders(
      ttPreview.rawRows,
      ttPreview.suggestedMapping,
      "tiktok"
    );
    const ttResult = reconcileOrders(ttOrders, {
      platform: "tiktok",
      skuCosts: SAMPLE_SKU_COSTS,
    });
    const wb = buildAccountantWorkbook(ttResult);
    const sheet1 = XLSX.utils.sheet_to_json<unknown[]>(
      wb.Sheets["Tong_Quan_Dong_Tien"],
      { header: 1 }
    );
    const voucherRow = sheet1.find((r) =>
      String(r[0] ?? "").includes("Mã giảm giá của Shop")
    );
    expect(voucherRow).toBeDefined();
    expect(String(voucherRow![0])).toContain("đã trừ sẵn trong GMV TikTok");
    expect(Number(voucherRow![1])).toBeGreaterThanOrEqual(0);
  });

  it("maps and auto-negates Vietnamese 'Phí vận chuyển người bán chịu' on TikTok Shop settlement files", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [
        "Order/adjustment ID",
        "Order created time",
        "Order settled time",
        "Type",
        "Seller SKU",
        "Product Name",
        "Quantity",
        "Subtotal after seller discounts",
        "TikTok Shop commission fee",
        "Phí vận chuyển người bán chịu",
        "Total settlement amount",
      ],
      [
        "TT-SHIP-01",
        "2026-12-01",
        "2026-12-08",
        "Hoàn thành",
        "SKU-TT",
        "Sản phẩm TikTok",
        1,
        200_000,
        -16_000,
        12_000,
        172_000,
      ],
      [
        "TT-SHIP-02",
        "2026-12-02",
        "2026-12-10",
        "Hoàn tiền",
        "SKU-TT",
        "Sản phẩm TikTok",
        1,
        200_000,
        0,
        18_000,
        -18_000,
      ],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Order details");
    const bytes = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
    const parsed = parseExcelWorkbook(bytes, "tiktok_vn_ship.xlsx", "tiktok");
    expect(parsed.suggestedMapping.shippingDiff).toBe("Phí vận chuyển người bán chịu");

    const orders = extractNormalizedOrders(
      parsed.rawRows,
      parsed.suggestedMapping,
      parsed.detectedPlatform
    );
    expect(orders[0].shippingDiff).toBe(-12_000);
    expect(orders[1].shippingDiff).toBe(-18_000);
  });
});
