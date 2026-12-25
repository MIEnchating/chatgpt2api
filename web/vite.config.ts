import path from "node:path";
import { TLSSocket } from "node:tls";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "esbuild";
import compression from "compression";
import { defineConfig } from "vite";
import type { Connect, Plugin, ProxyOptions } from "vite";

const webRoot = path.dirname(fileURLToPath(import.meta.url));
const motionSources = new Set(["animation.js", "kinetic.js", "optics.js", "score.mjs", "fonts.css"].map(file => path.join("..", "motion", file)));
const backendTarget = process.env.VITE_BACKEND_URL || "http://127.0.0.1:8090";
const backendProxyPaths = [
  "/api",
  "/auth",
  "/images",
  "/videos",
  "/audios",
  "/image-references",
  "/image-thumbnails",
  "/conversation-assets",
  "/video-image-references",
  "/video-references",
  "/audio-references",
  "/login-page-images",
  "/site-icons",
  "/health",
] as const;
const backendProxyOptions: ProxyOptions = {
  target: backendTarget,
  changeOrigin: false,
  bypass(request) {
    // Go trusts the local proxy peer. Forward the actual client address and protocol.
    const { headers, socket } = request;
    delete headers.forwarded;
    delete headers["x-real-ip"];
    delete headers["x-forwarded-host"];
    delete headers["x-forwarded-port"];
    headers["x-forwarded-for"] = socket.remoteAddress;
    headers["x-forwarded-proto"] = socket instanceof TLSSocket && socket.encrypted ? "https" : "http";
  },
};
const backendProxy = Object.fromEntries(backendProxyPaths.map((path) => [path, backendProxyOptions]));

function compressDevelopmentAssets(): Plugin {
  return {
    name: "compress-development-assets",
    apply: "serve",
    configureServer(server) {
      const compress = compression() as Connect.NextHandleFunction;
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url || "/", "http://localhost").pathname;
        if (backendProxyPaths.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
          next();
          return;
        }
        compress(request, response, next);
      });
    },
  };
}

function rejectLocalV1Routes(): Plugin {
  return {
    name: "reject-local-v1-routes",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url || "/", "http://localhost").pathname;
        if (pathname === "/v1" || pathname.startsWith("/v1/")) {
          response.statusCode = 404;
          response.end("Not Found");
          return;
        }
        next();
      });
    },
  };
}

// The opaque sandbox cannot fetch module imports, including during development.
function filmWorker(): Plugin {
  const entry = path.join(webRoot, "src/app/motion/film-worker.js");
  return {
    name: "film-worker",
    resolveId(id) { if (id === "virtual:film-worker") return "\0" + id; },
    async load(id) {
      if (id !== "\0virtual:film-worker") return;
      this.addWatchFile(entry);
      const bundle = await build({
        entryPoints: [entry], platform: "browser", bundle: true, format: "iife",
        write: false, minify: true, define: { "process.env.NODE_ENV": '"production"' },
      });
      return "export default " + JSON.stringify(bundle.outputFiles[0].text);
    },
  };
}

export default defineConfig({
  plugins: [filmWorker(), rejectLocalV1Routes(), compressDevelopmentAssets(), react()],
  resolve: {
    alias: {
      "@": path.resolve(webRoot, "src"),
    },
  },
  optimizeDeps: {
    include: ["mediabunny", "@mediabunny/aac-encoder", "@videojs/react/i18n", "@videojs/react/video"],
  },
  server: {
    host: "127.0.0.1",
    port: 8002,
    strictPort: true,
    fs: { allow: [webRoot, path.resolve(webRoot, "../motion/fonts")] },
    watch: {
      ignored: (filePath) => {
        const relative = path.relative(webRoot, filePath);
        // Preview and offline rendering use the same drawing modules and typefaces.
        if (motionSources.has(relative)) return false;
        return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
      },
    },
    warmup: {
      clientFiles: ["./src/main.tsx", "./src/app/image/page.tsx", "./src/app/profile/page.tsx"],
    },
    proxy: backendProxy,
  },
  preview: {
    host: "0.0.0.0",
    port: 8002,
    strictPort: true,
    proxy: backendProxy,
  },
  build: {
    outDir: "../internal/web/dist",
    emptyOutDir: true,
  },
});
