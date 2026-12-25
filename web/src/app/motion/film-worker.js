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
    const globals = { W: width, H: height, FPS: fps, D: seconds, canvas, IMAGES, THREE,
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
      try {
        draw(byFrame ? frame : frame / fps);
        const bitmap = await createImageBitmap(canvas);
        send({ bitmap }, [bitmap]);
      } catch (error) {
        fail(error);
      }
    };
    send({ ready: true, left, right }, audio ? [left.buffer, right.buffer] : []);
  } catch (error) {
    fail(error);
  }
};
