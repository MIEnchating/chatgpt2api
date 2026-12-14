import { drawCrystal, drawFilamentSurface } from "./optics.js";

export function motionCamera(scene) {
  if (scene.camera) return scene.camera;
  const close = scene.frame === "macro";
  switch (scene.shape) {
    case "fieldVortex": return [-32,8,close ? 1.65 : 0.89];
    case "fieldWave": return [38,59,close ? 1.72 : 1.15];
    case "silk": return [12,0,close ? 1.7 : 1];
    case "bloom": return [-8,14,close ? 1.04 : 0.86];
    case "voxelSphere": return [19,-22,close ? 1.77 : 1.04];
    case "voxelCloud": return [0,8,close ? 1.54 : 1];
    case "voxelWall": return [-32,24,close ? 1.7 : 1];
    case "voxelTunnel": return [0,0,close ? 1.4 : 1];
    default: return [0,0,1];
  }
}

// All cues use local time so retiming a shot also retimes its foley.
export function motionCues(scene, end = false) {
  if (scene.cues) return scene.cues;
  switch (scene.shape) {
    case "voxelCloud": return [0, 0.18, 0.38];
    case "voxelSphere": return [0, 0.29, 0.53];
    case "voxelTunnel": return [0, 0.33, 0.52, 0.81];
    case "voxelWall": return [0, 0.32, 0.53];
    case "silk": return [0, 0.42, 0.76];
    case "bloom": return [0, 0.35, 0.72];
    case "signal": return end && scene.title ? [0.08, 0.26, 0.39, 0.54, 0.78] : [0.08, 0.32, 0.58, 0.86];
    case "fieldWave": return [0, 0.24, 0.44, 0.62, 0.78];
    case "fieldVortex": return [0, 0.32, 0.64];
    case "typeBounce": {
      const count = [...scene.title].length;
      return Array.from({ length: count }, (_, i) => 0.23 + 0.28 * i / Math.max(1, count - 1));
    }
    case "typeEcho": return [0, 0.23, 0.46, 0.69];
    case "typeFocus": return [0, 0.51, 0.93];
    case "lockup": return [0, 0.19, 0.47, 0.96];
    default: return [0];
  }
}

// A short attack, followed by a damped mechanical rebound. Use seconds for
// the spring and normalised time for the edit so cuts always meet at rest.
export function motionImpulse(scene, u, duration) {
  let amplitude = 0;
  for (const cue of motionCues(scene)) {
    const age = (u-cue)*duration;
    if (age <= 0 || age > 1.5) continue;
    amplitude += 1.8*Math.sin(16*age)*Math.exp(-6.8*age);
  }
  const stop = Math.min(1,(1-u)*duration*7);
  return Math.min(1.35,amplitude)*stop*stop*(3-2*stop);
}

export function drawImprint(g, w, h, film, time, index, ink, accent) {
  const pad = n => String(n).padStart(2, "0");
  const margin = 36, right = w-margin, y = h-margin;
  const frame = Math.min(film.seconds * film.fps - 1, Math.round(time * film.fps));
  const sec = Math.floor(frame / film.fps);
  const x0 = margin + 148, span = w - 2*margin - 292;
  const alpha = g.globalAlpha;
  g.save();
  g.translate(0,0.5);
  g.textAlign = "left";
  g.shadowBlur = 0;
  g.textBaseline = "middle";
  g.font = '500 11px "IBM Plex Mono", monospace';
  g.letterSpacing = "1.65px";
  g.fillStyle = g.strokeStyle = ink;
  g.globalAlpha = alpha * 0.72;
  g.fillText(film.imprint, margin+45, margin, w*0.5-72);
  g.fillText("TC  " + pad(Math.floor(sec/60)) + ":" + pad(sec%60) + ":" + pad(frame%film.fps), margin, y);
  g.textAlign = "right";
  g.fillText(pad(index+1) + "   /   " + pad(film.scenes.length), right, margin);
  g.fillText(film.fps + " FPS", right, y);
  g.globalAlpha = alpha * 0.28;
  g.fillRect(x0,y,span,0.85);
  for (let i = 0; i <= film.seconds; i++) {
    const tick = i%5 === 0 ? 9 : 4;
    g.fillRect(x0 + span*i/film.seconds,y-tick/2,0.9,tick);
  }
  g.globalAlpha = alpha * 0.8;
  g.fillRect(x0,y,span*time/film.seconds,1);
  g.fillStyle = accent;
  g.fillRect(x0+span*time/film.seconds-1,y-5,2,11);
  for (let i = -3; i <= 3; i++) {
    const size = (24 - 6*Math.abs(i)) * (0.8 + 0.2*Math.cos(time*film.bpm*Math.PI/30 - i));
    g.fillRect(margin+(i+3)*4.6,margin-size/2,2.6,size);
  }
  g.restore();
}

// Compose around the measured glyphs. Advance each letter on its own clock,
// keeping the original kerning and the full ascender/descender safe area.
export function drawSceneTitle(g, w, h, film, index, u, ink, accent) {
  const scene = film.scenes[index];
  if (!scene.title || scene.shape === "voxelText") return;
  const { min, max, sin, PI } = Math;
  const clamp = n => min(1,max(0,n));
  const smooth = n => clamp(n)**2*(3-2*clamp(n));
  const end = index+1 === film.scenes.length;
  const { title, shape, frame } = scene;
  const closing = shape === "signal" && end;
  const split = frame === "split" || !frame;
  const stacked = w < h*1.16;
  const poster = frame === "poster";
  const center = closing || poster || frame === "center";
  const left = !center && !(split && stacked);
  const tunnel = shape === "voxelTunnel";
  const base = center ? (poster ? 250 : closing ? 156 : 137) : split ? 123 : 83;
  const width = shape === "silk" && frame === "center" ? min(248,w*0.43)
    : w*(center ? (poster ? 0.9 : 0.64) : split && !stacked ? 0.38 : stacked ? 0.76 : 0.36);
  const serif = film.font === "serif";
  const mono = film.font === "monospace";
  const punct = title.length > 1 && title.endsWith(".") && !mono;
  const body = punct ? title.slice(0,-1) : title;
  const letters = [...new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(body)].map(s => s.segment);
  const gap = mono ? 0 : serif ? -1 : -2.6;
  const start = closing ? 0.5 : shape === "silk" ? 0.14 : film.scenes[index-1]?.shape.startsWith("voxel") ? (tunnel ? 0.31 : 0.23) : 0.18;
  const span = closing ? 0.18 : tunnel ? 0.095 : 0.14;
  const opacity = g.globalAlpha;
  const scale = g.getTransform().a;
  g.save();
  g.font = serif ? 'italic 400 100px "Instrument Serif", serif' : mono ? '500 100px "IBM Plex Mono", monospace'
    : (poster ? 840 : closing ? 525 : 600) + ' 100px "Inter Tight", sans-serif';
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  const metrics = g.measureText(body);
  const length = metrics.width + gap*(letters.length-1);
  const extent = length + (punct ? 23 : 0);
  const size = min(base/100,width/max(1,extent));
  const x = left ? w*0.065 : w*0.5-size*extent/2;
  const y = center || (split && !stacked) ? h/2 : split ? h*0.76 : h-(scene.caption ? 166 : 128);
  const baseline = (metrics.actualBoundingBoxAscent-metrics.actualBoundingBoxDescent)*0.5;
  const background = scene.background?.[0] || (film.style === "paper" ? "#f1ebdd" : "#090a0e");
  const luma = [1,3,5].reduce((sum, n, k) => sum+parseInt(background.slice(n,n+2),16)*[0.21,0.72,0.07][k],0);
  const light = luma < 128 ? 253 : 18;
  const shade = f => "rgb("+[1,3,5].map(k=>Math.round(light*(1-f)+parseInt(ink.slice(k,k+2),16)*f)).join(",")+")";
  const enter = n => 1-(1-clamp((u-start-n*span)/0.22))**4;
  const leave = n => end ? 0 : smooth((u-0.77-n*0.075)/0.13);
  if ((shape === "silk" || shape === "bloom") && center) {
    g.save();
    g.globalAlpha = opacity*enter(0)*(1-leave(1));
    g.translate(w/2,y);
    g.scale(size*extent*0.92,158*size);
    const shade = g.createRadialGradient(0,0,0,0,0,1);
    shade.addColorStop(0,background);
    shade.addColorStop(0.59,background+"e0");
    shade.addColorStop(1,background+"00");
    g.fillStyle = shade;
    g.fillRect(-1,-1,2,2);
    g.restore();
  }
  g.translate(x,y);
  g.scale(size,size);
  const sheen = g.createLinearGradient(0,-46,0,55);
  sheen.addColorStop(0,shade(0.04));
  sheen.addColorStop(0.6,shade(0.11));
  sheen.addColorStop(1,shade(0.48));
  g.fillStyle = sheen;
  for (let k=0; k<letters.length; k++) {
    const f = k/max(1,letters.length-1);
    const a = enter(f), b = leave(f), visibility = a*(1-b);
    if (visibility < 0.001) continue;
    const letter = letters[k];
    const pos = g.measureText(letters.slice(0,k+1).join("")).width - g.measureText(letter).width + k*gap;
    const shift = 1-a;
    const tracking = tunnel ? -0.56*shift + 0.83*b : 0.18*shift + 0.09*b;
    g.save();
    g.globalAlpha = opacity*visibility;
    if (visibility < 0.94) g.filter = "blur("+min(22,(1-visibility)*11*size*scale)+"px)";
    g.translate(pos+tracking*(pos-(left ? 0 : extent/2)),baseline+(tunnel ? 0 : (shift-b)*40));
    if (tunnel) g.scale(1+tracking,1+tracking);
    g.fillText(letter,0,0);
    g.restore();
  }
  if (punct) {
    const a = closing ? smooth((u-0.54)/0.24) : enter(1.08);
    const b = leave(1);
    const r = closing ? 7.75+sin(PI*a)*1.3 : 7.75*a*(1-b)*(1+sin(PI*a)*0.7);
    if (r>0 && (!closing || u>=0.54)) {
      const px = closing ? extent/2+(length+12-extent/2)*a : length+12;
      const py = closing ? (baseline-r)*a-106*sin(PI*a) : baseline-r-42*(1-a);
      g.globalAlpha = opacity;
      g.fillStyle = accent;
      g.beginPath();
      g.arc(px,py,r,0,PI*2);
      g.fill();
      if (closing && a === 1) {
        const decay = clamp((u-0.78)/0.21);
        g.globalAlpha = opacity*(1-decay)**2*0.8;
        g.lineWidth = 1;
        g.strokeStyle = accent;
        g.beginPath();
        g.arc(px,py,r+82*decay,0,PI*2);
        g.stroke();
      }
    }
  }
  g.restore();
}

// The previous shot can expose the same crystal through the departing mesh.
export function drawBloom(g, w, h, film, i, u, cuts, ink, accent, time) {
  const { min, max } = Math;
  const clamp = v => min(1,max(0,v));
  const smooth = v => clamp(v)**2*(3-2*clamp(v));
  const scene = film.scenes[i];
  const { title, frame } = scene;
  const duration = cuts[i+1]-cuts[i];
  g.save();
  const previous = film.scenes[i-1];
  const first = previous?.shape !== "bloom";
  const from = first ? [16,-12,0.88] : motionCamera(previous);
  const punch = motionImpulse(scene,u,duration);
  const macro = frame === "macro";
  const split = title && (!frame || frame === "split");
  const stacked = w<h*1.16;
  if (split) {
    g.translate(stacked ? 0 : w*0.215,stacked ? -h*0.16 : 0);
    g.scale(0.7,0.7);
  }
  const camera = motionCamera(scene).map((v,j)=>u===1 ? v : from[j]+(v-from[j])*smooth(u));
  const arc = smooth((u-0.18)/0.33)-smooth((u-0.57)/0.32);
  camera[0] -= (macro ? 42 : 12)*arc;
  camera[1] -= (macro ? 22 : 7)*arc;
  camera[2] *= 1+arc*(macro ? 1.12 : 0.11);
  const opening = first ? 1-(1-min(1,u*2.34))**4 : 1;
  const end = i === film.scenes.length-1;
  const clock = end ? time-duration*max(0,u-0.78)**2/0.44 : time;
  drawCrystal(g,camera,opening,clock,punch,ink,accent);
  g.restore();
}

export function drawKinetic(g, w, h, film, i, u, cuts, ink, accent) {
  const scene = film.scenes[i], next = film.scenes[i+1];
  const { title, caption, frame, shape } = scene;
  const { PI, sin, cos, exp, abs, max, min } = Math;
  const tau = 2*PI;
  const clamp = x => min(1, max(0,x));
  const smooth = x => clamp(x)**2 * (3 - 2*clamp(x));
  const ease = x => 1 - (1-clamp(x))**4;
  const cues = motionCues(scene, !next);
  const alpha = g.globalAlpha;
  const radius = Math.hypot(w,h)/2;
  const cx = w/2, cy = h/2;
  const duration = cuts[i+1] - cuts[i];
  const pixel = g.getTransform().a;
  const end = !next;

  function disk(x, y, r, color, opacity = 1, stroke = 0) {
    if (r <= 0 || opacity <= 0) return;
    g.globalAlpha = alpha * clamp(opacity);
    g.beginPath();
    g.arc(x, y, r, 0, tau);
    if (stroke) {
      g.lineWidth = stroke;
      g.strokeStyle = color;
      g.stroke();
    } else {
      g.fillStyle = color;
      g.fill();
    }
  }

  function glow(x, y, r, color, opacity) {
    const halo = g.createRadialGradient(x,y,0,x,y,r);
    halo.addColorStop(0, color);
    halo.addColorStop(0.35, color+"55");
    halo.addColorStop(1, color+"00");
    disk(x,y,r,halo,opacity);
  }

  function micro(text, x, y, opacity, width = w*0.76) {
    if (!text || opacity <= 0) return;
    g.save();
    g.globalAlpha = alpha * clamp(opacity);
    g.fillStyle = ink;
    g.font = '500 12px "IBM Plex Mono", monospace';
    g.letterSpacing = "2.3px";
    g.textBaseline = "middle";
    g.textAlign = "center";
    g.fillText(text, x, y, width);
    g.restore();
  }

  function sparks(t, spread, count) {
    if (t >= 1.04) return;
    for (let j = 0; j < count; j++) {
      const v = (j*0.61803399) % 1;
      const progress = clamp((t-v*0.19)*1.23);
      const dist = spread*(0.38+0.62*((j*0.3171)%1));
      const a = j*2.39996+0.2*sin(j*5);
      const r = dist * ease(progress);
      const tail = dist * 0.23 * (1-progress)**3 * min(1,progress*28);
      g.globalAlpha = alpha * 0.8 * (1-progress)**1.6 * min(1,progress*24);
      g.strokeStyle = j%3 ? accent : ink;
      g.lineWidth = 0.6 + 1.6*v;
      g.beginPath();
      g.moveTo(cos(a)*r,sin(a)*r);
      g.lineTo(cos(a)*(r-tail-1),sin(a)*(r-tail-1));
      g.stroke();
    }
  }

  // Several decaying string modes share fixed endpoints. Each pluck launches
  // two travelling waves, then their reflected phases fan out into harmonics.
  function signal() {
    const closing = end && title;
    const intro = film.scenes[i-1]?.shape === "silk" ? 1 : ease(u*6);
    const retract = closing ? smooth((u-0.38)/0.16) : smooth((u-0.81)/0.16);
    const reach = min(w*(frame === "macro" ? 0.63 : 0.355), 640) * intro * (1-retract);
    const releases = cues.map(t => (u-t)*duration).filter(t => t >= 0);
    const last = releases.at(-1) ?? 1;
    const hit = exp(-last*6);
    const level = (0.59+0.62*smooth(u*1.8))*intro*(1-retract)*min(1,duration/2.35);
    const opacity = intro*(1-retract);
    const half = min(234, w*0.28);
    const rotation = (smooth((u-0.32)/0.32)-smooth((u-0.64)/0.16))*-0.18;
    g.save();
    g.rotate(rotation);
    g.lineWidth = 0.8;
    g.strokeStyle = ink;
    g.globalAlpha = alpha*0.18*opacity;
    g.beginPath();
    g.moveTo(-reach,0);
    g.lineTo(reach,0);
    g.stroke();
    for (let k = -40; k <= 40; k++) {
      const length = k%10 ? 3 : 12;
      g.fillStyle = ink;
      g.fillRect(k*reach/40,-length/2,0.85,length);
    }
    for (const side of [-1,1]) {
      disk(side*reach,0,9+hit*12,ink,opacity*0.46,1);
      disk(side*reach,0,2.8,ink,opacity);
    }
    for (let j = 0; j < releases.length; j++) {
      const t = releases[j];
      disk(0,0,half*(0.02 + 1.64*(1-exp(-t*2.1))),j%2 ? ink : accent,exp(-t*2.8)*0.72*opacity,0.95);
    }
    function displacement(x, strand) {
      let y = 0;
      for (let j = 0; j < releases.length; j++) {
        const t = releases[j];
        const phase = 10*t + strand*1.7;
        const wave = exp(-16*(abs(x)-t*1.75)**2);
        y += (j%2 ? 1 : -1) * exp(-1.67*t) * (
          0.74*sin(phase)*cos(PI*x*0.5) +
          0.38*sin(phase*1.8+0.67*strand)*sin(PI*x*2) +
          0.22*sin(phase*2.8+strand)*cos(PI*x*3.5) +
          0.15*sin(phase*3.6)*sin(PI*x*5) +
          0.39*wave*cos(PI*x*0.5)*sin(6*phase)
        );
      }
      return half * level * y;
    }
    for (let j = 40; j >= 0; j--) {
      const strand = j/40;
      g.beginPath();
      for (let k = 0; k <= 260; k++) {
        const x = k/130-1;
        g.lineTo(x*reach,displacement(x,-strand*(0.22+u*1.75)));
      }
      g.lineWidth = j === 0 ? 2.1 : j%5 ? 0.82 : 1.24;
      g.globalAlpha = alpha*opacity*(j === 0 ? 1 : (0.44-0.3*strand)*(j%5 ? 0.62 : 1));
      g.strokeStyle = j === 0 || j > 20 ? ink : accent;
      g.stroke();
    }
    const dy = displacement(0,0);
    g.restore();
    const pulseY = dy*cos(rotation), pulseX = -dy*sin(rotation);
    const ball = 9+8*hit+retract*(closing ? 2 : 5);
    if (closing && u>=0.54) {
      for (const at of cues) {
        if (at < 0.54 || at>u) continue;
        const age = (u-at)*duration;
        disk(0,0,(0.2+1.21*(1-exp(-age*2.5)))*half,ink,0.29*exp(-5.4*age),0.93);
      }
    }
    if (!closing || u<0.54) {
      glow(pulseX,pulseY,ball*6,accent,0.5*(1-retract));
      disk(pulseX,pulseY,ball+7,accent,0.48*(1-retract),0.9);
      disk(pulseX,pulseY,ball,accent);
      disk(pulseX,pulseY,ball*0.45,ink,hit);
    }
    if (!closing) micro(title,0,-min(242,h*0.34),opacity*0.82);
    micro(caption,0,closing ? 130 : min(250,h*0.35),0.7*(closing ? ease((u-0.68)*5) : opacity));
    if (next && u > 0.92) {
      const expand = ((u-0.92)/0.08)**2.7;
      const r = expand*radius*1.24;
      disk(0,0,r+7,accent,0.8);
      disk(0,0,r,next.background?.[0] || ink);
    }
  }

  function lettering() {
    const focus = shape === "typeFocus";
    const lockup = shape === "lockup";
    const echo = shape === "typeEcho";
    const serif = focus || lockup;
    const mark = serif && /[.。]$/.test(title);
    const text = mark ? title.slice(0,-1) : title;
    const glyphs = [...text];
    const face = serif ? 'italic 400 200px "Instrument Serif", serif' : '900 200px "Inter Tight", sans-serif';
    g.font = face;
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.lineJoin = "round";
    const gap = serif ? -2 : -6;
    const metrics = g.measureText(text);
    const body = metrics.width + (glyphs.length-1)*gap;
    const full = body + (mark ? 40 : 0);
    const cap = max(1,metrics.actualBoundingBoxAscent);
    const tall = cap+metrics.actualBoundingBoxDescent;
    const width = w * (frame === "macro" ? 0.92 : frame === "poster" ? 0.8 : frame === "split" ? 0.47 : 0.7);
    const fit = min(width/max(1,full), (lockup ? 146 : echo ? 199 : 168)/max(tall,134));
    const base = (cap - metrics.actualBoundingBoxDescent)*0.5 + (lockup && caption ? 19/fit : 0);
    const positions = glyphs.map((c,k) => g.measureText(glyphs.slice(0,k+1).join("")).width - g.measureText(c).width + k*gap - full/2);
    const hold = end && !(lockup && mark);
    const out = hold ? 0 : smooth((u-(lockup ? 0.89 : 0.8))/(lockup ? 0.1 : 0.2));
    const center = frame === "split" ? -0.21*w : 0;
    g.save();
    g.translate(center, 0);

    if (lockup) {
      sparks(u/0.47,radius*1.12,140);
      const arrive = ease(u/0.23);
      glow(0,0,320,accent,(1-arrive)*0.5);
      if (caption) {
        g.save();
        g.fillStyle = ink;
        g.globalAlpha = alpha*arrive*(1-out);
        g.font = '450 49px "Inter Tight", sans-serif';
        g.letterSpacing = "-1.6px";
        g.textAlign = "center";
        g.beginPath();
        const y = -0.5*fit*tall - 8;
        g.rect(-width/2,y-65,width,72);
        g.clip();
        g.fillText(caption,0,y+(1-arrive)*70,width);
        g.restore();
      }
    }
    if (shape === "typeBounce") {
      sparks(u/0.6,radius*0.86,74);
      const spread = ease(u*3.5);
      const line = base*fit;
      const retreat = smooth((u-0.48)/0.25);
      g.fillStyle = ink;
      g.globalAlpha = alpha*0.53*(1-retreat);
      g.fillRect(-w*0.5*spread,line,w*spread,1);
      for (let k = 0; k < glyphs.length; k++) {
        const age = u - cues[k];
        if (age < 0 || age > 0.27) continue;
        const x = fit*(positions[k] + g.measureText(glyphs[k]).width/2);
        for (let j = 0; j < 12; j++) {
          const t = age/0.27, s = sin(j*375+k);
          disk(x+sin(j*12.1+k)*90*t, line-128*t*(1-t)*(1+s*0.72), 2.8*(1-t),j%4 ? accent : ink,0.9*(1-t));
        }
      }
    }
    g.save();
    g.scale(fit,fit);

    if (echo) {
      // A stack of delayed copies propagates from the same baseline.
      const fan = ease(u*2.7);
      for (let row = 4; row >= 0; row--) {
        const t = clamp(u - row*0.045);
        const enter = ease(t*4.6);
        const shift = hold && !row ? 0 : smooth((u-0.73+0.03*row)*4.5);
        const amp = (1 - shift)**1.6;
        const punch = cues.reduce((sum, at) => sum + (t >= at ? 0.19*exp(-(t-at)*15) : 0), 0);
        if (enter <= 0 || amp <= 0) continue;
        for (const dir of row ? [-1,1] : [0]) {
          g.save();
          g.translate(0,dir * row*(tall*1.03*fan + 36*punch) * amp);
          g.scale((1.02+0.14*punch - 0.055*row)*amp,enter*(1+punch)*amp);
          g.lineWidth = row === 1 ? 2.2 : 1.6;
          g.strokeStyle = accent;
          g.fillStyle = row ? accent : ink;
          for (let k = 0; k < glyphs.length; k++) {
            const x = positions[k]*enter;
            const y = base + dir*(1-enter)*70*sin(k);
            if (row && row%3) {
              g.globalAlpha = alpha * (1.02 - row*0.18)*enter;
              g.strokeText(glyphs[k],x,y);
            } else {
              g.globalAlpha = alpha * (row ? 0.38 : 1)*enter;
              g.fillText(glyphs[k],x,y);
            }
          }
          g.restore();
        }
      }
    } else if (serif) {
      const start = lockup ? 0.10 : -0.04;
      const span = lockup ? 0.22 : 0.28;
      for (let k = 0; k < glyphs.length; k++) {
        const f = k / max(1, glyphs.length-1);
        const enter = ease((u-start-f*span)/0.23);
        const leave = hold ? 0 : smooth((u-(lockup ? 0.85 : 0.64)-0.13*f)/0.14);
        const a = enter*(1-leave);
        if (!a) continue;
        g.save();
        g.globalAlpha = alpha * a;
        g.fillStyle = ink;
        if (a < 0.99) g.filter = "blur("+ min(30,(1-a)*18*pixel)+"px)";
        const x = positions[k] + (1-enter)*48 - leave*72;
        const y = base + (1-enter)*46 - leave*16;
        g.fillText(glyphs[k],x,y);
        g.restore();
      }
    } else {
      for (let k = 0; k < glyphs.length; k++) {
        const age = u-cues[k];
        const landing = clamp((age+0.23)/0.23);
        const centerX = g.measureText(glyphs[k]).width/2;
        const jump = age < 0 ? 0 : 61*abs(sin(22*age))*exp(-age*10);
        const squash = age < 0 ? -0.15*(1-landing) : 0.34*exp(-age*18)*cos(39*age);
        const exit = end ? 0 : smooth((u-0.76-0.06*(k%2))/0.18);
        if (landing === 0 || exit === 1) continue;
        const bottom = base - (1-landing**2)*(cy/fit+cap) - jump;
        const blur = age < 0 ? (cy/fit+cap)*landing/(max(1,duration*film.fps)*0.23) : 0;
        const samples = blur > 5 ? 6 : 1;
        g.save();
        g.translate((positions[k]+centerX)*(1-exit),bottom);
        g.scale((1+squash*0.45)*(1-exit),(1-squash)*(1-exit));
        g.font = Math.round(420 + 480*landing) + ' 200px "Inter Tight", sans-serif';
        g.fillStyle = ink;
        for (let s = 0; s < samples; s++) {
          g.globalAlpha = alpha * (samples === 1 ? 1 : 0.38);
          g.fillText(glyphs[k],-centerX,-blur*s/samples);
        }
        g.restore();
      }
    }
    g.restore();
    if (mark) {
      const t = hold ? 0 : smooth((u-(lockup ? 0.865 : 0.73))/(lockup ? 0.115 : 0.24));
      const appear = ease((u-(lockup ? 0.415 : 0.45))/0.08);
      const size = 11*appear;
      const x = (body*0.5+4)*fit*(1-t) - center*t;
      const y = (base*fit - size)*(1-t) - (1-appear)*150 - 72*sin(t*PI);
      disk(x,y,size,accent);
      if (appear && appear < 1) disk(x,y,size+13*(1-appear),accent,1-appear,2);
      if (!lockup && next?.shape.startsWith("field") && u>0.91) {
        const r = ((u-0.91)/0.09)**3*radius*1.3;
        disk(x,y,r,next.background?.[0] || "#101015");
        disk(x,y,size,accent);
      }
    }
    if (!lockup) micro(caption,0,tall*fit*0.5+50,ease((u-0.28)*4)*(1-out)*0.74);
    g.restore();
  }

  g.save();
  g.translate(cx,cy);
  if (shape === "signal") {
    signal();
  } else if (shape.startsWith("field") || shape === "silk" || shape === "bloom") {
    if (shape === "bloom") drawBloom(g,w,h,film,i,u,cuts,ink,accent,cuts[i]+duration*u);
    else if (shape === "silk") drawSilk(g, w, h, film, i, u, cuts, ink, accent);
    else drawField(g, w, h, film, i, u, cuts, ink, accent);
    const fade = ease(u*5) * (end ? 1 : ease((1-u)*6));
    if (shape.startsWith("field")) micro(title,0,-cy+86,fade);
    micro(caption,0,cy-86,fade*0.86);
  } else {
    lettering();
  }
  g.restore();
  if (shape === "silk" || shape === "bloom" || (shape === "signal" && end)) drawSceneTitle(g,w,h,film,i,u,ink,accent);
}

export function drawFieldLight(g, accent, star) {
  const glow = g.createRadialGradient(0,0,1,0,0,star*7);
  glow.addColorStop(0,accent+"d5");
  glow.addColorStop(1,accent+"00");
  g.fillStyle = glow;
  g.fillRect(-star*7,-star*7,star*14,star*14);
  g.fillStyle = accent;
  g.beginPath();
  g.arc(0,0,star,0,2*Math.PI);
  g.fill();
}

// Adjacent fields share world coordinates, a perspective camera and wave history.
// Position is evaluated analytically at the shutter endpoints, without frame state.
export function drawField(g, w, h, film, index, u, cuts, ink, accent) {
  const { PI, sin, cos, abs, exp, sqrt, max, min, hypot } = Math;
  const clamp = x => max(0,min(1,x));
  const smooth = x => clamp(x)**2*(3-2*clamp(x));
  const mix = (a,b,p) => a+(b-a)*p;
  const { scenes } = film;
  const field = s => s?.shape === "fieldWave" || s?.shape === "fieldVortex";
  const vortex = s => s.shape === "fieldVortex";
  const toSignal = film.transition === "cut" && scenes[index+1]?.shape === "signal";
  const alpha = g.globalAlpha;
  const duration = cuts[index+1]-cuts[index];
  let first = index;
  while (first && field(scenes[first-1])) first--;
  const hitTimes = [];
  for (let i = first; i <= index; i++) {
    const length = cuts[i+1]-cuts[i];
    for (const cue of motionCues(scenes[i])) hitTimes.push(cuts[i]+cue*length);
  }

  function view(time) {
    let k = index;
    while (k > first && time < cuts[k]) k--;
    const t = clamp((time-cuts[k])/(cuts[k+1]-cuts[k]));
    const s = scenes[k];
    const from = k === first ? [0,0,0.73] : motionCamera(scenes[k-1]);
    const to = motionCamera(s);
    const pan = smooth(t);
    const orbit = mix(from[0],to[0],pan)*PI/180;
    const tilt = mix(from[1],to[1],smooth(t*1.32))*PI/180;
    const zoom = mix(from[2],to[2],pan);
    const age = time-cuts[first];
    const swirl = mix(k>first && vortex(scenes[k-1]) ? 1 : 0, vortex(s) ? 1 : 0, smooth(t*1.55));
    const release = max(0.66, motionCues(s).at(-1));
    const focus = !field(scenes[k+1]) && scenes[k+1] ? smooth((t-release)/(1-release)) : 0;
    const open = smooth(age/min(0.68,(cuts[first+1]-cuts[first])*0.42));
    const scale = (1-focus)*(0.035+0.965*open);
    const waves = [];
    for (let n = 0; n < hitTimes.length; n++) {
      const elapsed = time-hitTimes[n];
      if (elapsed <= 0 || elapsed > 2.3) continue;
      const travel = elapsed * 415;
      waves.push({
        d: travel, x: sin(n*3.8)*98, y: sin(n*2.1)*92,
        amplitude: (1-exp(-26*elapsed))*exp(-0.46*elapsed),
      });
    }
    const yaw = orbit + swirl*age*1.1;
    const ca = cos(yaw), sa = sin(yaw), ct = cos(tilt), st = sin(tilt);
    const focal = 1040*zoom;
    const roll = sin(PI*t)*0.24*(vortex(s) ? 1 : -1);
    const cr = cos(roll), sr = sin(roll);
    const travel = (1-swirl)*max(0,st)*smooth(age*1.9/(cuts[first+1]-cuts[first]))*(toSignal ? 1-focus : 1);
    const offsetX = sin(age*1.8)*104*travel;
    const offsetY = 56*travel;
    return (x, y, r, a) => {
      let height = 0, energy = 0;
      for (const wave of waves) {
        const dx = x-wave.x, dy = y-wave.y;
        const distance = sqrt(dx*dx+dy*dy) - wave.d;
        if (distance < -144 || distance > 92) continue;
        const amount = wave.amplitude * exp(-0.00034*distance*distance);
        height += 157 * amount * cos(distance*0.045);
        energy += amount;
      }
      const arc = swirl * (6.6*exp(-0.0042*r) + 0.74*sin(r*0.009+age*3) + 3*focus);
      const radial = mix(r,260*(1-exp(-r/235))+52*sin(a*3+age*2+r*0.005),swirl);
      const angle = a+arc;
      const xx = radial*cos(angle)*scale;
      const yy = radial*sin(angle)*scale;
      const xx1 = (xx*ca-yy*sa) - offsetX, yy1 = xx*sa+yy*ca;
      const bend = sin(3*a + r*0.024 - age*3);
      const relief = 104*bend + 37*cos(r*0.032-2*age);
      const Z = scale*(height*(1-0.7*swirl)+swirl*relief+19*sin(x*0.017+age*2)*cos(y*0.017-age));
      const depth = yy1*st+Z*ct;
      const perspective = focal/(1040-depth);
      const vy = yy1*ct-Z*st+offsetY;
      return {
        x:(xx1*cr-vy*sr)*perspective, y:(xx1*sr+vy*cr)*perspective, depth,
        bx:(xx1*cr-(yy1*ct+offsetY)*sr)*focal/(1040-yy1*st),
        by:(xx1*sr+(yy1*ct+offsetY)*cr)*focal/(1040-yy1*st),
        tint: clamp(energy*1.32 + swirl*0.84*max(bend,0)),
        strength: clamp(energy+swirl*abs(bend)), perspective, scale, swirl, focus,
        fade: (1-smooth((r-530)/160)) * smooth((open*790+110-r)/180),
      };
    };
  }

  const time = cuts[index] + duration*u;
  const now = view(time);
  const before = view(max(cuts[first], time-0.48/film.fps));
  const dots = [];
  for (let row = -45; row <= 45; row++) {
    for (let col = -45; col <= 45; col++) {
      const x = col*15, y = row*15;
      const r = sqrt(x*x+y*y);
      if (r > 675 || !r) continue;
      const a = Math.atan2(y,x);
      const p = now(x,y,r,a);
      if (p.fade < 0.01 || p.scale < 0.05 || abs(p.x) > w/2+90 || abs(p.y) > h/2+210) continue;
      const q = before(x,y,r,a);
      p.tailX = q.x;
      p.tailY = q.y;
      dots.push(p);
    }
  }
  dots.sort((a,b)=>a.depth-b.depth);
  const rgb = hex => [1,3,5].map(k=>parseInt(hex.slice(k,k+2),16));
  const from = rgb(ink), to = rgb(accent);
  const palette = Array.from({length:32},(_,k) => "rgb("+from.map((v,j)=>Math.round(mix(v,to[j],k/31))).join(",")+")");
  g.lineCap = "round";
  for (const p of dots) {
    const opacity = alpha * p.fade * (0.47 + 0.53*clamp(0.62+p.depth/700)) * min(1,p.scale*2.3);
    const size = (1.4 + 1.48*p.strength) * p.perspective * (1-0.39*p.swirl) * sqrt(p.scale);
    const color = palette[Math.round(p.tint*31)];
    if (p.strength > 0.07 && abs(p.y-p.by)>2) {
      g.globalAlpha = opacity * p.strength * 0.61 * (1-p.swirl);
      g.strokeStyle = color;
      g.lineWidth = size*0.51;
      g.beginPath();
      g.moveTo(p.bx,p.by);
      g.lineTo(p.x,p.y);
      g.stroke();
    }
    const length = hypot(p.tailX-p.x,p.tailY-p.y);
    if (length>size) {
      g.globalAlpha = opacity*min(0.62,size*2/length);
      g.lineWidth = size*1.58;
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(p.tailX,p.tailY);
      g.lineTo(p.x,p.y);
      g.stroke();
    }
    if (p.tint>0.48 || p.depth>315) {
      g.globalAlpha = opacity*0.105;
      g.fillStyle = color;
      g.beginPath();
      g.arc(p.x,p.y,size*2.5,0,2*PI);
      g.fill();
    }
    g.globalAlpha = opacity * max(0.38,1-0.05*length);
    g.fillStyle = color;
    g.beginPath();
    g.arc(p.x,p.y,size,0,2*PI);
    g.fill();
  }
  const center = now(0,0,0,0);
  const flare = smooth((center.focus-0.71)/0.29);
  const star = 3+8*exp(-5*(time-cuts[first]))+flare*(toSignal ? 6 : 13);
  g.globalAlpha = alpha;
  drawFieldLight(g,accent,star);
  if (flare > 0 && !toSignal) {
    g.globalAlpha = alpha*flare**4;
    g.fillStyle = ink;
    g.fillRect(-w/2,-h/2,w,h);
  }
}

// Each fibre is a closed 3D curve. Interpolate positions rather than the
// integer winding numbers so intermediate shapes never develop an open seam.
export function drawSilk(g, w, h, film, index, u, cuts, ink, accent) {
  const { sin, cos, PI, abs, min, max, exp } = Math;
  const scene = film.scenes[index];
  const last = film.scenes[index-1];
  const first = last?.shape !== "silk";
  const previous = first ? scene : last;
  const clamp = v => min(1,max(0,v));
  const smooth = x => clamp(x)**2*(3-2*clamp(x));
  const mix = (a,b,t) => a+(b-a)*t;
  const duration = cuts[index+1]-cuts[index];
  const t = cuts[index]+duration*u;
  const impact = motionImpulse(scene,u,duration);
  const charge = max(0,impact);
  const blend = smooth((u-0.06)/0.8);
  const pose = s => s.weave || [5,2,76];
  const from = first ? [1,0,0] : pose(previous);
  const to = pose(scene);
  const compact = ([folds,,spread]) => (1-smooth(spread/58))*smooth((folds-1)/2);
  const tight = first ? compact(to) : mix(compact(from),compact(to),blend);
  const start = first ? [0,24,0.94] : motionCamera(previous);
  const finish = motionCamera(scene);
  const angles = finish.map((v,j) => mix(start[j],v,smooth(u)));
  const open = first ? smooth(u*3.2) : 1;
  const th = PI/180*angles[0]+0.29*sin(1.23*t)+tight*open*0.49*sin(1.72*t);
  const tilt = PI/180*angles[1]+0.14*cos(1.5*t)+tight*open*0.8*cos(t*1.52);
  const spin = 0.32*t + 0.22*sin(t*1.3)+tight*0.16*impact;
  const cs = cos(spin), ss = sin(spin);
  const ct = cos(tilt), st = sin(tilt), cy = cos(th), sy = sin(th);
  const focal = angles[2]*1150;
  const toSignal = film.scenes[index+1]?.shape === "signal" ? smooth((u-0.74)/0.26) : 0;
  const toCloud = film.scenes[index+1]?.shape === "voxelCloud" ? smooth((u-0.78)/0.22) : 0;
  const release = toSignal+toCloud;
  const stacked = w < h*1.16;
  const split = s => Number(Boolean(s.title && (!s.frame || s.frame === "split")));
  const offset = mix(split(previous),split(scene),smooth(u))*(1-release);
  const phase = t*film.bpm*PI/30;
  const beat = exp(-4*(1-cos(phase)));
  const breath = 1 + 0.03*beat + 0.064*sin(1.5*t) + 0.095*impact;
  const alpha = g.globalAlpha;
  const rgb = color => [1,3,5].map(k => parseInt(color.slice(k,k+2),16));
  const highlight = rgb(ink), pigment = rgb(accent);
  const thread = x => "rgb("+pigment.map((v,k)=>Math.round(mix(v,highlight[k],clamp(x))*(0.53+0.47*x))).join(",")+")";
  const cols = Array.from({length:64},(_,j) => thread(j/63));
  const fibers = 110, pieces = 28, steps = 16, samples = pieces*steps;
  const segments = [];
  const tau = 2*PI;
  const seed = n => {
    const hash = sin(n*4374.24)*17381.381;
    return hash-Math.floor(hash);
  };
  const surface = ([folds,twists,spread],a,s,b) => {
    const k = spread/100;
    const wave = a*folds + t*0.72 + 1.08*s+0.3*impact;
    const turn = a*twists + 0.9*t + s*0.88;
    const ribbon = 112*k*s*(1+0.12*impact) + 13*sin(t*1.72+s*3+a*3) + 4*b;
    const relief = 0.5*smooth((folds-1)/2)+0.5*k;
    const base = 201 + relief*64*cos(wave);
    const r = base + ribbon*cos(turn);
    return [
      r * cos(a) + k*30*cos(2*a+turn),
      r * sin(a) + k*30*sin(2*a+turn),
      relief*113*sin(wave) + ribbon*sin(turn) + 22*sin(a*2+t)
    ];
  };

  // As the strands close up they share a specular surface. Keep a continuous
  // section around each fold even when the authored fan width is zero.
  function skin([folds,twists],a,v) {
    const wave = a*folds+2.1*t+sin(3*a-2.6*t)+0.45*impact;
    const turn = a*twists + 1.5*t;
    const r = 151 + 25*cos(wave)+24*sin(3*a-2.21*t);
    const thickness = 61+12*sin(wave+1.6)+19*cos(3*a+1.93*t)+7*sin(2*v+turn+3*a);
    const radius = r+thickness*cos(v);
    return [
      radius*cos(a)+23*sin(2*a+turn),
      radius*sin(a)+32*cos(2*a-1.2*t),
      thickness*sin(v)+66*sin(wave)+52*sin(2*a+1.38*t)
    ];
  }
  function skinSample(a,v) {
    const radius = 201+8*cos(v);
    const fromPos = first ? [radius*cos(a),radius*sin(a),8*sin(v)] : skin(from,a,v);
    const toPos = skin(to,a,v);
    const p = first ? smooth(u*2.8) : blend;
    const scale = (0.4+open*0.66)*breath;
    const X = mix(fromPos[0],toPos[0],p)*scale;
    const Y = mix(fromPos[1],toPos[1],p)*scale;
    const Z = mix(fromPos[2],toPos[2],p)*scale;
    const x = X*cy+Z*sy, depth = Z*cy-X*sy;
    const y = Y*ct-depth*st, z = Y*st+depth*ct;
    return [
      mix(x*cs-y*ss,cos(a)*92*(1150/focal),release),
      mix(x*ss+y*cs,sin(a)*92*(1150/focal),release),
      z*(1-release)
    ];
  }
  const cover = tight*(1-smooth((release-0.68)/0.32));
  const rays = [];
  for (let j = 0; j < fibers && cover<1; j++) {
    const frac = j/(fibers-1), s = 2*frac-1;
    const b = seed(j)*2-1;
    const p = smooth((blend-0.12*frac)/0.88);
    const sparkle = seed(j+932);
    let path;
    for (let k = 0; k <= samples; k++) {
      const a = tau*k/samples;
      const [x1,y1,z1] = surface(from,a,s,b);
      const [x2,y2,z2] = surface(to,a,s,b);
      const X = mix(x1,x2,p)*breath, Y = mix(y1,y2,p)*breath, Z = mix(z1,z2,p)*breath;
      const x = X*cy+Z*sy, depth = Z*cy-X*sy;
      const y = Y*ct-depth*st, z = Y*st+depth*ct;
      const scale = focal/(1150-z)*(0.4+open*0.6);
      const ring = 92+4*s+3*cos(5*a+t);
      const px = mix((x*cs-y*ss)*scale,cos(a)*(toCloud ? ring : min(0.355*w,640)),release);
      const py = mix((x*ss+y*cs)*scale,toCloud ? sin(a)*ring : 0,release);
      if (k) path.lineTo(px,py);
      if (k%steps === 0 && k < samples) {
        const edge = abs(s)**6;
        const shine = max(0,cos(2*a-0.83*t+1.4*s))**8+0.32*charge;
        const light = clamp(0.55+z/620);
        const spec = clamp(0.26+0.26*edge+0.49*shine+0.42*light**3+0.16*b);
        path = new Path2D();
        path.moveTo(px,py);
        segments.push({path, z, width:(0.70+0.32*shine+0.56*sparkle+0.45*edge)*scale,
          strength: (0.16+0.26*light+0.17*edge+0.26*shine)*(0.6+0.56*sparkle), tone:Math.round(spec*63)});
      }
      if ((j*113+k)%93 === 0) rays.push([px,py,scale*0.92,0.36+0.63*cos(4*a-4*t+s*3)]);
    }
  }
  segments.sort((a,b)=>a.z-b.z);
  g.save();
  g.translate(stacked ? 0 : w*0.216*offset, stacked ? h*-0.17*offset : 0);
  const fit = 1-offset*0.24;
  g.scale(fit,fit);
  const bg = rgb(scene.background?.[0] || (film.style === "paper" ? "#f1ebdd" : "#090a0e"));
  const dark = bg[0]*0.21+bg[1]*0.72+bg[2]*0.07 < 122;
  const halo = g.createRadialGradient(0,0,0,0,0,220+292*open);
  halo.addColorStop(0,accent+"00");
  halo.addColorStop(0.34,ink+"26");
  halo.addColorStop(1,accent+"00");
  g.globalAlpha = alpha*(1-toSignal)*(0.9-0.49*open+charge*0.24);
  g.fillStyle = halo;
  g.fillRect(-w,-h,2*w,2*h);
  if (cover>0.001) {
    // Drops detach along the moving lobes and return to the shrinking loop.
    for (let j=0;j<44;j++) {
      const angle = j*2.4+t*(0.15+0.36*seed(j));
      const [x,y,z] = skinSample(angle,t+8*j);
      const s = focal/(1150-z);
      const dist = (45+123*seed(j+40)+24*impact)*open*(1-release);
      const radius = (1.1+10*seed(j+99)**5)*s;
      const cx = s*(x+dist*cos(angle+spin)), cy = s*(y+dist*sin(angle+spin));
      const drop = g.createRadialGradient(cx-radius*0.31,cy-radius*0.43,0,cx,cy,radius);
      drop.addColorStop(0,"#ffffff");
      drop.addColorStop(0.21,ink);
      drop.addColorStop(0.46,"#131520");
      drop.addColorStop(0.75,accent+"8a");
      drop.addColorStop(0.96,ink);
      g.globalAlpha = alpha*open*cover*(0.4+0.6*seed(j+850))*(1-release);
      g.fillStyle = drop;
      g.beginPath();
      g.arc(cx,cy,radius,0,tau);
      g.fill();
    }
    g.globalAlpha = alpha*cover;
    drawFilamentSurface(g,w,h,skinSample,focal,highlight,pigment,charge,t);
  }
  g.globalCompositeOperation = dark ? "screen" : "source-over";
  for (let j = 0; j < 350; j++) {
    const sx = (seed(j)-0.5)*w, sy = (seed(j+1000)-0.5)*h;
    const drift = sin(j*21+t);
    const size = seed(182+j)*1.55+0.4;
    g.globalAlpha = alpha*open*(1-release)*(0.12+0.105*drift);
    g.fillStyle = j%3 ? ink : accent;
    g.fillRect(sx+drift*21,sy+23*cos(j+0.63*t),size,size);
  }
  g.lineJoin = "round";
  for (const s of segments) {
    g.globalAlpha = alpha*min(1,s.strength)*min(1,0.33+open)*(1-0.95*toSignal**2)*(1-cover)*(1-0.87*toCloud);
    g.strokeStyle = cols[s.tone];
    g.lineWidth = s.width;
    g.stroke(s.path);
  }
  g.fillStyle = ink;
  for (const [x,y,r,shine] of rays) {
    if (shine <= 0) continue;
    g.globalAlpha = alpha*open*shine*(1-toSignal)*(1-cover);
    g.beginPath();
    g.arc(x,y,r,0,tau);
    g.fill();
  }
  g.restore();
}
