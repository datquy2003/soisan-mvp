import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { FRESH_AUTH_COOKIE_NAME } from "@/lib/auth/session-cookies";
import { BAN_CHECK_COOKIE } from "@/lib/security/ban-cookie";
import {
  AUTH_NOTICE_GATE_COOKIE,
  BANNED_GATE_COOKIE,
  GOOGLE_OIDC_GATE_COOKIE,
  HEADER_SNAPSHOT_COOKIE,
  PENDING_RECOVERY_COOKIE,
} from "@/lib/security/auth-gates";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";

/**
 * Server-side clean signout endpoint: revokes SSR Supabase session AND explicitly
 * deletes every sb-* auth cookie + middleware cache cookies so zero auth cookies remain.
 */
export async function POST(request: NextRequest) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const supabase = await getSupabaseServerClient({ allowSessionClear: true });
  if (supabase) {
    // Strictly revoke ONLY the current device/browser session so signing out on one device
    // never disconnects the user's other active devices (e.g. iPhone Safari vs laptop).
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }

  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";

  const res = NextResponse.json({ ok: true, signedOut: true });
  const expiredOpts = {
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    sameSite: "lax" as const,
    secure: isSecure,
  };
  res.cookies.set(BAN_CHECK_COOKIE, "", { ...expiredOpts, httpOnly: true });
  res.cookies.set(HEADER_SNAPSHOT_COOKIE, "", { ...expiredOpts, httpOnly: true });
  res.cookies.set(AUTH_NOTICE_GATE_COOKIE, "", { ...expiredOpts, httpOnly: true });
  res.cookies.set(PENDING_RECOVERY_COOKIE, "", { ...expiredOpts, httpOnly: true });
  res.cookies.set(BANNED_GATE_COOKIE, "", { ...expiredOpts, httpOnly: true });
  res.cookies.set(GOOGLE_OIDC_GATE_COOKIE, "", { ...expiredOpts, httpOnly: true });
  res.cookies.set(FRESH_AUTH_COOKIE_NAME, "", expiredOpts);

  // Explicitly wipe any Supabase auth cookies (including chunked sb-*-auth-token.0/.1)
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) {
      res.cookies.set(cookie.name, "", expiredOpts);
    }
  }

  return res;
}
