import * as XLSX from "xlsx";
import type {
  Platform,
  ReconciledOrder,
  ReconciliationResult,
} from "@/lib/reconcile/types";
import type { AuditSessionRecord, ShopRecord } from "@/lib/db/types";
import { formatDecimalVi, formatPercentVi } from "@/lib/reconcile/formatters";
import { triggerBlobDownload } from "@/lib/files/mobile-file-io";
import { sanitizeExcelText } from "@/lib/security/excel-safety";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function getPlatformFileSegment(platform: Platform): string {
  return platform === "shopee" ? "Shopee" : "TikTokShop";
}

function triggerWorkbookDownload(wb: XLSX.WorkBook, fileName: string): string {
  const bytes = XLSX.write(wb, {
    bookType: "xlsx",
    type: "array",
  }) as ArrayBuffer;
  const blob = new Blob([bytes], { type: XLSX_MIME });
  triggerBlobDownload(blob, fileName);
  return fileName;
}

export function buildSelectedOrdersExcelFileName(
  platform: Platform,
  orderCount: number,
  brandName?: string,
  dateTag: string = new Date().toISOString().slice(0, 10)
): string {
  const prefix = brandName?.trim()
    ? sanitizeFileSegment(brandName) || "SoiSan"
    : "SoiSan";
  return `${prefix}_ChiTiet_${orderCount}Don_${getPlatformFileSegment(platform)}_${dateTag}.xlsx`;
}

export function buildAccountantExcelFileName(
  platform: Platform,
  baseName = "BaoCao_DoiSoat",
  brandName?: string,
  dateTag: string = new Date().toISOString().slice(0, 10)
): string {
  const prefix = brandName?.trim()
    ? sanitizeFileSegment(brandName) || "SoiSan"
    : "SoiSan";
  const safeBase = sanitizeFileSegment(baseName) || "BaoCao_DoiSoat";
  return `${prefix}_${safeBase}_${getPlatformFileSegment(platform)}_${dateTag}.xlsx`;
}

export function buildConsolidatedAgencyExcelFileName(
  brandName?: string,
  options?: ConsolidatedAgencyExportOptions,
  dateTag: string = new Date().toISOString().slice(0, 10)
): string {
  const prefix = brandName?.trim()
    ? sanitizeFileSegment(brandName) || "SoiSan_Agency"
    : "SoiSan_Agency";
  const scopeSegment = options?.reportScopeLabel?.trim()
    ? `_${sanitizeFileSegment(options.reportScopeLabel).slice(0, 32)}`
    : "_DaGianHang";
  return `${prefix}_BaoCao_Gop${scopeSegment}_${dateTag}.xlsx`;
}

/**
 * Generates a clean 4-sheet Excel workbook ready for Vietnamese accountants & claim tickets.
 * Supports optional Agency White-label brand name in the report header.
 */
export function buildAccountantWorkbook(
  result: ReconciliationResult,
  brandName?: string
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const { summary, flaggedOrders, skuSummaries, orders } = result;
  const platformName = summary.platform === "shopee" ? "Shopee" : "TikTok Shop";
  const displayBrand = sanitizeExcelText(brandName?.trim() || "SOISÀN");

  // Sheet 1: Tổng quan dòng tiền & Thuế
  const overviewRows = [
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
    ["3. Phí cố định / Hoa hồng sàn [5]", -summary.totalPlatformFeeFixed],
    ["4. Phí thanh toán [4]", -summary.totalPlatformFeePayment],
    ["5. Phí dịch vụ (Freeship/Voucher Xtra) [6]", -summary.totalPlatformFeeService],
    ["6. Phí hạ tầng / Xử lý đơn hàng [7]", -summary.totalPlatformFeeInfra],
    ["7. Hoa hồng Affiliate [8]", -summary.totalAffiliateFee],
    ["8. Chênh lệch cước vận chuyển Shop chịu [10]", -summary.totalShippingLoss],
    ...(summary.totalReturnFee > 0
      ? [["8b. Phí hoàn hàng tách riêng [12]", -summary.totalReturnFee]]
      : []),
    ["9. Thuế sàn khấu trừ hộ (GTGT + TNCN) [9]", -summary.totalTaxWithheld],
    ["9b. Đền bù / Phạt ngoài đơn ròng (Sàn cộng/trừ ví)", summary.adjustmentNetTotal],
    ["= TỔNG TIỀN THỰC NHẬN VỀ VÍ", summary.totalNetPayout],
    ["10. Tổng giá vốn hàng bán (COGS)", -summary.totalCogs],
    ["11. Chi phí quảng cáo (Ads nhập thêm)", -summary.adSpend],
    ["= LỢI NHUẬN RÒNG THỰC TẾ", summary.totalNetProfit],
    ["Biên lợi nhuận ròng (%)", formatPercentVi(summary.netMargin, 2)],
    ["", ""],
    ["CẢNH BÁO THẤT THOÁT", ""],
    ["Số đơn bị gắn Cờ Đỏ", summary.flaggedOrdersCount],
    ["Tổng tiền nghi ngờ thất thoát / lỗ", summary.potentialLeakAmount],
  ];
  const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
  wsOverview["!cols"] = [{ wch: 46 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, wsOverview, "Tong_Quan_Dong_Tien");

  // Sheet 2: Đơn cờ đỏ cần khiếu nại
  const flagRows = flaggedOrders.map((o) => ({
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
  }));
  const wsFlags = XLSX.utils.json_to_sheet(
    flagRows.length > 0
      ? flagRows
      : [{ "Thông báo": "Không phát hiện đơn bất thường trong kỳ này." }]
  );
  XLSX.utils.book_append_sheet(wb, wsFlags, "Don_Co_Do_Khieu_Nai");

  // Sheet 3: Hiệu quả theo SKU
  const skuRows = skuSummaries.map((s) => ({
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
    "Biên lợi nhuận (%)": formatPercentVi(s.profitMargin, 1),
    "Cảnh báo": s.missingCogs
      ? "Chưa nhập giá vốn"
      : s.isLosingMoney
        ? "ĐANG BÁN LỖ"
        : "Ổn định",
  }));
  const wsSku = XLSX.utils.json_to_sheet(skuRows);
  XLSX.utils.book_append_sheet(wb, wsSku, "Hieu_Qua_SKU");

  // Sheet 4: Bảng kê thuế & đối soát chi tiết từng đơn (đồng bộ đúng thứ tự mã [1]..[21])
  const ledgerRows = orders.map((o) => ({
    "[1] Mã đơn hàng": sanitizeExcelText(o.orderId),
    "Mã SKU": sanitizeExcelText(o.skuCode),
    "Ngày đặt": sanitizeExcelText(o.orderDate),
    "[2] Ngày quyết toán": sanitizeExcelText(o.settlementDate || o.completedDate || o.orderDate),
    "[3] SL": o.orderStatus === "adjustment" ? 0 : o.quantity,
    "[4] Phí thanh toán": o.platformFeePayment,
    "[5] Phí cố định": o.platformFeeFixed,
    "[6] Phí dịch vụ": o.platformFeeService,
    "[7] Phí hạ tầng": o.platformFeeInfra,
    "[8] Hoa hồng Affiliate": o.affiliateFee,
    "[9] Thuế sàn khấu trừ hộ": o.taxWithheld,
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
    "Biên lợi nhuận (%)": formatPercentVi(o.profitMargin, 2),
    "[21] Trạng thái": sanitizeExcelText(o.rawStatus),
  }));
  const wsLedger = XLSX.utils.json_to_sheet(ledgerRows);
  XLSX.utils.book_append_sheet(wb, wsLedger, "Bang_Ke_Thue_Chi_Tiet");

  return wb;
}

/**
 * Builds an Excel workbook containing only a selected subset of orders from the Accountant Ledger tab.
 */
export function buildSelectedOrdersWorkbook(
  selectedOrders: ReconciledOrder[]
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const rows = selectedOrders.map((o) => ({
    "[1] Mã đơn hàng": sanitizeExcelText(o.orderId),
    "Mã SKU": sanitizeExcelText(o.skuCode),
    "Tên sản phẩm": sanitizeExcelText(o.productName),
    "Ngày đặt": sanitizeExcelText(o.orderDate),
    "[2] Ngày quyết toán": sanitizeExcelText(o.settlementDate || o.completedDate || o.orderDate),
    "[3] SL": o.orderStatus === "adjustment" ? 0 : o.quantity,
    "[4] Phí thanh toán": o.platformFeePayment,
    "[5] Phí cố định": o.platformFeeFixed,
    "[6] Phí dịch vụ": o.platformFeeService,
    "[7] Phí hạ tầng": o.platformFeeInfra,
    "[8] Affiliate": o.affiliateFee,
    "[9] Tiền thuế": o.taxWithheld,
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
    "Biên lợi nhuận (%)": formatPercentVi(o.profitMargin, 2),
    "[21] Trạng thái sàn": sanitizeExcelText(o.rawStatus),
    "Cảnh báo Cờ Đỏ": sanitizeExcelText(
      o.flags
        .filter((f) => f.code !== "MISSING_COGS")
        .map((f) => f.title)
        .join(" | ")
    ),
  }));
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0 ? rows : [{ "Thông báo": "Chưa chọn đơn hàng nào." }]
  );
  XLSX.utils.book_append_sheet(wb, ws, "Don_Chon_Doi_Soat");
  return wb;
}

/**
 * Exports only a selected subset of orders from the Accountant Ledger tab for targeted dispute/audit filing.
 */
export function downloadSelectedOrdersExcel(
  platform: Platform,
  selectedOrders: ReconciledOrder[],
  brandName?: string
): string {
  const wb = buildSelectedOrdersWorkbook(selectedOrders);

  const fileName = buildSelectedOrdersExcelFileName(
    platform,
    selectedOrders.length,
    brandName
  );
  return triggerWorkbookDownload(wb, fileName);
}

export function downloadAccountantExcel(
  result: ReconciliationResult,
  baseName = "BaoCao_DoiSoat",
  brandName?: string
): string {
  const wb = buildAccountantWorkbook(result, brandName);
  const dateTag =
    result.summary.periodEnd || new Date().toISOString().slice(0, 10);
  const fileName = buildAccountantExcelFileName(
    result.summary.platform,
    baseName,
    brandName,
    dateTag
  );
  return triggerWorkbookDownload(wb, fileName);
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

/**
 * Agency-only feature: Consolidated Multi-Shop 3-Sheet Excel Workbook
 * Supports exporting ALL shops or a selected subset (e.g. shops belonging to 1 specific client).
 */
export function buildConsolidatedAgencyWorkbook(
  sessions: AuditSessionRecord[],
  shops: ShopRecord[],
  brandName?: string,
  options?: ConsolidatedAgencyExportOptions
): XLSX.WorkBook {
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

  // Sheet 1: Tổng hợp toàn hệ thống / Phạm vi đã chọn
  const summaryRows: (string | number)[][] = [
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
    ["Biên lợi nhuận ròng gộp (%)", `${formatDecimalVi(overallMargin, 2)}%`],
    ["Tổng thất thoát / Cờ đỏ phát hiện", totalLeak],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary["!cols"] = [{ wch: 44 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, "Tong_Hop_Toan_He_Thong");

  // Sheet 2: So sánh từng gian hàng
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
      `Chưa gắn gian hàng (${s.platform === "shopee" ? "Shopee" : "TikTok"})`;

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

  const shopCompareRows = Array.from(grouped.values()).map((g) => ({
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
    "Biên ròng (%)": `${formatDecimalVi(g.gmv > 0 ? (g.profit / g.gmv) * 100 : 0, 1)}%`,
    "Tổng Cờ đỏ / Lệch": g.leak,
  }));

  const wsShops = XLSX.utils.json_to_sheet(
    shopCompareRows.length > 0
      ? shopCompareRows
      : [{ "Thông báo": "Chưa có dữ liệu đối soát nào để tổng hợp." }]
  );
  XLSX.utils.book_append_sheet(wb, wsShops, "So_Sanh_Tung_Gian_Hang");

  // Sheet 3: Danh sách kỳ đối soát chi tiết
  const sessionListRows = sessions.map((s) => ({
    "Gian hàng": sanitizeExcelText(s.shopName ?? "Chưa gắn shop"),
    "Sàn": s.platform === "shopee" ? "Shopee" : "TikTok Shop",
    "Tên File": sanitizeExcelText(s.fileName),
    "Từ ngày": sanitizeExcelText(s.periodStart ?? "N/A"),
    "Đến ngày": sanitizeExcelText(s.periodEnd ?? "N/A"),
    "Số đơn": s.totalOrders,
    "GMV": s.totalGmv,
    "Phí sàn": s.totalFees,
    "Affiliate": s.totalAffiliateFee,
    "Thuế trừ hộ": s.totalTaxWithheld,
    "Thực nhận": s.totalNetPayout,
    "Giá vốn": s.totalCogs,
    "Chi phí Ads": s.adSpend,
    "Lãi ròng": s.totalNetProfit,
    "Đơn cờ đỏ": s.flaggedOrdersCount,
    "Tiền lệch ước tính": s.potentialLeakAmount,
  }));
  const wsSessions = XLSX.utils.json_to_sheet(
    sessionListRows.length > 0
      ? sessionListRows
      : [{ "Thông báo": "Chưa có kỳ đối soát nào." }]
  );
  XLSX.utils.book_append_sheet(wb, wsSessions, "Danh_Sach_Ky_Doi_Soat");

  return wb;
}

export function downloadConsolidatedAgencyExcel(
  sessions: AuditSessionRecord[],
  shops: ShopRecord[],
  brandName?: string,
  options?: ConsolidatedAgencyExportOptions
): string {
  const wb = buildConsolidatedAgencyWorkbook(
    sessions,
    shops,
    brandName,
    options
  );
  const fileName = buildConsolidatedAgencyExcelFileName(brandName, options);
  return triggerWorkbookDownload(wb, fileName);
}
