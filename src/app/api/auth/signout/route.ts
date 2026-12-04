import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const BAN_CHECK_COOKIE = "soisan_mw_ok";

/**
 * Server-side clean signout endpoint: revokes SSR Supabase cookies AND deletes middleware cache cookie.
 */
export async function POST() {
  const supabase = await getSupabaseServerClient();
  if (supabase) {
    await supabase.auth.signOut();
  }

  const res = NextResponse.json({ ok: true, signedOut: true });
  res.cookies.delete(BAN_CHECK_COOKIE);
  return res;
}
