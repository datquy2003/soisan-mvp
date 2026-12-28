"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Lock, X } from "lucide-react";
import {
  computeTooltipPosition,
  type TooltipPlacementResult,
} from "@/lib/ui/tooltip-position";
import { UNSAVED_GUARD_INTERCEPT_EVENT } from "@/lib/navigation/unsaved-guard";

const HOVER_CLOSE_DELAY_MS = 180;

interface UpgradeFeaturePopoverProps {
  /** Visible trigger content (e.g. "14 ngày") */
  children: React.ReactNode;
  ariaLabel: string;
  triggerClassName?: string;
  prefixText?: string;
  linkText?: string;
  suffixText?: string;
  href?: string;
  preferredWidth?: number;
}

/**
 * Interactive locked-feature popover patterned after HelpTooltip:
 * - Desktop (hover: hover): opens on hover with a smooth hover-bridge delay so the cursor
 *   can glide onto the popover to click the blue "nâng cấp" link; clicking pins/toggles it.
 * - Touch / Mobile: tapping opens and pins the popover clamped inside the viewport (0px overflow).
 * - Automatically closes on outside tap, Escape, link click, or when an unsaved-session guard
 *   intercepts the navigation to show the leave-confirmation dialog.
 */
export function UpgradeFeaturePopover({
  children,
  ariaLabel,
  triggerClassName,
  prefixText = "Bạn cần ",
  linkText = "nâng cấp",
  suffixText = " lên gói Pro/Agency để sử dụng chức năng này",
  href = "/pricing",
  preferredWidth = 280,
}: UpgradeFeaturePopoverProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const popoverId = useId();
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<TooltipPlacementResult | null>(null);

  const isOpen = hovered || pinned;

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closePopover = useCallback(() => {
    clearCloseTimer();
    setPinned(false);
    setHovered(false);
  }, [clearCloseTimer]);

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
        window.innerHeight,
        preferredWidth,
        96,
        12,
        8
      )
    );
  }, [preferredWidth]);

  useEffect(() => {
    return () => {
      clearCloseTimer();
    };
  }, [clearCloseTimer]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleScrollOrResize = () => updatePosition();
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      closePopover();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closePopover();
      }
    };
    const handleUnsavedIntercept = () => {
      closePopover();
    };

    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener(UNSAVED_GUARD_INTERCEPT_EVENT, handleUnsavedIntercept);
    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(
        UNSAVED_GUARD_INTERCEPT_EVENT,
        handleUnsavedIntercept
      );
    };
  }, [isOpen, updatePosition, closePopover]);

  const supportsHover = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(hover: hover)").matches;

  const openOnHover = () => {
    if (!supportsHover()) return;
    clearCloseTimer();
    updatePosition();
    setHovered(true);
  };

  const scheduleHoverClose = () => {
    if (!supportsHover()) return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setHovered(false);
    }, HOVER_CLOSE_DELAY_MS);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-controls={isOpen ? popoverId : undefined}
        aria-haspopup="dialog"
        onMouseEnter={openOnHover}
        onMouseLeave={scheduleHoverClose}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          clearCloseTimer();
          updatePosition();
          setPinned((prev) => !prev);
          setHovered(false);
        }}
        className={triggerClassName}
      >
        {children}
      </button>

      {isOpen &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            id={popoverId}
            role="dialog"
            aria-label="Yêu cầu nâng cấp gói"
            data-upgrade-popover="true"
            style={{
              position: "fixed",
              left: pos.left,
              top: pos.top,
              width: pos.width,
              transform:
                pos.placement === "top" ? "translateY(-100%)" : undefined,
            }}
            onMouseEnter={openOnHover}
            onMouseLeave={scheduleHoverClose}
            className="z-[90] rounded-xl border border-slate-200 bg-white p-3.5 text-left text-xs text-slate-700 shadow-xl ring-1 ring-slate-900/5"
          >
            <div className="flex items-start gap-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
              <p className="min-w-0 flex-1 leading-relaxed text-slate-700">
                {prefixText}
                <Link
                  href={href}
                  prefetch={false}
                  onClick={() => closePopover()}
                  className="font-bold text-blue-600 underline decoration-blue-400/80 underline-offset-2 transition hover:text-blue-700 dark:text-sky-400 dark:decoration-sky-400/80 dark:hover:text-sky-300"
                >
                  {linkText}
                </Link>
                {suffixText}
              </p>
              {pinned && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closePopover();
                  }}
                  aria-label="Đóng thông báo"
                  className="-mr-1 -mt-0.5 shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
