import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useInView, useReducedMotion } from "motion/react";
import { drawProductionScene } from "./production-scenes";
import { drawComposition, drawTitleSequence } from "./production-art";

type Stage = "planning" | "writing" | "authoring" | "repairing" | "inspection" | "export";

export function ProductionVisual({ phase, shot, step }: { phase: Stage; shot?: number; step?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const visible = useInView(ref);
  const reduced = useReducedMotion();
  const target = useRef({ phase, shot, step });
  const preview = phase === "inspection" || phase === "export";
  const still = useMemo(() => reduced ? { phase, shot, step } : null, [reduced, phase, shot, step]);
  useLayoutEffect(() => {
    target.current = { phase, shot, step };
  }, [phase, shot, step]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !visible || preview) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let pointer: { x: number; y: number } | null = null;
    let request = 0, last = -Infinity;
    const draw = (now: number) => {
      if (!still) {
        request = requestAnimationFrame(draw);
        if (now - last < 32) return;
      }
      if (!canvas.width || !canvas.height) return;
      last = now;
      const scale = canvas.height / 300;
      ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
      const { phase, shot, step } = still ?? target.current;
      const time = still ? 2000 : now;
      if (phase === "writing" || phase === "repairing") {
        drawProductionScene(ctx, canvas.width / scale, time / 1000, phase, shot, pointer);
      } else if (phase === "planning") {
        drawTitleSequence(ctx, canvas.width / scale, time / 1000);
      } else {
        drawComposition(ctx, canvas.width / scale, time / 1000, step ?? 0, shot);
      }
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const rect = canvas.getBoundingClientRect();
      pointer = {
        x: (event.clientX - rect.left - rect.width / 2) * 300 / rect.height,
        y: (event.clientY - rect.top - rect.height / 2) * 300 / rect.height,
      };
    };
    const leave = () => { pointer = null; };
    const resize = new ResizeObserver(() => {
      const density = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.round(canvas.clientWidth * density);
      canvas.height = Math.round(canvas.clientHeight * density);
      cancelAnimationFrame(request);
      last = -Infinity;
      draw(performance.now());
    });
    resize.observe(canvas);
    if (!still) {
      canvas.addEventListener("pointermove", move);
      canvas.addEventListener("pointerleave", leave);
    }
    return () => {
      resize.disconnect();
      cancelAnimationFrame(request);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
    };
  }, [visible, preview, still]);

  return <canvas ref={ref} aria-hidden="true" data-preview={preview}
    className="absolute inset-0 size-full data-[preview=true]:opacity-0 motion-safe:transition-opacity motion-safe:duration-300" />;
}
