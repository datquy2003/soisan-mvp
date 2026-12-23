import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import {
  BANNED_GATE_COOKIE,
  getAuthGateSecret,
  isAuthBannedError,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { BannedPageClient } from "./BannedPageClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Tài khoản bị khóa");

/**
 * Hard Server Component guard for `/banned`:
 * ONLY accounts currently banned (in DB/Auth or carrying a freshly minted server-signed
 * `soisan_banned_gate` cookie right after auth cookies were wiped) can view this page.
 * Regular Guests -> `/login`, active non-banned users/admins -> `/dashboard`.
 */
export default async function BannedPage() {
  if (isSupabaseConfigured()) {
    const cookieStore = await cookies();
    const rawBanGate = cookieStore.get(BANNED_GATE_COOKIE)?.value;
    const hasValidBanGate = Boolean(
      await verifyGateToken({
        scope: BANNED_GATE_COOKIE,
        token: rawBanGate,
        secret: getAuthGateSecret(),
      })
    );

    const supabase = await getSupabaseServerClient();
    const admin = getSupabaseAdminClient();

    if (supabase) {
      const {
        data: { user },
        error: authErr,
      } = await supabase.auth.getUser();

      if (authErr && isAuthBannedError(authErr)) {
        return <BannedPageClient />;
      }

      if (user) {
        const db = admin ?? supabase;
        const { data: profile } = await db
          .from("profiles")
          .select("is_banned")
          .eq("id", user.id)
          .maybeSingle();

        if (profile?.is_banned) {
          return <BannedPageClient />;
        }
        if (profile && !profile.is_banned) {
          redirect("/dashboard");
        }
      }
    }

    if (!hasValidBanGate) {
      redirect("/login");
    }
  }

  return <BannedPageClient />;
}
