"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle, X } from "lucide-react";
import {
  computeTooltipPosition,
  type TooltipPlacementResult,
} from "@/lib/ui/tooltip-position";
import { useLocale } from "@/components/LocaleProvider";

interface HelpTooltipProps {
  title: string;
  description: string;
  tip?: string;
  ariaLabel: string;
}

export function HelpTooltip({
  title,
  description,
  tip,
  ariaLabel,
}: HelpTooltipProps) {
  const { t } = useLocale();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const tooltipId = useId();
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<TooltipPlacementResult | null>(null);

  const isOpen = hovered || pinned;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    setPos(
      computeTooltipPosition(
        {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        },
        window.innerWidth,
        window.innerHeight
      )
    );
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleScrollOrResize = () => updatePosition();
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setPinned(false);
      setHovered(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPinned(false);
        setHovered(false);
      }
    };

    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, updatePosition]);

  const supportsHover = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(hover: hover)").matches;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-describedby={isOpen ? tooltipId : undefined}
        onMouseEnter={() => {
          if (supportsHover()) {
            updatePosition();
            setHovered(true);
          }
        }}
        onMouseLeave={() => {
          if (supportsHover()) {
            setHovered(false);
          }
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          updatePosition();
          setPinned((prev) => !prev);
          setHovered(false);
        }}
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition focus:outline-none ${
          isOpen
            ? "border-slate-900 bg-slate-900 text-white"
            : "border-slate-300 bg-slate-50 text-slate-500 hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900"
        }`}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {isOpen &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            id={tooltipId}
            role="tooltip"
            style={{
              position: "fixed",
              left: pos.left,
              top: pos.top,
              width: pos.width,
              transform:
                pos.placement === "top" ? "translateY(-100%)" : undefined,
            }}
            onMouseEnter={() => {
              if (supportsHover()) setHovered(true);
            }}
            onMouseLeave={() => {
              if (supportsHover()) setHovered(false);
            }}
            className="z-[90] rounded-xl border border-slate-200 bg-white p-3.5 text-left text-xs text-slate-700 shadow-xl ring-1 ring-slate-900/5"
          >
            <div className="mb-1.5 flex items-start justify-between gap-2">
              <span className="font-extrabold text-slate-900">{title}</span>
              {pinned && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPinned(false);
                    setHovered(false);
                  }}
                  aria-label={t.common.closeTooltipAria}
                  className="-mr-1 -mt-0.5 rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="leading-relaxed text-slate-600">{description}</p>
            {tip && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                {tip}
              </p>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
