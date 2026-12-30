"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  FileSpreadsheet,
  Package,
  History,
  Plus,
  Upload,
  Trash2,
  Pencil,
  Check,
  X,
  AlertOctagon,
  AlertTriangle,
  TrendingUp,
  CheckCircle2,
  Lock,
  Crown,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { HelpTooltip } from "@/components/HelpTooltip";
import { PaginationBar } from "@/components/PaginationBar";
import { useDataLoadingIndicator } from "@/lib/ui/use-data-loading-indicator";
import { focusVisibleInputWithoutJump } from "@/lib/ui/mobile-inline-edit";
import {
  deleteAuditSession,
  deleteShopSkuCost,
  fetchFreeCappedSessionSummaries,
  getCurrentProfile,
  getShopById,
  listAuditSessions,
  listAuditSessionsByShop,
  listShops,
  listShopSkuCostRows,
  peekCachedFreeCappedSummaries,
  peekCachedProfile,
  peekCachedSessions,
  peekCachedShopById,
  peekCachedShops,
  peekCachedShopSessions,
  peekCachedShopSkuRows,
  updateShop,
  upsertShopSkuCosts,
  type ShopSkuCostRow,
} from "@/lib/db/audit-service";
import {
  computeDashboardUnlockedKpis,
  resolveEntitlementLockState,
  type FreeCappedSessionSliceSummary,
} from "@/lib/db/entitlement-locks";
import { MAX_SHOP_NAME_LENGTH } from "@/lib/db/shop-helpers";
import type {
  AuditSessionRecord,
  ShopRecord,
  UserProfile,
} from "@/lib/db/types";
import type { Platform } from "@/lib/reconcile/types";
import { formatVnd } from "@/lib/reconcile/engine";
import { canAccessPlanFeature, PLANS } from "@/lib/payments/vietqr";
import { SPREADSHEET_FILE_ACCEPT } from "@/lib/files/mobile-file-io";

type ShopTab = "skus" | "history";
const SKU_PAGE_SIZE = 50;
const SHOP_HISTORY_PAGE_SIZE = 10;

export default function ShopDetailPage() {
  const params = useParams<{ shopId: string }>();
  const shopId = params.shopId;

  const cachedShop = peekCachedShopById(shopId);
  const cachedSkus = peekCachedShopSkuRows(shopId);
  const cachedSessions = peekCachedShopSessions(shopId);

  const [profile, setProfile] = useState<UserProfile | null>(() =>
    peekCachedProfile()
  );
  const [allShops, setAllShops] = useState<ShopRecord[]>(
    () => peekCachedShops() ?? []
  );
  const [allSessions, setAllSessions] = useState<AuditSessionRecord[]>(
    () => peekCachedSessions() ?? []
  );
  const [shop, setShop] = useState<ShopRecord | null>(() => cachedShop);
  const [skuRows, setSkuRows] = useState<ShopSkuCostRow[]>(
    () => cachedSkus ?? []
  );
  const [sessions, setSessions] = useState<AuditSessionRecord[]>(
    () => cachedSessions ?? []
  );
  const [cappedSlicesById, setCappedSlicesById] = useState<
    Record<string, FreeCappedSessionSliceSummary>
  >(() => peekCachedFreeCappedSummaries(cachedSessions ?? []));
  const [loading, setLoading] = useState(() => !cachedShop);
  useDataLoadingIndicator(loading);
  const [activeTab, setActiveTab] = useState<ShopTab>("skus");
  const [skuPage, setSkuPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);

  // Add single SKU form
  const [newSkuCode, setNewSkuCode] = useState("");
  const [newProductName, setNewProductName] = useState("");
  const [newCostPrice, setNewCostPrice] = useState("");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Inline shop rename & platform switch state
  const [isEditingShop, setIsEditingShop] = useState(false);
  const [editShopName, setEditShopName] = useState("");
  const [editShopPlatform, setEditShopPlatform] = useState<Platform>("shopee");
  const [savingShopEdit, setSavingShopEdit] = useState(false);
  const [editShopError, setEditShopError] = useState<string | null>(null);

  const loadData = useCallback(
    async (force = false) => {
      if (!peekCachedShopById(shopId)) setLoading(true);
      try {
        const [p, foundShop, costs, shopSessions, shopsList, sessionsList] =
          await Promise.all([
            getCurrentProfile({ forceRefresh: force }),
            getShopById(shopId),
            listShopSkuCostRows(shopId, { forceRefresh: force }),
            listAuditSessionsByShop(shopId, { forceRefresh: force }),
            listShops({ forceRefresh: force }),
            listAuditSessions({ forceRefresh: force }),
          ]);
        setProfile(p);
        setShop(foundShop);
        setSkuRows(costs);
        setSessions(shopSessions);
        setAllShops(shopsList);
        setAllSessions(sessionsList);

        const resolvedLocks = resolveEntitlementLockState({
          profile: p,
          shops: shopsList,
          sessions: sessionsList,
        });
        if (resolvedLocks.limits.maxOrdersPerSession !== null) {
          const unlockedForShop = shopSessions.filter((s) =>
            resolvedLocks.unlockedSessionIds.has(s.id)
          );
          const slices = await fetchFreeCappedSessionSummaries(
            unlockedForShop,
            { forceRefresh: force }
          );
          setCappedSlicesById(slices);
        } else {
          setCappedSlicesById({});
        }
      } finally {
        setLoading(false);
      }
    },
    [shopId]
  );

  const canSaveShopSkus = canAccessPlanFeature(
    profile?.planTier,
    profile?.role,
    "canSaveShopSkuCogs"
  );

  useEffect(() => {
    void loadData();
    const onEntitlementsSynced = () => {
      void loadData(true);
    };
    window.addEventListener("soisan-entitlements-synced", onEntitlementsSynced);
    return () =>
      window.removeEventListener(
        "soisan-entitlements-synced",
        onEntitlementsSynced
      );
  }, [loadData]);

  // Sync profile live when paid plan expires or upgrades mid-session
  useEffect(() => {
    const onUpdated = (event: Event) => {
      const next = (event as CustomEvent<UserProfile | null>).detail ?? null;
      setProfile(next);
    };
    window.addEventListener("soisan-profile-updated", onUpdated);
    return () =>
      window.removeEventListener("soisan-profile-updated", onUpdated);
  }, []);

  useEffect(() => {
    const maxSkuPage = Math.max(1, Math.ceil(skuRows.length / SKU_PAGE_SIZE));
    if (skuPage > maxSkuPage) setSkuPage(maxSkuPage);
  }, [skuRows.length, skuPage]);

  useEffect(() => {
    const maxHistPage = Math.max(
      1,
      Math.ceil(sessions.length / SHOP_HISTORY_PAGE_SIZE)
    );
    if (historyPage > maxHistPage) setHistoryPage(maxHistPage);
  }, [sessions.length, historyPage]);

  const flashNotice = (msg: string) => {
    setActionError(null);
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 2500);
  };

  const handleAddSku = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newSkuCode.trim();
    const cost = Math.max(0, Number(newCostPrice) || 0);
    if (!code) return;

    setActionError(null);
    try {
      await upsertShopSkuCosts(
        shopId,
        { [code]: cost },
        { [code]: newProductName.trim() || code }
      );
      setNewSkuCode("");
      setNewProductName("");
      setNewCostPrice("");
      await loadData(true);
      flashNotice(`Đã lưu giá vốn cho mã ${code}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể lưu giá vốn SKU lúc này."
      );
    }
  };

  const handleInlineCostChange = async (
    skuCode: string,
    productName: string,
    nextCost: number
  ) => {
    if (!canSaveShopSkus) return;
    setActionError(null);
    setSkuRows((prev) =>
      prev.map((r) =>
        r.skuCode === skuCode ? { ...r, costPrice: nextCost } : r
      )
    );
    try {
      await upsertShopSkuCosts(
        shopId,
        { [skuCode]: nextCost },
        { [skuCode]: productName }
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật giá vốn SKU lúc này."
      );
      await loadData(true);
    }
  };

  const handleDeleteSku = async (skuCode: string) => {
    if (!canSaveShopSkus) return;
    setActionError(null);
    try {
      await deleteShopSkuCost(shopId, skuCode);
      setSkuRows((prev) => prev.filter((r) => r.skuCode !== skuCode));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể xóa mã SKU lúc này."
      );
      await loadData(true);
    }
  };

  const handleImportCogsFile = async (file: File) => {
    setActionError(null);
    try {
      const [buffer, { parseSkuCogsFile }] = await Promise.all([
        file.arrayBuffer(),
        import("@/lib/parsers/common"),
      ]);
      const parsed = parseSkuCogsFile(buffer, file.name);
      const count = Object.keys(parsed).length;
      if (count === 0) {
        setActionError(
          `File "${file.name}" không có dòng Mã SKU / Giá vốn hợp lệ nào. Hãy tải file mẫu Excel 2 cột để tham khảo.`
        );
        return;
      }
      await upsertShopSkuCosts(shopId, parsed);
      await loadData(true);
      flashNotice(`Đã import thành công ${count} mã SKU từ file Excel!`);
    } catch (err) {
      setActionError(
        `Không thể import file "${file.name}": ${err instanceof Error ? err.message : "Định dạng không hợp lệ"}`
      );
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    setActionError(null);
    try {
      await deleteAuditSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể xóa phiên đối soát lúc này."
      );
    }
  };

  const handleStartEditShop = () => {
    if (!shop) return;
    setEditShopName(shop.name);
    setEditShopPlatform(shop.platform);
    setEditShopError(null);
    setIsEditingShop(true);
  };

  const handleCancelEditShop = () => {
    setIsEditingShop(false);
    setEditShopError(null);
  };

  const handleSaveEditShop = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!shop) return;
    const trimmed = editShopName.trim();
    if (!trimmed) {
      setEditShopError("Vui lòng nhập tên gian hàng.");
      return;
    }
    if (trimmed === shop.name && editShopPlatform === shop.platform) {
      setIsEditingShop(false);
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
      setShop(updated);
      setSessions((prev) =>
        prev.map((s) =>
          s.shopId === updated.id ? { ...s, shopName: updated.name } : s
        )
      );
      setIsEditingShop(false);
      flashNotice(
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

  const lockState = useMemo(() => {
    const shopsForEval =
      shop && !allShops.some((s) => s.id === shop.id)
        ? [shop, ...allShops]
        : allShops;
    const mergedSessionsMap = new Map<string, AuditSessionRecord>();
    for (const s of allSessions) mergedSessionsMap.set(s.id, s);
    for (const s of sessions) mergedSessionsMap.set(s.id, s);
    return resolveEntitlementLockState({
      profile,
      shops: shopsForEval,
      sessions: Array.from(mergedSessionsMap.values()),
    });
  }, [profile, allShops, allSessions, shop, sessions]);

  const isShopLocked = Boolean(
    shop && (shop.lockedAt || lockState.lockedShopIds.has(shop.id))
  );

  const shopKpis = useMemo(
    () =>
      computeDashboardUnlockedKpis({
        scopedSessions: sessions,
        unlockedSessionIds: lockState.unlockedSessionIds,
        unlockedShopCount: isShopLocked ? 0 : 1,
        lockedShopCount: isShopLocked ? 1 : 0,
        maxOrdersPerSession: lockState.limits.maxOrdersPerSession,
        cappedSlicesById,
      }),
    [
      sessions,
      lockState.unlockedSessionIds,
      lockState.limits.maxOrdersPerSession,
      isShopLocked,
      cappedSlicesById,
    ]
  );

  return (
    <div
      data-soisan-route="/shops/[shopId]"
      className="min-h-screen bg-slate-50 pb-16"
    >
      <AppHeader />
      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 space-y-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            className="group inline-flex items-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-4 py-2 text-xs font-extrabold text-slate-900 shadow-xs transition hover:border-slate-900 hover:bg-slate-900 hover:text-white"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-slate-100 text-slate-800 transition group-hover:-translate-x-0.5 group-hover:bg-white/20 group-hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" />
            </span>
            <span>Quay lại Bảng điều khiển &amp; Danh sách Gian hàng</span>
          </Link>
          {shop && (
            <span className="hidden text-xs font-medium text-slate-400 sm:inline">
              / <strong className="text-slate-700">{shop.name}</strong>
            </span>
          )}
        </div>

        {loading ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-24 rounded-2xl bg-slate-200/70" />
            <div className="grid gap-4 sm:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-slate-200/70" />
              ))}
            </div>
            <div className="h-64 rounded-2xl bg-slate-200/70" />
          </div>
        ) : !shop ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-10 text-center">
            <p className="text-sm font-bold text-rose-800">
              Không tìm thấy gian hàng này.
            </p>
            <Link
              href="/dashboard"
              className="mt-3 inline-block text-xs font-bold text-slate-900 underline"
            >
              Về danh sách gian hàng
            </Link>
          </div>
        ) : isShopLocked ? (
          <div className="mx-auto max-w-2xl rounded-3xl border border-amber-200 bg-white p-6 text-center shadow-xs sm:p-10">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              <Lock className="h-7 w-7" />
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-extrabold text-amber-800">
              <Lock className="h-3 w-3" />
              Gian hàng đang tạm khóa theo hạn mức gói{" "}
              {lockState.limits.effectiveTier.toUpperCase()}
            </span>
            <h1 className="mt-3 text-xl font-extrabold text-slate-900 sm:text-2xl">
              {shop.name} (
              {shop.platform === "shopee" ? "Shopee VN" : "TikTok Shop VN"})
            </h1>
            <p className="mt-1.5 text-xs font-medium text-slate-500">
              {sessions.length} kỳ đối soát đã lưu • Tạo ngày{" "}
              {new Date(shop.createdAt).toLocaleDateString("vi-VN")}
            </p>
            <p className="mx-auto mt-3 max-w-xl text-xs leading-relaxed text-slate-600 sm:text-sm">
              {lockState.limits.effectiveTier === "pro"
                ? `Gói Chủ Shop (Pro) hỗ trợ mở tối đa ${PLANS.pro.maxShops} gian hàng mới nhất. Toàn bộ bảng giá vốn SKU & ${sessions.length} kỳ lịch sử của gian hàng này vẫn đang được bảo toàn nguyên vẹn 100% trên Cloud — nâng cấp gói Agency (${PLANS.agency.maxShops} shop) để mở khóa tức thì.`
                : `Gói Miễn phí (Free) chỉ mở 1 gian hàng mới nhất. Toàn bộ bảng giá vốn SKU & ${sessions.length} kỳ lịch sử của gian hàng "${shop.name}" vẫn đang được bảo toàn nguyên vẹn 100% trên Cloud — gia hạn gói Pro / Agency để mở khóa lại ngay.`}
            </p>
            <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
              <Link
                href="/pricing"
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 sm:text-sm"
              >
                <Crown className="h-4 w-4 text-amber-400" />
                {lockState.limits.effectiveTier === "pro"
                  ? `Nâng cấp gói Agency (${formatVnd(PLANS.agency.priceVnd)}/tháng)`
                  : `Gia hạn / Mở khóa gói Pro (${formatVnd(PLANS.pro.priceVnd)}/tháng)`}
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:text-sm"
              >
                <ArrowLeft className="h-4 w-4" />
                Quay lại Danh sách Gian hàng
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Shop Header */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
              {isEditingShop ? (
                <form
                  onSubmit={(e) => void handleSaveEditShop(e)}
                  className="flex-1 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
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
                      className="basis-full min-w-0 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 focus:border-slate-900 focus:outline-none disabled:opacity-60 sm:basis-auto sm:min-w-[220px] sm:flex-1"
                    />
                    <div
                      className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1"
                      role="radiogroup"
                      aria-label="Chọn sàn thương mại điện tử"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={editShopPlatform === "shopee"}
                        disabled={savingShopEdit}
                        onClick={() => setEditShopPlatform("shopee")}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          editShopPlatform === "shopee"
                            ? "bg-orange-600 text-white shadow-2xs"
                            : "text-slate-600 hover:text-orange-700"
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
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          editShopPlatform === "tiktok"
                            ? "bg-slate-900 text-white shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        TikTok Shop VN
                      </button>
                    </div>
                  </div>
                  {editShopError && (
                    <p className="text-xs font-semibold text-rose-600">
                      {editShopError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={savingShopEdit || !editShopName.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {savingShopEdit ? "Đang lưu..." : "Lưu thay đổi"}
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelEditShop}
                      disabled={savingShopEdit}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Hủy
                    </button>
                  </div>
                </form>
              ) : (
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-bold text-white ${
                        shop.platform === "shopee"
                          ? "bg-orange-600"
                          : "bg-slate-900"
                      }`}
                    >
                      {shop.platform === "shopee" ? "Shopee VN" : "TikTok Shop VN"}
                    </span>
                    <h1 className="text-xl font-extrabold text-slate-900">
                      {shop.name}
                    </h1>
                    <button
                      type="button"
                      onClick={handleStartEditShop}
                      title="Sửa tên gian hàng hoặc chuyển đổi sàn Shopee / TikTok"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                    >
                      <Pencil className="h-3 w-3" />
                      Sửa shop
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Không gian quản lý riêng:{" "}
                    {canSaveShopSkus ? (
                      <>
                        <strong>{skuRows.length}</strong> mã SKU đã cài giá vốn •{" "}
                      </>
                    ) : (
                      <span>Bảng giá vốn SKU Cloud (🔒 Pro) • </span>
                    )}
                    <strong>{shopKpis.unlockedSessionCount}</strong> kỳ mở
                    {shopKpis.lockedSessionCount > 0
                      ? ` (${shopKpis.lockedSessionCount} kỳ đang khóa)`
                      : ""}
                  </p>
                </div>
              )}
              <Link
                href={`/?shopId=${encodeURIComponent(shop.id)}&platform=${shop.platform}`}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Tải file kỳ mới cho shop này
              </Link>
            </div>

            {savedNotice && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{savedNotice}</span>
              </div>
            )}

            {actionError && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700">
                <div className="flex items-center gap-2">
                  <AlertOctagon className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>{actionError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  className="rounded p-0.5 text-rose-500 hover:bg-rose-100"
                  aria-label="Đóng thông báo lỗi"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* 3 Shop KPIs (Strictly unlocked sessions + 50-order Free slice) */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between gap-1.5 text-xs font-semibold text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    DOANH THU ĐÃ ĐỐI SOÁT
                    {shopKpis.hasHiddenOrCappedData && (
                      <HelpTooltip
                        ariaLabel="Giải thích phạm vi thống kê theo gói"
                        title="Phạm vi thống kê theo gói hiện tại"
                        description="Gói hiện tại chỉ tổng hợp số liệu trên các kỳ đang mở khóa và tối đa 50 đơn đầu/kỳ ở gói Free (tạm chưa trừ chi phí Ads toàn kỳ để tránh âm ảo). Gia hạn gói Pro/Agency để mở đủ 100% đơn & toàn bộ các kỳ."
                      />
                    )}
                  </span>
                </div>
                {shopKpis.awaitingCappedSlices ? (
                  <div className="mt-2 h-8 w-36 animate-pulse rounded-lg bg-slate-200/80" />
                ) : (
                  <div className="mt-1.5 text-2xl font-extrabold text-slate-900 tabular-nums">
                    {formatVnd(shopKpis.totalGmv)}
                  </div>
                )}
                <div className="mt-1 text-xs text-slate-500">
                  Qua {shopKpis.unlockedSessionCount} kỳ mở khóa
                  {shopKpis.lockedSessionCount > 0
                    ? ` (ẩn ${shopKpis.lockedSessionCount} kỳ khóa)`
                    : ""}
                  {shopKpis.cappedSessionCount > 0 ? " • 50 đơn đầu/kỳ" : ""}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    LỢI NHUẬN RÒNG THỰC TẾ
                    {shopKpis.cappedSessionCount > 0 && (
                      <HelpTooltip
                        ariaLabel="Giải thích lợi nhuận ròng trên 50 đơn đầu"
                        title="Tạm chưa trừ chi phí Ads toàn kỳ"
                        description="Vì gói Free chỉ mở 50 đơn đầu tiên của mỗi kỳ, hệ thống tạm chưa trừ chi phí Ads của cả kỳ (1.000+ đơn) vào 50 đơn này để tránh báo lỗ ảo."
                      />
                    )}
                  </span>
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                </div>
                {shopKpis.awaitingCappedSlices ? (
                  <div className="mt-2 h-8 w-36 animate-pulse rounded-lg bg-emerald-200/60" />
                ) : (
                  <div
                    className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
                      shopKpis.totalNetProfit >= 0
                        ? "text-emerald-600"
                        : "text-rose-600"
                    }`}
                  >
                    {formatVnd(shopKpis.totalNetProfit)}
                  </div>
                )}
                <div className="mt-1 text-xs text-slate-500">
                  {shopKpis.cappedSessionCount > 0 &&
                  shopKpis.excludedAdSpendTotal > 0
                    ? `50 đơn đầu/kỳ (tạm chưa trừ ${formatVnd(shopKpis.excludedAdSpendTotal)} Ads toàn kỳ)`
                    : "Đã trừ toàn bộ phí sàn, thuế & giá vốn"}
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5 shadow-xs">
                <div className="flex items-center justify-between text-xs font-bold text-rose-700">
                  <span>THẤT THOÁT / CỜ ĐỎ</span>
                  <AlertOctagon className="h-4 w-4 text-rose-600" />
                </div>
                {shopKpis.awaitingCappedSlices ? (
                  <div className="mt-2 h-8 w-32 animate-pulse rounded-lg bg-rose-200/70" />
                ) : (
                  <div className="mt-1.5 text-2xl font-extrabold text-rose-700 tabular-nums">
                    {formatVnd(shopKpis.totalLeak)}
                  </div>
                )}
                <div className="mt-1 text-xs text-rose-600">
                  {shopKpis.cappedSessionCount > 0
                    ? "Thống kê trên 50 đơn đầu/kỳ đang mở khóa"
                    : "Mở từng kỳ ở tab Lịch sử để theo dõi hoàn tiền"}
                </div>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 border-b border-slate-200 pb-px">
              <button
                type="button"
                onClick={() => setActiveTab("skus")}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition ${
                  activeTab === "skus"
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Package className="h-4 w-4" />
                Bảng giá vốn SKU ({skuRows.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition ${
                  activeTab === "history"
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <History className="h-4 w-4" />
                Lịch sử đối soát của shop ({sessions.length})
              </button>
            </div>

            <div key={activeTab} className="soisan-tab-enter">
            {activeTab === "skus" ? (
              <div className="space-y-4">
                {!canSaveShopSkus ? (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
                    <Lock className="mx-auto mb-2 h-8 w-8 text-amber-600" />
                    <h2 className="text-sm font-extrabold text-slate-900">
                      Bảng giá vốn SKU Cloud theo gian hàng đang tạm khóa (Gói Pro / Agency)
                    </h2>
                    <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-slate-600">
                      Ở gói Miễn phí, bạn vẫn nhập giá vốn trực tiếp trên màn hình soi file. Nếu gian hàng{" "}
                      <strong>{shop.name}</strong> đã lưu sẵn bảng giá vốn SKU từ gói trả phí trước đó, toàn bộ dữ liệu vẫn được{" "}
                      <strong>bảo toàn nguyên vẹn 100% trên Cloud</strong> và sẽ tự động khôi phục ngay khi bạn gia hạn gói{" "}
                      <strong>Pro ({formatVnd(PLANS.pro.priceVnd)}/tháng)</strong> hoặc <strong>Agency</strong>.
                    </p>
                    <Link
                      href="/pricing"
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <Crown className="h-3.5 w-3.5 text-amber-400" />
                      Mở khóa Bảng giá vốn SKU Cloud ({formatVnd(PLANS.pro.priceVnd)}/tháng)
                    </Link>
                  </div>
                ) : (
                  <>
                  {/* Add SKU + Import Excel Bar */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Quản lý Bảng giá vốn SKU cố định cho {shop.name}
                      </h2>
                      <p className="text-xs text-slate-500">
                        Nhập 1 lần duy nhất — mọi kỳ đối soát sau của shop này sẽ tự động áp đúng giá vốn này để tính lãi/lỗ thật.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        ref={importInputRef}
                        type="file"
                        accept={SPREADSHEET_FILE_ACCEPT}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleImportCogsFile(f);
                          e.target.value = "";
                        }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void import("@/lib/samples/generator").then((m) =>
                            m.downloadSampleSkuCogsExcel()
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Tải mẫu (.xlsx)
                      </button>
                      <button
                        type="button"
                        onClick={() => importInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Import Excel giá vốn
                      </button>
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => void handleAddSku(e)}
                    className="grid gap-2.5 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      required
                      value={newSkuCode}
                      onChange={(e) => setNewSkuCode(e.target.value)}
                      placeholder="Mã SKU (VD: AO-POLO-DEN-L)"
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-slate-900 focus:outline-none sm:col-span-4"
                    />
                    <input
                      type="text"
                      value={newProductName}
                      onChange={(e) => setNewProductName(e.target.value)}
                      placeholder="Tên sản phẩm (Tùy chọn)"
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none sm:col-span-4"
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      required
                      min={0}
                      step={1000}
                      value={newCostPrice}
                      onChange={(e) => setNewCostPrice(e.target.value)}
                      placeholder="Giá vốn (VNĐ)"
                      className="rounded-xl border border-slate-300 px-3 py-2 text-right text-xs font-semibold tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none sm:col-span-2"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 sm:col-span-2"
                    >
                      <Plus className="h-4 w-4" />
                      Lưu SKU
                    </button>
                  </form>
                </div>

                {/* SKU List */}
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  {skuRows.length === 0 ? (
                    <div className="p-10 text-center text-xs text-slate-500">
                      Chưa có mã SKU nào được lưu riêng cho shop này. Hãy thêm thủ công ở trên hoặc tải 1 file đối soát cho shop này.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                          <tr>
                            <th className="px-4 py-3">Mã SKU</th>
                            <th className="px-4 py-3">Tên sản phẩm</th>
                            <th className="px-4 py-3 text-right">
                              Giá vốn / SP (VNĐ)
                            </th>
                            <th className="px-4 py-3 text-right">Xóa</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {skuRows
                            .slice(
                              (skuPage - 1) * SKU_PAGE_SIZE,
                              skuPage * SKU_PAGE_SIZE
                            )
                            .map((row) => (
                            <tr key={row.skuCode} className="hover:bg-slate-50">
                              <td className="px-4 py-3 font-mono font-bold text-slate-900">
                                {row.skuCode}
                              </td>
                              <td className="px-4 py-3 text-slate-700">
                                {row.productName}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  step={1000}
                                  disabled={!canSaveShopSkus}
                                  value={row.costPrice}
                                  onChange={(e) =>
                                    void handleInlineCostChange(
                                      row.skuCode,
                                      row.productName,
                                      Math.max(0, Number(e.target.value) || 0)
                                    )
                                  }
                                  className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-xs font-bold tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 md:w-36"
                                />
                              </td>
                              <td className="px-4 py-3 text-right">
                                {canSaveShopSkus ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDeleteSku(row.skuCode)
                                    }
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                ) : (
                                  <Lock className="ml-auto h-3.5 w-3.5 text-slate-300" />
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <PaginationBar
                        currentPage={skuPage}
                        totalItems={skuRows.length}
                        pageSize={SKU_PAGE_SIZE}
                        itemUnit="mã SKU"
                        onPageChange={setSkuPage}
                      />
                    </div>
                  )}
                </div>
                  </>
                )}
              </div>
            ) : (
              /* History Tab for this shop */
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                {sessions.length === 0 ? (
                  <div className="p-10 text-center">
                    <p className="text-sm font-bold text-slate-800">
                      Shop {shop.name} chưa có kỳ đối soát nào
                    </p>
                    <Link
                      href={`/?shopId=${encodeURIComponent(shop.id)}&platform=${shop.platform}`}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      Tải file kỳ đầu tiên cho shop này
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-3">File quyết toán</th>
                          <th className="px-4 py-3">Kỳ quyết toán</th>
                          <th className="px-4 py-3 text-right">Số đơn</th>
                          <th className="px-4 py-3 text-right">GMV</th>
                          <th className="px-4 py-3 text-right">Lãi ròng</th>
                          <th className="px-4 py-3 text-right">Cờ đỏ / Lệch</th>
                          <th className="px-4 py-3 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sessions
                          .slice(
                            (historyPage - 1) * SHOP_HISTORY_PAGE_SIZE,
                            historyPage * SHOP_HISTORY_PAGE_SIZE
                          )
                          .map((s) => {
                            const rowLocked =
                              Boolean(s.lockedAt) ||
                              lockState.lockedSessionIds.has(s.id);
                            const rowCapped =
                              !rowLocked &&
                              lockState.limits.maxOrdersPerSession !== null &&
                              s.totalOrders >
                                lockState.limits.maxOrdersPerSession;
                            const slice = rowCapped
                              ? cappedSlicesById[s.id]
                              : undefined;
                            const displayGmv = rowCapped
                              ? (slice?.totalGmv ?? 0)
                              : s.totalGmv;
                            const displayProfit = rowCapped
                              ? (slice?.totalNetProfit ?? 0)
                              : s.totalNetProfit;
                            const displayLeak = rowCapped
                              ? (slice?.potentialLeakAmount ?? 0)
                              : s.potentialLeakAmount;

                            return (
                              <tr
                                key={s.id}
                                className={`hover:bg-slate-50 ${
                                  rowLocked ? "bg-slate-50/60 opacity-85" : ""
                                }`}
                              >
                                <td className="px-4 py-3 font-bold text-slate-900">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span>{s.fileName}</span>
                                    {rowLocked && (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                                        <Lock className="h-2.5 w-2.5" />
                                        Đang khóa
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-slate-600">
                                  {s.periodStart || "N/A"} →{" "}
                                  {s.periodEnd || "N/A"}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums">
                                  {rowLocked ? (
                                    <span className="text-slate-400">
                                      {s.totalOrders.toLocaleString("vi-VN")}
                                    </span>
                                  ) : rowCapped ? (
                                    <span
                                      title={`Gói Free chỉ mở 50 / ${s.totalOrders.toLocaleString("vi-VN")} đơn đầu tiên`}
                                      className="inline-flex items-center justify-end gap-1 font-bold text-amber-800"
                                    >
                                      <span>
                                        {slice?.visibleOrders ?? 50} /{" "}
                                        {s.totalOrders.toLocaleString("vi-VN")}
                                      </span>
                                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                                    </span>
                                  ) : (
                                    s.totalOrders.toLocaleString("vi-VN")
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums">
                                  {rowLocked ? (
                                    <span className="font-bold text-slate-400">
                                      •••
                                    </span>
                                  ) : rowCapped && !slice ? (
                                    <span className="text-slate-400">...</span>
                                  ) : (
                                    formatVnd(displayGmv)
                                  )}
                                </td>
                                <td
                                  className={`px-4 py-3 text-right font-bold tabular-nums ${
                                    rowLocked
                                      ? "text-slate-400"
                                      : displayProfit < 0
                                        ? "text-rose-600"
                                        : "text-emerald-700"
                                  }`}
                                >
                                  {rowLocked
                                    ? "•••"
                                    : rowCapped && !slice
                                      ? "..."
                                      : formatVnd(displayProfit)}
                                </td>
                                <td className="px-4 py-3 text-right font-extrabold tabular-nums text-rose-700">
                                  {rowLocked ? (
                                    <span className="text-slate-400">•••</span>
                                  ) : rowCapped && !slice ? (
                                    <span className="text-slate-400">...</span>
                                  ) : (
                                    formatVnd(displayLeak)
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex items-center gap-2">
                                    {rowLocked ? (
                                      <Link
                                        href="/pricing"
                                        className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                                      >
                                        <Lock className="h-3 w-3" />
                                        Mở khóa
                                      </Link>
                                    ) : (
                                      <Link
                                        href={`/audit/${s.id}`}
                                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                                      >
                                        Mở báo cáo
                                        <ArrowRight className="h-3 w-3" />
                                      </Link>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDeleteSession(s.id)
                                      }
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
                    <PaginationBar
                      currentPage={historyPage}
                      totalItems={sessions.length}
                      pageSize={SHOP_HISTORY_PAGE_SIZE}
                      itemUnit="kỳ đối soát"
                      onPageChange={setHistoryPage}
                    />
                  </div>
                )}
              </div>
            )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
