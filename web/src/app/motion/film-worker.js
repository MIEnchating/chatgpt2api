import { gsap } from "gsap";
import * as THREE from "three";
import { interpolate, spring, random, Easing } from "remotion";

// Executed only by a dedicated worker in an opaque, network-disabled origin.
self.onmessage = async ({ data, ports }) => {
  const port = ports[0];
  const send = port.postMessage.bind(port);
  let filename = "";
  const fail = error => send({ error: (filename + " · " + String(error)).slice(0, 900) });
  try {
    const { width, height, fps, seconds, renderer, files, images, audio } = data;
    const canvas = new OffscreenCanvas(width, height);
    const IMAGES = await Promise.all(images.map(blob => createImageBitmap(blob)));
    const byFrame = renderer === "remotion";
    const pending = [], frames = [], mix = [];
    let drawing = false;
    function videoFrame(index, time) {
      if (!drawing) throw new Error("请在绘制函数中 await videoFrame(index, time)");
      return new Promise(resolve => {
        // Only one request may be in flight while the host seeks a video.
        pending.push({ resolve, videoFrame: { index, time } });
        if (pending.length === 1) send({ videoFrame: pending[0].videoFrame });
      });
    }
    function mixAudio(kind, index, options) {
      if (filename !== "score.js" || mix.length >= 128) throw new Error("请在 compose 中安排音轨，最多 128 段");
      mix.push({ ...options, kind, index });
    }
    const globals = { videoFrame, mixAudio, W: width, H: height, FPS: fps, D: seconds, canvas, IMAGES, THREE,
      ...(byFrame ? { interpolate, spring, random, Easing } : { gsap }) };
    function compile(names, entry) {
      const source = names.map(name => files[name]).join("\n;\n");
      return new Function(...Object.keys(globals), '"use strict";\n' + source + '\nreturn ' + entry)(...Object.values(globals));
    }
    let left, right;
    if (audio) {
      filename = "score.js";
      left = new Float32Array(seconds * 48000);
      right = new Float32Array(left.length);
      compile([filename], "compose")(left, right, 48000);
    }
    filename = byFrame ? "Film.jsx" : "main.js";
    const names = Object.keys(files).filter(name => name.startsWith("scene-")).sort();
    const draw = compile([...names, filename], byFrame ? "drawFrame" : "draw");
    port.onmessage = async ({ data: frame }) => {
      if (frame.video) {
        frames.push(frame.video);
        pending.shift().resolve(frame.video);
        if (pending.length) send({ videoFrame: pending[0].videoFrame });
        return;
      }
      try {
        drawing = true;
        await draw(byFrame ? frame : frame / fps);
        if (pending.length) throw new Error("请等待每次 videoFrame 调用完成");
        const bitmap = await createImageBitmap(canvas);
        send({ bitmap }, [bitmap]);
      } catch (error) {
        fail(error);
      } finally {
        drawing = false;
        for (const image of frames) image.close();
        frames.length = 0;
      }
    };
    send({ ready: true, left, right, mix }, audio ? [left.buffer, right.buffer] : []);
  } catch (error) {
    fail(error);
  }
};
