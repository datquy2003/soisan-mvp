import React from "react";
import { cookies } from "next/headers";
import { hasSupabaseAuthSessionCookie } from "@/lib/auth/session-lifecycle";
import { PricingPageClient } from "./PricingPageClient";

export default async function PricingPage() {
  const cookieStore = await cookies();
  const rawCookieStr = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const hasAuthCookie = hasSupabaseAuthSessionCookie(rawCookieStr);

  return <PricingPageClient initialIsGuest={!hasAuthCookie} />;
}
