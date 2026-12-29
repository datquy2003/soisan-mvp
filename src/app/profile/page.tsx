"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Store,
  KeyRound,
  LifeBuoy,
  Camera,
  Trash2,
  Mail,
  Phone,
  Link2,
  ExternalLink,
  Crown,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Eye,
  EyeOff,
  Save,
  Plus,
  Clock,
  MessageSquare,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { isNavInFlight } from "@/lib/ui/navigation-progress";
import { useDataLoadingIndicator } from "@/lib/ui/use-data-loading-indicator";
import { IssueReportModal } from "@/components/IssueReportModal";
import {
  fetchProfilePageData,
  getCurrentProfile,
  getStorageMode,
  markMySupportRepliesSeenInDb,
  peekCachedMyReports,
  peekCachedProfile,
  peekCachedProfileDetails,
  setCachedMyReports,
  setCachedProfile,
  setCachedProfileAuthMeta,
} from "@/lib/db/audit-service";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { markCurrentTabAuthenticated } from "@/lib/auth/session-lifecycle";
import {
  isUserReplyUnread,
  markUserRepliesSeen,
} from "@/lib/support/inbox-helpers";
import type { SupportReportRecord, UserProfile } from "@/lib/db/types";
import {
  getInitials,
  sanitizeShopUrl,
  SUPPORT_CATEGORY_META,
  SUPPORT_STATUS_META,
} from "@/lib/profile/validation";
import { resolveHeaderAvatarSrc } from "@/lib/security/auth-gates";
import {
  evaluatePlanExpiry,
  FIRST_TIME_ONE_MONTH_DISCOUNT_PCT,
  formatExactDateTimeVn,
  formatRemainingDurationVn,
  inferPlanCycleInfo,
  PLANS,
} from "@/lib/payments/vietqr";

type ProfileTab = "info" | "password" | "reports";

interface AuthMeta {
  isEmailVerified: boolean;
  providers: string[];
  hasPassword: boolean;
}

/**
 * Center-crops and compresses any uploaded photo to a crisp 256x256 JPEG/WebP
 * (~15-35KB) directly in the browser so avatars load instantaneously and never bloat DB storage.
 */
async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Vui lòng chọn file ảnh (JPG, PNG, WebP).");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("File ảnh gốc quá lớn (tối đa 8MB).");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Không thể đọc định dạng ảnh này."));
      el.src = objectUrl;
    });

    const targetSize = 256;
    const canvas = document.createElement("canvas");
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");

    const side = Math.min(img.width, img.height);
    const sx = Math.max(0, (img.width - side) / 2);
    const sy = Math.max(0, (img.height - side) / 2);

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    // Prefer WebP when supported; fall back smoothly to JPEG
    let dataUrl = canvas.toDataURL("image/webp", 0.82);
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    }
    if (dataUrl.length > 140_000) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.65);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function ProfilePage() {
  const router = useRouter();
  const mode = getStorageMode();

  const cachedDetails = peekCachedProfileDetails();
  const initialProfile = cachedDetails?.profile ?? peekCachedProfile();

  const [tab, setTab] = useState<ProfileTab>("info");
  const [profile, setProfile] = useState<UserProfile | null>(
    () => initialProfile
  );
  const [authMeta, setAuthMeta] = useState<AuthMeta>(
    () =>
      cachedDetails?.authMeta ?? {
        isEmailVerified: true,
        providers: ["email"],
        hasPassword: true,
      }
  );
  const [loading, setLoading] = useState(() => !initialProfile);
  useDataLoadingIndicator(loading);

  // Shop Info form state (0ms instant hydration from SWR cache!)
  const [fullName, setFullName] = useState(() => initialProfile?.fullName ?? "");
  const [phone, setPhone] = useState(() => initialProfile?.phone ?? "");
  const [shopeeUrl, setShopeeUrl] = useState(
    () => initialProfile?.shopeeUrl ?? ""
  );
  const [tiktokUrl, setTiktokUrl] = useState(
    () => initialProfile?.tiktokUrl ?? ""
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    () => initialProfile?.avatarUrl ?? null
  );
  const [avatarImgBroken, setAvatarImgBroken] = useState(false);
  const [savingInfo, setSavingInfo] = useState(false);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [infoSuccess, setInfoSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Change / Create Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingResetLink, setSendingResetLink] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  // My Support Reports state (hydrated instantly from shared SWR cache + API reportsCount)
  const initialCachedReports = peekCachedMyReports();
  const [reports, setReports] = useState<SupportReportRecord[]>(
    () => initialCachedReports ?? []
  );
  const [reportsCount, setReportsCount] = useState<number | null>(() => {
    if (initialCachedReports !== null) return initialCachedReports.length;
    if (typeof cachedDetails?.reportsCount === "number") {
      return cachedDetails.reportsCount;
    }
    return null;
  });
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsMigrationPending, setReportsMigrationPending] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const hydrateFormFromProfile = useCallback((p: UserProfile) => {
    setProfile(p);
    setFullName(p.fullName);
    setPhone(p.phone ?? "");
    setShopeeUrl(p.shopeeUrl ?? "");
    setTiktokUrl(p.tiktokUrl ?? "");
    setAvatarUrl(p.avatarUrl ?? null);
    setAvatarImgBroken(false);
  }, []);

  const reportsReqSeqRef = useRef(0);

  const loadReports = useCallback(async () => {
    if (mode !== "supabase") return;
    const reqSeq = ++reportsReqSeqRef.current;
    if (peekCachedMyReports() === null) {
      setReportsLoading(true);
    }
    try {
      const res = await fetch("/api/support-reports", { cache: "no-store" });
      const data = (await res.json()) as {
        ok?: boolean;
        reports?: SupportReportRecord[];
        migrationPending?: boolean;
      };
      if (reqSeq !== reportsReqSeqRef.current) return;
      if (data.ok) {
        const list = data.reports ?? [];
        setReports(list);
        setReportsCount(list.length);
        setCachedMyReports(list);
        setReportsMigrationPending(Boolean(data.migrationPending));
        const uid = peekCachedProfile()?.id ?? profile?.id;
        if (uid && list.length > 0) {
          const hasUnread = list.some((r) => isUserReplyUnread(r));
          markUserRepliesSeen(uid, list);
          if (hasUnread) {
            void markMySupportRepliesSeenInDb();
          }
        }
      }
    } catch {
      // Ignore transient error
    } finally {
      if (reqSeq === reportsReqSeqRef.current) {
        setReportsLoading(false);
      }
    }
  }, [mode]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialTab = params.get("tab");
    if (
      initialTab === "info" ||
      initialTab === "password" ||
      initialTab === "reports"
    ) {
      setTab(initialTab);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      if (mode !== "supabase") {
        const localP = await getCurrentProfile();
        if (active && localP) {
          hydrateFormFromProfile(localP);
        }
        if (active) setLoading(false);
        return;
      }

      try {
        const snap = await fetchProfilePageData({ forceRefresh: true });
        if (!snap) {
          if (active) router.replace("/login");
          return;
        }
        if (active) {
          hydrateFormFromProfile(snap.profile);
          setCachedProfile(snap.profile);
          setAuthMeta(snap.authMeta);
          setReportsCount((prev) =>
            peekCachedMyReports() !== null ? prev : snap.reportsCount
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void boot();
    return () => {
      active = false;
    };
  }, [mode, router, hydrateFormFromProfile]);

  useEffect(() => {
    if (tab === "reports") {
      void loadReports();
    }
  }, [tab, loadReports]);

  // Sync profile live when paid plan expires or upgrades mid-session
  useEffect(() => {
    const onUpdated = (event: Event) => {
      const next = (event as CustomEvent<UserProfile | null>).detail ?? null;
      if (next) {
        setProfile(next);
      }
    };
    window.addEventListener("soisan-profile-updated", onUpdated);
    return () =>
      window.removeEventListener("soisan-profile-updated", onUpdated);
  }, []);

  const switchTab = (next: ProfileTab) => {
    setTab(next);
    if (!isNavInFlight()) {
      window.history.replaceState(null, "", `/profile?tab=${next}`);
    }
  };

  const handleAvatarSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setInfoError(null);
    setInfoSuccess(null);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarUrl(compressed);
    } catch (err) {
      setInfoError(
        err instanceof Error ? err.message : "Không thể xử lý ảnh đại diện."
      );
    }
  };

  const handleSaveShopInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setInfoError(null);
    setInfoSuccess(null);

    if (mode !== "supabase") {
      setInfoError(
        "Bạn đang ở Chế độ Cục bộ. Vui lòng kết nối Supabase để lưu hồ sơ Cloud."
      );
      return;
    }

    setSavingInfo(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          shopeeUrl: shopeeUrl.trim(),
          tiktokUrl: tiktokUrl.trim(),
          avatarUrl,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        profile?: UserProfile;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.profile) {
        throw new Error(data.error ?? "Không thể lưu thông tin hồ sơ.");
      }
      // Pre-warm the versioned immutable /api/profile/avatar?v=<hash> cache BEFORE finishing Save
      // so even an immediate F5 on any tab renders the new avatar in 0ms from disk cache (0 flash!).
      const nextHeaderAvatar = resolveHeaderAvatarSrc(
        data.profile.id,
        data.profile.avatarUrl
      );
      if (nextHeaderAvatar && nextHeaderAvatar.startsWith("/api/profile/avatar")) {
        await fetch(nextHeaderAvatar, { credentials: "same-origin" }).catch(
          () => undefined
        );
      }
      hydrateFormFromProfile(data.profile);
      setCachedProfile(data.profile);
      setInfoSuccess("Đã lưu thông tin Shop & hồ sơ thành công!");
    } catch (err) {
      setInfoError(
        err instanceof Error ? err.message : "Có lỗi khi lưu thông tin."
      );
    } finally {
      setSavingInfo(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (newPassword.length < 6) {
      setPwError("Mật khẩu mới cần tối thiểu 6 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("Mật khẩu xác nhận không khớp.");
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetch("/api/profile/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        authMeta?: AuthMeta;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Không thể cập nhật mật khẩu.");
      }
      const nextAuthMeta: AuthMeta = data.authMeta ?? {
        ...authMeta,
        hasPassword: true,
        providers: authMeta.providers.includes("email")
          ? authMeta.providers
          : [...authMeta.providers, "email"],
      };
      setAuthMeta(nextAuthMeta);
      setCachedProfileAuthMeta(nextAuthMeta);
      markCurrentTabAuthenticated();

      // Immediately sync browser Supabase SDK with the freshly re-issued session cookies
      const sbBrowser = getSupabaseBrowserClient();
      if (sbBrowser) {
        await sbBrowser.auth.getSession().catch(() => undefined);
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwSuccess(data.message ?? "Đã cập nhật mật khẩu thành công!");
    } catch (err) {
      setPwError(
        err instanceof Error ? err.message : "Có lỗi xảy ra khi đổi mật khẩu."
      );
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSendResetEmailFromProfile = async () => {
    if (!profile?.email || sendingResetLink) return;
    setPwError(null);
    setPwSuccess(null);
    setSendingResetLink(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: profile.email }),
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) {
        throw new Error(
          payload.error ?? "Không thể gửi email đặt lại mật khẩu lúc này."
        );
      }
      setPwSuccess(
        `Đã gửi link đặt lại mật khẩu tới ${profile.email}! Hãy kiểm tra hộp thư Gmail (gồm cả mục Spam) và bấm liên kết để đặt mật khẩu mới.`
      );
    } catch (err) {
      setPwError(
        err instanceof Error
          ? err.message
          : "Không thể gửi email đặt lại mật khẩu."
      );
    } finally {
      setSendingResetLink(false);
    }
  };

  const shopeePreview = sanitizeShopUrl(shopeeUrl, "Link Shopee");
  const tiktokPreview = sanitizeShopUrl(tiktokUrl, "Link TikTok Shop");

  const planEval = profile
    ? evaluatePlanExpiry({
        planTier: profile.planTier,
        role: profile.role,
        planExpiresAt: profile.planExpiresAt,
      })
    : null;

  const effectivePlanTier = planEval?.effectiveTier ?? profile?.planTier ?? "free";
  const planLabel = PLANS[effectivePlanTier].name;

  return (
    <div
      data-soisan-route="/profile"
      className="min-h-screen bg-slate-50 pb-16"
    >
      <AppHeader />

      <main className="mx-auto min-h-[680px] max-w-4xl space-y-6 px-4 pt-6 sm:px-6">
        {/* Top Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">
              Hồ sơ tài khoản &amp; Thông tin Shop
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Quản lý ảnh đại diện, thông tin liên hệ, link gian hàng Shopee/TikTok Shop, mật khẩu và báo cáo sự cố.
            </p>
          </div>
          <Link
            href="/pricing"
            className="inline-flex min-h-[40px] items-center gap-1.5 self-start rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 sm:min-h-0 sm:self-auto"
          >
            <Crown className="h-3.5 w-3.5 text-amber-400" />
            Nâng cấp / Quản lý gói
          </Link>
        </div>

        {/* Navigation Tabs */}
        <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs">
          <button
            type="button"
            onClick={() => switchTab("info")}
            className={`inline-flex min-h-[40px] shrink-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-bold transition sm:px-4 ${
              tab === "info"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Store className="h-4 w-4 shrink-0" />
            Thông tin Shop
          </button>
          <button
            type="button"
            onClick={() => switchTab("password")}
            className={`inline-flex min-h-[40px] shrink-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-bold transition sm:px-4 ${
              tab === "password"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <KeyRound className="h-4 w-4 shrink-0" />
            {authMeta.hasPassword ? "Đổi mật khẩu" : "Tạo mật khẩu"}
          </button>
          <button
            type="button"
            onClick={() => switchTab("reports")}
            className={`inline-flex min-h-[40px] shrink-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-bold transition sm:px-4 ${
              tab === "reports"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <LifeBuoy className="h-4 w-4 shrink-0" />
            {reportsCount !== null
              ? `Báo cáo sự cố (${reportsCount})`
              : "Báo cáo sự cố"}
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-xs font-semibold text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang tải hồ sơ của bạn...
          </div>
        ) : !profile ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm font-bold text-slate-900">
              Bạn chưa đăng nhập tài khoản SoiSàn Cloud.
            </p>
            <Link
              href="/login"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              Đăng nhập ngay
            </Link>
          </div>
        ) : (
          <div key={tab} className="soisan-tab-enter">
          {tab === "info" ? (
          <div className="space-y-6">
            {/* Current Plan Banner */}
            <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center">
              <div className="flex items-center gap-3.5">
                <div
                  className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                    effectivePlanTier === "agency"
                      ? "bg-indigo-100 text-indigo-700"
                      : effectivePlanTier === "pro"
                        ? "bg-amber-100 text-amber-700"
                        : "bg-slate-100 text-slate-600"
                  }`}
                >
                  <Crown className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500">
                      Gói đăng ký hiện tại:
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase ${
                        effectivePlanTier === "agency"
                          ? "bg-indigo-100 text-indigo-800"
                          : effectivePlanTier === "pro"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {planLabel}
                      {effectivePlanTier !== "free" && profile.planExpiresAt
                        ? ` • ${inferPlanCycleInfo(profile.planStartedAt, profile.planExpiresAt).label}`
                        : ""}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {effectivePlanTier === "free"
                      ? `Miễn phí trọn đời • Đối soát ${PLANS.free.monthlyOrderLimit} đơn/lần & bắt đơn giam tiền > 15 ngày.`
                      : profile.planExpiresAt && planEval && planEval.msRemaining !== null
                        ? `Còn ${formatRemainingDurationVn(planEval.msRemaining)} • Hết hạn lúc ${formatExactDateTimeVn(profile.planExpiresAt)}`
                        : "Đang hoạt động không giới hạn đơn & lịch sử Cloud."}
                  </p>
                </div>
              </div>
              <Link
                href="/pricing"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                {effectivePlanTier === "free"
                  ? profile.hasUsedFirstMonthPromo
                    ? "Nâng cấp gói Pro"
                    : `Nâng cấp gói Pro (-${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}%)`
                  : "Xem bảng gói & Gia hạn"}
              </Link>
            </section>

            {/* Main Shop Info Form */}
            <form
              onSubmit={(e) => void handleSaveShopInfo(e)}
              className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
            >
              {/* Avatar Block */}
              <div className="flex flex-col items-start gap-4 border-b border-slate-100 pb-6 sm:flex-row sm:items-center">
                <div className="relative">
                  {avatarUrl && !avatarImgBroken ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarUrl}
                      alt={fullName || profile.fullName}
                      onError={() => setAvatarImgBroken(true)}
                      className="h-20 w-20 rounded-2xl border border-slate-200 object-cover shadow-xs"
                    />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-slate-900 text-2xl font-black text-white shadow-xs">
                      {getInitials(fullName || profile.fullName, profile.email)}
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900">
                      Ảnh đại diện Shop / Tài khoản
                    </h2>
                    <p className="text-xs text-slate-500">
                      Tự động cắt vuông &amp; nén siêu nhẹ (JPG, PNG, WebP) để hiển thị mượt trên thanh tiêu đề.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        setAvatarImgBroken(false);
                        void handleAvatarSelected(e);
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 sm:min-h-0 sm:py-1.5"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {avatarUrl ? "Đổi ảnh đại diện" : "Tải ảnh đại diện"}
                    </button>
                    {avatarUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setAvatarUrl(null);
                          setAvatarImgBroken(false);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 sm:min-h-0 sm:px-3 sm:py-1.5"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa ảnh
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Fields Grid */}
              <div className="grid gap-5 sm:grid-cols-2">
                {/* Shop / Display Name */}
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Tên Shop / Tên hiển thị{" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Store className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="VD: Minh Anh Store Official"
                      className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Registered Gmail (Read-only) */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">
                      Gmail đã đăng ký
                    </label>
                    <div className="flex items-center gap-1">
                      {authMeta.isEmailVerified && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          <ShieldCheck className="h-3 w-3" />
                          Đã xác minh
                        </span>
                      )}
                      {authMeta.providers.includes("google") && (
                        <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                          Google
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      readOnly
                      value={profile.email}
                      className="w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100/80 py-2.5 pl-9 pr-3.5 text-sm text-slate-600"
                    />
                  </div>
                </div>

                {/* Optional Phone */}
                <div className="sm:col-span-2">
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">
                      Số điện thoại / Zalo liên hệ
                    </label>
                    <span className="text-[11px] text-slate-400">
                      Không bắt buộc — có thể bỏ trống bất cứ lúc nào
                    </span>
                  </div>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="VD: 0912345678 (để Admin hỗ trợ nhanh khi bạn báo sự cố)"
                      className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Optional Shopee Link */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">
                      Link gian hàng Shopee
                    </label>
                    <span className="text-[11px] text-slate-400">
                      Tùy chọn
                    </span>
                  </div>
                  <div className="relative">
                    <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-orange-500" />
                    <input
                      type="text"
                      value={shopeeUrl}
                      onChange={(e) => setShopeeUrl(e.target.value)}
                      placeholder="https://shopee.vn/ten_shop_cua_ban"
                      className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  {shopeePreview.ok && shopeePreview.value && (
                    <a
                      href={shopeePreview.value}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-[11px] font-bold text-orange-700 hover:bg-orange-100 sm:min-h-0 sm:px-2.5 sm:py-1"
                    >
                      Mở gian hàng Shopee
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>

                {/* Optional TikTok Shop Link */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">
                      Link gian hàng TikTok Shop
                    </label>
                    <span className="text-[11px] text-slate-400">
                      Tùy chọn
                    </span>
                  </div>
                  <div className="relative">
                    <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-800" />
                    <input
                      type="text"
                      value={tiktokUrl}
                      onChange={(e) => setTiktokUrl(e.target.value)}
                      placeholder="https://www.tiktok.com/@ten_shop_cua_ban"
                      className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  {tiktokPreview.ok && tiktokPreview.value && (
                    <a
                      href={tiktokPreview.value}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 sm:min-h-0 sm:px-2.5 sm:py-1"
                    >
                      Mở gian hàng TikTok Shop
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              {infoError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{infoError}</span>
                </div>
              )}

              {infoSuccess && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{infoSuccess}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="submit"
                  disabled={savingInfo}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingInfo ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {savingInfo ? "Đang lưu..." : "Lưu thay đổi"}
                </button>
              </div>
            </form>
          </div>
        ) : tab === "password" ? (
          <form
            onSubmit={(e) => void handleChangePassword(e)}
            className="mx-auto max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
          >
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {authMeta.hasPassword
                  ? "Đổi mật khẩu tài khoản"
                  : "Tạo mật khẩu đăng nhập riêng"}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {authMeta.hasPassword
                  ? "Nhập mật khẩu hiện tại để xác nhận chính chủ, sau đó đặt mật khẩu mới tối thiểu 6 ký tự."
                  : "Tài khoản này được tạo bằng Đăng nhập nhanh Google và chưa có mật khẩu riêng. Bạn có thể tạo mật khẩu bên dưới để đăng nhập được bằng cả Google lẫn Email & Mật khẩu."}
              </p>
            </div>

            {authMeta.hasPassword && (
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Mật khẩu hiện tại <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPasswords ? "text" : "password"}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Nhập mật khẩu đang dùng"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label="Hiện/ẩn mật khẩu"
                  >
                    {showPasswords ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                Mật khẩu mới <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type={showPasswords ? "text" : "password"}
                  required
                  minLength={6}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  aria-label={showPasswords ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                >
                  {showPasswords ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type={showPasswords ? "text" : "password"}
                  required
                  minLength={6}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại giống mật khẩu mới ở trên"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  aria-label={
                    showPasswords
                      ? "Ẩn mật khẩu xác nhận"
                      : "Hiện mật khẩu xác nhận"
                  }
                >
                  {showPasswords ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {pwError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{pwError}</span>
              </div>
            )}

            {pwSuccess && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>{pwSuccess}</span>
              </div>
            )}

            <div
              className={`flex flex-wrap items-center gap-2 pt-2 ${
                authMeta.hasPassword ? "justify-between" : "justify-end"
              }`}
            >
              {authMeta.hasPassword && (
                <button
                  type="button"
                  disabled={sendingResetLink}
                  onClick={() => void handleSendResetEmailFromProfile()}
                  className="text-xs font-semibold text-indigo-600 hover:underline disabled:opacity-50"
                >
                  {sendingResetLink
                    ? "Đang gửi email khôi phục..."
                    : "Quên mật khẩu hiện tại? Gửi link về Gmail"}
                </button>
              )}
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingPassword ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                {savingPassword
                  ? "Đang cập nhật..."
                  : authMeta.hasPassword
                    ? "Cập nhật mật khẩu"
                    : "Tạo mật khẩu ngay"}
              </button>
            </div>
          </form>
        ) : (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Lịch sử báo cáo sự cố của bạn
                </h2>
                <p className="text-xs text-slate-500">
                  Theo dõi trạng thái xử lý và phản hồi trực tiếp từ Admin SoiSàn.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 self-start rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 sm:min-h-0 sm:self-auto"
              >
                <Plus className="h-3.5 w-3.5" />
                Gửi báo cáo mới
              </button>
            </div>

            {reportsMigrationPending && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                Bảng lưu báo cáo sự cố đang chờ kích hoạt (Migration 006 trên Supabase).
              </div>
            )}

            {reportsLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang tải danh sách báo cáo...
              </div>
            ) : reports.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center">
                <LifeBuoy className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-xs font-bold text-slate-700">
                  Bạn chưa gửi báo cáo sự cố nào
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Nếu gặp lỗi đọc file Excel, sai công thức phí hoặc vấn đề thanh toán, hãy bấm nút gửi báo cáo để Admin hỗ trợ nhanh!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {reports.map((r) => {
                  const catMeta = SUPPORT_CATEGORY_META[r.category];
                  const stMeta = SUPPORT_STATUS_META[r.status];
                  return (
                    <article
                      key={r.id}
                      className="rounded-xl border border-slate-200 p-4 transition hover:border-slate-300"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}
                          >
                            {catMeta.label}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${stMeta.badgeClass}`}
                          >
                            {stMeta.label}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Clock className="h-3 w-3" />
                          {formatExactDateTimeVn(r.createdAt)}
                        </span>
                      </div>

                      <h3 className="mt-2 text-sm font-extrabold text-slate-900">
                        {r.title}
                      </h3>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-600">
                        {r.description}
                      </p>

                      {r.adminReply && (
                        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-800">
                            <MessageSquare className="h-3.5 w-3.5" />
                            Phản hồi từ Admin SoiSàn
                            {r.repliedAt && (
                              <span className="font-normal text-emerald-700">
                                • {formatExactDateTimeVn(r.repliedAt)}
                              </span>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-emerald-950">
                            {r.adminReply}
                          </p>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          )}
          </div>
        )}
      </main>

      <IssueReportModal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        profile={profile}
        currentPath="/profile"
        initialReports={reports}
        onReportSubmitted={(updatedList) => {
          setReports(updatedList);
          setReportsCount(updatedList.length);
          setCachedMyReports(updatedList);
        }}
      />
    </div>
  );
}
