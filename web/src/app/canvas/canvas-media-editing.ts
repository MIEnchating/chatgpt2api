import { fetchAuthenticatedImageBlob } from "@/lib/authenticated-image";

export type CanvasVideoFramePosition = "first" | "last" | "current";
export type CanvasAudioTrim = { start: number; end: number };
export type CanvasVideoTrim = { start: number; end: number };

export function canvasVideoFrameTime(duration: number, position: CanvasVideoFramePosition, currentTime: number) {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("无法读取视频时长");
  const last = Math.max(0, duration - 0.001);
  return position === "first" ? 0 : position === "last" ? last : Math.max(0, Math.min(Number.isFinite(currentTime) ? currentTime : 0, last));
}

export function validateCanvasAudioTrim(trim: CanvasAudioTrim, duration: number) {
  if (!Number.isFinite(trim.start) || !Number.isFinite(trim.end) || trim.start < 0 || Math.round((trim.end - trim.start) * 100) < 50) throw new Error("请选择有效范围，至少保留 0.5 秒");
  if (!Number.isFinite(duration) || trim.end > duration + 0.001) throw new Error("结束时间不能超过音频时长");
}

export function validateCanvasVideoTrim(trim: CanvasVideoTrim, duration: number) {
  if (!Number.isFinite(trim.start) || !Number.isFinite(trim.end) || trim.start < 0 || Math.round((trim.end - trim.start) * 100) < 50) throw new Error("请选择有效范围，至少保留 0.5 秒");
  if (!Number.isFinite(duration) || trim.end > duration + 0.001) throw new Error("结束时间不能超过视频时长");
}

export async function canvasMediaBlob(source: { url?: string; storage_key?: string }, signal: AbortSignal) {
  signal.throwIfAborted();
  const id = source.storage_key?.startsWith("server:") ? source.storage_key.slice(7) : "";
  // Stored media uses our authenticated endpoint, including private cloud objects.
  const url = id ? `/api/files/${encodeURIComponent(id)}/content` : source.url;
  if (!url) throw new Error("资产地址不存在");
  return fetchAuthenticatedImageBlob(url, signal);
}

export async function captureCanvasVideoFrame(blob: Blob, position: CanvasVideoFramePosition, currentTime: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const video = document.createElement("video");
  const url = URL.createObjectURL(blob);
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const ready = waitForCanvasMedia(video, "loadedmetadata", signal);
    video.src = url;
    video.load();
    await ready;
    const time = canvasVideoFrameTime(video.duration, position, currentTime);
    if (time > 0) {
      const seeked = waitForCanvasMedia(video, "seeked", signal);
      video.currentTime = time;
      await seeked;
    } else if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await waitForCanvasMedia(video, "loadeddata", signal);
    }
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !canvas.height) throw new Error("无法读取视频画面");
    context.drawImage(video, 0, 0);
    const frame = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("视频截帧失败")), "image/png"));
    signal.throwIfAborted();
    return frame;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

function waitForCanvasMedia(media: HTMLMediaElement, event: "loadedmetadata" | "loadeddata" | "seeked", signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timeout);
      media.removeEventListener(event, success);
      media.removeEventListener("error", fail);
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    const success = () => finish();
    const fail = () => finish(new Error("当前浏览器无法读取该视频"));
    const abort = () => finish(signal.reason);
    const timeout = setTimeout(() => finish(new Error("读取视频超时")), 30_000);
    media.addEventListener(event, success, { once: true });
    media.addEventListener("error", fail, { once: true });
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function extractCanvasAudio(blob: Blob, trim: CanvasAudioTrim | undefined, signal: AbortSignal) {
  signal.throwIfAborted();
  const { Input, ALL_FORMATS, BlobSource, Output, WavOutputFormat, BufferTarget, Conversion } = await import("mediabunny");
  signal.throwIfAborted();
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  let conversion: import("mediabunny").Conversion | undefined;
  const abort = () => { void conversion?.cancel().catch(() => {}); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error("该资产没有音轨");
    const duration = await track.computeDuration();
    if (trim) validateCanvasAudioTrim(trim, duration);
    signal.throwIfAborted();
    const target = new BufferTarget();
    conversion = await Conversion.init({
      input,
      output: new Output({ format: new WavOutputFormat(), target }),
      tracks: "primary",
      video: { discard: true },
      trim,
      audio: { process: (sample) => { if (sample.timestamp < 0 && sample.timestamp > -1e-9) sample.setTimestamp(0); return sample; } },
    });
    signal.throwIfAborted();
    if (!conversion.isValid) throw new Error("当前浏览器无法解码该资产的音频");
    await conversion.execute();
    signal.throwIfAborted();
    if (!target.buffer) throw new Error("音频处理没有返回内容");
    return { blob: new Blob([target.buffer], { type: "audio/wav" }), duration: trim ? trim.end - trim.start : duration };
  } finally {
    signal.removeEventListener("abort", abort);
    await conversion?.cancel().catch(() => {});
    input.dispose();
  }
}

export async function trimCanvasVideo(blob: Blob, trim: CanvasVideoTrim, signal: AbortSignal) {
  signal.throwIfAborted();
  const { Input, ALL_FORMATS, BlobSource, Output, Mp4OutputFormat, BufferTarget, Conversion } = await import("mediabunny");
  signal.throwIfAborted();
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  let conversion: import("mediabunny").Conversion | undefined;
  const abort = () => { void conversion?.cancel().catch(() => {}); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("该资产没有视频轨道");
    const duration = await input.computeDuration();
    validateCanvasVideoTrim(trim, duration);
    signal.throwIfAborted();
    const target = new BufferTarget();
    conversion = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat(), target }),
      tracks: "primary",
      trim,
    });
    signal.throwIfAborted();
    if (!conversion.isValid) throw new Error("当前浏览器不支持该视频编码或视频导出");
    await conversion.execute();
    signal.throwIfAborted();
    if (!target.buffer) throw new Error("视频处理没有返回内容");
    return { blob: new Blob([target.buffer], { type: "video/mp4" }), duration: trim.end - trim.start };
  } finally {
    signal.removeEventListener("abort", abort);
    await conversion?.cancel().catch(() => {});
    input.dispose();
  }
}

export type CanvasClip = CanvasVideoTrim & { prompt: string };
export type TimelineDrag = "start" | "end" | "move";

export function adjustCanvasClip(clip: CanvasClip, mode: TimelineDrag, delta: number, left: number, right: number): CanvasClip {
  const clamp = (time: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(time * 100) / 100));
  if (mode === "start") return { ...clip, start: clamp(clip.start + delta, left, clip.end - .5) };
  if (mode === "end") return { ...clip, end: clamp(clip.end + delta, clip.start + .5, right) };
  const span = clip.end - clip.start;
  const start = clamp(clip.start + delta, left, right - span);
  return { ...clip, start, end: Math.min(right, start + span) };
}

export function nextCanvasClip(clips: CanvasClip[], duration: number, cursor: number) {
  if (clips.length >= 5) return null;
  const gaps = [...clips, { start: duration }].map((clip, index) => ({
    index, start: clips[index - 1]?.end ?? 0, end: clip.start,
  })).filter(gap => gap.end - gap.start >= .5);
  const gap = gaps.find(item => item.start <= cursor && item.end - cursor >= .5) || gaps[0];
  if (!gap) return null;
  const start = cursor >= gap.start && cursor <= gap.end - .5 ? cursor : gap.start;
  return { index: gap.index, clip: { start, end: Math.min(start + Math.max(.5, Math.min(3, duration / 4)), gap.end), prompt: "" } };
}

export function canvasClipTime(value: number) {
  const hundredths = Math.round(value * 100);
  const two = (n: number) => String(n).padStart(2, "0");
  return two(Math.floor(hundredths / 6000)) + ":" + two(Math.floor(hundredths / 100) % 60) + "." + two(hundredths % 100);
}

export function canvasClipLabel(clip: CanvasClip) {
  return `[${canvasClipTime(clip.start)} - ${canvasClipTime(clip.end)}]`;
}

export function parseCanvasVideoClips(value: string, duration: number): CanvasClip[] {
  const lines = value.trim().split(/\r?\n/);
  if (lines.length > 5) throw new Error("最多支持 5 个片段");
  const clips: CanvasClip[] = [];
  const seconds = (time: string) => {
    const parts = time.split(":").map(Number);
    return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
  };
  for (const [index, line] of lines.entries()) {
    const label = "第 " + (index + 1) + " 行";
    const match = /^\s*(\[?)((?:\d+:[0-5]\d|\d+)(?:\.\d{1,2})?)\s*[-–—]\s*((?:\d+:[0-5]\d|\d+)(?:\.\d{1,2})?)(\]?)(?:\s+(.*))?$/.exec(line.trim());
    if (!match || Boolean(match[1]) !== Boolean(match[4])) throw new Error(label + "请按「0.00-2.50 修改要求」填写");
    const start = seconds(match[2]);
    const end = seconds(match[3]);
    if (end > Math.round(duration * 100) / 100 || start >= duration) throw new Error(label + "超出视频时长");
    if (Math.round((end - start) * 100) < 50) throw new Error(label + "至少需要 0.5 秒");
    if (start < (clips.at(-1)?.end ?? 0)) throw new Error(label + "与前一段重叠或顺序错误");
    clips.push({ start, end: Math.min(end, duration), prompt: (match[5] || "").trim() });
  }
  return clips;
}

export function canvasVideoEditPrompt(clips: CanvasClip[]) {
  return clips.map(clip => `${canvasClipLabel(clip)} ${clip.prompt.trim()}`).join("\n");
}

export async function drawCanvasMediaTrack(canvas: HTMLCanvasElement, blob: Blob, url: string, video: boolean, duration: number, signal: AbortSignal) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法绘制时间轴");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  if (video) {
    const source = document.createElement("video");
    source.muted = true;
    source.playsInline = true;
    try {
      const ready = waitForCanvasMedia(source, "loadedmetadata", signal);
      source.src = url;
      await ready;
      const count = 10;
      const cell = width / count;
      const scale = Math.max(cell / source.videoWidth, height / source.videoHeight);
      const w = cell / scale;
      const h = height / scale;
      for (let i = 0; i < count; i++) {
        const frame = waitForCanvasMedia(source, "seeked", signal);
        source.currentTime = duration * (i + .5) / count;
        await frame;
        signal.throwIfAborted();
        ctx.drawImage(source, (source.videoWidth - w) / 2, (source.videoHeight - h) / 2, w, h, i * cell, 0, cell, height);
      }
    } finally {
      source.removeAttribute("src");
      source.load();
    }
    return;
  }

  const peaks = await canvasAudioPeaks(blob, duration, Math.floor(width / 4), signal);
  const max = Math.max(.01, ...peaks);
  ctx.fillStyle = getComputedStyle(canvas).color;
  peaks.forEach((peak, i) => {
    const bar = Math.max(2, height * .9 * peak / max);
    ctx.fillRect(i * 4, (height - bar) / 2, 3, bar);
  });
}

export async function canvasAudioPeaks(blob: Blob, duration: number, count: number, signal: AbortSignal) {
  signal.throwIfAborted();
  // Decode one sample at a time so long recordings don't require a full PCM buffer.
  const { Input, ALL_FORMATS, BlobSource, AudioSampleSink } = await import("mediabunny");
  signal.throwIfAborted();
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error("未找到音轨");
    const peaks = new Float32Array(count);
    const origin = await track.getFirstTimestamp();
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        signal.throwIfAborted();
        const data = new Float32Array(sample.numberOfFrames);
        for (let channel = 0; channel < sample.numberOfChannels; channel++) {
          sample.copyTo(data, { planeIndex: channel, format: "f32-planar" });
          for (let i = 0; i < data.length; i++) {
            const bin = Math.floor((sample.timestamp - origin + i / sample.sampleRate) / duration * peaks.length);
            if (bin >= 0 && bin < peaks.length) peaks[bin] = Math.max(peaks[bin], Math.abs(data[i]));
          }
        }
      } finally { sample.close(); }
    }
    signal.throwIfAborted();
    return peaks;
  } finally { input.dispose(); }
}
