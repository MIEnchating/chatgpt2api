import { createRenderJob, executeRenderJob } from "@hyperframes/producer";
import { inspectShots } from "./review.mjs";
import { reportMotionProgress } from "./progress.mjs";
import { launch } from "puppeteer-core";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { json } from "node:stream/consumers";
import { Script } from "node:vm";

const { renderer, brief, files, images, width, height, render } = await json(process.stdin);
const { seconds, fps, audio } = brief;
const project = resolve("project");
const asset = path => fileURLToPath(new URL(path, import.meta.url));
await mkdir(project);
const imageFiles = [];
for (const [i, image] of (images ?? []).entries()) {
  if (!["png", "jpeg", "webp"].includes(image.format)) throw Error("无效图片格式");
  const name = "image-" + (i + 1) + "." + image.format;
  await cp("/originals/" + i, resolve(project, name));
  imageFiles.push(name);
}
for (const [name, text] of Object.entries(files)) await writeFile(resolve(project, name), text);
await cp(asset("fonts.css"), "project/fonts.css");
await cp(asset("fonts"), "project/fonts", { recursive: true });
const remotion = renderer === "remotion";
let index, scripts;
if (remotion) {
  scripts = audio ? ["score.js"] : [];
  index = `<html><body><script>Object.assign(window,{W:${width},H:${height},D:${seconds},FPS:${fps}})</script><script src="score.js"></script></body></html>`;
} else {
  await cp(asset("node_modules/gsap/dist/gsap.min.js"), "project/gsap.js");
  await cp(asset("node_modules/three/build/three.min.js"), "project/three.js");
  scripts = Object.keys(files).filter(name => name.startsWith("scene-")).sort();
  scripts.push("main.js");
  if (audio) scripts.push("score.js");
  index = `<!doctype html>
<html><head><meta charset="utf-8"><link rel="icon" href="data:,">
<link rel="stylesheet" href="fonts.css">
<style>*{box-sizing:border-box}body{margin:0;background:black}#film{position:relative;overflow:hidden;width:${width}px;height:${height}px}#surface,#stage{position:absolute;inset:0;width:100%;height:100%}</style>
${files["style.css"] ? '<link rel="stylesheet" href="style.css">' : ""}
<script src="gsap.js"></script><script src="three.js"></script></head>
<body><div id="film" data-composition-id="film" data-width="${width}" data-height="${height}" data-start="0" data-duration="${seconds}">
<canvas id="surface" width="${width}" height="${height}"></canvas><div id="stage">${files["stage.html"] || ""}</div>
${audio ? '<audio id="music" class="clip" src="sound.wav" data-start="0" data-duration="'+seconds+'" data-track-index="1"></audio>' : ""}
</div>
<script>
window.IMAGES=${JSON.stringify(imageFiles)}.map(src=>{const image=new Image();image.src=src;return image});
Object.assign(window,{W:${width},H:${height},D:${seconds},FPS:${fps},canvas:document.querySelector("#surface"),stage:document.querySelector("#stage")});
</script>
${scripts.map(name => '<script src="'+name+'"></script>').join("\n")}
<script>
window.stageReady=Promise.all([...IMAGES.map(image=>image.decode()),...Array.from(document.fonts, face=>face.load())]).then(()=>{
  if (typeof draw !== "function") throw Error("main.js 未提供全局函数 draw(t)。请在脚本顶层定义同步 function draw(t)，不要嵌套在闭包或事件中。");
  const clock={t:0};
  const paint=()=>draw(clock.t);
  window.__timelines={film:gsap.timeline({paused:true}).to(clock,{t:${seconds},duration:${seconds},ease:"none",onUpdate:paint})};
  paint();
});
</script></body></html>`;
}
await writeFile("project/index.html",index);

// Score synthesis is shared by both engines.
// All generated JS, including audio synthesis, runs in a browser renderer in the namespace.
async function soundtrack(page) {
  const pcm = await page.evaluate(async duration => {
    const ctx = new OfflineAudioContext(2, duration * 48000, 48000);
    if (typeof compose !== "function") throw Error("score.js 未提供全局函数 compose(ctx)");
    let audio;
    try {
      await compose(ctx);
      audio = await ctx.startRendering();
    } catch (error) {
      return {problem: error?.stack || String(error)};
    }
    const data = new Int16Array(audio.length*2);
    let peak=0;
    for(let c=0;c<2;c++){
      const channel=audio.getChannelData(c);
      for(let i=0;i<channel.length;i++){
        const v=channel[i];
        if(!Number.isFinite(v)) throw Error("score.js 输出非有限数值");
        peak=Math.max(peak,Math.abs(v));
        data[2*i+c]=Math.round(Math.max(-1,Math.min(1,v))*32767);
      }
    }
    if(peak<0.001 || peak>1.05) throw Error("score.js 音频静音或过载，峰值 "+peak);
    const bytes = new Uint8Array(data.buffer);
    let out="";
    for(let i=0;i<bytes.length;i+=32768) out+=String.fromCharCode(...bytes.subarray(i,i+32768));
    return btoa(out);
  }, seconds);
  if (pcm.problem) throw Error(pcm.problem);
  const input = Buffer.from(pcm, "base64");
  if(input.length!==seconds*48000*4) throw Error("音轨时长不正确");
  execFileSync("ffmpeg",["-v","error","-f","s16le","-ar","48000","-ac","2","-i","pipe:0","project/sound.wav"],{input});
}

async function inspect() {
  // Compile classic scripts for syntax diagnostics only. Execution stays in Chromium.
  for (const filename of scripts) {
    if (!files[filename]) throw Error("缺少 " + filename);
    try {
      new Script(files[filename], { filename });
    } catch (error) {
      const [location, line, marker] = error.stack.split("\n");
      const column = marker?.indexOf("^") ?? -1;
      const excerpt = line?.slice(Math.max(0, column-90), column+90);
      throw Error(location + (column >= 0 ? ":" + (column+1) : "") + " 语法错误 " + error.message + "\n" + excerpt);
    }
  }
  const server = createServer(async (req,res) => {
    const name=req.url.slice(1);
    if(!/^(fonts\/)?[a-zA-Z0-9_.-]+$/.test(name) || name.includes("..") || name==="sound.wav") return res.writeHead(404).end();
    try {
      const mime={png:"image/png",jpeg:"image/jpeg",webp:"image/webp",html:"text/html",css:"text/css",js:"text/javascript",woff2:"font/woff2"}[name.split(".").pop()];
      const data=await readFile(resolve(project,name));
      res.writeHead(200,{"Content-Type":mime,"Content-Security-Policy":"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'none'"}).end(data);
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const browser=await launch({executablePath:process.env.PRODUCER_HEADLESS_SHELL_PATH,pipe:true,protocolTimeout:35000,
    args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader","--js-flags=--max-old-space-size=384"]});
  let review;
  let phase="首帧初始化（main.js 和场景脚本）";
  let problem;
  try {
    const page=await browser.newPage();
    await page.setViewport({width,height,deviceScaleFactor:Math.min(1,512/Math.max(width,height))});
    page.on("pageerror",e=>{problem??=e.stack || e.message});
    page.on("console",msg=>{if(msg.type()==="error" && /GL_INVALID|Shader Error|VALIDATE_STATUS/.test(msg.text())) problem??=msg.text().replaceAll("\0","")});
    // Raw WebGL compilation failures do not throw or reliably reach the console.
    await page.evaluateOnNewDocument(()=>{
      for(const {prototype} of [WebGLRenderingContext,WebGL2RenderingContext]){
        const compile=prototype.compileShader;
        prototype.compileShader=function(shader){
          compile.call(this,shader);
          if(!this.getShaderParameter(shader,this.COMPILE_STATUS)){
            console.error("Shader Error", this.getShaderInfoLog(shader));
          }
        };
      }
    });
    await page.goto("http://127.0.0.1:"+server.address().port+"/index.html",{waitUntil:"load"});
    // A script may have failed before the timeline tried to call draw().
    if (problem) throw Error(problem);
    // Preserve the original browser stack across rejected promises and CDP serialization.
    const firstError=await page.evaluate(async ()=>{
      try { await window.stageReady; }
      catch (error) { return error?.stack || String(error); }
    });
    if(firstError) throw Error(firstError);
    if(problem) throw Error(problem);
    if(audio) {
      phase="音轨合成（score.js）";
      await soundtrack(page);
      if(problem) throw Error(problem);
    }
    if(!render && !remotion) {
      review = await inspectShots(brief, async (frame, shot) => {
        const time = frame / fps;
        phase = "第 " + shot + " 镜 " + time.toFixed(3) + " 秒抽帧";
        const drawError = await page.evaluate(t => {
          try { window.__timelines.film.time(t, false); }
          catch (error) { return error?.stack || String(error); }
        }, time);
        if (drawError) throw Error(drawError);
        const data = await page.screenshot({type:"jpeg",quality:82});
        if (problem) throw Error(problem);
        return Buffer.from(data);
      });
    }
  } catch (error) {
    const detail=problem || error.message || String(error);
    if (!problem && (error.name==="TimeoutError" || detail.includes("timed out. Increase the 'protocolTimeout'"))) {
      const advice=phase.includes("score.js") ? "减少同时连接的音频节点，分段调度音符" : "降低单帧的计算和绘制开销";
      throw Error(phase+"超时，请"+advice+"。");
    }
    const source=detail.match(/\b((?:scene-[\w-]+|main|score)\.js):(\d+):(\d+)/);
    if (!source) throw Error(phase+"失败，"+detail);
    const [,name,row,column]=source;
    const line=files[name]?.split("\n")[Number(row)-1];
    const excerpt=line?.slice(Math.max(0,Number(column)-91),Number(column)+90);
    const [message,...stack]=detail.split("\n");
    throw Error([phase+"失败，"+source[0],message,excerpt,...stack].filter(Boolean).join("\n"));
  } finally {
    await browser.close();
    server.close();
  }
  return review;
}

function check(){
  // Motion is reviewed on our per-shot frames. Use CLI preflight for runtime, layout and contrast.
  const args=[asset("node_modules/hyperframes/bin/hyperframes.mjs"),"check","--json","--no-craft"];
  try {
    execFileSync(process.execPath,args,{cwd:project,timeout:75000,maxBuffer:4<<20,stdio:["ignore","pipe","pipe"]});
  } catch (error) {
    if(error.code==="ETIMEDOUT") throw Error("浏览器抽帧已完成，HyperFrames 预检超过 75 秒。请检查运行负载和单帧绘制开销。");
    const report=error.stdout?.toString().trim();
    if(!report) throw error;
    throw Error(report);
  }
}

async function runRemotion() {
  const { renderComposition } = await import("./remotion.mjs");
  return renderComposition({brief, files, width, height, imageFiles, render});
}

if(!render){
  let report;
  try {
    let review;
    if (remotion) {
      if (audio) await inspect();
      review = await runRemotion();
      index = review.index;
    } else {
      review = await inspect();
      check();
    }
    const soundtrack=audio ? execFileSync("ffmpeg",["-v","error","-i","project/sound.wav","-b:a","160k","-f","mp3","pipe:1"],{maxBuffer:2<<20}).toString("base64") : undefined;
    report = { ...review, index, soundtrack };
  } catch (error) {
    report={feedback:String(error.message || error).replace(/http:\/\/127\.0\.0\.1:\d+\//g,"").slice(0,2400)};
  }
  await writeFile("/out/check.json",JSON.stringify(report));
} else {
  if(audio) await inspect();
  if (remotion) {
    await runRemotion();
  } else {
    const job=createRenderJob({fps,quality:"high",format:"mp4",workers:2});
    await executeRenderJob(job,project,"/out/film.mp4",reportMotionProgress);
  }
  const streams=JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-of","json","/out/film.mp4"])).streams;
  const video=streams.find(s=>s.codec_type==="video");
  if(video?.width!==width||video.height!==height||Number(video.nb_frames)!==seconds*fps||streams.some(s=>s.codec_type==="audio")!==audio)
    throw Error("输出视频的尺寸、帧数或音轨与计划不一致");
}
