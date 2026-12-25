import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.CONTROL_TEST_URL || "http://127.0.0.1:8002";
const screenshots = process.env.ICON_SCREENSHOTS;
const names=['HouseLine','SquaresFour','FlowArrow','Images','ImageSquare','VideoCamera','Waveform','TextT','SlidersHorizontal','Copy','TrashSimple','ArrowClockwise','Paperclip','PuzzlePiece','GearSix','BookOpenText','User','ShieldCheck','BellSimple','FolderOpen','Robot','NotePencil','ArrowUp','ListPlus','Quotes','GitBranch','MagnifyingGlass','Star','CalendarBlank','FloppyDisk','DownloadSimple','UploadSimple'];
const fixtureDirectory = await mkdtemp(fileURLToPath(new URL("../.icon-style-", import.meta.url)));
const fixturePath = "/" + path.basename(fixtureDirectory);
await writeFile(path.join(fixtureDirectory, "icons.js"), names.map(name => `import { ${name}Icon as ${name} } from "@phosphor-icons/react/dist/csr/${name}";`).join("\n") + `\nexport const icons = {${names.join(",")}};`);
const videoPath = path.join(fixtureDirectory, "sample.mp4");
execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=black:s=320x180:d=10:r=10", "-f", "lavfi", "-i", "sine=frequency=440:duration=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", videoPath]);
const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/src/app/globals.css"></head><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
const React=(await import('/node_modules/.vite/deps/react.js')).default;
const {createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
const {Button}=await import('/src/components/ui/button.tsx');
const {Badge}=await import('/src/components/ui/badge.tsx');
const {Toggle}=await import('/src/components/ui/toggle.tsx');
const {ToggleGroup,ToggleGroupItem}=await import('/src/components/ui/toggle-group.tsx');
const {Tabs,TabsList,TabsTrigger,TabsContent}=await import('/src/components/ui/tabs.tsx');
const {Popover,PopoverTrigger,PopoverContent}=await import('/src/components/ui/popover.tsx');
const {IconStyleProvider}=await import('/src/components/ui/icon-style.tsx');
const {NavigationIcon}=await import('/src/components/navigation-icon.tsx');
const {icons}=await import('${fixturePath}/icons.js');
const names=${JSON.stringify(names)};
const e=React.createElement, Star=icons.Star;
window.changes={toggle:[],single:[],multiple:[],tabs:[]};
const icon=()=>e(Star);
function App(){const [pressed,setPressed]=React.useState(false);return e(IconStyleProvider,null,
e('main',{className:'p-6 text-foreground bg-background space-y-6'},
e('h1',{className:'text-xl font-semibold'},'全局统一图标 · Phosphor'),
e('p',{className:'text-sm text-muted-foreground'},'仅主侧边栏：未选中描边 / 选中实心；其他控件保持描边'),
e('nav',{'aria-label':'主侧边栏图标'},e(Button,{'data-test':'navigation',onClick:()=>setPressed(!pressed)},e(NavigationIcon,{name:'home',active:pressed}),'侧边栏入口')),
e('div',{style:{display:'grid',gridTemplateColumns:'repeat(8,minmax(0,1fr))',gap:'12px'}},...names.map(name=>e('div',{key:name,className:'flex flex-col items-center gap-2 p-3 border rounded-lg'},e('div',{className:'flex gap-3'},e(icons[name],{'data-gallery':'regular'}),e(icons[name],{weight:'fill','data-gallery':'fill'})),e('span',{className:'text-[10px]'},name)))),
e('div',{className:'flex flex-wrap items-center gap-4'},
e(Badge,{variant:'secondary','data-test':'badge'},icon(),'已选 ',pressed ? 2 : 0,' 张'),
e(Button,{'data-test':'normal'},icon(),'普通按钮'),
e(Button,{'data-test':'controlled','aria-pressed':pressed,onClick:()=>setPressed(!pressed)},icon(),'选中按钮'),
e(Button,{asChild:true,'aria-pressed':pressed},e('a',{href:'#selected','data-test':'as-child',onClick:event=>event.preventDefault()},icon(),'链接按钮')),
e(Toggle,{'data-test':'toggle',defaultPressed:true,onPressedChange:value=>window.changes.toggle.push(value)},icon(),'开关'),
e(Toggle,{'data-test':'disabled',disabled:true},icon(),'禁用'),
e(ToggleGroup,{type:'single',defaultValue:'a',onValueChange:value=>window.changes.single.push(value)},...['a','b'].map(value=>e(ToggleGroupItem,{key:value,value,'data-test':'single-'+value},icon(),value))),
e(ToggleGroup,{type:'multiple',defaultValue:['a'],onValueChange:value=>window.changes.multiple.push(value)},...['a','b'].map(value=>e(ToggleGroupItem,{key:value,value,'data-test':'multiple-'+value},icon(),value))),
e(Popover,null,e(PopoverTrigger,{asChild:true},e(Button,{'data-test':'popover'},icon(),'展开菜单')),e(PopoverContent,null,'展开内容'))),
e(Tabs,{defaultValue:'a',onValueChange:value=>window.changes.tabs.push(value)},e(TabsList,null,...['a','b'].map(value=>e(TabsTrigger,{key:value,value,'data-test':'tab-'+value},icon(),'页签 '+value))),e(TabsContent,{value:'a'},'第一页内容'),e(TabsContent,{value:'b'},'第二页内容')),
e('div',{hidden:true,id:'references'},e(Star,{'data-weight':'regular',weight:'regular'}),e(Star,{'data-weight':'fill',weight:'fill'}))))}
createRoot(document.getElementById('root')).render(e(App));
window.mountVideoTest=async()=>{const {MediaVideoPlayer}=await import('/src/components/media-video-player.tsx');const element=document.createElement('div');element.className='w-[640px] max-w-full mx-auto';document.body.append(element);createRoot(element).render(e(MediaVideoPlayer,{src:'/__icon-test-video.mp4',title:'图标测试视频'}));};
</script></body></html>`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("requestfailed", request => console.error("Request failed:", request.url(), request.failure()?.errorText));
  page.on("response", response => { if (response.status() >= 400) console.error(response.status(), response.url()); });
  await page.route("**/__icon-test-video.mp4", async route => route.fulfill({ contentType: "video/mp4", body: await readFile(videoPath) }));
  await page.route("**/__icon-style", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
  await page.goto(`${baseURL}/__icon-style`);
  await page.locator('[data-test="normal"]').waitFor().catch(error => { console.error(errors); throw error; });
  const controls = name => page.locator(`[data-test="${name}"]`);
  const shapes = {};
  for (const weight of ["regular", "fill"]) shapes[weight] = await page.locator(`#references svg[data-weight="${weight}"]`).innerHTML();
  assert.notEqual(shapes.regular, shapes.fill);
  async function assertIcon(name, weight) {
    assert.equal(await controls(name).locator("svg").innerHTML(), shapes[weight], `${name} ${weight}`);
  }
  async function assertNavigation(weight) {
    const reference = page.locator(`[data-gallery="${weight}"]`).first();
    assert.equal(await controls("navigation").locator("svg").innerHTML(), await reference.innerHTML(), `navigation ${weight}`);
  }
  async function assertLabel(name, expected) {
    const control = controls(name);
    const label = control.getByText(expected, { exact: true });
    const [iconBox, labelBox] = await Promise.all([control.locator("svg").boundingBox(), label.boundingBox()]);
    assert.ok(Math.abs(iconBox.y + iconBox.height / 2 - labelBox.y - labelBox.height / 2) < 0.5, name);
    assert.ok(labelBox.height >= await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize)), name);
  }
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => { document.documentElement.className = theme; }, theme);
    await assertLabel("badge", "已选 0 张");
    await assertLabel("normal", "普通按钮");
    await assertLabel("toggle", "开关");
    await assertLabel("tab-a", "页签 a");
    await assertNavigation("regular");
    await controls("navigation").click();
    await assertLabel("badge", "已选 2 张");
    await assertNavigation("fill");
    await controls("navigation").click();
    for (const name of ["normal", "controlled", "as-child", "disabled", "single-b", "multiple-b", "tab-b", "popover"]) await assertIcon(name, "regular");
    for (const name of ["toggle", "single-a", "multiple-a", "tab-a"]) await assertIcon(name, "regular");
    await controls("controlled").click();
    await assertIcon("controlled", "regular");
    await assertIcon("as-child", "regular");
    await controls("controlled").click();
    await controls("toggle").click();
    await assertIcon("toggle", "regular");
    await controls("toggle").click();
    await controls("single-b").click();
    await assertIcon("single-a", "regular");
    await assertIcon("single-b", "regular");
    await controls("single-a").click();
    await controls("multiple-b").click();
    await assertIcon("multiple-a", "regular");
    await assertIcon("multiple-b", "regular");
    await controls("multiple-b").click();
    await controls("tab-b").click();
    await assertIcon("tab-a", "regular");
    await assertIcon("tab-b", "regular");
    await page.getByText("第二页内容", { exact: true }).waitFor();
    await controls("tab-a").click();
    await controls("popover").click();
    await assertIcon("popover", "regular");
    await page.keyboard.press("Escape");
    await assertIcon("popover", "regular");
    assert.equal(await controls("disabled").isDisabled(), true);
    assert.equal(await page.locator("[data-gallery]").count(), 64);
    for (const svg of await page.locator("[data-gallery]").all()) assert.equal(await svg.getAttribute("viewBox"), "0 0 256 256");
    if (screenshots) await page.screenshot({ path: `${screenshots}/global-icons-${theme}.png`, fullPage: true });
    console.log(`PASS ${theme}: only main navigation changes icon weight; buttons, links, popovers, toggles, groups and tabs stay regular`);
  }
  assert.deepEqual(await page.evaluate(() => window.changes), {
    toggle: [false, true, false, true], single: ["b", "a", "b", "a"],
    multiple: [["a", "b"], ["a"], ["a", "b"], ["a"]], tabs: ["b", "a", "b", "a"],
  });
  await page.evaluate(() => window.mountVideoTest());
  const videoPlayer = page.getByRole("group", { name: "图标测试视频", exact: true });
  const playButton = videoPlayer.locator("button.media-play-button");
  await playButton.waitFor();
  await videoPlayer.scrollIntoViewIfNeeded();
  await playButton.click();
  await page.waitForFunction(() => document.querySelector("[data-app-video-player] video")?.paused === false);
  await playButton.click();
  await page.waitForFunction(() => document.querySelector("[data-app-video-player] video")?.paused === true);
  const muteButton = videoPlayer.locator("button.media-mute-button");
  await muteButton.click();
  await page.waitForFunction(() => document.querySelector("[data-app-video-player] video")?.muted === true);
  await muteButton.click();
  await page.waitForFunction(() => document.querySelector("[data-app-video-player] video")?.muted === false);
  const mediaIcons = videoPlayer.locator("svg");
  assert.ok(await mediaIcons.count() >= 12);
  for (const icon of await mediaIcons.all()) assert.equal(await icon.getAttribute("viewBox"), "0 0 256 256");
  const settings = videoPlayer.locator("button.media-settings-menu-trigger");
  const settingsGlyph = await settings.locator("svg").innerHTML();
  await settings.click();
  await page.getByRole("menu").waitFor();
  assert.equal(await settings.locator("svg").innerHTML(), settingsGlyph, "video settings stays regular when expanded");
  await page.keyboard.press("Escape");
  if (screenshots) await videoPlayer.screenshot({ path: `${screenshots}/video-player-icons.png` });
  console.log("PASS video: native Phosphor glyphs, playback, pause, mute and settings");
  await page.goto(`${baseURL}/director/index.html`);
  const directorIcons = page.locator(".phosphor-director");
  await directorIcons.first().waitFor();
  assert.ok(await directorIcons.count() >= 20);
  assert.equal(await page.locator(".lucide").count(), 0);
  for (const icon of await directorIcons.all()) assert.equal(await icon.getAttribute("viewBox"), "0 0 256 256");
  const directorControl = name => page.getByRole("button", { name, exact: true });
  const directorPaths = await import(new URL("../public/director/icon-paths.js", import.meta.url));
  async function directorWeight(name, active) {
    const icon = directorControl(name).locator("svg");
    assert.equal(await directorControl(name).getAttribute("aria-pressed"), String(active));
    assert.equal(await icon.innerHTML(), directorPaths.directorIconPaths[name === "移动" ? "Move3d" : "Rotate3d"], `${name} stays regular`);
  }
  await directorWeight("移动", true);
  await directorWeight("旋转", false);
  await directorControl("旋转").click();
  await directorWeight("移动", false);
  await directorWeight("旋转", true);
  if (screenshots) await page.screenshot({ path: `${screenshots}/director-icons.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "对象列表", exact: true }).click();
  if (screenshots) await page.screenshot({ path: `${screenshots}/director-icons-mobile.png` });
  console.log("PASS director: native Phosphor glyphs, toolbar selection, desktop and mobile panels");
  assert.deepEqual(errors, []);
} finally { await browser.close(); await rm(fixtureDirectory, { recursive: true, force: true }); }
