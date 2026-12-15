import type { CanonicalField, OrderStatus } from "@/lib/reconcile/types";

export const SHOPEE_PREFERRED_SHEETS = [
  "doanh thu",
  "income",
  "chi tiet doanh thu",
  "orders",
  "don hang",
];

export const SHOPEE_COLUMN_ALIASES: Record<CanonicalField, string[]> = {
  orderId: ["ma don hang", "order id", "order sn", "ma don"],
  skuCode: [
    "sku phan loai hang",
    "ma sku",
    "sku san pham",
    "seller sku",
    "sku",
  ],
  productName: ["ten san pham", "product name", "san pham"],
  quantity: ["so luong", "quantity", "sl"],
  orderDate: ["ngay dat hang", "order creation date", "thoi gian tao don"],
  completedDate: [
    "thoi gian hoan thanh don hang",
    "ngay hoan thanh don hang",
    "thoi gian giao hang thanh cong",
    "ngay giao hang thanh cong",
    "ngay giao thanh cong",
    "order completed time",
    "delivered time",
    "completed time",
  ],
  settlementDate: [
    "ngay hoan thanh thanh toan",
    "ngay thanh toan",
    "ngay quyet toan",
    "payout completed date",
  ],
  orderStatus: [
    "loai giao dich",
    "trang thai don hang",
    "trang thai",
    "order status",
    "loai don",
  ],
  gmv: [
    "gia san pham",
    "tong gia tri don hang",
    "tong tien nguoi mua tra",
    "merchandise subtotal",
    "doanh thu gop",
    "gmv",
  ],
  sellerVoucher: [
    "ma giam gia cua shop",
    "voucher cua nguoi ban",
    "seller voucher",
    "tro gia cua shop",
  ],
  sellerCoinCashback: [
    "hoan xu nguoi ban",
    "hoan xu cua nguoi ban",
    "hoan xu shop",
    "seller coin cashback",
    "coin cashback",
  ],
  returnFee: [
    "phi hoan hang",
    "phi tra hang",
    "phi van chuyen hoan hang",
    "return fee",
    "reverse shipping fee",
  ],
  platformSubsidy: [
    "san tro gia",
    "tro gia tu shopee",
    "tro gia cua san",
    "shopee rebate",
    "platform subsidy",
    "voucher cua shopee",
  ],
  platformFeeFixed: [
    "phi co dinh",
    "commission fee",
    "phi hoa hong",
    "fixed fee",
  ],
  platformFeePayment: ["phi thanh toan", "transaction fee", "payment fee"],
  platformFeeService: [
    "phi dich vu",
    "service fee",
    "phi freeship xtra",
    "phi goi dich vu",
  ],
  platformFeeInfra: [
    "phi ha tang",
    "phi xu ly don hang",
    "infrastructure fee",
    "order processing fee",
  ],
  affiliateFee: [
    "phi hoa hong tiep thi lien ket",
    "hoa hong tiep thi lien ket",
    "phi affiliate",
    "ams commission fee",
    "affiliate",
  ],
  shippingDiff: [
    "chenh lech phi van chuyen",
    "phi van chuyen thuc te",
    "phi van chuyen tra hang",
    "shipping fee difference",
    "phi van chuyen nguoi ban chiu",
  ],
  taxWithheld: [
    "thue san khau tru",
    "thue gtgt va tncn",
    "thue khau tru",
    "withholding tax",
    "thue gtgt",
  ],
  netPayout: [
    "tong so tien da thanh toan",
    "tong tien da thanh toan",
    "tong so tien thanh toan",
    "thuc nhan ve vi",
    "total released amount",
    "net payout",
  ],
};

export function normalizeShopeeStatus(raw: string): OrderStatus {
  const v = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();

  if (
    v.includes("dieu chinh") ||
    v.includes("adjust") ||
    v.includes("den bu") ||
    v.includes("phat") ||
    v.includes("boi thuong") ||
    v.includes("compensation") ||
    v.includes("deduction")
  ) {
    return "adjustment";
  }
  if (
    v.includes("tra hang") ||
    v.includes("hoan tien") ||
    v.includes("hoan hang") ||
    v.includes("return") ||
    v.includes("refund")
  ) {
    return "returned";
  }
  if (v.includes("huy") || v.includes("cancel")) {
    return "cancelled";
  }
  return "completed";
}
