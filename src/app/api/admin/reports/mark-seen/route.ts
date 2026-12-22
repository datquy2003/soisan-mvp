import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import { persistAdminReportsSeenInDb } from "@/lib/support/server-read-state";

export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  let reportIds: string[] | undefined;
  try {
    const body = (await request.json()) as { reportIds?: unknown };
    if (Array.isArray(body?.reportIds)) {
      reportIds = body.reportIds.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      );
    }
  } catch {
    // Empty body is valid: marks all currently open reports as seen
  }

  const { markedCount } = await persistAdminReportsSeenInDb(
    guard.admin,
    guard.currentUserId,
    reportIds
  );

  return NextResponse.json({ ok: true, markedCount });
}
