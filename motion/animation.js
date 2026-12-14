import { drawBloom, drawFieldLight, drawImprint, drawKinetic, drawSceneTitle, motionCamera, motionCues, motionImpulse } from "./kinetic.js";

// Apply the layer's easing within each key interval. Opacity follows the
// complete layer so it does not restart when the position changes direction.
export function motionPose(layer, time) {
  const [start,end] = layer.timing || [0,1];
  const t = Math.min(1,Math.max(0,(time-start)/(end-start)));
  const ease = x => layer.easing === "linear" ? x : layer.easing === "in" ? x**3
    : layer.easing === "out" ? 1-(1-x)**4 : x*x*(3-2*x);
  let from = layer.from, to = layer.to, a = 0, b = 1;
  if (layer.keys) {
    for (const key of layer.keys) {
      if (key[0] > t) {
        to = key.slice(1);
        b = key[0];
        break;
      }
      from = key.slice(1);
      a = key[0];
    }
  }
  const p = ease((t-a)/(b-a));
  const pose = from.map((v,k) => layer.via && k < 2
    ? (1-p)**2*v + 2*(1-p)*p*layer.via[k] + p*p*to[k]
    : v+(to[k]-v)*p);
  return [...pose,layer.opacity ? layer.opacity[0]*(1-ease(t)) + layer.opacity[1]*ease(t) : 1];
}

// Fit a stationary poster label inside the frame using its rotated bounds.
// Animated text can deliberately cross the edges and retains its full path.
export function fitPosterLabel(w, h, metrics, x, y, size, angle) {
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const half = metrics.width/2;
  const high = Math.max(metrics.actualBoundingBoxAscent, metrics.actualBoundingBoxDescent);
  const unit = Math.min(w,h)/100;
  const width = (half*c+high*s)*unit/w, height = (half*s+high*c)*unit/h;
  const fit = Math.min(size,44/width,Math.abs(y-50)>33 ? 8/height : 44/height);
  const bound = (pos, extent) => Math.max(6+extent, Math.min(pos,94-extent));
  return [bound(x,width*fit),bound(y,height*fit),fit];
}

// An edit decision list in seconds. Leave at least one beat for each shot.
export function motionTimeline({ scenes, seconds, bpm }) {
  const beat = 60 / bpm;
  const total = scenes.reduce((sum, scene) => sum + (scene.weight || 1), 0);
  let cumulative = 0;
  const cuts = [0];
  for (let i = 0; i < scenes.length - 1; i++) {
    cumulative += scenes[i].weight || 1;
    const target = Math.round(cumulative / total * seconds / beat);
    const last = Math.floor(seconds / beat + 1e-6) - (scenes.length - i - 1);
    cuts.push(Math.min(last, Math.max(target, Math.round(cuts[i] / beat) + 1)) * beat);
  }
  cuts.push(seconds);
  return cuts;
}

// Project the same indexed mesh at any timestamp, including out-of-order capture by workers.
export function drawVoxels(g, w, h, film, index, fraction, time, ink, drawLayers) {
  const { scenes } = film;
  const scene = scenes[index];
  const prior = scenes[index - 1];
  const previous = prior?.shape.startsWith("voxel") ? prior : scene;
  const { sin, cos, PI } = Math;
  const count = 64 * 36;
  const random = n => {
    const x = sin(71.127 * n + 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };
  const smooth = v => {
    const x = Math.max(0, Math.min(1, v));
    return x * x * (3 - 2 * x);
  };

  // A square mask fits up to 48 x 48 cubes. Repeat the silhouette in depth.
  function silhouette(shot) {
    const mask = document.createElement("canvas");
    mask.width = shot.shape === "voxelText" ? 110 : 48;
    mask.height = 48;
    const ctx = mask.getContext("2d");
    if (shot.shape === "voxelText") {
      const family = film.font === "sans-serif" ? '"Inter Tight", sans-serif' : film.font;
      ctx.font = "850 40px " + family;
      ctx.letterSpacing = "2px";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const px = Math.min(40, 40 * 104 / Math.max(1, ctx.measureText(shot.title).width));
      ctx.font = "850 " + px + "px " + family;
      ctx.fillText(shot.title, 55, 24);
    } else {
      drawLayers(ctx, shot.layers, 1, mask.width, mask.height, "#000000");
    }
    const pixels = ctx.getImageData(0, 0, mask.width, mask.height).data;
    const points = [];
    for (let y = 0; y < mask.height; y++) {
      for (let x = 0; x < mask.width; x++) {
        if (pixels[(mask.width*y+x)*4+3] > 102) points.push([x+0.5-mask.width/2, y+0.5-mask.height/2]);
      }
    }
    return points;
  }

  const { abs, max, min, exp, sqrt, hypot } = Math;
  const tau = PI*2;
  const clamp = x => min(1,max(0,x));
  const mix = (a,b,t) => t===1 ? b : a+(b-a)*t;
  const first = previous === scene;
  const alpha = g.globalAlpha;
  const stacked = w < h*1.16;
  const beat = time*film.bpm/60;
  const pulse = exp(-4*(1-cos(tau*beat)));
  const cuts = motionTimeline(film);
  const duration = cuts[index+1]-cuts[index];
  const impulse = motionImpulse(scene, fraction, duration);
  const charge = max(0,impulse);
  const initialCloud = first && scene.shape === "voxelCloud";
  const fromSilk = initialCloud && prior?.shape === "silk";
  const launchAt = initialCloud ? motionCues(scene)[0] : 0;
  const opening = t => initialCloud ? 1-(1-smooth((t-launchAt)/min(1-launchAt,0.3,0.84/duration)))**3.4 : 1;
  const open = opening(fraction);
  const rgb = color => [1,3,5].map(k=>parseInt(color.slice(k,k+2),16));
  const paper = film.style === "paper";
  const inkOf = shot => shot.ink || (paper ? "#161318" : "#f9f7ec");
  const background = shot => rgb(shot.background?.[0] || (paper ? "#f1ebdd" : "#090a0e"));
  const emphasis = shot => film.style === "mono" ? inkOf(shot) : shot.color;
  const blend = first ? 1 : smooth(fraction/0.53);
  const interpolate = (from,to) => to.map((v,k)=>mix(from[k],v,blend));
  const base = interpolate(background(previous),background(scene));
  const dark = base[0]*0.21+base[1]*0.72+base[2]*0.07 < 128;
  const keys = [rgb(inkOf(previous)),rgb(ink)];
  const accents = [rgb(emphasis(previous)),rgb(emphasis(scene))];
  const hue = ([from,to],t) => to.map((v,k)=>sqrt(mix(from[k]**2,v**2,t)));
  const key = hue(keys,blend);
  const hasMask = shot => shot.shape === "voxelText" || shot.shape === "voxelArt";
  const split = shot => (shot.frame === "split" || !shot.frame) && shot.title && shot.shape !== "voxelText";
  const layout = shot => {
    const reserve = split(shot);
    const footer = shot.caption && !film.imprint ? 70 : 0;
    const lowTitle = shot.frame === "wide" && shot.title && shot.shape !== "voxelText";
    const x = reserve && !stacked ? 0.726 : lowTitle && !stacked ? 0.615 : 0.5;
    const y = reserve && stacked ? 0.34 : lowTitle ? stacked ? 0.4 : 0.48 : 0.5;
    const unit = reserve ? stacked ? min(0.84,h/1190) : min(0.82,w/1630) : lowTitle ? 0.94 : 1;
    return [w*x,(h-footer)*y,unit*(1-footer/h),Number(!!shot.title && shot.frame === "center" && shot.shape !== "voxelText")];
  };
  const [cx,cy,fit,center] = interpolate(layout(previous),layout(scene));
  const [yaw, pitch, zoom] = interpolate(motionCamera(previous),motionCamera(scene));
  const sy = sin(yaw*PI/180), cyaw = cos(yaw*PI/180), sp = sin(pitch*PI/180), cp = cos(pitch*PI/180);
  const next = scenes[index+1];
  const toField = next?.shape.startsWith("field") && film.transition === "cut";
  const collapseTime = min(0.88,duration*0.32);
  const focus = toField ? smooth(1-duration*(1-fraction)/collapseTime) : 0;
  const toBloom = next?.shape === "bloom" && film.transition === "cut";
  const reveal = toBloom ? smooth((fraction-0.79)/0.21) : 0;
  const approach = toBloom ? smooth((fraction-0.61)/0.35) : 0;
  const focal = 960*zoom*fit*(1+0.92*approach);
  function view(x,y,z) {
    const d = cyaw*z - sy*x;
    return [cyaw*x+sy*z, cp*y-sp*d, sp*y+cp*d];
  }

  // Coordinates, half-size, local angles, exposure. IDs stay attached through
  // every deformation, including the trailing sample of the camera shutter.
  function formation(shot, progress) {
    const grid = hasMask(shot) ? silhouette(shot) : null;
    const unit = min(1,w/1150);
    return (id, a, b, c, t, expansion) => {
      const x = id % 64 - 31.5, y = Math.floor(id / 64) - 17.5;
      switch (shot.shape) {
        case "voxelArt":
        case "voxelText": {
          if (!grid.length) return [0,0,0,0,0,0,0];
          const point = grid[id % grid.length];
          const step = shot.shape === "voxelArt" ? 12.5 : 9.55*unit;
          const layer = Math.floor(id/grid.length);
          const settle = first ? smooth((progress-0.14*a-0.1*b)/0.31) : 1;
          const lift = sin(PI*progress)**2;
          const sweep = exp(-((point[0]*0.044 - progress*6 + 2.7)**2));
          const relief = (1-settle)*(a-0.5)*345 + lift*sweep*24;
          const twist = (1-settle)*Math.PI;
          return [point[0]*step*(1+0.39*(1-settle)),point[1]*step+(b-0.5)*232*(1-settle),
            -layer*step+relief,step*(0.31+0.14*settle),twist*(a-0.5),twist*b,1+lift*sweep];
        }
        case "voxelWall": {
          const p = x*0.176 + y*0.139 + t*3.1;
          const q = y*0.277 - x*0.037 - t*2.06;
          const crest = 0.5+0.5*sin(p);
          const z = 98*sin(p) + 39*cos(q);
          const step = split(shot) ? 13.2 : 15*unit;
          return [x*step,y*step,z,step*(0.21+0.13*crest),-0.65*cos(p),0.53*sin(q),
            0.27 + 0.63*crest**2 + 0.42*max(0,cos(q))**8];
        }
        case "voxelSphere": {
          const phi = (id+0.5-count/2)/count*PI;
          const band = cos(phi);
          const a = x/64*tau + 0.78*t + 0.78*sin(2*phi-1.2*t);
          const ripple = sin(phi*12 - 3.9*t + 1.3*cos(a*3));
          const radius = 232 + 15*ripple + 36*sin(3*a+t)*band**2 + 9*pulse;
          const r = 4.9*sqrt(max(0.025,band))*(1+0.32*ripple);
          return [cos(a)*band*radius,sin(phi)*radius,sin(a)*band*radius,r,PI/2-a,-phi,
            0.78+0.46*ripple+0.23*cos(a*4+2*t)];
        }
        case "voxelTunnel": {
          const turn = Math.floor(id/3)/(count/3);
          const z = -2750 + 3120*turn + progress*395 + 64*(a-0.5);
          const theta = (id%3)*tau/3 + 13*turn - 2.36*t + (b-0.5)*0.57;
          const radius = (233 + 102*c + 46*sin(17*turn+3*t))*(0.82+0.18*progress);
          return [cos(theta)*radius,sin(theta)*radius,z,1.7+5.2*a**2,theta+0.7*t,b*PI+t,0.65+0.69*c];
        }
        default: {
          const launch = smooth((expansion-0.11*b)/0.89);
          const phase = a*tau + 0.65*t + 0.17*sin(t*1.4+a*tau) + 2.1*launch;
          const band = id%6;
          const orbit = 3*phase + band*PI/3 - 1.48*t;
          const halo = !!shot.title;
          const radial = halo ? 307+88*cos(orbit)+219*b**4+42*c
            : (91 + 312*b + 114*cos(orbit)+122*c**6)*(1+0.12*sin(3*t+phase));
          const radius = radial * launch;
          const turn = (halo ? 0 : 0.53*sin(t*1.25+band)+1.5*(1-b))*launch;
          const x = cos(phase+turn)*radius*(halo ? 1.19 : 1.27);
          const y = sin(phase+turn)*radius*(0.58+0.1*sin(t)) + 42*sin(orbit)*launch;
          const z = (166*sin(orbit) + 224*(c-0.5) + 51*sin(phase*2) + (halo ? 0 : 140*cos(phase+turn)))*launch;
          const r = halo ? 1.24+3.65*c**4+5*b**13 : 1.6+4.4*c**3+6.5*b**13;
          const size = id || fromSilk ? r*launch : mix(25+11*pulse,r,launch);
          return [x,y,z,size,phase,orbit*0.49,0.65+0.5*c+0.23*sin(phase*6-t)+(id ? 0 : 0.64*(1-launch))];
        }
      }
    };
  }

  const target = formation(scene, fraction);
  const source = first || fraction>=0.53 ? target : formation(previous, 1);
  const cubes = [];
  const shutter = 0.68/film.fps;
  const back = max(0, fraction-shutter/duration);
  const before = opening(back);
  const pull = t => fromSilk && launchAt ? smooth(t/launchAt) : 0;
  const squeeze = pull(fraction), priorSqueeze = pull(back);
  const veil = center*smooth((fraction-0.14)/0.24)*(1-smooth((fraction-0.83)/0.16));
  const tunnel = mix(Number(previous.shape==="voxelTunnel"),Number(scene.shape==="voxelTunnel"),blend);
  const dense = mix(Number(hasMask(previous)),Number(hasMask(scene)),blend);
  const toSilk = next?.shape === "silk" ? smooth((fraction-0.8)/0.2) : 0;
  const haloColor = toSilk ? rgb(inkOf(next)) : key;
  const seed = 1-open;
  const cxOffset = (w/2-cx)*(toSilk+approach+focus);
  const cyOffset = (h/2-cy)*(toSilk+approach+focus);
  for (let id = 0; id < count; id++) {
    const a = random(id), b = random(id+count), c = random(id+count*2);
    const scatter = smooth((reveal-0.23*c)/0.77);
    if (scatter===1) continue;
    const phase = source===target ? 1 : smooth((fraction-0.16*(0.75*a+0.25*b))/0.37);
    const pose = (t, expansion, contraction) => {
      const pos = target(id,a,b,c,t,expansion);
      if (phase<1) {
        const origin = source(id,a,b,c,t,1);
        for (let k=0; k<pos.length; k++) pos[k] = mix(origin[k],pos[k],phase);
      }
      let [x,y,z] = view(pos[0],pos[1],pos[2]);
      if (fromSilk && expansion<1) {
        const turn = a*tau+2*t;
        const weight = (1-expansion)/(zoom*fit);
        const radius = (92+10*(b-0.5)+3*cos(5*turn+t)) * (1-0.85*contraction)*weight;
        x += cos(turn)*radius;
        y += sin(turn)*radius;
        z += weight*10*(c-0.5);
        pos[3] += weight*(0.65+0.9*c);
        pos[6] += weight*(0.6+contraction);
      }
      // The shutter samples the same inward spiral as the leading face.
      if (focus > 0) {
        const p = smooth(1-(cuts[index+1]-t)/(collapseTime*(1-0.33*a)));
        const turn = p*(1.82+0.74*b);
        const scale = (1-p)*(1+0.64*p);
        const co = cos(turn)*scale, sn = sin(turn)*scale;
        [x,y] = [x*co-y*sn, x*sn+y*co];
        z *= scale;
        pos[3] *= sqrt(scale);
        pos[4] += turn;
        pos[6] *= 1+0.62*p;
      }
      const lift = impulse*(0.3+0.7*c);
      const surge = 1+lift*0.14*(1-dense)+scatter**2*(0.84+b*2.8);
      return [x*surge,y*surge,z+lift*(dense ? 15 : 24)+scatter*148,pos[3]*(1+lift*0.23)*(1-scatter**2),
        pos[4]+lift*0.18+scatter*3*a,pos[5]-lift*0.25-scatter*5*b,pos[6]*(1+charge*0.46+scatter)];
    };
    let [x,y,z,r,angle,tilt,light] = pose(time,open,squeeze);
    if (toSilk>0) {
      const angle = id/count*tau*23;
      x = mix(x,cos(angle)*76/(fit*zoom),toSilk);
      y = mix(y,sin(angle)*72/(fit*zoom),toSilk);
      z *= 1-toSilk;
      r = mix(r,0.95/(fit*zoom),toSilk);
    }
    const depth = 960-z;
    if (!r || depth<max(54,2*r)) continue;
    const f = focal/depth, px = x*f, py = y*f, size = r*f;
    if (abs(px+cx-w/2+cxOffset)>w/2+size*2 || abs(py+cy-h/2+cyOffset)>h/2+size*2) continue;
    const dist = hypot(px/(w*0.25),py/87);
    const border = film.imprint ? smooth((abs(py+cy+cyOffset-h/2)-h/2+108)/61) : 0;
    const visibility = (1-veil*(1-smooth((dist-0.64)/0.82))*0.965)*(1-border*0.75);
    const fog = mix(clamp(0.64+z/1160+0.38*tunnel),1,dense);
    const opacity = visibility*(0.35+fog*0.65)*(1-toSilk*0.28)*(1-scatter**3);
    const spark = sin(PI*phase)**4;
    const energy = mix((0.56+0.47*fog)*light+0.58*spark+0.64*toSilk,light,dense);
    const tint = Math.round(8*smooth((phase-0.32*c)/0.68));
    const accent = random(id+count*4)<0.072;
    const [tx,ty,tz] = pose(time-shutter,before,priorSqueeze);
    const tail = focal/max(54,960-tz);
    const dx = (px-tx*tail)*((1-toSilk)**3), dy = (py-ty*tail)*((1-toSilk)**3);
    cubes.push({x,y,z,r,angle,tilt,accent,energy,opacity,px,py,size,dx,dy,tint});
  }
  cubes.sort((a,b) => a.z - b.z);
  const faces = [[0,4,6,2],[1,3,7,5],[0,1,5,4],[2,6,7,3],[0,2,3,1],[4,5,7,6]];
  const palette = Array.from({length:9},(_,i)=>[keys,accents].map(pair => {
    const rgb = hue([hue(pair,i/8),haloColor],toSilk);
    return Array.from({length:96},(_,n) => {
      const v = n/64;
      const values = rgb.map((c,k) => dark
        ? min(255,5 + c*min(v,1) + (255-c)*min(1,v**4*0.34)+[3,5,10][k]*min(1,v*4))
        : min(255,c*(0.45+0.66*v) + 48*v**3));
      return "rgb("+values.map(Math.round).join(",")+")";
    });
  }));
  g.save();
  g.translate(cx+cxOffset,cy+cyOffset);
  const halo = g.createRadialGradient(0,0,8,0,0,530*fit);
  halo.addColorStop(0,palette[Math.round(8*blend)][0][35]);
  halo.addColorStop(0.47,palette[Math.round(8*blend)][0][19]);
  halo.addColorStop(1,"rgba("+key.map(Math.round).join(",")+",0)");
  g.fillStyle = halo;
  g.globalAlpha = alpha*(dark ? 0.108+0.02*pulse+0.105*charge : 0.032)*(1-toSilk-reveal-focus);
  g.fillRect(-w,-h,w*2,h*2);
  if (focus>0.54) {
    g.globalAlpha = alpha*smooth((focus-0.54)/0.46);
    drawFieldLight(g,film.style === "mono" ? "#cccccc" : next.color,11);
  }
  if (reveal>0) {
    g.globalAlpha = alpha*smooth(reveal*1.8);
    drawBloom(g,w,h,film,index+1,0,cuts,inkOf(next),film.style === "mono" ? "#cccccc" : next.color,time);
  }
  if (seed || toSilk) {
    const radius = seed ? 168+95*(1-seed) : 220;
    const glint = g.createRadialGradient(0,0,0,0,0,radius);
    const color = seed ? (fromSilk ? ink : emphasis(scene)) : inkOf(next);
    glint.addColorStop(0,color+(seed ? "a0" : "00"));
    glint.addColorStop(0.32,color+(seed ? "40" : "55"));
    glint.addColorStop(1,color+"00");
    g.globalAlpha = alpha*(seed*(fromSilk ? 0.12+0.88*squeeze : 0.63+0.37*pulse)+toSilk*0.4);
    g.fillStyle = glint;
    g.fillRect(-radius,-radius,radius*2,radius*2);
  }
  g.lineJoin = "round";
  for (const {x,y,z,r,angle,tilt,accent,energy,opacity,px,py,size,dx,dy,tint} of cubes) {
    const c = cos(angle), s = sin(angle), p = sin(tilt), q = cos(tilt);
    const axes = [view(c,0,-s),view(s*p,q,c*p),view(s*q,-p,c*q)];
    const vertices = [];
    for (let k=0;k<8;k++) {
      const u = k&1 ? r : -r, v = k&2 ? r : -r, t = k&4 ? r : -r;
      const coord = n => axes[0][n]*u + axes[1][n]*v + axes[2][n]*t;
      const scale = focal/(960-z-coord(2));
      vertices.push([(x+coord(0))*scale,(y+coord(1))*scale]);
    }
    const colors = palette[tint][Number(accent)];
    const speed = hypot(dx,dy);
    if (speed>0.8 && !dense) {
      g.strokeStyle = colors[61];
      g.globalAlpha = alpha*opacity*min(1,speed/6)*(0.23+0.19*tunnel);
      g.lineWidth = max(0.7,size*0.48);
      g.beginPath();
      g.moveTo(px,py);
      g.lineTo(px-dx*(2.4+3.8*tunnel),py-dy*(2.4+3.8*tunnel));
      g.stroke();
    }
    for (let k=0;k<3;k++) {
      const [nx,ny,nz] = axes[k];
      const dot = -nx*x-ny*y+nz*(960-z);
      if (abs(dot) <= r) continue;
      const face = faces[k*2+Number(dot>0)];
      const diffuse = max(0,Math.sign(dot)*(-nx*0.46-ny*0.81+nz*0.36));
      const specular = max(0,Math.sign(dot)*(-nx*0.29-ny*0.52+nz*0.80))**16;
      const rim = (1-abs(nz))**4;
      const intensity = energy*(0.1+0.87*diffuse**1.7+0.83*specular+0.46*rim+dense*(dark ? 0.56 : 0.19)*abs(nz));
      g.fillStyle = colors[min(95,Math.round(64*intensity))];
      g.globalAlpha = alpha*opacity;
      g.beginPath();
      for (const vertex of face) g.lineTo(...vertices[vertex]);
      g.closePath();
      g.fill();
      if (size>1.4 && !dense) {
        g.lineWidth = min(0.96,0.36+size*0.042);
        g.globalAlpha *= (0.36+0.56*diffuse)*min(1,size/3);
        g.strokeStyle = colors[min(95,Math.round(22+56*energy))];
        g.stroke();
      }
    }
  }
  g.restore();
}

// This function also runs in the seekable, offline HyperFrames composition.
export function drawMotion(canvas, film, time) {
  const g = canvas.getContext("2d");
  const { scenes, style, transition, font } = film;
  const scale = Math.min(canvas.width, canvas.height) / 720;
  const w = canvas.width / scale, h = canvas.height / scale;
  const tau = Math.PI * 2;
  const { sin, cos, PI } = Math;
  const clamp = x => Math.max(0, Math.min(1, x));
  const ease = x => 1 - (1 - clamp(x)) ** 4;
  const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
  const cuts = motionTimeline(film);
  let index = 0;
  while (index + 1 < scenes.length && time >= cuts[index + 1]) index++;
  const elapsed = time - cuts[index];
  const length = cuts[index + 1] - cuts[index];
  const paper = style === "paper";

  const bg = paper ? "#f1ebdd" : style === "neon" ? "#0c0525" : "#090a0e";
  const mono = style === "mono";

  function drawLayers(ctx, layers, sceneTime, w, h, ink, poster = false) {
    for (const layer of layers) {
      const [px,py,scale,degrees,alpha] = motionPose(layer,sceneTime);
      let x = px, y = py, size = scale;
      if (!size || !alpha) continue;
      ctx.save();
      ctx.globalAlpha *= alpha;
      if (layer.text) {
        const family = layer.font || font;
        ctx.font = (layer.bold ? "900" : "400") + " 100px " + (family === "sans-serif" ? '"Inter Tight", sans-serif' : family);
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        if (poster && !layer.keys && !layer.via && layer.from.every((v,k)=>v === layer.to[k])) {
          [x,y,size] = fitPosterLabel(w,h,ctx.measureText(layer.text),x,y,size,degrees*PI/180);
        }
      }
      ctx.translate(x*w/100,y*h/100);
      const unit = size * Math.min(w, h) / 10000;
      ctx.scale(unit,unit);
      ctx.rotate(degrees * PI/180);
      const extent = layer.ellipse?.[1] || 50;
      let paint = ink;
      if (!ink) {
        paint = layer.color;
        if (layer.endColor) {
          paint = ctx.createLinearGradient(0, -extent, 0, extent);
          paint.addColorStop(0, layer.color);
          paint.addColorStop(1, layer.endColor);
        }
      }
      ctx.fillStyle = ctx.strokeStyle = paint;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.lineWidth = layer.stroke || 1;
      if (layer.text) {
        if (layer.stroke) ctx.strokeText(layer.text, 0, 0);
        else ctx.fillText(layer.text, 0, 0);
      } else {
        ctx.beginPath();
        if (layer.ellipse) {
          ctx.ellipse(0,0,layer.ellipse[0],layer.ellipse[1],0,0,tau);
        } else {
          ctx.moveTo(...layer.path[0]);
          for(const point of layer.path.slice(1)){
            if(point.length===2) ctx.lineTo(...point);
            else ctx.bezierCurveTo(...point);
          }
        }
        if (layer.stroke) ctx.stroke();
        else ctx.fill();
      }
      ctx.restore();
    }
  }

  function shot(i, u, mix) {
    const scene = scenes[i];
    const ink = scene.ink || (paper ? "#161318" : "#f9f7ec");
    const sceneTime = u;
    const { shape, title, caption } = scene;
    if (i === scenes.length - 1) u = 1 - (1-u) ** 2.6;
    const frame = scene.frame || (title ? "split" : "wide");
    const accent = mono ? "#cccccc" : scene.color;
    const stacked = w < h * 1.16;
    const split = frame === "split" && title;
    const macro = frame === "macro";
    const voxels = shape.startsWith("voxel");
    const kinetic = ["silk", "bloom", "signal", "typeBounce", "typeEcho", "typeFocus", "fieldWave", "fieldVortex", "lockup"].includes(shape);
    const poster = !voxels && frame === "poster" && title;
    const duration = cuts[i + 1] - cuts[i];
    const now = cuts[i] + duration * u;
    const beat = now * film.bpm / 60;
    const hit = Math.exp(-7 * (beat % 1));
    const travel = u * 0.54 + ease(u * 1.8) * 0.28 + smooth((u - 0.7) / 0.3) * 0.18;
    const roll = (i * 0.27 + travel * 0.39) * PI;
    const zoom = macro ? 2.2 + 1.2 * travel : 0.91 + travel * 0.13;
    const centerX = split && !stacked ? w * 0.721 : w / 2;
    const centerY = split && stacked ? h * 0.33 : h / 2;
    const radius = split ? Math.min(stacked ? h * 0.24 : w * 0.227, 300) : 316;
    const rgb = [1,3,5].map(k => parseInt(accent.slice(k,k+2),16));
    const tint = (power, white = 0) => "rgb(" + rgb.map(c => Math.round(c * power + white)).join(",") + ")";

    g.save();
    if (transition === "fade") g.globalAlpha = mix;
    if (transition === "slide") g.translate((1 - mix) * w, 0);
    if (transition === "wipe") {
      g.beginPath();
      g.rect(0, 0, w * mix, h);
      g.clip();
    }
    if (transition === "zoom") {
      g.translate(w / 2, h / 2);
      g.scale(mix, mix);
      g.translate(-w / 2, -h / 2);
    }
    const opacity = g.globalAlpha;
    function gradient(top, bottom, start, end) {
      const paint = g.createLinearGradient(0, start, 0, end);
      paint.addColorStop(0, top);
      paint.addColorStop(1, bottom);
      return paint;
    }
    if (scene.background?.length) {
      const [top, bottom] = scene.background;
      if ((kinetic || voxels) && bottom) {
        const vignette = g.createRadialGradient(w/2,h/2,0,w/2,h/2,Math.hypot(w,h)*0.53);
        vignette.addColorStop(0,top);
        vignette.addColorStop(0.24,top);
        vignette.addColorStop(1,bottom);
        g.fillStyle = vignette;
      } else {
        g.fillStyle = bottom ? gradient(top, bottom, 0, h) : top;
      }
    } else {
      const halo = g.createRadialGradient(centerX,centerY,10,centerX,centerY,Math.max(w,h)*0.72);
      halo.addColorStop(0, paper ? "#ffffff" : tint(style === "neon" ? 0.4 : 0.16, 12));
      halo.addColorStop(0.73, bg);
      halo.addColorStop(1, bg);
      g.fillStyle = halo;
    }
    g.fillRect(0,0,w,h);

    if (kinetic) {
      drawKinetic(g, w, h, film, i, sceneTime, cuts, ink, accent);
      if (scene.layers) {
        if (shape === "lockup" && (i+1 < scenes.length || /[.。]$/.test(title))) g.globalAlpha *= 1-smooth((sceneTime-0.84)/0.1);
        drawLayers(g, scene.layers, sceneTime, w, h, mono ? ink : null);
        g.globalAlpha = opacity;
      }
      if (film.imprint) drawImprint(g,w,h,film,cuts[i]+duration*sceneTime,i,ink,accent);
      g.restore();
      return;
    }

    function lettering(x, y, size, width, color, align, outline = false) {
      g.save();
      g.textBaseline = "middle";
      g.textAlign = align;
      const family = font === "sans-serif" ? '"Inter Tight", sans-serif' : font;
      g.font = "850 " + size + "px " + family;
      const fit = Math.min(1, width / Math.max(g.measureText(title).width,1));
      g.fillStyle = g.strokeStyle = color;
      g.lineWidth = 1.85/fit;
      g.lineJoin = "round";
      const rise = 0.58 * (1 - ease(u * 4));
      g.beginPath();
      g.rect(0,y - size * 0.62,w,size * 1.24);
      g.clip();
      g.translate(x, y + size * (0.8 * rise + 0.045)*fit);
      g.scale(fit,fit);
      if (outline) g.strokeText(title, 0, 0);
      else g.fillText(title, 0, 0);
      g.restore();
    }
    if (poster) lettering(w/2,h/2,395,w*0.88,ink,"center");
    g.save();
    if (voxels) drawVoxels(g, w, h, film, i, sceneTime, cuts[i]+duration*sceneTime, ink, drawLayers);
    g.translate(centerX,centerY);
    const unit = radius / 300 * zoom * (1 + hit * 0.018);
    g.scale(unit,unit);

    // Sweep fluted cross sections along a rotating 3D centreline. Depth
    // sorting handles the crossings; projected tangents orient the facets.
    if (shape === "knot" || shape === "coil") {
      const knot = shape === "knot";
      const pitch = 0.57 + 0.49 * sin(roll);
      const yaw = roll * (knot ? 1.2 : 0.55) + 0.1 * now;
      const spin = roll * 0.7 + 0.23;
      const count = knot ? 420 : 300;
      const sections = [];
      for (let j = 0; j < count; j++) {
        const a = tau * j / count;
        const rho = knot ? 153 + 67 * cos(a * 3) : 194;
        const x = rho * cos(a * (knot ? 2 : 1));
        const y = rho * sin(a * (knot ? 2 : 1));
        const z = knot ? 108 * sin(3 * a) : 130 * sin(3 * a + spin);
        const xx = x * cos(yaw) - z * sin(yaw);
        const zz = x * sin(yaw) + z * cos(yaw);
        const yy = y * cos(pitch) + zz * sin(pitch);
        const depth = zz * cos(pitch) - y * sin(pitch);
        const p = 1070 / (1070 - depth);
        const size = (knot ? 63 : 95 + 23 * sin(a * 4 - roll * 3)) * p;
        sections.push({ j, x: (xx*cos(spin)-yy*sin(spin))*p, y: (yy*cos(spin)+xx*sin(spin))*p, depth, size, a });
      }
      const sorted = sections.slice().sort((a,b) => a.depth-b.depth);
      for (const s of sorted) {
        const next = sections[(s.j + 1) % count], prev = sections[(s.j + count - 1) % count];
        const dx = next.x - prev.x, dy = next.y - prev.y, dz = next.depth - prev.depth;
        const angle = Math.atan2(dy,dx);
        const facing = Math.abs(dz) / Math.hypot(dx,dy,dz);
        const side = 0.6 + 0.4 * sin(angle * 2 - 0.5 + roll);
        const light = (0.32 + 0.68 * clamp((s.depth + 180) / 350)) * (0.62 + side * 0.38);
        g.save();
        g.translate(s.x,s.y);
        g.rotate(angle);
        const r = s.size;
        const half = Math.max(4, r * facing);
        const shine = g.createLinearGradient(0,-r,0,r);
        const glint = 0.38 + sin(s.a * 4 - roll * 2) * 0.18;
        shine.addColorStop(0, tint(0.55,125 * light));
        shine.addColorStop(0.08, tint(light * 0.86,8));
        shine.addColorStop(glint - 0.08, tint(0.35 * light,7));
        shine.addColorStop(glint, tint(light, 179 * light * side));
        shine.addColorStop(glint + 0.14, tint(1.15 * light,4));
        shine.addColorStop(0.79, tint(0.11 * light, 4));
        shine.addColorStop(1, tint(light,20));
        g.fillStyle = shine;
        g.beginPath();
        g.ellipse(0,0,half,r,0,0,tau);
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = tint(0.07,3);
        g.stroke();
        g.lineWidth = 0.65;
        g.strokeStyle = tint(0.45 * light,124 * light * side);
        g.stroke();
        g.restore();
      }
    } else if (shape === "tunnel") {
      const distance = travel * 10;
      for (let j = 50; j >= 0; j--) {
        const z = j + 1 - (distance % 1);
        const r = 1400 / Math.max(z,0.05);
        const phase = (z + distance) * 0.16;
        g.save();
        g.translate(70*sin(phase),62*cos(phase*1.3));
        g.rotate(phase + roll);
        g.strokeStyle = tint(Math.pow(1-z/52,2), 8);
        g.lineWidth = r * 0.044;
        g.beginPath();
        g.roundRect(-r,-r,2*r,2*r,r*0.35);
        g.stroke();
        g.restore();
      }
    } else if (shape === "type") {
      g.restore();
      const lines = Math.ceil(h / 190);
      for(let j = -lines; j <= lines; j++){
        const offset = Math.sign(j)*w*0.22*(1-travel);
        lettering(w/2+offset, h/2+j*202,221,w*0.9,j===0?ink:accent,"center",j!==0);
      }
      g.save();
    } else if (!voxels && shape !== "vector") {
      g.rotate(roll);
      const n = shape === "particles" ? 1100 : 80;
      for(let j=0;j<n;j++){
        const a = j/n * tau, phase = a*3 + travel*tau;
        const y = (j-40)*5.1;
        const r = 252 + 30*sin(phase);
        g.fillStyle = g.strokeStyle = tint(0.66+0.34*cos(phase), 30 * (1+sin(a+roll)));
        g.lineWidth = 2;
        g.beginPath();
        switch(shape) {
          case "particles": {
            const angle = j*2.39996 + travel*(1+j%5)*0.48;
            const orbit = Math.sqrt(j/n) * r * (1 + 0.18*sin(phase));
            g.arc(orbit*cos(angle), orbit*sin(angle), 0.8 + j%4, 0,tau);
            g.fill();
            continue;
          }
          case "grid": {
            const x = j%10-4.5, row = Math.floor(j/10)-3.5;
            const side = 27+20*sin(travel*tau+Math.hypot(x,row));
            g.fillRect(x*50-side/2,row*50-side/2,side,side);
            continue;
          }
          case "rings":
            if(j%4) continue;
            g.lineWidth = 7;
            g.arc(0,0,22+j*3.4,phase,phase+4.6);
            break;
          case "wave":
            g.moveTo(-290,y);
            g.bezierCurveTo(-80,y+sin(a+travel*tau)*280,80,y-sin(a+travel*tau)*280,290,y);
            break;
          case "ribbon":
            g.moveTo(-270,166*sin(phase));
            g.bezierCurveTo(-80,-326*cos(a),40,355*sin(a),270,153*cos(phase));
            break;
          case "fan":
            g.lineWidth = 7;
            g.moveTo(cos(a)*80,sin(a)*80);
            g.lineTo(cos(a+0.6)*r,sin(a+0.6)*r);
            break;
          case "orbit":
            g.ellipse(0,0,r,r*(0.46+0.12*sin(phase)),a,0,tau);
            break;
        }
        g.stroke();
      }
    }
    g.restore();

    // Silhouette layers form the mesh itself, never a second foreground illustration.
    if (scene.layers && shape !== "voxelArt") drawLayers(g, scene.layers, sceneTime, w, h, mono ? ink : null, frame === "poster");

    if (poster && shape !== "type") {
      g.globalAlpha = opacity * 0.88;
      lettering(w/2,h/2,395,w*0.88,ink,"center",true);
      g.globalAlpha = opacity;
    }
    const centered = frame === "center" || (split && stacked);
    const tx = centered ? w/2 : w*0.06;
    const ty = frame === "center" ? h/2 : split ? (stacked ? h*0.73 : h/2) : h-111;
    const align = centered ? "center" : "left";
    const width = w*(split && !stacked ? 0.405 : 0.87);
    const large = !!split || frame === "center";
    if (voxels) drawSceneTitle(g,w,h,film,i,sceneTime,ink,accent);
    else if(title && !poster && shape !== "type" && shape !== "voxelText"){
      if(!split) {
        g.shadowColor = paper ? "#ffffff" : "#000000";
        g.shadowBlur = 22*scale;
      }
      lettering(tx,ty,large ? 128 : 60,width,ink,align);
    }
    if (voxels && caption && !film.imprint) {
      const margin = 0.05*w;
      const y = h - 39;
      g.fillStyle = scene.background?.at(-1) || bg;
      g.fillRect(0,h-70,w,70);
      g.fillStyle = ink;
      g.font = "600 17px monospace";
      g.textAlign = "left";
      g.fillText(String(i+1).padStart(2,"0")+"  /  "+caption,margin,y,w*0.63);
      g.textAlign = "right";
      g.fillText((cuts[i]+sceneTime*duration).toFixed(2)+" s",w-margin,y);
      g.fillStyle = accent;
      g.fillRect(margin,y+14,(w-2*margin)*(cuts[i]+sceneTime*duration)/film.seconds,3);
    } else if(caption) {
      g.globalAlpha = opacity*ease((u-0.07)*4);
      g.fillStyle = ink;
      g.textAlign = align;
      g.font = "500 " + (large ? 28 : 24) + "px " + font;
      g.fillText(caption,tx,large && shape!=="type" ? ty+118 : h-(film.imprint ? 78 : 43),width);
    }
    if (film.imprint) {
      g.globalAlpha = opacity;
      drawImprint(g,w,h,film,cuts[i]+duration*sceneTime,i,ink,accent);
    }
    g.restore();
  }

  g.save();
  g.scale(scale, scale);
  const continuous = index > 0 && ["voxel", "field", "silk", "bloom"].some(prefix =>
    scenes[index-1].shape.startsWith(prefix) && scenes[index].shape.startsWith(prefix));
  const mix = index && !continuous && transition !== "cut" ? ease(elapsed / Math.min(0.36,length*0.29)) : 1;
  if (mix < 1) shot(index-1,1,1);
  shot(index,clamp(elapsed / length),mix);
  g.restore();
}
