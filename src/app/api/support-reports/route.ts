import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateSupportReportInput } from "@/lib/profile/validation";
import { isDuplicateReportSubmission } from "@/lib/support/inbox-helpers";
import type { SupportReportRecord } from "@/lib/db/types";

// Lightweight per-user anti-spam limit: max 5 reports per 15 minutes
const userRateMap = new Map<string, { count: number; resetAt: number }>();

function checkUserReportRate(userId: string): boolean {
  const now = Date.now();
  const entry = userRateMap.get(userId);
  if (!entry || now > entry.resetAt) {
    userRateMap.set(userId, { count: 1, resetAt: now + 15 * 60_000 });
    return true;
  }
  if (entry.count >= 5) return false;
  entry.count += 1;
  return true;
}

function mapReportRow(row: Record<string, unknown>): SupportReportRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userEmail: String(row.user_email ?? ""),
    userName: String(row.user_name ?? ""),
    userPhone: String(row.user_phone ?? ""),
    planTier: (row.plan_tier as SupportReportRecord["planTier"]) ?? "free",
    category: (row.category as SupportReportRecord["category"]) ?? "other",
    title: String(row.title ?? ""),
    description: String(row.description ?? ""),
    pagePath: String(row.page_path ?? "/"),
    status: (row.status as SupportReportRecord["status"]) ?? "open",
    adminReply: (row.admin_reply as string | null) ?? null,
    repliedAt: (row.replied_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at ?? row.created_at),
  };
}

export async function GET() {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: true, reports: [] });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Vui lòng đăng nhập để xem báo cáo sự cố." },
      { status: 401 }
    );
  }

  const { data, error } = await supabase
    .from("support_reports")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    if (error.message.toLowerCase().includes("support_reports")) {
      return NextResponse.json({
        ok: true,
        reports: [],
        migrationPending: true,
      });
    }
    console.error("[api/support-reports GET] query error:", error.message);
    return NextResponse.json(
      { ok: false, error: "Không thể tải danh sách báo cáo lúc này." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    reports: (data ?? []).map((r) =>
      mapReportRow(r as Record<string, unknown>)
    ),
  });
}

export async function POST(request: Request) {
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

  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Vui lòng đăng nhập để gửi báo cáo sự cố." },
      { status: 401 }
    );
  }

  if (!checkUserReportRate(user.id)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Bạn đã gửi quá nhiều báo cáo trong 15 phút qua. Vui lòng đợi ít phút rồi thử lại.",
      },
      { status: 429 }
    );
  }

  let body: {
    category?: string;
    title?: string;
    description?: string;
    pagePath?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }

  const check = validateSupportReportInput(body);
  if (!check.ok) {
    return NextResponse.json(
      { ok: false, error: check.error },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        ok: false,
        error: "Hệ thống báo cáo sự cố chưa được cấu hình đầy đủ.",
      },
      { status: 503 }
    );
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (profile?.is_banned) {
    return NextResponse.json(
      {
        ok: false,
        error: "Tài khoản đang bị cấm sử dụng, không thể gửi báo cáo.",
      },
      { status: 403 }
    );
  }

  // DB-backed anti-spam + duplicate submission check (survives serverless cold starts)
  const fifteenMinsAgoIso = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: recentReports } = await admin
    .from("support_reports")
    .select("id, title, description, created_at")
    .eq("user_id", user.id)
    .gte("created_at", fifteenMinsAgoIso)
    .order("created_at", { ascending: false })
    .limit(10);

  if (recentReports && recentReports.length >= 5) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Bạn đã gửi quá nhiều báo cáo trong 15 phút qua. Vui lòng đợi ít phút rồi thử lại.",
      },
      { status: 429 }
    );
  }

  if (
    recentReports &&
    isDuplicateReportSubmission(
      recentReports.map((r) => ({
        title: String(r.title ?? ""),
        description: String(r.description ?? ""),
        createdAt: String(r.created_at),
      })),
      check.data.title,
      check.data.description
    )
  ) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Bạn vừa gửi báo cáo có nội dung giống hệt trong 10 phút gần đây. Vui lòng theo dõi tiến độ tại tab Báo cáo của tôi.",
      },
      { status: 409 }
    );
  }

  const insertPayload = {
    user_id: user.id,
    user_email: profile?.email ?? user.email ?? "",
    user_name:
      profile?.full_name ??
      (user.user_metadata?.full_name as string | undefined) ??
      user.email?.split("@")[0] ??
      "Chủ Shop",
    user_phone: (profile?.phone as string | null | undefined) ?? null,
    plan_tier: profile?.plan_tier ?? "free",
    category: check.data.category,
    title: check.data.title,
    description: check.data.description,
    page_path: check.data.pagePath,
    status: "open",
  };

  const { data: created, error: insertErr } = await admin
    .from("support_reports")
    .insert(insertPayload)
    .select("*")
    .single();

  if (insertErr) {
    if (insertErr.message.toLowerCase().includes("support_reports")) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Hệ thống báo cáo sự cố đang chờ chạy Migration 006 trên Supabase SQL Editor.",
        },
        { status: 503 }
      );
    }
    console.error("[api/support-reports POST] insert error:", insertErr.message);
    return NextResponse.json(
      { ok: false, error: "Không thể gửi báo cáo lúc này. Vui lòng thử lại." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    report: mapReportRow(created as Record<string, unknown>),
  });
}
