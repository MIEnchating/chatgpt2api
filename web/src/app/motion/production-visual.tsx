import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useInView, useReducedMotion } from "motion/react";
import { createParticleStage, type Stage } from "./particle-stage";

export function ProductionVisual({ phase, shot }: { phase: Stage; shot?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const visible = useInView(ref);
  const reduced = useReducedMotion();
  const target = useRef({ phase, shot });
  const preview = phase === "inspection" || phase === "export";
  const still = useMemo(() => reduced ? { phase, shot } : null, [reduced, phase, shot]);
  useLayoutEffect(() => {
    target.current = { phase, shot };
  }, [phase, shot]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !visible || preview) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const paint = createParticleStage(ctx);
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
      const { phase, shot } = still ?? target.current;
      paint(canvas.width / scale, still ? 2000 : now, phase, shot, pointer);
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
