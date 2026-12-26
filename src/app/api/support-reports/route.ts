import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateSupportReportInput } from "@/lib/profile/validation";
import { isDuplicateReportSubmission } from "@/lib/support/inbox-helpers";
import {
  createBoundedRateLimiter,
  rejectCrossOriginRequest,
} from "@/lib/security/request-guards";
import {
  readUserInboxSeenMeta,
  resolveEffectiveSeenTimestamp,
} from "@/lib/support/server-read-state";
import { getRequestLocale } from "@/lib/i18n/locale-manager";
import type { SupportReportRecord } from "@/lib/db/types";

// Bounded per-user anti-spam limit: max 5 reports per 15 minutes (paired with DB check below)
const userReportLimiter = createBoundedRateLimiter({
  maxRequests: 5,
  windowMs: 15 * 60_000,
});

function mapReportRow(
  row: Record<string, unknown>,
  fallbackUserSeenAt?: string
): SupportReportRecord {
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
    userSeenReplyAt: resolveEffectiveSeenTimestamp(
      row.user_seen_reply_at,
      fallbackUserSeenAt
    ),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at ?? row.created_at),
  };
}

export async function GET(request: Request) {
  const isEn = getRequestLocale(request) === "en";
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: true, reports: [] });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Please sign in to view support reports."
          : "Vui lòng đăng nhập để xem báo cáo sự cố.",
      },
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
      {
        ok: false,
        error: isEn
          ? "Unable to load support reports right now."
          : "Không thể tải danh sách báo cáo lúc này.",
      },
      { status: 500 }
    );
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const hasNativeSeenCol =
    rows.length === 0 || Object.prototype.hasOwnProperty.call(rows[0], "user_seen_reply_at");
  const admin = !hasNativeSeenCol ? getSupabaseAdminClient() : null;
  const fallbackMeta =
    admin && !hasNativeSeenCol
      ? await readUserInboxSeenMeta(admin, user.id)
      : {};

  return NextResponse.json({
    ok: true,
    reports: rows.map((r) =>
      mapReportRow(r, fallbackMeta.userRepliesSeen?.[String(r.id)])
    ),
  });
}

export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const locale = getRequestLocale(request);
  const isEn = locale === "en";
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

  if (!user) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Please sign in to submit an issue report."
          : "Vui lòng đăng nhập để gửi báo cáo sự cố.",
      },
      { status: 401 }
    );
  }

  if (!userReportLimiter.check(user.id)) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "You have submitted too many reports in the last 15 minutes. Please wait a few minutes and try again."
          : "Bạn đã gửi quá nhiều báo cáo trong 15 phút qua. Vui lòng đợi ít phút rồi thử lại.",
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
      {
        ok: false,
        error: isEn ? "Invalid request payload." : "Dữ liệu gửi lên không hợp lệ.",
      },
      { status: 400 }
    );
  }

  const check = validateSupportReportInput(body, locale);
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
        error: isEn
          ? "Support reporting service is not fully configured."
          : "Hệ thống báo cáo sự cố chưa được cấu hình đầy đủ.",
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
        error: isEn
          ? "This account is suspended and cannot submit reports."
          : "Tài khoản đang bị cấm sử dụng, không thể gửi báo cáo.",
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
        error: isEn
          ? "You have submitted too many reports in the last 15 minutes. Please wait a few minutes and try again."
          : "Bạn đã gửi quá nhiều báo cáo trong 15 phút qua. Vui lòng đợi ít phút rồi thử lại.",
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
        error: isEn
          ? 'You already submitted an identical report in the last 10 minutes. Please track progress under "My reports".'
          : "Bạn vừa gửi báo cáo có nội dung giống hệt trong 10 phút gần đây. Vui lòng theo dõi tiến độ tại tab Báo cáo của tôi.",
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
          error: isEn
            ? "Support reporting requires running Migration 006 on Supabase SQL Editor."
            : "Hệ thống báo cáo sự cố đang chờ chạy Migration 006 trên Supabase SQL Editor.",
        },
        { status: 503 }
      );
    }
    console.error("[api/support-reports POST] insert error:", insertErr.message);
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Unable to submit report right now. Please try again."
          : "Không thể gửi báo cáo lúc này. Vui lòng thử lại.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    report: mapReportRow(created as Record<string, unknown>),
  });
}
