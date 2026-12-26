import type { Locale } from "@/lib/i18n/types";
import type {
  ColumnMapping,
  OrderFlag,
  Platform,
} from "@/lib/reconcile/types";

import type {
  SupportReportCategory,
  SupportReportStatus,
} from "@/lib/profile/validation";

export type PlanTier = "free" | "pro" | "agency";
export type PaidPlanCode = "pro" | "agency";
export type BillingCycleMonths = 1 | 3 | 6 | 12;
export type UserRole = "user" | "superadmin";
export type TicketStatus = "open" | "submitted" | "refunded" | "ignored";

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  phone: string;
  shopeeUrl: string;
  tiktokUrl: string;
  role: UserRole;
  isBanned: boolean;
  planTier: PlanTier;
  monthlyOrderLimit: number;
  agencyBrandName: string;
  planStartedAt: string | null;
  planExpiresAt: string | null;
  hasUsedFirstMonthPromo: boolean;
  /** True if the user has an email/password credential; false for Google-only accounts */
  hasPassword?: boolean;
  createdAt: string;
}

export interface SupportReportRecord {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  userPhone: string;
  userShopeeUrl?: string;
  userTiktokUrl?: string;
  /** Plan tier snapshot at the time the report was submitted */
  planTier: PlanTier;
  /** Live effective plan tier of the user's account right now (enriched on Admin GET) */
  currentPlanTier?: PlanTier;
  category: SupportReportCategory;
  title: string;
  description: string;
  pagePath: string;
  status: SupportReportStatus;
  adminReply: string | null;
  repliedAt: string | null;
  adminSeenAt?: string | null;
  userSeenReplyAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShopRecord {
  id: string;
  userId: string;
  name: string;
  platform: Platform;
  customColumnMap: Partial<ColumnMapping>;
  createdAt: string;
}

export interface AuditSessionRecord {
  id: string;
  shopId: string | null;
  shopName?: string;
  userId: string;
  platform: Platform;
  fileName: string;
  periodStart: string | null;
  periodEnd: string | null;
  totalOrders: number;
  completedOrders: number;
  returnedOrders: number;
  totalGmv: number;
  totalSellerVoucher: number;
  totalFees: number;
  totalAffiliateFee: number;
  totalShippingLoss: number;
  totalTaxWithheld: number;
  totalNetPayout: number;
  totalCogs: number;
  adSpend: number;
  totalNetProfit: number;
  flaggedOrdersCount: number;
  potentialLeakAmount: number;
  createdAt: string;
}

export interface SavedOrderRecord {
  id: string;
  sessionId: string;
  orderId: string;
  skuCode: string;
  productName: string;
  quantity: number;
  orderStatus: "completed" | "returned" | "cancelled" | "adjustment";
  rawStatus: string;
  orderDate: string;
  completedDate?: string;
  settlementDate: string;
  gmv: number;
  sellerVoucher: number;
  sellerCoinCashback?: number;
  returnFee?: number;
  platformSubsidy?: number;
  platformFeeFixed: number;
  platformFeePayment: number;
  platformFeeService: number;
  platformFeeInfra: number;
  totalPlatformFees: number;
  affiliateFee: number;
  shippingDiff: number;
  taxWithheld: number;
  netPayout: number;
  cogs: number;
  netProfit: number;
  flags: OrderFlag[];
  estimatedLeakAmount: number;
  ticketStatus: TicketStatus;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  planCode: PaidPlanCode;
  billingMonths: BillingCycleMonths;
  originalAmountVnd: number;
  discountPct: number;
  proratedCreditVnd?: number;
  isFirstMonthPromo: boolean;
  status: "pending" | "active" | "expired" | "cancelled";
  amountVnd: number;
  paymentRef: string;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
}

export const TICKET_STATUS_META: Record<
  TicketStatus,
  { label: string; badgeClass: string }
> = {
  open: {
    label: "Chưa gửi Ticket",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  submitted: {
    label: "Đã gửi sàn",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  refunded: {
    label: "Đã được hoàn tiền",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  ignored: {
    label: "Bỏ qua",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

const TICKET_STATUS_LABELS_EN: Record<TicketStatus, string> = {
  open: "Not Submitted",
  submitted: "Submitted",
  refunded: "Refunded",
  ignored: "Ignored",
};

export function getTicketStatusLabel(
  status: TicketStatus,
  locale: Locale = "vi"
): string {
  return locale === "en"
    ? TICKET_STATUS_LABELS_EN[status]
    : TICKET_STATUS_META[status].label;
}
