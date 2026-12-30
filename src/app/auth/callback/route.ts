import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { FRESH_AUTH_COOKIE_NAME } from "@/lib/auth/session-cookies";
import { BAN_CHECK_COOKIE } from "@/lib/security/ban-cookie";
import {
  AUTH_FLASH_COOKIE,
  AUTH_FLASH_TTL_MS,
  AUTH_NOTICE_GATE_COOKIE,
  AUTH_NOTICE_GATE_TTL_MS,
  buildGateCookieOptions,
  generateRandomJti,
  getAuthGateSecret,
  HEADER_SNAPSHOT_COOKIE,
  LINK_EXPIRED_GATE_COOKIE,
  LINK_EXPIRED_GATE_TTL_MS,
  PW_RESET_GATE_COOKIE,
  PW_RESET_GATE_TTL_MS,
  signGateToken,
} from "@/lib/security/auth-gates";
import {
  resolveTrustedAppOrigin,
  sanitizeNextPath,
} from "@/lib/security/url-safety";

function resolveCallbackOrigin(request: Request): string {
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

async function redirectExpired(
  origin: string,
  kind: "signup" | "recovery" | "generic",
  secret: string | null
): Promise<NextResponse> {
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
      isSecure: origin.startsWith("https://"),
      maxAgeSeconds: Math.floor(LINK_EXPIRED_GATE_TTL_MS / 1000),
    })
  );
  return res;
}

export async function HEAD() {
  return new NextResponse(null, { status: 204 });
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = resolveCallbackOrigin(request);
  const isSecure = origin.startsWith("https://");
  const secret = getAuthGateSecret();

  // Forward token_hash callbacks directly to `/auth/confirm`
  const tokenHash = searchParams.get("token_hash");
  const otpType = searchParams.get("type");
  if (tokenHash && otpType) {
    const confirmUrl = new URL("/auth/confirm", origin);
    confirmUrl.searchParams.set("token_hash", tokenHash);
    confirmUrl.searchParams.set("type", otpType);
    return NextResponse.redirect(confirmUrl);
  }

  const next = sanitizeNextPath(searchParams.get("next"));
  const intent = searchParams.get("intent");
  const isRecoveryIntent = next === "/reset-password";
  const isSignupIntent = intent === "signup";
  const expiredKind: "signup" | "recovery" | "generic" = isRecoveryIntent
    ? "recovery"
    : isSignupIntent
      ? "signup"
      : "generic";

  // Supabase sends ?error=access_denied&error_code=otp_expired when an email link is expired or clicked twice
  const errorParam = searchParams.get("error");
  const errorCode = searchParams.get("error_code");
  if (errorParam || errorCode) {
    return redirectExpired(origin, expiredKind, secret);
  }

  const code = searchParams.get("code");
  if (!code) {
    return redirectExpired(origin, expiredKind, secret);
  }

  const supabase = await getSupabaseServerClient({ allowSessionClear: true });
  if (!supabase) {
    return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  }

  // Check if another user is already logged in before exchanging a signup code
  const {
    data: { user: existingSignedInUser },
  } = await supabase.auth.getUser();

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    return redirectExpired(origin, expiredKind, secret);
  }

  const admin = getSupabaseAdminClient();
  const dbClient = admin ?? supabase;

  const { data: profile } = await dbClient
    .from("profiles")
    .select("is_banned, full_name")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profile?.is_banned) {
    await supabase.auth.signOut({ scope: "local" });
    const bannedRedirect = NextResponse.redirect(
      `${origin}/login?error=account_banned`
    );
    bannedRedirect.cookies.delete(BAN_CHECK_COOKIE);
    bannedRedirect.cookies.delete(HEADER_SNAPSHOT_COOKIE);
    bannedRedirect.cookies.delete(FRESH_AUTH_COOKIE_NAME);
    return bannedRedirect;
  }

  // Legacy PKCE password recovery flow: immediately revoke full session cookie and
  // mint the strictly scoped one-time `soisan_pw_reset_gate` cookie instead!
  if (isRecoveryIntent && secret) {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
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
    const expiredOpts = {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
      sameSite: "lax" as const,
      secure: isSecure,
    };
    res.cookies.set(HEADER_SNAPSHOT_COOKIE, "", { ...expiredOpts, httpOnly: true });
    res.cookies.set(BAN_CHECK_COOKIE, "", { ...expiredOpts, httpOnly: true });
    for (const c of request.cookies.getAll()) {
      if (c.name.startsWith("sb-")) {
        res.cookies.set(c.name, "", expiredOpts);
      }
    }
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

  // Legacy PKCE signup email verification: sign out transient session and show verified banner cleanly
  if (isSignupIntent && secret) {
    if (existingSignedInUser && existingSignedInUser.id !== data.user.id) {
      const noticeToken = await signGateToken({
        scope: AUTH_NOTICE_GATE_COOKIE,
        data: {
          kind: "verified_while_signed_in" as const,
          targetEmail: data.user.email ?? "",
          currentEmail: existingSignedInUser.email ?? "",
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

    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    const flashToken = await signGateToken({
      scope: AUTH_FLASH_COOKIE,
      data: {
        kind: "email_verified" as const,
        email: data.user.email ?? "",
      },
      ttlMs: AUTH_FLASH_TTL_MS,
      secret,
    });
    const res = NextResponse.redirect(`${origin}/login`);
    const expiredOpts = {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
      sameSite: "lax" as const,
      secure: isSecure,
    };
    res.cookies.set(HEADER_SNAPSHOT_COOKIE, "", { ...expiredOpts, httpOnly: true });
    for (const c of request.cookies.getAll()) {
      if (c.name.startsWith("sb-")) {
        res.cookies.set(c.name, "", expiredOpts);
      }
    }
    res.cookies.set(
      AUTH_FLASH_COOKIE,
      flashToken,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(AUTH_FLASH_TTL_MS / 1000),
      })
    );
    return res;
  }

  // Standard OAuth callback: sync display name from Google metadata if profile only has email prefix
  const googleName =
    (data.user.user_metadata?.full_name as string | undefined) ??
    (data.user.user_metadata?.name as string | undefined);
  const emailPrefix = data.user.email?.split("@")[0] ?? "";
  if (
    admin &&
    googleName &&
    (!profile?.full_name || profile.full_name === emailPrefix)
  ) {
    await admin
      .from("profiles")
      .update({ full_name: googleName.trim().slice(0, 80) })
      .eq("id", data.user.id);
  }

  const successRedirect = NextResponse.redirect(`${origin}${next}`);
  successRedirect.cookies.set(FRESH_AUTH_COOKIE_NAME, "1", {
    path: "/",
    sameSite: "lax",
    httpOnly: false,
    maxAge: 45,
    secure: isSecure,
  });
  return successRedirect;
}
