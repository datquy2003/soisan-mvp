import { describe, expect, it } from "vitest";
import { localizeDbError } from "@/lib/db/audit-service";
import {
  getShopQuotaExceededMessage,
  validateShopInput,
} from "@/lib/db/shop-helpers";
import {
  buildAccountantWorkbook,
  buildConsolidatedAgencyWorkbook,
} from "@/lib/export/accountant-xlsx";
import { searchGuideContent } from "@/lib/guide/guide-content";
import { formatExcelHeaderOptionLabel } from "@/lib/parsers/column-mapper-helpers";
import {
  calculateCyclePrice,
  getCycleLabel,
  getLocalizedPlan,
} from "@/lib/payments/vietqr";
import {
  getSupportCategoryLabel,
  getSupportStatusLabel,
  validateAuthFormInput,
  validateSupportReportInput,
} from "@/lib/profile/validation";
import {
  describeClaimTicketPanelState,
  describeRedFlagsEmptyFilter,
} from "@/lib/reconcile/bulk-claim";
import { evaluateClaimDeadline } from "@/lib/reconcile/claim-deadline";
import { formatVnd, reconcileOrders } from "@/lib/reconcile/engine";
import { formatVndInput, parseVndInput } from "@/lib/reconcile/formatters";
import {
  buildZaloSummaryText,
  compareAuditSessions,
  validateSessionRename,
} from "@/lib/reconcile/report-summary";
import { validateAndNormalizeEmail } from "@/lib/security/request-guards";
import type { AuditSessionRecord, ShopRecord } from "@/lib/db/types";
import type { NormalizedOrder } from "@/lib/reconcile/types";

describe("Phase 3 i18n coverage & backwards compatibility", () => {
  it("translates all PostgreSQL trigger RAISE EXCEPTION errors in English mode while preserving Vietnamese by default", () => {
    const cases: Array<[string, RegExp]> = [
      [
        "Đã đạt giới hạn tối đa 5 gian hàng của gói PRO.",
        /maximum limit of 5 shops for the PRO plan/i,
      ],
      [
        "Gói Miễn phí chỉ lưu tối đa 2 kỳ lịch sử đối soát.",
        /Free plan stores up to 2 reconciliation sessions/i,
      ],
      [
        "Gói Miễn phí chỉ cho phép lưu tối đa 50 đơn hàng mỗi phiên đối soát.",
        /Free plan allows saving up to 50 orders/i,
      ],
      [
        "Tài khoản đang bị cấm sử dụng, không thể thay đổi hoặc xóa dữ liệu.",
        /suspended and cannot modify or delete data/i,
      ],
      [
        "Không có quyền tự thay đổi gói cước, thời hạn sử dụng hoặc trạng thái khuyến mãi.",
        /do not have permission/i,
      ],
      [
        "Tính năng White-label thương hiệu chỉ dành cho gói Agency còn hiệu lực.",
        /White-label branding is exclusively available/i,
      ],
      [
        "Theo dõi tiến độ Ticket hoàn tiền là tính năng của gói Pro / Agency còn hiệu lực.",
        /Claim ticket progress tracking requires/i,
      ],
      [
        "new row violates row-level security policy for table shops",
        /database security policy/i,
      ],
    ];

    for (const [viMsg, enPattern] of cases) {
      expect(localizeDbError(viMsg, "vi")).toBe(viMsg);
      expect(localizeDbError(viMsg)).toBe(viMsg);
      expect(localizeDbError(viMsg, "en")).toMatch(enPattern);
    }
  });

  it("localizes ColumnMapper labels cleanly without leaking Vietnamese hints in English mode", () => {
    expect(formatExcelHeaderOptionLabel("Total settlement amount", "vi")).toContain(
      "Tổng tiền thực nhận"
    );
    expect(formatExcelHeaderOptionLabel("Total settlement amount", "en")).toBe(
      "Total settlement amount"
    );
    expect(formatExcelHeaderOptionLabel("Subtotal after seller discounts", "en")).toBe(
      "Subtotal after seller discounts"
    );
  });

  it("localizes RedFlags empty filter guidance & claim ticket visibility state", () => {
    const emptyLoss = describeRedFlagsEmptyFilter({
      filter: "NEGATIVE_PROFIT",
      missingCogsSkuCount: 3,
      locale: "en",
    });
    expect(emptyLoss.title).toMatch(/COGS/i);
    expect(emptyLoss.title).toContain("3");
    expect(emptyLoss.description).toMatch(/Tab 2/i);
    expect(emptyLoss.showJumpToSkus).toBe(true);

    const hiddenTicket = describeClaimTicketPanelState({
      filter: "PAYOUT_MISMATCH",
      claimableCount: 0,
      allClaimableCount: 4,
      hasTicketTracking: false,
      onlyOpenTickets: false,
      locale: "en",
    });
    expect(hiddenTicket.mode).toBe("empty_claimable");
    expect(hiddenTicket.title).toMatch(/No claimable orders/i);
    expect(hiddenTicket.showSwitchToAllClaimable).toBe(true);
  });

  it("supports English cross-tab search on /guide without regressing Vietnamese search", () => {
    expect(searchGuideContent("break-even", "en").totalCount).toBeGreaterThan(0);
    expect(searchGuideContent("claim deadline", "en").totalCount).toBeGreaterThan(0);
    expect(searchGuideContent("prorated", "en").totalCount).toBeGreaterThan(0);
    expect(searchGuideContent("hòa vốn", "vi").totalCount).toBeGreaterThan(0);
    expect(searchGuideContent("đua hạn", "vi").totalCount).toBeGreaterThan(0);
  });

  it("formats VND currency inputs and parses both comma and dot thousands separators", () => {
    expect(formatVnd(125000, "vi")).toBe("125.000₫");
    expect(formatVnd(125000, "en")).toBe("125,000₫");
    expect(formatVndInput(115000, "vi")).toBe("115.000");
    expect(formatVndInput(115000, "en")).toBe("115,000");
    expect(parseVndInput("115,000")).toBe(115000);
    expect(parseVndInput("115.000")).toBe(115000);
  });

  it("produces fully localized English red flags, claim deadlines, Zalo summary, comparison & workbooks", () => {
    const orders: NormalizedOrder[] = [
      {
        orderId: "ORD-LOSS-1",
        skuCode: "SKU-A",
        productName: "Polo Shirt",
        quantity: 1,
        orderDate: "2026-11-10",
        completedDate: "2026-11-12",
        settlementDate: "2026-11-15",
        orderStatus: "completed",
        rawStatus: "Order",
        gmv: 200000,
        sellerVoucher: 0,
        sellerCoinCashback: 0,
        returnFee: 0,
        platformSubsidy: 0,
        platformFeeFixed: 30000,
        platformFeePayment: 10000,
        platformFeeService: 30000,
        platformFeeInfra: 3000,
        affiliateFee: 0,
        shippingDiff: 12000,
        taxWithheld: 3000,
        netPayout: 100000,
      },
      {
        orderId: "ORD-RET-2",
        skuCode: "SKU-B",
        productName: "Canvas Bag",
        quantity: 1,
        orderDate: "2026-11-11",
        completedDate: "",
        settlementDate: "2026-11-16",
        orderStatus: "returned",
        rawStatus: "Refund",
        gmv: 150000,
        sellerVoucher: 0,
        sellerCoinCashback: 0,
        returnFee: 20000,
        platformSubsidy: 0,
        platformFeeFixed: 15000,
        platformFeePayment: 0,
        platformFeeService: 0,
        platformFeeInfra: 0,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 0,
        netPayout: -35000,
      },
    ];

    const enResult = reconcileOrders(orders, {
      platform: "shopee",
      skuCosts: { "SKU-A": 120000 },
      adSpend: 25000,
      locale: "en",
    });

    expect(enResult.flaggedOrders.length).toBe(2);
    for (const order of enResult.flaggedOrders) {
      for (const flag of order.flags) {
        expect(flag.title).not.toMatch(/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i);
        expect(flag.detail).not.toMatch(/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i);
      }
    }

    const deadline = evaluateClaimDeadline({
      settlementDate: "2026-11-15",
      todayIso: "2026-11-20",
      flags: [{ code: "PAYOUT_MISMATCH" }],
      windowDays: 7,
      locale: "en",
    });
    expect(deadline).not.toBeNull();
    expect(deadline?.shortLabel).toMatch(/2d left/i);

    const summaryText = buildZaloSummaryText({
      title: "Nov 2026",
      platform: "shopee",
      summary: enResult.summary,
      skuSummaries: enResult.skuSummaries,
      locale: "en",
    });
    expect(summaryText).toContain("SOISÀN RECONCILIATION SUMMARY");
    expect(summaryText).toContain("Real net profit");

    const wb = buildAccountantWorkbook(enResult, "Demo Agency", "en");
    expect(wb.SheetNames).toEqual([
      "Cashflow_Overview",
      "Red_Flag_Claims",
      "SKU_Profitability",
      "Detailed_Tax_Ledger",
    ]);

    const baseSession: AuditSessionRecord = {
      id: "s1",
      shopId: "shop-1",
      shopName: "Shop Alpha",
      userId: "u1",
      platform: "shopee",
      fileName: "Oct.xlsx",
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
      totalOrders: 10,
      completedOrders: 9,
      returnedOrders: 1,
      totalGmv: 2000000,
      totalSellerVoucher: 0,
      totalFees: 300000,
      totalAffiliateFee: 50000,
      totalShippingLoss: 10000,
      totalTaxWithheld: 30000,
      totalNetPayout: 1600000,
      totalCogs: 900000,
      adSpend: 100000,
      totalNetProfit: 600000,
      flaggedOrdersCount: 2,
      potentialLeakAmount: 45000,
      createdAt: "2026-11-01T00:00:00Z",
    };
    const nextSession: AuditSessionRecord = {
      ...baseSession,
      id: "s2",
      fileName: "Nov.xlsx",
      totalGmv: 2500000,
      totalNetProfit: 800000,
    };
    const cmp = compareAuditSessions(baseSession, nextSession, "en");
    expect(cmp.metrics[0].label).toBe("Gross Merchandise Value (GMV)");
    expect(cmp.metrics[3].label).toBe("Real Net Profit");

    const shops: ShopRecord[] = [
      {
        id: "shop-1",
        userId: "u1",
        name: "Shop Alpha",
        platform: "shopee",
        customColumnMap: {},
        createdAt: "2026-10-01T00:00:00Z",
      },
    ];
    const agencyWb = buildConsolidatedAgencyWorkbook(
      [baseSession, nextSession],
      shops,
      "Demo Agency",
      { reportScopeLabel: "Client X" },
      "en"
    );
    expect(agencyWb.SheetNames).toEqual([
      "System_Summary",
      "Shop_Comparison",
      "Reconciliation_Sessions",
    ]);
  });

  it("localizes plans, pricing quotes, shop/auth/support validators cleanly", () => {
    const proEn = getLocalizedPlan("pro", "en");
    const agencyEn = getLocalizedPlan("agency", "en");
    expect(proEn.name).toBe("Seller Pro");
    expect(proEn.features.some((f) => f.isHot)).toBe(true);
    expect(proEn.features.some((f) => f.isNew)).toBe(true);
    expect(agencyEn.features.some((f) => f.isExclusive)).toBe(true);
    expect(getCycleLabel(12, "en")).toBe("12 Months");

    const quote = calculateCyclePrice("pro", 1, true, null, "en");
    expect(quote.promoLabel).toMatch(/-40% First-Time/i);

    const badShop = validateShopInput("   ", "shopee", "en");
    expect(badShop.ok).toBe(false);
    if (!badShop.ok) expect(badShop.error).toMatch(/shop name/i);
    expect(getShopQuotaExceededMessage("free", 1, "en")).toMatch(/Upgrade to Pro/i);

    const badRename = validateSessionRename("a", "en");
    expect(badRename.ok).toBe(false);
    if (!badRename.ok) expect(badRename.error).toMatch(/at least 2/i);

    const badEmail = validateAndNormalizeEmail("not-an-email", "en");
    expect(badEmail.ok).toBe(false);
    if (!badEmail.ok) expect(badEmail.error).toMatch(/valid email/i);

    const badAuth = validateAuthFormInput(
      { mode: "login", email: "bad", password: "123" },
      "en"
    );
    expect(badAuth.ok).toBe(false);

    const badSupport = validateSupportReportInput(
      { category: "excel_parse", title: "Hi", description: "short" },
      "en"
    );
    expect(badSupport.ok).toBe(false);
    if (!badSupport.ok) expect(badSupport.error).toMatch(/between 4 and 150/i);

    expect(getSupportCategoryLabel("excel_parse", "en")).toBe("Excel Parsing Error");
    expect(getSupportStatusLabel("in_progress", "en")).toBe("In Progress");
  });
});
