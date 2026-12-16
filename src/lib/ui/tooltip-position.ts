export interface TooltipAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface TooltipPlacementResult {
  left: number;
  top: number;
  width: number;
  placement: "top" | "bottom";
}

/**
 * Computes fixed-viewport popover coordinates centered on an anchor element
 * while clamping horizontally inside viewport margins and flipping top/bottom when needed.
 */
export function computeTooltipPosition(
  anchor: TooltipAnchorRect,
  viewportWidth: number,
  viewportHeight: number,
  preferredWidth = 300,
  estimatedHeight = 160,
  margin = 12,
  gap = 8
): TooltipPlacementResult {
  const maxAllowedWidth = Math.max(200, viewportWidth - margin * 2);
  const width = Math.min(preferredWidth, maxAllowedWidth);

  const anchorCenterX = anchor.left + anchor.width / 2;
  const idealLeft = anchorCenterX - width / 2;
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  const left = Math.round(Math.max(margin, Math.min(idealLeft, maxLeft)));

  const spaceAbove = anchor.top - margin - gap;
  const spaceBelow = viewportHeight - anchor.bottom - margin - gap;

  const placeTop = spaceAbove >= estimatedHeight || spaceAbove > spaceBelow;
  if (placeTop) {
    return {
      left,
      top: Math.round(Math.max(margin, anchor.top - gap)),
      width: Math.round(width),
      placement: "top",
    };
  }

  return {
    left,
    top: Math.round(Math.min(viewportHeight - margin, anchor.bottom + gap)),
    width: Math.round(width),
    placement: "bottom",
  };
}
