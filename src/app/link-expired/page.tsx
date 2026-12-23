import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import {
  getAuthGateSecret,
  LINK_EXPIRED_GATE_COOKIE,
  type LinkExpiredGatePayload,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { LinkExpiredClient } from "./LinkExpiredClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("Liên kết đã hết hạn");

/**
 * Hard Server Component guard for `/link-expired`:
 * Blocks direct URL access unless the browser carries a valid short-lived
 * `soisan_link_expired_gate` cookie minted by `/auth/confirm` or `/auth/callback`.
 */
export default async function LinkExpiredPage() {
  let isSignedIn = false;

  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      isSignedIn = Boolean(user);
    }

    const cookieStore = await cookies();
    const rawGate = cookieStore.get(LINK_EXPIRED_GATE_COOKIE)?.value;
    const verified = await verifyGateToken<LinkExpiredGatePayload>({
      scope: LINK_EXPIRED_GATE_COOKIE,
      token: rawGate,
      secret: getAuthGateSecret(),
    });

    if (!verified) {
      redirect(isSignedIn ? "/dashboard" : "/");
    }

    return (
      <LinkExpiredClient kind={verified.kind} isSignedIn={isSignedIn} />
    );
  }

  redirect("/");
}
