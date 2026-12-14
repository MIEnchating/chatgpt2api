import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { build } from "esbuild";
import { cp, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectShots } from "./review.mjs";
import { reportMotionProgress } from "./progress.mjs";

// Compile a virtual project. Only the host entry is processed by Webpack.
async function compileFilm(files) {
  const libraries = new Set(["react", "remotion", "three"]);
  const { outputFiles } = await build({
    entryPoints: ["./Film.jsx"], write: false, bundle: true, format: "iife",
    globalName: "MotionFilm", logLevel: "silent", target: "chrome120",
    plugins: [{
      name: "film",
      setup(api) {
        api.onResolve({ filter: /.*/ }, ({ path, kind }) => {
          if (kind === "import-statement" && libraries.has(path)) return { path, namespace: "library" };
          if (["import-statement","entry-point"].includes(kind) && path.startsWith("./") &&
              path.endsWith(".jsx") && Object.hasOwn(files, path.slice(2))) {
            return { path: path.slice(2), namespace: "film" };
          }
          return { errors: [{ text: "不允许导入 " + path }] };
        });
        api.onLoad({ filter: /.*/, namespace: "film" }, ({ path }) => ({ contents: files[path], loader: "jsx" }));
        api.onLoad({ filter: /.*/, namespace: "library" }, ({ path }) => ({
          contents: `module.exports = window.motionLibraries[${JSON.stringify(path)}]`,
        }));
      },
    }],
  });
  return outputFiles[0].text;
}

export async function renderComposition({brief, files, width, height, imageFiles, render}) {
  const { seconds, fps, audio } = brief;
  const code = await compileFilm(files);
  const serveUrl = resolve("dist");
  await cp(fileURLToPath(new URL("./node_modules/.motion-host", import.meta.url)), serveUrl, { recursive: true });
  await mkdir("dist/public", {recursive:true});
  for (const name of [...imageFiles, ...(audio ? ["sound.wav"] : [])]) await cp("project/" + name, "dist/public/" + name);
  const index = `import Film from "./Film.jsx";
import React from "react";
import { Composition, registerRoot, staticFile, Audio } from "remotion";
import "./fonts.css";
const images = ${JSON.stringify(imageFiles)}.map(name => staticFile(name));
function Scene() {
  return <><Film images={images}/>${audio ? '<Audio src={staticFile("sound.mp3")} />' : ""}</>;
}
registerRoot(() => <Composition id="Film" component={Scene} width={${width}} height={${height}} fps={${fps}} durationInFrames={${seconds*fps}}/>);
`;
  const browser = await openBrowser("chrome",{
    browserExecutable: process.env.PRODUCER_HEADLESS_SHELL_PATH, chromeMode: "chrome-for-testing",
    chromiumOptions: { gl: "swiftshader" },
  });
  try {
    const opts = { serveUrl, inputProps: { code, imageFiles, audio, width, height, fps, seconds }, puppeteerInstance: browser, timeoutInMilliseconds: render ? 90000 : 35000 };
    const composition = await selectComposition({...opts, id: "Film"});
    if (render) {
      await renderMedia({
        ...opts, composition, codec: "h264", concurrency: 2, crf: 16, outputLocation: "/out/film.mp4",
        onProgress({progress, renderedFrames, encodedFrames}) {
          reportMotionProgress({progress: progress * 100, stageProgress: {code:"capture",done:renderedFrames}});
          console.log("encode="+encodedFrames);
        },
      });
      return;
    }
    const review = await inspectShots(brief, async frame => {
      const {buffer} = await renderStill({...opts, composition, frame, imageFormat:"jpeg", jpegQuality:82, scale:Math.min(1,512/Math.max(width,height))});
      return buffer;
    });
    return {...review,index};
  } finally {
    await browser.close({silent:true});
  }
}
