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
  filterCode?: FlagCode
): TicketTemplate {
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

  const issueLabelMap: Record<FlagCode, string> = {
    PAYOUT_MISMATCH:
      "kiểm tra và thanh toán bổ sung khoản chênh lệch tiền quyết toán bị trả thiếu",
    RETURN_FEE_LEAK: "hoàn lại phí sàn / cước vận chuyển cho đơn Trả hàng - Hoàn tiền",
    SHIPPING_OVERCHARGE: "kiểm tra và hoàn lại chênh lệch cước vận chuyển",
    NEGATIVE_PAYOUT: "kiểm tra các đơn hàng bị quyết toán âm tiền về ví",
    HIGH_FEE_RATIO: "kiểm tra tỷ lệ phí sàn bất thường",
    NEGATIVE_PROFIT: "kiểm tra chi phí quyết toán đơn hàng",
    MISSING_COGS: "kiểm tra giá vốn",
  };

  const mainIssue = filterCode
    ? issueLabelMap[filterCode]
    : "kiểm tra và hoàn lại phí sàn / chênh lệch cước vận chuyển bất thường";

  const title = `[Yêu cầu đối soát] Đề nghị ${platformName} ${mainIssue} (${matched.length} đơn hàng)`;

  const orderLines = matched
    .slice(0, 30)
    .map((o, idx) => {
      const reasons = o.flags
        .filter((f) => claimableCodes.includes(f.code))
        .map((f) => f.title)
        .join("; ");
      return `${idx + 1}. Mã đơn: ${o.orderId} | Ngày quyết toán: ${o.settlementDate || o.orderDate || "N/A"} | Thực nhận: ${formatVnd(o.netPayout)} | Vấn đề: ${reasons} (Ước tính lệch: ${formatVnd(o.estimatedLeakAmount)})`;
    })
    .join("\n");

  const truncatedNote =
    matched.length > 30
      ? `\n... và ${matched.length - 30} đơn hàng khác (chi tiết đầy đủ trong file Excel đính kèm).`
      : "";

  const body = `Kính gửi Bộ phận Hỗ trợ Nhà Bán Hàng ${platformName},

Trong quá trình đối soát báo cáo quyết toán kỳ vừa qua, Shop phát hiện có ${matched.length} đơn hàng bị chênh lệch phí / cấn trừ chưa chính xác với tổng số tiền cần rà soát ước tính là ${formatVnd(totalClaimAmount)}.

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
  overdueOrders: UnsettledOrderItem[]
): TicketTemplate {
  const platformName = platform === "shopee" ? "Shopee" : "TikTok Shop";
  const totalClaimAmount = overdueOrders.reduce(
    (s, o) => s + o.estimatedAmount,
    0
  );

  const title = `[Yêu cầu giải ngân] ${overdueOrders.length} đơn hàng đã giao thành công quá 15 ngày nhưng chưa được quyết toán về ví`;

  const lines = overdueOrders
    .slice(0, 30)
    .map(
      (o, idx) =>
        `${idx + 1}. Mã đơn: ${o.orderId} | Trạng thái: ${o.orderStatus} | Ngày giao/hoàn thành: ${o.deliveredDate || o.orderDate || "N/A"} (Quá hạn ${o.daysSinceDelivered} ngày) | Giá trị đơn: ${formatVnd(o.estimatedAmount)}`
    )
    .join("\n");

  const body = `Kính gửi Bộ phận Hỗ trợ Nhà Bán Hàng ${platformName},

Qua đối chiếu chéo Báo cáo Đơn hàng và Báo cáo Quyết toán, Shop phát hiện có ${overdueOrders.length} đơn hàng đã giao thành công quá thời hạn đối soát tiêu chuẩn (>15 ngày) với tổng giá trị ${formatVnd(totalClaimAmount)} nhưng hiện vẫn chưa được giải ngân về Ví Người Bán:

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
  selectedOrders: ReconciledOrder[]
): TicketTemplate {
  const platformName = platform === "shopee" ? "Shopee" : "TikTok Shop";

  const totalClaimAmount = selectedOrders.reduce(
    (sum, o) =>
      sum + Math.max(o.estimatedLeakAmount, Math.max(0, o.payoutDiscrepancy)),
    0
  );

  const title = `[Yêu cầu đối soát chi tiết] Đề nghị ${platformName} rà soát quyết toán cho ${selectedOrders.length} đơn hàng đã chọn`;

  const lines = selectedOrders
    .slice(0, 40)
    .map((o, idx) => {
      const reasons = o.flags
        .filter((f) => f.code !== "MISSING_COGS")
        .map((f) => f.title)
        .join("; ");
      const discrepancyText =
        o.payoutDiscrepancy !== 0
          ? ` | Phải thu: ${formatVnd(o.expectedNetPayout)} vs Sàn trả: ${formatVnd(o.netPayout)} (Chênh lệch: ${formatVnd(o.payoutDiscrepancy)})`
          : ` | Tiền sàn trả: ${formatVnd(o.netPayout)}`;
      const reasonText = reasons
        ? ` | Ghi chú: ${reasons}`
        : " | Ghi chú: Đề nghị kiểm tra lại bảng kê khấu trừ đơn hàng";
      return `${idx + 1}. Mã đơn: ${o.orderId} | Ngày QT: ${o.settlementDate || o.orderDate || "N/A"}${discrepancyText}${reasonText}`;
    })
    .join("\n");

  const truncatedNote =
    selectedOrders.length > 40
      ? `\n... và ${selectedOrders.length - 40} đơn hàng khác (chi tiết đầy đủ trong file Excel đính kèm).`
      : "";

  const claimAmountSentence =
    totalClaimAmount > 0
      ? ` với tổng số tiền chênh lệch / nghi ngờ thất thoát ước tính là ${formatVnd(totalClaimAmount)}`
      : "";

  const body = `Kính gửi Bộ phận Hỗ trợ Nhà Bán Hàng ${platformName},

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
