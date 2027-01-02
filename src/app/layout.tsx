import type { Metadata } from "next";
import React, { Suspense } from "react";
import { Be_Vietnam_Pro, JetBrains_Mono } from "next/font/google";
import { cookies, headers } from "next/headers";
import { SessionLifecycleGuard } from "@/components/SessionLifecycleGuard";
import { InitialHeaderProvider } from "@/components/InitialHeaderProvider";
import { NavigationProgress } from "@/components/NavigationProgress";
import { SiteFooter } from "@/components/SiteFooter";
import { buildThemeInitScript } from "@/lib/theme/theme-manager";
import { getSiteUrl } from "@/lib/site-config";
import {
  buildRootMetadata,
  buildStructuredDataJsonLd,
  serializeJsonLdSafe,
} from "@/lib/seo/metadata";
import { hasSupabaseAuthSessionCookie } from "@/lib/auth/session-lifecycle";
import {
  buildAvatarInitScript,
  getAuthGateSecret,
  HEADER_SNAPSHOT_COOKIE,
  HEADER_SNAPSHOT_INTERNAL_HEADER,
  type HeaderSnapshotPayload,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import "./globals.css";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800", "900"],
  variable: "--font-be-vietnam-pro",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["500", "600", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const SITE_URL = getSiteUrl();
const STRUCTURED_DATA_JSON = serializeJsonLdSafe(
  buildStructuredDataJsonLd(SITE_URL)
);

export const metadata: Metadata = buildRootMetadata(SITE_URL);

async function readInitialHeaderSnapshot(): Promise<HeaderSnapshotPayload | null> {
  try {
    const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
    const rawCookieStr = cookieStore
      .getAll()
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    if (!hasSupabaseAuthSessionCookie(rawCookieStr)) {
      return null;
    }
    // Prefer the fresh HMAC-signed snapshot forwarded by middleware on THIS request
    // before falling back to the incoming request cookie.
    const rawHdr =
      headerList.get(HEADER_SNAPSHOT_INTERNAL_HEADER) ??
      cookieStore.get(HEADER_SNAPSHOT_COOKIE)?.value;
    if (!rawHdr) return null;
    const verified = await verifyGateToken<HeaderSnapshotPayload>({
      scope: HEADER_SNAPSHOT_COOKIE,
      token: rawHdr,
      secret: getAuthGateSecret(),
    });
    if (!verified) return null;
    return {
      uid: verified.uid,
      n: verified.n,
      e: verified.e,
      t: verified.t,
      r: verified.r,
      a: verified.a ?? null,
      ha: Boolean(verified.ha),
    };
  } catch {
    return null;
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialHeader = await readInitialHeaderSnapshot();
  const avatarInitScript = buildAvatarInitScript(initialHeader?.a);

  return (
    <html
      lang="vi"
      className={`${beVietnamPro.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: buildThemeInitScript() }}
        />
        {avatarInitScript && (
          <script
            dangerouslySetInnerHTML={{ __html: avatarInitScript }}
          />
        )}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: STRUCTURED_DATA_JSON }}
        />
      </head>
      <body className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <InitialHeaderProvider initialHeader={initialHeader}>
          <SessionLifecycleGuard />
          <div className="flex-1">{children}</div>
          <SiteFooter />
        </InitialHeaderProvider>
      </body>
    </html>
  );
}
