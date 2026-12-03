import type { PaidPlanCode, PlanTier } from "@/lib/db/types";

export interface PlanDefinition {
  code: PlanTier;
  rank: number;
  name: string;
  priceVnd: number;
  monthlyOrderLimit: number;
  maxShops: number;
  maxSavedSessions: number;
  canSaveShopSkuCogs: boolean;
  canTrackTicketStatus: boolean;
  canExportAccountantExcel: boolean;
  canConsolidatedExport: boolean;
  canWhiteLabelExport: boolean;
  tagline: string;
  features: string[];
  highlighted?: boolean;
}

export const PLANS: Record<PlanTier, PlanDefinition> = {
  free: {
    code: "free",
    rank: 0,
    name: "Miễn phí (Free)",
    priceVnd: 0,
    monthlyOrderLimit: 100,
    maxShops: 1,
    maxSavedSessions: 2,
    canSaveShopSkuCogs: false,
    canTrackTicketStatus: false,
    canExportAccountantExcel: false,
    canConsolidatedExport: false,
    canWhiteLabelExport: false,
    tagline: "Trải nghiệm soi lỗi nhanh cho shop mới bắt đầu",
    features: [
      "Đối soát tối đa 100 đơn/lần",
      "Quản lý 1 gian hàng & lưu tối đa 2 kỳ lịch sử",
      "Đầy đủ 6 luật gắn Cờ Đỏ thất thoát",
      "Copy mẫu Ticket khiếu nại 1 chạm",
    ],
  },
  pro: {
    code: "pro",
    rank: 1,
    name: "Chủ Shop (Pro)",
    priceVnd: 5000,
    monthlyOrderLimit: 999999,
    maxShops: 3,
    maxSavedSessions: 999999,
    canSaveShopSkuCogs: true,
    canTrackTicketStatus: true,
    canExportAccountantExcel: true,
    canConsolidatedExport: false,
    canWhiteLabelExport: false,
    tagline: "Dành cho chủ shop Shopee & TikTok Shop bán đều hàng tháng",
    highlighted: true,
    features: [
      "Không giới hạn số đơn & số kỳ lưu lịch sử Cloud",
      "Quản lý tối đa 3 gian hàng độc lập (Shopee + TikTok)",
      "Lưu riêng Bảng giá vốn SKU cho từng gian hàng",
      "Theo dõi tiến độ Ticket hoàn tiền (Đã gửi / Đã hoàn)",
      "Xuất file Excel 4 Sheet chuẩn gửi Kế toán",
    ],
  },
  agency: {
    code: "agency",
    rank: 2,
    name: "Kế toán / Agency",
    priceVnd: 10000,
    monthlyOrderLimit: 999999,
    maxShops: 15,
    maxSavedSessions: 999999,
    canSaveShopSkuCogs: true,
    canTrackTicketStatus: true,
    canExportAccountantExcel: true,
    canConsolidatedExport: true,
    canWhiteLabelExport: true,
    tagline: "Dành cho kế toán dịch vụ TMĐT & đội vận hành nhiều gian hàng",
    features: [
      "Toàn bộ tính năng gói Pro không giới hạn đơn",
      "Quản lý tối đa 15 gian hàng độc lập cho nhiều khách",
      "Độc quyền: Xuất Báo cáo Excel Gộp toàn bộ gian hàng (3 Sheet)",
      "Độc quyền: White-label in tên công ty/kế toán lên file Excel gửi khách",
    ],
  },
};

export function canAccessPlanFeature(
  planTier: PlanTier | undefined | null,
  role: "user" | "superadmin" | undefined | null,
  feature:
    | "canSaveShopSkuCogs"
    | "canTrackTicketStatus"
    | "canExportAccountantExcel"
    | "canConsolidatedExport"
    | "canWhiteLabelExport"
): boolean {
  if (role === "superadmin") return true;
  const tier = planTier ?? "free";
  return PLANS[tier][feature];
}

export function shouldUpgradePlanTier(
  currentTier: PlanTier | undefined | null,
  incomingTier: PaidPlanCode
): boolean {
  const curRank = PLANS[currentTier ?? "free"].rank;
  const nextRank = PLANS[incomingTier].rank;
  return nextRank >= curRank;
}

/**
 * Generates a unique, bank-transfer-safe reference string (alphanumeric uppercase).
 * Example: SOISANPRO7K9M2A
 */
export function generatePaymentRef(planCode: PaidPlanCode): string {
  const prefix = planCode === "agency" ? "SOISANAG" : "SOISANPRO";
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}${suffix}`;
}

/**
 * Extracts our payment reference code from bank transfer content (SePay / PayOS).
 * Handles noisy bank strings like "MBVCB.12345.SOISANPRO7K9M2A.CT tu ..."
 */
export function extractPaymentRefFromTransferContent(
  content: string
): string | null {
  if (!content) return null;
  const upper = content.toUpperCase();
  const match = upper.match(/SOISAN(?:PRO|AG)[A-Z0-9]{6}/);
  return match ? match[0] : null;
}

export interface VietQrConfig {
  bankCode: string;
  accountNo: string;
  accountName: string;
}

export function getVietQrConfig(): VietQrConfig {
  return {
    bankCode: process.env.NEXT_PUBLIC_VIETQR_BANK_CODE || "MB",
    accountNo: process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NO || "0123456789",
    accountName: process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NAME || "SOISAN VN",
  };
}

export function buildVietQrImageUrl(params: {
  amountVnd: number;
  paymentRef: string;
  config?: VietQrConfig;
}): string {
  const cfg = params.config ?? getVietQrConfig();
  const qs = new URLSearchParams({
    amount: String(Math.round(params.amountVnd)),
    addInfo: params.paymentRef,
    accountName: cfg.accountName,
  });
  return `https://img.vietqr.io/image/${encodeURIComponent(cfg.bankCode)}-${encodeURIComponent(cfg.accountNo)}-compact2.png?${qs.toString()}`;
}

/**
 * Verifies SePay Authorization header (`Apikey <secret>` or `Bearer <secret>`).
 */
export function verifySepayAuthHeader(
  authHeader: string | null,
  expectedSecret: string | undefined
): boolean {
  if (!authHeader || !expectedSecret) return false;
  const trimmed = authHeader.trim();
  const token = trimmed.replace(/^(Apikey|Bearer)\s+/i, "").trim();
  if (!token || token.length !== expectedSecret.length) return false;

  // Constant-time string comparison
  let diff = 0;
  for (let i = 0; i < token.length; i++) {
    diff |= token.charCodeAt(i) ^ expectedSecret.charCodeAt(i);
  }
  return diff === 0;
}
