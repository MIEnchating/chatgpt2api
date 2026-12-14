import { toast } from "sonner";
import { triggerAssetDownload } from "@/app/assets/asset-media";
import { getImageBlob } from "@/services/image-storage";
import type { ProjectImage } from "./project";
import { createZip } from "@/lib/zip";
import type { MotionArtifact, MotionBrief } from "@/lib/motion";
import fonts from "../../../../motion/fonts.css?raw";

const assets = import.meta.glob<string>("../../../../motion/fonts/*", { query: "?url", import: "default" });

export async function exportProject(brief: MotionBrief, artifact: MotionArtifact, images: ProjectImage[] = []) {
  try {
    const files = await Promise.all(Object.entries(assets).map(async ([path, load]) => {
      const response = await fetch(await load());
      if (!response.ok) throw new Error("读取工程字体失败");
      return { name: "fonts/" + path.split("/").pop(), data: await response.blob() };
    }));
    const formats = artifact.image_formats ?? [];
    if (formats.length !== images.length) throw new Error("工程素材数量不匹配");
    for (const [i, image] of images.entries()) {
      const format = formats[i];
      if (!["png", "jpeg", "webp"].includes(format)) throw new Error("工程图片格式无效");
      const data = await getImageBlob("server:" + image.id);
      if (!data) throw new Error(`无法读取图${i + 1}，请检查原图是否已删除`);
      files.push({ name: `image-${i + 1}.${format}`, data });
    }
    const index = artifact.index.replace('src="gsap.js"', 'src="node_modules/gsap/dist/gsap.min.js"')
      .replace('src="three.js"', 'src="node_modules/three/build/three.min.js"').replace('src="sound.wav"', 'src="sound.mp3"');
    const entries = Object.entries(artifact.files).map(([name, data]) => {
      if (!/^(main\.js|score\.js|stage\.html|style\.css|scene-[a-z0-9_-]{1,40}\.js)$/.test(name)) throw new Error("工程文件名无效");
      return { name, data };
    });
    const blob = await createZip([
      ...entries, ...files, { name: "fonts.css", data: fonts }, { name: "index.html", data: index },
      { name: "SPEC.json", data: JSON.stringify(brief, null, 2) },
      { name: "REVIEW.md", data: artifact.review },
      { name: "package.json", data: JSON.stringify({ private: true, dependencies: { gsap: "3.14.2", three: "0.160.1", hyperframes: "0.10.38" } }, null, 2) },
      { name: "README.md", data: "工程含模型生成的网页代码，请审阅后在隔离环境运行。使用 Node 22.19+、Chrome 和 FFmpeg。\n\n    npm install --ignore-scripts\n    npx hyperframes preview\n    npx hyperframes render --fps " + brief.fps + " --output final.mp4\n\n有声工程包含 score.js 合成源码和已混合的 MP3 音轨。\n" },
      ...(artifact.soundtrack ? [{ name: "sound.mp3", data: Uint8Array.from(atob(artifact.soundtrack), c => c.charCodeAt(0)) }] : []),
    ]);
    const url = URL.createObjectURL(blob);
    triggerAssetDownload(url, "hyperframes-project.zip");
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "工程导出失败");
  }
}
