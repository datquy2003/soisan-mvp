"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  BarChart3,
  AlertOctagon,
  Package,
  FileSpreadsheet,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { CashflowTab } from "@/components/CashflowTab";
import { RedFlagsTab } from "@/components/RedFlagsTab";
import { SkuTab } from "@/components/SkuTab";
import { TaxExportTab } from "@/components/TaxExportTab";
import { DateFilterBar } from "@/components/DateFilterBar";
import { OrderDetailDrawer } from "@/components/OrderDetailDrawer";
import {
  getAuditSessionDetail,
  getCurrentProfile,
  updateOrderTicketStatus,
} from "@/lib/db/audit-service";
import type {
  AuditSessionRecord,
  SavedOrderRecord,
  TicketStatus,
  UserProfile,
} from "@/lib/db/types";
import {
  filterOrdersByDateRange,
  reconcileOrders,
} from "@/lib/reconcile/engine";
import { analyzeUnsettledOrders } from "@/lib/reconcile/unsettled-checker";
import { canAccessPlanFeature } from "@/lib/payments/vietqr";
import type {
  DateFilterConfig,
  NormalizedOrder,
  ReconciledOrder,
} from "@/lib/reconcile/types";

type ActiveTab = "cashflow" | "flags" | "skus" | "tax";

const DEFAULT_DATE_FILTER: DateFilterConfig = {
  field: "settlementDate",
  preset: "all",
  fromDate: "",
  toDate: "",
};

export default function SavedAuditDetailPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [session, setSession] = useState<AuditSessionRecord | null>(null);
  const [savedOrders, setSavedOrders] = useState<SavedOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>("flags");
  const [adSpend, setAdSpend] = useState(0);
  const [highFeeThresholdPct, setHighFeeThresholdPct] = useState(30);
  const [skuCosts, setSkuCosts] = useState<Record<string, number>>({});

  // v2.0 features inside saved audit sessions too!
  const [dateFilter, setDateFilter] =
    useState<DateFilterConfig>(DEFAULT_DATE_FILTER);
  const [selectedOrder, setSelectedOrder] = useState<ReconciledOrder | null>(
    null
  );
  const [orderReportBuffer, setOrderReportBuffer] = useState<Uint8Array | null>(
    null
  );
  const [orderReportName, setOrderReportName] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      getAuditSessionDetail(sessionId),
      getCurrentProfile(),
    ]).then(([detail, p]) => {
      if (!active) return;
      setProfile(p);
      if (detail) {
        setSession(detail.session);
        setSavedOrders(detail.orders);
        setAdSpend(detail.session.adSpend);
        const derivedCosts: Record<string, number> = {};
        for (const o of detail.orders) {
          if (o.orderStatus === "completed" && o.cogs > 0 && o.quantity > 0) {
            derivedCosts[o.skuCode] = Math.round(o.cogs / o.quantity);
          }
        }
        setSkuCosts(derivedCosts);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [sessionId]);

  const orderRowIdByOrderId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const o of savedOrders) {
      map[o.orderId] = o.id;
    }
    return map;
  }, [savedOrders]);

  const ticketStatusByOrderId = useMemo(() => {
    const map: Record<string, TicketStatus> = {};
    for (const o of savedOrders) {
      map[o.orderId] = o.ticketStatus;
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
      settlementDate: o.settlementDate,
      orderStatus: o.orderStatus,
      rawStatus: o.rawStatus,
      gmv: o.gmv,
      sellerVoucher: o.sellerVoucher,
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

  const result = useMemo(() => {
    if (!session) return null;
    const filtered = filterOrdersByDateRange(allNormalized, dateFilter);
    return reconcileOrders(filtered, {
      platform: session.platform,
      adSpend,
      highFeeRatioThreshold: highFeeThresholdPct / 100,
      skuCosts,
      guestRowLimit: null,
      dateField: dateFilter.field,
    });
  }, [session, allNormalized, dateFilter, adSpend, highFeeThresholdPct, skuCosts]);

  const unsettledResult = useMemo(() => {
    if (!session || !orderReportBuffer || !orderReportName || allNormalized.length === 0) {
      return null;
    }
    try {
      const settledIds = new Set(allNormalized.map((o) => o.orderId));
      return analyzeUnsettledOrders({
        orderReportData: orderReportBuffer,
        fileName: orderReportName,
        settledOrderIds: settledIds,
        platform: session.platform,
      });
    } catch {
      return null;
    }
  }, [session, orderReportBuffer, orderReportName, allNormalized]);

  const handleAttachOrderReport = async (file: File | null) => {
    if (!file) {
      setOrderReportBuffer(null);
      setOrderReportName(null);
      return;
    }
    const buf = await file.arrayBuffer();
    setOrderReportBuffer(new Uint8Array(buf));
    setOrderReportName(file.name);
  };

  const handleUpdateTicketStatus = async (
    orderId: string,
    status: TicketStatus
  ) => {
    const rowId = orderRowIdByOrderId[orderId];
    if (!rowId || !session) return;

    const prevOrders = savedOrders;
    setSavedOrders((prev) =>
      prev.map((o) => (o.id === rowId ? { ...o, ticketStatus: status } : o))
    );
    try {
      await updateOrderTicketStatus(session.id, rowId, status);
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
    ? result.summary.flaggedOrdersCount + (unsettledResult?.overdueHeldCount ?? 0)
    : 0;

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <AppHeader />
      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            className="group inline-flex items-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-4 py-2 text-xs font-extrabold text-slate-900 shadow-xs transition hover:border-slate-900 hover:bg-slate-900 hover:text-white"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-slate-100 text-slate-800 transition group-hover:-translate-x-0.5 group-hover:bg-white/20 group-hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" />
            </span>
            <span>Quay lại Lịch sử đối soát</span>
          </Link>
          {session && (
            <span className="hidden text-xs font-medium text-slate-400 sm:inline">
              / <strong className="text-slate-700">{session.fileName}</strong>
            </span>
          )}
        </div>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
            Đang tải chi tiết phiên đối soát...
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
        ) : (
          <>
            {/* Session Strip */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`rounded-md px-2 py-0.5 font-bold text-white ${
                    session.platform === "shopee"
                      ? "bg-orange-600"
                      : "bg-slate-900"
                  }`}
                >
                  {session.platform === "shopee"
                    ? "Shopee VN"
                    : "TikTok Shop VN"}
                </span>
                <span className="font-bold text-slate-900">
                  {session.fileName}
                </span>
                {session.shopName && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-600">
                      Shop: <strong>{session.shopName}</strong>
                    </span>
                  </>
                )}
                <span className="text-slate-300">•</span>
                <span className="text-slate-600">
                  Kỳ:{" "}
                  <strong>
                    {result.summary.periodStart || "N/A"} →{" "}
                    {result.summary.periodEnd || "N/A"}
                  </strong>
                </span>
              </div>
              <span className="text-[11px] text-slate-400">
                Lưu lúc {new Date(session.createdAt).toLocaleString("vi-VN")}
              </span>
            </div>

            <DateFilterBar
              filter={dateFilter}
              onChange={setDateFilter}
              filteredCount={result.summary.totalOrders}
              totalCount={allNormalized.length}
            />

            {/* 4-Tab Nav */}
            <div className="mb-6 flex gap-2 overflow-x-auto border-b border-slate-200 pb-px">
              {[
                {
                  id: "cashflow" as const,
                  label: "1. Tổng quan Dòng tiền",
                  icon: BarChart3,
                },
                {
                  id: "flags" as const,
                  label: "2. Đơn Cờ Đỏ & Theo dõi Ticket",
                  icon: AlertOctagon,
                  badge: flagsBadge,
                },
                {
                  id: "skus" as const,
                  label: "3. Hiệu quả SKU",
                  icon: Package,
                },
                {
                  id: "tax" as const,
                  label: "4. Thuế & Xuất Excel",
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
                    className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition ${
                      active
                        ? "border-slate-900 text-slate-900"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                    {typeof tab.badge === "number" && tab.badge > 0 && (
                      <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {activeTab === "cashflow" && (
              <CashflowTab
                summary={result.summary}
                dailyTrends={result.dailyTrends}
                adjustmentOrders={result.adjustmentOrders}
                dateField={dateFilter.field}
                unsettledResult={unsettledResult}
                onAttachOrderReport={(f) => void handleAttachOrderReport(f)}
                onSelectOrder={setSelectedOrder}
                adSpend={adSpend}
                onChangeAdSpend={setAdSpend}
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
                onUpdateTicketStatus={(orderId, status) =>
                  void handleUpdateTicketStatus(orderId, status)
                }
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
          </>
        )}
      </main>

      {session && (
        <OrderDetailDrawer
          order={selectedOrder}
          platform={session.platform}
          onClose={() => setSelectedOrder(null)}
        />
      )}
    </div>
  );
}
