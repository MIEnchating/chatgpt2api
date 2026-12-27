export async function openSandbox(code, project, signal, sandboxURL) {
  signal.throwIfAborted();
  const iframe = document.createElement("iframe");
  iframe.hidden = true;
  iframe.sandbox = "allow-scripts";
  iframe.src = sandboxURL;
  const { port1, port2 } = new MessageChannel();
  function close() {
    port1.close();
    port2.close();
    iframe.remove();
    signal.removeEventListener("abort", close);
  }
  signal.addEventListener("abort", close, { once: true });
  function receive() {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const timer = setTimeout(() => finish(new Error("浏览器处理画面超时，请检查工程或降低画面复杂度")), 30000);
      function abort() { finish(signal.reason); }
      function finish(error, data) {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        port1.onmessage = null;
        if (error) reject(error);
        else resolve(data);
      }
      signal.addEventListener("abort", abort, { once: true });
      port1.onmessage = ({ data }) => finish(data?.error ? new Error(String(data.error).slice(0, 900)) : null, data);
    });
  }
  try {
    iframe.onload = () => iframe.contentWindow?.postMessage({ code, project }, "*", [port2]);
    document.body.append(iframe);
    const ready = await receive();
    if (!ready?.ready) throw new Error("无法初始化浏览器工作线程");
    return { ready, close, port: port1, receive };
  } catch (error) {
    close();
    throw error;
  }
}

// Shared by the workspace and the exported offline player. Original files stay
// on this side of the sandbox. The worker can request decoded frames by index.
function waitForVideo(video, event, signal) {
  signal.throwIfAborted();
  // A completed seek has a decodable frame even when playback does not
  // present a new one, such as when two output times share a source frame.
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish(signal.reason);
    const ready = () => finish();
    const fail = () => finish(new Error("当前浏览器无法解码视频，请检查文件或转换为 H.264 MP4"));
    const timer = setTimeout(fail, 30000);
    signal.addEventListener("abort", abort, { once: true });
    video.addEventListener(event, ready, { once: true });
    video.addEventListener("error", fail, { once: true });
  });
}

export async function openVideo(blob, signal) {
  signal.throwIfAborted();
  if (blob.type === "image/gif") {
    if (!globalThis.ImageDecoder) throw new Error("当前浏览器不支持 GIF 逐帧解码");
    const decoder = new ImageDecoder({ type: blob.type, data: await blob.arrayBuffer() });
    try {
      await decoder.tracks.ready;
      const track = decoder.tracks.selectedTrack;
      const ends = [];
      let duration = 0, width = 0, height = 0;
      for (let i = 0; i < track.frameCount; i++) {
        signal.throwIfAborted();
        const { image } = await decoder.decode({ frameIndex: i });
        width = image.displayWidth;
        height = image.displayHeight;
        duration += (image.duration || 100000) / 1e6;
        ends.push(duration);
        image.close();
      }
      if (!duration || !width || !height) throw new Error("GIF 缺少有效画面");
      return {
        width, height, duration,
        async frame(time) {
          signal.throwIfAborted();
          const frameIndex = ends.findIndex(end => time % duration < end);
          const { image } = await decoder.decode({ frameIndex });
          try { return await createImageBitmap(image); }
          finally { image.close(); }
        },
        close: () => decoder.close(),
      };
    } catch (error) {
      decoder.close();
      throw error;
    }
  }
  const video = document.createElement("video");
  const url = URL.createObjectURL(blob);
  const close = () => {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  };
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const ready = waitForVideo(video, "loadeddata", signal);
    video.src = url;
    await ready;
    const { duration, videoWidth: width, videoHeight: height } = video;
    if (!Number.isFinite(duration) || duration <= 0 || !width || !height) throw new Error("视频缺少有效时长或画面");
    return {
      width, height, duration, close,
      async frame(time) {
        signal.throwIfAborted();
        const at = Math.min(time, Math.max(0, duration - 0.001));
        if (at !== video.currentTime) {
          const ready = waitForVideo(video, "seeked", signal);
          video.currentTime = at;
          await ready;
        }
        signal.throwIfAborted();
        return createImageBitmap(video);
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

async function mixFilmAudio(ready, seconds, media, signal) {
  const rate = 48000;
  const length = seconds * rate;
  const audio = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length });
  for (const [index, channel] of [ready.left, ready.right].entries()) {
    if (!(channel instanceof Float32Array) || channel.length !== length) throw new Error("音轨数据无效");
    audio.getChannelData(index).set(channel);
  }
  const decoded = new Map();
  for (const clip of ready.mix) {
    signal.throwIfAborted();
    const { kind, index, start = 0, offset = 0, duration = seconds, volume = 1, loop = false,
      fadeIn = 0, fadeOut = 0, speed = 1 } = clip;
    const source = media.filter(item => item.kind === kind)[index];
    if (!Number.isInteger(index) || !source?.hasAudio || typeof loop !== "boolean" ||
      ![start, offset, duration, volume, fadeIn, fadeOut, speed].every(Number.isFinite) ||
      start < 0 || start >= seconds || offset < 0 || duration <= 0 || volume < 0 || fadeIn < 0 || fadeOut < 0 || speed <= 0) {
      throw new Error("score.js 中的素材音轨或剪辑参数无效");
    }
    let buffer = decoded.get(source);
    if (!buffer) {
      const context = new OfflineAudioContext(2, 1, rate);
      buffer = await context.decodeAudioData(await source.blob.arrayBuffer());
      signal.throwIfAborted();
      decoded.set(source, buffer);
    }
    const from = Math.round(offset * rate), to = Math.round(start * rate);
    const available = buffer.length - from;
    if (available <= 0) throw new Error("音频截取起点超出素材时长");
    const samples = Math.min(length - to, Math.round(duration * rate), loop ? Infinity : Math.ceil(available / speed));
    for (let c = 0; c < 2; c++) {
      const input = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
      const output = audio.getChannelData(c);
      for (let i = 0; i < samples; i++) {
        const gain = volume * Math.min(1, fadeIn ? i / (fadeIn * rate) : 1, fadeOut ? (samples - i) / (fadeOut * rate) : 1);
        const pos = (i * speed) % available;
        const j = Math.floor(pos) + from;
        const a = input[j], b = input[Math.min(j + 1, buffer.length - 1)];
        output[to + i] += gain * (a + (b - a) * (pos % 1));
      }
    }
  }
  let peak = 0;
  for (let c = 0; c < 2; c++) {
    const samples = audio.getChannelData(c);
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  }
  if (!Number.isFinite(peak) || peak < 0.001 || (!ready.mix.length && peak > 1.05)) throw new Error("score.js 音轨静音、过载或采样无效");
  if (peak > 1) {
    for (let c = 0; c < 2; c++) {
      const samples = audio.getChannelData(c);
      for (let i = 0; i < length; i++) samples[i] /= peak;
    }
  }
  return audio;
}

export async function openFilm(code, project, signal, sandboxURL) {
  const { media = [], ...settings } = project;
  const videos = media.filter(item => item.kind === "video");
  const readers = new Map();
  const sandbox = await openSandbox(code, settings, signal, sandboxURL);
  const { port, receive, ready } = sandbox;
  function close() {
    signal.removeEventListener("abort", close);
    for (const reader of readers.values()) reader.close();
    readers.clear();
    sandbox.close();
  }
  signal.addEventListener("abort", close, { once: true });
  try {
    const audio = project.audio ? await mixFilmAudio(ready, project.seconds, media, signal) : undefined;
    return {
      close, audio,
      async draw(ctx, frame) {
        signal.throwIfAborted();
        port.postMessage(frame);
        let result = await receive();
        // Service frame requests serially. Decoders never race seeks on the same source.
        let requests = 0;
        while (result.videoFrame) {
          const { index, time } = result.videoFrame;
          if (++requests > 64 || !Number.isInteger(index) || !videos[index] || !Number.isFinite(time) || time < 0) {
            throw new Error("视频编号、取帧时间或单帧请求次数无效");
          }
          let reader = readers.get(index);
          if (!reader) {
            reader = await openVideo(videos[index].blob, signal);
            if (signal.aborted) reader.close();
            signal.throwIfAborted();
            readers.set(index, reader);
          }
          const bitmap = await reader.frame(time);
          if (signal.aborted) bitmap.close();
          signal.throwIfAborted();
          port.postMessage({ video: bitmap }, [bitmap]);
          result = await receive();
        }
        const { bitmap } = result;
        if (!(bitmap instanceof ImageBitmap)) throw new Error("未收到画面");
        try {
          if (bitmap.width !== project.width || bitmap.height !== project.height) throw new Error("工程改变了画布尺寸");
          ctx.drawImage(bitmap, 0, 0);
        } finally {
          bitmap.close();
        }
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
