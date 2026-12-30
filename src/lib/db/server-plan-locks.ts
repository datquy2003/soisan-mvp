import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Invokes the service_role-only PostgreSQL RPC `public.reconcile_user_plan_locks`
 * to atomically stamp or clear persistent `locked_at` timestamps on `shops` and `audit_sessions`.
 *
 * @param allowUnlock - Pass `true` ONLY on paid activation/renewal (SePay) or Admin upgrade/grant
 *   to an active higher/equal paid tier or Superadmin. Pass `false` on expiry or downgrade so
 *   already-locked rows are NEVER promoted ("Zero Promotion / Cấm đôn suất").
 */
export async function syncUserPlanLocksInDb(
  admin: SupabaseClient,
  userId: string,
  allowUnlock: boolean
): Promise<void> {
  const { error } = await admin.rpc("reconcile_user_plan_locks", {
    p_user_id: userId,
    p_allow_unlock: allowUnlock,
  });

  if (error) {
    console.error(
      `[syncUserPlanLocksInDb] reconcile_user_plan_locks failed for ${userId} (allowUnlock=${allowUnlock}):`,
      error.message
    );
  }
}
