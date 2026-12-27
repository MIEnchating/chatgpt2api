import { AudioBufferSource, BufferSource, BufferTarget, EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output } from "mediabunny";
import { registerAacEncoder } from "@mediabunny/aac-encoder";
import worker from "virtual:film-worker";
import { drawMotion } from "../../../../motion/animation.js";
import { scoreChannels } from "../../../../motion/score.mjs";
import { motionDimensions, validMotionBrief, type MotionBrief, type MotionPlan, type MotionSnapshot, type MotionSource } from "@/lib/motion";
import { readProjectAsset } from "./project-media";
import type { ProjectAsset } from "./project";
import encoderWorker from "./encoder-worker.js?raw";
import { openFilm, openSandbox } from "./film-sandbox.js";

registerAacEncoder();

export type RenderSample = { frame: number; image: string };
type Update = (progress: number, shot: number, sample: RenderSample, muxing: boolean) => void;
type Film = { audio?: AudioBuffer; draw: (context: CanvasRenderingContext2D, frame: number) => Promise<void> };

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!context) throw new Error("无法创建画布，请降低分辨率后重试");
  return context;
}

export async function prepareBrowser(format: MotionBrief | MotionPlan, assets: ProjectAsset[], signal: AbortSignal) {
  if ("shots" in format && !validMotionBrief(format)) throw new Error("请检查分镜和输出规格");
  const fps = "shots" in format ? format.fps : format.options.fps;
  const { width, height } = motionDimensions({ ...format, options: { fps } });
  if (!window.OffscreenCanvas || !window.Worker || !window.WebAssembly) {
    throw new Error("浏览器缺少离屏绘制或 WebAssembly 支持，请更新浏览器后重试。");
  }
  const { default: encoderCode } = await import("h264-mp4-encoder/embuild/dist/h264-mp4-encoder.web.js?raw");
  const images: Blob[] = [];
  const media: { blob: Blob; kind: "video" | "audio"; hasAudio: boolean }[] = [];
  for (const asset of assets) {
    signal.throwIfAborted();
    const blob = await readProjectAsset(asset, signal);
    if (asset.kind === "video" || asset.kind === "audio") {
      media.push({ blob, kind: asset.kind, hasAudio: asset.hasAudio });
    } else images.push(blob);
  }
  const { seconds, audio } = format;
  signal.throwIfAborted();
  const ctx = surface(width, height);
  const total = seconds * fps;
  const shots = "shots" in format ? format.shots : [];
  async function encode(film: Film, update: Update) {
    signal.throwIfAborted();
    const encoder = await openSandbox(encoderCode + "\n" + encoderWorker, { width, height, fps }, signal, "/motion-sandbox.html");
    let bytes: Uint8Array;
    const scale = 640 / Math.max(width, height);
    const preview = surface(Math.round(width * scale), Math.round(height * scale));
    let last = -Infinity, lastShot = 0;
    let sample: RenderSample;
    async function drawPixels(frame: number) {
      await film.draw(ctx, frame);
      signal.throwIfAborted();
      return ctx.getImageData(0, 0, width, height).data;
    }
    try {
      for (let frame = 0; frame < total; frame++) {
        signal.throwIfAborted();
        // Overlap drawing with the previous encode, keeping only one frame in flight.
        const [pixels] = await Promise.all([drawPixels(frame), frame ? encoder.receive() : undefined]);
        signal.throwIfAborted();
        encoder.port.postMessage(pixels, [pixels.buffer]);
        const shot = shots.findLastIndex(shot => shot.start <= frame / fps) + 1;
        const now = performance.now();
        if (frame === total - 1 || shot !== lastShot || now - last >= 100) {
          preview.drawImage(ctx.canvas, 0, 0, preview.canvas.width, preview.canvas.height);
          sample = { frame: frame + 1, image: preview.canvas.toDataURL("image/jpeg", 0.78) };
          update(Math.floor(100 * sample.frame / total), shot, sample, false);
          last = now;
          lastShot = shot;
        }
      }
      await encoder.receive();
      update(100, lastShot, sample!, true);
      encoder.port.postMessage(null);
      bytes = (await encoder.receive()).bytes;
    } finally {
      encoder.close();
    }
    if (!bytes.length || bytes.length > 512 << 20) throw new Error("视频为空或超过 512 MiB，请降低规格");
    // Copy the AVC packets without decoding. The audio track is encoded once from the original samples.
    const input = new Input({ formats: [MP4], source: new BufferSource(bytes) });
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat(), target });
    const video = new EncodedVideoPacketSource("avc");
    const music = film.audio && new AudioBufferSource({ codec: "aac", bitrate: 160000 });
    output.addVideoTrack(video, { frameRate: fps });
    if (music) output.addAudioTrack(music);
    try {
      const track = await input.getPrimaryVideoTrack();
      const decoderConfig = await track?.getDecoderConfig();
      if (!track || !decoderConfig) throw new Error("无法读取浏览器编码的画面");
      await output.start();
      if (music && film.audio) {
        await music.add(film.audio);
        music.close();
      }
      let count = 0;
      // The encoder omits the sync sample table. Verify H.264 keyframes so exported clips seek correctly.
      for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { verifyKeyPackets: true })) {
        signal.throwIfAborted();
        await video.add(packet.clone({ timestamp: count / fps, duration: 1 / fps }), count ? undefined : { decoderConfig });
        count++;
      }
      if (count !== total) throw new Error("视频帧数不完整，请重新导出");
      video.close();
      await output.finalize();
      signal.throwIfAborted();
      if (!target.buffer || target.buffer.byteLength > 512 << 20) throw new Error("视频为空或超过 512 MiB，请降低规格");
      return new Blob([target.buffer], { type: "video/mp4" });
    } finally {
      input.dispose();
      if (output.state === "started") await output.cancel();
    }
  }

  return {
    open: (source: MotionSource) => openFilm(worker, {
      width, height, fps, seconds, audio, renderer: source.renderer, files: source.files, images, media,
    }, signal, "/motion-sandbox.html"),
    async inspect(film: Film, update: (shot: number, samples: MotionSnapshot[]) => void) {
      const frames: MotionSnapshot[] = [];
      let firstImage = "";
      let changed = false;
      const scale = 480 / Math.max(width, height);
      const sample = surface(Math.round(width * scale), Math.round(height * scale));
      const w = Math.round(sample.canvas.width / 3), h = Math.round(sample.canvas.height / 3);
      const sheet = surface(w * 4, h * Math.ceil(shots.length / 2));
      for (const [i, shot] of shots.entries()) {
        const first = Math.ceil(shot.start * fps);
        const next = Math.ceil((shots[i+1]?.start ?? seconds) * fps);
        const offset = Math.floor((next - first) / 4);
        update(i+1, frames.slice());
        for (const [index, frame] of [first, first + offset, next - 1 - offset, next - 1].entries()) {
          signal.throwIfAborted();
          try {
            await film.draw(ctx, frame);
          } catch (error) {
            signal.throwIfAborted();
            throw new Error(`第 ${i + 1} 镜 · ${(frame / fps).toFixed(2)} 秒 · ${error instanceof Error ? error.message : String(error)}`);
          }
          sample.drawImage(ctx.canvas, 0, 0, sample.canvas.width, sample.canvas.height);
          const image = sample.canvas.toDataURL("image/jpeg", 0.72);
          if (!firstImage) firstImage = image;
          if (image !== firstImage) changed = true;
          if (index === 0 || index === 3) {
            sheet.drawImage(ctx.canvas, (i%2 * 2 + Number(index === 3)) * w, Math.floor(i/2) * h, w, h);
          } else {
            frames.push({ time: frame / fps, image });
          }
        }
        // Publish complete pairs only. The review uses these same frames in the same order.
        update(i+1, frames.slice());
      }
      if (!changed) throw new Error("全部抽帧完全相同，请检查动画时间和画面更新");
      return { frames, cuts: sheet.canvas.toDataURL("image/jpeg", 0.78) };
    },
    encode,
    async encodePlan(plan: MotionPlan, update: Update) {
      const options = { ...plan.options, seconds };
      let track;
      if (audio) {
        const { left, right } = scoreChannels(options, 48000);
        track = new AudioBuffer({ numberOfChannels: 2, length: left.length, sampleRate: 48000 });
        track.getChannelData(0).set(left);
        track.getChannelData(1).set(right);
      }
      return encode({ audio: track, async draw(context, frame) { drawMotion(context.canvas, options, frame / fps); } }, update);
    },
  };
}
