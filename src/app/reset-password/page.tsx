import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import {
  getAuthGateSecret,
  type PasswordResetGatePayload,
  PW_RESET_GATE_COOKIE,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { ResetPasswordClient } from "./ResetPasswordClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Đặt lại mật khẩu");

/**
 * Hard Server Component guard for `/reset-password`:
 * 1) Blocks already-logged-in users (redirects to `/dashboard`).
 * 2) Blocks direct URL access without a valid server-signed single-use `soisan_pw_reset_gate` cookie.
 */
export default async function ResetPasswordPage() {
  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        redirect("/dashboard");
      }
    }

    const cookieStore = await cookies();
    const rawGate = cookieStore.get(PW_RESET_GATE_COOKIE)?.value;
    const verified = await verifyGateToken<PasswordResetGatePayload>({
      scope: PW_RESET_GATE_COOKIE,
      token: rawGate,
      secret: getAuthGateSecret(),
    });

    if (!verified || !verified.uid) {
      redirect("/login");
    }

    return <ResetPasswordClient targetEmail={verified.email} />;
  }

  return <ResetPasswordClient targetEmail="" />;
}
