import type { PlanTier, ShopRecord } from "@/lib/db/types";
import { PLANS } from "@/lib/payments/vietqr";
import type { Platform } from "@/lib/reconcile/types";

export const SHOPS_PAGE_SIZE = 6;
export const HISTORY_SHOP_CHIP_LIMIT = 5;
export const MAX_SHOP_NAME_LENGTH = 80;
export type ShopPlatformFilter = "all" | Platform;

/**
 * Switch the history shop filter strip from inline chips (<= 5 shops, Free/Pro)
 * to a compact searchable shop dropdown (>= 6 shops, Agency) so the toolbar
 * stays cleanly on a single row without wrapping across multiple lines.
 */
export function shouldUseCompactHistoryShopFilter(shopCount: number): boolean {
  return shopCount > HISTORY_SHOP_CHIP_LIMIT;
}

export type ShopInputValidationResult =
  | { ok: true; name: string; platform: Platform }
  | { ok: false; error: string };

/**
 * Validate and normalize user-entered shop name and platform before creating or updating a shop.
 */
export function validateShopInput(
  rawName: string,
  platform: Platform
): ShopInputValidationResult {
  const name = rawName.trim();
  if (!name) {
    return { ok: false, error: "Vui lòng nhập tên gian hàng." };
  }
  if (name.length > MAX_SHOP_NAME_LENGTH) {
    return {
      ok: false,
      error: `Tên gian hàng tối đa ${MAX_SHOP_NAME_LENGTH} ký tự.`,
    };
  }
  if (platform !== "shopee" && platform !== "tiktok") {
    return {
      ok: false,
      error: "Sàn không hợp lệ (chỉ hỗ trợ Shopee hoặc TikTok Shop).",
    };
  }
  return { ok: true, name, platform };
}

/**
 * Tier-aware quota exceeded copy so Agency users at 15/15 are never told to "upgrade to Pro/Agency".
 */
export function getShopQuotaExceededMessage(
  tier: PlanTier,
  maxShops: number,
  totalExistingShops?: number
): string {
  const lockedExcess =
    typeof totalExistingShops === "number" && totalExistingShops > maxShops
      ? totalExistingShops - maxShops
      : 0;

  if (tier === "agency") {
    return `Gói ${PLANS.agency.name} đã đạt tối đa ${maxShops} gian hàng. Bạn có thể xóa bớt gian hàng không còn sử dụng hoặc bấm nút Sửa trên gian hàng hiện có.`;
  }
  if (tier === "pro") {
    if (lockedExcess > 0) {
      return `Tài khoản đang có ${totalExistingShops} gian hàng (vượt hạn mức ${maxShops} gian hàng của gói ${PLANS.pro.name}). Vui lòng nâng cấp lên gói Kế toán / Agency (${PLANS.agency.maxShops} shop) để mở khóa toàn bộ hoặc xóa bớt gian hàng đang khóa trước khi thêm mới.`;
    }
    return `Gói ${PLANS.pro.name} chỉ hỗ trợ tối đa ${maxShops} gian hàng. Vui lòng nâng cấp lên gói Kế toán / Agency (${PLANS.agency.maxShops} shop) để quản lý thêm gian hàng.`;
  }
  if (lockedExcess > 0) {
    return `Tài khoản đang lưu ${totalExistingShops} gian hàng (gói ${PLANS.free.name} chỉ mở tối đa ${maxShops} gian hàng). Vui lòng nâng cấp gói Pro (${PLANS.pro.maxShops} shop) / Agency (${PLANS.agency.maxShops} shop) để mở khóa, hoặc xóa bớt gian hàng đang khóa nếu muốn tạo mới.`;
  }
  return `Gói ${PLANS.free.name} chỉ hỗ trợ tối đa ${maxShops} gian hàng. Vui lòng nâng cấp lên gói Pro (${PLANS.pro.maxShops} shop) hoặc Agency (${PLANS.agency.maxShops} shop) để thêm gian hàng mới.`;
}

export interface PaginatedSlice<T> {
  page: number;
  totalPages: number;
  items: T[];
}

/**
 * Safely slice an array for pagination, auto-clamping out-of-range page indices
 * (e.g. after deleting the last shop on the final page).
 */
export function paginateItems<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: number
): PaginatedSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize) || 1);
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const normalizedRequested = Number.isFinite(requestedPage)
    ? Math.floor(requestedPage)
    : 1;
  const page = Math.min(Math.max(1, normalizedRequested), totalPages);
  const start = (page - 1) * safeSize;
  return {
    page,
    totalPages,
    items: items.slice(start, start + safeSize),
  };
}

/**
 * Filter saved shops by platform ("all" | "shopee" | "tiktok") cleanly.
 */
export function filterShopsByPlatform(
  shops: readonly ShopRecord[],
  platformFilter: ShopPlatformFilter
): ShopRecord[] {
  if (platformFilter === "all") return [...shops];
  return shops.filter((s) => s.platform === platformFilter);
}

/**
 * Single-pass shop counts per platform for fast dashboard filter badges.
 */
export function countShopsByPlatform(shops: readonly ShopRecord[]): {
  all: number;
  shopee: number;
  tiktok: number;
} {
  let shopee = 0;
  let tiktok = 0;
  for (const s of shops) {
    if (s.platform === "shopee") shopee += 1;
    else if (s.platform === "tiktok") tiktok += 1;
  }
  return { all: shops.length, shopee, tiktok };
}
