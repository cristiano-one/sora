"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import {
  computeTooltipPosition,
  type TooltipAlign,
  type TooltipSide,
} from "@/lib/tooltip";

type InfoHintProps = {
  text: string;
  title?: string;
  side?: TooltipSide;
  align?: TooltipAlign;
  label?: string;
  className?: string;
};

export function InfoHint({
  text,
  title,
  side = "top",
  align = "center",
  label = "Mais informações",
  className = "",
}: InfoHintProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const bubbleRef = useRef<HTMLSpanElement | null>(null);
  const tooltipId = useId();

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const bubble = bubbleRef.current;
    if (!trigger || !bubble) return;
    const rect = trigger.getBoundingClientRect();
    const bubbleRect = bubble.getBoundingClientRect();
    const point = computeTooltipPosition({
      trigger: {
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      },
      bubble: {
        width: bubbleRect.width || 260,
        height: bubbleRect.height || 80,
      },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      side,
      align,
    });
    setCoords({ top: point.top, left: point.left });
  }, [align, side]);

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, updatePosition, text, title]);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) ||
          bubbleRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleReflow = () => updatePosition();
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleReflow);
    window.addEventListener("scroll", handleReflow, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleReflow);
      window.removeEventListener("scroll", handleReflow, true);
    };
  }, [open, updatePosition]);

  const tooltip =
    open && typeof document !== "undefined"
      ? createPortal(
          <span
            ref={bubbleRef}
            id={tooltipId}
            role="tooltip"
            className="info-hint-bubble"
            style={{
              top: coords?.top ?? -9999,
              left: coords?.left ?? -9999,
              visibility: coords ? "visible" : "hidden",
            }}
          >
            {title ? <strong>{title}</strong> : null}
            {text}
          </span>,
          document.body,
        )
      : null;

  return (
    <span className={`info-hint ${className}`.trim()}>
      <button
        ref={triggerRef}
        type="button"
        className="info-hint-trigger"
        aria-label={label}
        aria-describedby={open ? tooltipId : undefined}
        aria-expanded={open}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={(event) => {
          if (
            !event.relatedTarget ||
            !triggerRef.current?.parentElement?.contains(
              event.relatedTarget as Node,
            )
          ) {
            setOpen(false);
          }
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
      >
        i
      </button>
      {tooltip}
    </span>
  );
}
