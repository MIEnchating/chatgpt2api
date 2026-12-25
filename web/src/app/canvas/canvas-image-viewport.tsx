import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassMinus";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { TooltipButton } from "@/components/ui/tooltip";
import { DialogDescription } from "@/components/ui/dialog";
import { EditableImageFrame } from "@/components/editable-image-frame";
import type { useEditableImageSource } from "@/components/use-editable-image-source";
import { cn } from "@/lib/utils";

const fit = { zoom: 1, x: 0, y: 0 };
const step = 1.2;

export function CanvasImageViewport({ source, children, description }: {
  source: ReturnType<typeof useEditableImageSource>;
  children: ReactNode;
  description: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const pan = useRef<{ id: number; x: number; y: number } | null>(null);
  const [space, setSpace] = useState(false);
  const [panning, setPanning] = useState(false);
  const [view, setView] = useState(fit);
  const ratio = source.width / (source.height || 1);

  // Size the image itself so handles, outlines and pointer coordinates stay in CSS pixels.
  const bounded = useCallback((width: number, height: number, zoom: number, x: number, y: number) => {
    const limitX = Math.max(0, (Math.min(width, height * ratio) * zoom - width) / 2);
    const limitY = Math.max(0, (Math.min(height, width / ratio) * zoom - height) / 2);
    return { zoom, x: Math.max(-limitX, Math.min(limitX, x)), y: Math.max(-limitY, Math.min(limitY, y)) };
  }, [ratio]);

  const zoomBy = useCallback((factor: number, pointer?: WheelEvent) => {
    if (!frame.current || pan.current) return;
    const rect = frame.current.getBoundingClientRect();
    const x = pointer ? pointer.clientX - rect.left - rect.width / 2 : 0;
    const y = pointer ? pointer.clientY - rect.top - rect.height / 2 : 0;
    setView(current => {
      const zoom = Math.max(1, Math.min(4, current.zoom * factor));
      if (zoom === 1) return fit;
      const scale = zoom / current.zoom;
      return bounded(rect.width, rect.height, zoom, x + (current.x - x) * scale, y + (current.y - y) * scale);
    });
  }, [bounded]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!event.buttons && event.deltaY) zoomBy(event.deltaY < 0 ? step : 1 / step, event);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!element.matches(":hover") || (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable=true],[role=slider],[role=listbox]"))) return;
      event.preventDefault();
      setSpace(true);
    };
    const release = () => {
      setSpace(false);
      setPanning(false);
      pan.current = null;
    };
    const keyup = (event: KeyboardEvent) => { if (event.code === "Space") setSpace(false); };
    const observer = new ResizeObserver(() => {
      setView(current => current.zoom === 1 ? fit : bounded(element.clientWidth, element.clientHeight, current.zoom, current.x, current.y));
    });
    observer.observe(element);
    element.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("keyup", keyup, true);
    window.addEventListener("blur", release);
    return () => {
      observer.disconnect();
      element.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("keyup", keyup, true);
      window.removeEventListener("blur", release);
    };
  }, [source.url, bounded, zoomBy]);

  return <>
    <EditableImageFrame source={source} className="min-h-0 flex-1">
      <div ref={frame} data-image-viewport
        className={cn("absolute inset-3 flex items-center justify-center [container-type:size] md:inset-8 [&>*]:shrink-0",
          (space || panning) && "tool-dragging [&_[data-brush-mode]]:invisible")}
        style={{ "--image-width": `min(${100 * view.zoom}cqw, ${100 * ratio * view.zoom}cqh)`,
          "--tool-cursor": panning ? "grabbing" : space ? "grab" : undefined } as CSSProperties}
        onAuxClick={event => { if (event.button === 1) event.preventDefault(); }}
        onPointerDownCapture={event => {
          if (event.button !== 1 && !(event.button === 0 && space)) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          pan.current = { id: event.pointerId, x: event.clientX - view.x, y: event.clientY - view.y };
          setPanning(true);
        }}
        onPointerMoveCapture={event => {
          const drag = pan.current;
          if (!drag || drag.id !== event.pointerId) return;
          event.stopPropagation();
          const el = event.currentTarget;
          setView(bounded(el.clientWidth, el.clientHeight, view.zoom, event.clientX - drag.x, event.clientY - drag.y));
        }}
        onLostPointerCapture={event => {
          if (pan.current?.id !== event.pointerId) return;
          pan.current = null;
          setPanning(false);
        }}>
        <div className="flex justify-center [&>*]:shrink-0" style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
          {children}
        </div>
      </div>
    </EditableImageFrame>
    <div className="flex shrink-0 items-center justify-center gap-3 px-3 pb-2 md:pb-4">
      <DialogDescription className="flex items-center gap-2 text-xs max-sm:sr-only">{description}</DialogDescription>
      <div role="group" aria-label="预览缩放" className="flex items-center">
        <TooltipButton tooltip="缩小预览" disabled={view.zoom <= 1} onClick={() => zoomBy(1 / step)}><MagnifyingGlassMinusIcon /></TooltipButton>
        <TooltipButton size="sm" aria-label="复位预览" tooltip="点击复位 · 滚轮缩放 · 空格加左键或中键平移" className="w-14 tabular-nums" disabled={!source.url} onClick={() => setView(fit)}>
          {Math.round(view.zoom * 100)}%
        </TooltipButton>
        <TooltipButton tooltip="放大预览" disabled={!source.url || view.zoom >= 4} onClick={() => zoomBy(step)}><MagnifyingGlassPlusIcon /></TooltipButton>
      </div>
    </div>
  </>;
}
