import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchUnreadSupportSummary } from "@/lib/support/server-read-state";
import { getRequestLocale } from "@/lib/i18n/locale-manager";

/**
 * Lightweight (~10ms) unread badge endpoint used by AppHeader.
 * Eliminates pulling the heavy 6-table `/api/admin/users` payload on every page load.
 */
export async function GET(request: Request) {
  const isEn = getRequestLocale(request) === "en";
  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({
      ok: true,
      userUnreadReplies: 0,
      adminUnreadOpen: 0,
      adminInProgress: 0,
    });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { ok: false, error: isEn ? "Not signed in." : "Chưa đăng nhập." },
      { status: 401 }
    );
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("role, is_banned")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || profile.is_banned) {
    return NextResponse.json({
      ok: true,
      userUnreadReplies: 0,
      adminUnreadOpen: 0,
      adminInProgress: 0,
    });
  }

  const summary = await fetchUnreadSupportSummary(
    admin,
    user.id,
    profile.role === "superadmin"
  );

  return NextResponse.json({
    ok: true,
    ...summary,
  });
}
