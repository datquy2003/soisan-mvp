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
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { PaginationBar } from "@/components/PaginationBar";
import {
  createShop,
  deleteAuditSession,
  deleteShop,
  getCurrentProfile,
  listAuditSessions,
  listShops,
  peekCachedProfile,
  peekCachedSessions,
  peekCachedShops,
  updateAgencyBrandName,
  updateShop,
} from "@/lib/db/audit-service";
import {
  countShopsByPlatform,
  filterShopsByPlatform,
  MAX_SHOP_NAME_LENGTH,
  paginateItems,
  type ShopPlatformFilter,
  SHOPS_PAGE_SIZE,
} from "@/lib/db/shop-helpers";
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

export default function DashboardPage() {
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
    () => cachedShops === null && cachedSessions === null
  );
  const [selectedShopFilter, setSelectedShopFilter] = useState<string>("ALL");
  const [shopPlatformFilter, setShopPlatformFilter] =
    useState<ShopPlatformFilter>("all");
  const [shopsPage, setShopsPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);

  const [newShopName, setNewShopName] = useState("");
  const [newShopPlatform, setNewShopPlatform] = useState<Platform>("shopee");
  const [creatingShop, setCreatingShop] = useState(false);
  const [shopError, setShopError] = useState<string | null>(null);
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
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const refreshData = async (force = false) => {
    if (peekCachedShops() === null && peekCachedSessions() === null) {
      setLoading(true);
    }
    try {
      const [p, s, a] = await Promise.all([
        getCurrentProfile({ forceRefresh: force }),
        listShops({ forceRefresh: force }),
        listAuditSessions({ forceRefresh: force }),
      ]);
      setProfile(p);
      setBrandInput(p?.agencyBrandName ?? "");
      setShops(s);
      setSessions(a);
    } finally {
      setLoading(false);
    }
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

  const tier = profile?.planTier ?? "free";
  const maxShops =
    profile?.role === "superadmin" ? 999 : PLANS[tier].maxShops;
  const canUseAgencyFeatures =
    profile?.role === "superadmin" || tier === "agency";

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
    if (editingShopId === id) {
      setEditingShopId(null);
      setEditShopError(null);
    }
    if (newlyCreatedShop?.id === id) {
      setNewlyCreatedShop(null);
    }
    await deleteShop(id);
    if (selectedShopFilter === id) {
      setSelectedShopFilter("ALL");
    }
    await refreshData(true);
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
    await deleteAuditSession(id);
    setSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBrand(true);
    setBrandSavedMsg(null);
    try {
      await updateAgencyBrandName(brandInput);
      setProfile((prev) =>
        prev ? { ...prev, agencyBrandName: brandInput.trim() } : prev
      );
      setBrandSavedMsg("Đã lưu tên thương hiệu in lên file Excel!");
      setTimeout(() => setBrandSavedMsg(null), 2500);
    } finally {
      setSavingBrand(false);
    }
  };

  useEffect(() => {
    setHistoryPage(1);
  }, [selectedShopFilter]);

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

  const pagedSessions = useMemo(() => {
    const start = (historyPage - 1) * HISTORY_PAGE_SIZE;
    return filteredSessions.slice(start, start + HISTORY_PAGE_SIZE);
  }, [filteredSessions, historyPage]);

  const activeShopObj = useMemo(
    () => shops.find((s) => s.id === selectedShopFilter) ?? null,
    [shops, selectedShopFilter]
  );

  const totalGmvAudited = filteredSessions.reduce((s, r) => s + r.totalGmv, 0);
  const totalLeakCaught = filteredSessions.reduce(
    (s, r) => s + r.potentialLeakAmount,
    0
  );
  const totalProfitAudited = filteredSessions.reduce(
    (s, r) => s + r.totalNetProfit,
    0
  );

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <AppHeader />
      <main className="mx-auto max-w-7xl px-4 pt-7 sm:px-6 space-y-6">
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
              Gói hiện tại: {tier.toUpperCase()}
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

        {/* Aggregate KPIs */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="text-xs font-semibold text-slate-500">
              {activeShopObj
                ? `DOANH THU (${activeShopObj.name.toUpperCase()})`
                : "TỔNG DOANH THU ĐÃ ĐỐI SOÁT"}
            </div>
            <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
              {formatVnd(totalGmvAudited)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Qua {filteredSessions.length} phiên đã lưu ({shops.length} gian hàng)
            </div>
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
          </div>

          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-rose-700">
              <span>TỔNG THẤT THOÁT PHÁT HIỆN</span>
              <AlertOctagon className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-rose-700 tabular-nums">
              {formatVnd(totalLeakCaught)}
            </div>
            <div className="mt-1 text-xs text-rose-600">
              Bấm vào từng phiên bên dưới để cập nhật tiến độ Ticket hoàn tiền
            </div>
          </div>
        </div>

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
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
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
                value={brandInput}
                onChange={(e) => setBrandInput(e.target.value)}
                placeholder="VD: CÔNG TY KẾ TOÁN THUẾ MINH ANH"
                className="flex-1 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingBrand}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingBrand ? "Đang lưu..." : "Lưu thương hiệu"}
              </button>
              {brandSavedMsg && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {brandSavedMsg}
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
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-bold text-slate-700">
              Đang dùng {shops.length} / {maxShops === 999 ? "∞" : maxShops} gian hàng
            </span>
          </div>

          <form
            onSubmit={(e) => void handleCreateShop(e)}
            className="mb-4 flex flex-col gap-2.5 sm:flex-row"
          >
            <input
              ref={shopInputRef}
              type="text"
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
              {tier !== "agency" && profile?.role !== "superadmin" && (
                <Link href="/pricing" className="font-bold underline">
                  Xem bảng giá nâng cấp →
                </Link>
              )}
            </div>
          )}

          {shopUpdatedNotice && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{shopUpdatedNotice}</span>
            </div>
          )}

          {shops.length === 0 ? (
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
                  const isFiltered = selectedShopFilter === shop.id;
                  const isEditing = editingShopId === shop.id;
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
                            type="text"
                            value={editShopName}
                            maxLength={MAX_SHOP_NAME_LENGTH}
                            autoFocus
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
                        isFiltered
                          ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                                shop.platform === "shopee"
                                  ? "bg-orange-600"
                                  : "bg-slate-900"
                              }`}
                            >
                              {shop.platform === "shopee" ? "Shopee" : "TikTok"}
                            </span>
                            <span
                              className="truncate text-xs font-bold text-slate-900"
                              title={shop.name}
                            >
                              {shop.name}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500">
                            {shopSessionCount} kỳ đã đối soát • Tạo ngày{" "}
                            {new Date(shop.createdAt).toLocaleDateString("vi-VN")}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleStartEditShop(shop)}
                            title="Sửa tên hoặc đổi sàn (Shopee / TikTok)"
                            aria-label={`Sửa gian hàng ${shop.name}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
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
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-slate-700" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Lịch sử các kỳ đã đối soát ({filteredSessions.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Chỉ lưu số liệu tổng hợp và danh sách đơn đã chuẩn hóa — không lưu file Excel thô.
                </p>
              </div>
            </div>

            {shops.length > 0 && (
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
                  const active = selectedShopFilter === shop.id;
                  return (
                    <button
                      key={shop.id}
                      type="button"
                      onClick={() => setSelectedShopFilter(shop.id)}
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        active
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {shop.name} ({count})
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
            )}
          </div>

          {loading ? (
            <div className="space-y-3 p-6 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-slate-200/70" />
              ))}
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-bold text-slate-800">
                {activeShopObj
                  ? `Gian hàng "${activeShopObj.name}" chưa có kỳ đối soát nào`
                  : "Chưa có phiên đối soát nào được lưu"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Hãy chạy thử file mẫu hoặc tải file Excel Shopee/TikTok rồi bấm nút{" "}
                <strong>Lưu phiên đối soát</strong>.
              </p>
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
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Sàn / File / Shop</th>
                    <th className="px-4 py-3">Kỳ quyết toán</th>
                    <th className="px-4 py-3 text-right">Số đơn</th>
                    <th className="px-4 py-3 text-right">GMV</th>
                    <th className="px-4 py-3 text-right">Lãi ròng</th>
                    <th className="px-4 py-3 text-right">Cờ đỏ / Lệch</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedSessions.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                              s.platform === "shopee"
                                ? "bg-orange-600"
                                : "bg-slate-900"
                            }`}
                          >
                            {s.platform === "shopee" ? "Shopee" : "TikTok"}
                          </span>
                          <span className="font-bold text-slate-900">
                            {s.fileName}
                          </span>
                        </div>
                        {s.shopName && (
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            Shop: {s.shopName}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div>
                          {s.periodStart || "N/A"} → {s.periodEnd || "N/A"}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Lưu lúc{" "}
                          {new Date(s.createdAt).toLocaleString("vi-VN")}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {s.totalOrders}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {formatVnd(s.totalGmv)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold tabular-nums ${
                          s.totalNetProfit < 0
                            ? "text-rose-600"
                            : "text-emerald-700"
                        }`}
                      >
                        {formatVnd(s.totalNetProfit)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <div className="font-extrabold text-rose-700">
                          {formatVnd(s.potentialLeakAmount)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {s.flaggedOrdersCount} đơn cờ đỏ
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/audit/${s.id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                          >
                            Mở báo cáo
                            <ArrowRight className="h-3 w-3" />
                          </Link>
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
                  ))}
                </tbody>
              </table>
              <PaginationBar
                currentPage={historyPage}
                totalItems={filteredSessions.length}
                pageSize={HISTORY_PAGE_SIZE}
                itemUnit="phiên đối soát"
                onPageChange={setHistoryPage}
              />
            </div>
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
        />
      )}
    </div>
  );
}
