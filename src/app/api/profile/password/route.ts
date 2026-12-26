import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  buildPasswordEnabledAppMetadata,
  extractAuthProviders,
} from "@/lib/auth/account-status";
import { toSessionCookieOptions } from "@/lib/auth/session-cookies";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import { getRequestLocale } from "@/lib/i18n/locale-manager";

export async function POST(request: NextRequest) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const isEn = getRequestLocale(request) === "en";
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Supabase is not configured."
          : "Supabase chưa được cấu hình.",
      },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Please sign in again to change your password."
          : "Vui lòng đăng nhập lại để đổi mật khẩu.",
      },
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
      {
        ok: false,
        error: isEn ? "Invalid request payload." : "Dữ liệu gửi lên không hợp lệ.",
      },
      { status: 400 }
    );
  }

  const currentPassword = String(body.currentPassword ?? "");
  const newPassword = String(body.newPassword ?? "");
  const confirmPassword = String(body.confirmPassword ?? "");

  if (newPassword.length < 6) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "New password must be at least 6 characters."
          : "Mật khẩu mới cần tối thiểu 6 ký tự.",
      },
      { status: 400 }
    );
  }
  if (newPassword.length > 128) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "New password can be at most 128 characters."
          : "Mật khẩu mới tối đa 128 ký tự.",
      },
      { status: 400 }
    );
  }
  if (newPassword !== confirmPassword) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Password confirmation does not match."
          : "Mật khẩu xác nhận không khớp.",
      },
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
        error: isEn
          ? "This account is suspended and cannot change its password."
          : "Tài khoản đang bị cấm sử dụng, không thể đổi mật khẩu.",
      },
      { status: 403 }
    );
  }

  const authUser = authLookup.data?.user ?? user;

  const providers = extractAuthProviders({
    identities: authUser.identities,
    appMetadataProviders: authUser.app_metadata?.providers,
    appMetadataProvider: authUser.app_metadata?.provider,
    appMetadataHasPassword: authUser.app_metadata?.has_password,
  });
  const hasExistingPassword = providers.includes("email");

  if (hasExistingPassword) {
    if (!currentPassword) {
      return NextResponse.json(
        {
          ok: false,
          error: isEn
            ? "Please enter your current password."
            : "Vui lòng nhập mật khẩu hiện tại.",
        },
        { status: 400 }
      );
    }
    if (currentPassword === newPassword) {
      return NextResponse.json(
        {
          ok: false,
          error: isEn
            ? "New password must be different from your current password."
            : "Mật khẩu mới phải khác với mật khẩu hiện tại.",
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
          error: isEn
            ? "Current password is incorrect. Please check again (or use Forgot password if you don't remember it)."
            : "Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại (hoặc dùng Quên mật khẩu nếu bạn không nhớ).",
        },
        { status: 400 }
      );
    }
  }

  const nextAppMetadata = buildPasswordEnabledAppMetadata(
    authUser.app_metadata as Record<string, unknown> | undefined,
    providers
  );
  const nextProviders = Array.isArray(nextAppMetadata.providers)
    ? (nextAppMetadata.providers as string[])
    : [...new Set([...providers, "email"])];

  // Update password AND stamp tamper-proof `app_metadata.has_password = true` + `"email"` provider
  // so Google-created accounts permanently show "Đổi mật khẩu" across tab switches, reloads & re-logins.
  let usedAdminUpdate = false;
  if (admin) {
    usedAdminUpdate = true;
    const { error: adminErr } = await admin.auth.admin.updateUserById(user.id, {
      password: newPassword,
      app_metadata: nextAppMetadata,
    });
    if (adminErr) {
      return NextResponse.json(
        { ok: false, error: adminErr.message },
        { status: 400 }
      );
    }
  } else {
    const { error: updateErr } = await supabase.auth.updateUser({
      password: newPassword,
    });
    if (updateErr) {
      return NextResponse.json(
        { ok: false, error: updateErr.message },
        { status: 400 }
      );
    }
  }

  // CRITICAL: Supabase GoTrue revokes existing sessions/refresh tokens whenever `admin.updateUserById`
  // changes a password. Immediately re-authenticate with the new password and attach fresh `sb-*`
  // session cookies to this response so the active browser session NEVER disconnects or logs out!
  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";
  const pendingCookies = new Map<
    string,
    { value: string; options?: Record<string, unknown> }
  >();

  if (usedAdminUpdate) {
    const sessionIssuer = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            for (const c of cookiesToSet) {
              pendingCookies.set(c.name, {
                value: c.value,
                options: c.options as Record<string, unknown> | undefined,
              });
            }
          },
        },
      }
    );

    let reSignInRes = await sessionIssuer.auth.signInWithPassword({
      email: user.email,
      password: newPassword,
    });
    if (reSignInRes.error) {
      await new Promise((r) => setTimeout(r, 200));
      reSignInRes = await sessionIssuer.auth.signInWithPassword({
        email: user.email,
        password: newPassword,
      });
    }
    if (reSignInRes.error) {
      console.error(
        "[api/profile/password] session re-issue warning:",
        reSignInRes.error.message
      );
    }
  }

  const res = NextResponse.json({
    ok: true,
    mode: hasExistingPassword ? "changed" : "created",
    message: hasExistingPassword
      ? isEn
        ? "Password changed successfully!"
        : "Đã đổi mật khẩu thành công!"
      : isEn
        ? "Password created successfully! You can now sign in with either Google or Email & Password."
        : "Đã tạo mật khẩu riêng thành công! Từ giờ bạn có thể đăng nhập bằng cả Google lẫn Email & Mật khẩu.",
    authMeta: {
      isEmailVerified: Boolean(authUser.email_confirmed_at),
      providers: nextProviders,
      hasPassword: true,
    },
  });

  for (const [name, entry] of pendingCookies.entries()) {
    res.cookies.set(
      name,
      entry.value,
      toSessionCookieOptions(entry.value, {
        ...(entry.options ?? {}),
        secure: isSecure,
      })
    );
  }

  return res;
}
