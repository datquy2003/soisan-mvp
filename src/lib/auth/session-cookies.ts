export const FRESH_AUTH_COOKIE_NAME = "soisan_fresh_auth";

export interface CookieLikeOptions {
  path?: string;
  domain?: string;
  maxAge?: number;
  expires?: Date | number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none" | boolean;
  priority?: "low" | "medium" | "high";
  partitioned?: boolean;
}

/**
 * Converts persistent cookie options (e.g. Supabase's default 400-day maxAge)
 * into ephemeral Browser Session Cookie options while preserving cookie-deletion
 * instructions (empty value, maxAge <= 0, or past expires).
 *
 * Edge-runtime safe (zero browser/Node-only globals).
 */
export function toSessionCookieOptions<T extends CookieLikeOptions>(
  value: string,
  options?: T
): T {
  if (!options) return {} as T;

  const isDelete =
    value === "" ||
    (typeof options.maxAge === "number" && options.maxAge <= 0) ||
    (options.expires instanceof Date && options.expires.getTime() <= Date.now()) ||
    (typeof options.expires === "number" && options.expires <= Date.now());

  if (isDelete) {
    return {
      ...options,
      maxAge: 0,
      expires: options.expires ?? new Date(0),
    };
  }

  const next = { ...options };
  delete next.maxAge;
  delete next.expires;
  return next;
}

const SB_AUTH_TOKEN_COOKIE_RE = /^sb-[a-z0-9_-]+-auth-token(?:\.\d+)?$/i;

/**
 * Detects when `@supabase/ssr`'s `createServerClient` tries to clear `sb-<ref>-auth-token*`
 * cookies with ZERO replacement auth-token chunks (triggered when a server request loses a
 * concurrent 1-hour JWT refresh-token rotation race against the browser's `autoRefreshToken`).
 *
 * - Returns `true` ONLY for pure auth-token wipes (blocks accidental `Max-Age=0` responses
 *   from read/data API routes & middleware that would overwrite the browser's freshly rotated cookie).
 * - Returns `false` for `TOKEN_REFRESHED` writes (even when chunk count shrinks from `.0`+`.1` to `.0`,
 *   because at least one non-empty auth-token chunk is written in the same batch) and for PKCE verifiers.
 */
export function isPureAuthTokenClearBatch(
  cookiesToSet: ReadonlyArray<{
    name: string;
    value: string;
    options?: CookieLikeOptions;
  }>
): boolean {
  let hasAuthTokenDelete = false;
  let hasAuthTokenWrite = false;
  for (const item of cookiesToSet) {
    if (!SB_AUTH_TOKEN_COOKIE_RE.test(item.name)) continue;
    const isDelete =
      item.value === "" ||
      (typeof item.options?.maxAge === "number" && item.options.maxAge <= 0) ||
      (item.options?.expires instanceof Date &&
        item.options.expires.getTime() <= Date.now()) ||
      (typeof item.options?.expires === "number" &&
        item.options.expires <= Date.now());
    if (isDelete) {
      hasAuthTokenDelete = true;
    } else {
      hasAuthTokenWrite = true;
    }
  }
  return hasAuthTokenDelete && !hasAuthTokenWrite;
}
