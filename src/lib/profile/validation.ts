import type { Locale } from "@/lib/i18n/types";

export type SupportReportCategory =
  | "excel_parse"
  | "reconcile_math"
  | "billing_payment"
  | "account_auth"
  | "feature_request"
  | "other";

export type SupportReportStatus =
  | "open"
  | "in_progress"
  | "resolved"
  | "closed";

export const SUPPORT_CATEGORY_META: Record<
  SupportReportCategory,
  { label: string; badgeClass: string }
> = {
  excel_parse: {
    label: "Lỗi đọc file Excel",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  reconcile_math: {
    label: "Lỗi tính phí / đối soát",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  billing_payment: {
    label: "Thanh toán / Gói Pro",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  account_auth: {
    label: "Tài khoản / Đăng nhập",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
  },
  feature_request: {
    label: "Góp ý tính năng",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  other: {
    label: "Sự cố khác",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

export const SUPPORT_STATUS_META: Record<
  SupportReportStatus,
  { label: string; badgeClass: string }
> = {
  open: {
    label: "Mới tiếp nhận",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  in_progress: {
    label: "Đang xử lý",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  resolved: {
    label: "Đã giải quyết",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  closed: {
    label: "Đã đóng",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

const SUPPORT_CATEGORY_LABELS_EN: Record<SupportReportCategory, string> = {
  excel_parse: "Excel Parsing Error",
  reconcile_math: "Fee / Math Discrepancy",
  billing_payment: "Billing / Pro Plan",
  account_auth: "Account / Sign-In",
  feature_request: "Feature Request",
  other: "Other Issue",
};

const SUPPORT_STATUS_LABELS_EN: Record<SupportReportStatus, string> = {
  open: "Received",
  in_progress: "In Progress",
  resolved: "Resolved",
  closed: "Closed",
};

export function getSupportCategoryLabel(
  category: SupportReportCategory,
  locale: Locale = "vi"
): string {
  return locale === "en"
    ? SUPPORT_CATEGORY_LABELS_EN[category]
    : SUPPORT_CATEGORY_META[category].label;
}

export function getSupportStatusLabel(
  status: SupportReportStatus,
  locale: Locale = "vi"
): string {
  return locale === "en"
    ? SUPPORT_STATUS_LABELS_EN[status]
    : SUPPORT_STATUS_META[status].label;
}

export const VALID_SUPPORT_CATEGORIES = new Set<SupportReportCategory>([
  "excel_parse",
  "reconcile_math",
  "billing_payment",
  "account_auth",
  "feature_request",
  "other",
]);

export const VALID_SUPPORT_STATUSES = new Set<SupportReportStatus>([
  "open",
  "in_progress",
  "resolved",
  "closed",
]);

export const MAX_AVATAR_DATA_URL_LENGTH = 160_000;

/**
 * Resolves the effective user avatar URL while strictly respecting explicit deletion.
 * - `profileAvatarUrl === ""` (stored sentinel when user clicks "Xóa ảnh") or
 *   `avatarRemovedFlag === true` ALWAYS resolves to `null`, preventing Google OAuth
 *   `user_metadata.picture` from resurrecting a deleted avatar on reload or re-login.
 * - Non-empty `profileAvatarUrl` takes priority.
 * - `oauthAvatarUrl` is ONLY used for fresh OAuth accounts whose `profileAvatarUrl`
 *   is still untouched (`null` / `undefined`) and not explicitly removed.
 */
export function resolveEffectiveAvatarUrl(params: {
  profileAvatarUrl: string | null | undefined;
  oauthAvatarUrl: string | null | undefined;
  avatarRemovedFlag?: boolean;
}): string | null {
  const { profileAvatarUrl, oauthAvatarUrl, avatarRemovedFlag } = params;
  if (profileAvatarUrl === "") return null;
  if (typeof profileAvatarUrl === "string") {
    const trimmed = profileAvatarUrl.trim();
    if (trimmed) return trimmed;
    return null;
  }
  if (avatarRemovedFlag) return null;
  const oauthTrimmed = (oauthAvatarUrl ?? "").trim();
  return oauthTrimmed || null;
}

export function getInitials(fullName?: string | null, email?: string | null): string {
  const raw = (fullName ?? "").trim();
  if (raw) {
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return raw.slice(0, 2).toUpperCase();
  }
  const mailPrefix = (email ?? "").split("@")[0]?.trim() ?? "";
  return mailPrefix ? mailPrefix.slice(0, 2).toUpperCase() : "SS";
}

export function sanitizeShopUrl(
  rawInput: string | null | undefined,
  label = "Link gian hàng",
  locale: Locale = "vi"
): { ok: true; value: string } | { ok: false; error: string } {
  const isEn = locale === "en";
  const effectiveLabel =
    isEn && label === "Link gian hàng" ? "Shop link" : label;
  const trimmed = (rawInput ?? "").trim();
  if (!trimmed) {
    return { ok: true, value: "" };
  }

  if (trimmed.length > 500) {
    return {
      ok: false,
      error: isEn
        ? `${effectiveLabel} is too long (max 500 characters).`
        : `${effectiveLabel} quá dài (tối đa 500 ký tự).`,
    };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("file:")
  ) {
    return {
      ok: false,
      error: isEn
        ? `${effectiveLabel} is not allowed for security reasons.`
        : `${effectiveLabel} không hợp lệ vì lý do bảo mật.`,
    };
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return {
        ok: false,
        error: isEn
          ? `${effectiveLabel} must use http/https.`
          : `${effectiveLabel} phải sử dụng giao thức http/https.`,
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return {
        ok: false,
        error: isEn
          ? `${effectiveLabel} has an invalid domain format (e.g. https://shopee.vn/my_shop).`
          : `${effectiveLabel} chưa đúng định dạng tên miền (VD: https://shopee.vn/ten_shop).`,
      };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return {
      ok: false,
      error: isEn
        ? `${effectiveLabel} is not a valid URL.`
        : `${effectiveLabel} không đúng định dạng URL hợp lệ.`,
    };
  }
}

export function sanitizePhoneNumber(
  rawInput: string | null | undefined,
  locale: Locale = "vi"
): { ok: true; value: string } | { ok: false; error: string } {
  const isEn = locale === "en";
  const trimmed = (rawInput ?? "").trim();
  if (!trimmed) {
    return { ok: true, value: "" };
  }

  // Strip spaces, dots, hyphens, parentheses
  const compact = trimmed.replace(/[\s.\-()]/g, "");
  if (!/^\+?\d{9,15}$/.test(compact)) {
    return {
      ok: false,
      error: isEn
        ? "Invalid phone number (enter 9–15 digits, e.g. 0912345678, or leave blank)."
        : "Số điện thoại không hợp lệ (nhập 9–15 chữ số, VD: 0912345678 hoặc bỏ trống).",
    };
  }

  return { ok: true, value: compact };
}

export function validateAvatarUrl(
  rawInput: string | null | undefined,
  locale: Locale = "vi"
): { ok: true; value: string | null } | { ok: false; error: string } {
  const isEn = locale === "en";
  if (rawInput === null || rawInput === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }

  if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) {
    return {
      ok: false,
      error: isEn
        ? "Avatar image exceeds the maximum allowed size. Please choose a smaller image."
        : "Ảnh đại diện vượt quá dung lượng cho phép. Vui lòng chọn ảnh nhẹ hơn.",
    };
  }

  // Allow safe compressed raster data URLs (webp, jpeg, png) — explicitly forbid SVG (XSS vector)
  if (/^data:image\/(webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return { ok: true, value: trimmed };
  }

  // Allow trusted HTTPS image URLs (e.g. Google OAuth avatar)
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" && parsed.hostname.includes(".")) {
        return { ok: true, value: parsed.toString() };
      }
    } catch {
      return {
        ok: false,
        error: isEn ? "Invalid avatar image URL." : "Đường dẫn ảnh đại diện không hợp lệ.",
      };
    }
  }

  return {
    ok: false,
    error: isEn
      ? "Unsupported avatar format (only JPG, PNG, WebP are accepted)."
      : "Định dạng ảnh đại diện không được hỗ trợ (chỉ nhận JPG, PNG, WebP).",
  };
}

export function validateSupportReportInput(
  input: {
    category?: unknown;
    title?: unknown;
    description?: unknown;
    pagePath?: unknown;
  },
  locale: Locale = "vi"
):
  | {
      ok: true;
      data: {
        category: SupportReportCategory;
        title: string;
        description: string;
        pagePath: string;
      };
    }
  | { ok: false; error: string } {
  const isEn = locale === "en";
  const category = String(input.category ?? "other") as SupportReportCategory;
  if (!VALID_SUPPORT_CATEGORIES.has(category)) {
    return {
      ok: false,
      error: isEn ? "Invalid issue category." : "Loại sự cố không hợp lệ.",
    };
  }

  const title = String(input.title ?? "").trim();
  if (title.length < 4 || title.length > 150) {
    return {
      ok: false,
      error: isEn
        ? "Report title must be between 4 and 150 characters."
        : "Tiêu đề báo cáo cần từ 4 đến 150 ký tự.",
    };
  }

  const description = String(input.description ?? "").trim();
  if (description.length < 10 || description.length > 2000) {
    return {
      ok: false,
      error: isEn
        ? "Description must be between 10 and 2,000 characters so our team can investigate."
        : "Mô tả chi tiết cần từ 10 đến 2.000 ký tự để Admin dễ kiểm tra.",
    };
  }

  const rawPath = String(input.pagePath ?? "/").trim();
  const pagePath =
    rawPath.startsWith("/") && rawPath.length <= 200 ? rawPath : "/";

  return {
    ok: true,
    data: {
      category,
      title,
      description,
      pagePath,
    },
  };
}

export const AUTH_FULL_NAME_MIN = 2;
export const AUTH_FULL_NAME_MAX = 80;
export const AUTH_PASSWORD_MIN = 6;
export const AUTH_PASSWORD_MAX = 128;

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Pure localized form validator for /login (login, signup, forgot-password) so
 * validation messages stay 100% consistent instead of relying on browser-locale HTML5 tooltips.
 */
export function validateAuthFormInput(
  input: {
    mode: "login" | "signup" | "forgot";
    fullName?: string;
    email: string;
    password?: string;
  },
  locale: Locale = "vi"
):
  | {
      ok: true;
      data: { fullName: string; email: string; password: string };
    }
  | { ok: false; error: string } {
  const isEn = locale === "en";
  const trimmedName = (input.fullName ?? "").trim();
  const trimmedEmail = input.email.trim();
  const rawPassword = input.password ?? "";

  if (input.mode === "signup") {
    if (!trimmedName) {
      return {
        ok: false,
        error: isEn
          ? "Please enter your Shop Owner / Accountant name."
          : "Vui lòng nhập Tên chủ shop / Kế toán.",
      };
    }
    if (
      trimmedName.length < AUTH_FULL_NAME_MIN ||
      trimmedName.length > AUTH_FULL_NAME_MAX
    ) {
      return {
        ok: false,
        error: isEn
          ? `Name must be between ${AUTH_FULL_NAME_MIN} and ${AUTH_FULL_NAME_MAX} characters.`
          : `Tên chủ shop / Kế toán cần từ ${AUTH_FULL_NAME_MIN} đến ${AUTH_FULL_NAME_MAX} ký tự.`,
      };
    }
  }

  if (!trimmedEmail) {
    return {
      ok: false,
      error: isEn ? "Please enter your email address." : "Vui lòng nhập địa chỉ email.",
    };
  }
  if (trimmedEmail.length > 254 || !SIMPLE_EMAIL_REGEX.test(trimmedEmail)) {
    return {
      ok: false,
      error: isEn
        ? "Please enter a valid email address (e.g. name@gmail.com)."
        : "Địa chỉ email không đúng định dạng (VD: ten@gmail.com).",
    };
  }

  if (input.mode !== "forgot") {
    if (!rawPassword) {
      return {
        ok: false,
        error: isEn ? "Please enter your password." : "Vui lòng nhập mật khẩu.",
      };
    }
    if (rawPassword.length < AUTH_PASSWORD_MIN) {
      return {
        ok: false,
        error: isEn
          ? `Password must be at least ${AUTH_PASSWORD_MIN} characters.`
          : `Mật khẩu cần tối thiểu ${AUTH_PASSWORD_MIN} ký tự.`,
      };
    }
    if (rawPassword.length > AUTH_PASSWORD_MAX) {
      return {
        ok: false,
        error: isEn
          ? `Password can be at most ${AUTH_PASSWORD_MAX} characters.`
          : `Mật khẩu tối đa ${AUTH_PASSWORD_MAX} ký tự.`,
      };
    }
  }

  return {
    ok: true,
    data: {
      fullName: trimmedName,
      email: trimmedEmail,
      password: rawPassword,
    },
  };
}
