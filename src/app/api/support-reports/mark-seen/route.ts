import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import { persistUserRepliesSeenInDb } from "@/lib/support/server-read-state";
import { getRequestLocale } from "@/lib/i18n/locale-manager";

export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const isEn = getRequestLocale(request) === "en";
  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ ok: true, markedCount: 0 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { ok: false, error: isEn ? "Please sign in." : "Vui lòng đăng nhập." },
      { status: 401 }
    );
  }

  const { markedCount } = await persistUserRepliesSeenInDb(admin, user.id);
  return NextResponse.json({ ok: true, markedCount });
}
