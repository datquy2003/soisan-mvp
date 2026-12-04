import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  type CookieLikeOptions,
  toSessionCookieOptions,
} from "@/lib/auth/session-cookies";

let cachedClient: SupabaseClient | null = null;

function readDocumentCookies(): Array<{ name: string; value: string }> {
  if (typeof document === "undefined" || !document.cookie) return [];
  const results: Array<{ name: string; value: string }> = [];
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!name) continue;
    let value = rawVal;
    try {
      value = decodeURIComponent(rawVal);
    } catch {
      value = rawVal;
    }
    results.push({ name, value });
  }
  return results;
}

function serializeBrowserCookie(
  name: string,
  value: string,
  rawOptions?: CookieLikeOptions
): string {
  const options = toSessionCookieOptions(value, rawOptions);
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path ?? "/"}`);
  if (options.domain) {
    parts.push(`Domain=${options.domain}`);
  }
  if (typeof options.maxAge === "number") {
    parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  }
  if (options.expires instanceof Date) {
    parts.push(`Expires=${options.expires.toUTCString()}`);
  } else if (typeof options.expires === "number") {
    parts.push(`Expires=${new Date(options.expires).toUTCString()}`);
  }
  const sameSite =
    options.sameSite === true
      ? "Strict"
      : typeof options.sameSite === "string"
        ? options.sameSite.charAt(0).toUpperCase() + options.sameSite.slice(1)
        : "Lax";
  parts.push(`SameSite=${sameSite}`);
  const isHttps =
    typeof window !== "undefined" && window.location.protocol === "https:";
  if (options.secure || isHttps) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (cachedClient) return cachedClient;

  cachedClient = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return readDocumentCookies();
        },
        setAll(cookiesToSet) {
          if (typeof document === "undefined") return;
          for (const { name, value, options } of cookiesToSet) {
            document.cookie = serializeBrowserCookie(
              name,
              value,
              options as CookieLikeOptions | undefined
            );
          }
        },
      },
    }
  );
  return cachedClient;
}
