export type TooltipSide = "top" | "right" | "bottom" | "left";
export type TooltipAlign = "start" | "center" | "end";

export type TooltipRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export type TooltipPositionOptions = {
  trigger: TooltipRect;
  bubble: { width: number; height: number };
  viewport: { width: number; height: number };
  side?: TooltipSide;
  align?: TooltipAlign;
  gap?: number;
  margin?: number;
};

export type TooltipPosition = {
  top: number;
  left: number;
  side: TooltipSide;
};

const OPPOSITE: Record<TooltipSide, TooltipSide> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function place(
  side: TooltipSide,
  align: TooltipAlign,
  trigger: TooltipRect,
  bubble: { width: number; height: number },
  gap: number,
): { top: number; left: number } {
  const centerLeft = trigger.left + (trigger.width - bubble.width) / 2;
  const centerTop = trigger.top + (trigger.height - bubble.height) / 2;
  const alignedLeft =
    align === "start"
      ? trigger.left
      : align === "end"
        ? trigger.left + trigger.width - bubble.width
        : centerLeft;

  if (side === "top") {
    return { top: trigger.top - gap - bubble.height, left: alignedLeft };
  }
  if (side === "bottom") {
    return { top: trigger.top + trigger.height + gap, left: alignedLeft };
  }
  if (side === "left") {
    return { top: centerTop, left: trigger.left - gap - bubble.width };
  }
  return { top: centerTop, left: trigger.left + trigger.width + gap };
}

export function computeTooltipPosition(
  options: TooltipPositionOptions,
): TooltipPosition {
  const {
    trigger,
    bubble,
    viewport,
    side = "top",
    align = "center",
    gap = 8,
    margin = 8,
  } = options;
  const fits = (candidate: { top: number; left: number }) =>
    candidate.top >= margin &&
    candidate.left >= margin &&
    candidate.top + bubble.height <= viewport.height - margin &&
    candidate.left + bubble.width <= viewport.width - margin;

  const candidates: TooltipSide[] = [
    side,
    OPPOSITE[side],
    "top",
    "bottom",
    "right",
    "left",
  ];
  const seen = new Set<TooltipSide>();
  let chosenSide = side;
  let point = place(side, align, trigger, bubble, gap);
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const next = place(candidate, align, trigger, bubble, gap);
    if (fits(next)) {
      chosenSide = candidate;
      point = next;
      break;
    }
  }

  return {
    side: chosenSide,
    left: clamp(point.left, margin, viewport.width - bubble.width - margin),
    top: clamp(point.top, margin, viewport.height - bubble.height - margin),
  };
}
