import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  FRESH_AUTH_COOKIE_NAME,
  isPureAuthTokenClearBatch,
  toSessionCookieOptions,
} from "@/lib/auth/session-cookies";
import { BAN_CHECK_COOKIE } from "@/lib/security/ban-cookie";
import {
  AUTH_NOTICE_GATE_COOKIE,
  BANNED_GATE_COOKIE,
  BANNED_GATE_TTL_MS,
  buildGateCookieOptions,
  getAuthGateSecret,
  GOOGLE_OIDC_GATE_COOKIE,
  hasDeferredHeaderAvatar,
  HEADER_SNAPSHOT_COOKIE,
  HEADER_SNAPSHOT_INTERNAL_HEADER,
  HEADER_SNAPSHOT_TTL_MS,
  type HeaderSnapshotPayload,
  isAuthBannedError,
  isRefreshTokenRaceError,
  isTransientAuthError,
  LINK_EXPIRED_GATE_COOKIE,
  PENDING_RECOVERY_COOKIE,
  PW_RESET_GATE_COOKIE,
  resolveHeaderAvatarSrc,
  signGateToken,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import {
  evaluateMiddlewareRoutePolicy,
  type RouteAuthState,
} from "@/lib/security/route-policy";
import { evaluatePlanExpiry } from "@/lib/payments/vietqr";
import { resolveEffectiveAvatarUrl } from "@/lib/profile/validation";
import type { PlanTier, UserRole } from "@/lib/db/types";

function clearAllAuthCookies(
  request: NextRequest,
  response: NextResponse,
  isSecure: boolean
): void {
  const expiredOpts = {
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    sameSite: "lax" as const,
    secure: isSecure,
  };
  response.cookies.set(BAN_CHECK_COOKIE, "", { ...expiredOpts, httpOnly: true });
  response.cookies.set(HEADER_SNAPSHOT_COOKIE, "", {
    ...expiredOpts,
    httpOnly: true,
  });
  response.cookies.set(FRESH_AUTH_COOKIE_NAME, "", expiredOpts);
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) {
      response.cookies.set(cookie.name, "", expiredOpts);
    }
  }
}

function hasSupabaseTokenCookie(request: NextRequest): boolean {
  return request.cookies
    .getAll()
    .some(
      (c) =>
        Boolean(c.value) &&
        /^sb-[a-z0-9_-]+-auth-token(?:\.\d+)?$/i.test(c.name)
    );
}

export async function middleware(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.next();
  }

  const pathname = request.nextUrl.pathname;
  // API routes & auth callback/confirm handlers enforce their own guards directly
  if (
    pathname.startsWith("/api/") ||
    pathname === "/auth/confirm" ||
    pathname === "/auth/callback"
  ) {
    return NextResponse.next();
  }

  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";
  const secret = getAuthGateSecret();
  const nowMs = Date.now();

  // Verify special single-purpose route gate cookies in parallel (pure Web Crypto, ~0.2ms)
  const [
    pwResetGate,
    linkExpiredGate,
    authNoticeGate,
    pendingRecoveryGate,
    bannedGate,
    googleOidcGate,
  ] = await Promise.all([
    verifyGateToken({
      scope: PW_RESET_GATE_COOKIE,
      token: request.cookies.get(PW_RESET_GATE_COOKIE)?.value,
      secret,
      nowMs,
    }),
    verifyGateToken({
      scope: LINK_EXPIRED_GATE_COOKIE,
      token: request.cookies.get(LINK_EXPIRED_GATE_COOKIE)?.value,
      secret,
      nowMs,
    }),
    verifyGateToken({
      scope: AUTH_NOTICE_GATE_COOKIE,
      token: request.cookies.get(AUTH_NOTICE_GATE_COOKIE)?.value,
      secret,
      nowMs,
    }),
    verifyGateToken({
      scope: PENDING_RECOVERY_COOKIE,
      token: request.cookies.get(PENDING_RECOVERY_COOKIE)?.value,
      secret,
      nowMs,
    }),
    verifyGateToken({
      scope: BANNED_GATE_COOKIE,
      token: request.cookies.get(BANNED_GATE_COOKIE)?.value,
      secret,
      nowMs,
    }),
    verifyGateToken({
      scope: GOOGLE_OIDC_GATE_COOKIE,
      token: request.cookies.get(GOOGLE_OIDC_GATE_COOKIE)?.value,
      secret,
      nowMs,
    }),
  ]);

  const hasSbCookie = hasSupabaseTokenCookie(request);

  // Fast-path for confirmed unauthenticated visitors (~0ms network overhead!)
  if (!hasSbCookie) {
    const decision = evaluateMiddlewareRoutePolicy({
      pathname,
      authState: "guest",
      hasPwResetGate: Boolean(pwResetGate),
      hasLinkExpiredGate: Boolean(linkExpiredGate),
      hasAuthNoticeGate: Boolean(authNoticeGate),
      hasPendingRecoveryGate: Boolean(pendingRecoveryGate),
      hasBannedGate: Boolean(bannedGate),
      hasGoogleOidcGate: Boolean(googleOidcGate),
    });

    if (decision.action === "redirect" && decision.redirectTo) {
      const targetUrl = new URL(decision.redirectTo, request.url);
      const res = NextResponse.redirect(targetUrl);
      if (request.cookies.has(HEADER_SNAPSHOT_COOKIE)) {
        res.cookies.set(
          HEADER_SNAPSHOT_COOKIE,
          "",
          buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
        );
      }
      return res;
    }

    const cleanHeaders = new Headers(request.headers);
    cleanHeaders.delete(HEADER_SNAPSHOT_INTERNAL_HEADER);
    const nextRes = NextResponse.next({ request: { headers: cleanHeaders } });
    if (request.cookies.has(HEADER_SNAPSHOT_COOKIE)) {
      nextRes.cookies.set(
        HEADER_SNAPSHOT_COOKIE,
        "",
        buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
      );
    }
    return nextRes;
  }

  const sanitizedReqHeaders = new Headers(request.headers);
  sanitizedReqHeaders.delete(HEADER_SNAPSHOT_INTERNAL_HEADER);
  let supabaseResponse = NextResponse.next({
    request: { headers: sanitizedReqHeaders },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          if (isPureAuthTokenClearBatch(cookiesToSet)) {
            return;
          }
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          const refreshedHeaders = new Headers(request.headers);
          refreshedHeaders.delete(HEADER_SNAPSHOT_INTERNAL_HEADER);
          supabaseResponse = NextResponse.next({
            request: { headers: refreshedHeaders },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(
              name,
              value,
              toSessionCookieOptions(value, options)
            )
          );
        },
      },
    }
  );

  const isPrefetchRequest =
    request.headers.get("purpose") === "prefetch" ||
    request.headers.get("next-router-prefetch") === "1" ||
    request.headers.get("x-middleware-prefetch") === "1";

  // Authoritative server verification: catches deleted users & revoked tokens immediately
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  let authState: RouteAuthState = "deleted_or_invalid";
  let headerSnapshot: HeaderSnapshotPayload | null = null;
  let bannedByAuthLayer = false;

  if (
    authErr &&
    (isTransientAuthError(authErr) ||
      isRefreshTokenRaceError(authErr) ||
      (isPrefetchRequest && !isAuthBannedError(authErr)))
  ) {
    // Transient Supabase / network error, concurrent 1-hour JWT refresh-token race
    // against Chrome's autoRefreshToken, or background RSC prefetch: preserve existing
    // browser cookies rather than overwriting a freshly rotated token!
    return supabaseResponse;
  }

  if (authErr && isAuthBannedError(authErr)) {
    // GoTrue rejected the JWT immediately because Admin set `ban_duration`
    authState = "banned";
    bannedByAuthLayer = true;
  } else if (!authErr && user) {
    // Live Primary-Key lookup on profiles (~3-8ms): ZERO 45s stale cache so Admin ban/delete kicks instantly!
    const { data: profile, error: profErr } = await supabase
      .from("profiles")
      .select(
        "id, email, full_name, avatar_url, role, is_banned, plan_tier, plan_expires_at"
      )
      .eq("id", user.id)
      .maybeSingle();

    if (profErr && !profile) {
      // Transient DB lookup error: preserve cookies instead of falsely kicking active session
      return supabaseResponse;
    }

    if (!profile) {
      authState = "deleted_or_invalid";
    } else if (profile.is_banned) {
      authState = "banned";
    } else {
      const role: UserRole =
        profile.role === "superadmin" ? "superadmin" : "user";
      authState = role === "superadmin" ? "active_superadmin" : "active_user";

      const evalPlan = evaluatePlanExpiry({
        planTier: (profile.plan_tier as PlanTier) ?? "free",
        role,
        planExpiresAt: (profile.plan_expires_at as string | null) ?? null,
      });

      const oauthAvatar =
        (user.user_metadata?.avatar_url as string | undefined) ??
        (user.user_metadata?.picture as string | undefined) ??
        null;
      const effectiveAvatar = resolveEffectiveAvatarUrl({
        profileAvatarUrl: profile.avatar_url as string | null | undefined,
        oauthAvatarUrl: oauthAvatar,
        avatarRemovedFlag: Boolean(user.user_metadata?.avatar_removed),
      });

      headerSnapshot = {
        uid: user.id,
        n: String(profile.full_name ?? profile.email?.split("@")[0] ?? "Chủ Shop").slice(
          0,
          80
        ),
        e: String(profile.email ?? user.email ?? "").slice(0, 120),
        t: evalPlan.effectiveTier,
        r: role,
        a: resolveHeaderAvatarSrc(user.id, effectiveAvatar),
        ha: hasDeferredHeaderAvatar(effectiveAvatar, user.id),
      };
    }
  }

  const decision = evaluateMiddlewareRoutePolicy({
    pathname,
    authState,
    hasPwResetGate: Boolean(pwResetGate),
    hasLinkExpiredGate: Boolean(linkExpiredGate),
    hasAuthNoticeGate: Boolean(authNoticeGate),
    hasPendingRecoveryGate: Boolean(pendingRecoveryGate),
    hasBannedGate: Boolean(bannedGate),
    hasGoogleOidcGate: Boolean(googleOidcGate),
  });

  if (decision.action === "redirect" && decision.redirectTo) {
    const redirectRes = NextResponse.redirect(
      new URL(decision.redirectTo, request.url)
    );
    if (
      (authState === "active_user" || authState === "active_superadmin") &&
      request.cookies.has(GOOGLE_OIDC_GATE_COOKIE)
    ) {
      redirectRes.cookies.set(
        GOOGLE_OIDC_GATE_COOKIE,
        "",
        buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
      );
    }
    if (decision.clearAuthCookies) {
      clearAllAuthCookies(request, redirectRes, isSecure);
    } else if (authState === "banned") {
      if (bannedByAuthLayer) {
        clearAllAuthCookies(request, redirectRes, isSecure);
      } else {
        redirectRes.cookies.set(
          HEADER_SNAPSHOT_COOKIE,
          "",
          buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
        );
        redirectRes.cookies.delete(BAN_CHECK_COOKIE);
      }
      if (secret) {
        const banGateTok = await signGateToken({
          scope: BANNED_GATE_COOKIE,
          data: { banned: true },
          ttlMs: BANNED_GATE_TTL_MS,
          secret,
          nowMs,
        });
        redirectRes.cookies.set(
          BANNED_GATE_COOKIE,
          banGateTok,
          buildGateCookieOptions({
            isSecure,
            maxAgeSeconds: Math.floor(BANNED_GATE_TTL_MS / 1000),
          })
        );
      }
    }
    return redirectRes;
  }

  if (decision.clearAuthCookies) {
    clearAllAuthCookies(request, supabaseResponse, isSecure);
  } else if (headerSnapshot && secret) {
    const signedHdr = await signGateToken({
      scope: HEADER_SNAPSHOT_COOKIE,
      data: headerSnapshot,
      ttlMs: HEADER_SNAPSHOT_TTL_MS,
      secret,
      nowMs,
    });
    // Forward the freshly signed header snapshot straight into the CURRENT SSR render
    // (preserving any refreshed Supabase auth cookies) so RootLayout NEVER renders a stale avatar/plan!
    const forwardHeaders = new Headers(request.headers);
    forwardHeaders.set(HEADER_SNAPSHOT_INTERNAL_HEADER, signedHdr);
    const existingCookies = supabaseResponse.cookies.getAll();
    supabaseResponse = NextResponse.next({
      request: { headers: forwardHeaders },
    });
    for (const c of existingCookies) {
      supabaseResponse.cookies.set(c);
    }
    supabaseResponse.cookies.set(
      HEADER_SNAPSHOT_COOKIE,
      signedHdr,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(HEADER_SNAPSHOT_TTL_MS / 1000),
      })
    );
    if (request.cookies.has(BANNED_GATE_COOKIE)) {
      supabaseResponse.cookies.set(
        BANNED_GATE_COOKIE,
        "",
        buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
      );
    }
    if (request.cookies.has(GOOGLE_OIDC_GATE_COOKIE)) {
      supabaseResponse.cookies.set(
        GOOGLE_OIDC_GATE_COOKIE,
        "",
        buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
      );
    }
  } else if (authState === "banned") {
    if (bannedByAuthLayer) {
      clearAllAuthCookies(request, supabaseResponse, isSecure);
    } else {
      supabaseResponse.cookies.set(
        HEADER_SNAPSHOT_COOKIE,
        "",
        buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
      );
    }
    if (secret) {
      const banGateTok = await signGateToken({
        scope: BANNED_GATE_COOKIE,
        data: { banned: true },
        ttlMs: BANNED_GATE_TTL_MS,
        secret,
        nowMs,
      });
      supabaseResponse.cookies.set(
        BANNED_GATE_COOKIE,
        banGateTok,
        buildGateCookieOptions({
          isSecure,
          maxAgeSeconds: Math.floor(BANNED_GATE_TTL_MS / 1000),
        })
      );
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|[^/]+\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
