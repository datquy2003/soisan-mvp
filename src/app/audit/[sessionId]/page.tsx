"use client";

import React, {
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  BarChart3,
  AlertOctagon,
  AlertTriangle,
  Crown,
  Lock,
  Package,
  FileSpreadsheet,
  TableProperties,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { RedFlagsTab } from "@/components/RedFlagsTab";
import { SkuTab } from "@/components/SkuTab";
import { TaxExportTab } from "@/components/TaxExportTab";
import { DateFilterBar } from "@/components/DateFilterBar";
import { useDataLoadingIndicator } from "@/lib/ui/use-data-loading-indicator";
import {
  getAuditSessionDetail,
  getCurrentProfile,
  getShopSkuCosts,
  listAuditSessions,
  listShops,
  peekCachedProfile,
  peekCachedSessionDetail,
  peekCachedSessions,
  peekCachedShops,
  updateOrderTicketStatus,
} from "@/lib/db/audit-service";
import { resolveEntitlementLockState } from "@/lib/db/entitlement-locks";
import type {
  AuditSessionRecord,
  SavedOrderRecord,
  ShopRecord,
  TicketStatus,
  UserProfile,
} from "@/lib/db/types";
import {
  filterOrdersByDateRange,
  formatVnd,
  reconcileOrders,
} from "@/lib/reconcile/engine";
import {
  DEFAULT_CLAIM_WINDOW_DAYS,
  type ClaimWindowDays,
} from "@/lib/reconcile/claim-deadline";
import { canAccessPlanFeature, PLANS } from "@/lib/payments/vietqr";
import type {
  DateFilterConfig,
  NormalizedOrder,
  ReconciledOrder,
  UnsettledCrossCheckResult,
} from "@/lib/reconcile/types";

const CashflowTab = dynamic(
  () => import("@/components/CashflowTab").then((m) => m.CashflowTab),
  {
    loading: () => (
      <div className="space-y-4 animate-pulse">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-slate-200/70" />
      </div>
    ),
  }
);

const OrderDetailDrawer = dynamic(() =>
  import("@/components/OrderDetailDrawer").then((m) => m.OrderDetailDrawer)
);

const AccountantLedgerTab = dynamic(
  () =>
    import("@/components/AccountantLedgerTab").then(
      (m) => m.AccountantLedgerTab
    ),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-4 animate-pulse">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-96 rounded-2xl bg-slate-200/70" />
      </div>
    ),
  }
);

type ActiveTab = "cashflow" | "flags" | "skus" | "tax" | "ledger";
type UnsettledMod = typeof import("@/lib/reconcile/unsettled-checker");

const DEFAULT_DATE_FILTER: DateFilterConfig = {
  field: "settlementDate",
  preset: "all",
  fromDate: "",
  toDate: "",
};

function deriveSkuCostsFromSaved(
  orders: SavedOrderRecord[]
): Record<string, number> {
  const derived: Record<string, number> = {};
  for (const o of orders) {
    const hadMissingCogs = o.flags.some((f) => f.code === "MISSING_COGS");
    if (
      o.orderStatus === "completed" &&
      !hadMissingCogs &&
      o.cogs >= 0 &&
      o.quantity > 0
    ) {
      derived[o.skuCode] = Math.round(o.cogs / o.quantity);
    }
  }
  return derived;
}

export default function SavedAuditDetailPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;

  const initialDetail = peekCachedSessionDetail(sessionId);

  const [profile, setProfile] = useState<UserProfile | null>(() =>
    peekCachedProfile()
  );
  const [allShops, setAllShops] = useState<ShopRecord[]>(
    () => peekCachedShops() ?? []
  );
  const [allSessions, setAllSessions] = useState<AuditSessionRecord[]>(
    () => peekCachedSessions() ?? []
  );
  const [session, setSession] = useState<AuditSessionRecord | null>(
    () => initialDetail?.session ?? null
  );
  const [savedOrders, setSavedOrders] = useState<SavedOrderRecord[]>(
    () => initialDetail?.orders ?? []
  );
  const [loading, setLoading] = useState(() => !initialDetail);
  useDataLoadingIndicator(loading);
  const [activeTab, setActiveTab] = useState<ActiveTab>("cashflow");
  const [initialDeadlineFilter, setInitialDeadlineFilter] = useState(false);
  const [claimWindowDays, setClaimWindowDays] = useState<ClaimWindowDays>(
    DEFAULT_CLAIM_WINDOW_DAYS
  );

  // Support deep-links from Dashboard 7-day Claim Deadline banner (?tab=flags&deadline=soon)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const tabParam = sp.get("tab");
    if (
      tabParam === "cashflow" ||
      tabParam === "flags" ||
      tabParam === "skus" ||
      tabParam === "tax" ||
      tabParam === "ledger"
    ) {
      setActiveTab(tabParam);
    }
    if (sp.get("deadline") === "soon") {
      setInitialDeadlineFilter(true);
    }
  }, []);
  const [adSpend, setAdSpend] = useState(
    () => initialDetail?.session.adSpend ?? 0
  );
  const [highFeeThresholdPct, setHighFeeThresholdPct] = useState(30);
  const [skuCosts, setSkuCosts] = useState<Record<string, number>>(() =>
    initialDetail ? deriveSkuCostsFromSaved(initialDetail.orders) : {}
  );

  // v2.0 features inside saved audit sessions
  const [dateFilter, setDateFilter] =
    useState<DateFilterConfig>(DEFAULT_DATE_FILTER);
  const [selectedOrder, setSelectedOrder] = useState<ReconciledOrder | null>(
    null
  );
  const [orderReportBuffer, setOrderReportBuffer] = useState<Uint8Array | null>(
    null
  );
  const [orderReportName, setOrderReportName] = useState<string | null>(null);
  const [orderReportError, setOrderReportError] = useState<string | null>(null);
  const [unsettledMod, setUnsettledMod] = useState<UnsettledMod | null>(null);

  useEffect(() => {
    let active = true;
    const loadSessionAndLocks = async (force = false) => {
      const [detail, p, shopsList, sessionsList] = await Promise.all([
        getAuditSessionDetail(sessionId, { forceRefresh: force }),
        getCurrentProfile({ forceRefresh: force }),
        listShops({ forceRefresh: force }),
        listAuditSessions({ forceRefresh: force }),
      ]);
      if (!active) return;
      setProfile(p);
      setAllShops(shopsList);
      setAllSessions(sessionsList);
      if (detail) {
        const derivedCosts = deriveSkuCostsFromSaved(detail.orders);
        let mergedCosts = derivedCosts;
        const canReadSkuCloud = canAccessPlanFeature(
          p?.planTier,
          p?.role,
          "canSaveShopSkuCogs"
        );
        if (detail.session.shopId && canReadSkuCloud) {
          const shopCosts = await getShopSkuCosts(detail.session.shopId).catch(
            () => ({})
          );
          if (!active) return;
          mergedCosts = { ...shopCosts, ...derivedCosts };
        }
        setSession(detail.session);
        setSavedOrders(detail.orders);
        setAdSpend(detail.session.adSpend);
        setSkuCosts(mergedCosts);
      }
      setLoading(false);
    };
    void loadSessionAndLocks();

    const onEntitlementsSynced = () => {
      void loadSessionAndLocks(true);
    };
    window.addEventListener("soisan-entitlements-synced", onEntitlementsSynced);
    return () => {
      active = false;
      window.removeEventListener(
        "soisan-entitlements-synced",
        onEntitlementsSynced
      );
    };
  }, [sessionId]);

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

  const orderRowIdsByOrderId = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const o of savedOrders) {
      if (!map[o.orderId]) map[o.orderId] = [];
      map[o.orderId].push(o.id);
    }
    return map;
  }, [savedOrders]);

  const ticketStatusByOrderId = useMemo(() => {
    const map: Record<string, TicketStatus> = {};
    for (const o of savedOrders) {
      if (!map[o.orderId] || map[o.orderId] === "open") {
        map[o.orderId] = o.ticketStatus;
      }
    }
    return map;
  }, [savedOrders]);

  const allNormalized = useMemo<NormalizedOrder[]>(() => {
    return savedOrders.map((o) => ({
      orderId: o.orderId,
      skuCode: o.skuCode,
      productName: o.productName,
      quantity: o.quantity,
      orderDate: o.orderDate,
      completedDate: o.completedDate ?? "",
      settlementDate: o.settlementDate,
      orderStatus: o.orderStatus,
      rawStatus: o.rawStatus,
      gmv: o.gmv,
      sellerVoucher: o.sellerVoucher,
      sellerCoinCashback: o.sellerCoinCashback ?? 0,
      returnFee: o.returnFee ?? 0,
      platformSubsidy: o.platformSubsidy ?? 0,
      platformFeeFixed: o.platformFeeFixed,
      platformFeePayment: o.platformFeePayment,
      platformFeeService: o.platformFeeService,
      platformFeeInfra: o.platformFeeInfra,
      affiliateFee: o.affiliateFee,
      shippingDiff: o.shippingDiff,
      taxWithheld: o.taxWithheld,
      netPayout: o.netPayout,
    }));
  }, [savedOrders]);

  const settlementReferenceDate = useMemo(() => {
    let maxDate = "";
    for (const o of allNormalized) {
      const d = o.settlementDate || o.orderDate;
      if (d && d > maxDate) maxDate = d;
    }
    return maxDate || undefined;
  }, [allNormalized]);

  const isDateFiltered =
    dateFilter.preset !== "all" &&
    (dateFilter.preset !== "custom" ||
      Boolean(dateFilter.fromDate || dateFilter.toDate));

  const deferredAdSpend = useDeferredValue(adSpend);
  const deferredHighFeeThresholdPct = useDeferredValue(highFeeThresholdPct);
  const deferredSkuCosts = useDeferredValue(skuCosts);

  const lockState = useMemo(() => {
    const sessionsForEval =
      session && !allSessions.some((s) => s.id === session.id)
        ? [session, ...allSessions]
        : allSessions;
    return resolveEntitlementLockState({
      profile,
      shops: allShops,
      sessions: sessionsForEval,
    });
  }, [profile, allShops, allSessions, session]);

  const isSessionLocked = useMemo(() => {
    if (!session) return false;
    if (session.lockedAt) return true;
    if (lockState.lockedSessionIds.has(session.id)) return true;
    if (session.totalOrders > 0 && savedOrders.length === 0) return true;
    return false;
  }, [session, lockState.lockedSessionIds, savedOrders.length]);

  const isFreeOrderCapped = useMemo(() => {
    if (!session || isSessionLocked) return false;
    return (
      lockState.limits.maxOrdersPerSession !== null &&
      session.totalOrders > lockState.limits.maxOrdersPerSession
    );
  }, [session, isSessionLocked, lockState.limits.maxOrdersPerSession]);

  const effectiveAdSpendForCalc = isFreeOrderCapped ? 0 : deferredAdSpend;

  const filteredNormalized = useMemo(() => {
    if (
      dateFilter.preset === "all" ||
      (dateFilter.preset === "custom" &&
        !dateFilter.fromDate &&
        !dateFilter.toDate)
    ) {
      return allNormalized;
    }
    return filterOrdersByDateRange(allNormalized, dateFilter);
  }, [allNormalized, dateFilter]);

  const result = useMemo(() => {
    if (!session) return null;
    return reconcileOrders(filteredNormalized, {
      platform: session.platform,
      adSpend: effectiveAdSpendForCalc,
      highFeeRatioThreshold: deferredHighFeeThresholdPct / 100,
      skuCosts: deferredSkuCosts,
      guestRowLimit: null,
      dateField: dateFilter.field,
    });
  }, [
    session,
    filteredNormalized,
    dateFilter.field,
    effectiveAdSpendForCalc,
    deferredHighFeeThresholdPct,
    deferredSkuCosts,
  ]);

  const unsettledResult = useMemo<UnsettledCrossCheckResult | null>(() => {
    if (
      !session ||
      !orderReportBuffer ||
      !orderReportName ||
      !unsettledMod ||
      allNormalized.length === 0
    ) {
      return null;
    }
    try {
      const settledIds = new Set(allNormalized.map((o) => o.orderId));
      return unsettledMod.analyzeUnsettledOrders({
        orderReportData: orderReportBuffer,
        fileName: orderReportName,
        settledOrderIds: settledIds,
        platform: session.platform,
        referenceDateIso: settlementReferenceDate,
      });
    } catch {
      return null;
    }
  }, [
    session,
    orderReportBuffer,
    orderReportName,
    unsettledMod,
    allNormalized,
    settlementReferenceDate,
  ]);

  const handleAttachOrderReport = async (file: File | null) => {
    if (!file) {
      setOrderReportBuffer(null);
      setOrderReportName(null);
      setOrderReportError(null);
      return;
    }
    try {
      const [buf, checkerMod] = await Promise.all([
        file.arrayBuffer(),
        unsettledMod
          ? Promise.resolve(unsettledMod)
          : import("@/lib/reconcile/unsettled-checker"),
      ]);
      const bytes = new Uint8Array(buf);
      checkerMod.analyzeUnsettledOrders({
        orderReportData: bytes,
        fileName: file.name,
        settledOrderIds: new Set(allNormalized.map((o) => o.orderId)),
        platform: session?.platform ?? "shopee",
        referenceDateIso: settlementReferenceDate,
      });
      setUnsettledMod(checkerMod);
      setOrderReportBuffer(bytes);
      setOrderReportName(file.name);
      setOrderReportError(null);
    } catch (err) {
      setOrderReportError(
        `Không thể đọc File Đơn hàng "${file.name}": ${err instanceof Error ? err.message : "Định dạng không hợp lệ"}`
      );
    }
  };

  const handleUpdateTicketStatus = async (
    orderId: string,
    status: TicketStatus
  ) => {
    const rowIds = orderRowIdsByOrderId[orderId];
    if (!rowIds || rowIds.length === 0 || !session) return;

    const rowIdSet = new Set(rowIds);
    const prevOrders = savedOrders;
    setSavedOrders((prev) =>
      prev.map((o) => (rowIdSet.has(o.id) ? { ...o, ticketStatus: status } : o))
    );
    try {
      await Promise.all(
        rowIds.map((rowId) => updateOrderTicketStatus(session.id, rowId, status))
      );
    } catch {
      setSavedOrders(prevOrders);
    }
  };

  const handleUpdateSkuCost = (skuCode: string, cost: number | null) => {
    setSkuCosts((prev) => {
      const next = { ...prev };
      if (cost === null) delete next[skuCode];
      else next[skuCode] = cost;
      return next;
    });
  };

  const flagsBadge = result
    ? result.summary.flaggedOrdersCount +
      (unsettledResult?.overdueHeldCount ?? 0)
    : 0;

  return (
    <div
      data-soisan-route="/audit/[sessionId]"
      className="min-h-screen bg-slate-50 pb-16"
    >
      <AppHeader />
      <main className="mx-auto max-w-7xl px-4 pt-4 sm:px-6">
        {loading ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-12 rounded-xl bg-slate-200/70" />
            <div className="h-10 rounded-xl bg-slate-200/70" />
            <div className="h-80 rounded-2xl bg-slate-200/70" />
          </div>
        ) : !session || !result ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-10 text-center">
            <p className="text-sm font-bold text-rose-800">
              Không tìm thấy phiên đối soát này.
            </p>
            <Link
              href="/dashboard"
              className="mt-3 inline-block text-xs font-bold text-slate-900 underline"
            >
              Về bảng điều khiển
            </Link>
          </div>
        ) : isSessionLocked ? (
          <div className="mx-auto max-w-2xl rounded-3xl border border-amber-200 bg-white p-6 text-center shadow-xs sm:p-10">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              <Lock className="h-7 w-7" />
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-extrabold text-amber-800">
              <Lock className="h-3 w-3" />
              Kỳ đối soát đang tạm khóa theo hạn mức gói{" "}
              {lockState.limits.effectiveTier.toUpperCase()}
            </span>
            <h1 className="mt-3 text-xl font-extrabold text-slate-900 sm:text-2xl">
              {session.fileName}
            </h1>
            <p className="mt-1.5 text-xs font-medium text-slate-500">
              {session.shopName ? `Gian hàng: ${session.shopName} • ` : ""}
              Kỳ {session.periodStart || "N/A"} → {session.periodEnd || "N/A"} •{" "}
              <strong>{session.totalOrders.toLocaleString("vi-VN")} đơn</strong>
            </p>
            <p className="mx-auto mt-3 max-w-xl text-xs leading-relaxed text-slate-600 sm:text-sm">
              {lockState.limits.effectiveTier === "pro"
                ? `Gói Chủ Shop (Pro) hiện mở tối đa ${PLANS.pro.maxShops} gian hàng mới nhất. Kỳ đối soát này thuộc gian hàng cũ đang tạm khóa — toàn bộ ${session.totalOrders.toLocaleString("vi-VN")} đơn hàng & tiến độ Ticket vẫn được bảo toàn nguyên vẹn 100% trên Cloud.`
                : `Gói Miễn phí (Free) chỉ mở 1 gian hàng mới nhất và tối đa 2 kỳ đối soát mới nhất của gian hàng đó. Toàn bộ ${session.totalOrders.toLocaleString("vi-VN")} đơn hàng gốc & tiến độ Ticket của kỳ này vẫn được bảo toàn 100% trên Cloud — không mất bất kỳ dữ liệu nào.`}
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
                Quay lại Lịch sử &amp; Gian hàng
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Unified Single-Row Session Toolbar */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-2xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Link
                  href="/dashboard"
                  className="group inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:border-slate-900 hover:bg-slate-900 hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5 transition group-hover:-translate-x-0.5" />
                  <span>Lịch sử</span>
                </Link>

                <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" />

                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                    session.platform === "shopee"
                      ? "border-orange-200 bg-orange-50 text-orange-700"
                      : "border-slate-200 bg-slate-100 text-slate-800"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      session.platform === "shopee"
                        ? "bg-orange-500"
                        : "bg-slate-900"
                    }`}
                  />
                  {session.platform === "shopee" ? "Shopee" : "TikTok Shop"}
                </span>

                <span
                  title={session.fileName}
                  className="max-w-[220px] truncate font-bold text-slate-900 sm:max-w-[300px]"
                >
                  {session.fileName}
                </span>

                {session.shopName && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-600">
                      <strong>{session.shopName}</strong>
                    </span>
                  </>
                )}
                <span className="hidden text-slate-300 sm:inline">•</span>
                <span className="text-[11px] text-slate-500">
                  {result.summary.periodStart || "N/A"} →{" "}
                  {result.summary.periodEnd || "N/A"}
                </span>
              </div>
              <span className="text-[11px] text-slate-400">
                Lưu lúc {new Date(session.createdAt).toLocaleString("vi-VN")}
              </span>
            </div>

            {isFreeOrderCapped && (
              <div
                role="alert"
                className="mb-3 flex flex-col justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-2xs sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-slate-900">
                      Đang hiển thị {savedOrders.length.toLocaleString("vi-VN")} /{" "}
                      {session.totalOrders.toLocaleString("vi-VN")} đơn đầu tiên
                      theo hạn mức gói Miễn phí (Free)
                    </p>
                    <p className="leading-relaxed text-amber-900">
                      Còn{" "}
                      <strong>
                        {Math.max(
                          0,
                          session.totalOrders - savedOrders.length
                        ).toLocaleString("vi-VN")}{" "}
                        đơn
                      </strong>{" "}
                      trong kỳ này đang tạm khóa (dữ liệu gốc vẫn được bảo toàn
                      100% trên Cloud).
                      {session.adSpend > 0
                        ? ` Hệ thống tạm chưa trừ chi phí Ads toàn kỳ (${formatVnd(session.adSpend)}) vào 50 đơn này để tránh báo lỗ ảo.`
                        : ""}{" "}
                      Gia hạn gói Pro / Agency để mở khóa đủ{" "}
                      {session.totalOrders.toLocaleString("vi-VN")} đơn, tính đủ
                      Ads &amp; xuất Excel 4 Sheet.
                    </p>
                  </div>
                </div>
                <Link
                  href="/pricing"
                  className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 sm:min-h-0"
                >
                  <Crown className="h-3.5 w-3.5 text-amber-400" />
                  Mở khóa đủ {session.totalOrders.toLocaleString("vi-VN")} đơn
                </Link>
              </div>
            )}

            <DateFilterBar
              filter={dateFilter}
              onChange={setDateFilter}
              filteredCount={result.summary.totalOrders}
              totalCount={allNormalized.length}
            />

            {/* Clean 5-Tab Nav (Synced with Home Reconciliation) */}
            <div className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200">
              {(() => {
                const losingSkuCount = result.skuSummaries.filter(
                  (s) => s.isLosingMoney
                ).length;
                const missingCogsCount = result.summary.missingCogsSkuCount;
                return [
                  {
                    id: "cashflow" as const,
                    label: "1. Tổng quan",
                    icon: BarChart3,
                  },
                  {
                    id: "skus" as const,
                    label: "2. Giá vốn SKU",
                    icon: Package,
                    extraBadges: [
                      ...(missingCogsCount > 0
                        ? [
                            {
                              text: `${missingCogsCount} thiếu`,
                              tone: "amber" as const,
                              title: `${missingCogsCount} SKU chưa nhập giá vốn`,
                            },
                          ]
                        : []),
                      ...(losingSkuCount > 0
                        ? [
                            {
                              text: `${losingSkuCount} lỗ`,
                              tone: "rose" as const,
                              title: `${losingSkuCount} SKU đang bán lỗ`,
                            },
                          ]
                        : []),
                    ],
                  },
                  {
                    id: "flags" as const,
                    label: "3. Cờ Đỏ & Ticket",
                    icon: AlertOctagon,
                    badge: flagsBadge,
                  },
                  {
                    id: "ledger" as const,
                    label: "4. Sổ chi tiết đơn",
                    icon: TableProperties,
                    badge: result.summary.payoutMismatchCount,
                  },
                  {
                    id: "tax" as const,
                    label: "5. Thuế & Xuất Excel",
                    icon: FileSpreadsheet,
                  },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-bold transition ${
                        active
                          ? "border-slate-900 text-slate-900"
                          : "border-transparent text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{tab.label}</span>
                      {"extraBadges" in tab &&
                        tab.extraBadges &&
                        tab.extraBadges.map((b) => (
                          <span
                            key={b.text}
                            title={b.title}
                            className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${
                              b.tone === "rose"
                                ? "bg-rose-100 text-rose-700"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {b.text}
                          </span>
                        ))}
                      {typeof tab.badge === "number" && tab.badge > 0 && (
                        <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[11px] font-extrabold text-rose-700">
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                });
              })()}
            </div>

            <div key={activeTab} className="soisan-tab-enter">
              {activeTab === "cashflow" && (
                <CashflowTab
                  summary={result.summary}
                  reportTitle={
                    session.shopName
                      ? `${session.shopName} — ${session.fileName}`
                      : session.fileName
                  }
                  skuSummaries={result.skuSummaries}
                  dailyTrends={result.dailyTrends}
                  adjustmentOrders={result.adjustmentOrders}
                  dateField={dateFilter.field}
                  isDateFiltered={isDateFiltered}
                  unsettledResult={unsettledResult}
                  orderReportError={orderReportError}
                  onDismissOrderReportError={() => setOrderReportError(null)}
                  onAttachOrderReport={(f) => void handleAttachOrderReport(f)}
                  onSelectOrder={setSelectedOrder}
                  adSpend={isFreeOrderCapped ? 0 : adSpend}
                  onChangeAdSpend={setAdSpend}
                  adSpendDisabled={isFreeOrderCapped}
                  adSpendLockedReason={
                    isFreeOrderCapped
                      ? session.adSpend > 0
                        ? `Tạm khóa trừ chi phí Ads toàn kỳ (${formatVnd(session.adSpend)}) khi chỉ hiển thị ${savedOrders.length}/${session.totalOrders.toLocaleString("vi-VN")} đơn đầu của gói Free để tránh âm lợi nhuận ảo. Nâng cấp Pro/Agency để tính đủ Ads trên toàn kỳ.`
                        : `Gói Free đang hiển thị ${savedOrders.length}/${session.totalOrders.toLocaleString("vi-VN")} đơn đầu tiên — nâng cấp Pro/Agency để phân bổ chi phí Ads trên toàn kỳ.`
                      : null
                  }
                  highFeeThresholdPct={highFeeThresholdPct}
                  onChangeHighFeeThresholdPct={setHighFeeThresholdPct}
                  onJumpToFlags={() => setActiveTab("flags")}
                  onJumpToSkus={() => setActiveTab("skus")}
                />
              )}
              {activeTab === "flags" && (
                <RedFlagsTab
                  platform={session.platform}
                  flaggedOrders={result.flaggedOrders}
                  adjustmentOrders={result.adjustmentOrders}
                  unsettledResult={unsettledResult}
                  onSelectOrder={setSelectedOrder}
                  ticketStatusByOrderId={ticketStatusByOrderId}
                  canTrackTicketStatus={canAccessPlanFeature(
                    profile?.planTier,
                    profile?.role,
                    "canTrackTicketStatus"
                  )}
                  canUseExtendedClaimWindow={canAccessPlanFeature(
                    profile?.planTier,
                    profile?.role,
                    "canUseExtendedClaimWindow"
                  )}
                  canExportClaimExcel={canAccessPlanFeature(
                    profile?.planTier,
                    profile?.role,
                    "canExportAccountantExcel"
                  )}
                  onUpdateTicketStatus={(orderId, status) =>
                    void handleUpdateTicketStatus(orderId, status)
                  }
                  initialDeadlineFilter={initialDeadlineFilter}
                  claimWindowDays={
                    canAccessPlanFeature(
                      profile?.planTier,
                      profile?.role,
                      "canUseExtendedClaimWindow"
                    )
                      ? claimWindowDays
                      : DEFAULT_CLAIM_WINDOW_DAYS
                  }
                  onChangeClaimWindowDays={setClaimWindowDays}
                  missingCogsSkuCount={result.summary.missingCogsSkuCount}
                  onJumpToSkus={() => setActiveTab("skus")}
                />
              )}
              {activeTab === "skus" && (
                <SkuTab
                  skuSummaries={result.skuSummaries}
                  skuCosts={skuCosts}
                  onUpdateSkuCost={handleUpdateSkuCost}
                  onBulkMergeSkuCosts={setSkuCosts}
                />
              )}
              {activeTab === "tax" && (
                <TaxExportTab
                  result={result}
                  canExportExcel={canAccessPlanFeature(
                    profile?.planTier,
                    profile?.role,
                    "canExportAccountantExcel"
                  )}
                  canWhiteLabel={canAccessPlanFeature(
                    profile?.planTier,
                    profile?.role,
                    "canWhiteLabelExport"
                  )}
                  whiteLabelBrand={
                    canAccessPlanFeature(
                      profile?.planTier,
                      profile?.role,
                      "canWhiteLabelExport"
                    )
                      ? profile?.agencyBrandName
                      : undefined
                  }
                  onSelectOrder={setSelectedOrder}
                />
              )}
              {activeTab === "ledger" && (
                <AccountantLedgerTab
                  platform={session.platform}
                  orders={result.orders}
                  adSpend={result.summary.adSpend}
                  canExportExcel={canAccessPlanFeature(
                    profile?.planTier,
                    profile?.role,
                    "canExportAccountantExcel"
                  )}
                  whiteLabelBrand={
                    canAccessPlanFeature(
                      profile?.planTier,
                      profile?.role,
                      "canWhiteLabelExport"
                    )
                      ? profile?.agencyBrandName
                      : undefined
                  }
                  onSelectOrder={setSelectedOrder}
                />
              )}
            </div>
          </>
        )}
      </main>

      {session && selectedOrder && (
        <OrderDetailDrawer
          order={selectedOrder}
          platform={session.platform}
          ticketStatus={ticketStatusByOrderId[selectedOrder.orderId] ?? "open"}
          claimWindowDays={
            canAccessPlanFeature(
              profile?.planTier,
              profile?.role,
              "canUseExtendedClaimWindow"
            )
              ? claimWindowDays
              : DEFAULT_CLAIM_WINDOW_DAYS
          }
          onClose={() => setSelectedOrder(null)}
        />
      )}
    </div>
  );
}
