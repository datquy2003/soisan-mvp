import type { Metadata } from "next";
import React, { Suspense } from "react";
import { cookies } from "next/headers";
import { SessionLifecycleGuard } from "@/components/SessionLifecycleGuard";
import { InitialHeaderProvider } from "@/components/InitialHeaderProvider";
import { LocaleProvider } from "@/components/LocaleProvider";
import { NavigationProgress } from "@/components/NavigationProgress";
import { SiteFooter } from "@/components/SiteFooter";
import { buildThemeInitScript } from "@/lib/theme/theme-manager";
import { LOCALE_COOKIE_NAME, normalizeLocale, type Locale } from "@/lib/i18n";
import { getSiteUrl } from "@/lib/site-config";
import {
  buildRootMetadata,
  buildStructuredDataJsonLd,
  serializeJsonLdSafe,
} from "@/lib/seo/metadata";
import { hasSupabaseAuthSessionCookie } from "@/lib/auth/session-lifecycle";
import {
  getAuthGateSecret,
  HEADER_SNAPSHOT_COOKIE,
  type HeaderSnapshotPayload,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import "./globals.css";

const SITE_URL = getSiteUrl();
const STRUCTURED_DATA_JSON = serializeJsonLdSafe(
  buildStructuredDataJsonLd(SITE_URL)
);

export const metadata: Metadata = buildRootMetadata(SITE_URL);

async function readInitialHeaderSnapshot(): Promise<HeaderSnapshotPayload | null> {
  try {
    const cookieStore = await cookies();
    const rawCookieStr = cookieStore
      .getAll()
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    if (!hasSupabaseAuthSessionCookie(rawCookieStr)) {
      return null;
    }
    const rawHdr = cookieStore.get(HEADER_SNAPSHOT_COOKIE)?.value;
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
    };
  } catch {
    return null;
  }
}

async function readInitialLocale(): Promise<Locale> {
  try {
    const cookieStore = await cookies();
    return normalizeLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  } catch {
    return "vi";
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [initialHeader, initialLocale] = await Promise.all([
    readInitialHeaderSnapshot(),
    readInitialLocale(),
  ]);

  return (
    <html lang={initialLocale} suppressHydrationWarning>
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
        <LocaleProvider initialLocale={initialLocale}>
          <Suspense fallback={null}>
            <NavigationProgress />
          </Suspense>
          <InitialHeaderProvider initialHeader={initialHeader}>
            <SessionLifecycleGuard />
            <div className="flex-1">{children}</div>
            <SiteFooter />
          </InitialHeaderProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
