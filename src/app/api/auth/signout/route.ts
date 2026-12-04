import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { FRESH_AUTH_COOKIE_NAME } from "@/lib/auth/session-cookies";

const BAN_CHECK_COOKIE = "soisan_mw_ok";

/**
 * Server-side clean signout endpoint: revokes SSR Supabase session AND explicitly
 * deletes every sb-* auth cookie + middleware cache cookies so zero auth cookies remain.
 */
export async function POST(request: NextRequest) {
  const supabase = await getSupabaseServerClient();
  if (supabase) {
    await supabase.auth.signOut().catch(() => undefined);
  }

  const res = NextResponse.json({ ok: true, signedOut: true });
  res.cookies.delete(BAN_CHECK_COOKIE);
  res.cookies.delete(FRESH_AUTH_COOKIE_NAME);

  // Explicitly wipe any Supabase auth cookies (including chunked sb-*-auth-token.0/.1)
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) {
      res.cookies.set(cookie.name, "", {
        path: "/",
        maxAge: 0,
        sameSite: "lax",
      });
    }
  }

  return res;
}
