import { useEffect, useRef, useState, type PointerEvent, type RefObject, type KeyboardEvent } from "react";

export function useCanvasAgentPanelResize(panelRef: RefObject<HTMLElement | null>, width: number, onChange: (width: number) => void, enabled: boolean) {
  const [resizing, setResizing] = useState(false);
  const cleanup = useRef<(() => void) | null>(null);
  const current = useRef({ width, onChange });
  current.current = { width, onChange };
  useEffect(() => () => cleanup.current?.(), [enabled]);

  function limit(value: number) {
    const panel = panelRef.current;
    const right = panel?.getBoundingClientRect().right || window.innerWidth;
    const left = Math.max(0, panel?.parentElement?.getBoundingClientRect().left || 0);
    return Math.round(Math.max(320, Math.min(760, right - left, value)));
  }

  function start(event: PointerEvent<HTMLElement>) {
    if (!enabled || !event.isPrimary || event.button !== 0 || window.innerWidth < 768) return;
    event.preventDefault();
    event.stopPropagation();
    cleanup.current?.();
    const pointerID = event.pointerId;
    const startX = event.clientX;
    const startWidth = panelRef.current?.getBoundingClientRect().width || current.current.width;
    let pending: number | undefined;
    let frame: number | undefined;
    const flush = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      if (pending !== undefined) current.current.onChange(pending);
      pending = undefined;
    };
    const move = (moveEvent: globalThis.PointerEvent) => {
      if (moveEvent.pointerId !== pointerID) return;
      pending = limit(startWidth + startX - moveEvent.clientX);
      if (frame === undefined) frame = requestAnimationFrame(flush);
    };
    const finish = (endEvent: globalThis.PointerEvent) => {
      if (endEvent.pointerId !== pointerID) return;
      if (endEvent.type === "pointerup") move(endEvent);
      stop();
    };
    const stop = (commit = true) => {
      if (commit) flush();
      else {
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = undefined;
        pending = undefined;
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", blur);
      cleanup.current = null;
      setResizing(false);
    };
    const blur = () => stop();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", blur);
    cleanup.current = () => stop(false);
    setResizing(true);
  }

  function keyDown(event: KeyboardEvent<HTMLElement>) {
    if (!enabled || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const next = event.key === "Home" ? 320 : event.key === "End" ? 760 : current.current.width + (event.key === "ArrowLeft" ? 20 : -20);
    current.current.onChange(limit(next));
  }
  return { resizing, start, keyDown };
}
