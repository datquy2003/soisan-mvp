import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { extractAuthProviders } from "@/lib/auth/account-status";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";

export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Supabase chưa được cấu hình." },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return NextResponse.json(
      { ok: false, error: "Vui lòng đăng nhập lại để đổi mật khẩu." },
      { status: 401 }
    );
  }

  let body: {
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }

  const currentPassword = String(body.currentPassword ?? "");
  const newPassword = String(body.newPassword ?? "");
  const confirmPassword = String(body.confirmPassword ?? "");

  if (newPassword.length < 6) {
    return NextResponse.json(
      { ok: false, error: "Mật khẩu mới cần tối thiểu 6 ký tự." },
      { status: 400 }
    );
  }
  if (newPassword.length > 128) {
    return NextResponse.json(
      { ok: false, error: "Mật khẩu mới tối đa 128 ký tự." },
      { status: 400 }
    );
  }
  if (newPassword !== confirmPassword) {
    return NextResponse.json(
      { ok: false, error: "Mật khẩu xác nhận không khớp." },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  const db = admin ?? supabase;
  const [{ data: profileStatus }, authLookup] = await Promise.all([
    db.from("profiles").select("is_banned").eq("id", user.id).single(),
    admin
      ? admin.auth.admin.getUserById(user.id)
      : Promise.resolve({ data: { user } }),
  ]);

  if (profileStatus?.is_banned) {
    return NextResponse.json(
      {
        ok: false,
        error: "Tài khoản đang bị cấm sử dụng, không thể đổi mật khẩu.",
      },
      { status: 403 }
    );
  }

  const authUser = authLookup.data?.user ?? user;

  const providers = extractAuthProviders({
    identities: authUser.identities,
    appMetadataProviders: authUser.app_metadata?.providers,
    appMetadataProvider: authUser.app_metadata?.provider,
  });
  const hasExistingPassword = providers.includes("email");

  if (hasExistingPassword) {
    if (!currentPassword) {
      return NextResponse.json(
        { ok: false, error: "Vui lòng nhập mật khẩu hiện tại." },
        { status: 400 }
      );
    }
    if (currentPassword === newPassword) {
      return NextResponse.json(
        {
          ok: false,
          error: "Mật khẩu mới phải khác với mật khẩu hiện tại.",
        },
        { status: 400 }
      );
    }

    // Verify current password using a stateless client so we do NOT disturb active SSR cookies
    const verifier = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      }
    );
    const { error: verifyErr } = await verifier.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    });
    if (verifyErr) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại (hoặc dùng Quên mật khẩu nếu bạn không nhớ).",
        },
        { status: 400 }
      );
    }
  }

  // Update (or attach initial password for Google-only accounts) via current authenticated client
  const { error: updateErr } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateErr) {
    if (admin) {
      const { error: adminErr } = await admin.auth.admin.updateUserById(
        user.id,
        { password: newPassword }
      );
      if (adminErr) {
        return NextResponse.json(
          { ok: false, error: adminErr.message },
          { status: 400 }
        );
      }
    } else {
      return NextResponse.json(
        { ok: false, error: updateErr.message },
        { status: 400 }
      );
    }
  }

  return NextResponse.json({
    ok: true,
    mode: hasExistingPassword ? "changed" : "created",
    message: hasExistingPassword
      ? "Đã đổi mật khẩu thành công!"
      : "Đã tạo mật khẩu riêng thành công! Từ giờ bạn có thể đăng nhập bằng cả Google lẫn Email & Mật khẩu.",
  });
}
