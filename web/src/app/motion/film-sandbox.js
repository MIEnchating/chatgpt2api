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

export async function openFilm(code, project, signal, sandboxURL) {
  const { ready, close, port, receive } = await openSandbox(code, project, signal, sandboxURL);
  try {
    let audio;
    if (project.audio) {
      const length = 48000 * project.seconds;
      audio = new AudioBuffer({ numberOfChannels: 2, sampleRate: 48000, length });
      let peak = 0;
      for (const [index, channel] of [ready.left, ready.right].entries()) {
        if (!(channel instanceof Float32Array) || channel.length !== length) throw new Error("音轨数据无效");
        for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(channel[i]));
        audio.getChannelData(index).set(channel);
      }
      if (!Number.isFinite(peak) || peak < 0.001 || peak > 1.05) throw new Error("score.js 音轨静音、过载或采样无效");
    }
    return {
      close, audio,
      async draw(ctx, frame) {
        port.postMessage(frame);
        const { bitmap } = await receive();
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
