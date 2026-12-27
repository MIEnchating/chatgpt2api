const { sin, cos, min, PI } = Math;
type Point = { x: number; y: number };

// The camera plane is 300 units high. Keep the illustration clear of the shot caption.
export function drawProductionScene(ctx: CanvasRenderingContext2D, width: number, t: number,
  phase: "writing" | "repairing", shot: number | undefined, pointer: Point | null) {
  ctx.clearRect(-width / 2, -150, width, 300);
  ctx.save();
  const scale = min(1.08, width / 380);
  ctx.scale(scale, scale);
  const tilt = pointer ? pointer.x / width : 0;
  if (phase === "writing") drawFilmStrip(ctx, t, shot ?? 1, tilt);
  else drawCurve(ctx, t, tilt);
  ctx.restore();
}

function drawFilmStrip(ctx: CanvasRenderingContext2D, t: number, shot: number, tilt: number) {
  const skies = [["#48397b", "#fa8f83"], ["#174779", "#89dfdc"], ["#714071", "#fbb060"]];
  ctx.rotate(-.1 + .035 * sin(t) + tilt * .15);
  for (let i = 2; i >= 0; i--) {
    ctx.save();
    ctx.translate(12 - 15 * i, 8 - i * 12 + 4 * sin(t * 1.6 + i));
    ctx.rotate(-i * .068);
    ctx.beginPath();
    ctx.roundRect(-126, -80, 252, 160, 8);
    ctx.fillStyle = "#111223";
    ctx.fill();
    ctx.strokeStyle = "#efebff66";
    ctx.stroke();
    ctx.fillStyle = "#dddff7";
    for (let x = -115; x < 116; x += 15) {
      ctx.fillRect(x, -75, 7, 5);
      ctx.fillRect(x, 70, 7, 5);
    }
    const [dark, bright] = skies[(shot + i) % skies.length];
    const sky = ctx.createLinearGradient(0, -65, 0, 42);
    sky.addColorStop(0, dark);
    sky.addColorStop(1, bright);
    ctx.beginPath();
    ctx.rect(-120, -64, 240, 128);
    ctx.clip();
    ctx.fillStyle = sky;
    ctx.fillRect(-120, -64, 240, 128);
    ctx.fillStyle = "#fff1c6";
    ctx.beginPath();
    ctx.arc(48 * sin(shot * 2) + tilt * 18, -13 + 7 * cos(t * .7), 23, 0, 2 * PI);
    ctx.fill();
    for (let layer = 0; layer < 4; layer++) {
      ctx.beginPath();
      ctx.moveTo(-120, 64);
      for (let x = -120; x <= 120; x += 2) {
        const u = x / 31 + (layer + 1) * (t * .09 + tilt * .6) + layer * 4 + shot;
        ctx.lineTo(x, 9 + layer * 12 + 12 * sin(u) + 6 * cos(2 * u) + 2 * sin(u * 7));
      }
      ctx.lineTo(120, 64);
      ctx.fillStyle = [dark + "80", dark, "#252444", "#11182f"][layer];
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawCurve(ctx: CanvasRenderingContext2D, t: number, tilt: number) {
  for (let y = -96; y <= 96; y += 16) {
    for (let x = -160; x <= 160; x += 16) {
      ctx.fillStyle = "#b7e3ee45";
      ctx.fillRect(x, y, 1.6, 1.6);
    }
  }
  const dx = sin(t * .9) * 44 + tilt * 45;
  const dy = 82 + cos(t * 1.2) * 22;
  const anchors = [[-140, 60], [-60 + dx, -dy], [60 + dx, dy], [140, -60]];
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#85baca";
  ctx.beginPath();
  ctx.moveTo(-140, 60);
  ctx.lineTo(-60 + dx, -dy);
  ctx.moveTo(140, -60);
  ctx.lineTo(60 + dx, dy);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-140, 60);
  ctx.bezierCurveTo(-60 + dx, -dy, 60 + dx, dy, 140, -60);
  ctx.strokeStyle = "#71edce";
  ctx.stroke();
  for (const [x,y] of anchors) {
    ctx.fillStyle = "#112230";
    ctx.fillRect(x-5, y-5, 10, 10);
    ctx.strokeRect(x-5, y-5, 10, 10);
  }
  const u = .5 - .5 * cos(t * 1.65), v = 1 - u;
  const weights = [v ** 3, 3 * v * v * u, 3 * v * u * u, u ** 3];
  const at = (axis: number) => weights.reduce((sum, w, i) => sum + w * anchors[i][axis], 0);
  ctx.shadowBlur = 14;
  ctx.shadowColor = "#fff099";
  ctx.fillStyle = "#ffeab5";
  ctx.beginPath();
  ctx.arc(at(0), at(1), 7, 0, 2 * PI);
  ctx.fill();
}
