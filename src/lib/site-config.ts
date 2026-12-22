export const DEFAULT_SITE_URL = "https://soisan.io.vn";
export const SUPPORT_EMAIL = "support@soisan.io.vn";
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`;

/**
 * Returns the canonical site origin without trailing slashes.
 */
export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return DEFAULT_SITE_URL;
  return raw.replace(/\/+$/, "") || DEFAULT_SITE_URL;
}
