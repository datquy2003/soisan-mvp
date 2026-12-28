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
