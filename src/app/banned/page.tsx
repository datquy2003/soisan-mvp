import React from "react";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { BannedPageClient } from "./BannedPageClient";

export const dynamic = "force-dynamic";

/**
 * Hard Server Component guard for `/banned`:
 * ONLY accounts with `is_banned = true` can view this page.
 * Guests -> `/login`, active non-banned users/admins -> `/dashboard`.
 */
export default async function BannedPage() {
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
      .select("is_banned")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile) {
      redirect("/login?reason=account_removed");
    }
    if (!profile.is_banned) {
      redirect("/dashboard");
    }
  }

  return <BannedPageClient />;
}
