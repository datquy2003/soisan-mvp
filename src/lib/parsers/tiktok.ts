import type { CanonicalField, OrderStatus } from "@/lib/reconcile/types";

export const TIKTOK_PREFERRED_SHEETS = [
  "order details",
  "settlement",
  "chi tiet don hang",
  "quyet toan",
  "orders",
];

export const TIKTOK_COLUMN_ALIASES: Record<CanonicalField, string[]> = {
  orderId: [
    "order/adjustment id",
    "order id",
    "ma don hang",
    "id don hang",
    "order/adjustment",
  ],
  skuCode: ["seller sku", "sku id", "ma sku", "sku"],
  productName: ["product name", "ten san pham", "sku name"],
  quantity: ["quantity", "so luong"],
  orderDate: ["order created time", "created time", "ngay tao don"],
  completedDate: [
    "delivered time",
    "order completed time",
    "completed time",
    "delivery time",
    "thoi gian hoan thanh don hang",
    "ngay hoan thanh don hang",
  ],
  settlementDate: [
    "order settled time",
    "statement date",
    "settled time",
    "ngay quyet toan",
  ],
  orderStatus: ["type", "loai giao dich", "order status", "trang thai"],
  gmv: [
    "subtotal after seller discounts",
    "subtotal before discounts",
    "gross sales",
    "tong gia tri don hang",
    "gia san pham",
  ],
  sellerVoucher: [
    "seller discounts",
    "seller voucher",
    "giam gia cua nguoi ban",
    "voucher shop",
  ],
  sellerCoinCashback: [
    "hoan xu nguoi ban",
    "seller coin cashback",
    "coin cashback",
  ],
  returnFee: [
    "phi hoan hang",
    "return fee",
    "customer paid return shipping fee",
    "phi tra hang",
  ],
  platformSubsidy: [
    "san tro gia",
    "platform discounts",
    "platform discount",
    "tiktok shop subsidy",
    "platform subsidy",
    "tro gia tu san",
  ],
  platformFeeFixed: [
    "tiktok shop commission fee",
    "platform commission fee",
    "commission fee",
    "phi hoa hong nen tang",
  ],
  platformFeePayment: ["transaction fee", "phi giao dich", "phi thanh toan"],
  platformFeeService: [
    "sfp service fee",
    "shipping fee program service fee",
    "voucher xtra service fee",
    "service fee",
    "phi dich vu",
  ],
  platformFeeInfra: [
    "order processing fee",
    "phi xu ly don hang",
    "phi ha tang",
  ],
  affiliateFee: [
    "affiliate commission",
    "affiliate partner commission",
    "affiliate shop ads commission",
    "hoa hong tiep thi lien ket",
    "hoa hong affiliate",
  ],
  shippingDiff: [
    "shipping fee difference",
    "actual shipping fee",
    "seller shipping fee",
    "return shipping fee",
    "chenh lech phi van chuyen",
    "phi van chuyen nguoi ban chiu",
    "phi van chuyen tra hang",
    "phi van chuyen hoan",
  ],
  taxWithheld: [
    "tax withheld",
    "vat and pit withheld",
    "thue khau tru",
    "thue san nop thay",
    "withholding tax",
  ],
  netPayout: [
    "total settlement amount",
    "settlement amount",
    "tong so tien quyet toan",
    "thuc nhan",
  ],
};

export function normalizeTikTokStatus(raw: string): OrderStatus {
  const v = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();

  if (
    v.includes("adjust") ||
    v.includes("dieu chinh") ||
    v.includes("deduction") ||
    v.includes("compensation") ||
    v.includes("den bu") ||
    v.includes("boi thuong") ||
    v.includes("phat")
  ) {
    return "adjustment";
  }
  if (
    v.includes("hoan thanh") ||
    v.includes("da giao") ||
    v === "completed" ||
    v === "order"
  ) {
    return "completed";
  }
  if (
    v.includes("refund") ||
    v.includes("return") ||
    v.includes("hoan tien") ||
    v.includes("hoan hang") ||
    v.includes("hoan tra") ||
    v.includes("tra hang")
  ) {
    return "returned";
  }
  if (v.includes("cancel") || v.includes("huy")) {
    return "cancelled";
  }
  return "completed";
}
