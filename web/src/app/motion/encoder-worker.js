// The bundled HME script runs only in this network-isolated worker.
self.onmessage = async ({ data: { width, height, fps }, ports }) => {
  const port = ports[0];
  const fail = error => port.postMessage({ error: "浏览器编码失败：" + String(error).slice(0, 300) });
  try {
    const encoder = await HME.createH264MP4Encoder();
    encoder.width = width;
    encoder.height = height;
    encoder.frameRate = fps;
    encoder.speed = 10;
    encoder.groupOfPictures = fps;
    encoder.quantizationParameter = 22;
    encoder.initialize();
    port.onmessage = ({ data }) => {
      try {
        if (data === null) {
          encoder.finalize();
          const bytes = encoder.FS.readFile(encoder.outputFilename);
          encoder.delete();
          port.postMessage({ bytes }, [bytes.buffer]);
          return;
        }
        encoder.addFrameRgba(data);
        port.postMessage({ encoded: true });
      } catch (error) {
        fail(error);
      }
    };
    port.postMessage({ ready: true });
  } catch (error) {
    fail(error);
  }
};
