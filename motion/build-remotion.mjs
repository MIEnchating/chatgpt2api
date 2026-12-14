import { bundle } from "@remotion/bundler";
import { resolve } from "node:path";

// Build the trusted React host once. No user code or assets enter this build.
await bundle({
  entryPoint: resolve("remotion-root.jsx"),
  outDir: resolve("node_modules/.motion-host"),
  enableCaching: false,
  gitSource: null,
  webpackOverride(config) {
    config.devtool = false;
    config.optimization = {...config.optimization, minimize: false};
    return config;
  },
});
