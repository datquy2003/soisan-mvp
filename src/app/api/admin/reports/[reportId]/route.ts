import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import {
  type SupportReportStatus,
  VALID_SUPPORT_STATUSES,
} from "@/lib/profile/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { reportId } = await context.params;
  if (!reportId) {
    return NextResponse.json(
      { ok: false, error: "Thiếu mã báo cáo." },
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

  const updateFields: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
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
    updateFields.replied_at = trimmedReply ? new Date().toISOString() : null;
  }

  const { data, error } = await guard.admin
    .from("support_reports")
    .update(updateFields)
    .eq("id", reportId)
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { ok: false, error: error?.message ?? "Không tìm thấy báo cáo sự cố." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, report: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { reportId } = await context.params;
  if (!reportId) {
    return NextResponse.json(
      { ok: false, error: "Thiếu mã báo cáo cần xóa." },
      { status: 400 }
    );
  }

  const { error } = await guard.admin
    .from("support_reports")
    .delete()
    .eq("id", reportId);

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, deletedId: reportId });
}
