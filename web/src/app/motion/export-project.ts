import { toast } from "sonner";
import { triggerAssetDownload } from "@/app/assets/asset-media";
import { mediaExtensions, readProjectAsset } from "./project-media";
import type { ProjectAsset } from "./project";
import { createZip } from "@/lib/zip";
import type { MotionArtifact, MotionBrief } from "@/lib/motion";
import { motionDimensions } from "@/lib/motion";
import preview from "./project-preview.html?raw";
import sandbox from "./film-sandbox.js?raw";
import worker from "virtual:film-worker";
import fonts from "../../../../motion/fonts.css?raw";

const assets = import.meta.glob<string>("../../../../motion/fonts/*", { query: "?url", import: "default" });

export async function exportProject(brief: MotionBrief, artifact: MotionArtifact, projectAssets: ProjectAsset[] = []) {
  try {
    const remotion = artifact.renderer === "remotion";
    const files = artifact.index ? await Promise.all(Object.entries(assets).map(async ([path, load]) => {
      const response = await fetch(await load());
      if (!response.ok) throw new Error("读取工程字体失败");
      return { name: "fonts/" + path.split("/").pop(), data: await response.blob() };
    })) : [];
    const images = projectAssets.filter(asset => !asset.kind || asset.kind === "image");
    const formats = artifact.image_formats ?? [];
    if (formats.length !== images.length) throw new Error("工程素材数量不匹配");
    for (const [i, image] of images.entries()) {
      const format = formats[i];
      if (!["png", "jpeg", "webp"].includes(format)) throw new Error("工程图片格式无效");
      const data = await readProjectAsset(image);
      files.push({ name: (artifact.index && remotion ? "public/" : "") + `image-${i + 1}.${format}`, data });
    }
    const imageNames = files.map(file => file.name);
    const media = [];
    const counts = { video: 0, audio: 0 };
    for (const asset of projectAssets) {
      const { kind } = asset;
      if (kind !== "video" && kind !== "audio") continue;
      const ext = mediaExtensions[asset.mimeType];
      if (typeof ext !== "string") throw new Error("工程媒体格式无效");
      const name = `${kind}-${++counts[kind]}.${ext}`;
      files.push({ name, data: await readProjectAsset(asset) });
      media.push({ name, kind, hasAudio: asset.hasAudio });
    }
    const index = remotion ? artifact.index : artifact.index?.replace('src="gsap.js"', 'src="node_modules/gsap/dist/gsap.min.js"')
      .replace('src="three.js"', 'src="node_modules/three/build/three.min.js"').replace('src="sound.wav"', 'src="sound.mp3"');
    const validName = remotion
      ? /^(Film\.jsx|score\.js|scene-[a-z0-9_-]{1,40}\.jsx)$/
      : /^(main\.js|score\.js|stage\.html|style\.css|scene-[a-z0-9_-]{1,40}\.js)$/;
    const entries = Object.entries(artifact.files).map(([name, data]) => {
      if (!validName.test(name)) throw new Error("工程文件名无效");
      return { name, data };
    });
    const dependencies = remotion
      ? { "@remotion/cli": "4.0.550", remotion: "4.0.550", react: "19.2.4", "react-dom": "19.2.4", three: "0.160.1" }
      : { gsap: "3.14.2", three: "0.160.1", hyperframes: "0.10.38" };
    const commands = remotion
      ? "    npx remotion studio index.jsx\n    npx remotion render index.jsx Film final.mp4"
      : "    npx hyperframes preview\n    npx hyperframes render --fps " + brief.fps + " --output final.mp4";
    const settings = {
      ...motionDimensions({ ...brief, options: { fps: brief.fps } }), renderer: artifact.renderer,
      fps: brief.fps, audio: brief.audio, seconds: brief.seconds, names: entries.map(entry => entry.name),
      assets: imageNames, media,
    };
    const runtime = index ? undefined : await fetch("/motion-sandbox.html");
    if (runtime && !runtime.ok) throw new Error("无法读取浏览器绘制环境");
    const blob = await createZip([
      ...entries, ...files,
      { name: "SPEC.json", data: JSON.stringify(brief, null, 2) },
      { name: "REVIEW.md", data: artifact.review },
      ...(index ? [
      { name: "fonts.css", data: fonts }, { name: remotion ? "index.jsx" : "index.html", data: index },
      { name: "package.json", data: JSON.stringify({ private: true, dependencies }, null, 2) },
      { name: "README.md", data: "工程含模型生成的网页代码，请审阅后在隔离环境运行。使用 Node 22.19+、Chrome 和 FFmpeg。\n\n    npm install --ignore-scripts\n" + commands + "\n\n有声工程包含 score.js 合成源码和已混合的 MP3 音轨。\n" },
      ...(artifact.soundtrack ? [{ name: remotion ? "public/sound.mp3" : "sound.mp3", data: Uint8Array.from(atob(artifact.soundtrack), c => c.charCodeAt(0)) }] : []),
      ] : [
        { name: "motion-sandbox.html", data: await runtime!.text() },
        { name: "index.html", data: preview
          .replace('import { openFilm } from "./film-sandbox.js";', () => sandbox)
          .replace('import worker from "virtual:film-worker";', () => "const worker = " + JSON.stringify(worker).replaceAll("<", "\\u003c") + ";")
          .replace("PROJECT_SETTINGS", () => JSON.stringify(settings).replaceAll("<", "\\u003c")) },
        { name: "README.md", data: "解压后使用新版 Chrome 或 Edge 打开 index.html，选择同一目录里的源码和全部素材即可离线播放。\n\n工程在隔离的浏览器 Worker 中使用 OffscreenCanvas 绘制。入口为 main.js 的 draw(t) 或 Film.jsx 的 drawFrame(frame)，不支持 DOM 和 JSX 标签。绘制函数可用 await videoFrame(0, t) 获取视频 1 在第 t 秒的画面。有声工程在 score.js 的 compose 中用 mixAudio(\"audio\", 0, {start: 0, offset: 0, volume: 0.5}) 混入音频 1，视频原声使用 \"video\"。\n" },
      ]),
    ]);
    const url = URL.createObjectURL(blob);
    triggerAssetDownload(url, remotion ? "remotion-project.zip" : "hyperframes-project.zip");
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "工程导出失败");
  }
}
