"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
  TrendingUp,
  CheckCircle2,
  Lock,
  Crown,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { PaginationBar } from "@/components/PaginationBar";
import {
  deleteAuditSession,
  deleteShopSkuCost,
  getCurrentProfile,
  getShopById,
  listAuditSessionsByShop,
  listShopSkuCostRows,
  peekCachedProfile,
  peekCachedShopById,
  peekCachedShopSessions,
  peekCachedShopSkuRows,
  updateShop,
  upsertShopSkuCosts,
  type ShopSkuCostRow,
} from "@/lib/db/audit-service";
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
import { useLocale } from "@/components/LocaleProvider";
import { formatNumber } from "@/lib/i18n/format";

type ShopTab = "skus" | "history";
const SKU_PAGE_SIZE = 50;
const SHOP_HISTORY_PAGE_SIZE = 10;

export default function ShopDetailPage() {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const params = useParams<{ shopId: string }>();
  const shopId = params.shopId;

  const cachedShop = peekCachedShopById(shopId);
  const cachedSkus = peekCachedShopSkuRows(shopId);
  const cachedSessions = peekCachedShopSessions(shopId);

  const [profile, setProfile] = useState<UserProfile | null>(() =>
    peekCachedProfile()
  );
  const [shop, setShop] = useState<ShopRecord | null>(() => cachedShop);
  const [skuRows, setSkuRows] = useState<ShopSkuCostRow[]>(
    () => cachedSkus ?? []
  );
  const [sessions, setSessions] = useState<AuditSessionRecord[]>(
    () => cachedSessions ?? []
  );
  const [loading, setLoading] = useState(() => !cachedShop);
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
        const [p, foundShop, costs, shopSessions] = await Promise.all([
          getCurrentProfile({ forceRefresh: force }),
          getShopById(shopId),
          listShopSkuCostRows(shopId, { forceRefresh: force }),
          listAuditSessionsByShop(shopId, { forceRefresh: force }),
        ]);
        setProfile(p);
        setShop(foundShop);
        setSkuRows(costs);
        setSessions(shopSessions);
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
      flashNotice(
        isEn ? `Saved COGS for SKU ${code}` : `Đã lưu giá vốn cho mã ${code}`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : isEn
            ? "Unable to save SKU COGS right now."
            : "Không thể lưu giá vốn SKU lúc này."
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
          : isEn
            ? "Unable to update SKU COGS right now."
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
        err instanceof Error
          ? err.message
          : isEn
            ? "Unable to delete this SKU right now."
            : "Không thể xóa mã SKU lúc này."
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
          isEn
            ? `File "${file.name}" has no valid SKU / COGS rows. Download the 2-column Excel template for reference.`
            : `File "${file.name}" không có dòng Mã SKU / Giá vốn hợp lệ nào. Hãy tải file mẫu Excel 2 cột để tham khảo.`
        );
        return;
      }
      await upsertShopSkuCosts(shopId, parsed);
      await loadData(true);
      flashNotice(
        isEn
          ? `Successfully imported ${count} SKUs from Excel!`
          : `Đã import thành công ${count} mã SKU từ file Excel!`
      );
    } catch (err) {
      setActionError(
        isEn
          ? `Unable to import "${file.name}": ${err instanceof Error ? err.message : "Invalid format"}`
          : `Không thể import file "${file.name}": ${err instanceof Error ? err.message : "Định dạng không hợp lệ"}`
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
        err instanceof Error
          ? err.message
          : isEn
            ? "Unable to delete reconciliation session right now."
            : "Không thể xóa phiên đối soát lúc này."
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
      setEditShopError(
        isEn ? "Please enter a shop name." : "Vui lòng nhập tên gian hàng."
      );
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
        isEn
          ? `Updated shop "${updated.name}" (${updated.platform === "shopee" ? "Shopee VN" : "TikTok Shop VN"}).`
          : `Đã cập nhật gian hàng "${updated.name}" (${updated.platform === "shopee" ? "Shopee VN" : "TikTok Shop VN"}).`
      );
    } catch (err) {
      setEditShopError(
        err instanceof Error
          ? err.message
          : isEn
            ? "Unable to update shop details."
            : "Không thể cập nhật thông tin gian hàng."
      );
    } finally {
      setSavingShopEdit(false);
    }
  };

  const totalGmv = sessions.reduce((s, r) => s + r.totalGmv, 0);
  const totalProfit = sessions.reduce((s, r) => s + r.totalNetProfit, 0);
  const totalLeak = sessions.reduce((s, r) => s + r.potentialLeakAmount, 0);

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
            prefetch={false}
            className="group inline-flex items-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-4 py-2 text-xs font-extrabold text-slate-900 shadow-xs transition hover:border-slate-900 hover:bg-slate-900 hover:text-white"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-slate-100 text-slate-800 transition group-hover:-translate-x-0.5 group-hover:bg-white/20 group-hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" />
            </span>
            <span>
              {isEn
                ? "Back to Dashboard & Shop List"
                : "Quay lại Bảng điều khiển & Danh sách Gian hàng"}
            </span>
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
              {isEn ? "Shop not found." : "Không tìm thấy gian hàng này."}
            </p>
            <Link
              href="/dashboard"
              prefetch={false}
              className="mt-3 inline-block text-xs font-bold text-slate-900 underline"
            >
              {isEn ? "Back to shop list" : "Về danh sách gian hàng"}
            </Link>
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
                      placeholder={
                        isEn ? "Enter shop name..." : "Nhập tên gian hàng..."
                      }
                      aria-label={isEn ? "Shop name" : "Tên gian hàng"}
                      className="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                    />
                    <div
                      className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1"
                      role="radiogroup"
                      aria-label={
                        isEn
                          ? "Select e-commerce platform"
                          : "Chọn sàn thương mại điện tử"
                      }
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
                      {savingShopEdit
                        ? isEn
                          ? "Saving..."
                          : "Đang lưu..."
                        : isEn
                          ? "Save changes"
                          : "Lưu thay đổi"}
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelEditShop}
                      disabled={savingShopEdit}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      {isEn ? "Cancel" : "Hủy"}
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
                      title={
                        isEn
                          ? "Edit shop name or switch Shopee / TikTok platform"
                          : "Sửa tên gian hàng hoặc chuyển đổi sàn Shopee / TikTok"
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                    >
                      <Pencil className="h-3 w-3" />
                      {isEn ? "Edit shop" : "Sửa shop"}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {isEn ? (
                      <>
                        Dedicated workspace: <strong>{skuRows.length}</strong> saved SKUs •{" "}
                        <strong>{sessions.length}</strong> reconciled sessions
                      </>
                    ) : (
                      <>
                        Không gian quản lý riêng: <strong>{skuRows.length}</strong> mã SKU đã cài giá vốn •{" "}
                        <strong>{sessions.length}</strong> kỳ đã đối soát
                      </>
                    )}
                  </p>
                </div>
              )}
              <Link
                href={`/?shopId=${encodeURIComponent(shop.id)}&platform=${shop.platform}`}
                prefetch={false}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                <FileSpreadsheet className="h-4 w-4" />
                {isEn
                  ? "Upload new period for this shop"
                  : "Tải file kỳ mới cho shop này"}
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
                  aria-label={isEn ? "Dismiss error" : "Đóng thông báo lỗi"}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* 3 Shop KPIs */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="text-xs font-semibold text-slate-500">
                  {isEn ? "AUDITED REVENUE (GMV)" : "DOANH THU ĐÃ ĐỐI SOÁT"}
                </div>
                <div className="mt-1.5 text-2xl font-extrabold text-slate-900 tabular-nums">
                  {formatVnd(totalGmv, locale)}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {isEn
                    ? `Aggregated from ${sessions.length} settlement periods`
                    : `Tổng hợp từ ${sessions.length} kỳ quyết toán`}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>
                    {isEn ? "REAL NET PROFIT" : "LỢI NHUẬN RÒNG THỰC TẾ"}
                  </span>
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                </div>
                <div
                  className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
                    totalProfit >= 0 ? "text-emerald-600" : "text-rose-600"
                  }`}
                >
                  {formatVnd(totalProfit, locale)}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {isEn
                    ? "Net after platform fees, tax & COGS"
                    : "Đã trừ toàn bộ phí sàn, thuế & giá vốn"}
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5 shadow-xs">
                <div className="flex items-center justify-between text-xs font-bold text-rose-700">
                  <span>
                    {isEn ? "DISCREPANCIES / RED FLAGS" : "THẤT THOÁT / CỜ ĐỎ"}
                  </span>
                  <AlertOctagon className="h-4 w-4 text-rose-600" />
                </div>
                <div className="mt-1.5 text-2xl font-extrabold text-rose-700 tabular-nums">
                  {formatVnd(totalLeak, locale)}
                </div>
                <div className="mt-1 text-xs text-rose-600">
                  {isEn
                    ? "Open each session in the History tab to track refunds"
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
                {isEn
                  ? `SKU COGS Table (${skuRows.length})`
                  : `Bảng giá vốn SKU (${skuRows.length})`}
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
                {isEn
                  ? `Shop Reconciliation History (${sessions.length})`
                  : `Lịch sử đối soát của shop (${sessions.length})`}
              </button>
            </div>

            <div key={activeTab} className="soisan-tab-enter">
            {activeTab === "skus" ? (
              <div className="space-y-4">
                {!canSaveShopSkus ? (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
                    <Lock className="mx-auto mb-2 h-8 w-8 text-amber-600" />
                    <h2 className="text-sm font-extrabold text-slate-900">
                      {isEn
                        ? "Save per-shop SKU COGS tables (Pro Feature)"
                        : "Lưu riêng Bảng giá vốn SKU theo từng gian hàng (Tính năng gói Pro)"}
                    </h2>
                    <p className="mx-auto mt-1 max-w-xl text-xs text-slate-600">
                      {isEn ? (
                        <>
                          On the Free plan, you can still enter temporary COGS on the audit screen. Upgrade to{" "}
                          <strong>Pro ({formatVnd(PLANS.pro.priceVnd, locale)}/mo)</strong> to save persistent Cloud COGS tables &amp; bulk-import SKU Excel sheets per shop.
                        </>
                      ) : (
                        <>
                          Ở gói Miễn phí, bạn vẫn nhập giá vốn tạm trên màn hình soi file. Nâng cấp lên{" "}
                          <strong>Pro ({formatVnd(PLANS.pro.priceVnd, locale)}/tháng)</strong> để lưu cố định bảng giá vốn Cloud &amp; import file Excel giá vốn riêng cho từng gian hàng.
                        </>
                      )}
                    </p>
                    <Link
                      href="/pricing"
                      prefetch={false}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <Crown className="h-3.5 w-3.5 text-amber-400" />
                      {isEn
                        ? `Unlock Pro (${formatVnd(PLANS.pro.priceVnd, locale)}/mo)`
                        : `Mở khóa gói Pro (${formatVnd(PLANS.pro.priceVnd, locale)}/tháng)`}
                    </Link>
                  </div>
                ) : (
                  /* Add SKU + Import Excel Bar */
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {isEn
                          ? `Manage Saved SKU COGS Table for ${shop.name}`
                          : `Quản lý Bảng giá vốn SKU cố định cho ${shop.name}`}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {isEn
                          ? "Enter once — every future reconciliation session for this shop will auto-fill these exact unit costs."
                          : "Nhập 1 lần duy nhất — mọi kỳ đối soát sau của shop này sẽ tự động áp đúng giá vốn này để tính lãi/lỗ thật."}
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
                        {isEn ? "Sample (.xlsx)" : "Tải mẫu (.xlsx)"}
                      </button>
                      <button
                        type="button"
                        onClick={() => importInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {isEn ? "Import COGS Excel" : "Import Excel giá vốn"}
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
                      placeholder={
                        isEn
                          ? "SKU code (e.g., AO-POLO-DEN-L)"
                          : "Mã SKU (VD: AO-POLO-DEN-L)"
                      }
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-slate-900 focus:outline-none sm:col-span-4"
                    />
                    <input
                      type="text"
                      value={newProductName}
                      onChange={(e) => setNewProductName(e.target.value)}
                      placeholder={
                        isEn
                          ? "Product name (Optional)"
                          : "Tên sản phẩm (Tùy chọn)"
                      }
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none sm:col-span-4"
                    />
                    <input
                      type="number"
                      required
                      min={0}
                      step={1000}
                      value={newCostPrice}
                      onChange={(e) => setNewCostPrice(e.target.value)}
                      placeholder={isEn ? "Unit COGS (VND)" : "Giá vốn (VNĐ)"}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-right text-xs font-semibold tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none sm:col-span-2"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 sm:col-span-2"
                    >
                      <Plus className="h-4 w-4" />
                      {isEn ? "Save SKU" : "Lưu SKU"}
                    </button>
                  </form>
                </div>
                )}

                {/* SKU List */}
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  {skuRows.length === 0 ? (
                    <div className="p-10 text-center text-xs text-slate-500">
                      {isEn
                        ? "No SKUs saved for this shop yet. Add manually above or run a reconciliation file for this shop."
                        : "Chưa có mã SKU nào được lưu riêng cho shop này. Hãy thêm thủ công ở trên hoặc tải 1 file đối soát cho shop này."}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                          <tr>
                            <th className="px-4 py-3">
                              {isEn ? "SKU Code" : "Mã SKU"}
                            </th>
                            <th className="px-4 py-3">
                              {isEn ? "Product Name" : "Tên sản phẩm"}
                            </th>
                            <th className="px-4 py-3 text-right">
                              {isEn ? "Unit COGS (VND)" : "Giá vốn / SP (VNĐ)"}
                            </th>
                            <th className="px-4 py-3 text-right">
                              {isEn ? "Delete" : "Xóa"}
                            </th>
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
                                  className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-xs font-bold tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                                />
                              </td>
                              <td className="px-4 py-3 text-right">
                                {canSaveShopSkus ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDeleteSku(row.skuCode)
                                    }
                                    aria-label={
                                      isEn
                                        ? `Delete SKU ${row.skuCode}`
                                        : `Xóa SKU ${row.skuCode}`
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
                        itemUnit={isEn ? "SKUs" : "mã SKU"}
                        onPageChange={setSkuPage}
                      />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* History Tab for this shop */
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                {sessions.length === 0 ? (
                  <div className="p-10 text-center">
                    <p className="text-sm font-bold text-slate-800">
                      {isEn
                        ? `Shop ${shop.name} has no reconciliation sessions yet`
                        : `Shop ${shop.name} chưa có kỳ đối soát nào`}
                    </p>
                    <Link
                      href={`/?shopId=${encodeURIComponent(shop.id)}&platform=${shop.platform}`}
                      prefetch={false}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      {isEn
                        ? "Upload first period for this shop"
                        : "Tải file kỳ đầu tiên cho shop này"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-3">
                            {isEn ? "Settlement File" : "File quyết toán"}
                          </th>
                          <th className="px-4 py-3">
                            {isEn ? "Settlement Period" : "Kỳ quyết toán"}
                          </th>
                          <th className="px-4 py-3 text-right">
                            {isEn ? "Orders" : "Số đơn"}
                          </th>
                          <th className="px-4 py-3 text-right">GMV</th>
                          <th className="px-4 py-3 text-right">
                            {isEn ? "Net Profit" : "Lãi ròng"}
                          </th>
                          <th className="px-4 py-3 text-right">
                            {isEn ? "Red Flags / Loss" : "Cờ đỏ / Lệch"}
                          </th>
                          <th className="px-4 py-3 text-right">
                            {isEn ? "Actions" : "Thao tác"}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sessions
                          .slice(
                            (historyPage - 1) * SHOP_HISTORY_PAGE_SIZE,
                            historyPage * SHOP_HISTORY_PAGE_SIZE
                          )
                          .map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-bold text-slate-900">
                              {s.fileName}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {s.periodStart || "N/A"} → {s.periodEnd || "N/A"}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums">
                              {formatNumber(s.totalOrders, locale)}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums">
                              {formatVnd(s.totalGmv, locale)}
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-bold tabular-nums ${
                                s.totalNetProfit < 0
                                  ? "text-rose-600"
                                  : "text-emerald-700"
                              }`}
                            >
                              {formatVnd(s.totalNetProfit, locale)}
                            </td>
                            <td className="px-4 py-3 text-right font-extrabold tabular-nums text-rose-700">
                              {formatVnd(s.potentialLeakAmount, locale)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <Link
                                  href={`/audit/${s.id}`}
                                  prefetch={false}
                                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                                >
                                  {isEn ? "Open report" : "Mở báo cáo"}
                                  <ArrowRight className="h-3 w-3" />
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSession(s.id)}
                                  aria-label={
                                    isEn
                                      ? `Delete session ${s.fileName}`
                                      : `Xóa phiên ${s.fileName}`
                                  }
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
                      totalItems={sessions.length}
                      pageSize={SHOP_HISTORY_PAGE_SIZE}
                      itemUnit={isEn ? "sessions" : "kỳ đối soát"}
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
