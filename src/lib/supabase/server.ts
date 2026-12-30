import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  isPureAuthTokenClearBatch,
  toSessionCookieOptions,
} from "@/lib/auth/session-cookies";

export async function getSupabaseServerClient(opts?: {
  allowSessionClear?: boolean;
}): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured()) return null;

  const cookieStore = await cookies();
  const allowSessionClear = Boolean(opts?.allowSessionClear);

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          if (!allowSessionClear && isPureAuthTokenClearBatch(cookiesToSet)) {
            return;
          }
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(
                name,
                value,
                toSessionCookieOptions(value, options)
              )
            );
          } catch {
            // Safe to ignore in Server Components where response cookies are read-only
          }
        },
      },
    }
  );
}
