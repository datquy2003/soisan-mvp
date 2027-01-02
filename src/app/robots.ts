import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site-config";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/pricing", "/guide", "/privacy", "/terms"],
        disallow: [
          "/api/",
          "/admin",
          "/auth/",
          "/banned",
          "/profile",
          "/audit/",
          "/shops/",
          "/reset-password",
          "/link-expired",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
