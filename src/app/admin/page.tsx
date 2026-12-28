import type { Metadata } from "next";
import React from "react";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import { loadAdminOverviewServer } from "@/lib/admin/admin-overview-server";
import type { AdminDashboardSnapshot } from "@/lib/db/audit-service";
import { AdminPageClient } from "./AdminPageClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Quản trị hệ thống");

/**
 * Defense-in-depth Server Component guard + SSR pre-loader for `/admin`.
 * 1) Guarantees zero admin HTML/data ever renders for guests, regular users, or banned accounts.
 * 2) Pre-loads the Admin overview directly on the server right after verifying superadmin,
 *    eliminating the client JS-hydration waterfall and duplicate `/api/admin/users` Auth round-trip.
 */
export default async function AdminPage() {
  let initialSnapshot: AdminDashboardSnapshot | null = null;

  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseServerClient();
    const admin = getSupabaseAdminClient();
    if (!supabase) {
      redirect("/login");
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      redirect("/login");
    }

    const db = admin ?? supabase;
    const { data: profile } = await db
      .from("profiles")
      .select("role, is_banned")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile) {
      redirect("/login?reason=account_removed");
    }
    if (profile.is_banned) {
      redirect("/banned");
    }
    if (profile.role !== "superadmin") {
      redirect("/dashboard");
    }

    if (admin) {
      const overview = await loadAdminOverviewServer({
        admin,
        currentUserId: user.id,
        scheduleBackgroundTask: (task) => after(task),
      });
      if (overview.ok) {
        initialSnapshot = {
          stats: overview.data.stats,
          users: overview.data.users,
        };
      }
    }
  }

  return (
    <AdminPageClient
      initialSnapshot={initialSnapshot}
      serverNowMs={Date.now()}
    />
  );
}
