import { describe, expect, it } from "vitest";
import {
  extractNormalizedOrders,
  parseExcelWorkbook,
  parseVndNumber,
} from "@/lib/parsers/common";
import { reconcileOrders } from "@/lib/reconcile/engine";
import { generateClaimTicket } from "@/lib/reconcile/ticket-templates";
import {
  SAMPLE_SKU_COSTS,
  generateShopeeSampleWorkbookBytes,
  generateTikTokSampleWorkbookBytes,
} from "@/lib/samples/generator";
import { buildAccountantWorkbook } from "@/lib/export/accountant-xlsx";

describe("parseVndNumber", () => {
  it("parses Vietnamese and international currency formats accurately", () => {
    expect(parseVndNumber(289000)).toBe(289000);
    expect(parseVndNumber("1.250.000")).toBe(1250000);
    expect(parseVndNumber("1,250,000")).toBe(1250000);
    expect(parseVndNumber("-15,000")).toBe(-15000);
    expect(parseVndNumber("₫ 45,000")).toBe(45000);
    expect(parseVndNumber("(12,500)")).toBe(-12500);
    expect(parseVndNumber("150000.00")).toBe(150000);
    expect(parseVndNumber("-")).toBe(0);
    expect(parseVndNumber("")).toBe(0);
  });
});

describe("Shopee Excel Parser & Reconciliation Engine", () => {
  it("auto-detects header row past 5 metadata rows and flags all leakage rules", () => {
    const bytes = generateShopeeSampleWorkbookBytes();
    const preview = parseExcelWorkbook(bytes, "shopee_sample.xlsx", "shopee");

    expect(preview.detectedPlatform).toBe("shopee");
    expect(preview.sheetName).toBe("Doanh thu");
    expect(preview.headerRowIndex).toBe(5); // Skips 5 metadata rows!
    expect(preview.rawRows.length).toBe(20);
    expect(preview.suggestedMapping.orderId).toBe("Mã đơn hàng");
    expect(preview.suggestedMapping.netPayout).toBe("Tổng số tiền đã thanh toán");

    const normalized = extractNormalizedOrders(
      preview.rawRows,
      preview.suggestedMapping,
      "shopee"
    );
    expect(normalized.length).toBe(20);

    // Negative fee convention should be normalized to positive charges
    const firstOrder = normalized[0];
    expect(firstOrder.platformFeeFixed).toBe(23120);
    expect(firstOrder.platformFeeInfra).toBe(3000);
    expect(firstOrder.taxWithheld).toBe(4335);
    expect(firstOrder.netPayout).toBe(198255);

    const result = reconcileOrders(normalized, {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
      highFeeRatioThreshold: 0.3,
      adSpend: 250000,
    });

    // Verify counts & rules
    expect(result.summary.totalOrders).toBe(20);
    expect(result.summary.returnedOrders).toBe(3);
    expect(result.summary.completedOrders).toBe(17);

    // Order 261106ABC106: Return order with leaked fixed fee + service fee + shipping
    const returnLeakOrder = result.orders.find(
      (o) => o.orderId === "261106ABC106"
    );
    expect(returnLeakOrder).toBeDefined();
    expect(returnLeakOrder!.flags.map((f) => f.code)).toContain("NEGATIVE_PAYOUT");
    expect(returnLeakOrder!.flags.map((f) => f.code)).toContain("RETURN_FEE_LEAK");
    expect(returnLeakOrder!.totalCogs).toBe(0); // Returned orders shouldn't charge sold COGS

    // Order 261104ABC104: Completed order selling at a net loss after COGS
    const losingOrder = result.orders.find((o) => o.orderId === "261104ABC104");
    expect(losingOrder).toBeDefined();
    expect(losingOrder!.netProfit).toBe(180865 - 235000);
    expect(losingOrder!.flags.map((f) => f.code)).toContain("NEGATIVE_PROFIT");
    expect(losingOrder!.flags.map((f) => f.code)).toContain("HIGH_FEE_RATIO");

    // Order 261108ABC108: Shipping overcharge
    const shippingOrder = result.orders.find((o) => o.orderId === "261108ABC108");
    expect(shippingOrder).toBeDefined();
    expect(shippingOrder!.flags.map((f) => f.code)).toContain("SHIPPING_OVERCHARGE");

    // Order 261111ABC111: Missing COGS
    const missingCogsOrder = result.orders.find(
      (o) => o.orderId === "261111ABC111"
    );
    expect(missingCogsOrder).toBeDefined();
    expect(missingCogsOrder!.flags.map((f) => f.code)).toContain("MISSING_COGS");
    expect(result.summary.missingCogsSkuCount).toBe(1);

    // Financial identity check: totalNetProfit === totalNetPayout - totalCogs - adSpend
    expect(result.summary.totalNetProfit).toBe(
      result.summary.totalNetPayout -
        result.summary.totalCogs -
        result.summary.adSpend
    );

    // Ticket generator
    const ticket = generateClaimTicket("shopee", result.flaggedOrders);
    expect(ticket.orderCount).toBeGreaterThanOrEqual(5);
    expect(ticket.body).toContain("261106ABC106");
    expect(ticket.body).toContain("Shopee");

    // Accountant workbook export has 4 sheets
    const wb = buildAccountantWorkbook(result);
    expect(wb.SheetNames).toEqual([
      "Tong_Quan_Dong_Tien",
      "Don_Co_Do_Khieu_Nai",
      "Hieu_Qua_SKU",
      "Bang_Ke_Thue_Chi_Tiet",
    ]);
  });

  it("enforces guest row limit accurately when configured", () => {
    const bytes = generateShopeeSampleWorkbookBytes();
    const preview = parseExcelWorkbook(bytes, "shopee_sample.xlsx", "shopee");
    const normalized = extractNormalizedOrders(
      preview.rawRows,
      preview.suggestedMapping,
      "shopee"
    );

    const limited = reconcileOrders(normalized, {
      platform: "shopee",
      guestRowLimit: 10,
    });
    expect(limited.summary.totalOrders).toBe(10);
    expect(limited.summary.originalRowCount).toBe(20);
    expect(limited.summary.truncatedByGuestLimit).toBe(true);
  });
});

describe("TikTok Shop Excel Parser & Reconciliation Engine", () => {
  it("parses TikTok Shop settlement workbook and detects refund & high affiliate leaks", () => {
    const bytes = generateTikTokSampleWorkbookBytes();
    const preview = parseExcelWorkbook(bytes, "tiktok_sample.xlsx");

    expect(preview.detectedPlatform).toBe("tiktok");
    expect(preview.sheetName).toBe("Order details");
    expect(preview.rawRows.length).toBe(10);

    const normalized = extractNormalizedOrders(
      preview.rawRows,
      preview.suggestedMapping,
      "tiktok"
    );

    const result = reconcileOrders(normalized, {
      platform: "tiktok",
      skuCosts: SAMPLE_SKU_COSTS,
    });

    expect(result.summary.totalOrders).toBe(10);
    expect(result.summary.returnedOrders).toBe(2);
    expect(result.summary.flaggedOrdersCount).toBeGreaterThanOrEqual(4);
    expect(result.skuSummaries[0].skuCode).toBe("SET-THE-THAO-NAM");
    expect(result.skuSummaries[0].isLosingMoney).toBe(true);
  });
});
