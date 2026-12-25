import { useEffect, useRef } from "react";
import { useInView, useReducedMotion } from "motion/react";

type Context = CanvasRenderingContext2D;
const tau = Math.PI * 2;

// The illustrations loop independently of the reported shot and frame counters.
function planning(ctx: Context, w: number, h: number, t: number) {
  const gradient = ctx.createLinearGradient(0, 0, w, 0);
  gradient.addColorStop(0, "#a78bfa00");
  gradient.addColorStop(0.24, "#a78bfa");
  gradient.addColorStop(0.52, "#818cf8");
  gradient.addColorStop(0.76, "#38bdf8");
  gradient.addColorStop(1, "#22d3ee00");
  ctx.strokeStyle = ctx.fillStyle = gradient;
  for (let line = 0; line < 36; line++) {
    const k = line / 35;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const x = i / 180;
      const wave = Math.sin(10 * x - t + 3 * k) * 0.24 + Math.sin(16 * x + 1.3 * t - 4 * k) * 0.13
        + Math.cos(6 * x + t - k) * (k - 0.5) * 0.25;
      const y = h * (0.5 + wave * Math.sin(Math.PI * x));
      ctx.lineTo(w * x, y);
      if ((i + 7 * line) % 31 === 0) {
        ctx.globalAlpha = 0.5 + Math.sin(i + t * 2) * 0.4;
        ctx.fillRect(w * x, y + 18 * Math.sin(line * 8 + i + t), 1.5, 1.5);
      }
    }
    ctx.lineWidth = 0.8;
    ctx.globalAlpha = 0.45 + 0.32 * Math.sin(10 * k - t * 2);
    ctx.stroke();
  }
}

function authoring(ctx: Context, w: number, h: number, t: number) {
  const colors = ["#a78bfa", "#818cf8", "#38bdf8", "#2dd4bf"];
  const radius = Math.min(h * 0.38, w * 0.18);
  const cx = w * 0.74, cy = h / 2;
  ctx.lineCap = "round";
  for (let i = 0; i < 10; i++) {
    const y = cy + (i - 4.5) * h * 0.082;
    const x = w * (0.09 + [0, 1, 1, 2, 2, 3, 2, 1, 1, 0][i] * 0.029);
    const width = w * (0.14 + 0.12 * Math.abs(Math.sin(1.7 * i)));
    const age = (t * 0.38 + 1 - i * 0.1) % 1;
    const color = colors[i % colors.length];
    ctx.globalAlpha = 0.2 + 0.8 * Math.min(age * 10, 1, (1 - age) * 1.7);
    ctx.lineWidth = 4;
    let left = x;
    for (let j = 0; j < 3; j++) {
      const segment = width * [0.22, 0.45, 0.33][j];
      ctx.strokeStyle = colors[(i + j) % colors.length];
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + (segment - 7) * Math.max(0, Math.min(1, age * 24 - j)), y);
      ctx.stroke();
      left += segment;
    }
    const p = (age - 0.13) * 2;
    if (p <= 0 || p >= 1) continue;
    const end = cx - radius * 0.5;
    const endY = cy + Math.cos(t + i) * radius * 0.45;
    for (let n = 0; n < 14; n++) {
      const u = Math.max(0, p - n * 0.018);
      ctx.globalAlpha = (1 - n / 14) * Math.sin(p * Math.PI);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(left + (end - left) * u, y + (endY - y) * u * u * (3 - 2 * u), n ? 1 : 2.5, 0, tau);
      ctx.fill();
    }
  }
  // Rotating sections of a twisted torus, projected onto the preview plane.
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.23);
  ctx.lineWidth = 1.15;
  for (let i = 0; i < 72; i++) {
    const a = tau * i / 72;
    const twist = a * 3 + t * 1.3;
    const r = radius * (0.65 + Math.cos(twist) * 0.13);
    ctx.strokeStyle = `hsl(${228 + 38 * Math.sin(a - t * 0.65)} 92% 69%)`;
    ctx.globalAlpha = 0.57 + 0.32 * Math.sin(twist);
    ctx.beginPath();
    ctx.ellipse(r * Math.cos(a), r * Math.sin(a), radius * 0.38, radius * 0.21, a + twist * 0.5, 0, tau);
    ctx.stroke();
  }
}

function repairing(ctx: Context, w: number, h: number, t: number) {
  const u = (t * 0.24) % 1;
  const head = u * 1.6 - 0.3;
  const fade = Math.min(1, (1 - u) * 9);
  const x = (v: number) => (0.1 + 0.8 * v) * w;
  const path = (v: number) => h * (0.5 + 0.26 * Math.cos(v * tau * 1.5));
  const drift = (v: number) => h * 0.15 * Math.sin(v * tau * 5) * Math.sin(v * Math.PI);
  for (let i = 0; i <= 16; i++) {
    ctx.fillStyle = "#94a3b855";
    for (let j = 0; j < 7; j++) ctx.fillRect(x(i / 16), h * (0.14 + 0.12 * j), 1.5, 1.5);
  }
  ctx.strokeStyle = "#fb7185";
  ctx.globalAlpha = 0.55;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  for (let i = 0; i <= 120; i++) ctx.lineTo(x(i / 120), path(i / 120) + drift(i / 120));
  ctx.stroke();
  ctx.setLineDash([]);
  const color = ctx.createLinearGradient(x(0), 0, x(1), 0);
  color.addColorStop(0, "#a78bfa");
  color.addColorStop(1, "#2dd4bf");
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.globalAlpha = fade;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= 120; i++) {
    const v = i / 120;
    ctx.lineTo(x(v), path(v) + drift(v) * Math.max(0, Math.min(1, (v - head) * 8)));
  }
  ctx.stroke();
  for (let i = 0; i <= 8; i++) {
    const v = i / 8;
    const k = Math.max(0, Math.min(1, (v - head) * 8));
    ctx.save();
    ctx.translate(x(v), path(v) + drift(v) * k);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-4, -4, 8, 8);
    ctx.restore();
  }
  if (head > 0 && head < 1) {
    ctx.beginPath();
    ctx.arc(x(head), path(head), 5, 0, tau);
    ctx.fill();
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(x(head), path(head), 14, 0, tau);
    ctx.fill();
  }
}

const visuals = { planning, authoring, repairing };

export function ProductionVisual({ phase }: { phase: keyof typeof visuals }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const visible = useInView(ref);
  const reduced = useReducedMotion();
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !visible) return;
    let request = 0, last = -Infinity;
    const draw = (now: number) => {
      if (!reduced) request = requestAnimationFrame(draw);
      if (!reduced && now - last < 1000 / 30) return;
      last = now;
      const w = canvas.width / 2, h = canvas.height / 2;
      ctx.save();
      ctx.scale(2, 2);
      ctx.clearRect(0, 0, w, h);
      visuals[phase](ctx, w, h, reduced ? 2.5 : now / 1000);
      ctx.restore();
    };
    const resize = new ResizeObserver(() => {
      canvas.width = canvas.clientWidth * 2;
      canvas.height = canvas.clientHeight * 2;
      if (reduced) draw(performance.now());
    });
    resize.observe(canvas);
    if (!reduced) request = requestAnimationFrame(draw);
    return () => { resize.disconnect(); cancelAnimationFrame(request); };
  }, [phase, reduced, visible]);
  return <canvas ref={ref} aria-hidden="true" className="h-36 w-full @min-[32rem]/board:h-48 @min-[48rem]/board:h-56" />;
}
