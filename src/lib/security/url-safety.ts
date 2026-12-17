const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ensures post-auth redirect paths stay strictly relative to our origin.
 * Blocks protocol-relative (`//evil.com`), backslash (`/\evil.com`), and control characters.
 */
export function sanitizeNextPath(rawNext: string | null | undefined): string {
  if (!rawNext) return "/dashboard";
  if (
    !rawNext.startsWith("/") ||
    rawNext.startsWith("//") ||
    rawNext.startsWith("/\\") ||
    rawNext.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(rawNext)
  ) {
    return "/dashboard";
  }
  return rawNext;
}

/**
 * Resolves a trusted server-side origin for auth/password-reset email redirects.
 * NEVER trusts client-supplied `body.origin`.
 */
export function resolveTrustedAppOrigin(
  requestUrl: string,
  configuredSiteUrl?: string | null
): string {
  const trimmedConfigured = (configuredSiteUrl ?? "").trim();
  if (trimmedConfigured) {
    try {
      const parsed = new URL(trimmedConfigured);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Fall through to canonical request URL origin
    }
  }
  return new URL(requestUrl).origin;
}

/**
 * Defense-in-depth sanitizer for rendering external shop links (`href`) from DB records.
 * Allows strictly `http:` / `https:` URLs with a dotted hostname; rejects `javascript:`, `data:`, etc.
 */
export function toSafeExternalHttpUrl(
  rawUrl: string | null | undefined
): string {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed || trimmed.length > 500) return "";
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      !parsed.hostname ||
      !parsed.hostname.includes(".")
    ) {
      return "";
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

export function isValidUuid(value: string | null | undefined): boolean {
  if (!value) return false;
  return UUID_REGEX.test(value.trim());
}
