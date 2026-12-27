import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"] });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error.message); });
  await page.route("**/__creation", route => route.fulfill({ contentType:"text/html", body:'<link rel="stylesheet" href="/src/app/globals.css"><div id="root"></div>' }));
  await page.route("**/api/**", route => route.fulfill({json:{}}));
  await page.goto((process.env.CANVAS_BENCHMARK_URL || "http://127.0.0.1:8002") + "/__creation");
  await page.evaluate(async () => {
    const runtime = (await import("/@react-refresh")).default;
    runtime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => value => value;
    window.__vite_plugin_react_preamble_installed__ = true;
    const React = (await import("/node_modules/.vite/deps/react.js")).default;
    const { createRoot } = (await import("/node_modules/.vite/deps/react-dom_client.js")).default;
    const { TooltipProvider } = await import("/src/components/ui/tooltip.tsx");
    const { CanvasAgentPromptChipInput } = await import("/src/app/canvas/canvas-agent-prompt-chip-input.tsx");
    const { CanvasConfigComposer } = await import("/src/app/canvas/canvas-config-composer.tsx");
    const { CanvasNodeGenerationError } = await import("/src/app/canvas/canvas-node-generation-error.tsx");
    const { ImageSettingsPanel } = await import("/src/components/generation/image-settings-panel.tsx");
    const { getImageSizeSelectionFromSize } = await import("/src/lib/image-options.ts");
    const e = React.createElement;
    function Size({model}) {
      const [value, set] = React.useState({...getImageSizeSelectionFromSize("auto"),count:1,quality:"",snapToMultiple16:true});
      return e("section",{id:model,style:{width:380}}, e(ImageSettingsPanel,{model,value,onChange:patch=>set(current=>({...current,...patch}))}));
    }
    const refs = [{id:"n", nodeID:"n", kind:"text", type:"text", label:"文本1", title:"测试", text:"测试", active:true}];
    const files = [{id:"a", type:"text", title:"附件"}];
    function App() {
      const [value, onChange] = React.useState("参考 @文本1");
      const [prompt, onComposerChange] = React.useState("参考 @[node:n]");
      const [attachments, update] = React.useState(files);
      const [caption,setCaption] = React.useState("");
      return e(TooltipProvider, null,
        e(Size,{model:"gemini-nano-banana-3"}), e(Size,{model:"gpt-image-2"}),
        e(CanvasNodeGenerationError, {node:{type:"image",task_id:"job-1",generation_error:"timeout private"},onRetry(){throw Error("unexpected retry");}}),
        e("div",{id:"agent","data-value":value},e(CanvasAgentPromptChipInput,{value,onChange,references:refs})),
        e("div",{id:"config","data-value":prompt},e(CanvasConfigComposer,{node:{prompt},inputs:refs,referenceCandidates:refs,onComposerChange})),
        e("div",{id:"files","data-value":attachments.length},e(CanvasAgentPromptChipInput,{value:caption,references:[],onChange:setCaption,attachments,onRemoveAttachments:()=>{update([]);return ()=>update(files);}})),
      );
    }
    createRoot(document.getElementById("root")).render(e(App));
  });
  for (const [id, selector] of [["agent","[data-ref-label]"],["config","[data-reference-node-id]"],["files","[data-attachment-id]"]]) {
    const chip = page.locator("#" + id + " " + selector);
    await chip.waitFor();
    const offset = await chip.evaluate(node => {
      const text = node.nextSibling ?? node.previousSibling;
      const range = document.createRange();
      range.setStart(text, text.length);
      range.collapse(true);
      const caret = range.getBoundingClientRect();
      const media = node.getBoundingClientRect();
      return caret.top + caret.height / 2 - (media.top + media.height / 2);
    });
    assert.ok(Math.abs(offset) <= 0.5, `${id} caret is off center by ${offset}px`);
    const value = () => page.locator("#" + id).getAttribute("data-value");
    const initial = await value();
    for (const key of ["Backspace","Delete"]) {
      await chip.evaluate((node,key) => {
        node.closest("[contenteditable=true]").focus();
        const range = document.createRange();
        range.selectNode(node);
        range.collapse(key === "Delete");
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      },key);
      await page.keyboard.press(key);
      await chip.waitFor({state:"detached"});
      assert.notEqual(await value(), initial);
      await page.keyboard.press("Control+z");
      await chip.waitFor({state:"attached"});
      assert.equal(await value(), initial);
      await page.keyboard.press("Control+Shift+z");
      await chip.waitFor({state:"detached"});
      await page.keyboard.press("Control+z");
      await chip.waitFor({state:"attached"});
    }
    if (id === "files" || id === "config") {
      await chip.getByRole("button",{name:/移除附件/}).click();
      await chip.waitFor({state:"detached"});
      await page.keyboard.press("Control+z");
      await chip.waitFor({state:"attached"});
      assert.equal(await value(),initial);
    }
    console.log(id,"undo/redo OK");
  }
  const editor = page.locator("#agent [contenteditable=true]");
  await editor.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  await page.keyboard.press("Backspace");
  assert.equal(await editor.locator("[data-ref-label]").count(),1);
  assert.equal(await page.locator("#agent").getAttribute("data-value"),"参考 @文本1");
  await page.getByRole("button",{name:"复制脱敏报错信息"}).click();
  await page.locator("[data-copied=true]").waitFor();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()), "任务 ID job-1\n错误摘要 任务超时");
  console.log("clipboard OK");
  const native = page.locator("#gemini-nano-banana-3");
  const fixed = page.locator("#gpt-image-2");
  await native.getByText("4K",{exact:true}).click();
  assert.equal(await native.locator("output").first().textContent(), "4K · 自动");
  await native.getByLabel("图片画幅比例").click();
  await page.getByRole("option",{name:"16:9",exact:true}).click();
  assert.equal(await native.locator("output").first().textContent(), "4K · 16:9");
  await native.getByLabel("图片画幅比例").click();
  await page.getByRole("option",{name:"自动",exact:true}).click();
  assert.equal(await native.locator("output").first().textContent(), "4K · 自动");
  await fixed.getByText("2K",{exact:true}).click();
  assert.equal(await fixed.locator("output").first().textContent(), "2K · 1:1 · 2048×2048");
  console.log("size controls OK");
  const studio = await browser.newPage({viewport:{width:1320,height:920}});
  studio.on("pageerror",error=>errors.push(error.message));
  const writes = [];
  const stamp = "2026-01-01T12:00:00Z";
  const turn = {id:"test-turn",mode:"generate",model:"gpt-image-2.6-sunburst",prompt:"画一个杯子",referenceImages:[],count:3,
    size:"2048x1152",sizeSelection:{mode:"ratio",aspectRatio:"16:9",resolution:"2k"},quality:"high",outputFormat:"webp",
    images:[{id:"failed",status:"error",taskId:"task-1",error:"timeout private"}],status:"error",createdAt:stamp};
  const contract = JSON.parse(readFileSync(new URL("../../internal/protocol/video_model_contracts.json",import.meta.url))).contracts[0];
  contract.models = ["sample-video"];
  contract.model_profiles = [];
  contract.capability.audio_control = "toggle";
  const videoTurn = {...turn,id:"video",prompt:"杯子旋转",model:"previous-video",mode:"video",size:"9:16",count:2,videoGenerateAudio:true,
    videoWatermark:true,videoSeconds:8,videoResolution:"768p",images:[{id:"video-error",mediaType:"video",status:"error",error:"timeout"}]};
  const conversation = {id:"history",title:"历史任务",revision:1,createdAt:stamp,updatedAt:stamp,composerMode:"image",turns:[turn,videoTurn]};
  const history = {items:[conversation],has_more:false,generation:"1"};
  await studio.route("**/*",route=>{
    const {pathname,origin} = new URL(route.request().url());
    if (origin!==new URL(page.url()).origin) return route.abort();
    if (!/^\/(api|auth)\//.test(pathname)) return route.continue();
    if (route.request().method()!=="GET") writes.push(pathname);
    let json={items:[],config:{},preferences:{}};
    if (pathname==="/auth/session") json={credential_id:"studio",role:"admin",subject_id:"studio",name:"测试",menus:[]};
    if (pathname==="/api/model-config") json={config:{image_models:["gpt-image-2",turn.model],text_models:[],video_models:contract.models,audio_models:[],video_model_contracts:[contract]}};
    if (pathname==="/api/profile/image-generation-preferences") json={preferences:{workbench:{image_model:"gpt-image-2",image_count:1}}};
    if (pathname==="/api/profile/image-conversations/window") json={first_page:history,active_page:{...history,items:[]}};
    if (pathname==="/api/profile/image-conversations") json=history;
    if (pathname==="/api/profile/image-conversations/history") json={item:conversation,generation:"1"};
    return route.fulfill({json});
  });
  await studio.goto(new URL("/studio",page.url()).href);
  await studio.getByRole("button",{name:"复用提示词",exact:true}).first().click({timeout:15000});
  assert.equal(await studio.locator("[data-creation-composer] textarea:visible").first().inputValue(),turn.prompt);
  assert.ok(await studio.locator("[data-creation-composer]").getByText("gpt-image-2",{exact:true}).count());
  await studio.getByRole("button",{name:"打开图像设置"}).click();
  await studio.getByText("2K · 16:9 · 2048×1152",{exact:true}).waitFor({timeout:5000});
  assert.match(await studio.getByRole("button",{name:"输出设置",exact:true}).innerText(), /3 张 · WEBP/);
  await studio.getByRole("button",{name:"输出设置",exact:true}).click();
  assert.equal(await studio.getByLabel("生成数量",{exact:true}).inputValue({timeout:3000}),"3");
  if (process.env.CANVAS_RESULTS_SCREENSHOTS) await studio.screenshot({path:process.env.CANVAS_RESULTS_SCREENSHOTS+"/canvas-reuse-image.png"});
  await studio.waitForTimeout(650);
  assert.deepEqual(writes.filter(path=>path.includes("preferences")||path.includes("creation-tasks")),[]);
  await studio.keyboard.press("Escape");
  await studio.getByRole("button",{name:"复用提示词",exact:true}).last().click({timeout:4000});
  assert.equal(await studio.locator("[data-creation-composer] textarea:visible").first().inputValue(),videoTurn.prompt);
  await studio.getByRole("button",{name:"打开视频设置"}).click({timeout:4000});
  assert.equal(await studio.getByLabel("视频任务数",{exact:true}).inputValue({timeout:3000}),"2");
  await studio.getByText("8 秒",{exact:true}).first().waitFor({timeout:3000});
  for (const name of ["同步生成声音","添加水印"]) assert.equal(await studio.getByRole("switch",{name}).getAttribute("aria-checked",{timeout:3000}),"true");
  await studio.waitForTimeout(650);
  assert.deepEqual(writes.filter(path=>path.includes("preferences")||path.includes("creation-tasks")),[]);
  if (process.env.CANVAS_RESULTS_SCREENSHOTS) await studio.screenshot({path:process.env.CANVAS_RESULTS_SCREENSHOTS+"/canvas-reuse-video.png"});
  console.log("studio image and video reuse OK");
  await studio.close();
  const library = await browser.newPage();
  const longTitle = "产品宣传片 · " + "LongProjectName".repeat(8) + " · 完整版";
  library.on("pageerror",error=>errors.push(error.message));
  await library.route(url=>/^\/(api|auth)\//.test(url.pathname), route=>{
    const {pathname} = new URL(route.request().url());
    if (pathname === "/auth/session") return route.fulfill({json:{credential_id:"fixture",role:"admin",subject_id:"grid",name:"画布测试",menus:[]}});
    if (pathname === "/api/canvas") return route.fulfill({json:{projects:Array.from({length:18},(_,i)=>({id:"canvas-"+i,title:i===0 ? longTitle : "产品宣传片 · 分镜设计 "+(i+1),node_count:8,revision:1,updated_at:"2026-01-01T12:00:00Z"}))}});
    return route.fulfill({json:{items:[],preferences:{},config:{}}});
  });
  await library.goto(new URL("/canvas",page.url()).href);
  const grid = library.locator("[data-canvas-project-grid]");
  await grid.waitFor({timeout:20000});
  let previous = 0;
  for (const width of [390,1280,2560]) {
    await library.setViewportSize({width,height:900});
    const columns = await grid.evaluate(el=>{
      if (el.scrollWidth > el.clientWidth || Array.from(el.children).some(card=>card.scrollWidth > card.clientWidth)) throw Error("horizontal overflow");
      const heights = new Set(Array.from(el.children, card => card.offsetHeight));
      if (heights.size !== 1) throw Error(`Uneven canvas card heights: ${[...heights].join(", ")}`);
      return new Set(Array.from(el.children,card=>card.offsetLeft)).size;
    });
    console.log(width,columns,"columns");
    assert.ok(columns>previous);
    if (width===390) assert.equal(columns,1);
    if (width===2560) assert.ok(columns>4);
    previous=columns;
    if (process.env.CANVAS_RESULTS_SCREENSHOTS) await library.screenshot({path:process.env.CANVAS_RESULTS_SCREENSHOTS+"/canvas-grid-"+width+".png"});
  }
  await library.setViewportSize({width:320,height:800});
  await library.getByRole("searchbox",{name:"搜索画布名称"}).fill("完整版");
  const project = grid.locator("[data-item-surface]");
  await project.getByRole("checkbox").check();
  for (const view of ["列表视图", "卡片视图"]) {
    await library.getByRole("button",{name:view}).click();
    assert.equal(await project.count(),1);
    assert.ok(await project.getByRole("checkbox").isChecked());
    assert.ok(await library.getByRole("button",{name:"新建画布"}).isVisible());
    assert.ok(!await library.getByRole("button",{name:"导入画布"}).isVisible());
    const title = project.getByText(longTitle,{exact:true});
    assert.ok(await title.evaluate(el => {
      const card = el.closest("[data-item-surface]");
      const rect = el.getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
        rect.height > parseFloat(getComputedStyle(el).lineHeight) &&
        rect.left >= bounds.left && rect.right <= bounds.right && rect.bottom <= bounds.bottom;
    }),view+" clips the full title");
  }
  await library.getByRole("button",{name:"取消选择"}).click();
  await project.getByRole("button",{name:/更多操作/}).click();
  for (const name of ["重命名画布","复制画布","导出画布","删除画布"]) {
    await library.getByRole("menuitem",{name}).waitFor();
  }
  await library.getByRole("menuitem",{name:"重命名画布"}).click();
  const dialog = library.getByRole("dialog",{name:"重命名画布"});
  assert.equal(await dialog.getByRole("textbox").inputValue(),longTitle);
  await dialog.getByRole("button",{name:"取消"}).click();
  await project.click({position:{x:16,y:16}});
  await library.waitForURL("**/canvas/0");
  console.log("canvas library titles, selection and project actions OK");
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
