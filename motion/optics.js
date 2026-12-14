// A closed bundle has a continuous reflective skin. Sample the actual folded
// surface, shade interpolated normals, and depth-test the crossing folds.
export function drawFilamentSurface(g, w, h, sample, focal, ink, tint, power, time) {
  const { min, max, ceil, floor, sin, sqrt, PI, abs } = Math;
  const density = min(3.2,2*g.getTransform().a);
  if (density <= 0) return;
  const rows = 60, cols = 300;
  const points = [];
  let left = w, right = -w, top = h, bottom = -h;
  for (let i = 0; i < cols; i++) {
    const a = i*2*PI/cols;
    for (let j = 0; j < rows; j++) {
      const [x,y,z] = sample(a,j*2*PI/rows);
      const zoom = focal/(1150-z);
      const u = x*zoom, v = y*zoom;
      left = min(left,u);
      right = max(right,u);
      top = min(top,v);
      bottom = max(bottom,v);
      points.push({ x,y,z,u,v,nx:0,ny:0,nz:0 });
    }
  }
  left = floor(max(left-1,-w/2));
  top = floor(max(top-1,-h/2));
  const width = ceil((min(right+1,w/2)-left)*density);
  const height = ceil((min(bottom+1,h/2)-top)*density);
  if (width <= 0 || height <= 0) return;
  const bitmap = new OffscreenCanvas(width,height);
  const ctx = bitmap.getContext("2d");
  const pixels = ctx.createImageData(width,height);
  const data = pixels.data;
  const depth = new Float32Array(width*height);
  depth.fill(-Infinity);
  const at = (i,j) => points[((i+cols)%cols)*rows + (j+rows)%rows];
  for (let i=0;i<cols;i++) {
    for (let j=0;j<rows;j++) {
      const point = at(i,j);
      const a = at(i-1,j), b = at(i+1,j), c = at(i,j-1), d = at(i,j+1);
      const x = b.x-a.x, y = b.y-a.y, z = b.z-a.z;
      const u = d.x-c.x, v = d.y-c.y, w = d.z-c.z;
      const nx = y*w-z*v, ny = z*u-x*w, nz = x*v-y*u;
      const k = 1/max(1e-10,sqrt(nx*nx+ny*ny+nz*nz));
      point.nx = k*nx;
      point.ny = k*ny;
      point.nz = k*nz;
      point.u = (point.u-left)*density-0.5;
      point.v = (point.v-top)*density-0.5;
    }
  }

  // The large key, strip lights and dark flags are fixed in the studio.
  // Mapping the reflected view vector keeps highlights sliding over the metal.
  const shift = 0.16*sin(time*1.9);
  const gain = 1+0.32*power;
  function triangle(a,b,c) {
    const x0 = max(0,ceil(min(a.u,b.u,c.u))), x1 = min(width-1,floor(max(a.u,b.u,c.u)));
    const y0 = max(0,ceil(min(a.v,b.v,c.v))), y1 = min(height-1,floor(max(a.v,b.v,c.v)));
    const ux = b.u-a.u, uy = b.v-a.v, vx = c.u-a.u, vy = c.v-a.v;
    const det = ux*vy-uy*vx;
    if (abs(det)<1e-8) return;
    const du = vy/det, dv = -uy/det;
    for (let y=y0; y<=y1; y++) {
      let u = ((x0-a.u)*vy-(y-a.v)*vx)/det;
      let v = (ux*(y-a.v)-uy*(x0-a.u))/det;
      for (let x=x0; x<=x1; x++, u+=du, v+=dv) {
        if (u < -1e-6 || v < -1e-6 || u+v>1.000001) continue;
        const k = 1-u-v;
        const z = k*a.z+u*b.z+v*c.z;
        const id = y*width+x;
        if (depth[id] >= z) continue;
        depth[id] = z;
        const nx = k*a.nx+u*b.nx+v*c.nx;
        const ny = k*a.ny+u*b.ny+v*c.ny;
        const nz = k*a.nz+u*b.nz+v*c.nz;
        const eyeX = -(x/density+left)/focal, eyeY = -(y/density+top)/focal;
        const d = (nx*eyeX + ny*eyeY + nz)/max(0.001,nx*nx+ny*ny+nz*nz);
        const rx = 2*d*nx-eyeX, ry = 2*d*ny-eyeY, rz = 2*d*nz-1;
        const key = max(0,min(1,(0.48-abs(ry+0.39+0.25*rx+shift))*4.6))*max(0,min(1,2*rz+0.8));
        const edge = 1/(1+740*(rx-0.3*ry+0.48+shift)**2);
        const strip = 1/(1+1060*(ry-0.62+rx*0.33)**2);
        const rim = 1/(1+46*d*d);
        const bounce = (0.5-0.5*rz)**2*(0.5+0.44*ry);
        const shade = (0.91+z*0.00115)*gain;
        const base = shade*(0.055 + 0.53*bounce+0.22*(1-ry)*key+0.18*rx*rx);
        const spec = shade*(0.59*key**2+0.65*edge+0.72*strip+0.66*rim);
        const hot = 102*spec*spec;
        const offset = id*4;
        data[offset] = 3+tint[0]*base+ink[0]*spec+hot;
        data[offset+1] = 5+tint[1]*base+ink[1]*spec+hot*0.98;
        data[offset+2] = 10+tint[2]*base*1.11+ink[2]*spec+hot*0.98;
        data[offset+3] = 255;
      }
    }
  }
  for (let i=0;i<cols;i++) {
    for (let j=0;j<rows;j++) {
      const a = at(i,j), b = at(i+1,j), c = at(i+1,j+1), d = at(i,j+1);
      triangle(a,b,c);
      triangle(a,c,d);
    }
  }
  ctx.putImageData(pixels,0,0);
  g.imageSmoothingQuality = "high";
  g.drawImage(bitmap,left,top,width/density,height/density);
}

// Trace into convex, double-tapered crystal petals. Rasterise the visible
// facets first; the more expensive internal reflections run once per pixel.
export function drawCrystal(g, camera, open, time, strike, ink, accent) {
  const { sin, cos, PI, abs, max, min, sqrt, hypot, ceil, floor } = Math;
  const transform = g.getTransform();
  const scale = transform.a;
  if (scale<=0) return;
  const tau = 2*PI;
  const alpha = g.globalAlpha;
  const [yaw,tilt,zoom] = camera;
  const ca = cos(yaw*PI/180), sa = sin(yaw*PI/180);
  const ct = cos(tilt*PI/180), st = sin(tilt*PI/180);
  const rgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const key = rgb(ink), tint = rgb(accent);
  const charge = max(0,strike);
  const focal = 1150*zoom;
  const spin = 0.39*time + 0.52*(open-1) + 0.061*strike;
  const faces = [], triangles = [], glints = [];
  let left = 1e4, right = -1e4, top = 1e4, bottom = -1e4;
  function project(x,y,z) {
    const d = ca*z-sa*x;
    const X = ca*x+sa*z, Y = ct*y-st*d, Z = st*y+ct*d;
    const q = 1/(1150-Z), u = X*q*focal, v = Y*q*focal;
    left = min(left,u);
    top = min(top,v);
    right = max(right,u);
    bottom = max(bottom,v);
    return {x:X,y:Y,z:Z,u,v,q};
  }
  for (let ring=0;ring<4;ring++) {
    const count = ring===3 ? 8 : 12;
    for (let j=0;j<count;j++) {
      const azimuth = j*tau/count;
      const lean = (1-open)*1.04+ring*0.17 + 0.2*sin(3*azimuth-time*2.1)+0.06*strike;
      const angle = azimuth+spin+ring*PI/12+0.16*ring*sin(1.13*time);
      const length = [284,235,180,107][ring]*(1+0.1*cos(j*PI)+0.054*strike);
      const width = [48,45,36,29][ring];
      const twist = 0.52*sin(2.5*time+azimuth*2+ring) + 0.29;
      function point(t,b,h) {
        const height = h*width*cos(twist)+b*width*sin(twist);
        const offset = b*width*cos(twist)-h*width*sin(twist);
        const r = length*t*cos(lean)-height*sin(lean);
        const z = length*t*sin(lean)+height*cos(lean)+ring*20;
        return project(r*cos(angle)-offset*sin(angle),r*sin(angle)+offset*cos(angle),z);
      }
      const body = point(0.53,0,0);
      const planes = [];
      const sections = [[0,0],[0.5,0.87],[0.68,1],[0.84,0.72],[1,0]].map(([t,r])=>
        Array.from({length:8},(_,n)=>{
          const a = tau*n/8 + 0.34;
          return point(t+r*0.054*cos(a),r*cos(a),0.78*r*sin(a));
        }));
      glints.push([sections[4][0],max(0,cos(3*angle+1.83*time))**24]);
      for (let k=0;k<4;k++) {
        for (let n=0;n<8;n++) {
          const a = sections[k][n], b = sections[k+1][n];
          const c = sections[k+1][(n+1)%8], d = sections[k][(n+1)%8];
          const e = k===3 ? d : c;
          const ax = b.x-a.x, ay = b.y-a.y, az = b.z-a.z;
          const bx = e.x-a.x, by = e.y-a.y, bz = e.z-a.z;
          let nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx;
          const sign = nx*(a.x-body.x)+ny*(a.y-body.y)+nz*(a.z-body.z);
          const inv = Math.sign(sign)/hypot(nx,ny,nz);
          nx *= inv;
          ny *= inv;
          nz *= inv;
          const dist = nx*a.x+ny*a.y+nz*a.z;
          const side = planes.length;
          planes.push({nx,ny,nz,dist});
          if (nz*1150<=dist) continue;
          const id = faces.push({planes,side});
          if (k<3) triangles.push({a,b,c,id});
          if (k>0) triangles.push({a,b:k===3 ? b : c,c:d,id});
        }
      }
    }
  }
  const density = min(2.25,scale*1.58);
  left = floor(max(left-1,-transform.e/scale));
  top = floor(max(top-1,-transform.f/scale));
  const width = ceil((min(right+1,(g.canvas.width-transform.e)/scale)-left)*density);
  const height = ceil((min(bottom+1,(g.canvas.height-transform.f)/scale)-top)*density);
  if (width <= 0 || height <= 0) return;
  const depth = new Float32Array(width*height);
  const surface = new Uint16Array(width*height);
  for (const {a,b,c,id} of triangles) {
    const x0 = max(0,ceil((min(a.u,b.u,c.u)-left)*density-0.5));
    const x1 = min(width-1,floor((max(a.u,b.u,c.u)-left)*density-0.5));
    const y0 = max(0,ceil((min(a.v,b.v,c.v)-top)*density-0.5));
    const y1 = min(height-1,floor((max(a.v,b.v,c.v)-top)*density-0.5));
    const ux = b.u-a.u, uy = b.v-a.v, vx = c.u-a.u, vy = c.v-a.v;
    const det = ux*vy-uy*vx;
    if (abs(det)<1e-8) continue;
    const du = vy/(density*det), dv = -uy/(density*det);
    for (let y=y0;y<=y1;y++) {
      const dx = left+(x0+0.5)/density-a.u, dy = top+(y+0.5)/density-a.v;
      let u = (dx*vy-dy*vx)/det;
      let v = (ux*dy-uy*dx)/det;
      for (let x=x0;x<=x1;x++,u+=du,v+=dv) {
        if (u<0 || v<0 || u+v>1) continue;
        const q = a.q+(b.q-a.q)*u+(c.q-a.q)*v;
        const i = y*width+x;
        if (q<=depth[i]) continue;
        depth[i] = q;
        surface[i] = id;
      }
    }
  }
  const bitmap = new OffscreenCanvas(width,height);
  const ctx = bitmap.getContext("2d");
  const image = ctx.createImageData(width,height);
  const data = image.data;
  const shift = 0.17*sin(2.2*time);
  function lighting(x,y,z) {
    const panel = max(0,min(1,12*(0.17-abs(y+0.38+0.34*x+shift))));
    const a = x*0.82+y*0.16-z*0.48+0.21;
    const b = y-0.23*x+0.41*z-0.32;
    const strip = y+0.3*x+0.17*z-0.09;
    return 0.007+panel*(1.32+0.84*z)+3.1/(1+3200*a*a)+2.7/(1+7800*b*b)+1.1/(1+410*strip*strip);
  }
  const eta = 1/1.52;
  for (let i=0; i<surface.length; i++) {
    const face = faces[surface[i]-1];
    if (!face) continue;
    const {planes,side} = face;
    let plane = planes[side];
    const sx = (left+(i%width+0.5)/density)/focal;
    const sy = (top+(floor(i/width)+0.5)/density)/focal;
    const distance = 1/depth[i];
    let x = sx*distance, y = sy*distance, z = 1150-distance;
    const l = 1/sqrt(1+sx*sx+sy*sy);
    let dx = l*sx, dy = l*sy, dz = -l;
    const dot = -(dx*plane.nx+dy*plane.ny+dz*plane.nz);
    const front = lighting(dx+2*dot*plane.nx,dy+2*dot*plane.ny,dz+2*dot*plane.nz);
    const refract = eta*dot-sqrt(1-eta*eta*(1-dot*dot));
    dx = dx*eta+refract*plane.nx;
    dy = dy*eta+refract*plane.ny;
    dz = dz*eta+refract*plane.nz;
    let path = 0, rim = 10, inside = 0, energy = 0, glare = 0;
    for (let k=0;k<4;k++) {
      let nearest = 1e4, cosine = 0, next;
      for (let j=0;j<planes.length;j++) {
        const p = planes[j];
        if (p===plane) continue;
        const gap = p.dist-p.nx*x-p.ny*y-p.nz*z;
        if (k===0 && gap<rim) rim=gap;
        const d = p.nx*dx+p.ny*dy+p.nz*dz;
        if (d<=0 || gap>=nearest*d) continue;
        nearest = gap/d;
        cosine = d;
        next = p;
      }
      if (!next) break;
      plane = next;
      x += dx*nearest;
      y += dy*nearest;
      z += dz*nearest;
      path += nearest;
      energy += 1/(1+0.00077*(x*x+y*y+z*z));
      const yBand = y+0.24*x-0.65*z+56*sin(time*2.63);
      glare += 1/(1+0.007*yBand*yBand);
      const exit = 1-(1-cosine*cosine)/(eta*eta);
      if (exit>0) {
        const v = sqrt(exit)-cosine/eta;
        const rz = dz/eta+v*plane.nz;
        inside = lighting(dx/eta+v*plane.nx-x*0.003,dy/eta+v*plane.ny-y*0.003,rz);
        break;
      }
      dx -= 2*cosine*plane.nx;
      dy -= 2*cosine*plane.ny;
      dz -= 2*cosine*plane.nz;
    }
    const edge = 1/(1+93*rim*rim);
    const spec = (0.069+0.35*(1-dot)**3)*front + edge*(0.12+0.36*front);
    const transmit = (inside+0.44*glare+0.84*energy)/(1+path*0.007);
    const light = (0.033+0.81*transmit+0.075*energy)*(1+0.38*charge);
    const flash = (1.11*spec+max(0,light-0.72)**2*0.93)*(1+0.43*charge);
    const p = i*4;
    const dispersion = 0.13*glare*(0.5+0.5*dz);
    data[p] = 5+tint[0]*(light+dispersion)+key[0]*spec+225*flash;
    data[p+1] = 7+tint[1]*light+key[1]*spec+233*flash;
    data[p+2] = 15+tint[2]*(light-dispersion)+key[2]*spec+255*flash;
    data[p+3] = 255;
  }
  ctx.putImageData(image,0,0);
  function glow(x,y,r,c,opacity) {
    const halo = g.createRadialGradient(x,y,0,x,y,r);
    halo.addColorStop(0,c);
    halo.addColorStop(1,c+"00");
    g.globalAlpha = alpha*min(1,opacity);
    g.fillStyle = halo;
    g.fillRect(x-r,y-r,2*r,2*r);
  }
  g.save();
  glow(0,0,524*zoom,accent,0.1+charge*0.085);
  for (let i=1;i<=195;i++) {
    const a = 2.39996*i+0.14*time;
    const radius = 110+395*((0.7549*i)%1)+24*sin(time*1.4+a);
    const x = radius*cos(a)*zoom*1.22, y = radius*sin(a)*zoom;
    const light = (0.53+0.47*cos(23*i+time*3))**3;
    const r = (0.9+0.8*cos(6*i))*zoom*(1+0.59*charge);
    g.globalAlpha = alpha*light*(0.55+0.21*charge);
    g.fillStyle = i%6 ? accent : "#fff7ef";
    g.beginPath();
    g.arc(x,y,r,0,tau);
    g.fill();
  }
  g.globalAlpha = alpha;
  g.imageSmoothingQuality = "high";
  g.drawImage(bitmap,left,top,width/density,height/density);
  g.globalCompositeOperation = "screen";
  const core = project(0,0,68);
  glow(core.u,core.v,(106+66*charge)*zoom,accent,0.53);
  glow(core.u,core.v,(19+28*charge)*zoom,"#fff7e1",0.93);
  for (const [point,p] of glints) {
    if (p<0.01) continue;
    glow(point.u,point.v,37*zoom,accent,(0.28+0.51*charge)*p);
    glow(point.u,point.v,6*zoom,"#fff6e1",p*0.8);
  }
  g.restore();
}
