import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import {
  getAuthGateSecret,
  PENDING_RECOVERY_COOKIE,
  type PendingRecoveryPayload,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { SwitchConfirmClient } from "./SwitchConfirmClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Xác nhận chuyển phiên");

/**
 * Item 12B Server Component Guard (`/auth/switch-confirm`):
 * Shown ONLY when a logged-in user (Account A) clicks a password-reset email link.
 * Does NOT burn the 1-time recovery token until user explicitly confirms sign-out of A.
 */
export default async function SwitchConfirmPage() {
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
  const rawPending = cookieStore.get(PENDING_RECOVERY_COOKIE)?.value;
  const verified = await verifyGateToken<PendingRecoveryPayload>({
    scope: PENDING_RECOVERY_COOKIE,
    token: rawPending,
    secret: getAuthGateSecret(),
  });

  if (!verified || verified.currentUserId !== user.id) {
    redirect("/dashboard");
  }

  return (
    <SwitchConfirmClient
      currentEmail={verified.currentEmail || user.email || ""}
    />
  );
}
