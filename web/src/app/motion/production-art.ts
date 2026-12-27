const { sin, cos, PI } = Math;

// Layered landscape for the planning title sequence, in a 300 unit viewport.
export function drawTitleSequence(ctx: CanvasRenderingContext2D, width: number, t: number) {
  const left = -width / 2;
  const sky = ctx.createLinearGradient(0, -150, 0, 100);
  sky.addColorStop(0, "#11152e");
  sky.addColorStop(.4, "#645685");
  sky.addColorStop(.66, "#f89287");
  sky.addColorStop(.82, "#ffd697");
  sky.addColorStop(1, "#7d6b9a");
  ctx.fillStyle = sky;
  ctx.fillRect(left, -150, width, 300);
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = `rgba(252,238,226,${.45 + .25 * sin(i + t)})`;
    ctx.fillRect(left + width * ((i * .618) % 1), -150 + 105 * ((i * .321) % 1), .9, .9);
  }
  const x = width * .22, y = -26 + 8 * cos(t * .32);
  const glow = ctx.createRadialGradient(x, y, 26, x, y, 143);
  glow.addColorStop(0, "#ffdf9bce");
  glow.addColorStop(1, "#fe765200");
  ctx.fillStyle = glow;
  ctx.fillRect(left, -150, width, 300);
  ctx.fillStyle = "#fff4c6";
  ctx.beginPath();
  ctx.arc(x, y, Math.min(width / 9, 35), 0, PI * 2);
  ctx.fill();
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(left, 150);
    for (let u = left; u <= -left + 2; u += 2) {
      const a = u / 43 + i * 1.7 + .12 * (1 + i) * sin(.24 * t);
      const ridge = 12 * sin(a) + 6 * cos(a * 3) + 2 * sin(a * 9) + cos(a * 19);
      ctx.lineTo(u, 35 + 13 * i - Math.abs((u - x) / width) * 111 + ridge);
    }
    ctx.lineTo(-left, 150);
    ctx.fillStyle = ["#ad657d", "#684b77", "#36315b", "#1a1a37"][i];
    ctx.fill();
  }
  const lake = ctx.createLinearGradient(0, 53, 0, 150);
  lake.addColorStop(0, "#bd7f95");
  lake.addColorStop(.45, "#655985");
  lake.addColorStop(1, "#1a1b3d");
  ctx.fillStyle = lake;
  ctx.fillRect(left, 53, width, 97);
  for (let i = 0; i < 115; i++) {
    const d = (i * 53 % 99) / 99;
    ctx.fillStyle = `rgba(255,214,149,${(1 - d) * .7})`;
    ctx.fillRect(x + (12 + 30 * d) * sin(i * 8 + t * .7), 53 + d * 98, 3 + (1 + sin(i + t)) * 7, 1);
  }
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#14152d";
    ctx.beginPath();
    ctx.moveTo(side * width * .51, 15);
    ctx.lineTo(side * width * .32, 60);
    ctx.lineTo(side * width * .22, 72);
    ctx.lineTo(side * width * .51, 83);
    ctx.fill();
  }
  const shade = ctx.createLinearGradient(left, 0, -left, 0);
  shade.addColorStop(0, "#0c1024eb");
  shade.addColorStop(.43, "#16133180");
  shade.addColorStop(.72, "#130f2600");
  ctx.fillStyle = shade;
  ctx.fillRect(left, -150, width, 300);
}

// Animate the composition planes and their keyframes independently of progress.
export function drawComposition(ctx: CanvasRenderingContext2D, width: number, t: number, step: number, shot = 0) {
  ctx.clearRect(-width / 2, -150, width, 300);
  ctx.save();
  const scale = Math.min(1.15, width / 340);
  ctx.scale(scale, scale);
  const hue = 171 + shot * 19 % 74;
  const active = Math.min(step, 2);
  const lift = 46 + 3 * Math.cos(t);
  const angle = .18 * sin(t * .48);
  // Project the grid and its keyframes through the same transform.
  for (let i = 0; i < 3; i++) {
    const focus = i === active;
    ctx.save();
    ctx.translate(0, (1 - i) * lift);
    ctx.scale(1, .44);
    ctx.rotate(-PI / 4 + angle);
    ctx.beginPath();
    ctx.roundRect(-98, -74, 196, 148, 9);
    const plane = ctx.createLinearGradient(-98, -74, 98, 74);
    plane.addColorStop(0, `hsla(${hue + i * 23},85%,63%,${focus ? .88 : .2})`);
    plane.addColorStop(1, focus ? "#4157bead" : "#577ffe0d");
    ctx.fillStyle = plane;
    ctx.fill();
    ctx.strokeStyle = focus ? "#c6f6ff" : "#96c3ff70";
    ctx.lineWidth = focus ? 2.4 : 1.2;
    ctx.stroke();
    ctx.clip();
    ctx.strokeStyle = "#cbf1ff33";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let a = -80; a <= 80; a += 20) {
      ctx.moveTo(-98, a); ctx.lineTo(98, a);
      ctx.moveTo(a, -74); ctx.lineTo(a, 74);
    }
    ctx.stroke();
    if (focus) {
      const travel = .5 - .5 * cos(t * 1.45);
      const path = (u: number) => 100 * u - 50 + 22 * sin(2 * PI * u);
      ctx.beginPath();
      for (let j = 0; j <= 80; j++) ctx.lineTo(160 * j / 80 - 80, path(j / 80));
      ctx.strokeStyle = "#befff3";
      ctx.lineWidth = 3;
      ctx.stroke();
      for (const u of [0, .5, 1, travel]) {
        ctx.save();
        ctx.translate(160 * u - 80, path(u));
        ctx.rotate(PI / 4 - angle);
        ctx.scale(1, 1 / .44);
        ctx.beginPath();
        ctx.arc(0, 0, u === travel ? 6 : 3, 0, PI * 2);
        ctx.fillStyle = u === travel ? "#ffefaa" : "#ecffff";
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}
