import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export type SuperadminGuardResult =
  | {
      ok: true;
      admin: SupabaseClient;
      currentUserId: string;
      currentUserEmail: string;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Verifies the caller is an authenticated, non-banned Superadmin directly against Supabase DB.
 */
export async function requireSuperadmin(): Promise<SuperadminGuardResult> {
  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();

  if (!supabase || !admin) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Supabase chưa được cấu hình đầy đủ (cần cả Service Role Key)." },
        { status: 503 }
      ),
    };
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Chưa đăng nhập." },
        { status: 401 }
      ),
    };
  }

  const { data: profile, error: profErr } = await admin
    .from("profiles")
    .select("role, is_banned, email")
    .eq("id", user.id)
    .single();

  if (profErr || !profile || profile.role !== "superadmin" || profile.is_banned) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Chỉ tài khoản Superadmin mới có quyền truy cập khu vực này." },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    admin,
    currentUserId: user.id,
    currentUserEmail: profile.email ?? user.email ?? "",
  };
}
