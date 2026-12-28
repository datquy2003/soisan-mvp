import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import {
  extractNormalizedOrders,
  parseExcelWorkbook,
} from "@/lib/parsers/common";
import { reconcileOrders } from "@/lib/reconcile/engine";
import {
  generateClaimTicket,
  generateSelectedOrdersClaimTicket,
} from "@/lib/reconcile/ticket-templates";
import {
  buildAccountantWorkbook,
  buildSelectedOrdersWorkbook,
} from "@/lib/export/accountant-xlsx";
import {
  buildExpectedPayoutFormulaText,
  buildLedgerMiddleColumns,
  computeLedgerFooterTotals,
  formatLedgerDateCell,
  getAllLedgerColumnCodes,
  getLedgerSettlementBadge,
  LEDGER_TOTAL_COLUMNS,
} from "@/lib/reconcile/ledger-columns";
import {
  SAMPLE_SKU_COSTS,
  generateShopeeSampleWorkbookBytes,
  generateTikTokSampleWorkbookBytes,
} from "@/lib/samples/generator";
import type { NormalizedOrder } from "@/lib/reconcile/types";

describe("Accountant Ledger Math & Payout Discrepancy Audit ([17] vs [18] -> [19])", () => {
  it("computes exact 0đ payoutDiscrepancy on every row of Shopee and TikTok sample datasets", () => {
    const shopeeBytes = generateShopeeSampleWorkbookBytes(true);
    const shopeePreview = parseExcelWorkbook(shopeeBytes, "shopee.xlsx", "shopee");
    const shopeeOrders = extractNormalizedOrders(
      shopeePreview.rawRows,
      shopeePreview.suggestedMapping,
      "shopee"
    );
    const shopeeResult = reconcileOrders(shopeeOrders, {
      platform: "shopee",
      skuCosts: SAMPLE_SKU_COSTS,
    });

    expect(shopeeResult.summary.payoutMismatchCount).toBe(0);
    expect(shopeeResult.summary.totalPayoutDiscrepancy).toBe(0);
    expect(shopeeResult.summary.totalExpectedNetPayout).toBe(
      shopeeResult.summary.totalNetPayout
    );
    for (const o of shopeeResult.orders) {
      expect(o.payoutDiscrepancy).toBe(0);
      expect(o.expectedNetPayout).toBe(o.netPayout);
    }

    const tiktokBytes = generateTikTokSampleWorkbookBytes(true);
    const tiktokPreview = parseExcelWorkbook(tiktokBytes, "tiktok.xlsx", "tiktok");
    const tiktokOrders = extractNormalizedOrders(
      tiktokPreview.rawRows,
      tiktokPreview.suggestedMapping,
      "tiktok"
    );
    const tiktokResult = reconcileOrders(tiktokOrders, {
      platform: "tiktok",
      skuCosts: SAMPLE_SKU_COSTS,
    });

    expect(tiktokResult.summary.payoutMismatchCount).toBe(0);
    expect(tiktokResult.summary.totalPayoutDiscrepancy).toBe(0);
    expect(tiktokResult.summary.totalExpectedNetPayout).toBe(
      tiktokResult.summary.totalNetPayout
    );
    for (const o of tiktokResult.orders) {
      expect(o.payoutDiscrepancy).toBe(0);
      expect(o.expectedNetPayout).toBe(o.netPayout);
    }
  });

  it("parses Hoàn xu người bán [11], Phí hoàn hàng [12], and Sàn trợ giá [14] from Excel headers accurately", () => {
    const headers = [
      "Mã đơn hàng",
      "Ngày đặt hàng",
      "Ngày thanh toán",
      "Trạng thái đơn hàng",
      "Mã SKU",
      "Tên sản phẩm",
      "Số lượng",
      "Giá sản phẩm",
      "Mã giảm giá của Shop",
      "Hoàn xu người bán",
      "Phí hoàn hàng",
      "Sàn trợ giá",
      "Phí cố định",
      "Phí thanh toán",
      "Phí dịch vụ",
      "Phí hạ tầng",
      "Hoa hồng tiếp thị liên kết",
      "Chênh lệch phí vận chuyển",
      "Thuế sàn khấu trừ",
      "Tổng số tiền đã thanh toán",
    ];

    const rows = [
      // Completed order with sellerCoinCashback=-5000 & platformSubsidy=+15000
      // Expected = 200000 + 15000 - 10000 - 5000 - 16000 - 10000 - 12000 - 3000 - 0 - 0 - 3000 = 156000
      [
        "SP-NEW-001",
        "2026-12-01",
        "2026-12-05",
        "Hoàn thành",
        "SKU-A",
        "Sản phẩm A",
        1,
        200000,
        -10000,
        -5000,
        0,
        15000,
        -16000,
        -10000,
        -12000,
        -3000,
        0,
        0,
        -3000,
        156000,
      ],
      // Returned order with dedicated Phí hoàn hàng = -22000
      // Expected = 0 - 0 - 0 - 0 - 22000 = -22000
      [
        "SP-RET-002",
        "2026-12-02",
        "2026-12-06",
        "Trả hàng/Hoàn tiền",
        "SKU-A",
        "Sản phẩm A",
        1,
        200000,
        0,
        0,
        -22000,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        -22000,
      ],
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    XLSX.utils.book_append_sheet(wb, ws, "Doanh thu");
    const bytes = new Uint8Array(
      XLSX.write(wb, { type: "array", bookType: "xlsx" })
    );

    const preview = parseExcelWorkbook(bytes, "shopee_extended.xlsx", "shopee");
    expect(preview.suggestedMapping.sellerCoinCashback).toBe("Hoàn xu người bán");
    expect(preview.suggestedMapping.returnFee).toBe("Phí hoàn hàng");
    expect(preview.suggestedMapping.platformSubsidy).toBe("Sàn trợ giá");

    const normalized = extractNormalizedOrders(
      preview.rawRows,
      preview.suggestedMapping,
      "shopee"
    );
    const result = reconcileOrders(normalized, {
      platform: "shopee",
      skuCosts: { "SKU-A": 90000 },
    });

    const completed = result.orders.find((o) => o.orderId === "SP-NEW-001")!;
    expect(completed.sellerCoinCashback).toBe(5000);
    expect(completed.platformSubsidy).toBe(15000);
    expect(completed.returnFee).toBe(0);
    expect(completed.expectedNetPayout).toBe(156000);
    expect(completed.payoutDiscrepancy).toBe(0);
    expect(completed.netProfit).toBe(66000);

    const returned = result.orders.find((o) => o.orderId === "SP-RET-002")!;
    expect(returned.returnFee).toBe(22000);
    expect(returned.expectedNetPayout).toBe(-22000);
    expect(returned.payoutDiscrepancy).toBe(0);
    expect(returned.flags.map((f) => f.code)).toContain("RETURN_FEE_LEAK");
    expect(returned.estimatedLeakAmount).toBe(22000);

    expect(result.summary.totalSellerCoinCashback).toBe(5000);
    expect(result.summary.totalReturnFee).toBe(22000);
    expect(result.summary.totalPlatformSubsidy).toBe(15000);
  });

  it("triggers Red-Flag Rule #7 PAYOUT_MISMATCH when platform underpays >= 1,000đ and ignores < 1,000đ noise or overpayments", () => {
    const orders: NormalizedOrder[] = [
      // Underpaid by 12,500đ -> MUST trigger PAYOUT_MISMATCH
      {
        orderId: "ORD-UNDERPAID",
        skuCode: "SKU-1",
        productName: "SP 1",
        quantity: 1,
        orderDate: "2026-12-01",
        settlementDate: "2026-12-05",
        orderStatus: "completed",
        rawStatus: "Hoàn thành",
        gmv: 200000,
        sellerVoucher: 10000,
        platformFeeFixed: 16000,
        platformFeePayment: 10000,
        platformFeeService: 10000,
        platformFeeInfra: 3000,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 3000,
        // Expected = 200000 - 10000 - 16000 - 10000 - 10000 - 3000 - 3000 = 148000
        netPayout: 135500,
      },
      // Rounding noise of 450đ (< 1,000đ) -> MUST NOT trigger PAYOUT_MISMATCH
      {
        orderId: "ORD-NOISE",
        skuCode: "SKU-1",
        productName: "SP 1",
        quantity: 1,
        orderDate: "2026-12-02",
        settlementDate: "2026-12-06",
        orderStatus: "completed",
        rawStatus: "Hoàn thành",
        gmv: 200000,
        sellerVoucher: 0,
        platformFeeFixed: 16000,
        platformFeePayment: 10000,
        platformFeeService: 10000,
        platformFeeInfra: 3000,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 3000,
        // Expected = 158000, Actual = 157550 (diff 450)
        netPayout: 157550,
      },
      // Overpaid by 5,000đ (discrepancy = -5000) -> MUST NOT trigger PAYOUT_MISMATCH
      {
        orderId: "ORD-OVERPAID",
        skuCode: "SKU-1",
        productName: "SP 1",
        quantity: 1,
        orderDate: "2026-12-03",
        settlementDate: "2026-12-07",
        orderStatus: "completed",
        rawStatus: "Hoàn thành",
        gmv: 200000,
        sellerVoucher: 0,
        platformFeeFixed: 16000,
        platformFeePayment: 10000,
        platformFeeService: 10000,
        platformFeeInfra: 3000,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 3000,
        // Expected = 158000, Actual = 163000
        netPayout: 163000,
      },
    ];

    const result = reconcileOrders(orders, {
      platform: "shopee",
      skuCosts: { "SKU-1": 80000 },
    });

    expect(result.summary.payoutMismatchCount).toBe(1);

    const underpaid = result.orders.find((o) => o.orderId === "ORD-UNDERPAID")!;
    expect(underpaid.expectedNetPayout).toBe(148000);
    expect(underpaid.payoutDiscrepancy).toBe(12500);
    expect(underpaid.flags.map((f) => f.code)).toContain("PAYOUT_MISMATCH");
    expect(underpaid.estimatedLeakAmount).toBe(12500);

    const noise = result.orders.find((o) => o.orderId === "ORD-NOISE")!;
    expect(noise.payoutDiscrepancy).toBe(450);
    expect(noise.flags.map((f) => f.code)).not.toContain("PAYOUT_MISMATCH");

    const overpaid = result.orders.find((o) => o.orderId === "ORD-OVERPAID")!;
    expect(overpaid.payoutDiscrepancy).toBe(-5000);
    expect(overpaid.flags.map((f) => f.code)).not.toContain("PAYOUT_MISMATCH");

    // Claim ticket (default + explicit PAYOUT_MISMATCH filter + batch selected orders)
    const defaultTicket = generateClaimTicket("shopee", result.flaggedOrders);
    expect(defaultTicket.orderCount).toBe(1);
    expect(defaultTicket.body).toContain("ORD-UNDERPAID");

    const mismatchTicket = generateClaimTicket(
      "shopee",
      result.flaggedOrders,
      "PAYOUT_MISMATCH"
    );
    expect(mismatchTicket.orderCount).toBe(1);
    expect(mismatchTicket.totalClaimAmount).toBe(12500);

    const batchTicket = generateSelectedOrdersClaimTicket("shopee", [
      underpaid,
      noise,
    ]);
    expect(batchTicket.orderCount).toBe(2);
    expect(batchTicket.totalClaimAmount).toBe(12950);
    expect(batchTicket.body).toContain("ORD-UNDERPAID");
    expect(batchTicket.body).toContain("ORD-NOISE");
    expect(batchTicket.body).toContain("148.000₫");

    // Verify Accountant Excel Sheet 4 includes numbered columns [1]..[21] in strictly ascending order
    const wb = buildAccountantWorkbook(result);
    const sheet4Rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets["Bang_Ke_Thue_Chi_Tiet"]
    );
    expect(sheet4Rows[0]["[17] Tiền phải thu"]).toBe(148000);
    expect(sheet4Rows[0]["[18] Tiền sàn trả"]).toBe(135500);
    expect(sheet4Rows[0]["[19] Chênh lệch"]).toBe(12500);

    const sheet4Headers = Object.keys(sheet4Rows[0]);
    const sheet4CodeNums = sheet4Headers
      .map((h) => h.match(/^\[(\d+)\]/)?.[1])
      .filter((n): n is string => Boolean(n))
      .map(Number);
    expect(sheet4CodeNums).toEqual(
      Array.from({ length: 21 }, (_, idx) => idx + 1)
    );

    // Selected Orders Excel also includes [1]..[21] strictly in ascending order
    const selectedWb = buildSelectedOrdersWorkbook(result.orders);
    const selectedRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      selectedWb.Sheets["Don_Chon_Doi_Soat"]
    );
    const selectedCodeNums = Object.keys(selectedRows[0])
      .map((h) => h.match(/^\[(\d+)\]/)?.[1])
      .filter((n): n is string => Boolean(n))
      .map(Number);
    expect(selectedCodeNums).toEqual(
      Array.from({ length: 21 }, (_, idx) => idx + 1)
    );
  });

  it("defines exactly 21 continuous numbered columns [1]..[21] with accurate footer totals and settlement badges", () => {
    const expectedCodes = Array.from({ length: 21 }, (_, i) => `[${i + 1}]`);
    expect(LEDGER_TOTAL_COLUMNS).toBe(21);
    expect(getAllLedgerColumnCodes("shopee")).toEqual(expectedCodes);
    expect(getAllLedgerColumnCodes("tiktok")).toEqual(expectedCodes);

    expect(buildExpectedPayoutFormulaText("shopee")).toContain("([4]+[5]+[6]+[7]+[8]) − [9] Thuế");
    expect(buildExpectedPayoutFormulaText("tiktok")).toContain("([4]+[5]+[6]+[7]+[8]) − [9] Thuế");

    const sampleOrders: NormalizedOrder[] = [
      {
        orderId: "ORD-OK-2",
        skuCode: "SKU-A",
        productName: "Áo A",
        quantity: 3,
        orderDate: "2026-12-01",
        completedDate: "2026-12-03",
        settlementDate: "2026-12-05",
        orderStatus: "completed",
        rawStatus: "Hoàn thành",
        gmv: 300_000,
        sellerVoucher: 0,
        platformFeeFixed: 15_000,
        platformFeePayment: 9_000,
        platformFeeService: 6_000,
        platformFeeInfra: 3_000,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 4_500,
        netPayout: 262_500,
      },
      {
        orderId: "ORD-CANCEL-0",
        skuCode: "SKU-A",
        productName: "Áo A",
        quantity: 2,
        orderDate: "2026-12-02",
        settlementDate: "",
        orderStatus: "cancelled",
        rawStatus: "Đã hủy",
        gmv: 200_000,
        sellerVoucher: 0,
        platformFeeFixed: 0,
        platformFeePayment: 0,
        platformFeeService: 0,
        platformFeeInfra: 0,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 0,
        netPayout: 0,
      },
      {
        orderId: "ADJ-01",
        skuCode: "N/A",
        productName: "Đền bù",
        quantity: 1,
        orderDate: "2026-12-04",
        settlementDate: "2026-12-04",
        orderStatus: "adjustment",
        rawStatus: "Điều chỉnh",
        gmv: 0,
        sellerVoucher: 0,
        platformFeeFixed: 0,
        platformFeePayment: 0,
        platformFeeService: 0,
        platformFeeInfra: 0,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 0,
        netPayout: 10_000,
      },
    ];

    const res = reconcileOrders(sampleOrders, {
      platform: "shopee",
      skuCosts: { "SKU-A": 50_000 },
    });
    const middleCols = buildLedgerMiddleColumns("shopee");
    expect(middleCols).toHaveLength(18); // 1 sticky + 18 middle + 2 trailing = 21

    const footer = computeLedgerFooterTotals(res.orders, middleCols);
    expect(footer.completedUnits).toBe(3);
    expect(footer.returnedUnits).toBe(2);
    expect(footer.gmv).toBe(300_000);
    expect(footer.returnedGmv).toBe(200_000);
    expect(footer.colSums.quantity).toBe(3);
    expect(footer.colSums.totalCogs).toBe(150_000);

    const okOrder = res.orders.find((o) => o.orderId === "ORD-OK-2")!;
    const cancelOrder = res.orders.find((o) => o.orderId === "ORD-CANCEL-0")!;
    expect(formatLedgerDateCell(okOrder)).toEqual({
      display: "2026-12-05",
      tooltip: "Đặt: 2026-12-01 • Hoàn thành: 2026-12-03 • Quyết toán: 2026-12-05",
    });
    expect(getLedgerSettlementBadge(okOrder)).toEqual({
      label: "Đã thanh toán",
      tone: "settled",
    });
    expect(getLedgerSettlementBadge(cancelOrder)).toEqual({
      label: "Đã đóng",
      tone: "closed",
    });
  });
});
