import type { Platform, ReconciledOrder } from "@/lib/reconcile/types";

/**
 * Single Source of Truth for SoiSàn's 21-column Accountant Ledger (`[1]` -> `[21]`).
 * Shared across Tab 4 (`AccountantLedgerTab`), Excel 4-Sheet Export (`accountant-xlsx.ts`),
 * and unit tests so column numbering, formulas, and totals NEVER drift out of sync.
 */
export const LEDGER_COLUMN_CODES = {
  orderId: "[1]",
  settlementDate: "[2]",
  quantity: "[3]",
  platformFeePayment: "[4]",
  platformFeeFixed: "[5]",
  platformFeeService: "[6]",
  platformFeeInfra: "[7]",
  affiliateFee: "[8]",
  taxWithheld: "[9]",
  shippingDiff: "[10]",
  sellerCoinCashback: "[11]",
  returnFee: "[12]",
  sellerVoucher: "[13]",
  platformSubsidy: "[14]",
  totalCogs: "[15]",
  gmv: "[16]",
  expectedNetPayout: "[17]",
  netPayout: "[18]",
  payoutDiscrepancy: "[19]",
  netProfit: "[20]",
  platformStatus: "[21]",
} as const;

export const LEDGER_TOTAL_COLUMNS = 21;

export type LedgerMiddleColumnId =
  | "settlementDate"
  | "quantity"
  | "platformFeePayment"
  | "platformFeeFixed"
  | "platformFeeService"
  | "platformFeeInfra"
  | "affiliateFee"
  | "taxWithheld"
  | "shippingDiff"
  | "sellerCoinCashback"
  | "returnFee"
  | "sellerVoucher"
  | "platformSubsidy"
  | "totalCogs"
  | "gmv"
  | "expectedNetPayout"
  | "netPayout"
  | "payoutDiscrepancy";

export interface LedgerColumnDef {
  id: string;
  code: string;
  label: string;
  formula: string;
  kind: "text" | "quantity" | "currency";
  optionalZeroHide?: boolean;
  align?: "left" | "right" | "center";
  getValue: (o: ReconciledOrder) => number;
}

export function buildExpectedPayoutFormulaText(platform: Platform): string {
  return platform === "shopee"
    ? "[17] = [16] Tiền hàng + [14] Sàn trợ giá − [13] Voucher Shop − [11] Hoàn xu − ([4]+[5]+[6]+[7]+[8]) − [9] Thuế − [12] Phí hoàn + [10] Chênh PVC (Đơn hoàn không tính [16])."
    : "[17] = [16] Tiền hàng sau giảm giá Shop + [14] Sàn trợ giá − [11] Hoàn xu − ([4]+[5]+[6]+[7]+[8]) − [9] Thuế − [12] Phí hoàn + [10] Chênh PVC (Đơn hoàn không tính [16]).";
}

/**
 * Returns the 18 dynamic middle columns (`[2]`..`[19]`) rendered between
 * sticky `[1] Mã đơn hàng` and trailing `[20] Lợi nhuận`, `[21] Trạng thái sàn`.
 * Total columns = 1 + 18 + 2 = 21 (`[1]`..`[21]` continuously, zero gaps).
 */
export function buildLedgerMiddleColumns(platform: Platform): LedgerColumnDef[] {
  const expectedFormula = buildExpectedPayoutFormulaText(platform);

  return [
    {
      id: "settlementDate",
      code: LEDGER_COLUMN_CODES.settlementDate,
      label: "Ngày quyết toán",
      formula:
        "Ngày sàn giải ngân / quyết toán về ví (nếu file thiếu sẽ tự lấy ngày hoàn thành hoặc ngày đặt đơn). Rê chuột vào ngày để xem đủ 3 mốc thời gian.",
      kind: "text",
      align: "center",
      getValue: () => 0,
    },
    {
      id: "quantity",
      code: LEDGER_COLUMN_CODES.quantity,
      label: "SL",
      formula:
        "Số lượng sản phẩm trên dòng đơn hàng (dùng nhân với Giá vốn đơn vị ở Tab 2 để tính Giá vốn [15]). Dòng tổng phía dưới tính theo đơn hoàn thành.",
      kind: "quantity",
      align: "right",
      getValue: (o) => (o.orderStatus === "adjustment" ? 0 : o.quantity),
    },
    {
      id: "platformFeePayment",
      code: LEDGER_COLUMN_CODES.platformFeePayment,
      label: "Phí thanh toán",
      formula:
        "Phí giao dịch / thanh toán sàn thu trên tổng giá trị người mua trả.",
      kind: "currency",
      getValue: (o) => o.platformFeePayment,
    },
    {
      id: "platformFeeFixed",
      code: LEDGER_COLUMN_CODES.platformFeeFixed,
      label: "Phí cố định",
      formula:
        "Phí cố định / Hoa hồng nền tảng sàn thu theo ngành hàng.",
      kind: "currency",
      getValue: (o) => o.platformFeeFixed,
    },
    {
      id: "platformFeeService",
      code: LEDGER_COLUMN_CODES.platformFeeService,
      label: "Phí dịch vụ",
      formula:
        "Phí các gói dịch vụ đăng ký (Freeship Xtra, Voucher Xtra, SFP...).",
      kind: "currency",
      getValue: (o) => o.platformFeeService,
    },
    {
      id: "platformFeeInfra",
      code: LEDGER_COLUMN_CODES.platformFeeInfra,
      label: "Phí hạ tầng",
      formula:
        "Phí hạ tầng / Phí xử lý đơn hàng cố định trên mỗi đơn.",
      kind: "currency",
      optionalZeroHide: true,
      getValue: (o) => o.platformFeeInfra,
    },
    {
      id: "affiliateFee",
      code: LEDGER_COLUMN_CODES.affiliateFee,
      label: "Affiliate",
      formula:
        "Hoa hồng Tiếp thị liên kết (KOC / KOL / AMS) khấu trừ trên đơn.",
      kind: "currency",
      optionalZeroHide: true,
      getValue: (o) => o.affiliateFee,
    },
    {
      id: "taxWithheld",
      code: LEDGER_COLUMN_CODES.taxWithheld,
      label: "Tiền thuế",
      formula:
        "Thuế GTGT + TNCN (thường 1,5% với hàng hóa) sàn khấu trừ nộp thay theo Nghị định 117/2025/NĐ-CP.",
      kind: "currency",
      getValue: (o) => o.taxWithheld,
    },
    {
      id: "shippingDiff",
      code: LEDGER_COLUMN_CODES.shippingDiff,
      label: "Chênh PVC",
      formula:
        "Chênh lệch phí vận chuyển thực tế vs ước tính (Số âm = Shop bị trừ thêm tiền ship).",
      kind: "currency",
      optionalZeroHide: true,
      getValue: (o) => o.shippingDiff,
    },
    {
      id: "sellerCoinCashback",
      code: LEDGER_COLUMN_CODES.sellerCoinCashback,
      label: "Hoàn xu người bán",
      formula:
        "Chi phí chương trình Hoàn xu do Shop tự tài trợ cho người mua.",
      kind: "currency",
      optionalZeroHide: true,
      getValue: (o) => o.sellerCoinCashback,
    },
    {
      id: "returnFee",
      code: LEDGER_COLUMN_CODES.returnFee,
      label: "Phí hoàn hàng",
      formula:
        "Cước hoàn hàng / phí xử lý trả hàng tách riêng cột (nếu báo cáo sàn có).",
      kind: "currency",
      optionalZeroHide: true,
      getValue: (o) => o.returnFee,
    },
    {
      id: "sellerVoucher",
      code: LEDGER_COLUMN_CODES.sellerVoucher,
      label: "Voucher Shop",
      formula:
        "Mã giảm giá / Trợ giá do Shop tự phát hành.",
      kind: "currency",
      optionalZeroHide: true,
      getValue: (o) => o.sellerVoucher,
    },
    {
      id: "platformSubsidy",
      code: LEDGER_COLUMN_CODES.platformSubsidy,
      label: "Sàn trợ giá",
      formula:
        "Khoản trợ giá / hoàn bù từ sàn cộng thêm cho Shop (nếu có cột riêng).",
      kind: "currency",
      optionalZeroHide: true,
      getValue: (o) => o.platformSubsidy,
    },
    {
      id: "totalCogs",
      code: LEDGER_COLUMN_CODES.totalCogs,
      label: "Giá vốn",
      formula:
        "Giá vốn hàng bán = Giá vốn đơn vị SKU (nhập ở Tab 2) × [3] SL (Đơn hoàn / hủy = 0₫).",
      kind: "currency",
      getValue: (o) => o.totalCogs,
    },
    {
      id: "gmv",
      code: LEDGER_COLUMN_CODES.gmv,
      label: "Tiền hàng",
      formula:
        platform === "shopee"
          ? "Tổng giá trị sản phẩm / Doanh thu gộp (GMV) trước khi trừ phí sàn & Voucher Shop."
          : "Subtotal after seller discounts — Doanh thu sau khi đã trừ mã giảm giá của Shop.",
      kind: "currency",
      getValue: (o) => o.gmv,
    },
    {
      id: "expectedNetPayout",
      code: LEDGER_COLUMN_CODES.expectedNetPayout,
      label: "Tiền phải thu",
      formula: expectedFormula,
      kind: "currency",
      getValue: (o) => o.expectedNetPayout,
    },
    {
      id: "netPayout",
      code: LEDGER_COLUMN_CODES.netPayout,
      label: "Tiền sàn trả",
      formula:
        "Số tiền thực tế sàn đã giải ngân / cấn trừ vào Ví Người Bán trong file quyết toán.",
      kind: "currency",
      getValue: (o) => o.netPayout,
    },
    {
      id: "payoutDiscrepancy",
      code: LEDGER_COLUMN_CODES.payoutDiscrepancy,
      label: "Chênh lệch",
      formula:
        "[19] = [17] Tiền phải thu − [18] Tiền sàn trả. Dương (+) ≥ 1.000₫ là sàn trả THIẾU (tự gắn Cờ Đỏ); Âm (−) là sàn cộng thêm khoản ngoài bảng.",
      kind: "currency",
      getValue: (o) => o.payoutDiscrepancy,
    },
  ];
}

export const LEDGER_FIXED_EDGE_COLUMNS = {
  orderId: {
    id: "orderId",
    code: LEDGER_COLUMN_CODES.orderId,
    label: "Mã đơn hàng",
    formula:
      "Mã đơn hàng / chứng từ quyết toán từ sàn (kèm Mã SKU). Bấm vào mã đơn để mở phiếu bóc tách chi tiết.",
    kind: "text" as const,
    getValue: () => 0,
  },
  netProfit: {
    id: "netProfit",
    code: LEDGER_COLUMN_CODES.netProfit,
    label: "Lợi nhuận",
    formula:
      "[20] = [18] Tiền sàn trả − [15] Giá vốn (lợi nhuận theo từng đơn, chưa trừ chi phí Ads toàn kỳ). Dòng dưới là % Biên lợi nhuận = [20] ÷ [16] Tiền hàng.",
    kind: "currency" as const,
    getValue: (o: ReconciledOrder) => o.netProfit,
  },
  platformStatus: {
    id: "status",
    code: LEDGER_COLUMN_CODES.platformStatus,
    label: "Trạng thái sàn",
    formula:
      "Thẻ trên: Trạng thái đơn hàng (Thành công / Hoàn hàng / Đã hủy / Điều chỉnh). Thẻ dưới: Trạng thái quyết toán về ví sàn.",
    kind: "text" as const,
    getValue: () => 0,
  },
} as const;

export function getAllLedgerColumnCodes(platform: Platform = "shopee"): string[] {
  return [
    LEDGER_FIXED_EDGE_COLUMNS.orderId.code,
    ...buildLedgerMiddleColumns(platform).map((c) => c.code),
    LEDGER_FIXED_EDGE_COLUMNS.netProfit.code,
    LEDGER_FIXED_EDGE_COLUMNS.platformStatus.code,
  ];
}

export function formatLedgerDateCell(order: ReconciledOrder): {
  display: string;
  tooltip: string;
} {
  const display =
    order.settlementDate || order.completedDate || order.orderDate || "N/A";
  const parts: string[] = [];
  if (order.orderDate) parts.push(`Đặt: ${order.orderDate}`);
  if (order.completedDate) parts.push(`Hoàn thành: ${order.completedDate}`);
  if (order.settlementDate) parts.push(`Quyết toán: ${order.settlementDate}`);
  return {
    display,
    tooltip: parts.length > 0 ? parts.join(" • ") : "Không có mốc ngày trên file",
  };
}

export function getLedgerSettlementBadge(order: ReconciledOrder): {
  label: string;
  tone: "settled" | "closed";
} {
  if (order.settlementDate || order.orderStatus !== "cancelled") {
    return { label: "Đã thanh toán", tone: "settled" };
  }
  return { label: "Đã đóng", tone: "closed" };
}

export interface LedgerFooterTotals {
  colSums: Record<string, number>;
  completedUnits: number;
  returnedUnits: number;
  netProfit: number;
  gmv: number;
  returnedGmv: number;
  expectedPayout: number;
  netPayout: number;
  discrepancy: number;
  underpaidCount: number;
  underpaidAmount: number;
  profitMargin: number;
}

export function computeLedgerFooterTotals(
  orders: readonly ReconciledOrder[],
  middleColumns: readonly LedgerColumnDef[]
): LedgerFooterTotals {
  const colSums: Record<string, number> = {};
  for (const col of middleColumns) colSums[col.id] = 0;

  let completedUnits = 0;
  let returnedUnits = 0;
  let netProfit = 0;
  let gmv = 0;
  let returnedGmv = 0;
  let expectedPayout = 0;
  let netPayout = 0;
  let discrepancy = 0;
  let underpaidCount = 0;
  let underpaidAmount = 0;

  for (const o of orders) {
    const countedGmv = o.orderStatus === "completed" ? o.gmv : 0;
    const retGmv =
      o.orderStatus === "returned" || o.orderStatus === "cancelled" ? o.gmv : 0;
    const countedQty = o.orderStatus === "completed" ? o.quantity : 0;
    const retQty =
      o.orderStatus === "returned" || o.orderStatus === "cancelled"
        ? o.quantity
        : 0;

    for (const col of middleColumns) {
      if (col.id === "gmv") {
        colSums[col.id] += countedGmv;
      } else if (col.id === "quantity") {
        colSums[col.id] += countedQty;
      } else if (col.kind === "currency") {
        colSums[col.id] += col.getValue(o);
      }
    }

    completedUnits += countedQty;
    returnedUnits += retQty;
    netProfit += o.netProfit;
    gmv += countedGmv;
    returnedGmv += retGmv;
    expectedPayout += o.expectedNetPayout;
    netPayout += o.netPayout;
    discrepancy += o.payoutDiscrepancy;

    if (o.orderStatus === "completed" && o.gmv > 0 && o.payoutDiscrepancy >= 1000) {
      underpaidCount++;
      underpaidAmount += o.payoutDiscrepancy;
    }
  }

  return {
    colSums,
    completedUnits,
    returnedUnits,
    netProfit,
    gmv,
    returnedGmv,
    expectedPayout,
    netPayout,
    discrepancy,
    underpaidCount,
    underpaidAmount,
    profitMargin: gmv > 0 ? netProfit / gmv : 0,
  };
}
