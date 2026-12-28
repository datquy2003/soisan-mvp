"use client";

import { useEffect, useRef } from "react";
import {
  dispatchDataLoadEnd,
  dispatchDataLoadStart,
} from "@/lib/ui/navigation-progress";

/**
 * Connects a page/tab's async data-loading state to the global top progress bar
 * (`<NavigationProgress />`) using a leak-proof per-component ref-count.
 * Guarantees the bar starts immediately on F5 / fresh login / data refresh and
 * always cleans up cleanly on finish or unmount.
 */
export function useDataLoadingIndicator(isLoading: boolean): void {
  const activeRef = useRef(false);

  useEffect(() => {
    if (isLoading && !activeRef.current) {
      activeRef.current = true;
      dispatchDataLoadStart();
    } else if (!isLoading && activeRef.current) {
      activeRef.current = false;
      dispatchDataLoadEnd();
    }
  }, [isLoading]);

  useEffect(() => {
    return () => {
      if (activeRef.current) {
        activeRef.current = false;
        dispatchDataLoadEnd();
      }
    };
  }, []);
}
