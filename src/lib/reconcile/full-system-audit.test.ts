import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  calculateCyclePrice,
  canAccessPlanFeature,
  computeProUnusedCreditVnd,
  computeSubscriptionWindow,
  EARLY_RENEWAL_BONUS_DAYS,
  evaluatePlanExpiry,
  MIN_VIETQR_TRANSFER_VND,
  PLANS,
} from "@/lib/payments/vietqr";
import {
  extractNormalizedOrders,
  parseExcelWorkbook,
  parseSkuCogsFile,
} from "@/lib/parsers/common";
import { reconcileOrders } from "@/lib/reconcile/engine";
import {
  buildAccountantWorkbook,
  buildConsolidatedAgencyWorkbook,
} from "@/lib/export/accountant-xlsx";
import {
  generateSampleSkuCogsWorkbookBytes,
  generateShopeeSampleWorkbookBytes,
  generateTikTokSampleWorkbookBytes,
} from "@/lib/samples/generator";

describe("Idea #1: Prorated Upgrade Credit (Pro -> Agency Mid-Cycle)", () => {
  it("deducts exact proportional unused Pro cash value when upgrading to Agency", () => {
    const start = "2026-12-01T00:00:00.000Z";
    const end = "2026-12-31T00:00:00.000Z"; // 30 days total
    const halfway = new Date("2026-12-16T00:00:00.000Z"); // 50% remaining

    const prorationCtx = {
      currentTier: "pro" as const,
      paidAmountVnd: 79000,
      startsAt: start,
      expiresAt: end,
      now: halfway,
    };

    expect(computeProUnusedCreditVnd(prorationCtx)).toBe(39500);

    // Upgrade to Agency 1 month (repeat user -> 199.000đ base - 39.500đ Pro credit = 159.500đ!)
    const agency1m = calculateCyclePrice("agency", 1, false, prorationCtx);
    expect(agency1m.subtotalAfterDiscountVnd).toBe(199000);
    expect(agency1m.proratedCreditVnd).toBe(39500);
    expect(agency1m.finalTotalVnd).toBe(159500);

    // Upgrade to Agency 3 months (-15% = 507.000đ - 39.500đ credit = 467.500đ!)
    const agency3m = calculateCyclePrice("agency", 3, false, prorationCtx);
    expect(agency3m.subtotalAfterDiscountVnd).toBe(507000);
    expect(agency3m.proratedCreditVnd).toBe(39500);
    expect(agency3m.finalTotalVnd).toBe(467500);

    // Pro -> Pro renewal MUST NOT apply prorated credit (it stacks time instead!)
    const proRenewal = calculateCyclePrice("pro", 3, false, prorationCtx);
    expect(proRenewal.proratedCreditVnd).toBe(0);
    expect(proRenewal.finalTotalVnd).toBe(201000);
  });

  it("enforces minimum 2.000đ VietQR floor and gives 0đ credit for expired, Free, or 0đ admin trials", () => {
    // Huge unused Pro credit (e.g. 711.000đ 12m Pro with 90% left = 639.900đ) upgrading to 1m Agency (199.000đ)
    const hugeProCtx = {
      currentTier: "pro" as const,
      paidAmountVnd: 711000,
      startsAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2027-01-01T00:00:00.000Z",
      now: new Date("2026-02-01T00:00:00.000Z"),
    };

    const cappedQuote = calculateCyclePrice("agency", 1, false, hugeProCtx);
    expect(cappedQuote.finalTotalVnd).toBe(MIN_VIETQR_TRANSFER_VND);
    expect(cappedQuote.proratedCreditVnd).toBe(199000 - MIN_VIETQR_TRANSFER_VND);

    // Expired Pro -> 0đ credit
    expect(
      computeProUnusedCreditVnd({
        currentTier: "pro",
        paidAmountVnd: 255000,
        startsAt: "2026-10-01T00:00:00Z",
        expiresAt: "2026-11-01T00:00:00Z",
        now: new Date("2026-11-02T00:00:00Z"),
      })
    ).toBe(0);

    // Unpaid 0đ admin manual grant -> 0đ credit
    expect(
      computeProUnusedCreditVnd({
        currentTier: "pro",
        paidAmountVnd: 0,
        startsAt: "2026-12-01T00:00:00Z",
        expiresAt: "2027-01-01T00:00:00Z",
        now: new Date("2026-12-10T00:00:00Z"),
      })
    ).toBe(0);
  });

  it("guarantees exact 0đ parity between Checkout quote and SePay Webhook recomputation using shared created_at timestamp", () => {
    const proStart = "2026-01-01T00:00:00.000Z";
    const proEnd = "2027-01-01T00:00:00.000Z";
    // Checkout creates QR 30 seconds before Pro expires, bank webhook arrives 2 minutes later (after Pro expiry)
    const checkoutTimestampIso = "2026-12-31T23:59:30.456Z";
    const quoteMoment = new Date(checkoutTimestampIso);

    const checkoutQuote = calculateCyclePrice("agency", 1, false, {
      currentTier: "pro",
      paidAmountVnd: 711000,
      startsAt: proStart,
      expiresAt: proEnd,
      now: quoteMoment,
    });

    const webhookEvalAtQuote = evaluatePlanExpiry({
      planTier: "pro",
      role: "user",
      planExpiresAt: proEnd,
      now: new Date(checkoutTimestampIso),
    });
    expect(webhookEvalAtQuote.effectiveTier).toBe("pro");

    const webhookQuote = calculateCyclePrice("agency", 1, false, {
      currentTier: "pro",
      paidAmountVnd: 711000,
      startsAt: proStart,
      expiresAt: proEnd,
      now: new Date(checkoutTimestampIso),
    });

    expect(webhookQuote.finalTotalVnd).toBe(checkoutQuote.finalTotalVnd);
    expect(webhookQuote.proratedCreditVnd).toBe(checkoutQuote.proratedCreditVnd);
  });
});

describe("Idea #2: +3 Days Free Early-Renewal Bonus inside <= 24h Pre-Expiry Window", () => {
  it("awards +3 days ONLY when renewing/upgrading within (0, 24h] and prevents repeat abuse", () => {
    const start = "2026-12-01T10:00:00.000Z";
    const expiry = "2027-01-01T10:00:00.000Z";

    // Case A: 30 hours before expiry (> 24h) -> stacks, NO +3d bonus
    const early30h = computeSubscriptionWindow({
      now: new Date("2026-12-31T04:00:00.000Z"),
      currentTier: "pro",
      currentStartedAt: start,
      currentExpiresAt: expiry,
      incomingTier: "pro",
      billingMonths: 1,
    });
    expect(early30h.stackedRenewal).toBe(true);
    expect(early30h.bonusDaysAdded).toBe(0);
    expect(early30h.endsAt.toISOString()).toBe("2027-02-01T10:00:00.000Z");

    // Case B: 12 hours before expiry (<= 24h warning window!) -> stacks + 1 month + 3 bonus days = Feb 4 10:00:00Z!
    const inside24hMoment = new Date("2026-12-31T22:00:00.000Z");
    const inside24h = computeSubscriptionWindow({
      now: inside24hMoment,
      currentTier: "pro",
      currentStartedAt: start,
      currentExpiresAt: expiry,
      incomingTier: "pro",
      billingMonths: 1,
    });
    expect(inside24h.stackedRenewal).toBe(true);
    expect(inside24h.bonusDaysAdded).toBe(EARLY_RENEWAL_BONUS_DAYS);
    expect(inside24h.endsAt.toISOString()).toBe("2027-02-04T10:00:00.000Z");

    // Anti-spam proof: Immediately renewing a 2nd time 1 minute later (endsAt is now Feb 4 -> >34 days away!) -> 0 bonus days!
    const immediateSecondRenewal = computeSubscriptionWindow({
      now: new Date("2026-12-31T22:01:00.000Z"),
      currentTier: "pro",
      currentStartedAt: inside24h.startsAt.toISOString(),
      currentExpiresAt: inside24h.endsAt.toISOString(),
      incomingTier: "pro",
      billingMonths: 1,
    });
    expect(immediateSecondRenewal.bonusDaysAdded).toBe(0);

    // Case C: Already expired (-1 second) -> starts fresh, 0 bonus days
    const afterExpired = computeSubscriptionWindow({
      now: new Date("2027-01-01T10:00:01.000Z"),
      currentTier: "free",
      currentStartedAt: start,
      currentExpiresAt: expiry,
      incomingTier: "pro",
      billingMonths: 1,
    });
    expect(afterExpired.stackedRenewal).toBe(false);
    expect(afterExpired.bonusDaysAdded).toBe(0);
  });
});

describe("End-to-End File Import & Binary Excel Export Round-Trip Audit", () => {
  it("exports Sample SKU COGS .xlsx and re-imports all 6 SKUs accurately", () => {
    const cogsBytes = generateSampleSkuCogsWorkbookBytes();
    const parsedCogs = parseSkuCogsFile(cogsBytes);

    expect(Object.keys(parsedCogs).length).toBe(6);
    expect(parsedCogs["AO-POLO-DEN-L"]).toBe(115000);
    expect(parsedCogs["TAT-CO-NGAN-5DOI"]).toBe(32000);
    expect(parsedCogs["SET-THE-THAO-NAM"]).toBe(235000);
  });

  it("parses CSV files with Vietnamese currency strings and runs reconciliation accurately", () => {
    const csvText = [
      "Mã đơn hàng,Loại giao dịch,SKU phân loại hàng,Số lượng,Giá sản phẩm,Phí cố định,Phí thanh toán,Thuế sàn khấu trừ,Tổng số tiền đã thanh toán",
      'CSV001,Hoàn thành,AO-POLO-DEN-L,1,"289.000","-23.120","-13.500","-4.335","248.045"',
      'CSV002,Trả hàng/Hoàn tiền,QUAN-KAKI-BE-32,1,"379.000","-30.320","0","0","-30.320"',
    ].join("\n");
    const csvBytes = new TextEncoder().encode(csvText);

    const preview = parseExcelWorkbook(csvBytes, "orders.csv", "shopee");
    expect(preview.rawRows.length).toBe(2);

    const normalized = extractNormalizedOrders(
      preview.rawRows,
      preview.suggestedMapping,
      "shopee"
    );
    const res = reconcileOrders(normalized, {
      platform: "shopee",
      skuCosts: { "AO-POLO-DEN-L": 115000, "QUAN-KAKI-BE-32": 165000 },
    });

    expect(res.summary.totalOrders).toBe(2);
    expect(res.summary.completedOrders).toBe(1);
    expect(res.summary.returnedOrders).toBe(1);
    expect(res.flaggedOrders.length).toBe(1);
    expect(res.flaggedOrders[0].orderId).toBe("CSV002");
    expect(res.flaggedOrders[0].flags.map((f) => f.code)).toContain(
      "RETURN_FEE_LEAK"
    );
  });

  it("serializes both 4-Sheet Accountant Excel & 3-Sheet Consolidated Agency Excel to valid binary .xlsx", () => {
    const shopeeBytes = generateShopeeSampleWorkbookBytes();
    const tiktokBytes = generateTikTokSampleWorkbookBytes();
    const cogs = parseSkuCogsFile(generateSampleSkuCogsWorkbookBytes());

    const shopeePreview = parseExcelWorkbook(shopeeBytes, "s.xlsx", "shopee");
    const shopeeRes = reconcileOrders(
      extractNormalizedOrders(
        shopeePreview.rawRows,
        shopeePreview.suggestedMapping,
        "shopee"
      ),
      { platform: "shopee", skuCosts: cogs, adSpend: 200000 }
    );

    const tiktokPreview = parseExcelWorkbook(tiktokBytes, "t.xlsx", "tiktok");
    const tiktokRes = reconcileOrders(
      extractNormalizedOrders(
        tiktokPreview.rawRows,
        tiktokPreview.suggestedMapping,
        "tiktok"
      ),
      { platform: "tiktok", skuCosts: cogs, adSpend: 100000 }
    );

    // 1. Binary write & re-read 4-sheet workbook
    const wb4 = buildAccountantWorkbook(shopeeRes, "Dai Ly Thue Tam An");
    const bin4 = XLSX.write(wb4, { type: "array", bookType: "xlsx" });
    const reread4 = XLSX.read(bin4, { type: "array" });
    expect(reread4.SheetNames).toEqual([
      "Tong_Quan_Dong_Tien",
      "Don_Co_Do_Khieu_Nai",
      "Hieu_Qua_SKU",
      "Bang_Ke_Thue_Chi_Tiet",
    ]);

    // 2. Binary write & re-read 3-sheet consolidated Agency workbook
    const wb3 = buildConsolidatedAgencyWorkbook(
      [
        {
          id: "1",
          shopId: "sh1",
          shopName: "Shop Shopee A",
          userId: "u1",
          platform: "shopee",
          fileName: "s.xlsx",
          periodStart: shopeeRes.summary.periodStart,
          periodEnd: shopeeRes.summary.periodEnd,
          totalOrders: shopeeRes.summary.totalOrders,
          completedOrders: shopeeRes.summary.completedOrders,
          returnedOrders: shopeeRes.summary.returnedOrders,
          totalGmv: shopeeRes.summary.totalGmv,
          totalSellerVoucher: shopeeRes.summary.totalSellerVoucher,
          totalFees: shopeeRes.summary.totalPlatformFees,
          totalAffiliateFee: shopeeRes.summary.totalAffiliateFee,
          totalShippingLoss: shopeeRes.summary.totalShippingLoss,
          totalTaxWithheld: shopeeRes.summary.totalTaxWithheld,
          totalNetPayout: shopeeRes.summary.totalNetPayout,
          totalCogs: shopeeRes.summary.totalCogs,
          adSpend: shopeeRes.summary.adSpend,
          totalNetProfit: shopeeRes.summary.totalNetProfit,
          flaggedOrdersCount: shopeeRes.summary.flaggedOrdersCount,
          potentialLeakAmount: shopeeRes.summary.potentialLeakAmount,
          createdAt: "2026-12-04T00:00:00Z",
        },
        {
          id: "2",
          shopId: "sh2",
          shopName: "Shop TikTok B",
          userId: "u1",
          platform: "tiktok",
          fileName: "t.xlsx",
          periodStart: tiktokRes.summary.periodStart,
          periodEnd: tiktokRes.summary.periodEnd,
          totalOrders: tiktokRes.summary.totalOrders,
          completedOrders: tiktokRes.summary.completedOrders,
          returnedOrders: tiktokRes.summary.returnedOrders,
          totalGmv: tiktokRes.summary.totalGmv,
          totalSellerVoucher: tiktokRes.summary.totalSellerVoucher,
          totalFees: tiktokRes.summary.totalPlatformFees,
          totalAffiliateFee: tiktokRes.summary.totalAffiliateFee,
          totalShippingLoss: tiktokRes.summary.totalShippingLoss,
          totalTaxWithheld: tiktokRes.summary.totalTaxWithheld,
          totalNetPayout: tiktokRes.summary.totalNetPayout,
          totalCogs: tiktokRes.summary.totalCogs,
          adSpend: tiktokRes.summary.adSpend,
          totalNetProfit: tiktokRes.summary.totalNetProfit,
          flaggedOrdersCount: tiktokRes.summary.flaggedOrdersCount,
          potentialLeakAmount: tiktokRes.summary.potentialLeakAmount,
          createdAt: "2026-12-04T00:00:00Z",
        },
      ],
      [
        {
          id: "sh1",
          userId: "u1",
          name: "Shop Shopee A",
          platform: "shopee",
          customColumnMap: {},
          createdAt: "2026-12-04T00:00:00Z",
        },
        {
          id: "sh2",
          userId: "u1",
          name: "Shop TikTok B",
          platform: "tiktok",
          customColumnMap: {},
          createdAt: "2026-12-04T00:00:00Z",
        },
      ],
      "Dai Ly Thue Tam An"
    );
    const bin3 = XLSX.write(wb3, { type: "array", bookType: "xlsx" });
    const reread3 = XLSX.read(bin3, { type: "array" });
    expect(reread3.SheetNames).toEqual([
      "Tong_Hop_Toan_He_Thong",
      "So_Sanh_Tung_Gian_Hang",
      "Danh_Sach_Ky_Doi_Soat",
    ]);
  });

  it("guarantees zero cross-tier privilege leak when a Pro or Agency user expires", () => {
    const expiredEval = evaluatePlanExpiry({
      planTier: "agency",
      role: "user",
      planExpiresAt: "2026-12-04T00:00:00.000Z",
      now: new Date("2026-12-04T00:00:00.001Z"),
    });

    expect(expiredEval.effectiveTier).toBe("free");
    expect(
      canAccessPlanFeature(
        expiredEval.effectiveTier,
        "user",
        "canExportAccountantExcel"
      )
    ).toBe(false);
    expect(
      canAccessPlanFeature(
        expiredEval.effectiveTier,
        "user",
        "canConsolidatedExport"
      )
    ).toBe(false);
    expect(
      canAccessPlanFeature(
        expiredEval.effectiveTier,
        "user",
        "canWhiteLabelExport"
      )
    ).toBe(false);
    expect(
      canAccessPlanFeature(
        expiredEval.effectiveTier,
        "user",
        "canTrackTicketStatus"
      )
    ).toBe(false);
    expect(
      canAccessPlanFeature(
        expiredEval.effectiveTier,
        "user",
        "canSaveShopSkuCogs"
      )
    ).toBe(false);
    expect(PLANS[expiredEval.effectiveTier].maxShops).toBe(1);
    expect(PLANS[expiredEval.effectiveTier].maxSavedSessions).toBe(2);
    expect(PLANS[expiredEval.effectiveTier].monthlyOrderLimit).toBe(50);
  });
});
