import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import { toSafeExternalHttpUrl } from "@/lib/security/url-safety";
import { evaluatePlanExpiry } from "@/lib/payments/vietqr";
import {
  readUserInboxSeenMeta,
  resolveEffectiveSeenTimestamp,
} from "@/lib/support/server-read-state";
import type { PlanTier, SupportReportRecord, UserRole } from "@/lib/db/types";

export async function GET() {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { admin, currentUserId } = guard;

  const reportsRes = await admin
    .from("support_reports")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(300);

  if (reportsRes.error) {
    if (reportsRes.error.message.toLowerCase().includes("support_reports")) {
      return NextResponse.json({
        ok: true,
        reports: [],
        migrationPending: true,
      });
    }
    console.error("[api/admin/reports GET] query error:", reportsRes.error.message);
    return NextResponse.json(
      { ok: false, error: "Không thể tải danh sách báo cáo sự cố lúc này." },
      { status: 500 }
    );
  }

  const reportUserIds = Array.from(
    new Set(
      (reportsRes.data ?? [])
        .map((row) => String(row.user_id ?? ""))
        .filter(Boolean)
    )
  );

  const profilesRes =
    reportUserIds.length > 0
      ? await admin
          .from("profiles")
          .select("id, phone, shopee_url, tiktok_url, plan_tier, plan_expires_at, role")
          .in("id", reportUserIds)
      : { data: [], error: null };

  // Enrich reports with latest phone / Shopee / TikTok URLs and live effective plan tier
  const contactById = new Map<
    string,
    {
      phone: string;
      shopeeUrl: string;
      tiktokUrl: string;
      currentPlanTier: PlanTier;
    }
  >();
  if (!profilesRes.error && profilesRes.data) {
    for (const p of profilesRes.data) {
      const liveEval = evaluatePlanExpiry({
        planTier: (p.plan_tier as PlanTier | null) ?? "free",
        role: (p.role as UserRole | null) ?? "user",
        planExpiresAt: (p.plan_expires_at as string | null) ?? null,
      });
      contactById.set(p.id, {
        phone: (p.phone as string | null) ?? "",
        shopeeUrl: toSafeExternalHttpUrl(p.shopee_url as string | null),
        tiktokUrl: toSafeExternalHttpUrl(p.tiktok_url as string | null),
        currentPlanTier: liveEval.effectiveTier,
      });
    }
  }

  const rawRows = (reportsRes.data ?? []) as Array<Record<string, unknown>>;
  const hasNativeAdminSeenCol =
    rawRows.length === 0 ||
    Object.prototype.hasOwnProperty.call(rawRows[0], "admin_seen_at");
  const fallbackMeta = !hasNativeAdminSeenCol
    ? await readUserInboxSeenMeta(admin, currentUserId)
    : {};

  const reports: SupportReportRecord[] = rawRows.map((row) => {
    const id = String(row.id);
    const contact = contactById.get(String(row.user_id));
    return {
      id,
      userId: String(row.user_id),
      userEmail: String(row.user_email ?? ""),
      userName: String(row.user_name ?? ""),
      userPhone: contact?.phone || String(row.user_phone ?? ""),
      userShopeeUrl: contact?.shopeeUrl || "",
      userTiktokUrl: contact?.tiktokUrl || "",
      planTier: (row.plan_tier as SupportReportRecord["planTier"]) ?? "free",
      currentPlanTier:
        contact?.currentPlanTier ??
        ((row.plan_tier as SupportReportRecord["planTier"]) ?? "free"),
      category: (row.category as SupportReportRecord["category"]) ?? "other",
      title: String(row.title ?? ""),
      description: String(row.description ?? ""),
      pagePath: String(row.page_path ?? "/"),
      status: (row.status as SupportReportRecord["status"]) ?? "open",
      adminReply: (row.admin_reply as string | null) ?? null,
      repliedAt: (row.replied_at as string | null) ?? null,
      adminSeenAt: resolveEffectiveSeenTimestamp(
        row.admin_seen_at,
        fallbackMeta.adminReportsSeen?.[id]
      ),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at ?? row.created_at),
    };
  });

  return NextResponse.json({ ok: true, reports });
}
