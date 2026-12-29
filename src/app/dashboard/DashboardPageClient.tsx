"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Store,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  History,
  ArrowRight,
  AlertOctagon,
  TrendingUp,
  FileSpreadsheet,
  Crown,
  Filter,
  Building2,
  Download,
  Lock,
  CheckCircle2,
  Sparkles,
  Search,
  GitCompareArrows,
  ArrowLeftRight,
  BadgeDollarSign,
  Wallet,
  AlarmClock,
  LogIn,
  UserPlus,
  ShieldCheck,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useInitialHeaderSnapshot } from "@/components/InitialHeaderProvider";
import { PaginationBar } from "@/components/PaginationBar";
import { ShopSelectorDropdown } from "@/components/ShopSelectorDropdown";
import { useDataLoadingIndicator } from "@/lib/ui/use-data-loading-indicator";
import {
  clearPreFocusBottomInset,
  focusVisibleInputWithoutJump,
  preScrollForMobileInlineEdit,
} from "@/lib/ui/mobile-inline-edit";
import {
  createShop,
  ShopActionError,
  type ShopErrorCode,
  deleteAuditSession,
  deleteAuditSessions,
  deleteShop,
  fetchDashboardClaimDeadlineAlerts,
  fetchRecoveredTicketStats,
  getCurrentProfile,
  getStorageMode,
  listAuditSessions,
  listShops,
  peekCachedDashboardClaimAlerts,
  peekCachedProfile,
  peekCachedRecoveredStats,
  peekCachedSessions,
  peekCachedShops,
  renameAuditSession,
  type RecoveredTicketStats,
  updateAgencyBrandName,
  updateShop,
} from "@/lib/db/audit-service";
import {
  DEFAULT_CLAIM_WINDOW_DAYS,
  type DashboardClaimDeadlineAlerts,
  type SessionClaimDeadlineAlert,
} from "@/lib/reconcile/claim-deadline";
import { compareAuditSessions } from "@/lib/reconcile/report-summary";
import { formatDecimalVi } from "@/lib/reconcile/formatters";
import {
  countShopsByPlatform,
  filterShopsByPlatform,
  MAX_SHOP_NAME_LENGTH,
  paginateItems,
  shouldUseCompactHistoryShopFilter,
  type ShopPlatformFilter,
  SHOPS_PAGE_SIZE,
} from "@/lib/db/shop-helpers";
import {
  computeSessionLockState,
  computeShopLockState,
  getLockedSessionActionMessage,
  getLockedShopActionMessage,
} from "@/lib/db/plan-entitlements";
import type {
  AuditSessionRecord,
  ShopRecord,
  UserProfile,
} from "@/lib/db/types";
import type { Platform } from "@/lib/reconcile/types";
import { formatVnd } from "@/lib/reconcile/engine";
import { inferPlanCycleInfo, PLANS } from "@/lib/payments/vietqr";

const HISTORY_PAGE_SIZE = 10;

const AgencyConsolidatedExportModal = dynamic(
  () =>
    import("@/components/AgencyConsolidatedExportModal").then(
      (m) => m.AgencyConsolidatedExportModal
    ),
  { ssr: false }
);

export function DashboardPageClient({
  initialIsGuest = false,
}: {
  initialIsGuest?: boolean;
}) {
  const initialHeader = useInitialHeaderSnapshot();
  const cachedProfile = peekCachedProfile();
  const cachedShops = peekCachedShops();
  const cachedSessions = peekCachedSessions();

  const [profile, setProfile] = useState<UserProfile | null>(
    () => cachedProfile
  );
  const [shops, setShops] = useState<ShopRecord[]>(() => cachedShops ?? []);
  const [sessions, setSessions] = useState<AuditSessionRecord[]>(
    () => cachedSessions ?? []
  );
  const [loading, setLoading] = useState(
    () => !initialIsGuest && cachedShops === null && cachedSessions === null
  );
  const [secondaryLoading, setSecondaryLoading] = useState(
    () =>
      !initialIsGuest &&
      peekCachedRecoveredStats() === null &&
      peekCachedDashboardClaimAlerts() === null
  );
  useDataLoadingIndicator(loading || secondaryLoading);
  const [selectedShopFilter, setSelectedShopFilter] = useState<string>("ALL");
  const [shopPlatformFilter, setShopPlatformFilter] =
    useState<ShopPlatformFilter>("all");
  const [shopsPage, setShopsPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);

  const [newShopName, setNewShopName] = useState("");
  const [newShopPlatform, setNewShopPlatform] = useState<Platform>("shopee");
  const [creatingShop, setCreatingShop] = useState(false);
  const [shopError, setShopError] = useState<string | null>(null);
  const [shopErrorCode, setShopErrorCode] = useState<ShopErrorCode | null>(null);
  const [newlyCreatedShop, setNewlyCreatedShop] = useState<ShopRecord | null>(
    null
  );

  // Inline shop editing state (rename + switch Shopee <-> TikTok)
  const [editingShopId, setEditingShopId] = useState<string | null>(null);
  const [editShopName, setEditShopName] = useState("");
  const [editShopPlatform, setEditShopPlatform] = useState<Platform>("shopee");
  const [savingShopEdit, setSavingShopEdit] = useState(false);
  const [editShopError, setEditShopError] = useState<string | null>(null);
  const [shopUpdatedNotice, setShopUpdatedNotice] = useState<string | null>(
    null
  );
  const shopNoticeTimerRef = useRef<number | null>(null);

  // Spotlight guided focus when navigated from "+ Tạo gian hàng đầu tiên"
  const [spotlightCreateShop, setSpotlightCreateShop] = useState(false);
  const shopSectionRef = useRef<HTMLElement | null>(null);
  const shopInputRef = useRef<HTMLInputElement | null>(null);

  // Agency White-label & Selective Consolidated Export Modal state
  const [brandInput, setBrandInput] = useState("");
  const [savingBrand, setSavingBrand] = useState(false);
  const [brandSavedMsg, setBrandSavedMsg] = useState<string | null>(null);
  const [brandError, setBrandError] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportSuccessNotice, setExportSuccessNotice] = useState<string | null>(
    null
  );
  const storageMode = getStorageMode();

  // Recovered ROI Tracker, History Search, Inline Rename, Bulk Delete, 2-Period Comparison
  const [recoveredStats, setRecoveredStats] = useState<RecoveredTicketStats>(
    () =>
      peekCachedRecoveredStats() ?? {
        totalAmount: 0,
        totalCount: 0,
        bySessionId: {},
      }
  );
  const [claimDeadlineAlerts, setClaimDeadlineAlerts] =
    useState<DashboardClaimDeadlineAlerts>(
      () =>
        peekCachedDashboardClaimAlerts() ?? {
          windowDays: DEFAULT_CLAIM_WINDOW_DAYS,
          totalUrgentCount: 0,
          totalSoonCount: 0,
          totalActiveCount: 0,
          totalActiveAmount: 0,
          nearestDaysRemaining: null,
          bySession: [],
          bySessionId: {},
        }
    );
  const [historyQuery, setHistoryQuery] = useState("");
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<string>>(
    () => new Set()
  );
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editSessionName, setEditSessionName] = useState("");
  const [savingSessionRename, setSavingSessionRename] = useState(false);
  const [sessionActionError, setSessionActionError] = useState<string | null>(
    null
  );
  const [sessionActionNotice, setSessionActionNotice] = useState<string | null>(
    null
  );
  const [showComparison, setShowComparison] = useState(false);
  const [compareSessionAId, setCompareSessionAId] = useState<string>("");
  const [compareSessionBId, setCompareSessionBId] = useState<string>("");

  const refreshData = async (force = false) => {
    const needsCoreSkeleton =
      !initialIsGuest &&
      peekCachedShops() === null &&
      peekCachedSessions() === null;
    const needsSecondarySkeleton =
      !initialIsGuest &&
      peekCachedRecoveredStats() === null &&
      peekCachedDashboardClaimAlerts() === null;

    if (needsCoreSkeleton) setLoading(true);
    if (needsSecondarySkeleton) setSecondaryLoading(true);

    // Fire Core (Profile + Shops + Sessions) and Secondary (ROI + 7-day Claim Deadlines)
    // in parallel as independent streams so KPIs, shops, and history render immediately
    // without waiting for secondary order-level enrichment queries!
    const corePromise = Promise.all([
      getCurrentProfile({ forceRefresh: force }),
      listShops({ forceRefresh: force }),
      listAuditSessions({ forceRefresh: force }),
    ])
      .then(([p, s, a]) => {
        setProfile(p);
        setBrandInput(p?.agencyBrandName ?? "");
        setShops(s);
        setSessions(a);
      })
      .finally(() => {
        setLoading(false);
      });

    const secondaryPromise = Promise.all([
      fetchRecoveredTicketStats({ forceRefresh: force }),
      fetchDashboardClaimDeadlineAlerts({ forceRefresh: force }),
    ])
      .then(([rec, deadlineAlerts]) => {
        setRecoveredStats(rec);
        setClaimDeadlineAlerts(deadlineAlerts);
      })
      .finally(() => {
        setSecondaryLoading(false);
      });

    await Promise.all([corePromise, secondaryPromise]);
  };

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const wantsCreateShop = urlParams.get("action") === "create-shop";
    const presetPlatform = urlParams.get("platform");
    if (presetPlatform === "shopee" || presetPlatform === "tiktok") {
      setNewShopPlatform(presetPlatform);
    }
    if (wantsCreateShop) {
      setSpotlightCreateShop(true);
      window.history.replaceState(null, "", "/dashboard");
    }
    void refreshData();
  }, []);

  // Sync profile live when plan expires to the second (immediately re-locks paid buttons)
  useEffect(() => {
    const onUpdated = (event: Event) => {
      const next = (event as CustomEvent<UserProfile | null>).detail ?? null;
      setProfile(next);
    };
    window.addEventListener("soisan-profile-updated", onUpdated);
    return () =>
      window.removeEventListener("soisan-profile-updated", onUpdated);
  }, []);

  // Clear temporary bottom scroll runway only after edit closes (or on page unmount)
  useEffect(() => {
    if (!editingSessionId && !editingShopId) {
      clearPreFocusBottomInset();
    }
  }, [editingSessionId, editingShopId]);

  useEffect(() => {
    return () => {
      clearPreFocusBottomInset();
    };
  }, []);

  // Smooth scroll to Shop Management & apply subtle crisp highlight (auto-fades cleanly)
  useEffect(() => {
    if (!spotlightCreateShop) return;
    const scrollTimer = window.setTimeout(() => {
      shopSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      window.setTimeout(() => {
        shopInputRef.current?.focus({ preventScroll: true });
      }, 300);
    }, 100);

    const fadeTimer = window.setTimeout(() => {
      setSpotlightCreateShop(false);
    }, 4500);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSpotlightCreateShop(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(fadeTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [spotlightCreateShop, loading]);

  const tier = profile?.planTier ?? (!initialIsGuest ? initialHeader?.t : undefined) ?? "free";
  const effectiveRole = profile?.role ?? (!initialIsGuest ? initialHeader?.r : undefined) ?? "user";
  const maxShops =
    effectiveRole === "superadmin" ? 999 : PLANS[tier].maxShops;
  const canUseAgencyFeatures =
    effectiveRole === "superadmin" || tier === "agency";

  const shopLock = useMemo(
    () => computeShopLockState(shops, tier, effectiveRole),
    [shops, tier, effectiveRole]
  );

  const sessionLock = useMemo(
    () => computeSessionLockState(sessions, shops, tier, effectiveRole, shopLock),
    [sessions, shops, tier, effectiveRole, shopLock]
  );

  // Immediately clear active shop filter or inline editors if plan downgrade/expiry locks the item
  useEffect(() => {
    if (
      selectedShopFilter !== "ALL" &&
      selectedShopFilter !== "UNASSIGNED" &&
      shopLock.lockedShopIds.has(selectedShopFilter)
    ) {
      setSelectedShopFilter("ALL");
    }
    if (editingShopId && shopLock.lockedShopIds.has(editingShopId)) {
      setEditingShopId(null);
      setEditShopError(null);
    }
    if (editingSessionId && sessionLock.lockedSessionIds.has(editingSessionId)) {
      setEditingSessionId(null);
    }
  }, [
    selectedShopFilter,
    editingShopId,
    editingSessionId,
    shopLock,
    sessionLock,
  ]);

  useEffect(() => {
    return () => {
      if (shopNoticeTimerRef.current !== null) {
        window.clearTimeout(shopNoticeTimerRef.current);
      }
    };
  }, []);

  const flashShopNotice = (msg: string) => {
    if (shopNoticeTimerRef.current !== null) {
      window.clearTimeout(shopNoticeTimerRef.current);
    }
    setShopUpdatedNotice(msg);
    shopNoticeTimerRef.current = window.setTimeout(() => {
      setShopUpdatedNotice(null);
      shopNoticeTimerRef.current = null;
    }, 3000);
  };

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setShopError(null);
    setShopErrorCode(null);
    setCreatingShop(true);
    try {
      const created = await createShop(newShopName, newShopPlatform);
      setNewShopName("");
      setSpotlightCreateShop(false);
      setEditingShopId(null);
      setEditShopError(null);
      if (
        shopPlatformFilter !== "all" &&
        shopPlatformFilter !== created.platform
      ) {
        setShopPlatformFilter("all");
      }
      setShopsPage(1);
      setNewlyCreatedShop(created);
      await refreshData(true);
    } catch (err) {
      setShopError(
        err instanceof Error ? err.message : "Không thể tạo gian hàng."
      );
      setShopErrorCode(
        err instanceof ShopActionError ? err.code : "UNKNOWN"
      );
    } finally {
      setCreatingShop(false);
    }
  };

  const handleStartEditShop = (shop: ShopRecord) => {
    setEditingShopId(shop.id);
    setEditShopName(shop.name);
    setEditShopPlatform(shop.platform);
    setEditShopError(null);
  };

  const handleCancelEditShop = () => {
    setEditingShopId(null);
    setEditShopError(null);
  };

  const handleSaveEditShop = async (shop: ShopRecord, e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = editShopName.trim();
    if (!trimmed) {
      setEditShopError("Vui lòng nhập tên gian hàng.");
      return;
    }
    if (trimmed === shop.name && editShopPlatform === shop.platform) {
      setEditingShopId(null);
      setEditShopError(null);
      return;
    }

    setSavingShopEdit(true);
    setEditShopError(null);
    try {
      const updated = await updateShop(
        shop.id,
        { name: trimmed, platform: editShopPlatform },
        { previousPlatform: shop.platform }
      );
      setShops((prev) =>
        prev.map((s) => (s.id === updated.id ? updated : s))
      );
      setSessions((prev) =>
        prev.map((s) =>
          s.shopId === updated.id ? { ...s, shopName: updated.name } : s
        )
      );
      setNewlyCreatedShop((prev) =>
        prev && prev.id === updated.id ? updated : prev
      );
      setEditingShopId(null);
      flashShopNotice(
        `Đã cập nhật gian hàng "${updated.name}" (${updated.platform === "shopee" ? "Shopee VN" : "TikTok Shop VN"}).`
      );
    } catch (err) {
      setEditShopError(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật thông tin gian hàng."
      );
    } finally {
      setSavingShopEdit(false);
    }
  };

  const handleDeleteShop = async (id: string) => {
    setShopError(null);
    if (editingShopId === id) {
      setEditingShopId(null);
      setEditShopError(null);
    }
    if (newlyCreatedShop?.id === id) {
      setNewlyCreatedShop(null);
    }
    try {
      await deleteShop(id);
      if (selectedShopFilter === id) {
        setSelectedShopFilter("ALL");
      }
      await refreshData(true);
    } catch (err) {
      setShopError(
        err instanceof Error ? err.message : "Không thể xóa gian hàng lúc này."
      );
    }
  };

  const handleShopsPageChange = (nextPage: number) => {
    setShopsPage(nextPage);
    setEditingShopId(null);
    setEditShopError(null);
  };

  const handleShopPlatformFilterChange = (next: ShopPlatformFilter) => {
    setShopPlatformFilter(next);
    setShopsPage(1);
    setEditingShopId(null);
    setEditShopError(null);
  };

  const handleDeleteSession = async (id: string) => {
    setSessionActionError(null);
    try {
      await deleteAuditSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setSelectedSessionIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      void fetchRecoveredTicketStats({ forceRefresh: true })
        .then(setRecoveredStats)
        .catch(() => undefined);
    } catch (err) {
      setSessionActionError(
        err instanceof Error ? err.message : "Không thể xóa phiên đối soát."
      );
    }
  };

  const handleBulkDeleteSessions = async () => {
    const ids = Array.from(selectedSessionIds);
    if (ids.length === 0) return;
    setBulkDeleting(true);
    setSessionActionError(null);
    try {
      await deleteAuditSessions(ids);
      const idSet = new Set(ids);
      setSessions((prev) => prev.filter((s) => !idSet.has(s.id)));
      setSelectedSessionIds(new Set());
      setConfirmBulkDelete(false);
      setSessionActionNotice(`Đã xóa ${ids.length} phiên đối soát khỏi lịch sử.`);
      window.setTimeout(() => setSessionActionNotice(null), 2800);
      void fetchRecoveredTicketStats({ forceRefresh: true })
        .then(setRecoveredStats)
        .catch(() => undefined);
    } catch (err) {
      setSessionActionError(
        err instanceof Error ? err.message : "Không thể xóa các phiên đã chọn."
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  const startRenameSession = (s: AuditSessionRecord) => {
    setSessionActionError(null);
    setEditingSessionId(s.id);
    setEditSessionName(s.fileName);
  };

  const handleSaveRenameSession = async (sessionId: string) => {
    if (savingSessionRename) return;
    setSavingSessionRename(true);
    setSessionActionError(null);
    try {
      const updated = await renameAuditSession(sessionId, editSessionName);
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, fileName: updated.fileName } : s))
      );
      setEditingSessionId(null);
    } catch (err) {
      setSessionActionError(
        err instanceof Error ? err.message : "Không thể đổi tên phiên."
      );
    } finally {
      setSavingSessionRename(false);
    }
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = brandInput.trim();
    if (trimmed.length > 120) {
      setBrandError("Tên thương hiệu White-label tối đa 120 ký tự.");
      return;
    }
    setSavingBrand(true);
    setBrandSavedMsg(null);
    setBrandError(null);
    try {
      await updateAgencyBrandName(trimmed);
      setProfile((prev) =>
        prev ? { ...prev, agencyBrandName: trimmed } : prev
      );
      setBrandSavedMsg("Đã lưu tên thương hiệu in lên file Excel!");
      setTimeout(() => setBrandSavedMsg(null), 2500);
    } catch (err) {
      setBrandError(
        err instanceof Error
          ? err.message
          : "Không thể lưu tên thương hiệu lúc này."
      );
    } finally {
      setSavingBrand(false);
    }
  };

  useEffect(() => {
    setHistoryPage(1);
    setConfirmBulkDelete(false);
  }, [selectedShopFilter, historyQuery]);

  const shopPlatformCounts = useMemo(
    () => countShopsByPlatform(shops),
    [shops]
  );

  const filteredShops = useMemo(
    () => filterShopsByPlatform(shops, shopPlatformFilter),
    [shops, shopPlatformFilter]
  );

  const paginatedShops = useMemo(
    () => paginateItems(filteredShops, shopsPage, SHOPS_PAGE_SIZE),
    [filteredShops, shopsPage]
  );

  useEffect(() => {
    if (paginatedShops.page !== shopsPage) {
      setShopsPage(paginatedShops.page);
    }
  }, [paginatedShops.page, shopsPage]);

  const shopSessionCounts = useMemo(() => {
    const byShop = new Map<string, number>();
    let unassigned = 0;
    for (const s of sessions) {
      if (!s.shopId) {
        unassigned += 1;
      } else {
        byShop.set(s.shopId, (byShop.get(s.shopId) ?? 0) + 1);
      }
    }
    return { byShop, unassigned };
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    if (selectedShopFilter === "ALL") return sessions;
    if (selectedShopFilter === "UNASSIGNED") {
      return sessions.filter((s) => !s.shopId);
    }
    return sessions.filter((s) => s.shopId === selectedShopFilter);
  }, [sessions, selectedShopFilter]);

  // Only unlocked sessions participate in active KPIs, ROI, 7-day Claim Deadline banner & 2-period comparison
  const activeFilteredSessions = useMemo(
    () =>
      filteredSessions.filter((s) => !sessionLock.lockedSessionIds.has(s.id)),
    [filteredSessions, sessionLock]
  );

  const searchedSessions = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    const list = !q
      ? filteredSessions
      : filteredSessions.filter(
          (s) =>
            s.fileName.toLowerCase().includes(q) ||
            (s.shopName ?? "").toLowerCase().includes(q) ||
            (s.periodStart ?? "").toLowerCase().includes(q) ||
            (s.periodEnd ?? "").toLowerCase().includes(q) ||
            s.platform.toLowerCase().includes(q)
        );
    if (sessionLock.lockedCount === 0) return list;
    // Keep active unlocked sessions grouped cleanly at the top while preserving newest-first order
    const unlocked: AuditSessionRecord[] = [];
    const locked: AuditSessionRecord[] = [];
    for (const s of list) {
      if (sessionLock.lockedSessionIds.has(s.id)) locked.push(s);
      else unlocked.push(s);
    }
    return [...unlocked, ...locked];
  }, [filteredSessions, historyQuery, sessionLock]);

  const totalHistoryPages = Math.max(
    1,
    Math.ceil(searchedSessions.length / HISTORY_PAGE_SIZE)
  );

  useEffect(() => {
    if (historyPage > totalHistoryPages) {
      setHistoryPage(totalHistoryPages);
    }
  }, [historyPage, totalHistoryPages]);

  const pagedSessions = useMemo(() => {
    const safePage = Math.min(historyPage, totalHistoryPages);
    const start = (safePage - 1) * HISTORY_PAGE_SIZE;
    return searchedSessions.slice(start, start + HISTORY_PAGE_SIZE);
  }, [searchedSessions, historyPage, totalHistoryPages]);

  useEffect(() => {
    if (activeFilteredSessions.length < 2) {
      setShowComparison(false);
      return;
    }
    const validIds = new Set(activeFilteredSessions.map((s) => s.id));
    if (!compareSessionBId || !validIds.has(compareSessionBId)) {
      setCompareSessionBId(activeFilteredSessions[0].id);
    }
    if (!compareSessionAId || !validIds.has(compareSessionAId)) {
      setCompareSessionAId(activeFilteredSessions[1].id);
    }
  }, [activeFilteredSessions, compareSessionAId, compareSessionBId]);

  const comparisonResult = useMemo(() => {
    if (!showComparison || activeFilteredSessions.length < 2) return null;
    const sessA = activeFilteredSessions.find((s) => s.id === compareSessionAId);
    const sessB = activeFilteredSessions.find((s) => s.id === compareSessionBId);
    if (!sessA || !sessB) return null;
    return compareAuditSessions(sessA, sessB);
  }, [showComparison, activeFilteredSessions, compareSessionAId, compareSessionBId]);

  const recoveredScopeStats = useMemo(() => {
    if (selectedShopFilter === "ALL" && sessionLock.lockedCount === 0) {
      return {
        amount: recoveredStats.totalAmount,
        count: recoveredStats.totalCount,
      };
    }
    let amount = 0;
    let count = 0;
    for (const s of activeFilteredSessions) {
      const entry = recoveredStats.bySessionId[s.id];
      if (entry) {
        amount += entry.amount;
        count += entry.count;
      }
    }
    return { amount, count };
  }, [selectedShopFilter, activeFilteredSessions, recoveredStats, sessionLock.lockedCount]);

  const scopedClaimDeadlines = useMemo(() => {
    const sessionById = new Map(activeFilteredSessions.map((s) => [s.id, s]));
    const items: Array<{
      alert: SessionClaimDeadlineAlert;
      session: AuditSessionRecord;
    }> = [];
    let totalUrgentCount = 0;
    let totalActiveCount = 0;
    let totalActiveAmount = 0;
    let nearestDaysRemaining: number | null = null;

    for (const alert of claimDeadlineAlerts.bySession) {
      const sess = sessionById.get(alert.sessionId);
      if (!sess) continue;
      items.push({ alert, session: sess });
      totalUrgentCount += alert.urgentCount;
      totalActiveCount += alert.activeCount;
      totalActiveAmount += alert.activeAmount;
      if (
        nearestDaysRemaining === null ||
        alert.nearestDaysRemaining < nearestDaysRemaining
      ) {
        nearestDaysRemaining = alert.nearestDaysRemaining;
      }
    }

    return {
      items,
      totalUrgentCount,
      totalActiveCount,
      totalActiveAmount,
      nearestDaysRemaining,
    };
  }, [activeFilteredSessions, claimDeadlineAlerts]);

  const allPagedSelected =
    pagedSessions.length > 0 &&
    pagedSessions.every((s) => selectedSessionIds.has(s.id));

  const activeShopObj = useMemo(() => {
    if (
      selectedShopFilter === "ALL" ||
      selectedShopFilter === "UNASSIGNED" ||
      shopLock.lockedShopIds.has(selectedShopFilter)
    ) {
      return null;
    }
    return shops.find((s) => s.id === selectedShopFilter) ?? null;
  }, [shops, selectedShopFilter, shopLock]);

  const totalGmvAudited = activeFilteredSessions.reduce(
    (s, r) => s + r.totalGmv,
    0
  );
  const totalLeakCaught = activeFilteredSessions.reduce(
    (s, r) => s + r.potentialLeakAmount,
    0
  );
  const totalProfitAudited = activeFilteredSessions.reduce(
    (s, r) => s + r.totalNetProfit,
    0
  );

  const isGuestGateVisible =
    storageMode === "supabase" && !profile && (initialIsGuest || !loading);

  if (isGuestGateVisible) {
    return (
      <div
        data-soisan-route="/dashboard"
        className="min-h-screen bg-slate-50 pb-16"
      >
        <AppHeader />
        <main className="mx-auto flex min-h-[700px] max-w-4xl flex-col justify-center px-4 py-10 sm:px-6">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-10">
            <div className="mx-auto max-w-2xl text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-xs">
                <Store className="h-7 w-7 text-amber-400" />
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-[11px] font-extrabold text-indigo-800">
                <ShieldCheck className="h-3.5 w-3.5" />
                Khu vực thành viên SoiSàn Cloud
              </span>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Đăng nhập để quản lý Gian hàng &amp; Lịch sử Đối soát
              </h1>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600 sm:text-sm">
                Tạo tài khoản miễn phí để lưu riêng từng gian hàng Shopee / TikTok Shop, đồng bộ bảng giá vốn SKU, so sánh lãi/lỗ giữa các kỳ và theo dõi tiền khiếu nại đòi về từ sàn.
              </p>

              <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
                <Link
                  href="/login?next=%2Fdashboard"
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 sm:text-sm"
                >
                  <LogIn className="h-4 w-4" />
                  Đăng nhập tài khoản
                </Link>
                <Link
                  href="/login?mode=signup&next=%2Fdashboard"
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50 sm:text-sm"
                >
                  <UserPlus className="h-4 w-4 text-indigo-600" />
                  Đăng ký miễn phí
                </Link>
              </div>
            </div>

            <div className="mt-8 grid gap-3 border-t border-slate-100 pt-7 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-left">
                <div className="mb-1.5 flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <Store className="h-4 w-4 text-indigo-600" />
                  Quản lý đa gian hàng
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Tách bạch dữ liệu &amp; bảng giá vốn SKU từng shop Shopee / TikTok Shop để đối soát nhanh không nhập lại.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-left">
                <div className="mb-1.5 flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <History className="h-4 w-4 text-emerald-600" />
                  Lưu lịch sử &amp; So sánh 2 kỳ
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Xem lại chi tiết từng phiên đã soi, so sánh tăng/giảm GMV, phí sàn và lợi nhuận ròng theo tháng.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-left">
                <div className="mb-1.5 flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <AlarmClock className="h-4 w-4 text-rose-600" />
                  Đua hạn &amp; Theo dõi ROI đòi sàn
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Cảnh báo sớm đơn cờ đỏ sắp hết hạn khiếu nại và thống kê tổng số tiền đã đòi lại thành công từ sàn.
                </p>
              </div>
            </div>

            <div className="mt-6 text-center">
              <Link
                href="/"
                className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-bold text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-slate-900"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Hoặc tiếp tục soi file nhanh trên trang chủ (không cần đăng nhập) →
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div
      data-soisan-route="/dashboard"
      className="min-h-screen bg-slate-50 pb-16"
    >
      <AppHeader />
      <main className="mx-auto min-h-[760px] max-w-7xl space-y-6 px-4 pt-7 sm:px-6">
        {exportSuccessNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 shadow-2xs"
          >
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              {exportSuccessNotice}
            </span>
            <button
              type="button"
              onClick={() => setExportSuccessNotice(null)}
              aria-label="Đóng thông báo"
              className="rounded px-1.5 py-0.5 text-emerald-700 hover:bg-emerald-100"
            >
              ✕
            </button>
          </div>
        )}
        {/* Header Strip */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Bảng điều khiển &amp; Lịch sử Đối soát
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {activeShopObj
                ? `Đang lọc số liệu riêng cho gian hàng: ${activeShopObj.name} (${activeShopObj.platform === "shopee" ? "Shopee VN" : "TikTok Shop VN"})`
                : "Quản lý các gian hàng Shopee / TikTok Shop, bảng giá vốn SKU và lịch sử các kỳ đã đối soát."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
            >
              <Crown className="h-4 w-4" />
              Gói hiện tại:{" "}
              {effectiveRole === "superadmin"
                ? `ADMIN • ${tier.toUpperCase()}`
                : tier.toUpperCase()}
              {tier !== "free" && profile?.planExpiresAt
                ? ` (${inferPlanCycleInfo(profile.planStartedAt, profile.planExpiresAt).label})`
                : ""}
            </Link>
            <Link
              href={
                activeShopObj
                  ? `/?shopId=${encodeURIComponent(activeShopObj.id)}&platform=${activeShopObj.platform}`
                  : "/"
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-4 w-4" />
              {activeShopObj ? `Tải file mới (${activeShopObj.name})` : "Đối soát file mới"}
            </Link>
          </div>
        </div>

        {/* Aggregate KPIs (4 cards incl. ROI Tracker) */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>
                {activeShopObj
                  ? `DOANH THU (${activeShopObj.name.toUpperCase()})`
                  : "TỔNG DOANH THU ĐÃ ĐỐI SOÁT"}
              </span>
              <Wallet className="h-4 w-4 shrink-0 text-slate-500" />
            </div>
            {loading ? (
              <div className="mt-2 space-y-2 animate-pulse" aria-busy="true">
                <div className="h-8 w-40 rounded-lg bg-slate-200/80" />
                <div className="h-4 w-44 rounded bg-slate-200/60" />
              </div>
            ) : (
              <>
                <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
                  {formatVnd(totalGmvAudited)}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {sessionLock.lockedCount > 0 || shopLock.lockedCount > 0
                    ? `Tính trên ${activeFilteredSessions.length} kỳ đang mở (${sessionLock.lockedCount} kỳ cũ tạm khóa • ${shopLock.unlockedShops.length}/${shops.length} shop hoạt động)`
                    : `Qua ${filteredSessions.length} phiên đã lưu (${shops.length} gian hàng)`}
                </div>
              </>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>
                {activeShopObj
                  ? `LỢI NHUẬN RÒNG (${activeShopObj.name.toUpperCase()})`
                  : "TỔNG LỢI NHUẬN RÒNG"}
              </span>
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            </div>
            {loading ? (
              <div className="mt-2 space-y-2 animate-pulse" aria-busy="true">
                <div className="h-8 w-36 rounded-lg bg-emerald-200/60" />
                <div className="h-4 w-48 rounded bg-slate-200/60" />
              </div>
            ) : (
              <>
                <div
                  className={`mt-2 text-2xl font-extrabold tabular-nums ${
                    totalProfitAudited >= 0 ? "text-emerald-600" : "text-rose-600"
                  }`}
                >
                  {formatVnd(totalProfitAudited)}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Tổng hợp sau phí sàn, thuế, giá vốn &amp; Ads
                </div>
              </>
            )}
          </div>

          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-rose-700">
              <span>TỔNG THẤT THOÁT PHÁT HIỆN</span>
              <AlertOctagon className="h-4 w-4 text-rose-600" />
            </div>
            {loading ? (
              <div className="mt-2 space-y-2 animate-pulse" aria-busy="true">
                <div className="h-8 w-36 rounded-lg bg-rose-200/70" />
                <div className="h-4 w-44 rounded bg-rose-200/50" />
              </div>
            ) : (
              <>
                <div className="mt-2 text-2xl font-extrabold text-rose-700 tabular-nums">
                  {formatVnd(totalLeakCaught)}
                </div>
                <div className="mt-1 text-xs text-rose-600">
                  Bấm vào từng phiên bên dưới để cập nhật tiến độ Ticket hoàn tiền
                </div>
              </>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-800">
              <span>ĐÃ ĐÒI LẠI TỪ SÀN (ROI)</span>
              <BadgeDollarSign className="h-4 w-4 text-emerald-600" />
            </div>
            {loading || secondaryLoading ? (
              <div className="mt-2 space-y-2 animate-pulse" aria-busy="true">
                <div className="h-8 w-32 rounded-lg bg-emerald-200/70" />
                <div className="h-4 w-44 rounded bg-emerald-200/50" />
              </div>
            ) : (
              <>
                <div className="mt-2 text-2xl font-extrabold text-emerald-700 tabular-nums">
                  {formatVnd(recoveredScopeStats.amount)}
                </div>
                <div className="mt-1 text-xs text-emerald-700">
                  {recoveredScopeStats.count > 0
                    ? `${recoveredScopeStats.count} đơn sàn đã đền bù (khiếu nại thành công)`
                    : "Đánh dấu 'Đã được hoàn tiền' ở Tab 3 để ghi nhận tiền đòi về"}
                </div>
              </>
            )}
          </div>
        </div>

        {/* 7-Day Claim Deadline Alert Banner ("Đua hạn 7 ngày") */}
        {scopedClaimDeadlines.totalActiveCount > 0 && (
          <section
            aria-label="Cảnh báo đua hạn khiếu nại 7 ngày"
            className={`rounded-2xl border p-4 shadow-xs sm:p-5 ${
              scopedClaimDeadlines.totalUrgentCount > 0
                ? "border-rose-300 bg-rose-50/70"
                : "border-amber-300 bg-amber-50/70"
            }`}
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${
                    scopedClaimDeadlines.totalUrgentCount > 0
                      ? "bg-rose-600"
                      : "bg-amber-600"
                  }`}
                >
                  <AlarmClock className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-extrabold text-slate-900">
                      Đua hạn khiếu nại {claimDeadlineAlerts.windowDays} ngày: Còn{" "}
                      {scopedClaimDeadlines.totalActiveCount} đơn chưa gửi Ticket
                    </h2>
                    {scopedClaimDeadlines.totalUrgentCount > 0 && (
                      <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                        Khẩn ≤2 ngày: {scopedClaimDeadlines.totalUrgentCount} đơn
                      </span>
                    )}
                    <span className="rounded-full border border-rose-200 bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-rose-700 tabular-nums">
                      Ước tính đòi về {formatVnd(scopedClaimDeadlines.totalActiveAmount)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    {scopedClaimDeadlines.nearestDaysRemaining === 0
                      ? "Có đơn cờ đỏ hết hạn khiếu nại ngay hôm nay — hãy mở phiên tương ứng để Copy Ticket gửi sàn ngay trước khi quá hạn."
                      : `Đơn gấp nhất còn ${scopedClaimDeadlines.nearestDaysRemaining} ngày kể từ ngày quyết toán. Đánh dấu "Đã gửi sàn" ở Tab 3 để tự động tắt nhắc.`}
                  </p>
                </div>
              </div>

              {scopedClaimDeadlines.items[0] && (
                <Link
                  href={`/audit/${scopedClaimDeadlines.items[0].session.id}?tab=flags&deadline=soon`}
                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-rose-700"
                >
                  Xử lý phiên gấp nhất
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>

            {/* Top urgent sessions list (up to 3) */}
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {scopedClaimDeadlines.items.slice(0, 3).map(({ alert, session }) => (
                <Link
                  key={session.id}
                  href={`/audit/${session.id}?tab=flags&deadline=soon`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs transition hover:border-rose-300 hover:bg-rose-50/40"
                >
                  <div className="min-w-0">
                    <div className="truncate font-bold text-slate-900">
                      {session.shopName || session.fileName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                      <span
                        className={`rounded-full px-2 py-0.5 font-extrabold ${
                          alert.nearestDaysRemaining <= 2
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {alert.nearestDaysRemaining === 0
                          ? "Hạn chót hôm nay"
                          : `Còn ${alert.nearestDaysRemaining} ngày`}
                      </span>
                      <span className="tabular-nums">
                        {alert.activeCount} đơn • {formatVnd(alert.activeAmount)}
                      </span>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                </Link>
              ))}
            </div>
            {scopedClaimDeadlines.items.length > 3 && (
              <p className="mt-2 text-[11px] font-medium text-slate-600">
                Đang hiện 3 / {scopedClaimDeadlines.items.length} phiên gấp nhất — các phiên còn lại hiển thị đầy đủ trong bảng lịch sử bên dưới.
              </p>
            )}
          </section>
        )}

        {/* Agency Exclusive Toolkit (Consolidated Export + White-label Branding) */}
        <section
          className={`rounded-2xl border p-5 shadow-xs ${
            canUseAgencyFeatures
              ? "border-indigo-200 bg-gradient-to-br from-indigo-50/80 via-white to-purple-50/60"
              : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  canUseAgencyFeatures
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-extrabold text-slate-900">
                    Bộ công cụ Kế toán / Agency (Độc quyền gói {formatVnd(PLANS.agency.priceVnd)})
                  </h2>
                  {!canUseAgencyFeatures && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      <Lock className="h-3 w-3" />
                      Chỉ gói Agency
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  Xuất <strong>Báo cáo Excel Gộp 3 Sheet</strong> (chọn gộp toàn
                  bộ hoặc tách riêng từng nhóm gian hàng / tháng cho từng khách)
                  và bật <strong>White-label</strong> in tên công ty lên file.
                </p>
              </div>
            </div>

            {canUseAgencyFeatures ? (
              <button
                type="button"
                disabled={sessions.length === 0}
                onClick={() => setExportModalOpen(true)}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                Chọn Gian hàng &amp; Xuất Excel Gộp ({sessions.length} kỳ)
              </button>
            ) : (
              <Link
                href="/pricing"
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 sm:min-h-0"
              >
                <Crown className="h-3.5 w-3.5" />
                Mở khóa gói Agency ({formatVnd(PLANS.agency.priceVnd)}/tháng)
              </Link>
            )}
          </div>

          {canUseAgencyFeatures && (
            <form
              onSubmit={(e) => void handleSaveBrand(e)}
              className="mt-4 flex flex-col gap-2.5 border-t border-indigo-100 pt-4 sm:flex-row sm:items-center"
            >
              <label className="text-xs font-semibold text-slate-700 shrink-0">
                Tên thương hiệu White-label trên file Excel:
              </label>
              <input
                type="text"
                aria-label="Tên thương hiệu White-label trên file Excel"
                maxLength={120}
                value={brandInput}
                onChange={(e) => {
                  setBrandInput(e.target.value);
                  if (brandError) setBrandError(null);
                }}
                placeholder="VD: CÔNG TY KẾ TOÁN THUẾ MINH ANH"
                className="min-h-[40px] flex-1 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none sm:min-h-0"
              />
              <button
                type="submit"
                disabled={savingBrand}
                className="min-h-[40px] rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 sm:min-h-0"
              >
                {savingBrand ? "Đang lưu..." : "Lưu thương hiệu"}
              </button>
              {brandSavedMsg && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {brandSavedMsg}
                </span>
              )}
              {brandError && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600">
                  {brandError}
                </span>
              )}
            </form>
          )}
        </section>

        {/* Shop Management */}
        <section
          ref={shopSectionRef}
          id="shops-section"
          className={`rounded-2xl bg-white p-5 transition-all duration-300 ${
            spotlightCreateShop
              ? "border-2 border-slate-900 shadow-md"
              : "border border-slate-200 shadow-xs"
          }`}
        >
          <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-300 ${
                  spotlightCreateShop
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                <Store className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    className={`transition-all duration-300 ${
                      spotlightCreateShop
                        ? "text-base font-black uppercase tracking-tight text-slate-950"
                        : "text-sm font-extrabold text-slate-900"
                    }`}
                  >
                    Gian hàng của bạn (Shopee &amp; TikTok Shop)
                  </h2>
                  {spotlightCreateShop && (
                    <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                      Quản lý &amp; thêm shop tại đây
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Mỗi gian hàng sẽ lưu riêng bảng giá vốn SKU và lịch sử đối soát để không bị lẫn số liệu.
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
                !loading && shopLock.lockedCount > 0
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
            >
              {loading ? (
                <span className="inline-block h-3.5 w-28 animate-pulse rounded bg-slate-200/80" />
              ) : shopLock.lockedCount > 0 ? (
                <>
                  <Lock className="h-3 w-3 shrink-0 text-amber-600" />
                  Đang mở {shopLock.unlockedShops.length} / {maxShops} •{" "}
                  {shopLock.lockedCount} tạm khóa
                </>
              ) : (
                <>
                  Đang dùng {shops.length} /{" "}
                  {maxShops === 999
                    ? "∞ gian hàng (Quyền Admin)"
                    : `${maxShops} gian hàng`}
                </>
              )}
            </span>
          </div>

          <form
            onSubmit={(e) => void handleCreateShop(e)}
            className="mb-4 flex flex-col gap-2.5 sm:flex-row"
          >
            <input
              ref={shopInputRef}
              type="text"
              aria-label="Tên gian hàng"
              value={newShopName}
              maxLength={MAX_SHOP_NAME_LENGTH}
              onChange={(e) => setNewShopName(e.target.value)}
              placeholder="Tên gian hàng (VD: LocalBrand Fashion Shopee)"
              className={`flex-1 rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:outline-none transition ${
                spotlightCreateShop
                  ? "border-2 border-slate-900 bg-slate-50/70 placeholder:text-slate-500"
                  : "border border-slate-300 focus:border-slate-900"
              }`}
            />
            <select
              aria-label="Chọn sàn thương mại điện tử"
              value={newShopPlatform}
              onChange={(e) => setNewShopPlatform(e.target.value as Platform)}
              className={`rounded-xl bg-white px-3 py-2.5 text-xs font-bold text-slate-800 transition ${
                spotlightCreateShop
                  ? "border-2 border-slate-400 focus:border-slate-900"
                  : "border border-slate-300"
              }`}
            >
              <option value="shopee">Shopee VN</option>
              <option value="tiktok">TikTok Shop VN</option>
            </select>
            <button
              type="submit"
              disabled={creatingShop || !newShopName.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {creatingShop ? "Đang tạo..." : "Thêm gian hàng"}
            </button>
          </form>

          {newlyCreatedShop && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
              <div className="flex items-center gap-2 font-bold">
                <Sparkles className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Đã tạo thành công gian hàng{" "}
                  <strong className="text-emerald-800">
                    {newlyCreatedShop.name}
                  </strong>
                  !
                </span>
              </div>
              <Link
                href={`/?shopId=${encodeURIComponent(newlyCreatedShop.id)}&platform=${newlyCreatedShop.platform}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700"
              >
                Quay lại Soi file cho shop này ngay
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}

          {shopError && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              <span>{shopError}</span>
              {shopErrorCode === "UNAUTHENTICATED" ? (
                <Link
                  href="/login?next=%2Fdashboard"
                  className="font-bold underline"
                >
                  Đăng nhập ngay →
                </Link>
              ) : shopErrorCode === "PLAN_LIMIT_REACHED" &&
                tier !== "agency" &&
                profile?.role !== "superadmin" ? (
                <Link href="/pricing" className="font-bold underline">
                  Xem bảng giá nâng cấp →
                </Link>
              ) : null}
            </div>
          )}

          {shopUpdatedNotice && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{shopUpdatedNotice}</span>
            </div>
          )}

          {!loading && shopLock.lockedCount > 0 && (
            <div className="mb-4 flex flex-col justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="leading-relaxed">
                  <strong>
                    Đang tạm khóa {shopLock.lockedCount} gian hàng cũ nhất
                  </strong>{" "}
                  do gói <strong>{PLANS[tier].name}</strong> chỉ hỗ trợ{" "}
                  <strong>{maxShops} gian hàng mới nhất</strong>. Toàn bộ bảng
                  giá vốn SKU &amp; lịch sử vẫn được giữ nguyên 100% — nâng cấp
                  lại để mở khóa ngay hoặc bấm nút thùng rác để xóa bớt gian
                  hàng cũ.
                </div>
              </div>
              <Link
                href="/pricing"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-amber-700"
              >
                <Crown className="h-3.5 w-3.5" />
                Nâng cấp mở khóa
              </Link>
            </div>
          )}

          {loading && shops.length === 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-[118px] rounded-xl border border-slate-200 bg-slate-100/70 p-4"
                />
              ))}
            </div>
          ) : shops.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
              Chưa có gian hàng nào. Thêm gian hàng đầu tiên để đồng bộ bảng giá vốn SKU riêng biệt.
            </p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="tablist"
                  aria-label="Lọc gian hàng theo sàn"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={shopPlatformFilter === "all"}
                    onClick={() => handleShopPlatformFilterChange("all")}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                      shopPlatformFilter === "all"
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    Tất cả ({shopPlatformCounts.all})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={shopPlatformFilter === "shopee"}
                    onClick={() => handleShopPlatformFilterChange("shopee")}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                      shopPlatformFilter === "shopee"
                        ? "border-orange-600 bg-orange-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        shopPlatformFilter === "shopee"
                          ? "bg-white"
                          : "bg-orange-500"
                      }`}
                    />
                    Shopee ({shopPlatformCounts.shopee})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={shopPlatformFilter === "tiktok"}
                    onClick={() => handleShopPlatformFilterChange("tiktok")}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                      shopPlatformFilter === "tiktok"
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-900"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        shopPlatformFilter === "tiktok"
                          ? "bg-white"
                          : "bg-slate-900"
                      }`}
                    />
                    TikTok Shop ({shopPlatformCounts.tiktok})
                  </button>
                </div>

                {shopPlatformFilter !== "all" && (
                  <span className="text-[11px] font-medium text-slate-500">
                    Đang lọc{" "}
                    <strong className="text-slate-800">
                      {filteredShops.length}
                    </strong>{" "}
                    gian hàng{" "}
                    {shopPlatformFilter === "shopee"
                      ? "Shopee VN"
                      : "TikTok Shop VN"}
                  </span>
                )}
              </div>

              {filteredShops.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
                  <p>
                    Chưa có gian hàng{" "}
                    <strong>
                      {shopPlatformFilter === "shopee"
                        ? "Shopee VN"
                        : "TikTok Shop VN"}
                    </strong>{" "}
                    nào.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleShopPlatformFilterChange("all")}
                    className="mt-2 inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                  >
                    Xem tất cả gian hàng
                  </button>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {paginatedShops.items.map((shop) => {
                  const shopSessionCount =
                    shopSessionCounts.byShop.get(shop.id) ?? 0;
                  const isShopLocked = shopLock.lockedShopIds.has(shop.id);
                  const isFiltered = !isShopLocked && selectedShopFilter === shop.id;
                  const isEditing = !isShopLocked && editingShopId === shop.id;
                  const hasSavedTemplate =
                    Object.keys(shop.customColumnMap ?? {}).length > 0;

                  if (isEditing) {
                    return (
                      <form
                        key={shop.id}
                        onSubmit={(e) => void handleSaveEditShop(shop, e)}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border-2 border-slate-900 bg-slate-50/70 p-4 shadow-xs"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-700">
                              Chỉnh sửa gian hàng
                            </span>
                            <button
                              type="button"
                              onClick={handleCancelEditShop}
                              disabled={savingShopEdit}
                              title="Hủy chỉnh sửa"
                              aria-label="Hủy chỉnh sửa gian hàng"
                              className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-50"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <input
                            ref={focusVisibleInputWithoutJump}
                            type="text"
                            value={editShopName}
                            maxLength={MAX_SHOP_NAME_LENGTH}
                            disabled={savingShopEdit}
                            onChange={(e) => setEditShopName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                e.preventDefault();
                                handleCancelEditShop();
                              }
                            }}
                            placeholder="Nhập tên gian hàng..."
                            aria-label="Tên gian hàng"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                          />

                          <div
                            className="grid grid-cols-2 gap-1.5"
                            role="radiogroup"
                            aria-label="Chọn sàn thương mại điện tử"
                          >
                            <button
                              type="button"
                              role="radio"
                              aria-checked={editShopPlatform === "shopee"}
                              disabled={savingShopEdit}
                              onClick={() => setEditShopPlatform("shopee")}
                              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                                editShopPlatform === "shopee"
                                  ? "border-orange-600 bg-orange-600 text-white shadow-2xs"
                                  : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700"
                              }`}
                            >
                              Shopee VN
                            </button>
                            <button
                              type="button"
                              role="radio"
                              aria-checked={editShopPlatform === "tiktok"}
                              disabled={savingShopEdit}
                              onClick={() => setEditShopPlatform("tiktok")}
                              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                                editShopPlatform === "tiktok"
                                  ? "border-slate-900 bg-slate-900 text-white shadow-2xs"
                                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-900"
                              }`}
                            >
                              TikTok Shop
                            </button>
                          </div>

                          {hasSavedTemplate &&
                            editShopPlatform !== shop.platform && (
                              <p className="text-[10px] leading-snug text-amber-700">
                                Đổi sàn sẽ đặt lại mẫu ghép cột Excel cũ của shop này.
                              </p>
                            )}

                          {editShopError && (
                            <p className="text-[11px] font-semibold text-rose-600">
                              {editShopError}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 border-t border-slate-200 pt-2.5">
                          <button
                            type="submit"
                            disabled={savingShopEdit || !editShopName.trim()}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {savingShopEdit ? "Đang lưu..." : "Lưu thay đổi"}
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelEditShop}
                            disabled={savingShopEdit}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            Hủy
                          </button>
                        </div>
                      </form>
                    );
                  }

                  return (
                    <div
                      key={shop.id}
                      className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition ${
                        isShopLocked
                          ? "border-slate-200/90 bg-slate-50/80"
                          : isFiltered
                            ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                            : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                                isShopLocked
                                  ? "bg-slate-400"
                                  : shop.platform === "shopee"
                                    ? "bg-orange-600"
                                    : "bg-slate-900"
                              }`}
                            >
                              {shop.platform === "shopee" ? "Shopee" : "TikTok"}
                            </span>
                            <span
                              className={`min-w-0 flex-1 truncate text-xs font-bold ${
                                isShopLocked
                                  ? "text-slate-500"
                                  : "text-slate-900"
                              }`}
                              title={shop.name}
                            >
                              {shop.name}
                            </span>
                            {isShopLocked && (
                              <span
                                title={getLockedShopActionMessage(tier)}
                                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800"
                              >
                                <Lock className="h-2.5 w-2.5 shrink-0" />
                                Tạm khóa
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500">
                            {shopSessionCount} kỳ đã đối soát • Tạo ngày{" "}
                            {new Date(shop.createdAt).toLocaleDateString("vi-VN")}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {!isShopLocked && (
                            <button
                              type="button"
                              onClick={(e) => {
                                preScrollForMobileInlineEdit(e.currentTarget);
                                handleStartEditShop(shop);
                              }}
                              title="Sửa tên hoặc đổi sàn (Shopee / TikTok)"
                              aria-label={`Sửa gian hàng ${shop.name}`}
                              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteShop(shop.id)}
                            title="Xóa gian hàng"
                            aria-label={`Xóa gian hàng ${shop.name}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 border-t border-slate-100 pt-2.5">
                        {isShopLocked ? (
                          <>
                            <Link
                              href="/pricing"
                              title={getLockedShopActionMessage(tier)}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                            >
                              <Lock className="h-3 w-3 shrink-0" />
                              Nâng cấp để mở khóa
                            </Link>
                            <button
                              type="button"
                              disabled
                              title="Gian hàng đang tạm khóa"
                              className="inline-flex cursor-not-allowed items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-400"
                            >
                              <Filter className="h-3 w-3" />
                              Đang khóa
                            </button>
                          </>
                        ) : (
                          <>
                            <Link
                              href={`/shops/${shop.id}`}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                            >
                              Quản lý shop &amp; Giá vốn
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedShopFilter(isFiltered ? "ALL" : shop.id)
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                                isFiltered
                                  ? "border-slate-900 bg-slate-900 text-white"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <Filter className="h-3 w-3" />
                              {isFiltered ? "Đang lọc" : "Lọc lịch sử"}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
                </div>
              )}

              {filteredShops.length > SHOPS_PAGE_SIZE && (
                <div className="mt-4 -mx-5 -mb-5 overflow-hidden rounded-b-2xl">
                  <PaginationBar
                    currentPage={paginatedShops.page}
                    totalItems={filteredShops.length}
                    pageSize={SHOPS_PAGE_SIZE}
                    itemUnit="gian hàng"
                    onPageChange={handleShopsPageChange}
                  />
                </div>
              )}
            </>
          )}
        </section>

        {/* Saved Audit Sessions History */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="space-y-3 rounded-t-2xl border-b border-slate-200 px-5 py-4">
            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-slate-700" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Lịch sử các kỳ đã đối soát ({searchedSessions.length}
                    {historyQuery.trim()
                      ? ` / ${filteredSessions.length}`
                      : ""}
                    )
                  </h2>
                  <p className="text-xs text-slate-500">
                    Chỉ lưu số liệu tổng hợp và danh sách đơn đã chuẩn hóa — không lưu file Excel thô.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:w-64 sm:flex-none">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    aria-label="Tìm kiếm lịch sử đối soát"
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                    placeholder="Tìm tên file, shop, kỳ..."
                    className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-7 text-xs text-slate-900 focus:border-slate-900 focus:outline-none sm:min-h-0 sm:py-1.5"
                  />
                  {historyQuery && (
                    <button
                      type="button"
                      onClick={() => setHistoryQuery("")}
                      aria-label="Xóa từ khóa tìm kiếm"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {activeFilteredSessions.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => setShowComparison((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      showComparison
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <GitCompareArrows className="h-3.5 w-3.5" />
                    So sánh 2 kỳ
                  </button>
                )}
              </div>
            </div>

            {shops.length > 0 &&
              (shouldUseCompactHistoryShopFilter(shops.length) ? (
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedShopFilter("ALL")}
                      className={`inline-flex min-h-[34px] items-center rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        selectedShopFilter === "ALL"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      Tất cả ({sessions.length})
                    </button>
                    {shopSessionCounts.unassigned > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedShopFilter("UNASSIGNED")}
                        className={`inline-flex min-h-[34px] items-center rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          selectedShopFilter === "UNASSIGNED"
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        Chưa gắn shop ({shopSessionCounts.unassigned})
                      </button>
                    )}
                  </div>

                  <div className="flex w-full items-center gap-1.5 sm:w-auto sm:min-w-[290px]">
                    <div className="min-w-0 flex-1">
                      <ShopSelectorDropdown
                        shops={shops}
                        selectedShopId={
                          selectedShopFilter !== "ALL" &&
                          selectedShopFilter !== "UNASSIGNED"
                            ? selectedShopFilter
                            : ""
                        }
                        onSelect={(shopId) =>
                          setSelectedShopFilter(shopId || "ALL")
                        }
                        lockedShopIds={shopLock.lockedShopIds}
                        lockedFooterHint={
                          shopLock.lockedCount > 0
                            ? `${shopLock.lockedCount} gian hàng cũ đang tạm khóa theo gói hiện tại — nâng cấp để mở khóa.`
                            : undefined
                        }
                        emptyLabel={`Lọc theo gian hàng (${shopLock.unlockedShops.length}${shopLock.lockedCount > 0 ? `/${shops.length}` : ""} shop)...`}
                        emptyOptionLabel="Tất cả gian hàng"
                        emptyCount={sessions.length}
                        shopCounts={shopSessionCounts.byShop}
                        ariaLabel="Lọc lịch sử theo gian hàng"
                        fullWidth
                        compact
                      />
                    </div>
                    {selectedShopFilter !== "ALL" &&
                      selectedShopFilter !== "UNASSIGNED" && (
                        <button
                          type="button"
                          onClick={() => setSelectedShopFilter("ALL")}
                          aria-label="Xóa lọc gian hàng"
                          title="Xem tất cả gian hàng"
                          className="inline-flex h-[34px] shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <X className="h-3.5 w-3.5" />
                          Bỏ lọc
                        </button>
                      )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedShopFilter("ALL")}
                    className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                      selectedShopFilter === "ALL"
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    Tất cả ({sessions.length})
                  </button>
                  {shops.map((shop) => {
                    const count = shopSessionCounts.byShop.get(shop.id) ?? 0;
                    const isShopLocked = shopLock.lockedShopIds.has(shop.id);
                    const active = !isShopLocked && selectedShopFilter === shop.id;
                    const isShopee = shop.platform === "shopee";
                    return (
                      <button
                        key={shop.id}
                        type="button"
                        disabled={isShopLocked}
                        aria-disabled={isShopLocked}
                        title={
                          isShopLocked ? getLockedShopActionMessage(tier) : undefined
                        }
                        onClick={() => {
                          if (!isShopLocked) setSelectedShopFilter(shop.id);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                          isShopLocked
                            ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400 opacity-70"
                            : active
                              ? isShopee
                                ? "border-orange-600 bg-orange-600 text-white"
                                : "border-slate-900 bg-slate-900 text-white"
                              : isShopee
                                ? "border-orange-200 bg-orange-50/70 text-orange-800 hover:bg-orange-100/70"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {isShopLocked ? (
                          <Lock className="h-2.5 w-2.5 shrink-0 text-amber-600" />
                        ) : (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              isShopee
                                ? active
                                  ? "bg-white"
                                  : "bg-orange-500"
                                : active
                                  ? "bg-white"
                                  : "bg-slate-900"
                            }`}
                          />
                        )}
                        <span>
                          {shop.name} ({count})
                        </span>
                      </button>
                    );
                  })}
                  {shopSessionCounts.unassigned > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedShopFilter("UNASSIGNED")}
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        selectedShopFilter === "UNASSIGNED"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      Chưa gắn shop ({shopSessionCounts.unassigned})
                    </button>
                  )}
                </div>
              ))}
          </div>

          {!loading && sessionLock.lockedCount > 0 && (
            <div className="mx-5 mt-4 flex flex-col justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="leading-relaxed">
                  <strong>
                    Đang tạm khóa {sessionLock.lockedCount} kỳ đối soát cũ
                  </strong>{" "}
                  (chỉ giữ{" "}
                  <strong>{sessionLock.unlockedSessions.length} kỳ</strong> hợp lệ
                  trong gói <strong>{PLANS[tier].name}</strong>
                  {sessionLock.lockedByShopCount > 0
                    ? ` • ${sessionLock.lockedByShopCount} kỳ thuộc gian hàng tạm khóa`
                    : ""}
                  {sessionLock.lockedByLimitCount > 0
                    ? ` • ${sessionLock.lockedByLimitCount} kỳ vượt hạn mức ${PLANS[tier].maxSavedSessions} kỳ`
                    : ""}
                  ). Dữ liệu vẫn được bảo toàn 100% — nâng cấp để mở khóa lại
                  ngay hoặc tích chọn xóa bớt kỳ cũ.
                </div>
              </div>
              <Link
                href="/pricing"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-amber-700"
              >
                <Crown className="h-3.5 w-3.5" />
                Nâng cấp mở khóa
              </Link>
            </div>
          )}

          {sessionActionError && (
            <div className="mx-5 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {sessionActionError}
            </div>
          )}

          {sessionActionNotice && (
            <div className="mx-5 mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              {sessionActionNotice}
            </div>
          )}

          {/* 2-Period Comparison Panel */}
          {showComparison && comparisonResult && (
            <div className="border-b border-slate-200 bg-slate-50/70 p-5">
              <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div className="flex items-center gap-2">
                  <GitCompareArrows className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                    So sánh hiệu quả giữa 2 kỳ đối soát
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-white py-1 pl-1.5 pr-2">
                    <span className="shrink-0 rounded-md bg-slate-200/80 px-2 py-0.5 text-[11px] font-extrabold text-slate-900">
                      Kỳ A
                    </span>
                    <select
                      aria-label="Chọn Kỳ A (gốc)"
                      value={compareSessionAId}
                      onChange={(e) => setCompareSessionAId(e.target.value)}
                      className="min-w-0 max-w-[185px] flex-1 truncate bg-transparent py-0.5 text-xs font-bold text-slate-900 focus:outline-none sm:flex-none"
                    >
                      {activeFilteredSessions.map((s) => (
                        <option key={`cmp-a-${s.id}`} value={s.id}>
                          {s.fileName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const prevA = compareSessionAId;
                      setCompareSessionAId(compareSessionBId);
                      setCompareSessionBId(prevA);
                    }}
                    title="Đổi chiều so sánh Kỳ A ↔ Kỳ B"
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>

                  <div className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-white py-1 pl-1.5 pr-2">
                    <span className="shrink-0 rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-extrabold text-white">
                      Kỳ B
                    </span>
                    <select
                      aria-label="Chọn Kỳ B (so sánh)"
                      value={compareSessionBId}
                      onChange={(e) => setCompareSessionBId(e.target.value)}
                      className="min-w-0 max-w-[185px] flex-1 truncate bg-transparent py-0.5 text-xs font-bold text-slate-900 focus:outline-none sm:flex-none"
                    >
                      {activeFilteredSessions.map((s) => (
                        <option key={`cmp-b-${s.id}`} value={s.id}>
                          {s.fileName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {comparisonResult.metrics.map((m) => {
                  const fmtVal = (v: number) =>
                    m.unit === "vnd"
                      ? formatVnd(v)
                      : m.unit === "pct"
                        ? `${formatDecimalVi(v, 1)}%`
                        : `${v} đơn`;
                  const deltaSign = m.delta > 0 ? "+" : "";
                  const deltaFormatted =
                    m.unit === "vnd"
                      ? `${deltaSign}${formatVnd(m.delta)}`
                      : m.unit === "pct"
                        ? `${deltaSign}${formatDecimalVi(m.delta, 1)} điểm %`
                        : `${deltaSign}${m.delta} đơn`;
                  const badgeTone =
                    m.isImprovement === null
                      ? "bg-slate-100 text-slate-600"
                      : m.isImprovement
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-800";

                  return (
                    <div
                      key={m.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-500">
                          {m.label}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${badgeTone}`}
                        >
                          {deltaFormatted}
                          {m.unit !== "pct" && m.pctChange !== null
                            ? ` (${deltaSign}${formatDecimalVi(m.pctChange, 1)}%)`
                            : ""}
                        </span>
                      </div>
                      <div className="mt-2 flex items-baseline justify-between gap-2 text-xs">
                        <span className="text-slate-700 tabular-nums">
                          <span className="font-extrabold text-slate-900">A:</span>{" "}
                          <strong className="font-bold text-slate-800">{fmtVal(m.valueA)}</strong>
                        </span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-slate-300" />
                        <span className="text-slate-900 tabular-nums">
                          <span className="font-extrabold text-slate-900">B:</span>{" "}
                          <strong className="font-extrabold text-slate-950">{fmtVal(m.valueB)}</strong>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bulk Select Action Bar */}
          {selectedSessionIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-amber-50/70 px-5 py-2.5 text-xs">
              <span className="font-bold text-slate-800">
                Đã chọn {selectedSessionIds.size} phiên đối soát
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {confirmBulkDelete ? (
                  <>
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={() => void handleBulkDeleteSessions()}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {bulkDeleting
                        ? "Đang xóa..."
                        : `Xác nhận xóa (${selectedSessionIds.size})`}
                    </button>
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={() => setConfirmBulkDelete(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Hủy
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedSessionIds(new Set())}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Bỏ chọn
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDelete(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Xóa đã chọn ({selectedSessionIds.size})
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-3 p-6 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-slate-200/70" />
              ))}
            </div>
          ) : searchedSessions.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-bold text-slate-800">
                {historyQuery.trim()
                  ? `Không tìm thấy phiên đối soát nào khớp "${historyQuery.trim()}"`
                  : activeShopObj
                    ? `Gian hàng "${activeShopObj.name}" chưa có kỳ đối soát nào`
                    : "Chưa có phiên đối soát nào được lưu"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {historyQuery.trim()
                  ? "Thử xóa bộ lọc tìm kiếm để xem toàn bộ lịch sử."
                  : "Hãy chạy thử file mẫu hoặc tải file Excel Shopee/TikTok rồi bấm nút Lưu phiên đối soát."}
              </p>
              {historyQuery.trim() ? (
                <button
                  type="button"
                  onClick={() => setHistoryQuery("")}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  Xóa tìm kiếm
                </button>
              ) : (
                <Link
                  href={
                    activeShopObj
                      ? `/?shopId=${encodeURIComponent(activeShopObj.id)}&platform=${activeShopObj.platform}`
                      : "/"
                  }
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  {activeShopObj
                    ? `Tải file kỳ mới cho ${activeShopObj.name}`
                    : "Đi tới màn hình Soi file"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Card List (< 768px) for comfortable touch interaction */}
              <div className="divide-y divide-slate-200 md:hidden">
                {pagedSessions.map((s) => {
                  const isChecked = selectedSessionIds.has(s.id);
                  const isSessionLocked = sessionLock.lockedSessionIds.has(s.id);
                  const lockReason =
                    sessionLock.lockReasonBySessionId.get(s.id) ??
                    "session_limit";
                  const isRenaming = !isSessionLocked && editingSessionId === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`space-y-3 p-4 text-xs transition-colors ${
                        isSessionLocked
                          ? "bg-slate-50/75 opacity-85"
                          : isRenaming
                            ? "bg-indigo-50/40 ring-1 ring-inset ring-slate-900/15"
                            : isChecked
                              ? "bg-slate-50/90"
                              : "bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <label className="-m-2 inline-flex min-h-[40px] min-w-[40px] shrink-0 cursor-pointer items-center justify-center p-2">
                            <input
                              type="checkbox"
                              aria-label={`Chọn phiên ${s.fileName}`}
                              checked={isChecked}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setSelectedSessionIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) next.add(s.id);
                                  else next.delete(s.id);
                                  return next;
                                });
                              }}
                              className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-slate-900"
                            />
                          </label>
                          <div className="min-w-0 flex-1">
                            {isRenaming ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  ref={focusVisibleInputWithoutJump}
                                  type="text"
                                  aria-label="Tên phiên đối soát mới"
                                  value={editSessionName}
                                  maxLength={120}
                                  onChange={(e) =>
                                    setEditSessionName(e.target.value)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      void handleSaveRenameSession(s.id);
                                    } else if (e.key === "Escape") {
                                      setEditingSessionId(null);
                                    }
                                  }}
                                  className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:border-slate-900 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={savingSessionRename}
                                  onClick={() =>
                                    void handleSaveRenameSession(s.id)
                                  }
                                  aria-label="Lưu tên mới"
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                                >
                                  <Check className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSessionId(null)}
                                  aria-label="Hủy đổi tên"
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                                    isSessionLocked
                                      ? "bg-slate-400"
                                      : s.platform === "shopee"
                                        ? "bg-orange-600"
                                        : "bg-slate-900"
                                  }`}
                                >
                                  {s.platform === "shopee" ? "Shopee" : "TikTok"}
                                </span>
                                <span
                                  title={s.fileName}
                                  className={`min-w-0 flex-1 truncate font-bold ${
                                    isSessionLocked
                                      ? "text-slate-500"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {s.fileName}
                                </span>
                                {isSessionLocked && (
                                  <span
                                    title={getLockedSessionActionMessage(
                                      lockReason,
                                      tier
                                    )}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800"
                                  >
                                    <Lock className="h-2.5 w-2.5 shrink-0" />
                                    Tạm khóa
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="mt-1 truncate text-[11px] text-slate-500">
                              {s.shopName ? `Shop: ${s.shopName} • ` : ""}
                              {s.periodStart || "N/A"} → {s.periodEnd || "N/A"}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Lưu lúc{" "}
                              {new Date(s.createdAt).toLocaleString("vi-VN")}
                            </div>
                          </div>
                        </div>

                        {!isRenaming && !isSessionLocked && (
                          <button
                            type="button"
                            onClick={(e) => {
                              preScrollForMobileInlineEdit(e.currentTarget);
                              startRenameSession(s);
                            }}
                            aria-label={`Đổi tên phiên ${s.fileName}`}
                            title="Đổi tên phiên đối soát"
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 tabular-nums">
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-slate-400">
                            GMV ({s.totalOrders} đơn)
                          </div>
                          <div className="font-bold text-slate-800">
                            {formatVnd(s.totalGmv)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-slate-400">
                            Lãi ròng
                          </div>
                          <div
                            className={`font-bold ${
                              s.totalNetProfit < 0
                                ? "text-rose-600"
                                : "text-emerald-700"
                            }`}
                          >
                            {formatVnd(s.totalNetProfit)}
                          </div>
                        </div>
                        <div className="col-span-2 flex items-center justify-between border-t border-slate-200/70 pt-2">
                          <span className="text-[11px] text-slate-500">
                            Cờ đỏ / Lệch ({s.flaggedOrdersCount} đơn)
                          </span>
                          <span className="font-extrabold text-rose-700">
                            {formatVnd(s.potentialLeakAmount)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isSessionLocked ? (
                          <Link
                            href="/pricing"
                            title={getLockedSessionActionMessage(lockReason, tier)}
                            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                          >
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            Nâng cấp để mở khóa
                          </Link>
                        ) : (
                          <Link
                            href={`/audit/${s.id}`}
                            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                          >
                            Mở báo cáo
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteSession(s.id)}
                          aria-label={`Xóa phiên ${s.fileName}`}
                          title="Xóa phiên"
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (>= 768px) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[1100px] table-fixed text-left text-xs">
                  <colgroup>
                    <col className="w-[44px]" />
                    <col />
                    <col className="w-[180px]" />
                    <col className="w-[78px]" />
                    <col className="w-[118px]" />
                    <col className="w-[122px]" />
                    <col className="w-[124px]" />
                    <col className="w-[172px]" />
                  </colgroup>
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả phiên trong trang này"
                          checked={allPagedSelected}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelectedSessionIds((prev) => {
                              const next = new Set(prev);
                              for (const row of pagedSessions) {
                                if (checked) next.add(row.id);
                                else next.delete(row.id);
                              }
                              return next;
                            });
                          }}
                          className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-slate-900"
                        />
                      </th>
                      <th className="whitespace-nowrap px-4 py-3">Sàn / File / Shop</th>
                      <th className="whitespace-nowrap px-3 py-3">Kỳ quyết toán</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">Số đơn</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">GMV</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">Lãi ròng</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">Cờ đỏ / Lệch</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedSessions.map((s) => {
                      const isChecked = selectedSessionIds.has(s.id);
                      const isSessionLocked =
                        sessionLock.lockedSessionIds.has(s.id);
                      const lockReason =
                        sessionLock.lockReasonBySessionId.get(s.id) ??
                        "session_limit";
                      const isRenaming =
                        !isSessionLocked && editingSessionId === s.id;
                      return (
                        <tr
                          key={s.id}
                          className={
                            isSessionLocked
                              ? "bg-slate-50/75 opacity-80"
                              : `hover:bg-slate-50 ${isChecked ? "bg-slate-50/80" : ""}`
                          }
                        >
                          <td className="px-3 py-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`Chọn phiên ${s.fileName}`}
                              checked={isChecked}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setSelectedSessionIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) next.add(s.id);
                                  else next.delete(s.id);
                                  return next;
                                });
                              }}
                              className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-slate-900"
                            />
                          </td>
                          <td className="px-4 py-3">
                            {isRenaming ? (
                              <div className="flex h-7 min-w-0 items-center gap-1.5 pointer-coarse:h-8">
                                <input
                                  ref={focusVisibleInputWithoutJump}
                                  type="text"
                                  value={editSessionName}
                                  maxLength={120}
                                  onChange={(e) => setEditSessionName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      void handleSaveRenameSession(s.id);
                                    } else if (e.key === "Escape") {
                                      setEditingSessionId(null);
                                    }
                                  }}
                                  className="h-7 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900 focus:border-slate-900 focus:outline-none pointer-coarse:h-8"
                                />
                                <button
                                  type="button"
                                  disabled={savingSessionRename}
                                  onClick={() => void handleSaveRenameSession(s.id)}
                                  title="Lưu tên mới"
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 pointer-coarse:h-8 pointer-coarse:w-8"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSessionId(null)}
                                  title="Hủy"
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 pointer-coarse:h-8 pointer-coarse:w-8"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex h-7 min-w-0 items-center gap-2 pointer-coarse:h-8">
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                                    isSessionLocked
                                      ? "bg-slate-400"
                                      : s.platform === "shopee"
                                        ? "bg-orange-600"
                                        : "bg-slate-900"
                                  }`}
                                >
                                  {s.platform === "shopee" ? "Shopee" : "TikTok"}
                                </span>
                                <span
                                  title={s.fileName}
                                  className={`min-w-0 truncate font-bold ${
                                    isSessionLocked
                                      ? "text-slate-500"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {s.fileName}
                                </span>
                                {isSessionLocked ? (
                                  <span
                                    title={getLockedSessionActionMessage(
                                      lockReason,
                                      tier
                                    )}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800"
                                  >
                                    <Lock className="h-2.5 w-2.5 shrink-0" />
                                    Tạm khóa
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => startRenameSession(s)}
                                    title="Đổi tên phiên đối soát"
                                    className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            )}
                            {s.shopName && (
                              <div
                                title={s.shopName}
                                className="mt-0.5 truncate text-[11px] text-slate-500"
                              >
                                Shop: {s.shopName}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                            <div>
                              {s.periodStart || "N/A"} → {s.periodEnd || "N/A"}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Lưu lúc{" "}
                              {new Date(s.createdAt).toLocaleString("vi-VN")}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">
                            {s.totalOrders}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">
                            {formatVnd(s.totalGmv)}
                          </td>
                          <td
                            className={`whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums ${
                              s.totalNetProfit < 0
                                ? "text-rose-600"
                                : "text-emerald-700"
                            }`}
                          >
                            {formatVnd(s.totalNetProfit)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                            <div className="font-extrabold text-rose-700">
                              {formatVnd(s.potentialLeakAmount)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {s.flaggedOrdersCount} đơn cờ đỏ
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              {isSessionLocked ? (
                                <Link
                                  href="/pricing"
                                  title={getLockedSessionActionMessage(
                                    lockReason,
                                    tier
                                  )}
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                                >
                                  <Lock className="h-3 w-3 shrink-0" />
                                  Nâng cấp
                                </Link>
                              ) : (
                                <Link
                                  href={`/audit/${s.id}`}
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                                >
                                  Mở báo cáo
                                  <ArrowRight className="h-3 w-3" />
                                </Link>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleDeleteSession(s.id)}
                                title="Xóa phiên"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="overflow-hidden rounded-b-2xl">
                <PaginationBar
                  currentPage={historyPage}
                  totalItems={searchedSessions.length}
                  pageSize={HISTORY_PAGE_SIZE}
                  itemUnit="phiên đối soát"
                  onPageChange={setHistoryPage}
                />
              </div>
            </>
          )}
        </section>
      </main>

      {canUseAgencyFeatures && (
        <AgencyConsolidatedExportModal
          open={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          sessions={sessions}
          shops={shops}
          brandName={profile?.agencyBrandName}
          initialShopFilter={selectedShopFilter}
          onExportSuccess={(fileName, count) => {
            setExportSuccessNotice(
              `Đã tải xuống Báo cáo Excel Gộp (${count} kỳ): ${fileName}`
            );
            window.setTimeout(() => setExportSuccessNotice(null), 4000);
          }}
        />
      )}
    </div>
  );
}
