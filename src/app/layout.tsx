import type { Metadata } from "next";
import { SessionLifecycleGuard } from "@/components/SessionLifecycleGuard";
import { SiteFooter } from "@/components/SiteFooter";
import { buildThemeInitScript } from "@/lib/theme/theme-manager";
import { getSiteUrl } from "@/lib/site-config";
import {
  buildRootMetadata,
  buildStructuredDataJsonLd,
  serializeJsonLdSafe,
} from "@/lib/seo/metadata";
import "./globals.css";

const SITE_URL = getSiteUrl();
const STRUCTURED_DATA_JSON = serializeJsonLdSafe(
  buildStructuredDataJsonLd(SITE_URL)
);

export const metadata: Metadata = buildRootMetadata(SITE_URL);

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: buildThemeInitScript() }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: STRUCTURED_DATA_JSON }}
        />
      </head>
      <body className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
        <SessionLifecycleGuard />
        <div className="flex-1">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
