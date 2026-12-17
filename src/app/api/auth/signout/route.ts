import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { FRESH_AUTH_COOKIE_NAME } from "@/lib/auth/session-cookies";
import { BAN_CHECK_COOKIE } from "@/lib/security/ban-cookie";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";

/**
 * Server-side clean signout endpoint: revokes SSR Supabase session AND explicitly
 * deletes every sb-* auth cookie + middleware cache cookies so zero auth cookies remain.
 */
export async function POST(request: NextRequest) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const supabase = await getSupabaseServerClient();
  if (supabase) {
    await supabase.auth.signOut().catch(() => undefined);
  }

  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";

  const res = NextResponse.json({ ok: true, signedOut: true });
  const expiredOpts = {
    path: "/",
    maxAge: 0,
    sameSite: "lax" as const,
    secure: isSecure,
  };
  res.cookies.set(BAN_CHECK_COOKIE, "", { ...expiredOpts, httpOnly: true });
  res.cookies.set(FRESH_AUTH_COOKIE_NAME, "", expiredOpts);

  // Explicitly wipe any Supabase auth cookies (including chunked sb-*-auth-token.0/.1)
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) {
      res.cookies.set(cookie.name, "", expiredOpts);
    }
  }

  return res;
}
