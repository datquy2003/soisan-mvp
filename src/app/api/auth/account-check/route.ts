import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  classifyAccountAuthState,
  extractAuthProviders,
} from "@/lib/auth/account-status";

// Per-IP lightweight rate limit (max 15 checks per 60s) to deter abuse
const ipWindowMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ipWindowMap.get(ip);
  if (!entry || now > entry.resetAt) {
    ipWindowMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count += 1;
  return true;
}

export async function POST(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for") ?? "local";
  const clientIp = forwarded.split(",")[0].trim() || "local";

  if (!checkRateLimit(clientIp)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Bạn thao tác quá nhanh. Vui lòng đợi 1 phút rồi thử lại.",
      },
      { status: 429 }
    );
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "Hệ thống xác thực chưa được cấu hình đầy đủ." },
      { status: 503 }
    );
  }

  let body: { email?: string };
  try {
    body = (await request.json()) as { email?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Yêu cầu không hợp lệ." },
      { status: 400 }
    );
  }

  const email = (body.email ?? "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return NextResponse.json(
      { ok: false, error: "Vui lòng nhập địa chỉ email hợp lệ." },
      { status: 400 }
    );
  }

  // O(1) indexed lookup in profiles table (every auth.users signup inserts a matching profile row)
  const { data: profile, error: profErr } = await admin
    .from("profiles")
    .select("id, email, is_banned")
    .ilike("email", email)
    .maybeSingle();

  if (profErr) {
    return NextResponse.json(
      { ok: false, error: "Không thể kiểm tra trạng thái tài khoản lúc này." },
      { status: 500 }
    );
  }

  if (!profile) {
    return NextResponse.json({
      ok: true,
      status: classifyAccountAuthState({ exists: false }),
    });
  }

  // Fetch authoritative auth metadata (providers, email_confirmed_at, banned_until) in O(1)
  const { data: authLookup } = await admin.auth.admin.getUserById(profile.id);
  const authUser = authLookup?.user ?? null;

  const isAuthBanned = Boolean(
    authUser?.banned_until &&
      new Date(authUser.banned_until).getTime() > Date.now()
  );

  const providers = extractAuthProviders({
    identities: authUser?.identities,
    appMetadataProviders: authUser?.app_metadata?.providers,
    appMetadataProvider: authUser?.app_metadata?.provider,
  });

  const status = classifyAccountAuthState({
    exists: true,
    isBanned: Boolean(profile.is_banned) || isAuthBanned,
    emailConfirmedAt: authUser?.email_confirmed_at ?? null,
    providers,
  });

  return NextResponse.json({
    ok: true,
    status,
  });
}
