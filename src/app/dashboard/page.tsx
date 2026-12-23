import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { hasSupabaseAuthSessionCookie } from "@/lib/auth/session-lifecycle";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import { DashboardPageClient } from "./DashboardPageClient";

export const metadata: Metadata = buildNoIndexMetadata("Lịch sử & Gian hàng");

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const rawCookieStr = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const hasAuthCookie = hasSupabaseAuthSessionCookie(rawCookieStr);

  return <DashboardPageClient initialIsGuest={!hasAuthCookie} />;
}
