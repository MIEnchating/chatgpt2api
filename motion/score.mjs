import { motionTimeline } from "./animation.js";
import { motionCues } from "./kinetic.js";

// Synthesize per-action transients, pitched resonances, stereo air and a
// diffused tail. The mixer remains deterministic under offline re-renders.
function foley(scene, start, length, beat, last, voice, noise) {
  const { sin, exp, PI, max, min, abs } = Math;
  const tau = PI*2;
  const root = 55*2**(scene.note/12);
  const hz = offset => root * 2**(offset/12);
  const type = scene.shape;
  const field = type.startsWith("field");
  const silk = type === "silk";
  const bounce = type === "typeBounce";
  const tail = type === "lockup";
  const echo = type === "typeEcho";

  function impact(time, gain, tone, pan) {
    voice(time,0.71,0,gain,t => exp(-7*t) * (
      sin(tau*root*0.79*t+18*(1-exp(-37*t))) + 0.31*sin(tau*root*1.58*t+12*(1-exp(-37*t)))));
    let band = 0;
    voice(time,0.16,pan,gain*0.56,t => {
      band += (noise()-band)*0.72;
      return (band*2.8+sin(tau*tone*t)*0.4)*exp(-59*t);
    });
  }

  function shimmer(time, tone, gain, pan, length) {
    voice(time,length,pan,gain,t => {
      const phase = tau*tone*t;
      return exp(-4.4*t/length)*(sin(phase + 0.86*exp(-13*t)*sin(phase*2.01))
        + 0.45*sin(phase*1.003)+0.16*sin(phase*3.002)*exp(-6*t));
    });
    voice(time+0.75*beat,length,-pan,0.27*gain,t =>
      exp(-5*t/length)*(sin(tau*tone*1.002*t) + 0.32*sin(tau*tone*2*t)));
  }

  function rush(time, attack, decay, pan, gain) {
    let lp = 0, lower = 0;
    voice(time-attack,attack+decay,pan,gain,t => {
      const x = t-attack;
      const amp = exp(-abs(x)*(x<0 ? 4/attack : 5/decay));
      lp += (noise()-lp)*(0.035+amp*0.21);
      lower += (lp-lower)*0.036;
      return (lp-lower)*amp;
    });
  }

  // Resolve each phrase over the next cut, leaving room for the attacks.
  for (const [i, offset] of [0,7,12,19,26].entries()) {
    const f = tau*hz(offset);
    const l = length+0.63;
    const pad = (silk || tail ? 0.077 : bounce ? 0.028 : 0.043) / (1+i*0.24);
    voice(start,l,(i%2 ? 1 : -1)*0.16*i,pad,t => {
      const swell = min(1,t*3.4,(l-t)*1.54);
      return swell*(sin(f*t+0.45*sin(5*t+i)) + 0.83*sin(f*t*0.996+0.8) + 0.31*sin(2*f*t));
    });
  }
  if (start > 0) {
    rush(start, min(0.43,0.4*length),0.27,-0.56,0.34);
    rush(start+0.038,0.26,0.69,0.46,0.29);
  }
  const cues = motionCues(scene,last);
  for (let j = 0; j < cues.length; j++) {
    const time = start+cues[j]*length;
    const pan = 0.44*(j*2/max(1,cues.length-1)-1);
    if (type.startsWith("voxel")) {
      const speed = type === "voxelTunnel";
      const count = speed ? 12 : 7;
      const gain = !j ? 0.54 : j===1 ? 0.33 : 0.24;
      impact(time,gain,1100+250*j,pan);
      shimmer(time,hz([12,24,19,31][j%4]),gain*0.36,-pan,1.05);
      if (j === 1 || speed) rush(time,0.31,speed ? 0.64 : 0.27,-pan,0.47);
      // Panned metallic grains follow the stagger across the individual tiles.
      for (let k=0; k<count; k++) {
        const at = time + (k/count)**1.7*min(0.48,length*0.28);
        const tone = hz([31,36,43,48,50][k%5])*(0.98+0.04*noise());
        voice(at,0.112,0.84*sin(13*k+pan),0.054*(1-k/count*0.68),t =>
          exp(-68*t)*(sin(tau*tone*t) + 0.66*sin(tau*tone*1.46*t) + 0.93*noise()));
      }
    } else if (type === "bloom") {
      const tone = hz([24,31,36,38][j%4]);
      const final = last && j===cues.length-1;
      impact(time,j===0 ? 0.46 : 0.26,tone*3.4,pan);
      rush(time,0.22,0.42,-pan,0.29);
      shimmer(time,tone,0.17,pan,final ? 0.91 : 1.63);
      // Inharmonic glass modes. High partials die away before the long note.
      for (const [n,f] of [2.17,3.85,5.44,7.23].entries()) {
        const mode = tone*f*tau;
        voice(time+0.004*n,0.9,0.58*sin(5*n-j),0.054/(1+0.51*n),t =>
          exp(-(7+4*n)*t)*(sin(mode*t)+0.41*sin(mode*1.002*t)));
      }
      if (final) shimmer(time,hz(12),0.135,-pan,1.23);
    } else if (type === "signal") {
      const f = hz([12,19,24,31,36][j%5]);
      impact(time,0.31,f*6,pan);
      shimmer(time,f,0.29,pan,1.48);
      shimmer(time+0.012,f*2,0.085,-pan,0.88);
    } else if (bounce) {
      impact(time,0.36,1700-j*58,pan);
      shimmer(time,hz([19,16,14,12,7,0][j%6]),0.115,pan,0.35);
      impact(time+0.14*length,0.055,1290,pan*0.4);
    } else if (field) {
      impact(time,j%2 ? 0.51 : 0.62,1020+110*j,pan);
      rush(time,0.12,0.39,pan,0.31);
      shimmer(time,hz([12,19,24,26][j%4]),0.13,-pan,0.86);
      for (let k=1;k<=5;k++) {
        voice(time+0.052*k,0.08,k%2 ? -0.64 : 0.64,0.045/k,t =>
          (noise()+sin(tau*(1810+k*260)*t))*exp(-72*t));
      }
    } else if (echo) {
      const gain = 0.88**j;
      impact(time,0.38*gain,1250,pan);
      shimmer(time,hz(j%2 ? 19 : 12),0.19*gain,pan,1.35);
      rush(time,0.085,0.24,-pan,0.34*gain);
    } else if (type === "typeFocus") {
      rush(time,0.3,0.36,pan,0.23);
      shimmer(time,hz([19,31,24][j%3]),0.17,-pan,1.31);
    } else {
      if (!j) impact(time,tail ? 0.52 : 0.4,1420,0);
      if (silk) {
        rush(time,0.27,0.48,pan,0.25);
        const tone = hz([7,14,19,12][j%4]);
        voice(time,0.54,pan,0.155,t =>
          (sin(tau*tone*(t+1.6*t*t))+0.31*sin(tau*tone*2.1*t))*exp(-11*t));
        for (let k=1;k<=5;k++) {
          const f = tone*(3+k*0.44);
          voice(time+0.025*k*k,0.094,-pan*1.32,0.055/k,t => sin(tau*f*(t+5*t*t))*exp(-53*t));
        }
      }
      shimmer(time,hz([12,19,26,31][j%4]),0.19,pan,1.86);
      if (tail && j===0) shimmer(time,hz(7),0.14,-pan,2.45);
    }
  }
  if (!last && (type === "fieldVortex" || type === "signal" || type === "silk")) {
    const rise = min(0.64, length*0.37);
    rush(start+length,rise,0.68,0.42,0.47);
    voice(start+length-rise,rise,0,0.12,t =>
      sin(tau*root*(t+3*t*t/rise))*t/rise);
  }
  if (type === "vector") {
    for (const layer of (scene.layers || []).slice(0,8)) {
      const [a,b] = layer.timing || [0,1];
      for (const [fraction,x] of layer.keys || []) {
        const time = start + length*(a+(b-a)*fraction);
        impact(time,0.1,1020,Math.max(-0.7,min(0.7,x/100-0.5)));
      }
    }
  }
}

function ambience(left, right, rate) {
  for (const [delay, pan] of [[0.047,0.78],[0.061,-0.83],[0.089,0.41],[0.127,-0.35]]) {
    const size = Math.round(delay*rate);
    const line = new Float32Array(size);
    let low = 0;
    for (let k=0; k<left.length; k++) {
      const at = k%size;
      low += 0.32*(line[at]-low);
      line[at] = (left[k]+right[k])*0.5 + low*0.56;
      left[k] += low*0.078*(1-pan);
      right[k] += low*0.078*(1+pan);
    }
  }
}

// Schedule the score first so notes and transition tails can overlap a cut.
export function scoreChannels(film, rate) {
  const { seconds, music, scenes, volume, bpm } = film;
  const cuts = motionTimeline(film);
  const n = rate * seconds;
  const left = new Float32Array(n), right = new Float32Array(n);
  const beat = 60 / bpm;
  const tau = Math.PI * 2;
  const pulse = music === "pulse";
  const ambient = music === "ambient";
  let seed = 12345;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  function voice(start, length, pan, amplitude, sound) {
    const from = Math.round(start * rate);
    const until = Math.min(n, from + Math.round(length * rate));
    for (let k = Math.max(0, from); k < until; k++) {
      const t = (k - from) / rate;
      const v = sound(t) * amplitude * Math.min(1, t * 600, (length - t) * 50);
      left[k] += v * (1 - pan);
      right[k] += v * (1 + pan);
    }
  }
  const { sin, exp } = Math;
  scenes.forEach((scene, i) => {
    const start = cuts[i], length = cuts[i+1]-start;
    const last = i === scenes.length-1;
    if (music === "foley" || pulse) {
      foley(scene,start,length,beat,last,voice,noise);
      if (!pulse) return;
    }
    const root = 55 * 2 ** (scene.note / 12);
    const chord = pulse ? [12,19,26] : [0,7,12,15,22];
    for (const [j, semitones] of chord.entries()) {
      const freq = tau * root * 2 ** (semitones / 12);
      voice(start, length + 0.28, 0.25 * (j%3-1), ambient ? 0.085 : 0.043, t =>
        Math.min(1,t*5,(length+0.28-t)*3.57) * (sin(freq*t) + 0.6*sin(freq*t*1.003)));
    }
    if (i && !pulse) {
      let filtered = 0;
      voice(start-0.26,0.57,i%2 ? 0.25 : -0.25,0.23,t => {
        filtered += (noise() - filtered) * (0.1 + 0.54 * exp(-14*Math.abs(t-0.26)));
        return filtered * exp(-13*Math.abs(t-0.26));
      });
    }
    if (!pulse) voice(start,0.58,0,0.32,t => sin(tau*48*t + 16*(1-exp(-36*t))) * exp(-7*t));
    for(let step=0; step*beat/2 < length-0.001; step++){
      const t = start + step*beat/2;
      if(last && step>1 && t>seconds-(pulse ? Math.min(1.58,0.48*length) : 0.86)) break;
      if(pulse) {
        const intense = scene.shape === "voxelTunnel" || scene.shape === "fieldVortex";
        const airy = scene.shape === "silk" || scene.shape === "typeFocus" || last;
        const kick = step%4===0 || (step%8===5 && !airy) || (intense && step%4===2);
        if (kick) voice(t,0.38,0,airy ? 0.24 : 0.38,u =>
          sin(tau*51*u + 10*(1-exp(-67*u))) * exp(-11*u));
        if (step%4===2 && !airy) {
          voice(t,0.18,0.08,0.14,u => (noise()+0.68*sin(tau*191*u))*exp(-24*u));
        }
        if (step%2 && !airy) {
          let low = 0;
          voice(t+0.017,0.093,step%4===1 ? -0.49 : 0.49,0.086,u => {
            const n = noise();
            low += 0.52*(n-low);
            return (n-low)*exp(-44*u);
          });
        }
        if (!airy || step%2 === 0) {
          const f = tau*root*(step%8===7 ? 1.5 : 1);
          voice(t,beat*0.47,0,airy ? 0.12 : 0.195,u =>
            (sin(f*u)+0.42*sin(2*f*u+exp(-13*u)))*exp(-4*u)*Math.min(1,u*(kick ? 18 : 90)));
        }
      }
      if(ambient ? step%4 : ![0,2,3,6].includes(step%8)) continue;
      const hz = root * 2 ** (([24,19,27,31,24,19,22,15][(step+2*i)%8])/12);
      const pan = step%3===0 ? -0.32 : 0.32;
      const note = u => sin(tau*hz*u + 0.82*exp(-15*u)*sin(tau*hz*u*2))*exp(-4.6*u);
      voice(t,1.25,pan,pulse ? 0.085 : 0.2,note);
      voice(t+beat*0.75,1.25,-pan,0.058,note);
    }
  });
  if (music === "foley" || pulse) ambience(left,right,rate);

  for(let k=0;k<n;k++){
    const gain = 280 * volume * Math.min(1,k/(rate*0.008),(n-k)/(rate*0.19));
    left[k] = Math.round(Math.tanh(left[k]*1.4)*gain)/32768;
    right[k] = Math.round(Math.tanh(right[k]*1.4)*gain)/32768;
  }
  return { left, right };
}

export function score(film, rate) {
  const { left, right } = scoreChannels(film, rate);
  const pcm = Buffer.alloc(left.length*4);
  for(let k=0;k<left.length;k++){
    pcm.writeInt16LE(left[k]*32768, k*4);
    pcm.writeInt16LE(right[k]*32768, k*4+2);
  }
  return pcm;
}
