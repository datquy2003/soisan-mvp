/**
 * Pure, framework-agnostic route-guard policy matrix for SoiSàn.
 * Governs every route across all 5 auth states so Middleware and Server Components
 * enforce identical, unit-tested access controls with zero leaks.
 */

export type RouteAuthState =
  | "guest"
  | "active_user"
  | "active_superadmin"
  | "banned"
  | "deleted_or_invalid";

export interface RoutePolicyInput {
  pathname: string;
  authState: RouteAuthState;
  hasPwResetGate: boolean;
  hasLinkExpiredGate: boolean;
  hasAuthNoticeGate: boolean;
  hasPendingRecoveryGate: boolean;
  hasBannedGate?: boolean;
  hasGoogleOidcGate?: boolean;
}

export interface RoutePolicyDecision {
  action: "allow" | "redirect";
  redirectTo?: string;
  clearAuthCookies?: boolean;
}

function isUserProtectedPath(pathname: string): boolean {
  return (
    pathname === "/profile" ||
    pathname.startsWith("/profile/") ||
    pathname.startsWith("/shops/") ||
    pathname === "/shops" ||
    pathname.startsWith("/audit/") ||
    pathname === "/audit"
  );
}

function isAuthSystemEndpoint(pathname: string): boolean {
  return (
    pathname.startsWith("/api/") ||
    pathname === "/auth/confirm" ||
    pathname === "/auth/callback"
  );
}

export function evaluateMiddlewareRoutePolicy(
  input: RoutePolicyInput
): RoutePolicyDecision {
  const {
    authState,
    hasPwResetGate,
    hasLinkExpiredGate,
    hasAuthNoticeGate,
    hasPendingRecoveryGate,
    hasBannedGate = false,
    hasGoogleOidcGate = false,
  } = input;
  const pathname = (input.pathname.split("?")[0] || "/").trim();

  if (isAuthSystemEndpoint(pathname)) {
    return { action: "allow" };
  }

  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const isBanned = pathname === "/banned" || pathname.startsWith("/banned/");
  const isLogin = pathname === "/login" || pathname.startsWith("/login/");
  const isResetPassword =
    pathname === "/reset-password" || pathname.startsWith("/reset-password/");
  const isLinkExpired =
    pathname === "/link-expired" || pathname.startsWith("/link-expired/");
  const isAuthNotice =
    pathname === "/auth/notice" || pathname.startsWith("/auth/notice/");
  const isSwitchConfirm =
    pathname === "/auth/switch-confirm" ||
    pathname.startsWith("/auth/switch-confirm/");
  const isGoogleCallback =
    pathname === "/auth/google-callback" ||
    pathname.startsWith("/auth/google-callback/");
  const isDashboard =
    pathname === "/dashboard" || pathname.startsWith("/dashboard/");

  // 1. Deleted or invalid session cookie: wipe stale cookies immediately!
  if (authState === "deleted_or_invalid") {
    if (isResetPassword) {
      return hasPwResetGate
        ? { action: "allow", clearAuthCookies: true }
        : {
            action: "redirect",
            redirectTo: "/login",
            clearAuthCookies: true,
          };
    }
    if (isGoogleCallback) {
      return hasGoogleOidcGate
        ? { action: "allow", clearAuthCookies: true }
        : {
            action: "redirect",
            redirectTo: "/login",
            clearAuthCookies: true,
          };
    }
    if (isLinkExpired) {
      return hasLinkExpiredGate
        ? { action: "allow", clearAuthCookies: true }
        : { action: "redirect", redirectTo: "/", clearAuthCookies: true };
    }
    if (
      isAdmin ||
      isBanned ||
      isDashboard ||
      isUserProtectedPath(pathname) ||
      isAuthNotice ||
      isSwitchConfirm
    ) {
      return {
        action: "redirect",
        redirectTo: "/login?reason=account_removed",
        clearAuthCookies: true,
      };
    }
    return { action: "allow", clearAuthCookies: true };
  }

  // 2. Banned account: locked strictly to `/banned` (cannot use any other page)
  if (authState === "banned") {
    if (isBanned) {
      return { action: "allow" };
    }
    return { action: "redirect", redirectTo: "/banned" };
  }

  // 3. Guest (unauthenticated)
  if (authState === "guest") {
    if (isBanned) {
      return hasBannedGate
        ? { action: "allow" }
        : { action: "redirect", redirectTo: "/login" };
    }
    if (isAdmin || isUserProtectedPath(pathname)) {
      return { action: "redirect", redirectTo: "/login" };
    }
    if (isAuthNotice || isSwitchConfirm) {
      return { action: "redirect", redirectTo: "/login" };
    }
    if (isGoogleCallback) {
      return hasGoogleOidcGate
        ? { action: "allow" }
        : { action: "redirect", redirectTo: "/login" };
    }
    if (isResetPassword) {
      return hasPwResetGate
        ? { action: "allow" }
        : { action: "redirect", redirectTo: "/login" };
    }
    if (isLinkExpired) {
      return hasLinkExpiredGate
        ? { action: "allow" }
        : { action: "redirect", redirectTo: "/" };
    }
    return { action: "allow" };
  }

  // 4. Active logged-in User or Superadmin
  if (isAdmin && authState !== "active_superadmin") {
    return { action: "redirect", redirectTo: "/dashboard" };
  }
  if (isBanned || isLogin || isResetPassword || isGoogleCallback) {
    return { action: "redirect", redirectTo: "/dashboard" };
  }
  if (isLinkExpired) {
    return hasLinkExpiredGate
      ? { action: "allow" }
      : { action: "redirect", redirectTo: "/dashboard" };
  }
  if (isAuthNotice) {
    return hasAuthNoticeGate
      ? { action: "allow" }
      : { action: "redirect", redirectTo: "/dashboard" };
  }
  if (isSwitchConfirm) {
    return hasPendingRecoveryGate
      ? { action: "allow" }
      : { action: "redirect", redirectTo: "/dashboard" };
  }

  return { action: "allow" };
}
