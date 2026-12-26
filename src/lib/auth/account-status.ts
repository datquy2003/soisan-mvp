import type { Locale } from "@/lib/i18n/types";

export type AccountAuthStatus =
  | "not_found"
  | "banned"
  | "exists_google_only"
  | "exists_email_unverified"
  | "exists_email_verified"
  | "exists_linked_both";

export type AccountSuggestedAction =
  | "none"
  | "google_signin"
  | "switch_login"
  | "resend_verification"
  | "forgot_password";

export interface AccountGuidance {
  message: string;
  suggestedAction: AccountSuggestedAction;
}

export function extractAuthProviders(input: {
  identities?: Array<{ provider?: string | null }> | null;
  appMetadataProviders?: unknown;
  appMetadataProvider?: unknown;
  appMetadataHasPassword?: unknown;
}): string[] {
  const set = new Set<string>();

  if (Array.isArray(input.identities)) {
    for (const item of input.identities) {
      if (typeof item?.provider === "string" && item.provider.trim()) {
        set.add(item.provider.trim().toLowerCase());
      }
    }
  }

  if (Array.isArray(input.appMetadataProviders)) {
    for (const p of input.appMetadataProviders) {
      if (typeof p === "string" && p.trim()) {
        set.add(p.trim().toLowerCase());
      }
    }
  }

  if (
    typeof input.appMetadataProvider === "string" &&
    input.appMetadataProvider.trim()
  ) {
    set.add(input.appMetadataProvider.trim().toLowerCase());
  }

  // Tamper-proof server-only marker set in app_metadata when a Google-only account
  // attaches a password via /api/profile/password or /api/auth/complete-password-reset
  if (input.appMetadataHasPassword === true) {
    set.add("email");
  }

  return [...set];
}

/**
 * Builds tamper-proof `app_metadata` preserving existing fields/providers while
 * marking the account as having an active email+password credential.
 */
export function buildPasswordEnabledAppMetadata(
  existingAppMetadata: Record<string, unknown> | null | undefined,
  existingProviders: string[]
): Record<string, unknown> {
  const merged = new Set<string>();
  for (const p of existingProviders) {
    if (typeof p === "string" && p.trim()) {
      merged.add(p.trim().toLowerCase());
    }
  }
  merged.add("email");

  return {
    ...(existingAppMetadata ?? {}),
    providers: [...merged],
    has_password: true,
  };
}

export function classifyAccountAuthState(input: {
  exists: boolean;
  isBanned?: boolean;
  emailConfirmedAt?: string | null;
  providers?: string[];
}): AccountAuthStatus {
  if (!input.exists) {
    return "not_found";
  }
  if (input.isBanned) {
    return "banned";
  }

  const normalized = new Set(
    (input.providers ?? []).map((p) => p.trim().toLowerCase())
  );
  const hasGoogle = normalized.has("google");
  const hasEmail = normalized.has("email");
  const isVerified = Boolean(input.emailConfirmedAt);

  if (hasGoogle && hasEmail) {
    return "exists_linked_both";
  }
  if (hasGoogle && !hasEmail) {
    return "exists_google_only";
  }
  if (!isVerified) {
    return "exists_email_unverified";
  }
  return "exists_email_verified";
}

export function getAccountGuidance(
  status: AccountAuthStatus,
  intent: "signup" | "login_failed",
  locale: Locale = "vi"
): AccountGuidance | null {
  const isEn = locale === "en";
  if (status === "banned") {
    return {
      message: isEn
        ? "The account associated with this email has been suspended. Please contact support for assistance."
        : "Tài khoản gắn với email này đang bị khóa. Vui lòng liên hệ nhà cung cấp để được hỗ trợ.",
      suggestedAction: "none",
    };
  }

  if (intent === "signup") {
    switch (status) {
      case "exists_google_only":
        return {
          message: isEn
            ? "This Gmail account already exists and is linked with Google. No need to sign up again — click Quick Sign in with Google, or use Forgot Password to set a separate password."
            : "Gmail này đã tồn tại và đang liên kết với Google. Bạn không cần đăng ký lại — hãy bấm Đăng nhập nhanh với Google để vào ngay, hoặc chọn Quên mật khẩu? nếu muốn tạo thêm mật khẩu đăng nhập riêng.",
          suggestedAction: "google_signin",
        };
      case "exists_linked_both":
        return {
          message: isEn
            ? "This email already exists on SoiSàn (linked with both password and Google). Please switch to the Sign In tab."
            : "Email này đã tồn tại trên hệ thống (đã liên kết cả mật khẩu và Google). Vui lòng chuyển sang tab Đăng nhập bằng Google hoặc mật khẩu của bạn.",
          suggestedAction: "switch_login",
        };
      case "exists_email_verified":
        return {
          message: isEn
            ? "This email is already registered on SoiSàn. Please switch to the Sign In tab (or use Forgot Password if you don't remember your password)."
            : "Email này đã được đăng ký tài khoản trên SoiSàn. Vui lòng chuyển sang tab Đăng nhập (hoặc chọn Quên mật khẩu nếu bạn không nhớ mật khẩu).",
          suggestedAction: "switch_login",
        };
      case "exists_email_unverified":
        return {
          message: isEn
            ? "This email was registered earlier but has NOT been verified yet. Please check your Gmail inbox (including Spam) or click Resend Verification Email below."
            : "Email này đã được đăng ký trước đó nhưng CHƯA xác minh hộp thư. Vui lòng kiểm tra Gmail (cả mục Spam) hoặc bấm nút Gửi lại email xác minh ngay bên dưới.",
          suggestedAction: "resend_verification",
        };
      case "not_found":
      default:
        return null;
    }
  }

  // intent === "login_failed" (after signInWithPassword returned Invalid login credentials)
  switch (status) {
    case "exists_google_only":
      return {
        message: isEn
          ? "This Gmail account was created via Google and does not have a password yet. Click Quick Sign in with Google above, or choose Forgot Password to set one."
          : "Gmail này được tạo bằng Google và chưa đặt mật khẩu riêng. Hãy bấm Đăng nhập nhanh với Google ở trên, hoặc chọn Quên mật khẩu? để thiết lập thêm mật khẩu.",
        suggestedAction: "google_signin",
      };
    case "exists_email_unverified":
      return {
        message: isEn
          ? "This account's email is not verified yet! Please check your Gmail inbox (including Spam) or click Resend Verification Email below."
          : "Tài khoản này chưa xác minh email! Vui lòng mở hộp thư Gmail (kiểm tra cả mục Spam) hoặc bấm Gửi lại email xác minh bên dưới.",
        suggestedAction: "resend_verification",
      };
    case "exists_email_verified":
    case "exists_linked_both":
      return {
        message: isEn
          ? "Incorrect password. Please double-check or click Forgot Password to reset it."
          : "Mật khẩu không chính xác. Vui lòng kiểm tra lại hoặc bấm Quên mật khẩu? để đặt lại mật khẩu mới.",
        suggestedAction: "forgot_password",
      };
    case "not_found":
    default:
      return {
        message: isEn
          ? "Incorrect email or password (or this account has not been registered yet)."
          : "Email hoặc mật khẩu không chính xác (hoặc tài khoản chưa được đăng ký).",
        suggestedAction: "none",
      };
  }
}
