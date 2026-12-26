import { describe, expect, it } from "vitest";
import type { TicketStatus } from "@/lib/db/types";
import type { ReconciledOrder } from "@/lib/reconcile/types";
import {
  buildBulkClaimRows,
  buildBulkOrderIdListText,
  describeClaimTicketPanelState,
  describeRedFlagsEmptyFilter,
  selectClaimableOrders,
} from "@/lib/reconcile/bulk-claim";

function makeOrder(
  orderId: string,
  leak: number,
  flagCode: ReconciledOrder["flags"][number]["code"] = "PAYOUT_MISMATCH"
): ReconciledOrder {
  return {
    orderId,
    skuCode: `SKU-${orderId}`,
    productName: `SP ${orderId}`,
    quantity: 1,
    orderDate: "2026-11-10",
    settlementDate: "2026-11-15",
    orderStatus: "completed",
    rawStatus: "Hoàn thành",
    gmv: 200_000,
    sellerVoucher: 0,
    sellerCoinCashback: 0,
    returnFee: 0,
    platformSubsidy: 0,
    platformFeeFixed: 15_000,
    platformFeePayment: 5_000,
    platformFeeService: 10_000,
    platformFeeInfra: 3_000,
    totalPlatformFees: 33_000,
    affiliateFee: 0,
    totalFeesWithAffiliate: 33_000,
    feeRatio: 0.165,
    shippingDiff: -12_000,
    taxWithheld: 3_000,
    expectedNetPayout: 164_000,
    netPayout: 144_000,
    payoutDiscrepancy: leak,
    cogsUnit: 90_000,
    totalCogs: 90_000,
    netProfit: 54_000,
    profitMargin: 0.27,
    flags: [
      {
        code: flagCode,
        severity: "high",
        title: `Lỗi ${flagCode}`,
        detail: "Chi tiết",
        estimatedLoss: leak,
      },
    ],
    hasActionableFlag: true,
    estimatedLeakAmount: leak,
  };
}

describe("bulk-claim helpers", () => {
  it("filters claimable flags, respects onlyOpenTickets, and sorts descending by leak", () => {
    const o1 = makeOrder("ORD-001", 25_000, "PAYOUT_MISMATCH");
    const o2 = makeOrder("ORD-002", 80_000, "SHIPPING_OVERCHARGE");
    const o3 = makeOrder("ORD-003", 50_000, "RETURN_FEE_LEAK");
    const o4 = makeOrder("ORD-004", 40_000, "HIGH_FEE_RATIO"); // Excluded in ALL claimable mode

    const ticketMap: Record<string, TicketStatus> = {
      "ORD-001": "open",
      "ORD-002": "submitted",
      "ORD-003": "refunded",
    };

    // Without onlyOpenTickets: all 3 claimable orders sorted desc
    const allClaimable = selectClaimableOrders({
      flaggedOrders: [o1, o2, o3, o4],
      ticketStatusByOrderId: ticketMap,
      onlyOpenTickets: false,
    });
    expect(allClaimable.map((o) => o.orderId)).toEqual([
      "ORD-002",
      "ORD-003",
      "ORD-001",
    ]);

    // With onlyOpenTickets: excludes submitted and refunded
    const openOnly = selectClaimableOrders({
      flaggedOrders: [o1, o2, o3, o4],
      ticketStatusByOrderId: ticketMap,
      onlyOpenTickets: true,
    });
    expect(openOnly.map((o) => o.orderId)).toEqual(["ORD-001"]);

    // With explicit filterCode = HIGH_FEE_RATIO: selects o4
    const highFeeOnly = selectClaimableOrders({
      flaggedOrders: [o1, o2, o3, o4],
      filterCode: "HIGH_FEE_RATIO",
    });
    expect(highFeeOnly.map((o) => o.orderId)).toEqual(["ORD-004"]);
  });

  it("includes all >30 order IDs in comma list & itemized lines without truncation", () => {
    const orders = Array.from({ length: 38 }, (_, i) =>
      makeOrder(`SPX-${String(i + 1).padStart(3, "0")}`, 10_000 + i * 100)
    );
    const text = buildBulkOrderIdListText(orders, "shopee");

    expect(text).toContain("38 đơn");
    expect(text).toContain("SPX-001");
    expect(text).toContain("SPX-038");
    expect(text).toContain("SPX-037, SPX-038");
    expect(text).not.toContain("... và");
  });

  it("builds structured Excel rows with summary total row", () => {
    const orders = [makeOrder("TT-1", 30_000), makeOrder("TT-2", 70_000)];
    const rows = buildBulkClaimRows(orders, {
      "TT-1": "open",
      "TT-2": "submitted",
    });

    expect(rows).toHaveLength(3);
    expect(rows[0]["Mã đơn hàng"]).toBe("TT-1");
    expect(rows[0]["Hạn khiếu nại"]).toContain("22/11/2026");
    expect(rows[0]["Trạng thái Ticket"]).toBe("Chưa gửi Ticket");
    expect(rows[1]["Hạn khiếu nại"]).toBe("Đã xử lý");
    expect(rows[1]["Trạng thái Ticket"]).toBe("Đã gửi sàn");
    expect(rows[2].STT).toBe("TỔNG");
    expect(rows[2]["Ước tính lệch / Cần đòi"]).toBe(100_000);
    expect(rows[2].GMV).toBe(400_000);
  });

  it("guides sellers to Tab 2 when NEGATIVE_PROFIT is empty due to missing SKU COGS", () => {
    const missing = describeRedFlagsEmptyFilter({
      filter: "NEGATIVE_PROFIT",
      missingCogsSkuCount: 12,
    });
    expect(missing.tone).toBe("amber");
    expect(missing.showJumpToSkus).toBe(true);
    expect(missing.title).toContain("12 mã SKU");

    const allEntered = describeRedFlagsEmptyFilter({
      filter: "NEGATIVE_PROFIT",
      missingCogsSkuCount: 0,
    });
    expect(allEntered.tone).toBe("emerald");
    expect(allEntered.showJumpToSkus).toBe(false);
    expect(allEntered.title).toContain("Không có đơn bán lỗ");

    const mismatchEmpty = describeRedFlagsEmptyFilter({
      filter: "PAYOUT_MISMATCH",
      missingCogsSkuCount: 5,
    });
    expect(mismatchEmpty.tone).toBe("emerald");
    expect(mismatchEmpty.showJumpToSkus).toBe(false);
    expect(mismatchEmpty.title).toContain("Lệch tiền sàn trả");
  });

  it("hides empty 0đ claim tickets and separates internal pricing flags from platform refund tickets", () => {
    const negProfit = describeClaimTicketPanelState({
      filter: "NEGATIVE_PROFIT",
      claimableCount: 0,
      allClaimableCount: 15,
      hasTicketTracking: false,
      onlyOpenTickets: true,
    });
    expect(negProfit.mode).toBe("internal_advisory");
    expect(negProfit.showSwitchToAllClaimable).toBe(true);
    expect(negProfit.showJumpToSkus).toBe(true);

    const highFee = describeClaimTicketPanelState({
      filter: "HIGH_FEE_RATIO",
      claimableCount: 10,
      allClaimableCount: 15,
      hasTicketTracking: false,
      onlyOpenTickets: true,
    });
    expect(highFee.mode).toBe("internal_advisory");
    expect(highFee.showSwitchToAllClaimable).toBe(true);

    const emptyClaim = describeClaimTicketPanelState({
      filter: "PAYOUT_MISMATCH",
      claimableCount: 0,
      allClaimableCount: 8,
      hasTicketTracking: true,
      onlyOpenTickets: true,
    });
    expect(emptyClaim.mode).toBe("empty_claimable");
    expect(emptyClaim.showSwitchToAllClaimable).toBe(true);
    expect(emptyClaim.description).toContain("Chưa gửi Ticket");

    const normal = describeClaimTicketPanelState({
      filter: "ALL",
      claimableCount: 8,
      allClaimableCount: 8,
      hasTicketTracking: false,
      onlyOpenTickets: true,
    });
    expect(normal.mode).toBe("show_ticket");
  });
});
