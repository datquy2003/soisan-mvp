import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createStatelessSupabaseAnonClient } from "@/lib/supabase/stateless";
import { resolveTrustedAppOrigin } from "@/lib/security/url-safety";
import {
  AUTH_FLASH_COOKIE,
  AUTH_FLASH_TTL_MS,
  AUTH_NOTICE_GATE_COOKIE,
  AUTH_NOTICE_GATE_TTL_MS,
  buildGateCookieOptions,
  generateRandomJti,
  getAuthGateSecret,
  LINK_EXPIRED_GATE_COOKIE,
  LINK_EXPIRED_GATE_TTL_MS,
  PENDING_RECOVERY_COOKIE,
  PENDING_RECOVERY_TTL_MS,
  PW_RESET_GATE_COOKIE,
  PW_RESET_GATE_TTL_MS,
  signGateToken,
} from "@/lib/security/auth-gates";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "email",
  "recovery",
  "invite",
  "email_change",
]);

function resolveOrigin(request: Request): string {
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredOrigin) {
    return resolveTrustedAppOrigin(request.url, configuredOrigin);
  }
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (forwardedHost && process.env.NODE_ENV === "production") {
    return resolveTrustedAppOrigin(`${forwardedProto}://${forwardedHost}`);
  }
  return new URL(request.url).origin;
}

async function redirectToLinkExpired(
  origin: string,
  kind: "signup" | "recovery" | "generic",
  secret: string | null
): Promise<NextResponse> {
  const isSecure = origin.startsWith("https://");
  if (!secret) {
    return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  }
  const token = await signGateToken({
    scope: LINK_EXPIRED_GATE_COOKIE,
    data: { kind },
    ttlMs: LINK_EXPIRED_GATE_TTL_MS,
    secret,
  });
  const res = NextResponse.redirect(`${origin}/link-expired`);
  res.cookies.set(
    LINK_EXPIRED_GATE_COOKIE,
    token,
    buildGateCookieOptions({
      isSecure,
      maxAgeSeconds: Math.floor(LINK_EXPIRED_GATE_TTL_MS / 1000),
    })
  );
  return res;
}

/**
 * Explicitly ignore HEAD requests so email security scanners / link prefetchers
 * never accidentally consume one-time OTP tokens before the human clicks.
 */
export async function HEAD() {
  return new NextResponse(null, { status: 204 });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = resolveOrigin(request);
  const isSecure = origin.startsWith("https://");
  const secret = getAuthGateSecret();

  const tokenHash = searchParams.get("token_hash")?.trim() ?? "";
  const rawType = searchParams.get("type")?.trim() ?? "";
  const isRecovery = rawType === "recovery";
  const expiredKind: "signup" | "recovery" = isRecovery ? "recovery" : "signup";

  if (!tokenHash || !ALLOWED_OTP_TYPES.has(rawType as EmailOtpType)) {
    return redirectToLinkExpired(origin, expiredKind, secret);
  }

  const otpType = rawType as EmailOtpType;
  const stateless = createStatelessSupabaseAnonClient();
  const admin = getSupabaseAdminClient();
  if (!stateless) {
    return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  }

  // Detect whether this browser currently holds an active signed-in session (Account A)
  let activeUser: { id: string; email: string } | null = null;
  const sessionClient = await getSupabaseServerClient();
  if (sessionClient) {
    const {
      data: { user: currentUser },
    } = await sessionClient.auth.getUser();
    if (currentUser) {
      const db = admin ?? sessionClient;
      const { data: currentProfile } = await db
        .from("profiles")
        .select("id, email, is_banned")
        .eq("id", currentUser.id)
        .maybeSingle();
      if (currentProfile && !currentProfile.is_banned) {
        activeUser = {
          id: currentUser.id,
          email: String(currentProfile.email ?? currentUser.email ?? ""),
        };
      }
    }
  }

  // =========================================================================
  // FLOW A: Password Recovery Link (`type=recovery`)
  // =========================================================================
  if (isRecovery) {
    // Item 12B: If Account A is currently signed in, DO NOT consume token yet!
    // Seal token_hash in short-lived HttpOnly cookie and ask Account A to confirm sign-out first.
    if (activeUser && secret) {
      const pendingToken = await signGateToken({
        scope: PENDING_RECOVERY_COOKIE,
        data: {
          tokenHash,
          tokenType: "recovery" as const,
          currentUserId: activeUser.id,
          currentEmail: activeUser.email,
        },
        ttlMs: PENDING_RECOVERY_TTL_MS,
        secret,
      });
      const res = NextResponse.redirect(`${origin}/auth/switch-confirm`);
      res.cookies.set(
        PENDING_RECOVERY_COOKIE,
        pendingToken,
        buildGateCookieOptions({
          isSecure,
          maxAgeSeconds: Math.floor(PENDING_RECOVERY_TTL_MS / 1000),
        })
      );
      return res;
    }

    // Guest clicking recovery link: verify OTP strictly 1-time WITHOUT writing logged-in sb-* cookies
    const { data, error } = await stateless.auth.verifyOtp({
      token_hash: tokenHash,
      type: "recovery",
    });

    if (error || !data?.user) {
      return redirectToLinkExpired(origin, "recovery", secret);
    }

    if (admin) {
      const { data: targetProfile } = await admin
        .from("profiles")
        .select("is_banned")
        .eq("id", data.user.id)
        .maybeSingle();
      if (targetProfile?.is_banned) {
        return NextResponse.redirect(`${origin}/login?error=account_banned`);
      }
    }

    if (!secret) {
      return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
    }

    const resetGateToken = await signGateToken({
      scope: PW_RESET_GATE_COOKIE,
      data: {
        uid: data.user.id,
        email: data.user.email ?? "",
        jti: generateRandomJti(),
      },
      ttlMs: PW_RESET_GATE_TTL_MS,
      secret,
    });

    const res = NextResponse.redirect(`${origin}/reset-password`);
    res.cookies.set(
      PW_RESET_GATE_COOKIE,
      resetGateToken,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(PW_RESET_GATE_TTL_MS / 1000),
      })
    );
    return res;
  }

  // =========================================================================
  // FLOW B: Email Verification Link (`type=signup` / `email` / `invite`)
  // Verified via stateless client so Account A's cookies are NEVER overwritten!
  // =========================================================================
  const { data, error } = await stateless.auth.verifyOtp({
    token_hash: tokenHash,
    type: otpType,
  });

  if (error || !data?.user) {
    return redirectToLinkExpired(origin, "signup", secret);
  }

  const targetEmail = data.user.email ?? "";

  // Item 12A: Account A is currently signed in -> keep A's session intact and show
  // gated verification success page with 2 explicit choices!
  if (activeUser && secret) {
    const noticeToken = await signGateToken({
      scope: AUTH_NOTICE_GATE_COOKIE,
      data: {
        kind: "verified_while_signed_in" as const,
        targetEmail,
        currentEmail: activeUser.email,
      },
      ttlMs: AUTH_NOTICE_GATE_TTL_MS,
      secret,
    });
    const res = NextResponse.redirect(`${origin}/auth/notice`);
    res.cookies.set(
      AUTH_NOTICE_GATE_COOKIE,
      noticeToken,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(AUTH_NOTICE_GATE_TTL_MS / 1000),
      })
    );
    return res;
  }

  // Guest -> verified cleanly! Redirect to /login with server-signed green flash banner
  const res = NextResponse.redirect(`${origin}/login`);
  if (secret) {
    const flashToken = await signGateToken({
      scope: AUTH_FLASH_COOKIE,
      data: {
        kind: "email_verified" as const,
        email: targetEmail,
      },
      ttlMs: AUTH_FLASH_TTL_MS,
      secret,
    });
    res.cookies.set(
      AUTH_FLASH_COOKIE,
      flashToken,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(AUTH_FLASH_TTL_MS / 1000),
      })
    );
  }
  return res;
}
