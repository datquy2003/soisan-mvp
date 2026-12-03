"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Copy,
  Check,
  FileWarning,
  ShieldAlert,
  CheckCircle2,
  Lock,
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import { generateClaimTicket } from "@/lib/reconcile/ticket-templates";
import { TICKET_STATUS_META, type TicketStatus } from "@/lib/db/types";
import type {
  FlagCode,
  FlagSeverity,
  Platform,
  ReconciledOrder,
} from "@/lib/reconcile/types";

interface RedFlagsTabProps {
  platform: Platform;
  flaggedOrders: ReconciledOrder[];
  ticketStatusByOrderId?: Record<string, TicketStatus>;
  canTrackTicketStatus?: boolean;
  onUpdateTicketStatus?: (orderId: string, status: TicketStatus) => void;
}

const FILTER_OPTIONS: { code: FlagCode | "ALL"; label: string }[] = [
  { code: "ALL", label: "Tất cả cờ đỏ" },
  { code: "RETURN_FEE_LEAK", label: "Đơn hoàn chưa hoàn phí" },
  { code: "NEGATIVE_PAYOUT", label: "Âm tiền về ví" },
  { code: "NEGATIVE_PROFIT", label: "Đơn bán lỗ" },
  { code: "SHIPPING_OVERCHARGE", label: "Lệch phí ship" },
  { code: "HIGH_FEE_RATIO", label: "Phí sàn + Aff cao" },
];

const SEVERITY_BADGE: Record<FlagSeverity, string> = {
  critical: "bg-rose-100 text-rose-800 border-rose-200",
  high: "bg-orange-100 text-orange-800 border-orange-200",
  medium: "bg-amber-100 text-amber-800 border-amber-200",
  info: "bg-slate-100 text-slate-700 border-slate-200",
};

export function RedFlagsTab({
  platform,
  flaggedOrders,
  ticketStatusByOrderId,
  canTrackTicketStatus = true,
  onUpdateTicketStatus,
}: RedFlagsTabProps) {
  const [selectedFilter, setSelectedFilter] = useState<FlagCode | "ALL">("ALL");
  const [copied, setCopied] = useState(false);

  const hasTicketTracking = Boolean(ticketStatusByOrderId);

  const visibleOrders = useMemo(() => {
    if (selectedFilter === "ALL") return flaggedOrders;
    return flaggedOrders.filter((o) =>
      o.flags.some((f) => f.code === selectedFilter)
    );
  }, [flaggedOrders, selectedFilter]);

  const recoveryStats = useMemo(() => {
    if (!ticketStatusByOrderId) return null;
    let submittedCount = 0;
    let refundedCount = 0;
    let refundedAmount = 0;
    for (const o of flaggedOrders) {
      const st = ticketStatusByOrderId[o.orderId] ?? "open";
      if (st === "submitted") submittedCount++;
      if (st === "refunded") {
        refundedCount++;
        refundedAmount += o.estimatedLeakAmount;
      }
    }
    return { submittedCount, refundedCount, refundedAmount };
  }, [flaggedOrders, ticketStatusByOrderId]);

  const ticket = useMemo(
    () =>
      generateClaimTicket(
        platform,
        flaggedOrders,
        selectedFilter === "ALL" ? undefined : selectedFilter
      ),
    [platform, flaggedOrders, selectedFilter]
  );

  const handleCopyTicket = async () => {
    const fullText = `${ticket.title}\n\n${ticket.body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = fullText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  if (flaggedOrders.length === 0) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-10 text-center">
        <p className="text-base font-bold text-emerald-800">
          Tuyệt vời! Không phát hiện đơn hàng nào bị gắn Cờ Đỏ trong kỳ này.
        </p>
        <p className="mt-1 text-xs text-emerald-700">
          Hãy chắc chắn bạn đã nhập đầy đủ giá vốn SKU ở Tab 3 để phát hiện chính xác các đơn bán lỗ.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Recovery progress bar for saved sessions */}
      {recoveryStats && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
            <div className="font-semibold text-slate-500">Tổng đơn cờ đỏ</div>
            <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
              {flaggedOrders.length} đơn
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs">
            <div className="font-semibold text-amber-800">Đã gửi Ticket lên sàn</div>
            <div className="mt-1 text-lg font-extrabold text-amber-900 tabular-nums">
              {recoveryStats.submittedCount} đơn
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
            <div className="flex items-center gap-1 font-semibold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Đã đòi lại thành công
            </div>
            <div className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">
              {formatVnd(recoveryStats.refundedAmount)}{" "}
              <span className="text-xs font-medium">
                ({recoveryStats.refundedCount} đơn)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {FILTER_OPTIONS.map((opt) => {
          const count =
            opt.code === "ALL"
              ? flaggedOrders.length
              : flaggedOrders.filter((o) =>
                  o.flags.some((f) => f.code === opt.code)
                ).length;

          const active = selectedFilter === opt.code;
          return (
            <button
              key={opt.code}
              type="button"
              onClick={() => setSelectedFilter(opt.code)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span>{opt.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Table of Flagged Orders */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Mã đơn / Ngày</th>
                <th className="px-4 py-3">SKU / Trạng thái</th>
                <th className="px-4 py-3 text-right">GMV</th>
                <th className="px-4 py-3 text-right">Phí + Aff</th>
                <th className="px-4 py-3 text-right">Thực nhận</th>
                <th className="px-4 py-3 text-right">Lãi ròng</th>
                <th className="px-4 py-3 text-right">Ước tính lệch</th>
                <th className="px-4 py-3">Chi tiết Cờ Đỏ</th>
                {hasTicketTracking && (
                  <th className="px-4 py-3">Tiến độ Ticket</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleOrders.map((order) => {
                const status: TicketStatus =
                  ticketStatusByOrderId?.[order.orderId] ?? "open";
                return (
                  <tr key={order.orderId} className="hover:bg-rose-50/30">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                      <div>{order.orderId}</div>
                      <div className="mt-0.5 font-sans text-[11px] font-normal text-slate-400">
                        {order.settlementDate || order.orderDate || "N/A"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">
                        {order.skuCode}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {order.rawStatus}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatVnd(order.gmv)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-orange-700">
                      {formatVnd(order.totalFeesWithAffiliate)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-bold tabular-nums ${
                        order.netPayout < 0 ? "text-rose-600" : "text-slate-900"
                      }`}
                    >
                      {formatVnd(order.netPayout)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-bold tabular-nums ${
                        order.netProfit < 0
                          ? "text-rose-600"
                          : "text-emerald-700"
                      }`}
                    >
                      {formatVnd(order.netProfit)}
                    </td>
                    <td className="px-4 py-3 text-right font-extrabold tabular-nums text-rose-700">
                      {formatVnd(order.estimatedLeakAmount)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1.5">
                        {order.flags
                          .filter((f) => f.code !== "MISSING_COGS")
                          .map((flag) => (
                            <div key={flag.code} className="space-y-0.5">
                              <span
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${SEVERITY_BADGE[flag.severity]}`}
                              >
                                {flag.severity === "critical" ? (
                                  <ShieldAlert className="h-3 w-3" />
                                ) : (
                                  <AlertTriangle className="h-3 w-3" />
                                )}
                                {flag.title}
                              </span>
                              <p className="text-[11px] text-slate-500">
                                {flag.detail}
                              </p>
                            </div>
                          ))}
                      </div>
                    </td>
                    {hasTicketTracking && (
                      <td className="px-4 py-3">
                        {canTrackTicketStatus && onUpdateTicketStatus ? (
                          <select
                            value={status}
                            onChange={(e) =>
                              onUpdateTicketStatus(
                                order.orderId,
                                e.target.value as TicketStatus
                              )
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold focus:outline-none ${TICKET_STATUS_META[status].badgeClass}`}
                          >
                            {(
                              Object.keys(TICKET_STATUS_META) as TicketStatus[]
                            ).map((st) => (
                              <option
                                key={st}
                                value={st}
                                className="bg-white text-slate-900"
                              >
                                {TICKET_STATUS_META[st].label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Link
                            href="/pricing"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                          >
                            <Lock className="h-3 w-3" />
                            Mở khóa Pro
                          </Link>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Claim Ticket Generator Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <FileWarning className="h-5 w-5 text-rose-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Mẫu Ticket Khiếu Nại Gửi Hỗ Trợ{" "}
                {platform === "shopee" ? "Shopee" : "TikTok Shop"}
              </h3>
              <p className="text-xs text-slate-500">
                Gom sẵn <strong>{ticket.orderCount}</strong> đơn cần khiếu nại (ước tính{" "}
                <strong className="text-rose-600">
                  {formatVnd(ticket.totalClaimAmount)}
                </strong>
                ). Nhớ gửi trong vòng 15–30 ngày kể từ ngày quyết toán!
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyTicket}
            disabled={ticket.orderCount === 0}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                Đã Copy nội dung Ticket!
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                Copy mẫu Ticket (1 chạm)
              </>
            )}
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="mb-2 text-xs font-bold text-slate-900">
            Tiêu đề: {ticket.title}
          </div>
          <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
            {ticket.body}
          </pre>
        </div>
      </div>
    </div>
  );
}
