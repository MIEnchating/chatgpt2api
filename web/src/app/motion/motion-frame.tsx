import { memo, useEffect, useRef } from "react";
import { motionDimensions, type MotionPlan } from "@/lib/motion";
import { drawMotion } from "../../../../motion/animation.js";
import "../../../../motion/fonts.css";

export const Frame = memo(function Frame({ plan, time, preview = false, large = false }: { plan: MotionPlan; time: number; preview?: boolean; large?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = motionDimensions(plan);
  const scale = (large ? 960 : 640) / Math.max(width, height);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const film = { ...plan.options, seconds: plan.seconds };
    const animate = preview && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    let active = true, request = 0, last = -1, start = 0;
    const draw = (now: number) => {
      if (!active) return;
      if (!animate) {
        drawMotion(canvas, film, time);
        return;
      }
      if (!start) start = now;
      const elapsed = (now - start) / 1000;
      const frame = Math.floor(elapsed * film.fps);
      if (frame !== last) {
        drawMotion(canvas, film, Math.min(elapsed, film.seconds));
        last = frame;
      }
      if (elapsed < film.seconds) request = requestAnimationFrame(draw);
    };
    void Promise.all([
      document.fonts.load('900 20px "Inter Tight"'),
      document.fonts.load('italic 20px "Instrument Serif"'),
      document.fonts.load('500 20px "IBM Plex Mono"'),
    ]).then(() => draw(performance.now()));
    return () => {
      active = false;
      cancelAnimationFrame(request);
    };
  }, [plan, time, preview, large]);
  return <canvas ref={ref} className={large ? "mx-auto max-h-[42dvh] w-full object-contain" : "mx-auto max-h-56 w-full object-contain"} width={Math.round(width * scale)} height={Math.round(height * scale)} />;
});
