import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import { persistUserRepliesSeenInDb } from "@/lib/support/server-read-state";

export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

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
      { ok: false, error: "Vui lòng đăng nhập." },
      { status: 401 }
    );
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("is_banned")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.is_banned) {
    return NextResponse.json(
      { ok: false, error: "Tài khoản đang bị cấm sử dụng." },
      { status: 403 }
    );
  }

  const { markedCount } = await persistUserRepliesSeenInDb(admin, user.id);
  return NextResponse.json({ ok: true, markedCount });
}
