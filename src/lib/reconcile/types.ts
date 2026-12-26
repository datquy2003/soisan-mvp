export type Platform = "shopee" | "tiktok";

export type OrderStatus = "completed" | "returned" | "cancelled" | "adjustment";

export type FlagCode =
  | "NEGATIVE_PAYOUT"
  | "NEGATIVE_PROFIT"
  | "HIGH_FEE_RATIO"
  | "RETURN_FEE_LEAK"
  | "SHIPPING_OVERCHARGE"
  | "PAYOUT_MISMATCH"
  | "MISSING_COGS";

export type FlagSeverity = "critical" | "high" | "medium" | "info";

export interface OrderFlag {
  code: FlagCode;
  severity: FlagSeverity;
  title: string;
  detail: string;
  estimatedLoss: number;
}

export type CanonicalField =
  | "orderId"
  | "skuCode"
  | "productName"
  | "quantity"
  | "orderDate"
  | "completedDate"
  | "settlementDate"
  | "orderStatus"
  | "gmv"
  | "sellerVoucher"
  | "sellerCoinCashback"
  | "returnFee"
  | "platformSubsidy"
  | "platformFeeFixed"
  | "platformFeePayment"
  | "platformFeeService"
  | "platformFeeInfra"
  | "affiliateFee"
  | "shippingDiff"
  | "taxWithheld"
  | "netPayout";

export type ColumnMapping = Record<CanonicalField, string | null>;

export interface ParsedSheetPreview {
  fileName: string;
  sheetName: string;
  allSheetNames: string[];
  headerRowIndex: number;
  headers: string[];
  rawRows: Record<string, unknown>[];
  suggestedMapping: ColumnMapping;
  detectedPlatform: Platform;
}

export interface NormalizedOrder {
  orderId: string;
  skuCode: string;
  productName: string;
  quantity: number;
  orderDate: string;
  /** Thời gian hoàn thành đơn hàng / ngày giao thành công (tùy chọn) */
  completedDate?: string;
  settlementDate: string;
  orderStatus: OrderStatus;
  rawStatus: string;
  /** Tổng giá trị sản phẩm / doanh thu gộp trước khi trừ phí sàn */
  gmv: number;
  /** Mã giảm giá do Shop tự tài trợ (>= 0) */
  sellerVoucher: number;
  /** Hoàn xu người bán tài trợ (>= 0) */
  sellerCoinCashback?: number;
  /** Phí hoàn hàng / cước trả hàng tách riêng (>= 0) */
  returnFee?: number;
  /** Sàn trợ giá / hoàn bù trợ giá của sàn (>= 0) */
  platformSubsidy?: number;
  /** Phí cố định / Hoa hồng sàn (>= 0 khi bị thu, < 0 khi sàn hoàn lại) */
  platformFeeFixed: number;
  /** Phí thanh toán */
  platformFeePayment: number;
  /** Phí dịch vụ (Freeship Xtra, Voucher Xtra, SFP...) */
  platformFeeService: number;
  /** Phí hạ tầng / Phí xử lý đơn hàng */
  platformFeeInfra: number;
  /** Hoa hồng tiếp thị liên kết (Affiliate) */
  affiliateFee: number;
  /** Chênh lệch phí vận chuyển (Âm = Shop bị trừ thêm tiền ship) */
  shippingDiff: number;
  /** Thuế GTGT + TNCN sàn khấu trừ hộ (>= 0) */
  taxWithheld: number;
  /** Số tiền thực nhận về ví sàn */
  netPayout: number;
}

export interface ReconciledOrder extends NormalizedOrder {
  sellerCoinCashback: number;
  returnFee: number;
  platformSubsidy: number;
  totalPlatformFees: number;
  totalFeesWithAffiliate: number;
  feeRatio: number;
  /** Tiền phải thu lý thuyết theo công thức kế toán [17] */
  expectedNetPayout: number;
  /** Chênh lệch = Tiền phải thu [17] - Tiền sàn trả [18] (> 0 là sàn trả thiếu) */
  payoutDiscrepancy: number;
  cogsUnit: number | null;
  totalCogs: number;
  netProfit: number;
  profitMargin: number;
  flags: OrderFlag[];
  hasActionableFlag: boolean;
  estimatedLeakAmount: number;
}

export interface SkuSummary {
  skuCode: string;
  productName: string;
  orderCount: number;
  unitsSold: number;
  returnedOrders: number;
  totalGmv: number;
  returnedGmv?: number;
  totalFees: number;
  totalTaxWithheld: number;
  totalNetPayout: number;
  cogsUnit: number | null;
  totalCogs: number;
  totalNetProfit: number;
  profitMargin: number;
  isLosingMoney: boolean;
  missingCogs: boolean;
}

export interface DailyTrendPoint {
  date: string;
  orderCount: number;
  gmv: number;
  totalFees: number;
  netPayout: number;
  netProfit: number;
}

export interface UnsettledOrderItem {
  orderId: string;
  skuCode: string;
  productName: string;
  orderStatus: string;
  orderDate: string;
  deliveredDate: string;
  estimatedAmount: number;
  daysSinceDelivered: number;
  isOverdueHeld: boolean;
}

export interface UnsettledCrossCheckResult {
  fileName: string;
  referenceDate: string;
  overdueThresholdDays: number;
  totalOrderReportRows: number;
  alreadySettledCount: number;
  cancelledIgnoredCount: number;
  pendingNormalCount: number;
  pendingNormalAmount: number;
  overdueHeldCount: number;
  overdueHeldAmount: number;
  totalUnsettledCount: number;
  totalUnsettledAmount: number;
  overdueOrders: UnsettledOrderItem[];
  pendingNormalOrders: UnsettledOrderItem[];
}

export type DateFilterField = "settlementDate" | "orderDate";

export interface DateFilterConfig {
  field: DateFilterField;
  preset: "all" | "7d" | "15d" | "custom";
  fromDate: string;
  toDate: string;
}

export interface ReconciliationSummary {
  platform: Platform;
  totalOrders: number;
  truncatedByGuestLimit: boolean;
  originalRowCount: number;
  completedOrders: number;
  returnedOrders: number;
  cancelledOrders: number;
  adjustmentCount: number;
  adjustmentCompensationTotal: number;
  adjustmentDeductionTotal: number;
  adjustmentNetTotal: number;
  totalGmv: number;
  returnedGmv: number;
  totalSellerVoucher: number;
  totalSellerCoinCashback: number;
  totalReturnFee: number;
  totalPlatformSubsidy: number;
  totalPlatformFeeFixed: number;
  totalPlatformFeePayment: number;
  totalPlatformFeeService: number;
  totalPlatformFeeInfra: number;
  totalPlatformFees: number;
  totalAffiliateFee: number;
  totalShippingLoss: number;
  totalTaxWithheld: number;
  totalExpectedNetPayout: number;
  totalNetPayout: number;
  totalPayoutDiscrepancy: number;
  payoutMismatchCount: number;
  totalCogs: number;
  adSpend: number;
  totalNetProfit: number;
  netMargin: number;
  flaggedOrdersCount: number;
  criticalFlagCount: number;
  potentialLeakAmount: number;
  missingCogsSkuCount: number;
  periodStart: string;
  periodEnd: string;
}

export interface ReconciliationResult {
  summary: ReconciliationSummary;
  orders: ReconciledOrder[];
  flaggedOrders: ReconciledOrder[];
  adjustmentOrders: ReconciledOrder[];
  skuSummaries: SkuSummary[];
  dailyTrends: DailyTrendPoint[];
}

export interface ReconcileOptions {
  platform: Platform;
  /** Ngưỡng % phí sàn + affiliate để cảnh báo (mặc định 0.30 = 30%) */
  highFeeRatioThreshold?: number;
  /** Tổng chi phí quảng cáo nhập thêm cho kỳ đối soát */
  adSpend?: number;
  /** Map SKU -> giá vốn đơn vị (VNĐ) */
  skuCosts?: Record<string, number>;
  /** Giới hạn số dòng ở chế độ dùng thử (null = không giới hạn) */
  guestRowLimit?: number | null;
  /** Mốc thời gian dùng để nhóm biểu đồ xu hướng theo ngày & kỳ báo cáo (mặc định settlementDate) */
  dateField?: DateFilterField;
  /** Ngôn ngữ hiển thị nhãn cảnh báo Cờ Đỏ (mặc định "vi") */
  locale?: Locale;
}

import type { Locale } from "@/lib/i18n/types";

export const FIELD_LABELS: Record<
  CanonicalField,
  { label: string; required?: boolean; group: "basic" | "money" | "fee" }
> = {
  orderId: { label: "Mã đơn hàng", required: true, group: "basic" },
  skuCode: { label: "Mã SKU / Phân loại", group: "basic" },
  productName: { label: "Tên sản phẩm", group: "basic" },
  quantity: { label: "Số lượng", group: "basic" },
  orderDate: { label: "Ngày đặt hàng", group: "basic" },
  completedDate: { label: "Thời gian hoàn thành đơn hàng", group: "basic" },
  settlementDate: { label: "Ngày quyết toán / thanh toán", group: "basic" },
  orderStatus: { label: "Trạng thái / Loại giao dịch", group: "basic" },
  gmv: { label: "Doanh thu (GMV)", required: true, group: "money" },
  sellerVoucher: { label: "Mã giảm giá của Shop", group: "money" },
  platformSubsidy: { label: "Sàn trợ giá / Hoàn bù từ sàn", group: "money" },
  netPayout: { label: "Tổng tiền thực nhận về ví", required: true, group: "money" },
  platformFeeFixed: { label: "Phí cố định / Hoa hồng sàn", group: "fee" },
  platformFeePayment: { label: "Phí thanh toán", group: "fee" },
  platformFeeService: { label: "Phí dịch vụ (Freeship/Voucher Xtra)", group: "fee" },
  platformFeeInfra: { label: "Phí hạ tầng / Xử lý đơn hàng", group: "fee" },
  affiliateFee: { label: "Hoa hồng Affiliate", group: "fee" },
  shippingDiff: { label: "Chênh lệch phí vận chuyển", group: "fee" },
  sellerCoinCashback: { label: "Hoàn xu người bán", group: "fee" },
  returnFee: { label: "Phí hoàn hàng", group: "fee" },
  taxWithheld: { label: "Thuế sàn khấu trừ (GTGT + TNCN)", group: "fee" },
};

const FIELD_LABELS_EN: Record<CanonicalField, string> = {
  orderId: "Order ID",
  skuCode: "SKU Code / Variant",
  productName: "Product Name",
  quantity: "Quantity",
  orderDate: "Order Date",
  completedDate: "Order Completed Time",
  settlementDate: "Settlement / Payout Date",
  orderStatus: "Status / Transaction Type",
  gmv: "Revenue (GMV)",
  sellerVoucher: "Seller Voucher / Discount",
  platformSubsidy: "Platform Subsidy / Rebate",
  netPayout: "Total Net Payout to Wallet",
  platformFeeFixed: "Fixed / Commission Fee",
  platformFeePayment: "Payment / Transaction Fee",
  platformFeeService: "Service Fee (Freeship/Voucher Xtra)",
  platformFeeInfra: "Infrastructure / Order Processing Fee",
  affiliateFee: "Affiliate Commission",
  shippingDiff: "Shipping Fee Difference",
  sellerCoinCashback: "Seller Coin Cashback",
  returnFee: "Return Fee",
  taxWithheld: "Withheld Marketplace Tax (VAT + PIT)",
};

export function getFieldLabel(
  field: CanonicalField,
  locale: Locale = "vi"
): string {
  return locale === "en" ? FIELD_LABELS_EN[field] : FIELD_LABELS[field].label;
}
