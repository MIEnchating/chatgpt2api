// All points use the same 300-unit-high camera plane, including the pointer.
const { sin, cos, min, max, PI } = Math;
const rings = 144, strands = 48;
const count = rings * strands;
const colors = ["#5d58ff", "#8271ff", "#b495ff", "#ffc3da", "#ffe0aa", "#fff6df", "#d2ffff", "#71f6ed", "#54b9ff"];
const warm = ["#f45a67", "#ff826a", "#ffb054", "#ffd578", "#ffeeab", "#fff6df", "#ffdbce", "#ff9bb6", "#ff718b"];

// Read only the two-digit typesetting mask, never a frame from the user's video.
function numeral(shot: number) {
  const mask = document.createElement("canvas");
  mask.width = 320;
  mask.height = 200;
  const ink = mask.getContext("2d")!;
  ink.font = "900 248px Arial, sans-serif";
  ink.textAlign = "center";
  ink.fillText(String(shot).padStart(2, "0"), 160, 186);
  const alpha = ink.getImageData(0, 0, 320, 200).data;
  const pixels: number[] = [];
  for (let i = 0; i < alpha.length; i += 4) {
    if (alpha[i + 3] > 128) pixels.push(i / 4);
  }
  return pixels;
}

type Point = { x: number; y: number };
export type Stage = "planning" | "writing" | "authoring" | "repairing" | "inspection" | "export";

export function createParticleStage(ctx: CanvasRenderingContext2D) {
  const points = Array.from({ length: count }, (_, i) => ({
    u: (i % rings) * 2 * PI / rings,
    v: Math.floor(i / rings) * 2 * PI / strands,
    seed: (i * 0.61803398875) % 1,
    depth: sin(i * 47.3),
    x: 0, y: 0, dx: 0, dy: 0,
  }));
  let lastShot: number | undefined;
  let lastTime = 0;
  let scatter = 0;

  return function draw(width: number, now: number, phase: Stage, shot: number | undefined,
    pointer: Point | null) {
    const t = now / 1000;
    const dt = min(0.08, (now - lastTime) / 1000);
    const snap = !lastTime;
    lastTime = now;
    const compact = width < 550;
    const hasShot = shot !== undefined;
    const repair = phase === "repairing";
    const palette = repair ? warm : colors;
    if (shot !== lastShot) {
      if (hasShot) {
        const pixels = numeral(shot);
        for (const p of points) {
          const index = pixels[Math.floor(p.seed * pixels.length)];
          p.dx = index % 320 - 160;
          p.dy = Math.floor(index / 320) - 100;
        }
      }
      lastShot = shot;
      scatter = snap ? 0 : 1;
    }
    scatter *= Math.exp(-dt * 12);
    const center = hasShot && !compact ? width * 0.235 : 0;
    const scale = hasShot ? (compact ? 0.7 : min(1.1, width / 660)) : min(1, width / 400);
    const top = hasShot && compact ? -53 : 0;
    ctx.fillStyle = "#06080f";
    ctx.fillRect(-width / 2, -150, width, 300);
    const light = ctx.createRadialGradient(center, top, 0, center, top, 320);
    light.addColorStop(0, repair ? "#592533" : "#1e2553");
    light.addColorStop(0.56, repair ? "#241423" : "#111631");
    light.addColorStop(1, "#06080f");
    ctx.fillStyle = light;
    ctx.fillRect(-width / 2, -150, width, 300);

    const progress = snap ? 1 : 1 - Math.exp(-dt * 19);
    const yaw = sin(t * 0.81) * 0.25;
    const sweep = 200 * sin(t * 1.8);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const p of points) {
      const { u, v, seed, depth } = p;
      let x: number, y: number, z: number;
      if (hasShot) {
        // Fine depth layers turn together, while loose particles stream into the glyphs.
        const flow = 0.5 + 0.5 * cos(seed * 100 + t * 1.5);
        const loose = u < 0.56 ? flow * flow : 0;
        z = depth * 15 + sin(p.dx * 0.03 + t) * 8;
        x = p.dx * cos(yaw) + z * sin(yaw) + 135 * loose * depth;
        y = p.dy + sin(t * 1.5 + p.dx * 0.024) * 5 + z * 0.16 + loose * 100 * cos(v + t);
      } else {
        // A toroidal surface unfurls into a double wave as production starts.
        const angle = u + t * 0.36;
        const twist = v + 3 * u + t * 0.6;
        const r = 88 + 31 * cos(twist) + 16 * sin(5 * angle - t * 1.5);
        x = r * cos(angle);
        y = r * sin(angle);
        z = 39 * sin(twist) + 26 * cos(3 * angle + t);
        if (phase === "planning") {
          const pitch = 0.56 + 0.46 * sin(t * 0.72);
          y = y * cos(pitch) + z * sin(pitch);
          x += z * 0.48;
        } else {
          x = (u / PI - 1) * min(width * 0.47, 370);
          y = 66 * sin(2 * u + t) + 42 * cos(v + t) * cos(3 * u + t * 0.4);
        }
      }

      let tx = center + scale * (x + scatter * 95 * depth);
      let ty = top + scale * (y + scatter * 75 * sin(u + v));
      if (pointer) {
        const dx = tx - pointer.x, dy = ty - pointer.y;
        const push = max(0, 1 - (dx * dx + dy * dy) / 3600) ** 3;
        tx += dx * push * 1.8;
        ty += dy * push * 1.8;
      }
      const mx = (tx - p.x) * progress;
      const my = (ty - p.y) * progress;
      p.x += mx;
      p.y += my;
      const hue = 0.5 + 0.49 * sin(0.013 * x + 0.011 * y + 0.008 * z + t * 0.62);
      const shine = repair ? max(0, 1 - Math.abs(x - sweep) / 24) : 0;
      const intensity = 0.5 + 0.5 * sin(u * 7 + v * 3 + t * 1.5);
      const size = (0.8 + intensity * 0.63 + seed * 0.77 + shine) * scale;
      ctx.fillStyle = palette[Math.floor(hue * palette.length)];
      ctx.globalAlpha = min(1, (hasShot ? 0.5 : 0.42 + z * 0.004) + seed * 0.29 + shine);
      ctx.fillRect(p.x, p.y, size, size);
      if (scatter > 0.04) {
        ctx.globalAlpha *= 0.28;
        ctx.fillRect(p.x - mx * 0.18, p.y - my * 0.18, size, size);
        ctx.fillRect(p.x - mx * 0.36, p.y - my * 0.36, size, size);
      }
      if ((intensity > 0.99 && depth > 0.75) || shine > 0.85) {
        ctx.globalAlpha = 0.15;
        ctx.fillRect(p.x - 2 * size, p.y, size * 5, 1);
        ctx.fillRect(p.x, p.y - 2 * size, 1, size * 5);
      }
    }
    ctx.restore();
  };
}
