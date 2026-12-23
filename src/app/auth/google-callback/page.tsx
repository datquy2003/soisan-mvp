import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import {
  getAuthGateSecret,
  GOOGLE_OIDC_GATE_COOKIE,
  type GoogleOidcGatePayload,
  isAuthBannedError,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { GoogleCallbackClient } from "./GoogleCallbackClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Xác thực Google");

/**
 * Layer-2 hard Server Component guard for `/auth/google-callback`:
 * 1) Logged-in User / Admin -> `/dashboard` immediately (0ms).
 * 2) Banned account -> `/banned` immediately.
 * 3) Guest visiting directly without a server-signed `soisan_google_oidc_gate` cookie
 *    minted when clicking Google Sign-In on `/login` -> `/login` immediately.
 */
export default async function GoogleOidcCallbackPage() {
  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseServerClient();
    const admin = getSupabaseAdminClient();

    if (supabase) {
      const {
        data: { user },
        error: authErr,
      } = await supabase.auth.getUser();

      if (authErr && isAuthBannedError(authErr)) {
        redirect("/banned");
      }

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
    const rawGate = cookieStore.get(GOOGLE_OIDC_GATE_COOKIE)?.value;
    const verifiedGate = await verifyGateToken<GoogleOidcGatePayload>({
      scope: GOOGLE_OIDC_GATE_COOKIE,
      token: rawGate,
      secret: getAuthGateSecret(),
    });

    if (!verifiedGate) {
      redirect("/login");
    }
  }

  return <GoogleCallbackClient />;
}
