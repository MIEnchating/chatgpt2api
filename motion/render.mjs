import { drawCrystal, drawFilamentSurface } from "./optics.js";
import { createRenderJob, executeRenderJob } from "@hyperframes/producer";
import { reportMotionProgress } from "./progress.mjs";
import { writeFile, copyFile, mkdir, readFile } from "node:fs/promises";
import { drawMotion, drawVoxels, fitPosterLabel, motionPose, motionTimeline } from "./animation.js";
import { drawBloom, drawField, drawFieldLight, drawImprint, drawKinetic, drawSceneTitle, drawSilk, motionCamera, motionCues, motionImpulse } from "./kinetic.js";
import { score } from "./score.mjs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { json } from "node:stream/consumers";
import { execFileSync } from "node:child_process";

const controller = new AbortController();
process.on("SIGTERM", () => controller.abort());
const film = await json(process.stdin);
const { width, height, seconds, audio, fps } = film;
const dir = resolve("project");
await mkdir(dir);
await copyFile(fileURLToPath(import.meta.resolve("gsap/dist/gsap.min.js")), "project/gsap.js");
const data = JSON.stringify(film).replaceAll("<", "\\u003c");
let fonts = await readFile(new URL("fonts.css", import.meta.url), "utf8");
for (const [url] of fonts.matchAll(/\.\/fonts\/[a-z-]+\.woff2/g)) {
  const bytes = await readFile(new URL(url, import.meta.url));
  fonts = fonts.replace(url, "data:font/woff2;base64,"+bytes.toString("base64"));
}
await writeFile("project/index.html", `<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,">
<style>${fonts} *{margin:0} canvas{display:block}</style><script src="gsap.js"></script></head>
<body><div data-composition-id="film" data-width="${width}" data-height="${height}" data-start="0" data-duration="${seconds}">
<canvas width="${width}" height="${height}"></canvas></div>
<script>const film=${data}, clock={time:0}, canvas=document.querySelector("canvas");
${motionTimeline.toString()}
${motionPose.toString()}
${fitPosterLabel.toString()}
${drawVoxels.toString()}
${motionCamera.toString()}
${motionCues.toString()}
${motionImpulse.toString()}
${drawFieldLight.toString()}
${drawField.toString()}
${drawFilamentSurface.toString()}
${drawCrystal.toString()}
${drawBloom.toString()}
${drawSilk.toString()}
${drawSceneTitle.toString()}
${drawImprint.toString()}
${drawKinetic.toString()}
${drawMotion.toString()}
function draw(){drawMotion(canvas,film,clock.time)}
Promise.all(Array.from(document.fonts, font => font.load())).then(draw);
draw();
window.__timelines={film:gsap.timeline({paused:true}).to(clock,{time:film.seconds,duration:film.seconds,ease:"none",onUpdate:draw})};
</script></body></html>`);

const job = createRenderJob({ fps, quality: "high", format: "mp4", workers: 2 });
await executeRenderJob(job, dir, resolve(audio ? "silent.mp4" : "film.mp4"), reportMotionProgress, controller.signal);

if (audio) {
  const rate = 48000;
  const pcm = score(film, rate);
  // Preserve the short noise bursts at impacts without synthetic noise or
  // temporal shaping, which can overshoot sharply on a percussive score.
  execFileSync("ffmpeg", ["-v", "error", "-i", "silent.mp4", "-f", "s16le", "-ar", String(rate),
    "-ac", "2", "-i", "pipe:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "384k", "-aac_pns", "0", "-aac_tns", "0",
    "-movflags", "+faststart", "film.mp4"], { input: pcm });
}
