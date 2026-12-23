import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { hasSupabaseAuthSessionCookie } from "@/lib/auth/session-lifecycle";
import { PricingPageClient } from "./PricingPageClient";

export const metadata: Metadata = {
  title: "Bảng giá Gói Pro & Agency — Đối soát doanh thu Shopee & TikTok Shop",
  description:
    "Bảng giá phần mềm đối soát Excel Shopee & TikTok Shop SoiSàn (Soi Sàn — soisan.io.vn): Miễn phí 50 đơn/lần, Gói Pro 79.000đ/tháng (tháng đầu 47.000đ) và Gói Agency 199.000đ/tháng (tháng đầu 119.000đ).",
  alternates: {
    canonical: "/pricing",
  },
};

export default async function PricingPage() {
  const cookieStore = await cookies();
  const rawCookieStr = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const hasAuthCookie = hasSupabaseAuthSessionCookie(rawCookieStr);

  return <PricingPageClient initialIsGuest={!hasAuthCookie} />;
}
