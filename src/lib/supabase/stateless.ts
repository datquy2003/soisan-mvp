import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/**
 * Creates a clean, ephemeral Supabase client with ZERO cookie/session persistence.
 * Used exclusively by `/auth/confirm` and recovery-switch endpoints so calling
 * `verifyOtp({ token_hash, type })` NEVER overwrites an already-signed-in user's
 * browser cookies (Item 12A & 12B) and NEVER creates a premature login session
 * during password recovery (Item 11).
 */
export function createStatelessSupabaseAnonClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );
}
