import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import {
  AUTH_NOTICE_GATE_COOKIE,
  type AuthNoticeGatePayload,
  getAuthGateSecret,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { AuthNoticeClient } from "./AuthNoticeClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Thông báo xác thực");

/**
 * Item 12A Server Component Guard (`/auth/notice`):
 * Shown ONLY when an already-logged-in user (Account A) clicks a valid email verification
 * link for Account B. Keeps Account A's session safe and lets user explicitly choose.
 */
export default async function AuthNoticePage() {
  if (!isSupabaseConfigured()) {
    redirect("/");
  }

  const supabase = await getSupabaseServerClient();
  const {
    data: { user },
  } = supabase ? await supabase.auth.getUser() : { data: { user: null } };

  if (!user) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  const rawGate = cookieStore.get(AUTH_NOTICE_GATE_COOKIE)?.value;
  const verified = await verifyGateToken<AuthNoticeGatePayload>({
    scope: AUTH_NOTICE_GATE_COOKIE,
    token: rawGate,
    secret: getAuthGateSecret(),
  });

  if (!verified || verified.kind !== "verified_while_signed_in") {
    redirect("/dashboard");
  }

  return (
    <AuthNoticeClient
      targetEmail={verified.targetEmail}
      currentEmail={verified.currentEmail || user.email || ""}
    />
  );
}
