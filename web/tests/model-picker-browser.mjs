import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.CANVAS_BROWSER_URL || "http://127.0.0.1:8002";
const screenshots = process.env.CANVAS_REVIEW_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const models = ["ch1308-sd-2.0-720p", "ch1306-sd-2.0-480p", "minimax-h3", "veo-3.1", "custom-video"];
const html = `<!doctype html><html class="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/src/app/globals.css"></head>
<body><main id="root" class="mx-auto grid max-w-sm gap-4 p-4"></main><script type="module">
import RefreshRuntime from '/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
const React=(await import('/node_modules/.vite/deps/react.js')).default;
const {createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
const {ModelPicker}=await import('/src/components/model-picker.tsx');
const source=path=>performance.getEntriesByType('resource').find(entry=>new URL(entry.name).pathname===path).name;
const {RelayTokenPreferencesContext}=await import(source('/src/lib/use-relay-token-preferences.ts'));
const {fetchModelConfig}=await import(source('/src/lib/api.ts'));
const {config}=await fetchModelConfig();
const models=config.video_models;
const e=React.createElement;
const root=createRoot(document.getElementById('root'));
window.show=(token)=>{
  const relay={isReady:true,tokenNames:{video:[token]},modelsByToken:{[token]:models}};
  root.render(e(RelayTokenPreferencesContext.Provider,{value:relay},
    ...['视频模型','另一个入口'].map(label=>e(ModelPicker,{key:label,priceKind:'video',label,value:models[0],options:models,onValueChange:v=>window.selected=v}))));
};
window.show('first');
</script></body></html>`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 420, height: 800 }, reducedMotion: "reduce" });
  const errors = [], requests = [];
  page.on("pageerror", error => { console.error(error.message); errors.push(error.message); });
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  await page.route("**/__model-picker", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.route("**/api/model-config", route => route.fulfill({ json: { config: {
    image_models: [], text_models: [], video_models: models, audio_models: [],
    model_groups: { overrides: { "custom-video": "自定义分组" }, icons: { "自定义分组": "openai" }, order: [] },
  } } }));
  await page.route("**/api/profile/upstream-models?*", async route => {
    const params = new URL(route.request().url()).searchParams;
    const name = params.get("token_name");
    requests.push([name, params.get("include_pricing")]);
    if (name === "first") await delayed;
    await route.fulfill({ json: { data: models.map((id, index) => ({ id, pricing: {
      currency: "USD", mode: "per_second", rates: [{ label: "base", amount: name === "first" ? 0.08 + index * 0.01 : 0.25, unit: "second" }],
    } })) } });
  });
  page.setDefaultTimeout(60000);
  const prefetched = page.waitForRequest(request => request.url().includes("include_pricing=cached"));
  await page.goto(baseURL + "/__model-picker");
  await prefetched;
  const first = page.getByRole("button", { name: "视频模型" });
  const menu = page.locator("[data-slot=popover-content]");
  const rows = menu.getByRole("option");
  await first.click();
  await rows.first().waitFor();
  assert.doesNotMatch(await menu.innerText(), /正在获取价格|未提供定价/);
  const positions = () => rows.evaluateAll(options => options.map(option => [option.offsetTop, option.offsetHeight]));
  const pending = await positions();
  release();
  await menu.getByText("$0.08/秒", { exact: true }).waitFor();
  assert.deepEqual(await positions(), pending);
  assert.equal(await menu.locator('[cmdk-group-heading] img').count(), 4);
  await menu.locator('[cmdk-group-heading] img[alt="字节跳动"]').waitFor();
  await menu.locator('[cmdk-group-heading] img[alt="OpenAI"]').waitFor();
  if (screenshots) await menu.screenshot({ path: screenshots + "/models.png" });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole("button", { name: "另一个入口" }).click();
  assert.match(await rows.first().innerText(), /\$0\.08\/秒/);
  assert.deepEqual(requests, [["first", "cached"]]);
  assert.ok(await menu.evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.evaluate(() => window.show("second"));
  await menu.getByText("$0.25/秒").first().waitFor();
  assert.doesNotMatch(await menu.innerText(), /0\.08/);
  assert.deepEqual(requests, [["first", "cached"], ["second", "cached"]]);
  await menu.getByPlaceholder("搜索模型…").fill("即梦");
  assert.equal(await rows.count(), 2);
  await rows.last().click();
  assert.equal(await page.evaluate(() => window.selected), models[1]);
  assert.deepEqual(errors, []);
  console.log("PASS model price prefetch, stable rows, shared requests, scope changes, group icons and search");
} finally {
  await browser.close();
}
