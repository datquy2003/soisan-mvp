import { formatDecimal, getIntlLocale } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/types";
import type {
  DailyTrendPoint,
  DateFilterConfig,
  NormalizedOrder,
  OrderFlag,
  ReconciledOrder,
  ReconcileOptions,
  ReconciliationResult,
  ReconciliationSummary,
  SkuSummary,
} from "@/lib/reconcile/types";

export function formatVnd(amount: number, locale: Locale = "vi"): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}${Math.abs(Math.round(amount)).toLocaleString(getIntlLocale(locale))}₫`;
}

/**
 * Filters normalized orders by date field (settlementDate vs orderDate) and quick presets (7d / 15d / custom).
 */
export function filterOrdersByDateRange(
  orders: NormalizedOrder[],
  filter?: DateFilterConfig | null
): NormalizedOrder[] {
  if (!filter || filter.preset === "all") return orders;

  const getD = (o: NormalizedOrder) =>
    filter.field === "orderDate"
      ? o.orderDate || o.settlementDate
      : o.settlementDate || o.orderDate;

  if (filter.preset === "custom") {
    return orders.filter((o) => {
      const d = getD(o);
      if (!d) return true;
      if (filter.fromDate && d < filter.fromDate) return false;
      if (filter.toDate && d > filter.toDate) return false;
      return true;
    });
  }

  // Find latest date in dataset to anchor 7d / 15d relative to the report's period
  let maxDate = "";
  for (const o of orders) {
    const d = getD(o);
    if (d && d > maxDate) maxDate = d;
  }
  if (!maxDate) return orders;

  const daysBack = filter.preset === "7d" ? 6 : 14;
  const maxMs = new Date(`${maxDate}T00:00:00Z`).getTime();
  if (Number.isNaN(maxMs)) return orders;
  const cutoffIso = new Date(maxMs - daysBack * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  return orders.filter((o) => {
    const d = getD(o);
    return !d || d >= cutoffIso;
  });
}

/**
 * Pure, deterministic reconciliation engine.
 * Applies all 6 red-flag rules and aggregates cashflow, fees, taxes, and SKU profitability.
 */
export function reconcileOrders(
  inputOrders: NormalizedOrder[],
  options: ReconcileOptions
): ReconciliationResult {
  const threshold = options.highFeeRatioThreshold ?? 0.3;
  const adSpend = Math.max(0, Math.round(options.adSpend ?? 0));
  const skuCosts = options.skuCosts ?? {};
  const guestLimit = options.guestRowLimit ?? null;
  const dateField = options.dateField ?? "settlementDate";
  const locale: Locale = options.locale ?? "vi";
  const isEn = locale === "en";

  const originalRowCount = inputOrders.length;
  const truncatedByGuestLimit =
    guestLimit !== null && inputOrders.length > guestLimit;
  const ordersToProcess = truncatedByGuestLimit
    ? inputOrders.slice(0, guestLimit)
    : inputOrders;

  const reconciledOrders: ReconciledOrder[] = [];
  const skuMap = new Map<
    string,
    {
      skuCode: string;
      productName: string;
      orderCount: number;
      unitsSold: number;
      returnedOrders: number;
      totalGmv: number;
      returnedGmv: number;
      totalFees: number;
      totalTaxWithheld: number;
      totalNetPayout: number;
      cogsUnit: number | null;
      totalCogs: number;
      totalNetProfit: number;
    }
  >();

  let completedOrders = 0;
  let returnedOrders = 0;
  let cancelledOrders = 0;
  let adjustmentCount = 0;
  let adjustmentCompensationTotal = 0;
  let adjustmentDeductionTotal = 0;
  let totalGmv = 0;
  let returnedGmv = 0;

  const dailyMap = new Map<
    string,
    {
      date: string;
      orderCount: number;
      gmv: number;
      totalFees: number;
      netPayout: number;
      netProfit: number;
    }
  >();
  let totalSellerVoucher = 0;
  let totalSellerCoinCashback = 0;
  let totalReturnFee = 0;
  let totalPlatformSubsidy = 0;
  let totalPlatformFeeFixed = 0;
  let totalPlatformFeePayment = 0;
  let totalPlatformFeeService = 0;
  let totalPlatformFeeInfra = 0;
  let totalAffiliateFee = 0;
  let totalShippingLoss = 0;
  let totalTaxWithheld = 0;
  let totalExpectedNetPayout = 0;
  let totalNetPayout = 0;
  let totalPayoutDiscrepancy = 0;
  let payoutMismatchCount = 0;
  let totalCogs = 0;
  let flaggedOrdersCount = 0;
  let criticalFlagCount = 0;
  let potentialLeakAmount = 0;

  let periodStart = "";
  let periodEnd = "";

  for (const order of ordersToProcess) {
    // Track period dates according to selected date anchor
    const effectiveDate =
      dateField === "orderDate"
        ? order.orderDate || order.settlementDate
        : order.settlementDate || order.orderDate;
    if (effectiveDate) {
      if (!periodStart || effectiveDate < periodStart) periodStart = effectiveDate;
      if (!periodEnd || effectiveDate > periodEnd) periodEnd = effectiveDate;
    }

    if (order.orderStatus === "completed") completedOrders++;
    else if (order.orderStatus === "returned") returnedOrders++;
    else if (order.orderStatus === "cancelled") cancelledOrders++;
    else if (order.orderStatus === "adjustment") {
      adjustmentCount++;
      if (order.netPayout >= 0) {
        adjustmentCompensationTotal += order.netPayout;
      } else {
        adjustmentDeductionTotal += Math.abs(order.netPayout);
      }
    }

    const sellerCoinCashback = Math.max(0, order.sellerCoinCashback ?? 0);
    const returnFee = Math.max(0, order.returnFee ?? 0);
    const platformSubsidy = Math.max(0, order.platformSubsidy ?? 0);

    const totalPlatformFees =
      order.platformFeeFixed +
      order.platformFeePayment +
      order.platformFeeService +
      order.platformFeeInfra;

    const orderCountedGmv = order.orderStatus === "completed" ? order.gmv : 0;
    const orderReturnedGmv =
      order.orderStatus === "returned" || order.orderStatus === "cancelled"
        ? order.gmv
        : 0;

    const totalFeesWithAffiliate = totalPlatformFees + order.affiliateFee;
    const feeRatio =
      orderCountedGmv > 0 ? totalFeesWithAffiliate / orderCountedGmv : 0;

    // Theoretical expected payout [17] vs actual platform payout [18] -> discrepancy [19]
    // Shopee GMV is before sellerVoucher; TikTok GMV ("Subtotal after seller discounts") already deducts sellerVoucher.
    let expectedNetPayout: number;
    if (order.orderStatus === "adjustment") {
      expectedNetPayout = order.netPayout;
    } else if (
      order.orderStatus === "returned" ||
      order.orderStatus === "cancelled"
    ) {
      expectedNetPayout = Math.round(
        platformSubsidy -
          sellerCoinCashback -
          totalPlatformFees -
          order.affiliateFee -
          returnFee -
          order.taxWithheld +
          order.shippingDiff
      );
    } else {
      const voucherDeduction =
        options.platform === "shopee" ? order.sellerVoucher : 0;
      expectedNetPayout = Math.round(
        order.gmv +
          platformSubsidy -
          voucherDeduction -
          sellerCoinCashback -
          totalPlatformFees -
          order.affiliateFee -
          returnFee -
          order.taxWithheld +
          order.shippingDiff
      );
    }
    const payoutDiscrepancy = Math.round(expectedNetPayout - order.netPayout);

    const hasCogs =
      Object.prototype.hasOwnProperty.call(skuCosts, order.skuCode) &&
      typeof skuCosts[order.skuCode] === "number" &&
      skuCosts[order.skuCode] >= 0;

    const cogsUnit = hasCogs ? skuCosts[order.skuCode] : null;
    // Returned or cancelled orders do not incur sold inventory COGS (merchandise returned/not shipped)
    const orderTotalCogs =
      order.orderStatus === "completed" && cogsUnit !== null
        ? cogsUnit * order.quantity
        : 0;

    const netProfit = order.netPayout - orderTotalCogs;
    const profitMargin = orderCountedGmv > 0 ? netProfit / orderCountedGmv : 0;

    // Evaluate all 7 deterministic rules
    const flags: OrderFlag[] = [];

    // Rule 1: NEGATIVE_PAYOUT (exclude standalone platform adjustments/penalties — shown in their own breakdown)
    if (order.orderStatus !== "adjustment" && order.netPayout < 0) {
      const loss = Math.abs(order.netPayout);
      flags.push({
        code: "NEGATIVE_PAYOUT",
        severity: "critical",
        title: isEn ? "Negative Wallet Payout" : "Đơn âm tiền về ví",
        detail: isEn
          ? `Net payout ${formatVnd(order.netPayout, locale)} (deducted directly from seller wallet balance).`
          : `Thực nhận ${formatVnd(order.netPayout, locale)} (bị sàn cấn trừ ngược vào số dư ví).`,
        estimatedLoss: loss,
      });
    }

    // Rule 4: RETURN_FEE_LEAK (check early so critical return leaks are highlighted clearly)
    if (
      order.orderStatus === "returned" &&
      (order.platformFeeFixed > 0 ||
        order.platformFeePayment > 0 ||
        order.platformFeeService > 0 ||
        order.platformFeeInfra > 0 ||
        order.affiliateFee > 0 ||
        order.shippingDiff < 0 ||
        returnFee > 0)
    ) {
      const leakedFees =
        Math.max(0, order.platformFeeFixed) +
        Math.max(0, order.platformFeePayment) +
        Math.max(0, order.platformFeeService) +
        Math.max(0, order.platformFeeInfra) +
        Math.max(0, order.affiliateFee) +
        Math.abs(Math.min(0, order.shippingDiff)) +
        returnFee;
      const leakParts: string[] = [];
      if (order.platformFeeFixed > 0) {
        leakParts.push(
          isEn
            ? `commission fee (${formatVnd(order.platformFeeFixed, locale)})`
            : `phí cố định (${formatVnd(order.platformFeeFixed, locale)})`
        );
      }
      if (order.platformFeePayment > 0) {
        leakParts.push(
          isEn
            ? `payment fee (${formatVnd(order.platformFeePayment, locale)})`
            : `phí thanh toán (${formatVnd(order.platformFeePayment, locale)})`
        );
      }
      if (order.platformFeeService > 0) {
        leakParts.push(
          isEn
            ? `service fee (${formatVnd(order.platformFeeService, locale)})`
            : `phí dịch vụ (${formatVnd(order.platformFeeService, locale)})`
        );
      }
      if (order.platformFeeInfra > 0) {
        leakParts.push(
          isEn
            ? `infrastructure fee (${formatVnd(order.platformFeeInfra, locale)})`
            : `phí hạ tầng (${formatVnd(order.platformFeeInfra, locale)})`
        );
      }
      if (order.affiliateFee > 0) {
        leakParts.push(
          isEn
            ? `affiliate commission (${formatVnd(order.affiliateFee, locale)})`
            : `hoa hồng Affiliate (${formatVnd(order.affiliateFee, locale)})`
        );
      }
      if (order.shippingDiff < 0) {
        leakParts.push(
          isEn
            ? `return shipping (${formatVnd(order.shippingDiff, locale)})`
            : `cước hoàn (${formatVnd(order.shippingDiff, locale)})`
        );
      }
      if (returnFee > 0) {
        leakParts.push(
          isEn
            ? `return fee (${formatVnd(returnFee, locale)})`
            : `phí hoàn hàng (${formatVnd(returnFee, locale)})`
        );
      }
      flags.push({
        code: "RETURN_FEE_LEAK",
        severity: "critical",
        title: isEn
          ? "Returned Order With Unrefunded Fees / Return Shipping"
          : "Đơn hoàn nghi ngờ chưa hoàn phí / trừ cước hoàn",
        detail: isEn
          ? `Returned order still charged ${leakParts.join(", ")}.`
          : `Đơn hoàn nhưng vẫn phát sinh ${leakParts.join(", ")}.`,
        estimatedLoss: leakedFees,
      });
    }

    // Rule 7: PAYOUT_MISMATCH (Platform underpaid >= 1,000đ vs theoretical expected payout)
    if (
      order.orderStatus === "completed" &&
      order.gmv > 0 &&
      payoutDiscrepancy >= 1000
    ) {
      payoutMismatchCount++;
      flags.push({
        code: "PAYOUT_MISMATCH",
        severity: "critical",
        title: isEn
          ? "Platform Payout Mismatch (Underpaid)"
          : "Lệch tiền sàn trả (Sàn trả thiếu)",
        detail: isEn
          ? `Expected payout ${formatVnd(expectedNetPayout, locale)} but platform settled ${formatVnd(order.netPayout, locale)} (short by ${formatVnd(payoutDiscrepancy, locale)}). Check hidden deductions or unmapped columns.`
          : `Tiền phải thu lý thuyết ${formatVnd(expectedNetPayout, locale)} nhưng sàn chỉ trả ${formatVnd(order.netPayout, locale)} (thiếu ${formatVnd(payoutDiscrepancy, locale)}). Kiểm tra khoản trừ ẩn hoặc cột chưa ánh xạ.`,
        estimatedLoss: payoutDiscrepancy,
      });
    }

    // Rule 2: NEGATIVE_PROFIT (for completed orders with COGS)
    if (
      order.orderStatus === "completed" &&
      cogsUnit !== null &&
      netProfit < 0
    ) {
      const loss = Math.abs(netProfit);
      flags.push({
        code: "NEGATIVE_PROFIT",
        severity: "high",
        title: isEn ? "Net Loss Order After COGS" : "Đơn bán lỗ ròng sau giá vốn",
        detail: isEn
          ? `Net payout ${formatVnd(order.netPayout, locale)} is below COGS ${formatVnd(orderTotalCogs, locale)} (loss ${formatVnd(loss, locale)}).`
          : `Thực nhận ${formatVnd(order.netPayout, locale)} thấp hơn giá vốn ${formatVnd(orderTotalCogs, locale)} (lỗ ${formatVnd(loss, locale)}).`,
        estimatedLoss: loss,
      });
    }

    // Rule 3: HIGH_FEE_RATIO
    if (
      order.orderStatus === "completed" &&
      order.gmv > 0 &&
      feeRatio > threshold
    ) {
      const pct = formatDecimal(feeRatio * 100, 1, locale);
      const excess = Math.max(
        0,
        Math.round(totalFeesWithAffiliate - order.gmv * threshold)
      );
      flags.push({
        code: "HIGH_FEE_RATIO",
        severity: "medium",
        title: isEn
          ? `High Platform + Affiliate Fees (${pct}%)`
          : `Phí sàn + Affiliate cao (${pct}%)`,
        detail: isEn
          ? `Total fees ${formatVnd(totalFeesWithAffiliate, locale)} exceed the ${(threshold * 100).toFixed(0)}% GMV threshold.`
          : `Tổng phí ${formatVnd(totalFeesWithAffiliate, locale)} vượt ngưỡng ${(threshold * 100).toFixed(0)}% doanh thu đơn.`,
        estimatedLoss: excess,
      });
    }

    // Rule 5: SHIPPING_OVERCHARGE
    if (order.shippingDiff < 0 && order.orderStatus !== "returned") {
      const loss = Math.abs(order.shippingDiff);
      flags.push({
        code: "SHIPPING_OVERCHARGE",
        severity: "medium",
        title: isEn ? "Shipping Fee Overcharge" : "Chênh lệch cước vận chuyển",
        detail: isEn
          ? `Extra ${formatVnd(loss, locale)} shipping fee deducted (verify SKU weight & parcel dimensions).`
          : `Shop bị trừ thêm ${formatVnd(loss, locale)} tiền ship (kiểm tra cân nặng/kích thước quy đổi SKU).`,
        estimatedLoss: loss,
      });
    }

    // Rule 6: MISSING_COGS
    if (order.orderStatus === "completed" && cogsUnit === null) {
      flags.push({
        code: "MISSING_COGS",
        severity: "info",
        title: isEn ? "Missing SKU COGS" : "Chưa nhập giá vốn SKU",
        detail: isEn
          ? `SKU ${order.skuCode} has no COGS yet -> net profit currently equals net payout.`
          : `Mã ${order.skuCode} chưa có giá vốn -> lãi ròng đang tạm tính bằng tiền thực nhận.`,
        estimatedLoss: 0,
      });
    }

    // Compute per-order estimated leak without double-counting overlapping flags
    const actionableFlags = flags.filter((f) => f.code !== "MISSING_COGS");
    const hasActionableFlag = actionableFlags.length > 0;
    const estimatedLeakAmount = actionableFlags.reduce(
      (maxLoss, f) => Math.max(maxLoss, f.estimatedLoss),
      0
    );

    if (hasActionableFlag) {
      flaggedOrdersCount++;
      potentialLeakAmount += estimatedLeakAmount;
    }
    if (flags.some((f) => f.severity === "critical")) {
      criticalFlagCount++;
    }

    // Totals (GMV counts completed sales only; returned/cancelled GMV tracked separately)
    totalGmv += orderCountedGmv;
    returnedGmv += orderReturnedGmv;
    totalSellerVoucher += order.sellerVoucher;
    totalSellerCoinCashback += sellerCoinCashback;
    totalReturnFee += returnFee;
    totalPlatformSubsidy += platformSubsidy;
    totalPlatformFeeFixed += order.platformFeeFixed;
    totalPlatformFeePayment += order.platformFeePayment;
    totalPlatformFeeService += order.platformFeeService;
    totalPlatformFeeInfra += order.platformFeeInfra;
    totalAffiliateFee += order.affiliateFee;
    if (order.shippingDiff < 0) {
      totalShippingLoss += Math.abs(order.shippingDiff);
    }
    totalTaxWithheld += order.taxWithheld;
    totalExpectedNetPayout += expectedNetPayout;
    totalNetPayout += order.netPayout;
    totalPayoutDiscrepancy += payoutDiscrepancy;
    totalCogs += orderTotalCogs;

    const reconciled: ReconciledOrder = {
      ...order,
      sellerCoinCashback,
      returnFee,
      platformSubsidy,
      totalPlatformFees,
      totalFeesWithAffiliate,
      feeRatio,
      expectedNetPayout,
      payoutDiscrepancy,
      cogsUnit,
      totalCogs: orderTotalCogs,
      netProfit,
      profitMargin,
      flags,
      hasActionableFlag,
      estimatedLeakAmount,
    };
    reconciledOrders.push(reconciled);

    // Track daily trend points
    if (effectiveDate) {
      const dayCur = dailyMap.get(effectiveDate) ?? {
        date: effectiveDate,
        orderCount: 0,
        gmv: 0,
        totalFees: 0,
        netPayout: 0,
        netProfit: 0,
      };
      if (order.orderStatus !== "adjustment") {
        dayCur.orderCount += 1;
      }
      dayCur.gmv += orderCountedGmv;
      dayCur.totalFees += totalFeesWithAffiliate;
      dayCur.netPayout += order.netPayout;
      dayCur.netProfit += netProfit;
      dailyMap.set(effectiveDate, dayCur);
    }

    // Aggregate SKU (skip pure platform adjustment lines so SKU table stays clean)
    if (order.orderStatus === "adjustment") {
      continue;
    }

    const existingSku = skuMap.get(order.skuCode);
    if (existingSku) {
      existingSku.orderCount += 1;
      existingSku.unitsSold +=
        order.orderStatus === "completed" ? order.quantity : 0;
      existingSku.returnedOrders +=
        order.orderStatus === "returned" ? 1 : 0;
      existingSku.totalGmv += orderCountedGmv;
      existingSku.returnedGmv += orderReturnedGmv;
      existingSku.totalFees += totalFeesWithAffiliate;
      existingSku.totalTaxWithheld += order.taxWithheld;
      existingSku.totalNetPayout += order.netPayout;
      existingSku.totalCogs += orderTotalCogs;
      existingSku.totalNetProfit += netProfit;
    } else {
      skuMap.set(order.skuCode, {
        skuCode: order.skuCode,
        productName: order.productName,
        orderCount: 1,
        unitsSold: order.orderStatus === "completed" ? order.quantity : 0,
        returnedOrders: order.orderStatus === "returned" ? 1 : 0,
        totalGmv: orderCountedGmv,
        returnedGmv: orderReturnedGmv,
        totalFees: totalFeesWithAffiliate,
        totalTaxWithheld: order.taxWithheld,
        totalNetPayout: order.netPayout,
        cogsUnit,
        totalCogs: orderTotalCogs,
        totalNetProfit: netProfit,
      });
    }
  }

  const totalPlatformFees =
    totalPlatformFeeFixed +
    totalPlatformFeePayment +
    totalPlatformFeeService +
    totalPlatformFeeInfra;

  const totalNetProfit = totalNetPayout - totalCogs - adSpend;
  const netMargin = totalGmv > 0 ? totalNetProfit / totalGmv : 0;

  const skuSummaries: SkuSummary[] = Array.from(skuMap.values())
    .map((s) => {
      const profitMargin = s.totalGmv > 0 ? s.totalNetProfit / s.totalGmv : 0;
      // Only SKUs with completed units sold actually require COGS (returned/cancelled orders always have 0đ COGS)
      const missingCogs = s.unitsSold > 0 && s.cogsUnit === null;
      return {
        ...s,
        profitMargin,
        isLosingMoney: !missingCogs && s.totalNetProfit < 0,
        missingCogs,
      };
    })
    // Sort losing SKUs first, then by net profit ascending so problems jump out immediately
    .sort((a, b) => {
      if (a.isLosingMoney !== b.isLosingMoney) return a.isLosingMoney ? -1 : 1;
      return a.totalNetProfit - b.totalNetProfit;
    });

  const missingCogsSkuCount = skuSummaries.filter((s) => s.missingCogs).length;

  const flaggedOrders = reconciledOrders
    .filter((o) => o.hasActionableFlag)
    .sort((a, b) => b.estimatedLeakAmount - a.estimatedLeakAmount);

  const adjustmentOrders = reconciledOrders.filter(
    (o) => o.orderStatus === "adjustment"
  );

  const dailyTrends: DailyTrendPoint[] = Array.from(dailyMap.values()).sort(
    (a, b) => a.date.localeCompare(b.date)
  );

  const summary: ReconciliationSummary = {
    platform: options.platform,
    totalOrders: ordersToProcess.length,
    truncatedByGuestLimit,
    originalRowCount,
    completedOrders,
    returnedOrders,
    cancelledOrders,
    adjustmentCount,
    adjustmentCompensationTotal,
    adjustmentDeductionTotal,
    adjustmentNetTotal: adjustmentCompensationTotal - adjustmentDeductionTotal,
    totalGmv,
    returnedGmv,
    totalSellerVoucher,
    totalSellerCoinCashback,
    totalReturnFee,
    totalPlatformSubsidy,
    totalPlatformFeeFixed,
    totalPlatformFeePayment,
    totalPlatformFeeService,
    totalPlatformFeeInfra,
    totalPlatformFees,
    totalAffiliateFee,
    totalShippingLoss,
    totalTaxWithheld,
    totalExpectedNetPayout,
    totalNetPayout,
    totalPayoutDiscrepancy,
    payoutMismatchCount,
    totalCogs,
    adSpend,
    totalNetProfit,
    netMargin,
    flaggedOrdersCount,
    criticalFlagCount,
    potentialLeakAmount,
    missingCogsSkuCount,
    periodStart,
    periodEnd,
  };

  return {
    summary,
    orders: reconciledOrders,
    flaggedOrders,
    adjustmentOrders,
    skuSummaries,
    dailyTrends,
  };
}
