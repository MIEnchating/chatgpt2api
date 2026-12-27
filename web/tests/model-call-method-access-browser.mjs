import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.CANVAS_BENCHMARK_URL || "http://127.0.0.1:8002";
const output = process.env.CALL_METHOD_SCREENSHOTS;
if (output) await mkdir(output, { recursive: true });
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><link rel="stylesheet" href="/src/app/globals.css"></head><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
const React=(await import('/node_modules/.vite/deps/react.js')).default;
const {createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
const {CanvasAgentReasoningPicker}=await import('/src/app/canvas/canvas-agent-reasoning-picker.tsx');
const {Button}=await import('/src/components/ui/button.tsx');
const {TooltipProvider}=await import('/src/components/ui/tooltip.tsx');
const e=React.createElement;
function App(){const [isAdmin,setAdmin]=React.useState(false);window.setAdmin=setAdmin;return e(TooltipProvider,null,e('main',{className:'p-8 flex items-center gap-3'},e('h1',{},isAdmin?'管理员':'普通用户'),e(CanvasAgentReasoningPicker,{config:{modelSettings:{}},model:'gpt-6.1-sol',models:['gpt-6.1-sol'],canvasEfforts:{'gpt-6.1-sol':['low','medium','high']},disabled:false,onChange:()=>{}})));}
createRoot(document.getElementById('root')).render(e(App));
</script></body></html>`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
try {
 const context = await browser.newContext({ viewport:{width:1280,height:900},colorScheme:'light' });
 try {
  await context.route(url => url.origin === new URL(baseURL).origin && !url.pathname.startsWith('/__method-access'),async route => {
   const response = await route.fetch({ maxRetries:2 });await route.fulfill({response});
  });
  const page = await context.newPage();const errors=[];
  page.setDefaultTimeout(30000);page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/__method-access',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}));
  await page.goto(`${baseURL}/__method-access`);
  await page.waitForFunction(() => Boolean(window.setAdmin));
  for (const admin of [false, true]) {
    await page.evaluate(value => window.setAdmin(value), admin);
    await page.getByRole('button', { name: '模型与思考强度：gpt-6.1-sol，低', exact: true }).click();
    await page.getByRole('slider', {name: '思考强度'}).waitFor();
    assert.equal(await page.getByRole('button', {name: '自动', exact: true}).count(), 0);
    assert.equal(await page.getByRole('button', { name: '运行设置', exact: true }).count(), 0);
    assert.equal(await page.getByRole('dialog', { name: '选择调用方式', exact: true }).count(), 0);
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({ width:390,height:844 });
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(output) await page.screenshot({path:`${output}/composer-reasoning-mobile.png`});
  assert.deepEqual(errors,[]);
  console.log('PASS user and administrator composer expose reasoning without protocol settings');
 } finally {await context.unrouteAll({behavior:'ignoreErrors'});await context.close();}
} finally {await browser.close();}
