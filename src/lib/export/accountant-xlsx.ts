import * as XLSX from "xlsx";
import type {
  Platform,
  ReconciledOrder,
  ReconciliationResult,
} from "@/lib/reconcile/types";
import type { AuditSessionRecord, ShopRecord } from "@/lib/db/types";
import { formatDecimal, formatPercent } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/types";
import { sanitizeExcelText } from "@/lib/security/excel-safety";

/**
 * Generates a clean 4-sheet Excel workbook ready for accountants & claim tickets.
 * Supports optional Agency White-label brand name and VI/EN localization.
 */
export function buildAccountantWorkbook(
  result: ReconciliationResult,
  brandName?: string,
  locale: Locale = "vi"
): XLSX.WorkBook {
  const isEn = locale === "en";
  const wb = XLSX.utils.book_new();
  const { summary, flaggedOrders, skuSummaries, orders } = result;
  const platformName = summary.platform === "shopee" ? "Shopee" : "TikTok Shop";
  const displayBrand = sanitizeExcelText(brandName?.trim() || "SOISÀN");

  // Sheet 1: Cashflow & Tax Overview
  const overviewRows = isEn
    ? [
        [`E-COMMERCE CASHFLOW & TAX RECONCILIATION REPORT (${displayBrand.toUpperCase()})`, ""],
        ["Prepared By", displayBrand],
        ["Platform", platformName],
        [
          "Settlement Period",
          sanitizeExcelText(`${summary.periodStart || "N/A"} to ${summary.periodEnd || "N/A"}`),
        ],
        ["Total Orders Reconciled", summary.totalOrders],
        ["Delivered Orders", summary.completedOrders],
        ["Returned Orders", summary.returnedOrders],
        ["Adjustments / Compensation / Penalties", summary.adjustmentCount],
        ["", ""],
        ["FINANCIAL METRIC (VND)", "AMOUNT (VND)"],
        ["1. Delivered Gross Merchandise Value (GMV)", summary.totalGmv],
        ...(summary.returnedGmv > 0
          ? [
              [
                "   (Reference) Returned / Cancelled Order Value — excluded from GMV",
                summary.returnedGmv,
              ],
            ]
          : []),
        ...(summary.totalPlatformSubsidy > 0
          ? [["1b. Platform Subsidy / Reimbursement [14]", summary.totalPlatformSubsidy]]
          : []),
        summary.platform === "shopee"
          ? ["2. Seller Vouchers [13]", -summary.totalSellerVoucher]
          : [
              "2. (Reference) Seller Vouchers [13] — already deducted in TikTok GMV",
              summary.totalSellerVoucher,
            ],
        ...(summary.totalSellerCoinCashback > 0
          ? [["2b. Seller-Sponsored Coin Cashback [11]", -summary.totalSellerCoinCashback]]
          : []),
        ["3. Platform Commission / Fixed Fee [6]", -summary.totalPlatformFeeFixed],
        ["4. Payment / Transaction Fee [5]", -summary.totalPlatformFeePayment],
        ["5. Service Fee (Freeship / Voucher Xtra) [7A]", -summary.totalPlatformFeeService],
        ["6. Infrastructure / Order Handling Fee [7B]", -summary.totalPlatformFeeInfra],
        ["7. Affiliate Commission [7C]", -summary.totalAffiliateFee],
        ["8. Seller-Borne Shipping Discrepancy [10]", -summary.totalShippingLoss],
        ...(summary.totalReturnFee > 0
          ? [["8b. Separate Return Fee [12]", -summary.totalReturnFee]]
          : []),
        ["9. Platform-Withheld Tax (VAT + PIT) [7D]", -summary.totalTaxWithheld],
        ["9b. Net Adjustments / Penalties (Platform +/- Wallet)", summary.adjustmentNetTotal],
        ["= TOTAL NET WALLET PAYOUT", summary.totalNetPayout],
        ["10. Total Cost of Goods Sold (COGS)", -summary.totalCogs],
        ["11. Ad Spend (Manual Input)", -summary.adSpend],
        ["= REAL NET PROFIT", summary.totalNetProfit],
        ["Net Profit Margin (%)", formatPercent(summary.netMargin, 2, locale)],
        ["", ""],
        ["DISCREPANCY ALERTS", ""],
        ["Red-Flagged Orders Count", summary.flaggedOrdersCount],
        ["Estimated Potential Discrepancy / Loss", summary.potentialLeakAmount],
      ]
    : [
        [`BÁO CÁO ĐỐI SOÁT DÒNG TIỀN & THUẾ SÀN TMĐT (${displayBrand.toUpperCase()})`, ""],
        ["Đơn vị lập báo cáo", displayBrand],
        ["Sàn TMĐT", platformName],
        [
          "Kỳ quyết toán",
          sanitizeExcelText(`${summary.periodStart || "N/A"} đến ${summary.periodEnd || "N/A"}`),
        ],
        ["Tổng số đơn đối soát", summary.totalOrders],
        ["Đơn hoàn thành", summary.completedOrders],
        ["Đơn hoàn / trả hàng", summary.returnedOrders],
        ["Khoản điều chỉnh / Đền bù / Phạt ngoài đơn", summary.adjustmentCount],
        ["", ""],
        ["CHỈ TIÊU TÀI CHÍNH (VNĐ)", "SỐ TIỀN (VNĐ)"],
        ["1. Tổng doanh thu bán thành công (GMV)", summary.totalGmv],
        ...(summary.returnedGmv > 0
          ? [
              [
                "   (Tham khảo) Doanh thu đơn hoàn / hủy — không tính vào GMV",
                summary.returnedGmv,
              ],
            ]
          : []),
        ...(summary.totalPlatformSubsidy > 0
          ? [["1b. Sàn trợ giá / Hoàn bù từ sàn [14]", summary.totalPlatformSubsidy]]
          : []),
        summary.platform === "shopee"
          ? ["2. Mã giảm giá của Shop [13]", -summary.totalSellerVoucher]
          : [
              "2. (Tham khảo) Mã giảm giá của Shop [13] — đã trừ sẵn trong GMV TikTok",
              summary.totalSellerVoucher,
            ],
        ...(summary.totalSellerCoinCashback > 0
          ? [["2b. Hoàn xu người bán tài trợ [11]", -summary.totalSellerCoinCashback]]
          : []),
        ["3. Phí cố định / Hoa hồng sàn [6]", -summary.totalPlatformFeeFixed],
        ["4. Phí thanh toán [5]", -summary.totalPlatformFeePayment],
        ["5. Phí dịch vụ (Freeship/Voucher Xtra) [7A]", -summary.totalPlatformFeeService],
        ["6. Phí hạ tầng / Xử lý đơn hàng [7B]", -summary.totalPlatformFeeInfra],
        ["7. Hoa hồng Affiliate [7C]", -summary.totalAffiliateFee],
        ["8. Chênh lệch cước vận chuyển Shop chịu [10]", -summary.totalShippingLoss],
        ...(summary.totalReturnFee > 0
          ? [["8b. Phí hoàn hàng tách riêng [12]", -summary.totalReturnFee]]
          : []),
        ["9. Thuế sàn khấu trừ hộ (GTGT + TNCN) [7D]", -summary.totalTaxWithheld],
        ["9b. Đền bù / Phạt ngoài đơn ròng (Sàn cộng/trừ ví)", summary.adjustmentNetTotal],
        ["= TỔNG TIỀN THỰC NHẬN VỀ VÍ", summary.totalNetPayout],
        ["10. Tổng giá vốn hàng bán (COGS)", -summary.totalCogs],
        ["11. Chi phí quảng cáo (Ads nhập thêm)", -summary.adSpend],
        ["= LỢI NHUẬN RÒNG THỰC TẾ", summary.totalNetProfit],
        ["Biên lợi nhuận ròng (%)", formatPercent(summary.netMargin, 2, locale)],
        ["", ""],
        ["CẢNH BÁO THẤT THOÁT", ""],
        ["Số đơn bị gắn Cờ Đỏ", summary.flaggedOrdersCount],
        ["Tổng tiền nghi ngờ thất thoát / lỗ", summary.potentialLeakAmount],
      ];
  const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
  wsOverview["!cols"] = [{ wch: 46 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(
    wb,
    wsOverview,
    isEn ? "Cashflow_Overview" : "Tong_Quan_Dong_Tien"
  );

  // Sheet 2: Red Flags
  const flagRows = flaggedOrders.map((o) =>
    isEn
      ? {
          "Order ID": sanitizeExcelText(o.orderId),
          "Settlement Date": sanitizeExcelText(o.settlementDate || o.orderDate),
          Status: sanitizeExcelText(o.rawStatus),
          SKU: sanitizeExcelText(o.skuCode),
          GMV: o.gmv,
          "Platform + Aff Fees": o.totalFeesWithAffiliate,
          "Shipping Diff": o.shippingDiff,
          "Tax Withheld": o.taxWithheld,
          "Expected Payout [17]": o.expectedNetPayout,
          "Actual Payout [18]": o.netPayout,
          "Discrepancy [19]": o.payoutDiscrepancy,
          COGS: o.totalCogs,
          "Net Profit": o.netProfit,
          "Est. Loss / Leak": o.estimatedLeakAmount,
          "Red Flag Reason": sanitizeExcelText(
            o.flags
              .filter((f) => f.code !== "MISSING_COGS")
              .map((f) => f.title)
              .join(" | ")
          ),
        }
      : {
          "Mã đơn hàng": sanitizeExcelText(o.orderId),
          "Ngày quyết toán": sanitizeExcelText(o.settlementDate || o.orderDate),
          "Trạng thái": sanitizeExcelText(o.rawStatus),
          "Mã SKU": sanitizeExcelText(o.skuCode),
          "Doanh thu (GMV)": o.gmv,
          "Tổng phí sàn + Aff": o.totalFeesWithAffiliate,
          "Chênh lệch ship": o.shippingDiff,
          "Thuế sàn trừ": o.taxWithheld,
          "Tiền phải thu [17]": o.expectedNetPayout,
          "Tiền sàn trả [18]": o.netPayout,
          "Chênh lệch [19]": o.payoutDiscrepancy,
          "Giá vốn": o.totalCogs,
          "Lãi ròng": o.netProfit,
          "Ước tính thất thoát": o.estimatedLeakAmount,
          "Lý do Cờ Đỏ": sanitizeExcelText(
            o.flags
              .filter((f) => f.code !== "MISSING_COGS")
              .map((f) => f.title)
              .join(" | ")
          ),
        }
  );
  const wsFlags = XLSX.utils.json_to_sheet(
    flagRows.length > 0
      ? flagRows
      : [
          isEn
            ? { Notice: "No anomalous orders detected in this period." }
            : { "Thông báo": "Không phát hiện đơn bất thường trong kỳ này." },
        ]
  );
  XLSX.utils.book_append_sheet(
    wb,
    wsFlags,
    isEn ? "Red_Flag_Claims" : "Don_Co_Do_Khieu_Nai"
  );

  // Sheet 3: SKU Profitability
  const skuRows = skuSummaries.map((s) =>
    isEn
      ? {
          SKU: sanitizeExcelText(s.skuCode),
          "Product Name": sanitizeExcelText(s.productName),
          Orders: s.orderCount,
          "Delivered Qty": s.unitsSold,
          "Returned Orders": s.returnedOrders,
          "Total GMV": s.totalGmv,
          "Platform + Aff Fees": s.totalFees,
          "Tax Withheld": s.totalTaxWithheld,
          "Net Payout": s.totalNetPayout,
          "Unit COGS": s.cogsUnit ?? "Not set",
          "Total COGS": s.totalCogs,
          "SKU Net Profit": s.totalNetProfit,
          "Profit Margin (%)": formatPercent(s.profitMargin, 1, locale),
          Alert: s.missingCogs
            ? "Missing COGS"
            : s.isLosingMoney
              ? "LOSING MONEY"
              : "Healthy",
        }
      : {
          "Mã SKU": sanitizeExcelText(s.skuCode),
          "Tên sản phẩm": sanitizeExcelText(s.productName),
          "Số đơn": s.orderCount,
          "SL bán thành công": s.unitsSold,
          "Số đơn hoàn": s.returnedOrders,
          "Tổng GMV": s.totalGmv,
          "Tổng phí sàn + Aff": s.totalFees,
          "Tổng thuế khấu trừ": s.totalTaxWithheld,
          "Thực nhận về ví": s.totalNetPayout,
          "Giá vốn / SP": s.cogsUnit ?? "Chưa nhập",
          "Tổng giá vốn": s.totalCogs,
          "Lãi ròng SKU": s.totalNetProfit,
          "Biên lợi nhuận (%)": formatPercent(s.profitMargin, 1, locale),
          "Cảnh báo": s.missingCogs
            ? "Chưa nhập giá vốn"
            : s.isLosingMoney
              ? "ĐANG BÁN LỖ"
              : "Ổn định",
        }
  );
  const wsSku = XLSX.utils.json_to_sheet(skuRows);
  XLSX.utils.book_append_sheet(wb, wsSku, isEn ? "SKU_Profitability" : "Hieu_Qua_SKU");

  // Sheet 4: Detailed Tax & Order Ledger
  const ledgerRows = orders.map((o) =>
    isEn
      ? {
          "[1] Order ID": sanitizeExcelText(o.orderId),
          "Order Date": sanitizeExcelText(o.orderDate),
          "Settlement Date": sanitizeExcelText(o.settlementDate),
          "[21] Status": sanitizeExcelText(o.rawStatus),
          SKU: sanitizeExcelText(o.skuCode),
          Qty: o.quantity,
          "[5] Payment Fee": o.platformFeePayment,
          "[6] Commission Fee": o.platformFeeFixed,
          "[7A] Service Fee": o.platformFeeService,
          "[7B] Infra Fee": o.platformFeeInfra,
          "[7C] Affiliate Fee": o.affiliateFee,
          "[7D] Tax Withheld": o.taxWithheld,
          "[10] Shipping Diff": o.shippingDiff,
          "[11] Coin Cashback": o.sellerCoinCashback,
          "[12] Return Fee": o.returnFee,
          "[13] Seller Voucher": o.sellerVoucher,
          "[14] Platform Subsidy": o.platformSubsidy,
          "[15] COGS": o.totalCogs,
          "[16] GMV": o.gmv,
          "[17] Expected Payout": o.expectedNetPayout,
          "[18] Actual Payout": o.netPayout,
          "[19] Discrepancy": o.payoutDiscrepancy,
          "[20] Profit": o.netProfit,
          "Profit Margin (%)": formatPercent(o.profitMargin, 2, locale),
        }
      : {
          "[1] Mã đơn hàng": sanitizeExcelText(o.orderId),
          "Ngày đặt": sanitizeExcelText(o.orderDate),
          "Ngày quyết toán": sanitizeExcelText(o.settlementDate),
          "[21] Trạng thái": sanitizeExcelText(o.rawStatus),
          "Mã SKU": sanitizeExcelText(o.skuCode),
          SL: o.quantity,
          "[5] Phí thanh toán": o.platformFeePayment,
          "[6] Phí cố định": o.platformFeeFixed,
          "[7A] Phí dịch vụ": o.platformFeeService,
          "[7B] Phí hạ tầng": o.platformFeeInfra,
          "[7C] Hoa hồng Affiliate": o.affiliateFee,
          "[7D] Thuế sàn khấu trừ hộ": o.taxWithheld,
          "[10] Chênh lệch ship": o.shippingDiff,
          "[11] Hoàn xu người bán": o.sellerCoinCashback,
          "[12] Phí hoàn hàng": o.returnFee,
          "[13] Voucher Shop": o.sellerVoucher,
          "[14] Sàn trợ giá": o.platformSubsidy,
          "[15] Giá vốn": o.totalCogs,
          "[16] Tiền hàng (GMV)": o.gmv,
          "[17] Tiền phải thu": o.expectedNetPayout,
          "[18] Tiền sàn trả": o.netPayout,
          "[19] Chênh lệch": o.payoutDiscrepancy,
          "[20] Lợi nhuận": o.netProfit,
          "Biên lợi nhuận (%)": formatPercent(o.profitMargin, 2, locale),
        }
  );
  const wsLedger = XLSX.utils.json_to_sheet(ledgerRows);
  XLSX.utils.book_append_sheet(
    wb,
    wsLedger,
    isEn ? "Detailed_Tax_Ledger" : "Bang_Ke_Thue_Chi_Tiet"
  );

  return wb;
}

/**
 * Exports only a selected subset of orders from the Accountant Ledger tab for targeted dispute/audit filing.
 */
export function downloadSelectedOrdersExcel(
  platform: Platform,
  selectedOrders: ReconciledOrder[],
  brandName?: string,
  locale: Locale = "vi"
): void {
  const isEn = locale === "en";
  const wb = XLSX.utils.book_new();
  const rows = selectedOrders.map((o) =>
    isEn
      ? {
          "[1] Order ID": sanitizeExcelText(o.orderId),
          "Order Date": sanitizeExcelText(o.orderDate),
          "Settlement Date": sanitizeExcelText(o.settlementDate),
          SKU: sanitizeExcelText(o.skuCode),
          "Product Name": sanitizeExcelText(o.productName),
          Qty: o.quantity,
          "[5] Payment Fee": o.platformFeePayment,
          "[6] Commission Fee": o.platformFeeFixed,
          "[7A] Service Fee": o.platformFeeService,
          "[7B] Infra Fee": o.platformFeeInfra,
          "[7C] Affiliate": o.affiliateFee,
          "[7D] Tax Withheld": o.taxWithheld,
          "[10] Shipping Diff": o.shippingDiff,
          "[11] Coin Cashback": o.sellerCoinCashback,
          "[12] Return Fee": o.returnFee,
          "[13] Seller Voucher": o.sellerVoucher,
          "[14] Platform Subsidy": o.platformSubsidy,
          "[15] COGS": o.totalCogs,
          "[16] GMV": o.gmv,
          "[17] Expected Payout": o.expectedNetPayout,
          "[18] Actual Payout": o.netPayout,
          "[19] Discrepancy": o.payoutDiscrepancy,
          "[20] Profit": o.netProfit,
          "Profit Margin (%)": formatPercent(o.profitMargin, 2, locale),
          "[21] Platform Status": sanitizeExcelText(o.rawStatus),
          "Red Flag Alerts": sanitizeExcelText(
            o.flags
              .filter((f) => f.code !== "MISSING_COGS")
              .map((f) => f.title)
              .join(" | ")
          ),
        }
      : {
          "[1] Mã đơn hàng": sanitizeExcelText(o.orderId),
          "Ngày đặt": sanitizeExcelText(o.orderDate),
          "Ngày quyết toán": sanitizeExcelText(o.settlementDate),
          "Mã SKU": sanitizeExcelText(o.skuCode),
          "Tên sản phẩm": sanitizeExcelText(o.productName),
          SL: o.quantity,
          "[5] Phí thanh toán": o.platformFeePayment,
          "[6] Phí cố định": o.platformFeeFixed,
          "[7A] Phí dịch vụ": o.platformFeeService,
          "[7B] Phí hạ tầng": o.platformFeeInfra,
          "[7C] Affiliate": o.affiliateFee,
          "[7D] Tiền thuế": o.taxWithheld,
          "[10] Chênh PVC": o.shippingDiff,
          "[11] Hoàn xu người bán": o.sellerCoinCashback,
          "[12] Phí hoàn hàng": o.returnFee,
          "[13] Voucher Shop": o.sellerVoucher,
          "[14] Sàn trợ giá": o.platformSubsidy,
          "[15] Giá vốn": o.totalCogs,
          "[16] Tiền hàng (GMV)": o.gmv,
          "[17] Tiền phải thu": o.expectedNetPayout,
          "[18] Tiền sàn trả": o.netPayout,
          "[19] Chênh lệch": o.payoutDiscrepancy,
          "[20] Lợi nhuận": o.netProfit,
          "Biên lợi nhuận (%)": formatPercent(o.profitMargin, 2, locale),
          "[21] Trạng thái sàn": sanitizeExcelText(o.rawStatus),
          "Cảnh báo Cờ Đỏ": sanitizeExcelText(
            o.flags
              .filter((f) => f.code !== "MISSING_COGS")
              .map((f) => f.title)
              .join(" | ")
          ),
        }
  );
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [
          isEn
            ? { Notice: "No orders selected." }
            : { "Thông báo": "Chưa chọn đơn hàng nào." },
        ]
  );
  XLSX.utils.book_append_sheet(
    wb,
    ws,
    isEn ? "Selected_Orders" : "Don_Chon_Doi_Soat"
  );

  const dateTag = new Date().toISOString().slice(0, 10);
  const prefix = brandName?.trim()
    ? brandName
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "_")
    : "SoiSan";
  XLSX.writeFile(
    wb,
    isEn
      ? `${prefix}_Selected_${selectedOrders.length}Orders_${platform}_${dateTag}.xlsx`
      : `${prefix}_ChiTiet_${selectedOrders.length}Don_${platform}_${dateTag}.xlsx`
  );
}

export function downloadAccountantExcel(
  result: ReconciliationResult,
  baseName = "BaoCao_DoiSoat",
  brandName?: string,
  locale: Locale = "vi"
): void {
  const wb = buildAccountantWorkbook(result, brandName, locale);
  const dateTag =
    result.summary.periodEnd || new Date().toISOString().slice(0, 10);
  const prefix = brandName?.trim()
    ? brandName
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "_")
    : "SoiSan";
  const resolvedBase =
    locale === "en" && baseName === "BaoCao_DoiSoat"
      ? "Reconciliation_Report"
      : baseName;
  XLSX.writeFile(
    wb,
    `${prefix}_${resolvedBase}_${result.summary.platform}_${dateTag}.xlsx`
  );
}

export const UNASSIGNED_SHOP_KEY = "__UNASSIGNED__";

/**
 * Counts only real assigned shops (`shopId` non-null) across sessions so
 * unassigned sessions ("Chưa gắn shop") are never miscounted as actual shops.
 */
export function countDistinctAssignedShops(
  sessions: readonly AuditSessionRecord[]
): number {
  const ids = new Set<string>();
  for (const s of sessions) {
    if (s.shopId) ids.add(s.shopId);
  }
  return ids.size;
}

export interface ConsolidatedAgencyExportOptions {
  /** Optional custom client / scope label printed in Sheet 1 and embedded into filename */
  reportScopeLabel?: string;
}

export function getSessionMonthKey(session: AuditSessionRecord): string {
  const raw =
    session.periodEnd || session.periodStart || session.createdAt.slice(0, 10);
  return /^\d{4}-\d{2}/.test(raw) ? raw.slice(0, 7) : "";
}

export function extractAvailableExportMonths(
  sessions: AuditSessionRecord[]
): string[] {
  const set = new Set<string>();
  for (const s of sessions) {
    const m = getSessionMonthKey(s);
    if (m) set.add(m);
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function filterAgencyExportSessions(
  sessions: AuditSessionRecord[],
  params: {
    selectedShopKeys: ReadonlySet<string> | readonly string[];
    monthFilter?: string;
  }
): AuditSessionRecord[] {
  const shopKeySet =
    params.selectedShopKeys instanceof Set
      ? params.selectedShopKeys
      : new Set(params.selectedShopKeys);
  const monthFilter = params.monthFilter ?? "ALL";

  return sessions.filter((s) => {
    const key = s.shopId ?? UNASSIGNED_SHOP_KEY;
    if (!shopKeySet.has(key)) return false;
    if (monthFilter !== "ALL" && getSessionMonthKey(s) !== monthFilter) {
      return false;
    }
    return true;
  });
}

function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Agency-only feature: Consolidated Multi-Shop 3-Sheet Excel Workbook
 * Supports exporting ALL shops or a selected subset (e.g. shops belonging to 1 specific client).
 */
export function buildConsolidatedAgencyWorkbook(
  sessions: AuditSessionRecord[],
  shops: ShopRecord[],
  brandName?: string,
  options?: ConsolidatedAgencyExportOptions,
  locale: Locale = "vi"
): XLSX.WorkBook {
  const isEn = locale === "en";
  const wb = XLSX.utils.book_new();
  const displayBrand = sanitizeExcelText(brandName?.trim() || "SOISÀN AGENCY");
  const scopeLabel = sanitizeExcelText(options?.reportScopeLabel?.trim() || "");

  const totalOrders = sessions.reduce((s, r) => s + r.totalOrders, 0);
  const totalGmv = sessions.reduce((s, r) => s + r.totalGmv, 0);
  const totalFees = sessions.reduce(
    (s, r) => s + r.totalFees + r.totalAffiliateFee,
    0
  );
  const totalTax = sessions.reduce((s, r) => s + r.totalTaxWithheld, 0);
  const totalPayout = sessions.reduce((s, r) => s + r.totalNetPayout, 0);
  const totalCogs = sessions.reduce((s, r) => s + r.totalCogs, 0);
  const totalAds = sessions.reduce((s, r) => s + r.adSpend, 0);
  const totalProfit = sessions.reduce((s, r) => s + r.totalNetProfit, 0);
  const totalLeak = sessions.reduce((s, r) => s + r.potentialLeakAmount, 0);
  const overallMargin = totalGmv > 0 ? (totalProfit / totalGmv) * 100 : 0;

  // Count ONLY real assigned shops included in this export (never count unassigned sessions as a shop!)
  const includedShopCount =
    sessions.length > 0 ? countDistinctAssignedShops(sessions) : shops.length;

  // Sheet 1: Consolidated Summary
  const summaryRows: (string | number)[][] = isEn
    ? [
        [
          scopeLabel
            ? `CONSOLIDATED REPORT (${scopeLabel.toUpperCase()}) — ${displayBrand.toUpperCase()}`
            : `MULTI-SHOP CONSOLIDATED REPORT — ${displayBrand.toUpperCase()}`,
          "",
        ],
        ["Prepared By", displayBrand],
        ...(scopeLabel ? [["Client / Scope", scopeLabel]] : []),
        ["Export Date", new Date().toISOString().slice(0, 10)],
        ["Shops Included", includedShopCount],
        ["Consolidated Sessions", sessions.length],
        ["Total Orders", totalOrders],
        ["", ""],
        ["CONSOLIDATED METRICS", "AMOUNT (VND)"],
        ["Total Gross Merchandise Value (GMV)", totalGmv],
        ["Total Platform + Affiliate Fees", -totalFees],
        ["Total Platform-Withheld Tax", -totalTax],
        ["Total Net Wallet Payout", totalPayout],
        ["Total Cost of Goods Sold (COGS)", -totalCogs],
        ["Total Ad Spend", -totalAds],
        ["TOTAL REAL NET PROFIT", totalProfit],
        ["Consolidated Net Margin (%)", `${formatDecimal(overallMargin, 2, locale)}%`],
        ["Total Detected Discrepancy / Red Flags", totalLeak],
      ]
    : [
        [
          scopeLabel
            ? `BÁO CÁO TỔNG HỢP (${scopeLabel.toUpperCase()}) — ${displayBrand.toUpperCase()}`
            : `BÁO CÁO TỔNG HỢP ĐA GIAN HÀNG — ${displayBrand.toUpperCase()}`,
          "",
        ],
        ["Đơn vị lập báo cáo", displayBrand],
        ...(scopeLabel ? [["Phạm vi / Khách hàng", scopeLabel]] : []),
        ["Ngày xuất báo cáo", new Date().toISOString().slice(0, 10)],
        ["Số gian hàng trong báo cáo", includedShopCount],
        ["Tổng số kỳ đối soát gộp", sessions.length],
        ["Tổng số đơn hàng", totalOrders],
        ["", ""],
        ["CHỈ TIÊU GỘP TRONG BÁO CÁO", "SỐ TIỀN (VNĐ)"],
        ["Tổng Doanh thu gộp (GMV)", totalGmv],
        ["Tổng Phí sàn + Affiliate", -totalFees],
        ["Tổng Thuế sàn khấu trừ hộ", -totalTax],
        ["Tổng Thực nhận về ví", totalPayout],
        ["Tổng Giá vốn hàng bán (COGS)", -totalCogs],
        ["Tổng Chi phí Ads", -totalAds],
        ["TỔNG LỢI NHUẬN RÒNG", totalProfit],
        ["Biên lợi nhuận ròng gộp (%)", `${formatDecimal(overallMargin, 2, locale)}%`],
        ["Tổng thất thoát / Cờ đỏ phát hiện", totalLeak],
      ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary["!cols"] = [{ wch: 44 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(
    wb,
    wsSummary,
    isEn ? "System_Summary" : "Tong_Hop_Toan_He_Thong"
  );

  // Sheet 2: Per-Shop Comparison
  const shopNameMap = new Map(shops.map((s) => [s.id, s]));
  const grouped = new Map<
    string,
    {
      shopName: string;
      platform: string;
      sessionCount: number;
      orders: number;
      gmv: number;
      fees: number;
      tax: number;
      payout: number;
      cogs: number;
      ads: number;
      profit: number;
      leak: number;
    }
  >();

  for (const s of sessions) {
    const key = s.shopId ?? `UNASSIGNED_${s.platform}`;
    const foundShop = s.shopId ? shopNameMap.get(s.shopId) : null;
    const label =
      foundShop?.name ??
      s.shopName ??
      (isEn
        ? `Unassigned Shop (${s.platform === "shopee" ? "Shopee" : "TikTok"})`
        : `Chưa gắn gian hàng (${s.platform === "shopee" ? "Shopee" : "TikTok"})`);

    const cur = grouped.get(key) ?? {
      shopName: label,
      platform: s.platform === "shopee" ? "Shopee VN" : "TikTok Shop VN",
      sessionCount: 0,
      orders: 0,
      gmv: 0,
      fees: 0,
      tax: 0,
      payout: 0,
      cogs: 0,
      ads: 0,
      profit: 0,
      leak: 0,
    };
    cur.sessionCount += 1;
    cur.orders += s.totalOrders;
    cur.gmv += s.totalGmv;
    cur.fees += s.totalFees + s.totalAffiliateFee;
    cur.tax += s.totalTaxWithheld;
    cur.payout += s.totalNetPayout;
    cur.cogs += s.totalCogs;
    cur.ads += s.adSpend;
    cur.profit += s.totalNetProfit;
    cur.leak += s.potentialLeakAmount;
    grouped.set(key, cur);
  }

  const shopCompareRows = Array.from(grouped.values()).map((g) =>
    isEn
      ? {
          "Shop Name": sanitizeExcelText(g.shopName),
          Platform: g.platform,
          Sessions: g.sessionCount,
          "Total Orders": g.orders,
          "Total GMV": g.gmv,
          "Platform + Aff Fees": g.fees,
          "Tax Withheld": g.tax,
          "Net Payout": g.payout,
          "Total COGS": g.cogs,
          "Ad Spend": g.ads,
          "Net Profit": g.profit,
          "Net Margin (%)": `${formatDecimal(g.gmv > 0 ? (g.profit / g.gmv) * 100 : 0, 1, locale)}%`,
          "Red Flags / Est. Loss": g.leak,
        }
      : {
          "Tên Gian Hàng": sanitizeExcelText(g.shopName),
          "Sàn TMĐT": g.platform,
          "Số kỳ gộp": g.sessionCount,
          "Tổng số đơn": g.orders,
          "Tổng GMV": g.gmv,
          "Tổng Phí + Aff": g.fees,
          "Thuế khấu trừ": g.tax,
          "Thực nhận về ví": g.payout,
          "Tổng Giá vốn": g.cogs,
          "Chi phí Ads": g.ads,
          "Lãi ròng": g.profit,
          "Biên ròng (%)": `${formatDecimal(g.gmv > 0 ? (g.profit / g.gmv) * 100 : 0, 1, locale)}%`,
          "Tổng Cờ đỏ / Lệch": g.leak,
        }
  );

  const wsShops = XLSX.utils.json_to_sheet(
    shopCompareRows.length > 0
      ? shopCompareRows
      : [
          isEn
            ? { Notice: "No reconciliation data available to consolidate." }
            : { "Thông báo": "Chưa có dữ liệu đối soát nào để tổng hợp." },
        ]
  );
  XLSX.utils.book_append_sheet(
    wb,
    wsShops,
    isEn ? "Shop_Comparison" : "So_Sanh_Tung_Gian_Hang"
  );

  // Sheet 3: Detailed Sessions List
  const sessionListRows = sessions.map((s) =>
    isEn
      ? {
          Shop: sanitizeExcelText(s.shopName ?? "Unassigned"),
          Platform: s.platform === "shopee" ? "Shopee" : "TikTok Shop",
          "File Name": sanitizeExcelText(s.fileName),
          "From Date": sanitizeExcelText(s.periodStart ?? "N/A"),
          "To Date": sanitizeExcelText(s.periodEnd ?? "N/A"),
          Orders: s.totalOrders,
          GMV: s.totalGmv,
          "Platform Fees": s.totalFees,
          Affiliate: s.totalAffiliateFee,
          "Tax Withheld": s.totalTaxWithheld,
          "Net Payout": s.totalNetPayout,
          COGS: s.totalCogs,
          "Ad Spend": s.adSpend,
          "Net Profit": s.totalNetProfit,
          "Red Flag Orders": s.flaggedOrdersCount,
          "Est. Discrepancy": s.potentialLeakAmount,
        }
      : {
          "Gian hàng": sanitizeExcelText(s.shopName ?? "Chưa gắn shop"),
          Sàn: s.platform === "shopee" ? "Shopee" : "TikTok Shop",
          "Tên File": sanitizeExcelText(s.fileName),
          "Từ ngày": sanitizeExcelText(s.periodStart ?? "N/A"),
          "Đến ngày": sanitizeExcelText(s.periodEnd ?? "N/A"),
          "Số đơn": s.totalOrders,
          GMV: s.totalGmv,
          "Phí sàn": s.totalFees,
          Affiliate: s.totalAffiliateFee,
          "Thuế trừ hộ": s.totalTaxWithheld,
          "Thực nhận": s.totalNetPayout,
          "Giá vốn": s.totalCogs,
          "Chi phí Ads": s.adSpend,
          "Lãi ròng": s.totalNetProfit,
          "Đơn cờ đỏ": s.flaggedOrdersCount,
          "Tiền lệch ước tính": s.potentialLeakAmount,
        }
  );
  const wsSessions = XLSX.utils.json_to_sheet(
    sessionListRows.length > 0
      ? sessionListRows
      : [
          isEn
            ? { Notice: "No reconciliation sessions available." }
            : { "Thông báo": "Chưa có kỳ đối soát nào." },
        ]
  );
  XLSX.utils.book_append_sheet(
    wb,
    wsSessions,
    isEn ? "Reconciliation_Sessions" : "Danh_Sach_Ky_Doi_Soat"
  );

  return wb;
}

export function downloadConsolidatedAgencyExcel(
  sessions: AuditSessionRecord[],
  shops: ShopRecord[],
  brandName?: string,
  options?: ConsolidatedAgencyExportOptions,
  locale: Locale = "vi"
): void {
  const wb = buildConsolidatedAgencyWorkbook(
    sessions,
    shops,
    brandName,
    options,
    locale
  );
  const dateTag = new Date().toISOString().slice(0, 10);
  const prefix = brandName?.trim()
    ? sanitizeFileSegment(brandName) || "SoiSan_Agency"
    : "SoiSan_Agency";
  const scopeSegment = options?.reportScopeLabel?.trim()
    ? `_${sanitizeFileSegment(options.reportScopeLabel).slice(0, 32)}`
    : locale === "en"
      ? "_MultiShop"
      : "_DaGianHang";
  XLSX.writeFile(
    wb,
    locale === "en"
      ? `${prefix}_Consolidated_Report${scopeSegment}_${dateTag}.xlsx`
      : `${prefix}_BaoCao_Gop${scopeSegment}_${dateTag}.xlsx`
  );
}
