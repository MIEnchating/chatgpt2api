import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
const base = process.env.CANVAS_BROWSER_URL || "http://127.0.0.1:8002";
try {
  const page = await browser.newPage();
  await page.route("**/motion-test", route => route.fulfill({ contentType: "text/html", body: "<main></main>" }));
  await page.goto(base + "/motion-test");
  const result = await page.evaluate(async () => {
    for (const key of ["VideoEncoder", "VideoFrame", "EncodedVideoChunk", "AudioEncoder", "AudioData", "EncodedAudioChunk"]) {
      delete window[key];
    }
    const { prepareBrowser } = await import("/src/app/motion/browser-render.ts");
    const brief = {
      title: "计时器", concept: "计时", direction: "数字", summary: "倒计时",
      size: "16:9", resolution: "1080p", seconds: 3, fps: 60, audio: true,
      shots: [{ chapter: "开始", start: 0, description: "数字变化" }, { chapter: "结束", start: 2, description: "归零" }],
    };
    const controller = new AbortController();
    const renderer = await prepareBrowser(brief, [], controller.signal);
    const film = {
      audio: new AudioBuffer({ numberOfChannels: 2, length: 48000 * brief.seconds, sampleRate: 48000 }),
      async draw(context, frame) {
        context.fillStyle = frame < 120 ? "blue" : "green";
        context.fillRect(0, 0, 1920, 1080);
      },
    };
    const previews = [];
    const inspection = await renderer.inspect(film, (shot, frames) => previews.push({ shot, frames }));
    const samples = previews.map(({ shot, frames }) => [shot, frames.length]);
    const images = previews.filter(p => p.frames.length === 4).flatMap(p => p.frames.slice(1,3));
    if (!images.every((frame,i) => frame.time === inspection.frames[i].time)) throw new Error("review sample mismatch");
    const shots = new Set();
    const encoded = [];
    const blob = await renderer.encode(film, (percent, shot, preview, muxing) => {
      shots.add(shot);
      if (!preview.image.startsWith("data:image/jpeg;base64,")) throw new Error("missing render preview");
      if (percent !== Math.floor(100 * preview.frame / 180)) throw new Error("unexpected render progress");
      encoded.push([shot, preview.frame, muxing]);
    });
    const video = document.createElement("video");
    video.src = URL.createObjectURL(blob);
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error(video.error.message));
    });
    const info = [blob.type, video.videoWidth, video.videoHeight, Math.round(video.duration * 10) / 10];
    URL.revokeObjectURL(video.src);
    const audioContext = new OfflineAudioContext(2, 1, 48000);
    const decoded = await audioContext.decodeAudioData(await blob.arrayBuffer());
    let cancelled = false;
    try {
      await renderer.encode(film, () => controller.abort());
    } catch (error) {
      if (error.name !== "AbortError") throw error;
      cancelled = true;
    }
    return { info, samples, last: encoded.slice(-2), shots: [...shots], channels: decoded.numberOfChannels, cancelled, sandboxCount: document.querySelectorAll("iframe").length };
  });
  assert.deepEqual(result, {
    samples: [1,2].flatMap(shot => [0,1,2,3,4].map(n => [shot,n])),
    last: [[2,180,false], [2,180,true]],
    info: ["video/mp4", 1920, 1080, 3], shots: [1, 2], channels: 2, cancelled: true, sandboxCount: 0,
  });
  console.log("Motion browser rendering without WebCodecs passed");
} finally {
  await browser.close();
}
