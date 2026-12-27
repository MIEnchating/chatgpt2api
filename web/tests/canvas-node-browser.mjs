import assert from "node:assert/strict";

// Run against the existing Vite server with isolated data and browser storage.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.CANVAS_BROWSER_URL || "http://127.0.0.1:8002";
const screenshotDir = process.env.CANVAS_BROWSER_SCREENSHOTS;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const stamp = "2026-12-01T00:00:00Z";
const output = "可选择复制的文本内容\n保留换行和空格。\n" + "完整的生成结果。\n".repeat(40);
const kinds = process.argv.includes("--text-only") ? ["text"] : ["text", "image", "video", "audio", "panorama", "script", "config"];

async function fixture(kind, fields = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, colorScheme: "dark", permissions: ["clipboard-read", "clipboard-write"] });
  await context.route(url => url.origin === new URL(baseURL).origin && !/^\/(api|auth)\//.test(url.pathname), async route => {
    const response = await route.fetch({ maxRetries: 2 });
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const baseNode = { width: 280, height: 180, scale_x: 1, scale_y: 1, created_at: stamp };
  const target = { ...baseNode, id: "target", type: kind, title: "当前节点", prompt: kind === "text" ? output : "", composer_content: "", x: 440, y: 100, generation_text_model: "text-model", generation_mode: "text", ...fields };
  const session = { id: "session", title: "节点验证", createdAt: stamp, updatedAt: stamp, engine: "native", messages: [], protocolMessages: [], agentState: { phase: "intake", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] } };
  const doc = { id: "node-fixture", version: 1, title: "节点验证", revision: 1, updated_at: stamp, viewport: { zoom: 1, x: 0, y: 0 }, nodes: [{ ...baseNode, id: "reference", type: "text", title: "参考说明", prompt: "沿用当前参考", x: 60, y: 100 }, target], connections: [{ id: "edge", from_node_id: "reference", to_node_id: "target" }], agent_sessions: [session], active_agent_session_id: session.id, agent_panel: { open: false, width: 420, mode: "docked" } };
  const submissions = [];
  await page.route(url => /^\/(api|auth)\//.test(url.pathname), async route => {
    const { pathname } = new URL(route.request().url());
    let body = { items: [], config: {}, preferences: {} };
    if (pathname === "/auth/session") body = { credential_id: "mock-node-fixture", role: "admin", subject_id: "node-fixture", name: "节点验证", menus: [] };
    if (pathname === "/api/model-config") body = { config: { image_models: ["image-model"], text_models: ["text-model"], audio_models: ["audio-model"], video_models: ["video-model"], video_model_contracts: [], image_model_definitions: [] } };
    if (pathname === "/api/canvas") {
      if (route.request().method() === "PUT") Object.assign(doc, route.request().postDataJSON(), { revision: doc.revision + 1 });
      body = { document: doc, projects: [{ id: doc.id, title: doc.title, revision: doc.revision }], active_project_id: doc.id };
    }
    if (route.request().method() === "POST") submissions.push(pathname);
    await route.fulfill({ json: body });
  });
  await page.goto(`${baseURL}/canvas/node-fixture`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-node-id="target"]').waitFor();
  return { context, page, errors, submissions: () => submissions };
}

async function checkActionBar(page, node, kind) {
  const strip = page.locator('[data-toolbar-node-id="target"] [data-canvas-node-quick-actions]');
  await strip.waitFor();
  const box = await node.boundingBox();
  const bar = await strip.boundingBox();
  assert.ok(Math.abs(box.y - bar.y - bar.height - 12) < 1, `${kind} actions stay 12px above the node`);
  assert.ok(Math.abs(bar.x + bar.width / 2 - box.x - box.width / 2) < 1, `${kind} actions stay centered`);
  const centers = await strip.locator("button:visible").evaluateAll(buttons => buttons.map(button => {
    const rect = button.getBoundingClientRect();
    return rect.y + rect.height / 2;
  }));
  assert.ok(centers.length && centers.every(center => Math.abs(center - bar.y - bar.height / 2) < 1), `${kind} actions share a single row: ${centers}`);
  return bar;
}

try {
  for (const kind of kinds) {
    const { context, page, errors, submissions } = await fixture(kind, kind === "script" ? { x: 20, y: 370 } : {});
    try {
      const node = page.locator('[data-node-id="target"]');
      if (kind === "text") {
        const result = node.locator("[data-canvas-text-content]");
        await result.click({ position: { x: 30, y: 10 } });
        await page.locator('[data-canvas-node-editor][data-expanded="false"]').waitFor();
        await page.keyboard.press("Escape");
        const points = await result.evaluate(el => {
          const text = el.firstChild;
          const start = document.createRange();
          start.setStart(text, 0); start.setEnd(text, 1);
          const end = document.createRange();
          end.setStart(text, 8); end.setEnd(text, 9);
          const a = start.getBoundingClientRect(), b = end.getBoundingClientRect();
          return { x1: a.x + 1, y: a.y + a.height / 2, x2: b.right - 1 };
        });
        const before = await node.boundingBox();
        await page.mouse.move(points.x1, points.y); await page.mouse.down();
        await page.mouse.move(points.x2, points.y, { steps: 12 }); await page.mouse.up();
        const selected = await page.evaluate(() => getSelection().toString());
        assert.ok(selected.length >= 5, "Text can be selected by dragging");
        assert.deepEqual(await node.boundingBox(), before, "Selecting text must not drag the node");
        await page.keyboard.press("Control+c");
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), selected);
        await node.getByRole("button", { name: "复制文本", exact: true }).click();
        await page.waitForFunction(expected => navigator.clipboard.readText().then(text => text === expected), output);
        const viewport = node.locator('[data-slot="scroll-area-viewport"]');
        const scrollBefore = await node.boundingBox();
        await viewport.hover();
        await page.mouse.wheel(0, 100);
        await page.waitForFunction(() => document.querySelector('[data-node-id="target"] [data-slot="scroll-area-viewport"]').scrollTop > 0);
        assert.deepEqual(await node.boundingBox(), scrollBefore, "Scrolling text must not zoom or move the canvas");
        const scrollTop = await viewport.evaluate(el => el.scrollTop);
        const thumb = await node.locator('[data-slot="scroll-area-thumb"]').boundingBox();
        await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
        await page.mouse.down();
        await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2 + 40, { steps: 8 });
        await page.mouse.up();
        assert.ok(await viewport.evaluate(el => el.scrollTop) > scrollTop, "Dragging the scrollbar must scroll the text");
        assert.deepEqual(await node.boundingBox(), scrollBefore, "Dragging the scrollbar must not move the node");
        const draggedScrollTop = await viewport.evaluate(el => el.scrollTop);
        await node.locator('[data-slot="scroll-area-thumb"]').hover();
        await page.mouse.wheel(0, 100);
        await page.waitForFunction(previous => document.querySelector('[data-node-id="target"] [data-slot="scroll-area-viewport"]').scrollTop > previous, draggedScrollTop);
        assert.deepEqual(await node.boundingBox(), scrollBefore, "Wheel input over the scrollbar must scroll without zooming");
        await viewport.evaluate(el => { el.scrollTop = 0; });
        await node.getByRole("button", { name: "打开文本节点", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "当前节点", exact: true });
        await dialog.waitFor();
        assert.equal(await dialog.getByLabel("文本节点全文").innerText(), output);
        await dialog.getByRole("button", { name: "复制全文", exact: true }).click();
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), output);
        await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" });
        await node.locator('[data-slot="scroll-area-viewport"]').dblclick({ position: { x: 80, y: 20 } }); await dialog.waitFor();
        await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" });
        const sourceNode = page.locator('[data-node-id="reference"]');
        await sourceNode.hover();
        const sourceHandle = await sourceNode.locator('[data-connection-handle="source"]').boundingBox();
        const targetHandle = await node.locator('[data-connection-handle="target"]').boundingBox();
        await page.mouse.move(sourceHandle.x + sourceHandle.width / 2, sourceHandle.y + sourceHandle.height / 2);
        await page.mouse.down();
        await page.mouse.move(targetHandle.x + targetHandle.width / 2, targetHandle.y + targetHandle.height / 2, { steps: 8 });
        assert.equal(await page.locator('path[stroke-dasharray="5,5"]').count(), 1, "Connection handles remain draggable outside the text");
        await page.mouse.up();
      }
      if (kind === "text") await page.mouse.click(840, 360);
      await node.getByRole("button", { name: /当前节点，双击修改节点名称/ }).click();
      const editor = page.locator('[data-canvas-node-editor][data-expanded="false"]');
      await editor.waitFor();
      const bar = kind === "config" ? null : await checkActionBar(page, node, kind);
      if (kind === "script") {
        const beforeDrag = await node.boundingBox();
        const dragHandle = node.getByRole("button", { name: "拖动节点：当前节点" });
        const grip = await dragHandle.boundingBox();
        await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
        await page.mouse.down();
        await page.mouse.move(grip.x + grip.width / 2 + 72, grip.y + grip.height / 2 + 48, { steps: 8 });
        await page.mouse.up();
        await page.waitForFunction(({ x, y }) => {
          const rect = document.querySelector('[data-node-id="target"]').getBoundingClientRect();
          return Math.abs(rect.x - x - 72) < 1 && Math.abs(rect.y - y - 48) < 1;
        }, { x: beforeDrag.x, y: beforeDrag.y });
        const afterDrag = await node.boundingBox();
        assert.equal(afterDrag.x, beforeDrag.x + 72, "The script node can be dragged from its visible grip");
        assert.equal(afterDrag.y, beforeDrag.y + 48, "Dragging the grip moves the node vertically");
        await page.setViewportSize({ width: 320, height: 740 });
        const narrow = await checkActionBar(page, node, kind);
        assert.equal(narrow.height, bar.height, "Narrow screens must not push script actions up");
        const scroll = page.locator("[data-canvas-node-toolbar] [data-radix-scroll-area-viewport]");
        assert.ok(await scroll.evaluate(el => el.scrollWidth > el.clientWidth));
        await scroll.hover();
        await page.mouse.wheel(0, 100);
        await page.waitForFunction(() => document.querySelector("[data-canvas-node-toolbar] [data-radix-scroll-area-viewport]").scrollLeft > 0);
        assert.deepEqual(await checkActionBar(page, node, kind), narrow, "Scrolling the actions does not move the toolbar");
        await page.setViewportSize({ width: 1440, height: 960 });
      }
      const uploadLabel = { image: "上传图片", video: "上传视频", audio: "上传音频", panorama: "上传全景图" }[kind];
      if (uploadLabel) {
        const actions = page.locator("[data-canvas-node-toolbar]");
        const strip = actions.locator("[data-canvas-node-quick-actions]");
        await editor.getByRole("button", { name: "放大输入框" }).press("Escape");
        await editor.waitFor({ state: "hidden" });
        assert.deepEqual(await strip.boundingBox(), bar, "Closing the input does not move the actions");
        assert.equal(await actions.getByRole("button").count(), 2);
        assert.equal(await strip.innerText(), "");
        await strip.getByRole("button", { name: "节点详情" }).click();
        const details = page.getByRole("dialog", { name: "节点详情" });
        await details.waitFor();
        await page.keyboard.press("Escape");
        await details.waitFor({ state: "hidden" });
        const filePicker = page.waitForEvent("filechooser");
        await strip.getByRole("button", { name: uploadLabel }).click();
        const chooser = await filePicker;
        assert.equal(chooser.isMultiple(), false);
        await chooser.setFiles([]);
        await node.click();
        await editor.waitFor();
      }
      const input = editor.locator('textarea,[contenteditable="true"]').first();
      const measure = () => editor.evaluate(el => {
        const refs = el.querySelector("[data-canvas-reference-cards]");
        const field = el.querySelector('textarea,[contenteditable="true"]');
        const a = refs.getBoundingClientRect(), b = field.getBoundingClientRect(), outer = el.getBoundingClientRect();
        const css = getComputedStyle(field);
        return { top: a.top - outer.top, gap: b.top - a.bottom, paddingTop: css.paddingTop, paddingBottom: css.paddingBottom };
      });
      const metrics = await measure();
      assert.ok(metrics.top >= 5 && metrics.top <= 9, JSON.stringify(metrics));
      assert.equal(metrics.paddingTop, "0px"); assert.equal(metrics.paddingBottom, "0px");
      assert.ok(metrics.gap >= 3 && metrics.gap <= 5, JSON.stringify(metrics));
      if (kind === "script") await editor.locator("[data-canvas-input-toolbar]").getByRole("button", { name: "上传脚本参考图" }).waitFor();
      if (kind !== "script") {
        const optimize = editor.getByRole("button", { name: "优化提示词", exact: true });
        await optimize.waitFor();
        assert.equal(await optimize.innerText(), "");
        assert.equal(await optimize.isDisabled(), true);
        if (kind === "text") {
          const agent = page.getByRole("button", { name: "打开 Agent", exact: true });
          assert.equal(await agent.innerText(), "Agent");
          assert.notEqual(await agent.locator("svg").innerHTML(), await optimize.locator("svg").innerHTML(), "Agent and prompt optimization must use distinct icons");
        }
        const optimizeBounds = await optimize.boundingBox();
        const expandBounds = await editor.getByRole("button", { name: "放大输入框", exact: true }).boundingBox();
        assert.ok(optimizeBounds.x + optimizeBounds.width <= expandBounds.x, "Optimization sits left of fullscreen");
        assert.ok(Math.abs(optimizeBounds.y - expandBounds.y) <= 1, "Header actions share one row");
      }
      await input.fill("A".repeat(1000));
      if (kind !== "script") assert.equal(await editor.getByRole("button", { name: "优化提示词", exact: true }).isDisabled(), false);
      await page.waitForTimeout(100);
      for (const metrics of await editor.locator('[data-slot="scroll-area-viewport"]').evaluateAll(els => els.map(el => ({ width: el.clientWidth, scroll: el.scrollWidth })))) assert.ok(metrics.scroll <= metrics.width + 1, JSON.stringify(metrics));
      await editor.getByRole("button", { name: "放大输入框", exact: true }).click();
      const expanded = page.locator('[data-canvas-node-editor][data-expanded="true"]');
      await expanded.waitFor();
      if (kind !== "script") await expanded.getByRole("button", { name: "优化提示词", exact: true }).waitFor();
      const restore = expanded.getByRole("button", { name: "还原输入框", exact: true });
      const outer = await expanded.boundingBox(), button = await restore.boundingBox();
      assert.ok(outer.x + outer.width - button.x - button.width <= 10, "Restore control at top right");
      assert.ok(button.y - outer.y <= 10, "Restore control at top right");
      const expandedInput = expanded.locator('textarea,[contenteditable="true"]').first();
      const padding = await expandedInput.evaluate(el => [getComputedStyle(el).paddingTop, getComputedStyle(el).paddingBottom]);
      assert.deepEqual(padding, ["0px", "0px"]);
      assert.equal(await expandedInput.evaluate(el => el.value ?? el.textContent), "A".repeat(1000));
      if (screenshotDir && kind === "text") await expanded.screenshot({ path: `${screenshotDir}/node-input-expanded.png` });
      await restore.click(); await editor.waitFor();
      assert.equal(await input.evaluate(el => el.value ?? el.textContent), "A".repeat(1000));
      if (kind === "text") {
        for (const [width, height] of [[520, 740], [844, 390], [1440, 960]]) {
          await page.setViewportSize({ width, height });
          await page.waitForFunction(expected => document.querySelector("[data-canvas-node-overlays]")?.clientWidth === expected, width);
          const placement = await node.evaluate(el => {
            const bounds = selector => document.querySelector(selector)?.getBoundingClientRect();
            const box = bounds("[data-canvas-node-input-anchor]");
            const actions = bounds("[data-canvas-node-toolbar]");
            const node = el.getBoundingClientRect();
            const center = rect => rect.left + rect.width / 2;
            return {
              actionGap: node.top - actions.bottom,
              inputGap: box.top - node.bottom,
              actionOffset: center(actions) - center(node),
              inputOffset: center(box) - center(node),
            };
          });
          assert.ok(Math.abs(placement.actionGap - 12) < 1, `Toolbar stays above the node: ${JSON.stringify(placement)}`);
          assert.ok(Math.abs(placement.inputGap - 12) < 1, `Input stays below the node: ${JSON.stringify(placement)}`);
          assert.ok(Math.abs(placement.actionOffset) < 1 && Math.abs(placement.inputOffset) < 1, `Both controls stay centered on the node: ${JSON.stringify(placement)}`);
          assert.ok(await editor.isVisible(), "Selected node editor stays visible after resizing");
          assert.equal(await input.evaluate(el => el.value ?? el.textContent), "A".repeat(1000));
        }
      }
      if (screenshotDir && kind === "text") {
        await input.fill("请根据上游参考，整理一段清晰的产品说明，保留主要特点。 ");
        await editor.screenshot({ path: `${screenshotDir}/node-input.png` });
        await editor.getByRole("button", { name: "放大输入框", exact: true }).click();
        await expanded.screenshot({ path: `${screenshotDir}/node-input-expanded.png` });
        await expanded.getByRole("button", { name: "还原输入框", exact: true }).click();
      }
      if (kind === "text") {
        await page.keyboard.press("Escape");
        await page.getByRole("button", { name: "打开 Agent", exact: true }).click();
        const panel = page.getByRole("complementary", { name: "Agent 对话面板" });
        await panel.waitFor();
        await node.locator("[data-canvas-text-content]").click({ position: { x: 30, y: 10 } });
        const chip = panel.locator('[data-ref-node-id="target"] [data-slot="attachment"]');
        await chip.waitFor();
        const add = panel.getByRole("button", { name: "添加 Agent 资产", exact: true });
        assert.ok(Math.abs((await chip.boundingBox()).x - (await add.boundingBox()).x) <= 1, "Reference chip aligns with composer controls");
        if (screenshotDir) await panel.locator("[data-agent-composer]").screenshot({ path: `${screenshotDir}/agent-reference-aligned.png` });
      }
      assert.deepEqual(errors, []); assert.deepEqual(submissions().filter(path => /^\/api\/creation-tasks\/(?!events)|^\/api\/canvas\/agent-runs/.test(path)), [], "No generation was submitted");
      console.log(`PASS ${kind}: node selection, input spacing, long text, expand/restore${kind === "text" ? ", wheel scrolling, scrollbar drag, native copy, text preview and Agent alignment" : ""}`);
    } finally { await context.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); }
  }
  if (!process.argv.includes("--text-only")) for (const [kind, fields] of [
    ["group", {}], ["director", {}], ["document", { document_format: "markdown" }],
    ["video", { url: "/fixture.webm" }], ["audio", { url: "/fixture.wav" }],
    ["video", { url: "/fixture.webm", generation_video_model: "local-video-merge", generation_model: "local-video-merge", prompt: "按分镜合并" }],
    ["script", { height: 300, prompt: "云层在山间流动", script_project: { step: 2, confirmed: true, assets: [], shots: [
      { id: "one", seconds: 15, description: "云海", image_prompt: "云", video_prompt: "云海", dialogue: [], asset_ids: [] },
    ] } }],
    ["image", { url: "/presets/stellar-poster.webp" }], ["panorama", { url: "/presets/stellar-poster.webp" }],
  ]) {
    const { context, page, errors } = await fixture(kind, fields);
    try {
      const node = page.locator('[data-node-id="target"]');
      if (kind === "group") {
        await node.locator("[data-canvas-group-node]").waitFor();
        await node.click({ position: { x: 80, y: 60 } });
      } else {
        await node.getByRole("button", { name: /双击修改节点名称/ }).click();
      }
      const bar = await checkActionBar(page, node, kind);
      assert.equal(await node.getAttribute("aria-selected"), "true");
      const actions = page.locator('[data-toolbar-node-id="target"]');
      const editor = page.locator("[data-canvas-node-editor]:visible");
      if (fields.generation_video_model === "local-video-merge") {
        assert.equal(await page.locator("[data-canvas-node-editor]").count(), 0);
        for (const name of ["预览", "下载", "存入我的资产"]) await actions.getByRole("button", { name, exact: true }).waitFor();
        assert.equal(await actions.getByRole("button", { name: "截取视频" }).count(), 0);
        await actions.getByRole("button", { name: "更多节点操作" }).click();
        await page.getByRole("menuitem", { name: "截取视频" }).waitFor();
        assert.equal(await page.getByRole("menuitem", { name: "替换视频" }).count(), 0);
        await page.keyboard.press("Escape");
      } else if (kind === "video") {
        await editor.waitFor();
        await actions.getByRole("button", { name: "截取视频" }).waitFor();
      } else if (kind === "script") {
        const edit = actions.getByRole("button", { name: "编辑故事" });
        await edit.waitFor();
        assert.equal(await editor.count(), 0);
        await edit.click();
        assert.equal(await editor.getByRole("textbox", { name: "故事描述" }).inputValue(), fields.prompt);
        await actions.getByRole("button", { name: "收起故事" }).click();
        await editor.waitFor({ state: "hidden" });
      }
      await page.setViewportSize({ width: 320, height: 740 });
      assert.equal((await checkActionBar(page, node, kind)).height, bar.height);
      assert.deepEqual(errors, []);
      console.log(`PASS ${kind}: selected node actions keep their position and height`);
    } finally { await context.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); }
  }
} finally { await browser.close(); }
