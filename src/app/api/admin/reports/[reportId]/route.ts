import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import { isValidUuid } from "@/lib/security/url-safety";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import {
  type SupportReportStatus,
  VALID_SUPPORT_STATUSES,
} from "@/lib/profile/validation";
import { isMissingSeenColumnsError } from "@/lib/support/server-read-state";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { reportId } = await context.params;
  if (!isValidUuid(reportId)) {
    return NextResponse.json(
      { ok: false, error: "Mã báo cáo không hợp lệ." },
      { status: 400 }
    );
  }

  let body: {
    status?: SupportReportStatus;
    adminReply?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  const updateFields: Record<string, unknown> = {
    updated_at: nowIso,
    admin_seen_at: nowIso,
  };

  if (body.status !== undefined) {
    if (!VALID_SUPPORT_STATUSES.has(body.status)) {
      return NextResponse.json(
        { ok: false, error: "Trạng thái xử lý không hợp lệ." },
        { status: 400 }
      );
    }
    updateFields.status = body.status;
  }

  if (body.adminReply !== undefined) {
    const trimmedReply = String(body.adminReply).trim();
    if (trimmedReply.length > 2000) {
      return NextResponse.json(
        { ok: false, error: "Nội dung phản hồi tối đa 2.000 ký tự." },
        { status: 400 }
      );
    }
    updateFields.admin_reply = trimmedReply || null;
    updateFields.replied_at = trimmedReply ? nowIso : null;
    // Reset user's read marker whenever Admin sends a new/updated reply so badge lights up again
    if (trimmedReply) {
      updateFields.user_seen_reply_at = null;
    }
  }

  let { data, error } = await guard.admin
    .from("support_reports")
    .update(updateFields)
    .eq("id", reportId)
    .select("*")
    .maybeSingle();

  if (error && isMissingSeenColumnsError(error)) {
    const fallbackFields = { ...updateFields };
    delete fallbackFields.admin_seen_at;
    delete fallbackFields.user_seen_reply_at;
    const retry = await guard.admin
      .from("support_reports")
      .update(fallbackFields)
      .eq("id", reportId)
      .select("*")
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    console.error("[api/admin/reports PATCH] update error:", error.message);
    return NextResponse.json(
      { ok: false, error: "Không thể cập nhật báo cáo sự cố lúc này." },
      { status: 500 }
    );
  }

  if (!data) {
    return NextResponse.json(
      { ok: false, error: "Không tìm thấy báo cáo sự cố cần cập nhật." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, report: data });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { reportId } = await context.params;
  if (!isValidUuid(reportId)) {
    return NextResponse.json(
      { ok: false, error: "Mã báo cáo cần xóa không hợp lệ." },
      { status: 400 }
    );
  }

  const { error } = await guard.admin
    .from("support_reports")
    .delete()
    .eq("id", reportId);

  if (error) {
    console.error("[api/admin/reports DELETE] delete error:", error.message);
    return NextResponse.json(
      { ok: false, error: "Không thể xóa báo cáo sự cố lúc này." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, deletedId: reportId });
}
