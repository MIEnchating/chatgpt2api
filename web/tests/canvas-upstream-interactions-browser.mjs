import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.CANVAS_REVIEW_URL || "http://127.0.0.1:8002";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/__canvas-upstream-review", (route) => route.fulfill({ contentType: "text/html", body: '<html><head><link rel="stylesheet" href="/src/app/globals.css"><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (type) => type; window.__vite_plugin_react_preamble_installed__ = true;</script></head><body style="margin:0"><div id="root"></div></body></html>' }));
  await page.route((url) => /^\/(api|auth)\//.test(url.pathname), (route) => route.fulfill({ json: { items: [], config: {}, preferences: {} } }));
  await page.goto(`${baseURL}/__canvas-upstream-review`);
  await page.waitForFunction(() => window.__vite_plugin_react_preamble_installed__);
  await page.evaluate(async () => {
    const { default: React } = await import("/node_modules/.vite/deps/react.js");
    const { default: { createRoot } } = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { CanvasEngine } = await import("/src/app/canvas/canvas-engine.tsx");
    const { CanvasImageNode } = await import("/src/app/canvas/canvas-image-node.tsx");
    const { CanvasNodeQuickActions } = await import("/src/app/canvas/canvas-node-actions-panel.tsx");
    const { TooltipProvider } = await import("/src/components/ui/tooltip.tsx");
    const h = React.createElement;
    const noop = () => {};
    const connections = [];
    const initial = [
      { id: "moving", type: "text", prompt: "拖动时按住 Alt 临时关闭吸附", title: "移动节点", x: 100, y: 180, width: 200, height: 160, scale_x: 1, scale_y: 1 },
      { id: "target", type: "text", prompt: "对齐目标", title: "对齐目标", x: 400, y: 400, width: 200, height: 160, scale_x: 1, scale_y: 1 },
      { id: "group", type: "group", title: "成品分组", x: 40, y: 600, width: 400, height: 200, scale_x: 1, scale_y: 1 },
    ];
    const canvas = document.createElement("canvas");
    canvas.width = 1600; canvas.height = 800;
    const context = canvas.getContext("2d");
    context.fillStyle = "#eff6ff"; context.fillRect(0, 0, 1600, 800);
    context.fillStyle = "#1e3a8a"; context.font = "54px sans-serif"; context.fillText("Original 1600 × 800", 80, 200);
    const image = { id: "preview", type: "image", title: "画布显示验证", url: canvas.toDataURL(), x: 0, y: 0, width: 400, height: 200, scale_x: 1, scale_y: 1 };
    window.reviewStats = { commits: 0, downloads: 0, metadata: [] };
    function App() {
      const [nodes, setNodes] = React.useState(initial);
      const [grid, setGrid] = React.useState(false);
      const [selected, setSelected] = React.useState(new Set(["moving"]));
      const [display, setDisplay] = React.useState("original");
      const [exporting, setExporting] = React.useState(false);
      window.reviewState = { nodes, grid, display };
      window.reviewReset = (nextGrid = false) => { setNodes(initial); setSelected(new Set(["moving"])); setGrid(nextGrid); };
      window.reviewDisplay = setDisplay;
      window.reviewExporting = setExporting;
      window.reviewGroup = () => setSelected(new Set(["group"]));
      return h(TooltipProvider, null,
        h("main", { style: { position: "relative", width: "100vw", height: "100dvh", "--canvas-dock-clearance": "0px" } }, h(CanvasEngine, {
          tool: "select", nodes, connections, showConnections: true, snapToGrid: grid, imageDisplay: display,
          viewport: { x: 0, y: 0, zoom: 1 }, background: "dots", showImageInfo: false, canvasSize: { width: innerWidth, height: innerHeight },
          selectedNodeIDs: selected, selectedConnectionID: "", panelNodeID: "", loadingNodeID: "", pendingConnectionActive: false,
          onNodeGeometryChange: setNodes, onNodesCommit: () => window.reviewStats.commits++, onViewportChange: noop, onSelectionChange: setSelected,
          onConnect: noop, canConnect: () => true, onConnectionDropEmpty: noop, onTitleChange: noop, onNodePanelToggle: noop, onNodeMediaLoad: noop,
          onViewImage: noop, onFocusNode: noop, onDirectorOpen: noop, onScriptOpen: noop, onNodeRetry: noop, onNodeActivate: noop,
          onToggleBatch: noop, onSetBatchPrimary: noop, onNodeContextMenu: noop, onConnectionContextMenu: noop, onCanvasContextMenu: noop, onCanvasDoubleClick: noop,
          renderNodePanel: () => null,
          renderNodeQuickActions: (node) => h(CanvasNodeQuickActions, { node, busy: false, uploading: false, onUpload: noop, imageEditingSupported: true,
            onImageOperation: noop, onDownload: () => window.reviewStats.downloads++, onPreview: noop, onReversePrompt: noop, onSaveAsset: noop,
            onToggleFreeResize: noop, onTextToImage: noop, onOpenDirector: noop, onMediaOperation: noop }),
        })),
        h("aside", { "data-review-image": true, style: { position: "absolute", right: 24, top: 120, width: 400, height: 200 } },
          h("p", null, display), h(CanvasImageNode, { node: image, exporting, imageDisplay: display, onRetry: noop,
            onMediaLoad: (width, height, bytes) => window.reviewStats.metadata.push({ width, height, bytes }) })),
      );
    }
    createRoot(document.getElementById("root")).render(h(App));
  });
  await page.locator('[data-node-id="moving"]').waitFor();
  const x = () => page.evaluate(() => window.reviewState.nodes[0].x);
  const expectX = async (expected) => {
    await page.waitForFunction((value) => Math.abs(window.reviewState.nodes[0].x - value) < 0.01, expected);
    assert.equal(await x(), expected);
  };
  await page.mouse.move(160, 220); await page.mouse.down(); await page.mouse.move(354, 220, { steps: 4 });
  await expectX(300);
  assert.ok(await page.locator('[data-canvas-alignment="vertical"]').count());
  await page.keyboard.down("Alt"); await expectX(294);
  assert.equal(await page.locator("[data-canvas-alignment]").count(), 0);
  await page.keyboard.up("Alt"); await expectX(300);
  await page.keyboard.down("Alt"); await expectX(294); await page.mouse.up(); await page.keyboard.up("Alt");
  await expectX(294);
  assert.equal(await page.evaluate(() => window.reviewStats.commits), 1);
  results.push("Alt toggles alignment without pointer movement and pointer-up commits the unsnapped position");

  await page.evaluate(() => window.reviewReset(true));
  await expectX(100);
  await page.mouse.move(160, 220); await page.mouse.down(); await page.mouse.move(354, 220, { steps: 4 });
  await expectX(288);
  await page.keyboard.down("Alt"); await expectX(294);
  await page.keyboard.up("Alt"); await expectX(288);
  await page.mouse.up(); await expectX(288);
  results.push("Alt temporarily suspends grid snapping and releasing it restores the configured grid");

  const image = page.locator("[data-review-image] img");
  await image.waitFor();
  assert.equal(await image.evaluate((element) => element.naturalWidth), 1600);
  await page.evaluate(() => window.reviewDisplay("thumbnail"));
  await page.waitForFunction(() => document.querySelector("[data-review-image] img")?.naturalWidth === 768);
  const metadata = await page.evaluate(() => window.reviewStats.metadata.at(-1));
  assert.deepEqual([metadata.width, metadata.height], [1600, 800]);
  await page.evaluate(() => window.reviewExporting(true));
  await page.waitForFunction(() => document.querySelector("[data-review-image] img")?.naturalWidth === 1600);
  await page.evaluate(() => { window.reviewExporting(false); window.reviewDisplay("original"); });
  await page.waitForFunction(() => document.querySelector("[data-review-image] img")?.naturalWidth === 1600);
  results.push("original and thumbnail modes switch on screen, report original dimensions, and export the original");

  await page.evaluate(() => window.reviewGroup());
  await page.getByRole("button", { name: "打包下载组内成品", exact: true }).click();
  assert.equal(await page.evaluate(() => window.reviewStats.downloads), 1);
  assert.equal(await page.getByRole("button", { name: "展开节点输入", exact: true }).count(), 0);
  results.push("group download is visible and actionable without exposing a group prompt editor");

  const media = await page.evaluate(async () => {
    const { prepareCanvasMediaFiles } = await import("/src/app/canvas/canvas-media-import.ts");
    const { files, skipped } = prepareCanvasMediaFiles([new File(["image"], "image.PNG"), new File(["video"], "clip.mov", { type: "application/octet-stream" }), new File(["text"], "notes.txt")]);
    return { files: files.map((file) => [file.name, file.type]), skipped };
  });
  assert.deepEqual(media, { files: [["image.PNG", "image/png"], ["clip.mov", "video/quicktime"]], skipped: ["notes.txt"] });
  assert.deepEqual(errors, []);
  await mkdir("../assets", { recursive: true });
  await page.screenshot({ path: "../assets/basketikun-canvas-interactions.png" });

  let preferences = await page.evaluate(async () => {
    const { loadImageGenerationPreferences } = await import("/src/lib/use-image-generation-preferences.ts");
    return (await loadImageGenerationPreferences(async () => ({ preferences: {} }))).preferences;
  });
  const profile = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  profile.setDefaultTimeout(20_000);
  profile.on("pageerror", (error) => errors.push(error.message));
  let saves = 0;
  await profile.route((url) => /^\/(api|auth)\//.test(url.pathname), async (route) => {
    const { pathname } = new URL(route.request().url());
    let body = { items: [], config: {}, preferences: {} };
    if (pathname === "/auth/session") body = { credential_id: "mock-upstream-profile", role: "admin", subject_id: "profile-review", name: "画布偏好验证", menus: [] };
    if (pathname === "/api/model-config") body = { config: { text_models: [], image_models: [], video_models: [], audio_models: [], video_model_contracts: [], image_model_definitions: [] } };
    if (pathname === "/api/profile/image-generation-preferences") {
      if (route.request().method() === "PUT") { preferences = { ...preferences, ...route.request().postDataJSON() }; saves++; }
      body = { preferences };
    }
    await route.fulfill({ json: body });
  });
  await profile.goto(`${baseURL}/profile#creation`);
  await profile.getByRole("tab", { name: "画布", exact: true }).click();
  const display = profile.getByRole("combobox", { name: "画布图片显示", exact: true });
  await display.waitFor();
  await display.click();
  await profile.getByRole("option", { name: "缩略图", exact: true }).click();
  await profile.getByRole("button", { name: "保存设置", exact: true }).click();
  await profile.getByText("设置已保存", { exact: true }).waitFor();
  assert.equal(saves, 1);
  assert.equal(preferences.canvas_image_display, "thumbnail");
  await profile.reload();
  await profile.getByRole("tab", { name: "画布", exact: true }).click();
  assert.equal(await profile.getByRole("combobox", { name: "画布图片显示", exact: true }).textContent(), "缩略图");
  await profile.screenshot({ path: "../assets/basketikun-canvas-preferences.png" });
  await profile.setViewportSize({ width: 390, height: 844 });
  await profile.getByRole("combobox", { name: "画布图片显示", exact: true }).scrollIntoViewIfNeeded();
  assert.ok(await profile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await profile.screenshot({ path: "../assets/basketikun-canvas-preferences-mobile.png" });
  results.push("the profile selector saves thumbnail mode, survives reload, and remains usable at 390 pixels");
  assert.deepEqual(errors, []);
  await writeFile("../assets/basketikun-canvas-interactions.json", JSON.stringify({ results, errors }, null, 2));
  console.log(JSON.stringify({ results, errors }));
} finally {
  await browser.close();
}
