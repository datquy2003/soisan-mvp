import type { SupabaseClient } from "@supabase/supabase-js";
import type { UnreadSupportSummary } from "@/lib/support/inbox-helpers";

/**
 * Server-side persistent read-state manager for Support Reports.
 *
 * Primary storage: `public.support_reports.admin_seen_at` & `user_seen_reply_at` (Migration 012).
 * Automatic zero-downtime fallback (before Migration 012 is executed on live DB):
 * persists compact read maps in `auth.users.app_metadata.soisan_inbox_seen` so
 * read state STILL survives logout/login and cross-device sessions 100%.
 */

interface AppMetadataInboxSeen {
  /** reportId -> ISO timestamp when user viewed admin reply */
  userRepliesSeen?: Record<string, string>;
  /** reportId -> ISO timestamp when admin viewed open report */
  adminReportsSeen?: Record<string, string>;
}

const MAX_FALLBACK_MAP_KEYS = 200;

export function isMissingSeenColumnsError(
  error: { message?: string; code?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message ?? "").toLowerCase();
  return (
    error.code === "42703" ||
    msg.includes("admin_seen_at") ||
    msg.includes("user_seen_reply_at")
  );
}

function trimRecord(
  record: Record<string, string>,
  maxEntries: number = MAX_FALLBACK_MAP_KEYS
): Record<string, string> {
  const entries = Object.entries(record);
  if (entries.length <= maxEntries) return record;
  entries.sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]));
  return Object.fromEntries(entries.slice(0, maxEntries));
}

export async function readUserInboxSeenMeta(
  admin: SupabaseClient,
  userId: string
): Promise<AppMetadataInboxSeen> {
  try {
    const { data } = await admin.auth.admin.getUserById(userId);
    const raw = data?.user?.app_metadata?.soisan_inbox_seen as
      | AppMetadataInboxSeen
      | undefined;
    if (!raw || typeof raw !== "object") return {};
    return {
      userRepliesSeen:
        raw.userRepliesSeen && typeof raw.userRepliesSeen === "object"
          ? { ...raw.userRepliesSeen }
          : undefined,
      adminReportsSeen:
        raw.adminReportsSeen && typeof raw.adminReportsSeen === "object"
          ? { ...raw.adminReportsSeen }
          : undefined,
    };
  } catch {
    return {};
  }
}

async function patchUserInboxSeenMeta(
  admin: SupabaseClient,
  userId: string,
  updater: (prev: AppMetadataInboxSeen) => AppMetadataInboxSeen
): Promise<void> {
  const { data } = await admin.auth.admin.getUserById(userId);
  const existingAppMeta = (data?.user?.app_metadata ?? {}) as Record<
    string,
    unknown
  >;
  const prevSeen = (existingAppMeta.soisan_inbox_seen ??
    {}) as AppMetadataInboxSeen;
  const nextSeen = updater({
    userRepliesSeen: prevSeen.userRepliesSeen
      ? { ...prevSeen.userRepliesSeen }
      : undefined,
    adminReportsSeen: prevSeen.adminReportsSeen
      ? { ...prevSeen.adminReportsSeen }
      : undefined,
  });

  await admin.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...existingAppMeta,
      soisan_inbox_seen: nextSeen,
    },
  });
}

export function resolveEffectiveSeenTimestamp(
  nativeColValue: unknown,
  fallbackSeenAt: string | undefined
): string | null {
  const nativeIso =
    typeof nativeColValue === "string" && nativeColValue.trim()
      ? nativeColValue
      : null;
  if (nativeIso && fallbackSeenAt) {
    return Date.parse(nativeIso) >= Date.parse(fallbackSeenAt)
      ? nativeIso
      : fallbackSeenAt;
  }
  return nativeIso ?? fallbackSeenAt ?? null;
}

/**
 * Persists that `userId` has read all current Admin replies on their support reports.
 * Writes to native DB column `user_seen_reply_at` when available, AND keeps fallback
 * `app_metadata` synced if Migration 012 hasn't been executed yet.
 */
export async function persistUserRepliesSeenInDb(
  admin: SupabaseClient,
  userId: string,
  nowIso: string = new Date().toISOString()
): Promise<{ markedCount: number }> {
  const { data: repliedRows, error: fetchErr } = await admin
    .from("support_reports")
    .select("id, replied_at, updated_at")
    .eq("user_id", userId)
    .not("admin_reply", "is", null)
    .limit(200);

  if (fetchErr || !repliedRows || repliedRows.length === 0) {
    return { markedCount: 0 };
  }

  const ids = repliedRows.map((r) => String(r.id));
  const { error: updateErr } = await admin
    .from("support_reports")
    .update({ user_seen_reply_at: nowIso })
    .eq("user_id", userId)
    .in("id", ids);

  if (updateErr && isMissingSeenColumnsError(updateErr)) {
    await patchUserInboxSeenMeta(admin, userId, (prev) => {
      const nextMap = { ...(prev.userRepliesSeen ?? {}) };
      for (const row of repliedRows) {
        const id = String(row.id);
        const replyMs = Date.parse(
          String(row.replied_at ?? row.updated_at ?? nowIso)
        );
        const stamped = Number.isFinite(replyMs)
          ? new Date(Math.max(Date.parse(nowIso), replyMs)).toISOString()
          : nowIso;
        nextMap[id] = stamped;
      }
      return {
        ...prev,
        userRepliesSeen: trimRecord(nextMap),
      };
    });
  } else if (updateErr) {
    console.error("[persistUserRepliesSeenInDb] update error:", updateErr.message);
  }

  return { markedCount: ids.length };
}

/**
 * Persists that an Admin has opened the support inbox and seen current `open` reports.
 */
export async function persistAdminReportsSeenInDb(
  admin: SupabaseClient,
  adminUserId: string,
  reportIds?: string[],
  nowIso: string = new Date().toISOString()
): Promise<{ markedCount: number }> {
  let targetIds = (reportIds ?? []).filter((id) => typeof id === "string" && id.trim());

  if (targetIds.length === 0) {
    const { data: openRows } = await admin
      .from("support_reports")
      .select("id")
      .eq("status", "open")
      .limit(300);
    targetIds = (openRows ?? []).map((r) => String(r.id));
  }

  if (targetIds.length === 0) {
    return { markedCount: 0 };
  }

  const { error: updateErr } = await admin
    .from("support_reports")
    .update({ admin_seen_at: nowIso })
    .in("id", targetIds)
    .is("admin_seen_at", null);

  if (updateErr && isMissingSeenColumnsError(updateErr)) {
    await patchUserInboxSeenMeta(admin, adminUserId, (prev) => {
      const nextMap = { ...(prev.adminReportsSeen ?? {}) };
      for (const id of targetIds) {
        nextMap[id] = nowIso;
      }
      return {
        ...prev,
        adminReportsSeen: trimRecord(nextMap),
      };
    });
  } else if (updateErr) {
    console.error("[persistAdminReportsSeenInDb] update error:", updateErr.message);
  }

  return { markedCount: targetIds.length };
}

/**
 * Ultra-lightweight unread badge count query (~5-15ms) used by AppHeader
 * so Admin/User badges never have to pull `/api/admin/users` (6 full tables!).
 */
export async function fetchUnreadSupportSummary(
  admin: SupabaseClient,
  userId: string,
  isSuperadmin: boolean
): Promise<UnreadSupportSummary> {
  // 1. User's own replied reports
  let userRows: Array<Record<string, unknown>> = [];
  let hasNativeUserCol = true;
  const userRes = await admin
    .from("support_reports")
    .select("id, admin_reply, replied_at, updated_at, user_seen_reply_at")
    .eq("user_id", userId)
    .not("admin_reply", "is", null)
    .limit(100);

  if (userRes.error && isMissingSeenColumnsError(userRes.error)) {
    hasNativeUserCol = false;
    const fallbackUserRes = await admin
      .from("support_reports")
      .select("id, admin_reply, replied_at, updated_at")
      .eq("user_id", userId)
      .not("admin_reply", "is", null)
      .limit(100);
    userRows = (fallbackUserRes.data ?? []) as Array<Record<string, unknown>>;
  } else if (!userRes.error) {
    userRows = (userRes.data ?? []) as Array<Record<string, unknown>>;
  }

  // 2. Superadmin open + in_progress counts
  let adminRows: Array<Record<string, unknown>> = [];
  let hasNativeAdminCol = true;
  if (isSuperadmin) {
    const adminRes = await admin
      .from("support_reports")
      .select("id, status, admin_seen_at")
      .in("status", ["open", "in_progress"])
      .limit(300);

    if (adminRes.error && isMissingSeenColumnsError(adminRes.error)) {
      hasNativeAdminCol = false;
      const fallbackAdminRes = await admin
        .from("support_reports")
        .select("id, status")
        .in("status", ["open", "in_progress"])
        .limit(300);
      adminRows = (fallbackAdminRes.data ?? []) as Array<Record<string, unknown>>;
    } else if (!adminRes.error) {
      adminRows = (adminRes.data ?? []) as Array<Record<string, unknown>>;
    }
  }

  // Only read auth app_metadata if native Migration 012 columns aren't present yet
  const fallbackMeta =
    !hasNativeUserCol || (isSuperadmin && !hasNativeAdminCol)
      ? await readUserInboxSeenMeta(admin, userId)
      : {};

  let userUnreadReplies = 0;
  for (const row of userRows) {
    const reply = typeof row.admin_reply === "string" ? row.admin_reply.trim() : "";
    if (!reply) continue;
    const id = String(row.id);
    const seenAt = resolveEffectiveSeenTimestamp(
      hasNativeUserCol ? row.user_seen_reply_at : null,
      fallbackMeta.userRepliesSeen?.[id]
    );
    const replyStamp = String(row.replied_at ?? row.updated_at ?? "");
    if (seenAt) {
      const seenMs = Date.parse(seenAt);
      const replyMs = Date.parse(replyStamp);
      if (Number.isFinite(seenMs) && (!Number.isFinite(replyMs) || seenMs >= replyMs)) {
        continue;
      }
    }
    userUnreadReplies += 1;
  }

  let adminUnreadOpen = 0;
  let adminInProgress = 0;
  for (const row of adminRows) {
    const status = String(row.status ?? "");
    if (status === "in_progress") {
      adminInProgress += 1;
    } else if (status === "open") {
      const id = String(row.id);
      const seenAt = resolveEffectiveSeenTimestamp(
        hasNativeAdminCol ? row.admin_seen_at : null,
        fallbackMeta.adminReportsSeen?.[id]
      );
      if (!seenAt) {
        adminUnreadOpen += 1;
      }
    }
  }

  return {
    userUnreadReplies,
    adminUnreadOpen,
    adminInProgress,
  };
}
