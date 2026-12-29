"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Lock, Search, Store } from "lucide-react";
import type { ShopRecord } from "@/lib/db/types";
import type { Platform } from "@/lib/reconcile/types";

interface ShopSelectorDropdownProps {
  shops: ShopRecord[];
  selectedShopId: string;
  onSelect: (shopId: string) => void;
  emptyLabel?: string;
  emptyOptionLabel?: string;
  emptyCount?: number;
  shopCounts?: ReadonlyMap<string, number>;
  lockedShopIds?: ReadonlySet<string>;
  lockedFooterHint?: string;
  ariaLabel?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  compact?: boolean;
}

function PlatformPillBadge({ platform }: { platform: Platform }) {
  if (platform === "shopee") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[10px] font-extrabold text-orange-700">
        <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
        Shopee
      </span>
    );
  }
  return (
    <span className="soisan-tiktok-badge inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-extrabold">
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      TikTok
    </span>
  );
}

/**
 * Color-coded shop selector dropdown distinguishing Shopee (signature orange dot + badge)
 * and TikTok Shop (signature dark dot + badge) at a glance, with built-in platform filter
 * and search when managing many shops (e.g. Agency with 6–15+ shops).
 */
export function ShopSelectorDropdown({
  shops,
  selectedShopId,
  onSelect,
  emptyLabel = "Dùng chung (Chưa chọn gian hàng)",
  emptyOptionLabel,
  emptyCount,
  shopCounts,
  lockedShopIds,
  lockedFooterHint,
  ariaLabel = "Chọn gian hàng đối soát",
  disabled = false,
  fullWidth = false,
  compact = false,
}: ShopSelectorDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState<"all" | Platform>("all");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedShop = useMemo(() => {
    if (!selectedShopId || lockedShopIds?.has(selectedShopId)) return null;
    return shops.find((s) => s.id === selectedShopId) ?? null;
  }, [shops, selectedShopId, lockedShopIds]);

  const shopeeCount = useMemo(
    () => shops.filter((s) => s.platform === "shopee").length,
    [shops]
  );
  const tiktokCount = shops.length - shopeeCount;
  const showToolbar = shops.length >= 6;

  const filteredShops = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shops.filter((s) => {
      if (platformFilter !== "all" && s.platform !== platformFilter) {
        return false;
      }
      if (!q) return true;
      const platformText = s.platform === "shopee" ? "shopee" : "tiktok";
      return (
        s.name.toLowerCase().includes(q) || platformText.includes(q)
      );
    });
  }, [shops, query, platformFilter]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setPlatformFilter("all");
      return;
    }
    if (showToolbar) {
      const isCoarseTouch =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(hover: none) and (pointer: coarse)").matches;
      if (!isCoarseTouch) {
        window.setTimeout(() => {
          searchInputRef.current?.focus({ preventScroll: true });
        }, 20);
      }
    }
  }, [open, showToolbar]);

  const handleChoose = (nextId: string) => {
    onSelect(nextId);
    setOpen(false);
  };

  return (
    <div
      ref={containerRef}
      className={`relative ${fullWidth ? "w-full" : "inline-block max-w-full"}`}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex items-center justify-between gap-2 rounded-xl border bg-white text-left text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 disabled:cursor-not-allowed disabled:opacity-60 ${
          fullWidth ? "w-full" : "min-w-[210px] max-w-full"
        } ${compact ? "px-2.5 py-1.5" : "px-3 py-2"} ${
          open
            ? "border-slate-900 shadow-xs"
            : "border-slate-300 hover:border-slate-400"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selectedShop ? (
            <>
              <PlatformPillBadge platform={selectedShop.platform} />
              <span
                className={`truncate font-bold ${
                  selectedShop.platform === "shopee"
                    ? "text-orange-700"
                    : "text-slate-900"
                }`}
              >
                {selectedShop.name}
                {shopCounts ? ` (${shopCounts.get(selectedShop.id) ?? 0})` : ""}
              </span>
            </>
          ) : (
            <>
              <Store className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate text-slate-700">{emptyLabel}</span>
            </>
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform ${
            open ? "rotate-180 text-slate-900" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute left-0 z-40 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5 ${
            fullWidth
              ? "w-full"
              : "w-[min(21rem,calc(100vw-2rem))]"
          }`}
        >
          {showToolbar && (
            <div className="space-y-2 border-b border-slate-100 bg-slate-50/80 p-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm nhanh tên gian hàng..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
              {shopeeCount > 0 && tiktokCount > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPlatformFilter("all")}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                      platformFilter === "all"
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Tất cả ({shops.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlatformFilter("shopee")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                      platformFilter === "shopee"
                        ? "bg-orange-600 text-white"
                        : "border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        platformFilter === "shopee"
                          ? "bg-white"
                          : "bg-orange-500"
                      }`}
                    />
                    Shopee ({shopeeCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlatformFilter("tiktok")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                      platformFilter === "tiktok"
                        ? "bg-slate-900 text-white"
                        : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        platformFilter === "tiktok"
                          ? "bg-white"
                          : "bg-slate-900"
                      }`}
                    />
                    TikTok ({tiktokCount})
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="max-h-64 overflow-y-auto p-1">
            <button
              type="button"
              role="option"
              aria-selected={selectedShopId === ""}
              onClick={() => handleChoose("")}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                selectedShopId === ""
                  ? "bg-slate-100 font-bold text-slate-900"
                  : "font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Store className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">
                  {emptyOptionLabel ?? emptyLabel}
                  {typeof emptyCount === "number" ? ` (${emptyCount})` : ""}
                </span>
              </span>
              {selectedShopId === "" && (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              )}
            </button>

            {filteredShops.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-slate-400">
                Không tìm thấy gian hàng phù hợp.
              </div>
            ) : (
              filteredShops.map((shop) => {
                const isLocked = Boolean(lockedShopIds?.has(shop.id));
                const active = !isLocked && selectedShopId === shop.id;
                const isShopee = shop.platform === "shopee";
                return (
                  <button
                    key={shop.id}
                    type="button"
                    role="option"
                    disabled={isLocked}
                    aria-disabled={isLocked}
                    aria-selected={active}
                    title={
                      isLocked
                        ? "Gian hàng cũ đang tạm khóa do vượt giới hạn gói hiện tại — nâng cấp để mở khóa"
                        : undefined
                    }
                    onClick={() => {
                      if (!isLocked) handleChoose(shop.id);
                    }}
                    className={`mt-0.5 flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      isLocked
                        ? "cursor-not-allowed bg-slate-50/70 font-medium text-slate-400 opacity-65"
                        : active
                          ? isShopee
                            ? "bg-orange-50/90 font-extrabold text-orange-800"
                            : "bg-slate-100 font-extrabold text-slate-900"
                          : isShopee
                            ? "font-semibold text-slate-800 hover:bg-orange-50/60"
                            : "font-semibold text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <PlatformPillBadge platform={shop.platform} />
                      <span
                        className={`truncate ${
                          isLocked
                            ? "text-slate-500"
                            : isShopee
                              ? "text-orange-700"
                              : "text-slate-900"
                        }`}
                      >
                        {shop.name}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {isLocked ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          <Lock className="h-2.5 w-2.5 shrink-0" />
                          Tạm khóa
                        </span>
                      ) : (
                        <>
                          {shopCounts && (
                            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-600">
                              {shopCounts.get(shop.id) ?? 0}
                            </span>
                          )}
                          {active && (
                            <Check
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isShopee ? "text-orange-600" : "text-emerald-600"
                              }`}
                            />
                          )}
                        </>
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
          {lockedFooterHint && lockedShopIds && lockedShopIds.size > 0 && (
            <div className="border-t border-amber-100 bg-amber-50/90 px-3 py-2 text-[11px] font-medium text-amber-900">
              {lockedFooterHint}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
