import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { FRESH_AUTH_COOKIE_NAME } from "@/lib/auth/session-cookies";
import { BAN_CHECK_COOKIE } from "@/lib/security/ban-cookie";
import {
  BANNED_GATE_COOKIE,
  BANNED_GATE_TTL_MS,
  buildGateCookieOptions,
  getAuthGateSecret,
  hasDeferredHeaderAvatar,
  HEADER_SNAPSHOT_COOKIE,
  HEADER_SNAPSHOT_TTL_MS,
  type HeaderSnapshotPayload,
  isAuthBannedError,
  isRefreshTokenRaceError,
  isTransientAuthError,
  resolveHeaderAvatarSrc,
  signGateToken,
} from "@/lib/security/auth-gates";
import { evaluatePlanExpiry } from "@/lib/payments/vietqr";
import { resolveEffectiveAvatarUrl } from "@/lib/profile/validation";
import type { PlanTier, UserRole } from "@/lib/db/types";

function hasSbToken(request: NextRequest): boolean {
  return request.cookies
    .getAll()
    .some(
      (c) =>
        Boolean(c.value) &&
        /^sb-[a-z0-9_-]+-auth-token(?:\.\d+)?$/i.test(c.name)
    );
}

function wipeSessionCookies(
  request: NextRequest,
  res: NextResponse,
  isSecure: boolean
): void {
  const expiredOpts = {
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    sameSite: "lax" as const,
    secure: isSecure,
  };
  res.cookies.set(BAN_CHECK_COOKIE, "", { ...expiredOpts, httpOnly: true });
  res.cookies.set(HEADER_SNAPSHOT_COOKIE, "", {
    ...expiredOpts,
    httpOnly: true,
  });
  res.cookies.set(FRESH_AUTH_COOKIE_NAME, "", expiredOpts);
  for (const c of request.cookies.getAll()) {
    if (c.name.startsWith("sb-")) {
      res.cookies.set(c.name, "", expiredOpts);
    }
  }
}

/**
 * Ultra-fast live session validity check used by SessionLifecycleGuard on
 * client-side SPA tab navigation & tab focus so Admin ban/delete kicks active
 * users immediately without waiting for an F5 reload.
 */
export async function GET(request: NextRequest) {
  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";

  if (!hasSbToken(request)) {
    return NextResponse.json({ ok: true, status: "guest" as const });
  }

  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json({ ok: true, status: "guest" as const });
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  const secret = getAuthGateSecret();

  if (authErr && isAuthBannedError(authErr)) {
    const res = NextResponse.json({ ok: true, status: "banned" as const });
    wipeSessionCookies(request, res, isSecure);
    if (secret) {
      const banGate = await signGateToken({
        scope: BANNED_GATE_COOKIE,
        data: { banned: true },
        ttlMs: BANNED_GATE_TTL_MS,
        secret,
      });
      res.cookies.set(
        BANNED_GATE_COOKIE,
        banGate,
        buildGateCookieOptions({
          isSecure,
          maxAgeSeconds: Math.floor(BANNED_GATE_TTL_MS / 1000),
        })
      );
    }
    return res;
  }

  if (authErr && isTransientAuthError(authErr)) {
    // Transient network / 5xx hiccup (e.g. mobile 5G wake-up): never wipe valid cookies!
    return NextResponse.json(
      { ok: false, transient: true },
      { status: 503 }
    );
  }

  if (authErr && isRefreshTokenRaceError(authErr)) {
    // Concurrent 1-hour JWT refresh-token rotation race against Chrome's autoRefreshToken:
    // NEVER wipe cookies on the server response (which would overwrite Chrome's new cookie);
    // instruct client to confirm smoothly via its own single-tab browser mutex.
    return NextResponse.json({ ok: true, status: "refresh_race" as const });
  }

  if (authErr || !user) {
    const code = (authErr?.code ?? "").toLowerCase();
    const msg = (authErr?.message ?? "").toLowerCase();
    const isAuthoritativeUserDeleted =
      code === "user_not_found" ||
      msg.includes("user from sub claim in jwt does not exist");
    if (isAuthoritativeUserDeleted) {
      const res = NextResponse.json({ ok: true, status: "deleted" as const });
      wipeSessionCookies(request, res, isSecure);
      return res;
    }
    // Session ended or token stale without confirming user deletion: do NOT wipe cookies
    // blindly from a background status probe; let the browser client verify via its mutex.
    return NextResponse.json({ ok: true, status: "unauthenticated" as const });
  }

  const db = admin ?? supabase;
  const { data: profile, error: profErr } = await db
    .from("profiles")
    .select(
      "id, email, full_name, avatar_url, role, is_banned, plan_tier, plan_expires_at"
    )
    .eq("id", user.id)
    .maybeSingle();

  if (profErr && !profile) {
    return NextResponse.json(
      { ok: false, transient: true },
      { status: 503 }
    );
  }

  if (!profile) {
    const res = NextResponse.json({ ok: true, status: "deleted" as const });
    wipeSessionCookies(request, res, isSecure);
    return res;
  }

  if (profile.is_banned) {
    const res = NextResponse.json({ ok: true, status: "banned" as const });
    res.cookies.set(
      HEADER_SNAPSHOT_COOKIE,
      "",
      buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
    );
    if (secret) {
      const banGate = await signGateToken({
        scope: BANNED_GATE_COOKIE,
        data: { banned: true },
        ttlMs: BANNED_GATE_TTL_MS,
        secret,
      });
      res.cookies.set(
        BANNED_GATE_COOKIE,
        banGate,
        buildGateCookieOptions({
          isSecure,
          maxAgeSeconds: Math.floor(BANNED_GATE_TTL_MS / 1000),
        })
      );
    }
    return res;
  }

  const role: UserRole = profile.role === "superadmin" ? "superadmin" : "user";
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

  const header: HeaderSnapshotPayload = {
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

  const res = NextResponse.json({
    ok: true,
    status: "active" as const,
    role,
    planTier: evalPlan.effectiveTier,
    planExpiresAt: evalPlan.isExpired
      ? null
      : ((profile.plan_expires_at as string | null) ?? null),
  });

  if (secret) {
    const signedHdr = await signGateToken({
      scope: HEADER_SNAPSHOT_COOKIE,
      data: header,
      ttlMs: HEADER_SNAPSHOT_TTL_MS,
      secret,
    });
    res.cookies.set(
      HEADER_SNAPSHOT_COOKIE,
      signedHdr,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(HEADER_SNAPSHOT_TTL_MS / 1000),
      })
    );
  }

  return res;
}
