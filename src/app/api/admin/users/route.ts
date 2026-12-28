import { after, NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import { loadAdminOverviewServer } from "@/lib/admin/admin-overview-server";

export async function GET() {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { admin, currentUserId } = guard;
  const result = await loadAdminOverviewServer({
    admin,
    currentUserId,
    scheduleBackgroundTask: (task) => after(task),
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.errorMessage },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    stats: result.data.stats,
    users: result.data.users,
  });
}
