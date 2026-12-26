import React from "react";
import { getSiteUrl } from "@/lib/site-config";
import { PrivacyPageClient } from "@/app/privacy/PrivacyPageClient";

export const metadata = {
  title: "Chính sách Bảo mật",
  description:
    "Chính sách bảo mật dữ liệu và quyền riêng tư của công cụ đối soát Excel doanh thu Shopee & TikTok Shop SoiSàn (Soi Sàn — soisan.io.vn).",
  alternates: {
    canonical: "/privacy",
  },
};

export default function PrivacyPolicyPage() {
  const siteUrl = getSiteUrl();
  return <PrivacyPageClient siteUrl={siteUrl} />;
}
