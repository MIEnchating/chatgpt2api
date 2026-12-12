import assert from "node:assert/strict";

// Run against the existing Vite server with isolated data and browser storage.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.CANVAS_BROWSER_URL || "http://127.0.0.1:8002";
const screenshotDir = process.env.CANVAS_BROWSER_SCREENSHOTS;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const stamp = "2026-12-01T00:00:00Z";
const output = "可选择复制的文本内容\n保留换行和空格。\n" + "完整的生成结果。\n".repeat(40);
const kinds = process.argv.includes("--text-only") ? ["text"] : ["text", "image", "video", "audio", "panorama", "script", "config"];

async function fixture(kind) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, colorScheme: "dark", permissions: ["clipboard-read", "clipboard-write"] });
  await context.route(url => url.origin === new URL(baseURL).origin && !/^\/(api|auth)\//.test(url.pathname), async route => {
    const response = await route.fetch({ maxRetries: 2 });
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const baseNode = { width: 280, height: 180, scale_x: 1, scale_y: 1, created_at: stamp };
  const target = { ...baseNode, id: "target", type: kind, title: "当前节点", prompt: kind === "text" ? output : "", composer_content: "", x: 440, y: 100, generation_text_model: "text-model", generation_mode: "text" };
  const session = { id: "session", title: "节点验证", createdAt: stamp, updatedAt: stamp, engine: "native", messages: [], protocolMessages: [], agentState: { phase: "intake", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] } };
  const doc = { id: "node-fixture", version: 1, title: "节点验证", revision: 1, updated_at: stamp, viewport: { zoom: 1, x: 0, y: 0 }, nodes: [{ ...baseNode, id: "reference", type: "text", title: "参考说明", prompt: "沿用当前参考", x: 60, y: 100 }, target], connections: [{ id: "edge", from_node_id: "reference", to_node_id: "target" }], agent_sessions: [session], active_agent_session_id: session.id, agent_panel: { open: false, width: 420, mode: "docked" } };
  const submissions = [];
  await page.route(url => /^\/(api|auth)\//.test(url.pathname), async route => {
    const { pathname } = new URL(route.request().url());
    let body = { items: [], config: {}, preferences: {} };
    if (pathname === "/auth/session") body = { credential_id: "mock-node-fixture", role: "admin", subject_id: "node-fixture", name: "节点验证", menus: [] };
    if (pathname === "/api/model-config") body = { config: { image_models: ["image-model"], text_models: ["text-model"], audio_models: ["audio-model"], video_models: ["video-model"], video_model_contracts: [], image_model_definitions: [] } };
    if (pathname === "/api/canvas") body = { document: doc, projects: [{ id: doc.id, title: doc.title, revision: doc.revision }], active_project_id: doc.id };
    if (route.request().method() === "POST") submissions.push(pathname);
    await route.fulfill({ json: body });
  });
  await page.goto(`${baseURL}/canvas/node-fixture`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-node-id="target"]').waitFor();
  return { context, page, errors, submissions: () => submissions };
}

try {
  for (const kind of kinds) {
    const { context, page, errors, submissions } = await fixture(kind);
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
      await node.getByRole("button", { name: /当前节点，双击修改节点名称/ }).click();
      const editor = page.locator('[data-canvas-node-editor][data-expanded="false"]');
      await editor.waitFor();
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
      if (kind !== "script") assert.ok(metrics.gap >= 3 && metrics.gap <= 5, JSON.stringify(metrics));
      if (kind !== "script") {
        const optimize = editor.getByRole("button", { name: "优化提示词", exact: true });
        await optimize.waitFor();
        assert.equal(await optimize.innerText(), "");
        assert.equal(await optimize.isDisabled(), true);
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
          await page.waitForFunction(() => {
            const bounds = selector => document.querySelector(selector)?.getBoundingClientRect();
            const box = bounds("[data-canvas-node-input-anchor]");
            const actions = bounds("[data-canvas-node-toolbar]");
            const dock = bounds("[data-canvas-controls]");
            return box?.width && actions?.width && dock && box.left >= 0 && box.right <= innerWidth
              && box.top >= 0 && box.bottom <= dock.top && actions.top >= 0 && actions.bottom <= dock.top
              && (actions.bottom <= box.top || actions.top >= box.bottom);
          });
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
        await node.getByRole("button", { name: /当前节点，双击修改节点名称/ }).click();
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
  const { context, page, errors } = await fixture("group");
  try {
    const group = page.locator('[data-node-id="target"]');
    await group.locator("[data-canvas-group-node]").waitFor();
    await group.click({ position: { x: 80, y: 60 } });
    assert.equal(await group.getAttribute("aria-selected"), "true");
    assert.deepEqual(errors, []);
    console.log("PASS group: independent group surface and selection");
  } finally { await context.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); }
} finally { await browser.close(); }
