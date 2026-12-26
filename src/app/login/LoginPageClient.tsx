"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Mail,
  Lock,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Info,
  KeyRound,
  ShieldAlert,
  Send,
} from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { invalidateAllClientCaches } from "@/lib/db/audit-service";
import {
  broadcastAuthSignedIn,
  markCurrentTabAuthenticated,
} from "@/lib/auth/session-lifecycle";
import {
  type AccountAuthStatus,
  type AccountSuggestedAction,
  getAccountGuidance,
} from "@/lib/auth/account-status";
import {
  buildGoogleOidcAuthorizeUrl,
  createGoogleNoncePair,
  generateRawNonce,
  GOOGLE_OIDC_STORAGE_KEY,
  resolveGoogleClientId,
} from "@/lib/auth/google-gsi";
import {
  clearPendingSignupPricingNext,
  readPendingSignupPricingNext,
  resolveSafePostLoginRedirect,
  savePendingSignupPricingNext,
} from "@/lib/payments/pricing-intent";
import type { AuthFlashPayload } from "@/lib/security/auth-gates";
import {
  AUTH_FULL_NAME_MAX,
  AUTH_FULL_NAME_MIN,
  AUTH_PASSWORD_MAX,
  AUTH_PASSWORD_MIN,
  validateAuthFormInput,
} from "@/lib/profile/validation";
import { AppHeader } from "@/components/AppHeader";
import { AuthSyncLockOverlay } from "@/components/AuthSyncLockOverlay";
import { useLocale } from "@/components/LocaleProvider";
import {
  GoogleLogoSvg,
  GoogleSignInButton,
} from "@/components/GoogleSignInButton";

type AuthMode = "login" | "signup" | "forgot";

async function checkAccountAuthStatus(
  rawEmail: string
): Promise<AccountAuthStatus | null> {
  try {
    const res = await fetch("/api/auth/account-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: rawEmail.trim() }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      ok?: boolean;
      status?: AccountAuthStatus;
    };
    return payload.ok && payload.status ? payload.status : null;
  } catch {
    return null;
  }
}

export function LoginPageClient({
  initialFlash = null,
}: {
  initialFlash?: AuthFlashPayload | null;
}) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const supabaseConfigured = isSupabaseConfigured();
  const [mode, setMode] = useState<AuthMode>("login");
  const [postLoginNext, setPostLoginNext] = useState<string>("/dashboard");
  const [email, setEmail] = useState(() => initialFlash?.email ?? "");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const googleClientId = resolveGoogleClientId(
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
  );
  const isSyncBusy = loading || googleLoading || redirecting;
  const [resendingEmail, setResendingEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestedAction, setSuggestedAction] =
    useState<AccountSuggestedAction>("none");
  const [message, setMessage] = useState<string | null>(() => {
    if (initialFlash?.kind === "email_verified") {
      return isEn
        ? initialFlash.email
          ? `Email ${initialFlash.email} verified successfully! You can sign in now.`
          : "Email verified successfully! You can sign in now."
        : initialFlash.email
          ? `Xác thực email ${initialFlash.email} thành công! Bạn có thể đăng nhập ngay bây giờ.`
          : "Xác thực email thành công! Bạn có thể đăng nhập ngay bây giờ.";
    }
    if (initialFlash?.kind === "password_reset_ok") {
      return isEn
        ? initialFlash.email
          ? `Password updated for ${initialFlash.email}! Please sign in with your new password.`
          : "Password updated successfully! Please sign in with your new password."
        : initialFlash.email
          ? `Đổi mật khẩu cho ${initialFlash.email} thành công! Vui lòng đăng nhập bằng mật khẩu mới.`
          : "Đổi mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.";
    }
    return null;
  });
  const [sessionNotice, setSessionNotice] = useState<string | null>(() =>
    initialFlash?.kind === "account_removed"
      ? isEn
        ? "Your previous session ended because the account no longer exists or was revoked by an administrator."
        : "Phiên đăng nhập trước đã kết thúc do tài khoản không còn tồn tại hoặc đã bị quản trị viên thu hồi."
      : null
  );

  useEffect(() => {
    if (initialFlash) {
      // Clear server-signed one-time flash cookie so refreshing `/login` won't repeat the notice
      void fetch("/api/auth/clear-flash", {
        method: "POST",
        cache: "no-store",
      }).catch(() => undefined);
    }
  }, [initialFlash]);

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLoading(false);
        setGoogleLoading(false);
        setRedirecting(false);
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const errCode = params.get("error");
    const reason = params.get("reason");
    const prefillEmail = params.get("email");
    const requestedMode = params.get("mode");
    const rawNext = params.get("next");

    if (requestedMode === "signup") {
      setMode("signup");
    } else if (requestedMode === "login") {
      setMode("login");
    }

    if (rawNext) {
      setPostLoginNext(resolveSafePostLoginRedirect(rawNext));
    } else if (initialFlash?.kind === "email_verified") {
      // If user signed up from the Pricing modal, verified via Gmail, and returned to /login,
      // preserve their return-to-pricing destination automatically!
      const pendingPricingNext = readPendingSignupPricingNext();
      if (pendingPricingNext) {
        setPostLoginNext(pendingPricingNext);
      }
    }

    if (prefillEmail && prefillEmail.includes("@")) {
      setEmail(prefillEmail.trim());
    }

    if (errCode === "account_banned") {
      setError(
        isEn
          ? "This account has been suspended. Please contact support@soisan.io.vn for assistance."
          : "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ hỗ trợ qua email support@soisan.io.vn."
      );
      window.history.replaceState(null, "", "/login");
    } else if (errCode === "google_cancelled") {
      setError(
        isEn
          ? "You cancelled Google Sign-In."
          : "Bạn đã hủy đăng nhập bằng Google."
      );
      window.history.replaceState(null, "", "/login");
    } else if (errCode === "auth_callback_failed") {
      setError(
        isEn
          ? "Sign-in / verification failed or the link has expired. Please try again."
          : "Đăng nhập / xác minh không thành công hoặc liên kết đã hết hạn. Vui lòng thử lại."
      );
      window.history.replaceState(null, "", "/login");
    } else if (reason === "session_expired") {
      setSessionNotice(
        isEn
          ? "Your previous session closed automatically when you left or closed the browser. Please sign in again to protect your account."
          : "Phiên đăng nhập trước đã tự động đóng khi bạn thoát trang hoặc tắt trình duyệt. Vui lòng đăng nhập lại để đảm bảo an toàn tài khoản."
      );
      window.history.replaceState(null, "", "/login");
    } else if (reason === "account_removed") {
      setSessionNotice(
        isEn
          ? "Your session ended because the account was deleted or revoked by an administrator. Please sign in with another account."
          : "Phiên đăng nhập đã kết thúc vì tài khoản đã bị xóa hoặc thu hồi bởi quản trị viên. Vui lòng đăng nhập bằng tài khoản khác."
      );
      window.history.replaceState(null, "", "/login");
    } else if (prefillEmail) {
      window.history.replaceState(null, "", "/login");
    }
  }, [initialFlash?.kind, isEn]);

  const switchMode = (
    next: AuthMode,
    opts?: { preserveEmail?: boolean }
  ) => {
    setMode(next);
    setPassword("");
    if (next !== "signup") {
      setFullName("");
    }
    if (!opts?.preserveEmail) {
      setEmail("");
      setFullName("");
    }
    setError(null);
    setSuggestedAction("none");
    setMessage(null);
    setSessionNotice(null);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSuggestedAction("none");
    setMessage(null);
    setSessionNotice(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(
        isEn
          ? "Supabase environment variables are not configured in .env.local."
          : "Chưa cấu hình biến môi trường Supabase trong file .env.local."
      );
      return;
    }

    setGoogleLoading(true);
    try {
      invalidateAllClientCaches();

      if (googleClientId) {
        const [{ rawNonce, hashedNonce }, state, gateRes] = await Promise.all([
          createGoogleNoncePair(),
          Promise.resolve(generateRawNonce(24)),
          fetch("/api/auth/google-oidc-start", {
            method: "POST",
            cache: "no-store",
          }),
        ]);
        if (!gateRes.ok) {
          throw new Error(
            isEn
              ? "Could not initialize secure Google sign-in session. Please try again."
              : "Không thể khởi tạo phiên bảo mật đăng nhập Google. Vui lòng thử lại."
          );
        }
        const effectiveNext = resolveSafePostLoginRedirect(
          new URLSearchParams(window.location.search).get("next") ||
            postLoginNext
        );
        window.sessionStorage.setItem(
          GOOGLE_OIDC_STORAGE_KEY,
          JSON.stringify({
            state,
            rawNonce,
            createdAt: Date.now(),
            next: effectiveNext,
          })
        );
        const authUrl = buildGoogleOidcAuthorizeUrl({
          clientId: googleClientId,
          origin: window.location.origin,
          hashedNonce,
          state,
        });
        window.location.assign(authUrl);
        return;
      }

      const fallbackNext = resolveSafePostLoginRedirect(
        new URLSearchParams(window.location.search).get("next") || postLoginNext
      );
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(fallbackNext)}`,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (oauthErr) {
        const lower = oauthErr.message.toLowerCase();
        if (lower.includes("provider is not enabled")) {
          throw new Error(
            isEn
              ? "Google Sign-In is not enabled in Supabase Dashboard (Authentication → Providers → Google)."
              : "Đăng nhập Google chưa được bật trong Supabase Dashboard (Authentication → Providers → Google)."
          );
        }
        throw oauthErr;
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? "Could not connect to Google Sign-In."
            : "Không thể kết nối đăng nhập Google."
      );
      setGoogleLoading(false);
    }
  };

  const handleResendVerification = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError(
        isEn
          ? "Please enter a valid email address before resending the verification link."
          : "Vui lòng nhập email hợp lệ trước khi gửi lại link xác minh."
      );
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    setResendingEmail(true);
    setError(null);
    try {
      const { error: resendErr } = await supabase.auth.resend({
        type: "signup",
        email: trimmedEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?intent=signup`,
        },
      });
      if (resendErr) {
        const lower = resendErr.message.toLowerCase();
        if (lower.includes("rate limit") || lower.includes("security purposes")) {
          throw new Error(
            isEn
              ? "You just requested an email. Please wait about 60 seconds before trying again."
              : "Bạn vừa yêu cầu gửi email xong. Vui lòng đợi khoảng 60 giây rồi thử lại."
          );
        }
        throw resendErr;
      }
      setSuggestedAction("none");
      setMessage(
        isEn
          ? `Verification email resent to ${trimmedEmail}! Open your inbox (check Spam/Promotions too) and click the link to activate your account.`
          : `Đã gửi lại email xác minh tới ${trimmedEmail}! Hãy mở hộp thư Gmail (kiểm tra cả mục Spam/Quảng cáo) và bấm liên kết để kích hoạt tài khoản.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? "Could not resend verification email right now."
            : "Không thể gửi lại email xác minh lúc này."
      );
    } finally {
      setResendingEmail(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuggestedAction("none");
    setMessage(null);
    setSessionNotice(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(
        isEn
          ? "Supabase environment variables are not configured in .env.local."
          : "Chưa cấu hình biến môi trường Supabase trong file .env.local."
      );
      return;
    }

    const validation = validateAuthFormInput(
      {
        mode,
        fullName,
        email,
        password,
      },
      locale
    );
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    const trimmedEmail = validation.data.email;
    const validatedFullName = validation.data.fullName;
    setLoading(true);
    try {
      if (mode === "login") {
        invalidateAllClientCaches();
        const { data, error: signInErr } =
          await supabase.auth.signInWithPassword({
            email: trimmedEmail,
            password,
          });
        if (signInErr) {
          const lower = signInErr.message.toLowerCase();
          if (lower.includes("banned")) {
            throw new Error(
              isEn
                ? "This account has been suspended. Please contact support for assistance."
                : "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ nhà cung cấp để được hỗ trợ."
            );
          }
          if (lower.includes("email not confirmed")) {
            setSuggestedAction("resend_verification");
            throw new Error(
              isEn
                ? "Email not verified yet! Please check your inbox (including Spam) or click Resend Verification Email below."
                : "Tài khoản chưa xác minh email! Vui lòng mở hộp thư Gmail (kiểm tra cả mục Spam) hoặc bấm nút gửi lại email xác minh bên dưới."
            );
          }
          if (lower.includes("invalid login credentials")) {
            const accountStatus = await checkAccountAuthStatus(trimmedEmail);
            if (accountStatus) {
              const guidance = getAccountGuidance(
                accountStatus,
                "login_failed",
                locale
              );
              if (guidance) {
                setSuggestedAction(guidance.suggestedAction);
                throw new Error(guidance.message);
              }
            }
            throw new Error(
              isEn
                ? "Incorrect email or password (or this account has not been registered yet)."
                : "Email hoặc mật khẩu không chính xác (hoặc tài khoản chưa được đăng ký)."
            );
          }
          throw signInErr;
        }

        if (data.user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("is_banned")
            .eq("id", data.user.id)
            .maybeSingle();
          if (profile?.is_banned) {
            await supabase.auth.signOut();
            throw new Error(
              isEn
                ? "This account has been suspended. Please contact support for assistance."
                : "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ nhà cung cấp để được hỗ trợ."
            );
          }
        }

        // Stamp this tab, notify OTHER open /login tabs, keep UI locked while navigating,
        // and navigate directly via full location replace (avoids router.refresh() colliding with /login middleware!)
        const targetNext = resolveSafePostLoginRedirect(
          new URLSearchParams(window.location.search).get("next") ||
            postLoginNext
        );
        setRedirecting(true);
        clearPendingSignupPricingNext();
        markCurrentTabAuthenticated();
        broadcastAuthSignedIn(targetNext);
        window.location.replace(targetNext);
      } else if (mode === "signup") {
        const existingStatus = await checkAccountAuthStatus(trimmedEmail);
        if (existingStatus && existingStatus !== "not_found") {
          const guidance = getAccountGuidance(existingStatus, "signup", locale);
          if (guidance) {
            setSuggestedAction(guidance.suggestedAction);
            throw new Error(guidance.message);
          }
        }

        const { data: signUpData, error: signUpErr } =
          await supabase.auth.signUp({
            email: trimmedEmail,
            password,
            options: {
              data: {
                full_name: validatedFullName || trimmedEmail.split("@")[0],
              },
              emailRedirectTo: `${window.location.origin}/auth/callback?intent=signup`,
            },
          });

        if (signUpErr) {
          const lower = signUpErr.message.toLowerCase();
          if (
            lower.includes("already registered") ||
            lower.includes("already exists")
          ) {
            setSuggestedAction("switch_login");
            throw new Error(
              isEn
                ? "This email is already registered on SoiSàn. Please switch to the Sign In tab."
                : "Email này đã được đăng ký tài khoản trên SoiSàn. Vui lòng chuyển sang tab Đăng nhập."
            );
          }
          if (lower.includes("rate limit")) {
            throw new Error(
              isEn
                ? "Too many signup attempts. Please wait a few minutes and try again."
                : "Bạn thao tác đăng ký quá nhanh. Vui lòng đợi ít phút rồi thử lại."
            );
          }
          throw signUpErr;
        }

        if (
          signUpData.user &&
          Array.isArray(signUpData.user.identities) &&
          signUpData.user.identities.length === 0
        ) {
          setSuggestedAction("switch_login");
          throw new Error(
            isEn
              ? "This email already exists on SoiSàn (via email or Google Sign-In). Please switch to the Sign In tab."
              : "Email này đã tồn tại trên hệ thống SoiSàn (đã đăng ký bằng Email hoặc đăng nhập Google trước đó). Vui lòng chuyển sang tab Đăng nhập."
          );
        }

        if (postLoginNext.startsWith("/pricing")) {
          savePendingSignupPricingNext(postLoginNext);
        }

        setMessage(
          isEn
            ? "Account created! Please check your email inbox (including Spam) and click the one-time verification link to activate your account."
            : "Đăng ký thành công! Vui lòng mở hộp thư Gmail (kiểm tra cả mục Spam) và bấm link xác minh (chỉ có hiệu lực 1 lần) để kích hoạt tài khoản."
        );
      } else {
        const res = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: trimmedEmail,
          }),
        });
        const payload = (await res.json()) as {
          ok: boolean;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          throw new Error(
            payload.error ??
              (isEn
                ? "Could not send password recovery email."
                : "Không thể gửi yêu cầu khôi phục mật khẩu.")
          );
        }
        setMessage(
          isEn
            ? "Password reset link sent! The link is single-use and valid for a short time — check your inbox (and Spam) to create a new password."
            : "Đã gửi liên kết đặt lại mật khẩu tới email của bạn! Liên kết chỉ dùng được 1 lần trong thời gian ngắn — vui lòng kiểm tra hộp thư đến (và mục Spam) rồi bấm vào link để tạo mật khẩu mới."
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? "An authentication error occurred."
            : "Có lỗi xảy ra khi xác thực."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div data-soisan-route="/login" className="min-h-screen bg-slate-50">
      <AppHeader locked={isSyncBusy} />
      <AuthSyncLockOverlay
        active={isSyncBusy}
        variant={redirecting || googleLoading ? "modal" : "shield"}
        title={
          googleLoading
            ? isEn
              ? "Redirecting to Google Sign-In..."
              : "Đang chuyển sang đăng nhập Google..."
            : isEn
              ? "Syncing account..."
              : "Đang đồng bộ tài khoản..."
        }
        description={
          isEn
            ? "Please wait a moment and do not close or leave this page while SoiSàn verifies your session."
            : "Vui lòng chờ giây lát và không đóng hay chuyển trang trong lúc SoiSàn xác thực phiên của bạn."
        }
      />
      <main className="mx-auto max-w-md px-3 py-10 sm:px-4 sm:py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7">
          <div className="mb-6 text-center">
            {mode === "forgot" ? (
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
                <KeyRound className="h-5 w-5" />
              </div>
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src="/soisan-logo.png"
                alt="SoiSàn Logo"
                width={48}
                height={48}
                className="mx-auto mb-3 h-12 w-12 rounded-xl object-cover shadow-xs ring-1 ring-slate-900/10 dark:ring-slate-600/80"
              />
            )}
            <h1 className="text-balance text-xl font-extrabold text-slate-900">
              {mode === "login"
                ? isEn
                  ? "Sign in to SoiSàn Cloud"
                  : "Đăng nhập SoiSàn Cloud"
                : mode === "signup"
                  ? isEn
                    ? "Create Free SoiSàn Account"
                    : "Tạo tài khoản SoiSàn miễn phí"
                  : isEn
                    ? "Reset / Create Password"
                    : "Khôi phục / Tạo mật khẩu"}
            </h1>
            <p className="mt-1 text-pretty text-xs text-slate-500">
              {mode === "forgot"
                ? isEn
                  ? "Enter the email you registered (or used with Google) and we will send a link to set a new password."
                  : "Nhập email bạn đã dùng đăng ký (hoặc đăng nhập Google), hệ thống sẽ gửi link tạo mật khẩu mới."
                : isEn
                  ? "Save SKU COGS tables, manage multiple shops, and track reconciliation history."
                  : "Lưu bảng giá vốn SKU, quản lý nhiều gian hàng và theo dõi lịch sử đối soát."}
            </p>
          </div>

          {postLoginNext.startsWith("/pricing") && mode !== "forgot" && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-medium text-indigo-800">
              <Info className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span>
                {isEn ? (
                  <>
                    After {mode === "signup" ? "signing up & signing in" : "signing in"}, we&apos;ll take you right back to <strong>Pricing</strong> to complete checkout.
                  </>
                ) : (
                  <>
                    Hoàn tất {mode === "signup" ? "đăng ký & đăng nhập" : "đăng nhập"} xong, hệ thống sẽ tự đưa bạn quay lại trang <strong>Gói cước</strong> để thanh toán.
                  </>
                )}
              </span>
            </div>
          )}

          {sessionNotice && (
            <div className="mb-5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="leading-relaxed">{sessionNotice}</span>
            </div>
          )}

          {!supabaseConfigured && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="mb-1 flex items-center gap-1.5 font-bold">
                <Info className="h-4 w-4 text-amber-600" />
                {isEn
                  ? "Supabase Not Connected (.env.local)"
                  : "Chưa kết nối Supabase (.env.local)"}
              </div>
              <p className="leading-relaxed">
                {isEn ? (
                  <>
                    You can still try all Dashboard features, save sessions &amp; create shops in{" "}
                    <strong>Local Demo Mode</strong> right now.
                  </>
                ) : (
                  <>
                    Bạn vẫn có thể dùng thử toàn bộ tính năng Dashboard, lưu lịch sử &amp; tạo Shop ở{" "}
                    <strong>Chế độ Cục bộ</strong> ngay bây giờ.
                  </>
                )}
              </p>
              <Link
                href="/dashboard"
                prefetch={false}
                className="mt-3 inline-flex items-center gap-1 font-bold text-slate-900 underline"
              >
                {isEn ? "Open Dashboard (Local Mode)" : "Vào Dashboard (Chế độ Cục bộ)"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}

          {mode !== "forgot" ? (
            <div className="soisan-segmented-track mb-5 flex rounded-xl border p-1">
              <button
                type="button"
                disabled={isSyncBusy}
                onClick={() => switchMode("login")}
                className={`min-h-[40px] flex-1 rounded-lg py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0 ${
                  mode === "login"
                    ? "soisan-segmented-active shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {isEn ? "Sign In" : "Đăng nhập"}
              </button>
              <button
                type="button"
                disabled={isSyncBusy}
                onClick={() => switchMode("signup")}
                className={`min-h-[40px] flex-1 rounded-lg py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0 ${
                  mode === "signup"
                    ? "soisan-segmented-active shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {isEn ? "Sign Up" : "Đăng ký mới"}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isSyncBusy}
              onClick={() => switchMode("login", { preserveEmail: true })}
              className="mb-4 inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isEn ? "Back to Sign In" : "Quay lại đăng nhập"}
            </button>
          )}

          <div key={mode} className="soisan-tab-enter">
          {mode !== "forgot" && (
            <div className="mb-5">
              <GoogleSignInButton
                mode={mode}
                disabled={isSyncBusy || !supabaseConfigured}
                loading={googleLoading}
                onClick={handleGoogleSignIn}
              />

              <div className="relative my-4 flex items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  {isEn ? "or use Email & Password" : "hoặc dùng Email & Mật khẩu"}
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
            </div>
          )}

          <form
            noValidate
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-4"
          >
            {mode === "signup" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {isEn ? "Shop Owner / Accountant Name" : "Tên chủ shop / Kế toán"}
                </label>
                <input
                  type="text"
                  required
                  minLength={AUTH_FULL_NAME_MIN}
                  maxLength={AUTH_FULL_NAME_MAX}
                  disabled={isSyncBusy}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={isEn ? "e.g. Alex Nguyen" : "VD: Nguyễn Minh Anh"}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  maxLength={254}
                  disabled={isSyncBusy}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="shop@domain.vn"
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>

            {mode !== "forgot" && (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? "Password" : "Mật khẩu"}
                  </label>
                  {mode === "login" && (
                    <button
                      type="button"
                      disabled={isSyncBusy}
                      onClick={() =>
                        switchMode("forgot", { preserveEmail: true })
                      }
                      className="inline-flex items-center py-2 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 hover:underline disabled:cursor-not-allowed disabled:opacity-60 sm:py-0"
                    >
                      {isEn ? "Forgot password?" : "Quên mật khẩu?"}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required
                    minLength={AUTH_PASSWORD_MIN}
                    maxLength={AUTH_PASSWORD_MAX}
                    disabled={isSyncBusy}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isEn ? "Minimum 6 characters" : "Tối thiểu 6 ký tự"}
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="leading-relaxed">{error}</span>
                </div>

                {suggestedAction === "google_signin" && (
                  <div className="flex flex-wrap gap-2 pl-6">
                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-800 shadow-2xs hover:bg-slate-50"
                    >
                      <GoogleLogoSvg />
                      {isEn ? "Continue with Google" : "Đăng nhập nhanh với Google"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        switchMode("forgot", { preserveEmail: true })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2.5 py-1.5 text-[11px] font-bold text-rose-800 hover:bg-rose-200"
                    >
                      {isEn ? "Set a password" : "Đặt mật khẩu riêng"}
                    </button>
                  </div>
                )}

                {suggestedAction === "switch_login" && (
                  <div className="flex flex-wrap gap-2 pl-6">
                    <button
                      type="button"
                      onClick={() =>
                        switchMode("login", { preserveEmail: true })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                    >
                      {isEn ? "Switch to Sign In" : "Chuyển sang Đăng nhập"}
                      <ArrowRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        switchMode("forgot", { preserveEmail: true })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      {isEn ? "Forgot password?" : "Quên mật khẩu?"}
                    </button>
                  </div>
                )}

                {suggestedAction === "resend_verification" && (
                  <div className="pl-6">
                    <button
                      type="button"
                      disabled={resendingEmail}
                      onClick={() => void handleResendVerification()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" />
                      {resendingEmail
                        ? isEn
                          ? "Resending..."
                          : "Đang gửi lại..."
                        : isEn
                          ? "Resend Verification Email"
                          : "Gửi lại email xác minh"}
                    </button>
                  </div>
                )}

                {suggestedAction === "forgot_password" && (
                  <div className="pl-6">
                    <button
                      type="button"
                      onClick={() =>
                        switchMode("forgot", { preserveEmail: true })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50"
                    >
                      {isEn ? "Reset Password Now" : "Đặt lại mật khẩu ngay"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {message && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="leading-relaxed">{message}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSyncBusy || !supabaseConfigured}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading || redirecting
                ? isEn
                  ? "Processing..."
                  : "Đang xử lý..."
                : mode === "login"
                  ? isEn
                    ? "Sign In"
                    : "Đăng nhập"
                  : mode === "signup"
                    ? isEn
                      ? "Create Account"
                      : "Tạo tài khoản"
                    : isEn
                      ? "Send Password Reset Link"
                      : "Gửi link đặt lại mật khẩu"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
          </div>
        </div>
      </main>
    </div>
  );
}
