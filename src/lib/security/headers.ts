export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

export interface SecurityHeaderOptions {
  isProd: boolean;
  supabaseUrl?: string | null;
}

function extractHttpOrigin(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Builds a strict, production-safe Content-Security-Policy for SoiSàn.
 * - Blocks framing/clickjacking (frame-ancestors 'none') and plugins (object-src 'none').
 * - Omits 'unsafe-eval' in production (xlsx & Recharts run without eval/Function).
 * - Whitelists Supabase API/Auth/Realtime, VietQR images, and HTTPS OAuth avatars.
 */
export function buildContentSecurityPolicy(
  options: SecurityHeaderOptions
): string {
  const { isProd, supabaseUrl } = options;

  const connectOrigins = new Set<string>([
    "'self'",
    "https://*.supabase.co",
    "wss://*.supabase.co",
    "https://accounts.google.com/gsi/",
    "https://cloudflareinsights.com",
  ]);
  const formOrigins = new Set<string>([
    "'self'",
    "https://*.supabase.co",
    "https://accounts.google.com",
  ]);

  const customSupabaseOrigin = extractHttpOrigin(supabaseUrl);
  if (customSupabaseOrigin) {
    connectOrigins.add(customSupabaseOrigin);
    connectOrigins.add(customSupabaseOrigin.replace(/^http/i, "ws"));
    formOrigins.add(customSupabaseOrigin);
  }

  const directives = [
    "default-src 'self'",
    isProd
      ? "script-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/client https://static.cloudflareinsights.com"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com/gsi/client https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${Array.from(connectOrigins).join(" ")}`,
    "frame-src 'self' https://accounts.google.com/gsi/",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action ${Array.from(formOrigins).join(" ")}`,
  ];

  if (isProd) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

/**
 * Returns the full set of HTTP security headers applied by Next.js across all routes.
 */
export function buildSecurityHeaders(
  options: SecurityHeaderOptions
): SecurityHeaderEntry[] {
  const headers: SecurityHeaderEntry[] = [
    {
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy(options),
    },
    {
      key: "X-Frame-Options",
      value: "DENY",
    },
    {
      key: "X-Content-Type-Options",
      value: "nosniff",
    },
    {
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
    },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
    {
      key: "X-DNS-Prefetch-Control",
      value: "off",
    },
    {
      key: "Cross-Origin-Opener-Policy",
      value: "same-origin-allow-popups",
    },
  ];

  if (options.isProd) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=31536000; includeSubDomains",
    });
  }

  return headers;
}
