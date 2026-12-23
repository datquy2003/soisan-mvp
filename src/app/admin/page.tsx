import type { Metadata } from "next";
import React from "react";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import { AdminPageClient } from "./AdminPageClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Quản trị hệ thống");

/**
 * Defense-in-depth Server Component guard for `/admin` (Layer 2 behind middleware + Layer 3 API).
 * Guarantees zero admin HTML/data ever renders for guests, regular users, or banned accounts.
 */
export default async function AdminPage() {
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
  }

  return <AdminPageClient />;
}
