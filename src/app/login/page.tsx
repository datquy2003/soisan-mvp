import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import {
  AUTH_FLASH_COOKIE,
  type AuthFlashPayload,
  getAuthGateSecret,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { LoginPageClient } from "./LoginPageClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Đăng nhập");

/**
 * Server Component wrapper for `/login`:
 * 1) Layer-2 guard: blocks already-signed-in users from seeing `/login` (redirects to `/dashboard` or `/banned`).
 * 2) Reads server-signed `soisan_auth_flash` cookie for verified email / password-reset notices.
 */
export default async function LoginPage() {
  let initialFlash: AuthFlashPayload | null = null;

  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseServerClient();
    const admin = getSupabaseAdminClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const db = admin ?? supabase;
        const { data: profile } = await db
          .from("profiles")
          .select("is_banned")
          .eq("id", user.id)
          .maybeSingle();
        if (profile?.is_banned) {
          redirect("/banned");
        }
        if (profile) {
          redirect("/dashboard");
        }
      }
    }

    const cookieStore = await cookies();
    const rawFlash = cookieStore.get(AUTH_FLASH_COOKIE)?.value;
    const verifiedFlash = await verifyGateToken<AuthFlashPayload>({
      scope: AUTH_FLASH_COOKIE,
      token: rawFlash,
      secret: getAuthGateSecret(),
    });
    if (verifiedFlash) {
      initialFlash = {
        kind: verifiedFlash.kind,
        email: verifiedFlash.email,
      };
    }
  }

  return <LoginPageClient initialFlash={initialFlash} />;
}
