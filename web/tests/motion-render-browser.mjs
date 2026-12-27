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
    const wave = film.audio.getChannelData(0);
    for (let i = 0; i < wave.length; i++) wave[i] = 0.25 * Math.sin(2 * Math.PI * 220 * i / 48000);
    try {
      await renderer.inspect({ async draw(ctx, frame) {
        if (frame === 120) throw new Error("draw failed");
        await film.draw(ctx, frame);
      } }, () => {});
      throw new Error("missing inspection failure");
    } catch (error) {
      if (error.message !== "第 2 镜 · 2.00 秒 · draw failed") throw error;
    }
    const previews = [];
    const inspection = await renderer.inspect(film, (shot, frames) => previews.push({ shot, frames }));
    const samples = previews.map(({ shot, frames }) => [shot, frames.length]);
    for (const { frames } of previews) {
      if (!frames.every((frame,i) => frame === inspection.frames[i])) throw new Error("review sample mismatch");
    }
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
    const { openVideo } = await import("/src/app/motion/film-sandbox.js");
    const reader = await openVideo(blob, AbortSignal.timeout(4000));
    const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    try {
      // A repeated time and two distinct times can both read the same source frame.
      for (const [time, channel] of [[31 / 120, 2], [31 / 120, 2], [31 / 30, 2], [31 / 30, 2], [2.5, 1], [31 / 30, 2]]) {
        const frame = await reader.frame(time);
        pixel.drawImage(frame, 0, 0, 1, 1);
        frame.close();
        if (pixel.getImageData(0, 0, 1, 1).data[channel] < (channel === 2 ? 200 : 90)) {
          throw new Error("wrong source frame after repeated or backwards seek");
        }
      }
    } finally {
      reader.close();
    }
    const fetch = window.fetch;
    window.fetch = (url, init) => String(url).endsWith("/api/files/test-clip/content")
      ? Promise.resolve(new Response(blob)) : fetch(url, init);
    const editor = await prepareBrowser(brief, [{ kind: "video", id: "test-clip", hasAudio: true }], controller.signal);
    window.fetch = fetch;
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    for (const renderer of ["hyperframes", "remotion"]) {
      const byFrame = renderer === "remotion";
      const files = {
        "score.js": 'function compose(){mixAudio("video",0,{start:1,offset:0.5,duration:1,volume:0.5})}',
        [byFrame ? "Film.jsx" : "main.js"]: (byFrame ? "async function drawFrame(frame){const t=frame/FPS;" : "async function draw(t){") + `
          const ctx=canvas.getContext("2d");
          const [main,inset]=await Promise.all([videoFrame(0,t),videoFrame(0,2.5)]);
          ctx.drawImage(main,0,0,W,H);
          ctx.drawImage(inset,0,0,50,50);
          ctx.fillStyle="white";
          ctx.fillText("Demo", 60, 20);
        }`,
      };
      const edit = await editor.open({ renderer, files });
      try {
        const audio = edit.audio.getChannelData(0);
        if (audio.slice(0,48000).some(Boolean) || !audio.slice(48000,96000).some(v => Math.abs(v) > 0.05)
          || audio.slice(96000).some(Boolean)) throw new Error("audio outside clip");
        for (const frame of [150, 30]) {
          await edit.draw(ctx,frame);
          const [,g,b] = ctx.getImageData(120,100,1,1).data;
          if ((frame < 120 ? b < 200 : g < 90) || ctx.getImageData(20,20,1,1).data[1] < 90) {
            throw new Error("incorrect source frame or inset");
          }
        }
      } finally {
        edit.close();
      }
    }
    const broken = await editor.open({ renderer: "hyperframes", files: {
      "main.js": "async function draw(){await videoFrame(1,0)}", "score.js": 'function compose(){mixAudio("video",0)}',
    } });
    try {
      await broken.draw(ctx,0);
      throw new Error("accepted missing clip");
    } catch (error) {
      if (!error.message.includes("视频编号")) throw error;
    } finally {
      broken.close();
    }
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
    samples: [[1,0], [1,2], [2,2], [2,4]],
    last: [[2,180,false], [2,180,true]],
    info: ["video/mp4", 1920, 1080, 3], shots: [1, 2], channels: 2, cancelled: true, sandboxCount: 0,
  });
  console.log("Motion browser rendering without WebCodecs passed");
} finally {
  await browser.close();
}
