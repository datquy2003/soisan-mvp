"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Store,
  Plus,
  Trash2,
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
  ArrowDown,
  Sparkles,
  X,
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
} from "@/lib/db/audit-service";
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
  const [historyPage, setHistoryPage] = useState(1);

  const [newShopName, setNewShopName] = useState("");
  const [newShopPlatform, setNewShopPlatform] = useState<Platform>("shopee");
  const [creatingShop, setCreatingShop] = useState(false);
  const [shopError, setShopError] = useState<string | null>(null);
  const [newlyCreatedShop, setNewlyCreatedShop] = useState<ShopRecord | null>(
    null
  );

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

  // Scroll shop creation card into center view & auto-focus text input when Spotlight is active
  useEffect(() => {
    if (!spotlightCreateShop) return;
    const timer = window.setTimeout(() => {
      shopSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      window.setTimeout(() => {
        shopInputRef.current?.focus({ preventScroll: true });
      }, 320);
    }, 120);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSpotlightCreateShop(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [spotlightCreateShop, loading]);

  const tier = profile?.planTier ?? "free";
  const maxShops =
    profile?.role === "superadmin" ? 999 : PLANS[tier].maxShops;
  const canUseAgencyFeatures =
    profile?.role === "superadmin" || tier === "agency";

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setShopError(null);
    setCreatingShop(true);
    try {
      const created = await createShop(newShopName, newShopPlatform);
      setNewShopName("");
      setSpotlightCreateShop(false);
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

  const handleDeleteShop = async (id: string) => {
    await deleteShop(id);
    if (selectedShopFilter === id) {
      setSelectedShopFilter("ALL");
    }
    await refreshData(true);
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

        {/* Spotlight Backdrop Overlay when arriving from "+ Tạo gian hàng đầu tiên" */}
        {spotlightCreateShop && (
          <div
            onClick={() => setSpotlightCreateShop(false)}
            className="fixed inset-0 z-30 bg-slate-900/45 backdrop-blur-[1.5px] transition-opacity"
            aria-hidden="true"
          />
        )}

        {/* Shop Management */}
        <section
          ref={shopSectionRef}
          id="shops-section"
          className={`rounded-2xl bg-white p-5 transition-all duration-300 ${
            spotlightCreateShop
              ? "relative z-40 border-2 border-indigo-500 ring-4 ring-indigo-400/50 shadow-2xl"
              : "border border-slate-200 shadow-xs"
          }`}
        >
          {spotlightCreateShop && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm">
              <div className="flex items-center gap-2">
                <ArrowDown className="h-4 w-4 shrink-0 animate-bounce text-amber-300" />
                <span>
                  Nhập tên Gian hàng của bạn vào ô bên dưới → Chọn sàn Shopee / TikTok → Bấm{" "}
                  <strong className="underline">+ Thêm gian hàng</strong>!
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSpotlightCreateShop(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
              >
                <X className="h-3.5 w-3.5" />
                Đóng gợi ý
              </button>
            </div>
          )}

          <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  spotlightCreateShop
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                <Store className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  Gian hàng của bạn (Shopee &amp; TikTok Shop)
                </h2>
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
              onChange={(e) => setNewShopName(e.target.value)}
              placeholder="Tên gian hàng (VD: LocalBrand Fashion Shopee)"
              className={`flex-1 rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:outline-none transition ${
                spotlightCreateShop
                  ? "border-2 border-indigo-500 bg-indigo-50/30 ring-4 ring-indigo-100 placeholder:text-indigo-400"
                  : "border border-slate-300 focus:border-slate-900"
              }`}
            />
            <select
              value={newShopPlatform}
              onChange={(e) => setNewShopPlatform(e.target.value as Platform)}
              className={`rounded-xl bg-white px-3 py-2.5 text-xs font-bold text-slate-800 ${
                spotlightCreateShop
                  ? "border-2 border-indigo-300 focus:border-indigo-600"
                  : "border border-slate-300"
              }`}
            >
              <option value="shopee">Shopee VN</option>
              <option value="tiktok">TikTok Shop VN</option>
            </select>
            <button
              type="submit"
              disabled={creatingShop || !newShopName.trim()}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white transition disabled:opacity-50 ${
                spotlightCreateShop
                  ? "bg-indigo-600 shadow-md hover:bg-indigo-700"
                  : "bg-slate-900 hover:bg-slate-800"
              }`}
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
              <Link href="/pricing" className="font-bold underline">
                Xem bảng giá nâng cấp →
              </Link>
            </div>
          )}

          {shops.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
              Chưa có gian hàng nào. Thêm gian hàng đầu tiên để đồng bộ bảng giá vốn SKU riêng biệt.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {shops.map((shop) => {
                const shopSessionCount = sessions.filter(
                  (s) => s.shopId === shop.id
                ).length;
                const isFiltered = selectedShopFilter === shop.id;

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
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                              shop.platform === "shopee"
                                ? "bg-orange-600"
                                : "bg-slate-900"
                            }`}
                          >
                            {shop.platform === "shopee" ? "Shopee" : "TikTok"}
                          </span>
                          <span className="text-xs font-bold text-slate-900">
                            {shop.name}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {shopSessionCount} kỳ đã đối soát • Tạo ngày{" "}
                          {new Date(shop.createdAt).toLocaleDateString("vi-VN")}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteShop(shop.id)}
                        title="Xóa gian hàng"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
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
                  const count = sessions.filter(
                    (s) => s.shopId === shop.id
                  ).length;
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
                {sessions.some((s) => !s.shopId) && (
                  <button
                    type="button"
                    onClick={() => setSelectedShopFilter("UNASSIGNED")}
                    className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                      selectedShopFilter === "UNASSIGNED"
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    Chưa gắn shop ({sessions.filter((s) => !s.shopId).length})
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
