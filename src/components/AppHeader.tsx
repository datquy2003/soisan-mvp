"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  FileSpreadsheet,
  LayoutDashboard,
  Crown,
  BookOpen,
  LogIn,
  LogOut,
  HardDrive,
  Shield,
  Loader2,
  ChevronDown,
  Store,
  KeyRound,
  LifeBuoy,
  ExternalLink,
} from "lucide-react";
import {
  fetchAdminDashboardData,
  fetchAdminSupportReports,
  fetchBillingPricingContext,
  fetchProfilePageData,
  fetchSupportUnreadSummary,
  getCurrentProfile,
  getStorageMode,
  listAuditSessions,
  listShops,
  peekCachedAdminReports,
  peekCachedAdminSnapshot,
  peekCachedBillingContext,
  peekCachedProfile,
  peekCachedProfileDetails,
  peekCachedSessions,
  peekCachedShops,
  peekCachedSupportUnread,
  signOutUser,
} from "@/lib/db/audit-service";
import type { PlanTier, UserProfile, UserRole } from "@/lib/db/types";
import { getInitials } from "@/lib/profile/validation";
import { toSafeExternalHttpUrl } from "@/lib/security/url-safety";
import {
  dispatchSupportBadgeUpdate,
  SUPPORT_BADGE_EVENT,
  type SupportBadgeEventDetail,
} from "@/lib/support/inbox-helpers";
import { FIRST_TIME_ONE_MONTH_DISCOUNT_PCT } from "@/lib/payments/vietqr";
import { resolveHeaderAvatarSrc } from "@/lib/security/auth-gates";
import { ThemeToggleButton } from "@/components/ThemeToggleButton";
import { useInitialHeaderSnapshot } from "@/components/InitialHeaderProvider";
import {
  dispatchNavCancel,
  dispatchNavStart,
  getCurrentNavPendingPathname,
  isNavInFlight,
  isNavItemPending,
  NAV_PENDING_STATE_EVENT,
  type NavPendingStateDetail,
} from "@/lib/ui/navigation-progress";

const PlanExpiryModal = dynamic(
  () =>
    import("@/components/PlanExpiryModal").then((m) => m.PlanExpiryModal),
  { ssr: false }
);

const IssueReportModal = dynamic(
  () =>
    import("@/components/IssueReportModal").then((m) => m.IssueReportModal),
  { ssr: false }
);

interface AppHeaderProps {
  rightSlot?: React.ReactNode;
  /** Optional hook triggered when user clicks Logo or "Soi file ngay" while already on "/" */
  onHomeClick?: () => void;
  /** Return false to cancel navigation (e.g. show unsaved session prompt) */
  onBeforeNavigate?: (href: string) => boolean;
  /** Disables all interactive controls (logo, nav tabs, theme toggle, login/profile menu) during auth sync */
  locked?: boolean;
}

interface HeaderDisplayProfile {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  fallbackAvatarUrl?: string | null;
  hasDeferredAvatar?: boolean;
  planTier: PlanTier;
  role: UserRole;
  shopeeUrl: string;
  tiktokUrl: string;
  hasUsedFirstMonthPromo: boolean;
}

function ProfileAvatar({
  avatarUrl,
  fallbackAvatarUrl = null,
  fullName,
  email,
  sizeClass = "h-7 w-7 text-[11px]",
  loadingAvatar = false,
}: {
  avatarUrl: string | null;
  fallbackAvatarUrl?: string | null;
  fullName: string;
  email: string;
  sizeClass?: string;
  loadingAvatar?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const activeSrc =
    avatarUrl && failedSrc !== avatarUrl
      ? avatarUrl
      : fallbackAvatarUrl && failedSrc !== fallbackAvatarUrl
        ? fallbackAvatarUrl
        : null;

  if (loadingAvatar && !activeSrc) {
    return (
      <span
        aria-hidden="true"
        className={`${sizeClass} inline-flex shrink-0 animate-pulse rounded-full border border-slate-200 bg-slate-200`}
      />
    );
  }

  if (activeSrc) {
    const isVersionedCustomAvatar = activeSrc.startsWith("/api/profile/avatar");
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={activeSrc}
        alt={fullName}
        decoding="sync"
        fetchPriority="high"
        onError={() => setFailedSrc(activeSrc)}
        className={`${sizeClass} ${isVersionedCustomAvatar ? "soisan-hdr-avt" : ""} shrink-0 rounded-full border border-slate-200 object-cover`}
      />
    );
  }

  return (
    <span
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full bg-slate-900 font-extrabold text-white`}
    >
      {getInitials(fullName, email)}
    </span>
  );
}

export function AppHeader({
  rightSlot,
  onHomeClick,
  onBeforeNavigate,
  locked = false,
}: AppHeaderProps) {
  const pathname = usePathname();
  const initialHeader = useInitialHeaderSnapshot();

  const [profile, setProfile] = useState<UserProfile | null>(() =>
    peekCachedProfile()
  );
  const [profileResolved, setProfileResolved] = useState<boolean>(
    () => peekCachedProfile() !== null
  );
  const [signingOut, setSigningOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportModalInitialTab, setReportModalInitialTab] = useState<
    "new" | "mine"
  >("new");
  const [pendingPathname, setPendingPathname] = useState<string | null>(() =>
    getCurrentNavPendingPathname()
  );
  const [showPendingSpinner, setShowPendingSpinner] = useState(false);
  const [keepExpiryModalMounted, setKeepExpiryModalMounted] = useState<boolean>(
    () => Boolean(peekCachedProfile()?.planExpiresAt)
  );

  useEffect(() => {
    if (profile?.planExpiresAt) {
      setKeepExpiryModalMounted(true);
    } else if (!profile && profileResolved) {
      setKeepExpiryModalMounted(false);
    }
  }, [profile, profileResolved]);

  const cachedUnread = peekCachedSupportUnread();
  const [adminUnreadCount, setAdminUnreadCount] = useState<number>(
    () => cachedUnread?.adminUnreadOpen ?? 0
  );
  const [adminInProgressCount, setAdminInProgressCount] = useState<number>(
    () => cachedUnread?.adminInProgress ?? 0
  );
  const [userUnreadRepliesCount, setUserUnreadRepliesCount] = useState<number>(
    () => cachedUnread?.userUnreadReplies ?? 0
  );

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const mode = getStorageMode();

  // Zero-flicker display profile:
  // - Before client fetch completes, render SSR-signed `initialHeader` snapshot on byte 0!
  // - Once `getCurrentProfile()` resolves, resolve the EXACT SAME deterministic `/api/profile/avatar?v=<hash>`
  //   URL (in Supabase mode) so `<img src>` stays byte-for-byte identical between SSR and client hydration (0 flash!).
  const resolvedClientHeaderAvatar =
    profile && mode === "supabase"
      ? (resolveHeaderAvatarSrc(profile.id, profile.avatarUrl) ??
        profile.avatarUrl)
      : (profile?.avatarUrl ?? null);

  const displayProfile: HeaderDisplayProfile | null = profile
    ? {
        id: profile.id,
        fullName: profile.fullName,
        email: profile.email,
        avatarUrl: resolvedClientHeaderAvatar,
        fallbackAvatarUrl:
          profile.avatarUrl && profile.avatarUrl !== resolvedClientHeaderAvatar
            ? profile.avatarUrl
            : null,
        hasDeferredAvatar: false,
        planTier: profile.planTier,
        role: profile.role,
        shopeeUrl: profile.shopeeUrl,
        tiktokUrl: profile.tiktokUrl,
        hasUsedFirstMonthPromo: profile.hasUsedFirstMonthPromo,
      }
    : !profileResolved && initialHeader
      ? {
          id: initialHeader.uid,
          fullName: initialHeader.n,
          email: initialHeader.e,
          avatarUrl: initialHeader.a ?? null,
          fallbackAvatarUrl: null,
          hasDeferredAvatar: Boolean(initialHeader.ha) && !initialHeader.a,
          planTier: initialHeader.t,
          role: initialHeader.r,
          shopeeUrl: "",
          tiktokUrl: "",
          hasUsedFirstMonthPromo: false,
        }
      : null;

  useEffect(() => {
    let active = true;
    void getCurrentProfile().then((p) => {
      if (!active) return;
      setProfileResolved(true);
      setProfile((prev) => {
        if (prev === null && p === null) return prev;
        return p;
      });
    });
    return () => {
      active = false;
    };
  }, [pathname]);

  // Listen to immediate profile updates from /profile (same tab + other open browser tabs)
  // so avatar & name refresh in 0ms everywhere!
  useEffect(() => {
    const onUpdated = (event: Event) => {
      const next = (event as CustomEvent<UserProfile | null>).detail ?? null;
      setProfileResolved(true);
      setProfile(next);
    };
    const onStorageSync = (event: StorageEvent) => {
      if (event.key !== "soisan_profile_sync_v1" || !event.newValue) return;
      void getCurrentProfile({ forceRefresh: true }).then((fresh) => {
        if (!fresh) return;
        setProfileResolved(true);
        setProfile(fresh);
      });
    };
    window.addEventListener("soisan-profile-updated", onUpdated);
    window.addEventListener("storage", onStorageSync);
    return () => {
      window.removeEventListener("soisan-profile-updated", onUpdated);
      window.removeEventListener("storage", onStorageSync);
    };
  }, []);

  // Close profile dropdown on outside click, Escape, route change, or header lock
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname, locked]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  // Listen to live badge updates dispatched when user reads replies or admin opens inbox
  useEffect(() => {
    if (!profile) {
      if (profileResolved) {
        setAdminUnreadCount(0);
        setAdminInProgressCount(0);
        setUserUnreadRepliesCount(0);
      }
      return;
    }

    const onBadgeUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<SupportBadgeEventDetail>).detail;
      if (typeof detail?.adminUnreadOpen === "number") {
        setAdminUnreadCount(detail.adminUnreadOpen);
      }
      if (typeof detail?.adminInProgress === "number") {
        setAdminInProgressCount(detail.adminInProgress);
      }
      if (typeof detail?.userUnreadReplies === "number") {
        setUserUnreadRepliesCount(detail.userUnreadReplies);
      }
    };
    window.addEventListener(SUPPORT_BADGE_EVENT, onBadgeUpdate);
    return () => window.removeEventListener(SUPPORT_BADGE_EVENT, onBadgeUpdate);
  }, [profile, profileResolved]);

  // Single ultra-lightweight (~10ms) unread count fetch (replaces heavy 6-table /api/admin/users
  // & 5-request blanket prefetch waterfall on every page load!)
  useEffect(() => {
    if (!profile || mode !== "supabase") return;
    let active = true;
    void fetchSupportUnreadSummary()
      .then((summary) => {
        if (!active) return;
        setUserUnreadRepliesCount(summary.userUnreadReplies);
        setAdminUnreadCount(summary.adminUnreadOpen);
        setAdminInProgressCount(summary.adminInProgress);
        dispatchSupportBadgeUpdate(summary);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [profile, mode]);

  // Smart on-intent prefetch (hover / focus / touch only) so tab switches stay ~0ms
  // without hammering Supabase on initial page load
  const handlePrefetchHref = (href: string) => {
    if (locked || mode !== "supabase" || !displayProfile) return;
    if (href === "/pricing" && !peekCachedBillingContext()) {
      void fetchBillingPricingContext().catch(() => undefined);
    } else if (href === "/dashboard") {
      if (!peekCachedShops()) void listShops().catch(() => undefined);
      if (!peekCachedSessions()) void listAuditSessions().catch(() => undefined);
    } else if (href.startsWith("/profile") && !peekCachedProfileDetails()) {
      void fetchProfilePageData().catch(() => undefined);
    } else if (
      href === "/admin?tab=reports" &&
      displayProfile.role === "superadmin"
    ) {
      if (!peekCachedAdminReports()) {
        void fetchAdminSupportReports().catch(() => undefined);
      }
    } else if (
      href === "/admin" &&
      displayProfile.role === "superadmin" &&
      !peekCachedAdminSnapshot()
    ) {
      void fetchAdminDashboardData().catch(() => undefined);
    }
  };

  useEffect(() => {
    const onPendingState = (e: Event) => {
      const detail = (e as CustomEvent<NavPendingStateDetail>).detail;
      setPendingPathname(detail?.pendingPathname ?? null);
    };
    window.addEventListener(NAV_PENDING_STATE_EVENT, onPendingState);
    return () => {
      window.removeEventListener(NAV_PENDING_STATE_EVENT, onPendingState);
    };
  }, []);

  useEffect(() => {
    setPendingPathname(getCurrentNavPendingPathname());
  }, [pathname]);

  useEffect(() => {
    if (!pendingPathname) {
      setShowPendingSpinner(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowPendingSpinner(true);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pendingPathname]);

  const handleNavLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string,
    afterClick?: () => void
  ) => {
    if (locked) {
      e.preventDefault();
      return;
    }
    if (e.defaultPrevented) {
      // Rapid-click coordinator queued this navigation cleanly; still run UI cleanup (e.g. close dropdown)
      afterClick?.();
      return;
    }
    if (
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    ) {
      return;
    }

    if (href === "/" && pathname === "/" && onHomeClick && !isNavInFlight()) {
      e.preventDefault();
      onHomeClick();
      afterClick?.();
      return;
    }

    if (onBeforeNavigate && !onBeforeNavigate(href)) {
      e.preventDefault();
      dispatchNavCancel();
      afterClick?.();
      return;
    }

    if (onBeforeNavigate) {
      dispatchNavStart(href);
    }

    afterClick?.();
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setMenuOpen(false);
    try {
      await signOutUser();
    } finally {
      window.location.replace("/?signedOut=1");
    }
  };

  const pricingNavLabel =
    displayProfile?.planTier === "pro" || displayProfile?.planTier === "agency"
      ? "Gói dịch vụ"
      : "Gói Pro";

  const pricingMobileLabel =
    displayProfile?.role === "superadmin"
      ? "Gói"
      : displayProfile?.planTier === "pro" ||
          displayProfile?.planTier === "agency"
        ? "Gói DV"
        : "Gói Pro";

  const navItems = [
    {
      href: "/",
      label: "Soi file ngay",
      mobileLabel: "Soi file",
      icon: FileSpreadsheet,
    },
    {
      href: "/dashboard",
      label: "Lịch sử & Shop",
      mobileLabel: "Lịch sử",
      icon: LayoutDashboard,
    },
    {
      href: "/pricing",
      label: pricingNavLabel,
      mobileLabel: pricingMobileLabel,
      icon: Crown,
    },
    {
      href: "/guide",
      label: "Hướng dẫn",
      mobileLabel: "Hướng dẫn",
      icon: BookOpen,
    },
    ...(displayProfile?.role === "superadmin"
      ? [
          {
            href: "/admin",
            label: "Quản trị",
            mobileLabel: "Quản trị",
            icon: Shield,
          },
        ]
      : []),
  ];

  const hasDenseDesktopHeader = navItems.length >= 5 || Boolean(rightSlot);

  const planBadgeClass =
    displayProfile?.role === "superadmin"
      ? "bg-purple-100 text-purple-800"
      : displayProfile?.planTier === "agency"
        ? "bg-indigo-100 text-indigo-800"
        : displayProfile?.planTier === "pro"
          ? "bg-amber-100 text-amber-800"
          : "bg-slate-100 text-slate-600";

  const planBadgeText =
    displayProfile?.role === "superadmin"
      ? "ADMIN"
      : displayProfile?.planTier ?? "free";

  const upgradeMenuLabel =
    displayProfile?.planTier === "free"
      ? "Nâng cấp gói Pro"
      : displayProfile?.planTier === "pro"
        ? "Gia hạn / Lên Agency"
        : "Quản lý gói Agency";

  const hasUrgentAdminDot =
    displayProfile?.role === "superadmin" && adminUnreadCount > 0;
  const hasUserReplyDot = userUnreadRepliesCount > 0;

  return (
    <>
      <header
        inert={locked || undefined}
        aria-disabled={locked || undefined}
        data-header-locked={locked ? "true" : undefined}
        className={`sticky top-0 z-30 border-b border-slate-200 bg-white transition-opacity ${
          locked ? "pointer-events-none select-none opacity-60" : ""
        }`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div
            className={`flex min-w-0 items-center gap-4 ${
              hasDenseDesktopHeader ? "2xl:gap-6" : "xl:gap-6"
            }`}
          >
            <Link
              href="/"
              prefetch={false}
              tabIndex={locked ? -1 : undefined}
              aria-disabled={locked || undefined}
              data-header-nav-guarded={onBeforeNavigate ? "true" : undefined}
              onClick={(e) => handleNavLinkClick(e, "/")}
              className="flex shrink-0 items-center gap-2.5 text-left"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/soisan-logo.png"
                alt="SoiSàn Logo"
                width={36}
                height={36}
                className="h-9 w-9 shrink-0 rounded-xl object-cover shadow-2xs ring-1 ring-slate-900/10 dark:ring-slate-600/80"
              />
              <div>
                <div className="flex items-center gap-1.5 text-sm font-extrabold tracking-tight text-slate-900">
                  <span>SoiSàn</span>
                </div>
                <div
                  className={`hidden whitespace-nowrap text-[11px] text-slate-500 sm:block lg:hidden ${
                    hasDenseDesktopHeader ? "2xl:block" : "xl:block"
                  }`}
                >
                  Đối soát Shopee &amp; TikTok Shop VN
                </div>
              </div>
            </Link>

            <nav className="hidden items-center gap-1 lg:flex">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                const pending = isNavItemPending(
                  item.href,
                  pendingPathname,
                  pathname
                );
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    tabIndex={locked ? -1 : undefined}
                    aria-disabled={locked || undefined}
                    aria-busy={pending || undefined}
                    data-header-nav-guarded={
                      onBeforeNavigate ? "true" : undefined
                    }
                    onClick={(e) => handleNavLinkClick(e, item.href)}
                    onMouseEnter={() => handlePrefetchHref(item.href)}
                    onFocus={() => handlePrefetchHref(item.href)}
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      hasDenseDesktopHeader ? "2xl:px-3" : "xl:px-3"
                    } ${
                      active
                        ? "bg-slate-900 text-white"
                        : pending
                          ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:ring-emerald-400/35"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    {pending && showPendingSpinner ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-600" />
                    ) : (
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {rightSlot}

            {mode !== "supabase" && (
              <span
                title="Chưa cấu hình .env.local — dữ liệu lưu tạm trên trình duyệt"
                className="hidden items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 lg:inline-flex"
              >
                <HardDrive className="h-3 w-3" />
                Cục bộ
              </span>
            )}

            <ThemeToggleButton disabled={locked} />

            {displayProfile ? (
              <div ref={menuContainerRef} className="relative">
                <button
                  type="button"
                  disabled={locked}
                  tabIndex={locked ? -1 : undefined}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    if (locked) return;
                    setMenuOpen((prev) => !prev);
                  }}
                  className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-2.5 transition ${
                    menuOpen
                      ? "border-slate-400 bg-slate-100 shadow-2xs"
                      : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <ProfileAvatar
                    avatarUrl={displayProfile.avatarUrl}
                    fallbackAvatarUrl={displayProfile.fallbackAvatarUrl}
                    fullName={displayProfile.fullName}
                    email={displayProfile.email}
                    sizeClass="h-7 w-7 text-[11px]"
                    loadingAvatar={Boolean(displayProfile.hasDeferredAvatar)}
                  />
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold uppercase ${planBadgeClass}`}
                  >
                    {planBadgeText}
                  </span>
                  <span className="hidden max-w-[125px] truncate text-xs font-bold text-slate-800 sm:inline">
                    {displayProfile.fullName}
                  </span>
                  {(hasUrgentAdminDot || hasUserReplyDot) && (
                    <span
                      aria-label="Có thông báo mới"
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        hasUrgentAdminDot ? "bg-rose-600" : "bg-emerald-500"
                      }`}
                    />
                  )}
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                      menuOpen ? "rotate-180 text-slate-700" : ""
                    }`}
                  />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5"
                  >
                    <div className="border-b border-slate-100 bg-slate-50/80 p-3.5">
                      <div className="flex items-center gap-3">
                        <ProfileAvatar
                          avatarUrl={displayProfile.avatarUrl}
                          fallbackAvatarUrl={displayProfile.fallbackAvatarUrl}
                          fullName={displayProfile.fullName}
                          email={displayProfile.email}
                          sizeClass="h-10 w-10 text-xs"
                          loadingAvatar={Boolean(
                            displayProfile.hasDeferredAvatar
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-extrabold text-slate-900">
                              {displayProfile.fullName}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold uppercase ${planBadgeClass}`}
                            >
                              {displayProfile.role === "superadmin"
                                ? `ADMIN • ${displayProfile.planTier}`
                                : displayProfile.planTier}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {displayProfile.email}
                          </div>
                        </div>
                      </div>

                      {(toSafeExternalHttpUrl(displayProfile.shopeeUrl) ||
                        toSafeExternalHttpUrl(displayProfile.tiktokUrl)) && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {toSafeExternalHttpUrl(displayProfile.shopeeUrl) && (
                            <a
                              href={toSafeExternalHttpUrl(
                                displayProfile.shopeeUrl
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700 hover:bg-orange-100"
                            >
                              Shopee
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                          {toSafeExternalHttpUrl(displayProfile.tiktokUrl) && (
                            <a
                              href={toSafeExternalHttpUrl(
                                displayProfile.tiktokUrl
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="soisan-tiktok-badge inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold"
                            >
                              TikTok Shop
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    <div
                      className="p-1.5"
                      data-header-nav-guarded={
                        onBeforeNavigate ? "true" : undefined
                      }
                    >
                      <Link
                        href="/profile?tab=info"
                        prefetch={false}
                        role="menuitem"
                        onMouseEnter={() => handlePrefetchHref("/profile")}
                        onClick={(e) =>
                          handleNavLinkClick(e, "/profile?tab=info", () =>
                            setMenuOpen(false)
                          )
                        }
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Store className="h-4 w-4 text-slate-500" />
                        <span>Thông tin Shop</span>
                      </Link>

                      <Link
                        href="/profile?tab=password"
                        prefetch={false}
                        role="menuitem"
                        onMouseEnter={() => handlePrefetchHref("/profile")}
                        onClick={(e) =>
                          handleNavLinkClick(e, "/profile?tab=password", () =>
                            setMenuOpen(false)
                          )
                        }
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
                      >
                        <KeyRound className="h-4 w-4 text-slate-500" />
                        <span>
                          {(profile?.hasPassword ??
                            peekCachedProfileDetails()?.authMeta.hasPassword ??
                            true)
                            ? "Đổi mật khẩu"
                            : "Tạo mật khẩu"}
                        </span>
                      </Link>

                      <Link
                        href="/pricing"
                        prefetch={false}
                        role="menuitem"
                        onMouseEnter={() => handlePrefetchHref("/pricing")}
                        onClick={(e) =>
                          handleNavLinkClick(e, "/pricing", () =>
                            setMenuOpen(false)
                          )
                        }
                        className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-amber-50 hover:text-amber-900"
                      >
                        <span className="flex items-center gap-2.5">
                          <Crown className="h-4 w-4 text-amber-500" />
                          <span>{upgradeMenuLabel}</span>
                        </span>
                        {displayProfile.planTier === "free" &&
                          profile &&
                          !profile.hasUsedFirstMonthPromo && (
                            <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[9px] font-extrabold text-rose-700">
                              -{FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}%
                            </span>
                          )}
                      </Link>

                      {displayProfile.role === "superadmin" && (
                        <Link
                          href="/admin?tab=reports"
                          prefetch={false}
                          role="menuitem"
                          onMouseEnter={() =>
                            handlePrefetchHref("/admin?tab=reports")
                          }
                          onClick={(e) =>
                            handleNavLinkClick(
                              e,
                              "/admin?tab=reports",
                              () => setMenuOpen(false)
                            )
                          }
                          className="flex items-center justify-between gap-2 rounded-xl bg-purple-50/80 px-3 py-2 text-xs font-bold text-purple-900 transition hover:bg-purple-100"
                        >
                          <span className="flex items-center gap-2.5">
                            <Shield className="h-4 w-4 text-purple-600" />
                            <span>Hộp thư sự cố (Admin)</span>
                          </span>
                          {adminUnreadCount > 0 ? (
                            <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                              {adminUnreadCount} mới
                            </span>
                          ) : adminInProgressCount > 0 ? (
                            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                              {adminInProgressCount} đang xử lý
                            </span>
                          ) : null}
                        </Link>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setReportModalInitialTab(
                            userUnreadRepliesCount > 0 ? "mine" : "new"
                          );
                          setReportModalOpen(true);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
                      >
                        <span className="flex items-center gap-2.5">
                          <LifeBuoy className="h-4 w-4 text-rose-500" />
                          <span>Báo cáo sự cố</span>
                        </span>
                        {userUnreadRepliesCount > 0 && (
                          <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                            {userUnreadRepliesCount} phản hồi
                          </span>
                        )}
                      </button>

                      {mode === "supabase" && (
                        <>
                          <div className="my-1.5 border-t border-slate-100" />
                          <button
                            type="button"
                            role="menuitem"
                            disabled={signingOut}
                            onClick={() => void handleSignOut()}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                          >
                            {signingOut ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <LogOut className="h-4 w-4" />
                            )}
                            <span>
                              {signingOut ? "Đang đăng xuất..." : "Đăng xuất"}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Link
                href="/login"
                prefetch={false}
                tabIndex={locked ? -1 : undefined}
                aria-disabled={locked || undefined}
                aria-current={pathname === "/login" ? "page" : undefined}
                data-header-nav-guarded={onBeforeNavigate ? "true" : undefined}
                onClick={(e) => handleNavLinkClick(e, "/login")}
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                  pathname === "/login"
                    ? "border border-slate-200 bg-slate-100 text-slate-800"
                    : "bg-slate-900 text-white hover:bg-slate-800"
                }`}
              >
                <LogIn className="h-3.5 w-3.5" />
                Đăng nhập
              </Link>
            )}
          </div>
        </div>

        {/* Mobile & Tablet Nav (fits 100% inside 360px with zero horizontal overflow across all 5 roles) */}
        <nav
          aria-label="Điều hướng di động"
          className="relative border-t border-slate-100 bg-white lg:hidden"
        >
          <div className="flex gap-1 overflow-x-auto px-1.5 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              const pending = isNavItemPending(
                item.href,
                pendingPathname,
                pathname
              );
              const compactFiveTab = navItems.length >= 5;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  tabIndex={locked ? -1 : undefined}
                  aria-disabled={locked || undefined}
                  aria-busy={pending || undefined}
                  data-header-nav-guarded={onBeforeNavigate ? "true" : undefined}
                  onClick={(e) => handleNavLinkClick(e, item.href)}
                  onTouchStart={() => handlePrefetchHref(item.href)}
                  className={`flex min-h-[38px] min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-semibold transition min-[430px]:px-2.5 ${
                    active
                      ? "bg-slate-900 text-white"
                      : pending
                        ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:ring-emerald-400/35"
                        : "text-slate-600"
                  }`}
                >
                  {pending && showPendingSpinner ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-600" />
                  ) : (
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        compactFiveTab ? "hidden min-[430px]:block" : ""
                      }`}
                    />
                  )}
                  <span className="min-[430px]:hidden">{item.mobileLabel}</span>
                  <span className="hidden min-[430px]:inline">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* 24h Pre-Expiry Warning Strip, Popup & Just-Expired Strip (lazy-loaded only for paid expiring plans, kept mounted across live 0s expiry!) */}
        {(Boolean(profile?.planExpiresAt) || keepExpiryModalMounted) && (
          <PlanExpiryModal profile={profile} />
        )}
      </header>

      {/* In-place Issue Report Modal (lazy-loaded strictly when user opens it!) */}
      {reportModalOpen && (
        <IssueReportModal
          open={reportModalOpen}
          onClose={() => setReportModalOpen(false)}
          profile={profile}
          currentPath={pathname}
          initialTab={reportModalInitialTab}
        />
      )}
    </>
  );
}
