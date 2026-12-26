import type { Locale } from "@/lib/i18n/types";
import { formatVnd } from "@/lib/reconcile/engine";
import type {
  FlagCode,
  Platform,
  ReconciledOrder,
  UnsettledOrderItem,
} from "@/lib/reconcile/types";

export interface TicketTemplate {
  title: string;
  body: string;
  orderCount: number;
  totalClaimAmount: number;
}

export function generateClaimTicket(
  platform: Platform,
  orders: ReconciledOrder[],
  filterCode?: FlagCode,
  locale: Locale = "vi"
): TicketTemplate {
  const isEn = locale === "en";
  const platformName = platform === "shopee" ? "Shopee" : "TikTok Shop";

  const claimableCodes: FlagCode[] = filterCode
    ? [filterCode]
    : [
        "PAYOUT_MISMATCH",
        "RETURN_FEE_LEAK",
        "SHIPPING_OVERCHARGE",
        "NEGATIVE_PAYOUT",
      ];

  const matched = orders.filter((o) =>
    o.flags.some((f) => claimableCodes.includes(f.code))
  );

  const totalClaimAmount = matched.reduce(
    (sum, o) => sum + o.estimatedLeakAmount,
    0
  );

  const issueLabelMapVi: Record<FlagCode, string> = {
    PAYOUT_MISMATCH:
      "kiểm tra và thanh toán bổ sung khoản chênh lệch tiền quyết toán bị trả thiếu",
    RETURN_FEE_LEAK: "hoàn lại phí sàn / cước vận chuyển cho đơn Trả hàng - Hoàn tiền",
    SHIPPING_OVERCHARGE: "kiểm tra và hoàn lại chênh lệch cước vận chuyển",
    NEGATIVE_PAYOUT: "kiểm tra các đơn hàng bị quyết toán âm tiền về ví",
    HIGH_FEE_RATIO: "kiểm tra tỷ lệ phí sàn bất thường",
    NEGATIVE_PROFIT: "kiểm tra chi phí quyết toán đơn hàng",
    MISSING_COGS: "kiểm tra giá vốn",
  };

  const issueLabelMapEn: Record<FlagCode, string> = {
    PAYOUT_MISMATCH: "review and reimburse underpaid settlement payout discrepancies",
    RETURN_FEE_LEAK: "refund platform fees / return shipping charged on returned orders",
    SHIPPING_OVERCHARGE: "review and refund shipping fee overcharges",
    NEGATIVE_PAYOUT: "review orders settled with negative wallet payouts",
    HIGH_FEE_RATIO: "review unusually high platform fee ratios",
    NEGATIVE_PROFIT: "review order settlement fee deductions",
    MISSING_COGS: "review cost of goods",
  };

  const mainIssue = isEn
    ? filterCode
      ? issueLabelMapEn[filterCode]
      : "review and refund abnormal platform fee / shipping fee deductions"
    : filterCode
      ? issueLabelMapVi[filterCode]
      : "kiểm tra và hoàn lại phí sàn / chênh lệch cước vận chuyển bất thường";

  const title = isEn
    ? `[Reconciliation Request] Request ${platformName} to ${mainIssue} (${matched.length} orders)`
    : `[Yêu cầu đối soát] Đề nghị ${platformName} ${mainIssue} (${matched.length} đơn hàng)`;

  const orderLines = matched
    .slice(0, 30)
    .map((o, idx) => {
      const reasons = o.flags
        .filter((f) => claimableCodes.includes(f.code))
        .map((f) => f.title)
        .join("; ");
      return isEn
        ? `${idx + 1}. Order ID: ${o.orderId} | Settlement Date: ${o.settlementDate || o.orderDate || "N/A"} | Net Payout: ${formatVnd(o.netPayout, locale)} | Issue: ${reasons} (Est. Discrepancy: ${formatVnd(o.estimatedLeakAmount, locale)})`
        : `${idx + 1}. Mã đơn: ${o.orderId} | Ngày quyết toán: ${o.settlementDate || o.orderDate || "N/A"} | Thực nhận: ${formatVnd(o.netPayout, locale)} | Vấn đề: ${reasons} (Ước tính lệch: ${formatVnd(o.estimatedLeakAmount, locale)})`;
    })
    .join("\n");

  const truncatedNote =
    matched.length > 30
      ? isEn
        ? `\n... and ${matched.length - 30} more orders (full details in the attached Excel file).`
        : `\n... và ${matched.length - 30} đơn hàng khác (chi tiết đầy đủ trong file Excel đính kèm).`
      : "";

  const body = isEn
    ? `Dear ${platformName} Seller Support Team,

During our recent settlement reconciliation, we identified ${matched.length} orders with fee/deduction discrepancies totaling an estimated ${formatVnd(totalClaimAmount, locale)}.

Affected orders:
${orderLines}${truncatedNote}

We kindly request ${platformName} to review the settlement statements for the orders listed above and refund any overcharged fees/shipping discrepancies to our Seller Wallet per platform policy.

A detailed Excel breakdown is attached for your reference.
Thank you for your support!`
    : `Kính gửi Bộ phận Hỗ trợ Nhà Bán Hàng ${platformName},

Trong quá trình đối soát báo cáo quyết toán kỳ vừa qua, Shop phát hiện có ${matched.length} đơn hàng bị chênh lệch phí / cấn trừ chưa chính xác với tổng số tiền cần rà soát ước tính là ${formatVnd(totalClaimAmount, locale)}.

Cụ thể danh sách đơn hàng như sau:
${orderLines}${truncatedNote}

Kính đề nghị ${platformName} kiểm tra lại chứng từ quyết toán cho các mã đơn trên và tiến hành hoàn lại khoản phí/cước chênh lệch về Ví Người Bán theo đúng chính sách.

Shop xin đính kèm file Excel bảng kê chi tiết để bộ phận hỗ trợ thuận tiện tra cứu.
Trân trọng cảm ơn!`;

  return {
    title,
    body,
    orderCount: matched.length,
    totalClaimAmount,
  };
}

/**
 * Generates a dedicated claim ticket for delivered orders held unsettled beyond 15 days.
 */
export function generateOverdueUnsettledTicket(
  platform: Platform,
  overdueOrders: UnsettledOrderItem[],
  locale: Locale = "vi"
): TicketTemplate {
  const isEn = locale === "en";
  const platformName = platform === "shopee" ? "Shopee" : "TikTok Shop";
  const totalClaimAmount = overdueOrders.reduce(
    (s, o) => s + o.estimatedAmount,
    0
  );

  const title = isEn
    ? `[Payout Release Request] ${overdueOrders.length} delivered orders held unsettled for >15 days`
    : `[Yêu cầu giải ngân] ${overdueOrders.length} đơn hàng đã giao thành công quá 15 ngày nhưng chưa được quyết toán về ví`;

  const lines = overdueOrders
    .slice(0, 30)
    .map((o, idx) =>
      isEn
        ? `${idx + 1}. Order ID: ${o.orderId} | Status: ${o.orderStatus} | Delivered Date: ${o.deliveredDate || o.orderDate || "N/A"} (Overdue ${o.daysSinceDelivered}d) | Order Value: ${formatVnd(o.estimatedAmount, locale)}`
        : `${idx + 1}. Mã đơn: ${o.orderId} | Trạng thái: ${o.orderStatus} | Ngày giao/hoàn thành: ${o.deliveredDate || o.orderDate || "N/A"} (Quá hạn ${o.daysSinceDelivered} ngày) | Giá trị đơn: ${formatVnd(o.estimatedAmount, locale)}`
    )
    .join("\n");

  const body = isEn
    ? `Dear ${platformName} Seller Support Team,

By cross-checking our Order Report against our Settlement Report, we identified ${overdueOrders.length} delivered orders that have passed the standard settlement window (>15 days) totaling ${formatVnd(totalClaimAmount, locale)} without payout to our Seller Wallet:

${lines}

We kindly request ${platformName} to investigate the settlement status of these orders and release the held payouts to our Seller Wallet as soon as possible.

Thank you for your assistance!`
    : `Kính gửi Bộ phận Hỗ trợ Nhà Bán Hàng ${platformName},

Qua đối chiếu chéo Báo cáo Đơn hàng và Báo cáo Quyết toán, Shop phát hiện có ${overdueOrders.length} đơn hàng đã giao thành công quá thời hạn đối soát tiêu chuẩn (>15 ngày) với tổng giá trị ${formatVnd(totalClaimAmount, locale)} nhưng hiện vẫn chưa được giải ngân về Ví Người Bán:

${lines}

Kính đề nghị ${platformName} kiểm tra tình trạng đối soát của các mã đơn trên và tiến hành giải ngân doanh thu về Ví Người Bán cho Shop trong thời gian sớm nhất.

Trân trọng cảm ơn!`;

  return {
    title,
    body,
    orderCount: overdueOrders.length,
    totalClaimAmount,
  };
}

/**
 * Generates a custom batch claim ticket for any exact set of orders ticked in the Accountant Ledger table.
 */
export function generateSelectedOrdersClaimTicket(
  platform: Platform,
  selectedOrders: ReconciledOrder[],
  locale: Locale = "vi"
): TicketTemplate {
  const isEn = locale === "en";
  const platformName = platform === "shopee" ? "Shopee" : "TikTok Shop";

  const totalClaimAmount = selectedOrders.reduce(
    (sum, o) =>
      sum + Math.max(o.estimatedLeakAmount, Math.max(0, o.payoutDiscrepancy)),
    0
  );

  const title = isEn
    ? `[Detailed Reconciliation Request] Request ${platformName} to audit settlements for ${selectedOrders.length} selected orders`
    : `[Yêu cầu đối soát chi tiết] Đề nghị ${platformName} rà soát quyết toán cho ${selectedOrders.length} đơn hàng đã chọn`;

  const lines = selectedOrders
    .slice(0, 40)
    .map((o, idx) => {
      const reasons = o.flags
        .filter((f) => f.code !== "MISSING_COGS")
        .map((f) => f.title)
        .join("; ");
      if (isEn) {
        const discrepancyText =
          o.payoutDiscrepancy !== 0
            ? ` | Expected: ${formatVnd(o.expectedNetPayout, locale)} vs Settled: ${formatVnd(o.netPayout, locale)} (Diff: ${formatVnd(o.payoutDiscrepancy, locale)})`
            : ` | Settled: ${formatVnd(o.netPayout, locale)}`;
        const reasonText = reasons
          ? ` | Note: ${reasons}`
          : " | Note: Please review order deduction breakdown";
        return `${idx + 1}. Order ID: ${o.orderId} | Settled: ${o.settlementDate || o.orderDate || "N/A"}${discrepancyText}${reasonText}`;
      }
      const discrepancyText =
        o.payoutDiscrepancy !== 0
          ? ` | Phải thu: ${formatVnd(o.expectedNetPayout, locale)} vs Sàn trả: ${formatVnd(o.netPayout, locale)} (Chênh lệch: ${formatVnd(o.payoutDiscrepancy, locale)})`
          : ` | Tiền sàn trả: ${formatVnd(o.netPayout, locale)}`;
      const reasonText = reasons
        ? ` | Ghi chú: ${reasons}`
        : " | Ghi chú: Đề nghị kiểm tra lại bảng kê khấu trừ đơn hàng";
      return `${idx + 1}. Mã đơn: ${o.orderId} | Ngày QT: ${o.settlementDate || o.orderDate || "N/A"}${discrepancyText}${reasonText}`;
    })
    .join("\n");

  const truncatedNote =
    selectedOrders.length > 40
      ? isEn
        ? `\n... and ${selectedOrders.length - 40} more orders (full details in the attached Excel file).`
        : `\n... và ${selectedOrders.length - 40} đơn hàng khác (chi tiết đầy đủ trong file Excel đính kèm).`
      : "";

  const claimAmountSentence =
    totalClaimAmount > 0
      ? isEn
        ? ` with an estimated discrepancy / potential loss of ${formatVnd(totalClaimAmount, locale)}`
        : ` với tổng số tiền chênh lệch / nghi ngờ thất thoát ước tính là ${formatVnd(totalClaimAmount, locale)}`
      : "";

  const body = isEn
    ? `Dear ${platformName} Seller Support Team,

After auditing our recent settlement ledger, we would like to request a detailed deduction and payout review for ${selectedOrders.length} selected orders${claimAmountSentence}:

${lines}${truncatedNote}

We kindly ask ${platformName} to verify the settlement statements for each order above, clarify all applied deductions, and reimburse any discrepancies to our Seller Wallet.

A detailed Excel sheet for these orders is attached for faster processing.
Thank you!`
    : `Kính gửi Bộ phận Hỗ trợ Nhà Bán Hàng ${platformName},

Qua kiểm tra Bảng Chi Tiết Kế Toán quyết toán kỳ vừa qua, Shop xin gửi danh sách ${selectedOrders.length} đơn hàng cần rà soát lại số liệu khấu trừ & thanh toán${claimAmountSentence}:

${lines}${truncatedNote}

Kính đề nghị ${platformName} đối chiếu chứng từ quyết toán của từng mã đơn nêu trên, giải thích rõ các khoản khấu trừ phát sinh và hoàn trả phần chênh lệch (nếu có) về Ví Người Bán cho Shop.

Shop xin đính kèm file Excel bảng kê chi tiết các đơn hàng trên để hỗ trợ kiểm tra nhanh.
Trân trọng cảm ơn!`;

  return {
    title,
    body,
    orderCount: selectedOrders.length,
    totalClaimAmount,
  };
}
