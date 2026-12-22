import type { PlanTier, SupportReportRecord } from "@/lib/db/types";
import type { SupportReportStatus } from "@/lib/profile/validation";

export const SUPPORT_BADGE_EVENT = "soisan:support-badges-updated";

const ADMIN_SEEN_KEY_PREFIX = "soisan_admin_seen_reports_v1_";
const USER_REPLY_SEEN_KEY_PREFIX = "soisan_user_seen_replies_v1_";
const MAX_STORED_SEEN_IDS = 300;

export interface SupportBadgeEventDetail {
  adminUnreadOpen?: number;
  adminInProgress?: number;
  userUnreadReplies?: number;
}

export interface UnreadSupportSummary {
  userUnreadReplies: number;
  adminUnreadOpen: number;
  adminInProgress: number;
}

export interface AdminQuickReplyTemplate {
  id: string;
  label: string;
  text: string;
}

export const ADMIN_QUICK_REPLIES: AdminQuickReplyTemplate[] = [
  {
    id: "checking",
    label: "Đã tiếp nhận & đang kiểm tra",
    text: "Chào bạn, SoiSàn đã tiếp nhận báo cáo sự cố của bạn và đang kiểm tra chi tiết. Chúng tôi sẽ phản hồi kết quả xử lý trong thời gian sớm nhất!",
  },
  {
    id: "guide_excel",
    label: "Hướng dẫn đúng file Quyết toán",
    text: "Chào bạn, lỗi này thường do chọn nhầm file Danh sách đơn hàng thay vì file Doanh thu/Quyết toán. Bạn vui lòng xuất đúng file Quyết toán (Shopee: Tài chính → Doanh thu → Xuất báo cáo; TikTok: Tài chính → Giao dịch đã quyết toán → Export) rồi thử lại nhé!",
  },
  {
    id: "fixed",
    label: "Đã khắc phục xong",
    text: "Chào bạn, sự cố bạn phản ánh đã được đội ngũ kỹ thuật kiểm tra và xử lý hoàn tất. Bạn vui lòng tải lại trang (F5) và kiểm tra lại giúp SoiSàn nhé!",
  },
  {
    id: "need_info",
    label: "Cần thêm cột / mã đơn lệch",
    text: "Chào bạn, để SoiSàn kiểm tra chính xác hơn, bạn vui lòng phản hồi giúp chúng tôi tên các cột tiêu đề trong file Excel và 1–2 mã đơn hàng bị lệch kèm mô tả bước thao tác nhé!",
  },
];

export const PLAN_PRIORITY_RANK: Record<PlanTier, number> = {
  agency: 3,
  pro: 2,
  free: 1,
};

const STATUS_PRIORITY_RANK: Record<SupportReportStatus, number> = {
  open: 0,
  in_progress: 1,
  resolved: 2,
  closed: 3,
};

export interface AdminInboxCounts {
  totalOpen: number;
  unreadOpen: number;
  inProgress: number;
}

/**
 * Pure check for whether an Admin report is still unread.
 * Authoritative DB `adminSeenAt` takes precedence; local `seenOpenIds` acts as
 * instant optimistic fallback before DB refresh completes.
 */
export function isAdminReportUnread(
  report: Pick<SupportReportRecord, "id" | "status" | "adminSeenAt">,
  seenOpenIds?: ReadonlySet<string>
): boolean {
  if (report.status !== "open") return false;
  if (report.adminSeenAt) return false;
  if (seenOpenIds && seenOpenIds.has(report.id)) return false;
  return true;
}

/**
 * Pure check for whether a User report has an unread Admin reply.
 * Compares DB `userSeenReplyAt` against `repliedAt` (or `updatedAt`),
 * with local `seenReplyKeys` as optimistic cache.
 */
export function isUserReplyUnread(
  report: Pick<
    SupportReportRecord,
    "id" | "adminReply" | "repliedAt" | "updatedAt" | "userSeenReplyAt"
  >,
  seenReplyKeys?: ReadonlySet<string>
): boolean {
  if (!report.adminReply || !report.adminReply.trim()) return false;
  const replyStamp = report.repliedAt ?? report.updatedAt;
  if (report.userSeenReplyAt) {
    const seenMs = Date.parse(report.userSeenReplyAt);
    const replyMs = Date.parse(replyStamp);
    if (Number.isFinite(seenMs) && (!Number.isFinite(replyMs) || seenMs >= replyMs)) {
      return false;
    }
  }
  if (seenReplyKeys && seenReplyKeys.has(buildUserReplySeenKey(report))) {
    return false;
  }
  return true;
}

export function computeAdminInboxCounts(
  reports: Pick<SupportReportRecord, "id" | "status" | "adminSeenAt">[],
  seenOpenIds: ReadonlySet<string>
): AdminInboxCounts {
  let totalOpen = 0;
  let unreadOpen = 0;
  let inProgress = 0;

  for (const r of reports) {
    if (r.status === "open") {
      totalOpen += 1;
      if (isAdminReportUnread(r, seenOpenIds)) {
        unreadOpen += 1;
      }
    } else if (r.status === "in_progress") {
      inProgress += 1;
    }
  }

  return { totalOpen, unreadOpen, inProgress };
}

/**
 * Sorts Admin support inbox reports by urgency:
 * 1) Unread `open` -> seen `open` -> `in_progress` -> `resolved` -> `closed`
 * 2) Higher plan tier first (`agency` > `pro` > `free`)
 * 3) Newest createdAt first
 */
export function sortAdminReports(
  reports: SupportReportRecord[],
  seenOpenIds: ReadonlySet<string> = new Set()
): SupportReportRecord[] {
  return [...reports].sort((a, b) => {
    const aUnread = isAdminReportUnread(a, seenOpenIds) ? 0 : 1;
    const bUnread = isAdminReportUnread(b, seenOpenIds) ? 0 : 1;
    if (aUnread !== bUnread) return aUnread - bUnread;

    const statusDiff =
      STATUS_PRIORITY_RANK[a.status] - STATUS_PRIORITY_RANK[b.status];
    if (statusDiff !== 0) return statusDiff;

    const planDiff =
      (PLAN_PRIORITY_RANK[b.planTier] ?? 0) -
      (PLAN_PRIORITY_RANK[a.planTier] ?? 0);
    if (planDiff !== 0) return planDiff;

    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

function readStoredIdList(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function writeStoredIdList(key: string, ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    const capped = ids.slice(-MAX_STORED_SEEN_IDS);
    window.localStorage.setItem(key, JSON.stringify(capped));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function dispatchSupportBadgeUpdate(
  detail?: SupportBadgeEventDetail
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<SupportBadgeEventDetail>(SUPPORT_BADGE_EVENT, {
      detail: detail ?? {},
    })
  );
}

export function getSeenAdminReportIds(adminUserId: string): Set<string> {
  if (!adminUserId) return new Set();
  return new Set(readStoredIdList(`${ADMIN_SEEN_KEY_PREFIX}${adminUserId}`));
}

export function countUnreadAdminReportIds(
  adminUserId: string,
  openReportIds: string[]
): number {
  if (!adminUserId || openReportIds.length === 0) return 0;
  const seen = getSeenAdminReportIds(adminUserId);
  let unread = 0;
  for (const id of openReportIds) {
    if (!seen.has(id)) unread += 1;
  }
  return unread;
}

/**
 * Shared badge resolver used by both AppHeader and AdminDashboardPage so unread
 * counts never diverge across navigation or race conditions.
 */
export function resolveAdminBadgeCountsFromStats(
  adminUserId: string | null | undefined,
  stats?: {
    openReportIds?: string[];
    unreadOpenReportIds?: string[];
    openReportsCount?: number;
    unreadOpenReportsCount?: number;
    inProgressReportsCount?: number;
  } | null
): { unreadOpen: number; inProgress: number } {
  if (!stats) return { unreadOpen: 0, inProgress: 0 };
  const inProgress = stats.inProgressReportsCount ?? 0;

  if (Array.isArray(stats.unreadOpenReportIds)) {
    const uid = adminUserId && adminUserId.trim() ? adminUserId : "admin";
    return {
      unreadOpen: countUnreadAdminReportIds(uid, stats.unreadOpenReportIds),
      inProgress,
    };
  }
  if (typeof stats.unreadOpenReportsCount === "number") {
    return {
      unreadOpen: stats.unreadOpenReportsCount,
      inProgress,
    };
  }
  if (Array.isArray(stats.openReportIds)) {
    const uid = adminUserId && adminUserId.trim() ? adminUserId : "admin";
    return {
      unreadOpen: countUnreadAdminReportIds(uid, stats.openReportIds),
      inProgress,
    };
  }
  return {
    unreadOpen: stats.openReportsCount ?? 0,
    inProgress,
  };
}

export function markAdminReportsSeen(
  adminUserId: string,
  openReportIds: string[]
): void {
  if (!adminUserId || openReportIds.length === 0) return;
  const key = `${ADMIN_SEEN_KEY_PREFIX}${adminUserId}`;
  const merged = Array.from(new Set([...readStoredIdList(key), ...openReportIds]));
  writeStoredIdList(key, merged);
  dispatchSupportBadgeUpdate({ adminUnreadOpen: 0 });
}

export function buildUserReplySeenKey(
  report: Pick<SupportReportRecord, "id" | "repliedAt" | "updatedAt">
): string {
  return `${report.id}:${report.repliedAt ?? report.updatedAt}`;
}

export function getSeenUserReplyKeys(userId: string): Set<string> {
  if (!userId) return new Set();
  return new Set(readStoredIdList(`${USER_REPLY_SEEN_KEY_PREFIX}${userId}`));
}

export function countUnreadUserReplies(
  userId: string,
  reports: Pick<
    SupportReportRecord,
    "id" | "adminReply" | "repliedAt" | "updatedAt" | "userSeenReplyAt"
  >[]
): number {
  if (!userId || reports.length === 0) return 0;
  const seen = getSeenUserReplyKeys(userId);
  let unread = 0;
  for (const report of reports) {
    if (isUserReplyUnread(report, seen)) {
      unread += 1;
    }
  }
  return unread;
}

export function markUserRepliesSeen(
  userId: string,
  reports: Pick<
    SupportReportRecord,
    "id" | "adminReply" | "repliedAt" | "updatedAt"
  >[]
): void {
  if (!userId) return;
  const keysToAdd = reports
    .filter((r) => Boolean(r.adminReply && r.adminReply.trim()))
    .map((r) => buildUserReplySeenKey(r));

  if (keysToAdd.length === 0) return;
  const storageKey = `${USER_REPLY_SEEN_KEY_PREFIX}${userId}`;
  const merged = Array.from(new Set([...readStoredIdList(storageKey), ...keysToAdd]));
  writeStoredIdList(storageKey, merged);
  dispatchSupportBadgeUpdate({ userUnreadReplies: 0 });
}

function normalizeTextForDupCheck(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export interface RecentReportCandidate {
  title: string;
  description: string;
  createdAt: string;
}

/**
 * Blocks accidental double-submissions or spam duplicates with identical title + description
 * submitted within `windowMs` (default 10 minutes).
 */
export function isDuplicateReportSubmission(
  existingReports: RecentReportCandidate[],
  nextTitle: string,
  nextDescription: string,
  nowMs: number = Date.now(),
  windowMs: number = 10 * 60 * 1000
): boolean {
  const normTitle = normalizeTextForDupCheck(nextTitle);
  const normDesc = normalizeTextForDupCheck(nextDescription);
  if (!normTitle && !normDesc) return false;

  return existingReports.some((r) => {
    const createdMs = Date.parse(r.createdAt);
    if (!Number.isFinite(createdMs)) return false;
    if (nowMs - createdMs > windowMs || createdMs - nowMs > windowMs) {
      return false;
    }
    return (
      normalizeTextForDupCheck(r.title) === normTitle &&
      normalizeTextForDupCheck(r.description) === normDesc
    );
  });
}
