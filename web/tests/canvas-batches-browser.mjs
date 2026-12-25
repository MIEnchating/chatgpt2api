import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const baseURL = process.env.CANVAS_BROWSER_URL || "http://127.0.0.1:8002";
const model = "gpt-image-2.6-flare";
const source = {
  id: "poster", type: "image", title: "系列海报", prompt: "春季海报设计", x: 240, y: 220, width: 260, height: 340,
  scale_x: 1, scale_y: 1, generation_model: model, generation_size: "3:4", generation_count: 3,
};
let doc = {
  id: "canvas-batch-fixture", version: 1, revision: 1, title: "系列海报", nodes: [source], connections: [],
  viewport: { zoom: 0.85, x: 0, y: 0 }, agent_panel: { open: false, width: 420, mode: "docked" }, agent_sessions: [],
};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, colorScheme: "dark" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(30000);
  const files = ["stellar-poster", "editorial-fashion", "qinghua-museum-infographic"];
  let task;
  let libraryRequests = 0;
  const other = { ...doc, id: "canvas-another", title: "第二个项目", nodes: [
    { ...source, id: "other-text", type: "text", title: "新画布文案", prompt: "海边日出", task_id: "write", generation_status: "success" },
  ] };
  await page.route(url => /^\/(api|auth)\//.test(url.pathname), async route => {
    const req = route.request(), { pathname } = new URL(req.url());
    let json = { items: [], config: {}, preferences: {}, data: [] };
    if (pathname === "/api/images") libraryRequests++;
    if (pathname === "/api/profile/assets") json = { items: [
      { id: "brief", kind: "text", title: "海报简报", content: "项目需求", owned: true },
      { id: "sample", kind: "image", title: "参考海报", url: "/presets/stellar-poster.webp", owned: true },
    ] };
    if (pathname === "/auth/session") json = { credential_id: "batch", role: "admin", subject_id: "batch", name: "多图验证", menus: [] };
    if (pathname === "/api/model-config") json = { config: { image_models: [model], text_models: [], video_models: [], audio_models: [], image_model_definitions: [], video_model_contracts: [] } };
    if (pathname === "/api/profile/image-generation-preferences") json = { preferences: { default_image_model: model, default_image_relay_token_names: ["test"], stream: false } };
    if (pathname === "/api/profile/upstream-models") json = { data: [{ id: model }] };
    if (pathname === "/api/canvas") {
      if (req.method() === "PUT") doc = { ...req.postDataJSON(), revision: doc.revision + 1 };
      if (req.method() === "POST" && req.postDataJSON().project_id === other.id) doc = other;
      json = { document: doc, projects: [doc, other].filter((project, i) => !i || project.id !== doc.id)
        .map(({ id, title, revision, nodes }) => ({ id, title, revision, node_count: nodes.length })), active_project_id: doc.id };
    }
    if (pathname === "/api/creation-tasks/image-generations") {
      const input = req.postDataJSON();
      assert.equal(input.n, 3);
      task = { id: input.client_task_id, status: "success", mode: "generation", output_statuses: files.map(() => "success"),
        data: files.map(file => ({ url: `/presets/${file}.webp`, storageKey: `server:${file}`, width: 768, height: 1024 })) };
      json = task;
    }
    if (pathname === "/api/creation-tasks/events") return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "snapshot", items: task ? [task] : [], deleted_ids: [] })}\n\n` });
    await route.fulfill({ json });
  });
  await page.goto(`${baseURL}/canvas/batch-fixture`);
  const root = page.locator('[data-node-id="poster"]');
  const cards = page.locator("[data-canvas-node]");
  const images = root.locator("[data-canvas-batch-image]:not([inert])");
  const toggle = root.locator("button[aria-expanded]");
  const stack = root.locator("[data-canvas-batch-stack]");
  const waitForSpread = () => page.waitForFunction(() => {
    const outputs = [...document.querySelectorAll('[data-canvas-batch-image]')];
    return outputs.length === 2 && outputs.every(card => !card.inert && getComputedStyle(card).opacity === "1");
  });
  await root.click();
  await page.getByRole("button", { name: "开始生成", exact: true }).click();
  await root.locator("img").waitFor();
  await toggle.waitFor();
  assert.equal(await cards.count(), 1);
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await stack.locator('[data-slot="card"]').count(), 2);
  const stackOverhang = () => stack.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished));
    const cover = el.getBoundingClientRect();
    return Array.from(el.children, card => (card.getBoundingClientRect().right - cover.right) / cover.width);
  });
  await page.mouse.move(1000, 380);
  const compact = await stackOverhang();
  assert.ok(compact.every(offset => offset > 0 && offset < 0.1), "Folded cards peek out slightly");
  const cover = await root.boundingBox();
  await root.hover();
  const hovered = await stackOverhang();
  assert.ok(hovered.every((offset, index) => offset > compact[index]), "Hover fans out both cards");
  assert.deepEqual(await root.boundingBox(), cover);
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await cards.count(), 1);
  await page.mouse.move(1000, 380);
  assert.deepEqual(await stackOverhang(), compact, "Leaving the cover restores the compact stack");
  const opening = await toggle.evaluate(async button => {
    button.click();
    await new Promise(requestAnimationFrame);
    const output = document.querySelector('[data-canvas-batch-image]');
    return output && Number(getComputedStyle(output).opacity) < 1;
  });
  assert.ok(opening, "the other images animate out from the cover");
  assert.equal(await stack.count(), 0);
  await waitForSpread();
  await page.waitForFunction(() => [...document.querySelectorAll("[data-canvas-node] img")].filter(img => img.naturalWidth).length === 3);
  assert.equal(await images.count(), 2);
  assert.equal(await page.locator("[data-connection-id]").count(), 0);
  assert.equal(await cards.count(), 1, "Expanded results belong to a single canvas node");
  assert.equal(await root.locator("[data-canvas-node-title]").count(), 1);
  assert.equal(await root.locator("[data-connection-handle]").count(), 2);
  assert.equal(await images.locator("[data-resize-handle]").count(), 0);
  const before = await toggle.boundingBox();
  for (let i = 0; i < 4; i++) {
    await toggle.dblclick();
    assert.equal(await images.count(), 2);
  }
  await waitForSpread();
  assert.equal(await stack.count(), 0);
  assert.deepEqual(await toggle.boundingBox(), before);
  await images.first().hover();
  if (process.env.CANVAS_REVIEW_SCREENSHOTS) {
    await page.locator("[data-sonner-toast]").waitFor({ state: "hidden" });
    await page.screenshot({ path: `${process.env.CANVAS_REVIEW_SCREENSHOTS}/canvas-multi-expanded.png` });
  }
  const second = await images.first().boundingBox();
  assert.ok(Math.abs(second.y - cover.y) < 1 && Math.abs(second.x - cover.x - cover.width - 18 * doc.viewport.zoom) < 1);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width / 2 + 48, second.y + second.height / 2 + 12, { steps: 6 });
  await page.mouse.up();
  const moved = await root.boundingBox();
  assert.ok(moved.x > cover.x + 30);
  assert.ok(Math.abs((await images.first().boundingBox()).x - second.x - moved.x + cover.x) < 1);
  assert.equal(await root.getAttribute("aria-selected"), "true");
  await images.first().hover();
  const download = page.waitForEvent("download");
  await images.first().getByRole("button", { name: "下载" }).click();
  assert.ok((await download).suggestedFilename());
  await images.first().getByRole("button", { name: "创建副本" }).click();
  const copy = page.locator('[data-canvas-node][aria-selected="true"]:not([data-node-id="poster"])');
  await copy.waitFor();
  assert.equal(await copy.locator('[data-canvas-batch-image]').count(), 0);
  assert.equal(await copy.locator('img[src*="editorial-fashion"]').count(), 1);
  assert.equal(await cards.count(), 2);
  assert.equal(await page.locator("[data-connection-id]").count(), 0);
  await page.locator("[data-canvas-export-root]").focus();
  await page.keyboard.press("Control+z");
  await copy.waitFor({ state: "detached" });
  assert.equal(await cards.count(), 1);
  for (const file of ["editorial-fashion", "stellar-poster", "editorial-fashion"]) {
    await images.first().hover();
    await images.first().getByRole("button", { name: "设为主图" }).click();
    await root.locator(`img[src*="${file}"]:not([data-canvas-batch-image] img)`).waitFor();
    assert.equal(await root.locator("[data-canvas-batch-image]").count(), 2, "Switching the cover never duplicates a result");
  }
  const saved = page.waitForResponse(response => response.url().endsWith("/api/canvas") && response.request().method() === "PUT" && response.request().postDataJSON().nodes[0].batch_expanded === false);
  const closing = await toggle.evaluate(async button => {
    button.click();
    await new Promise(requestAnimationFrame);
    return document.querySelectorAll('[data-canvas-batch-image][inert]').length;
  });
  assert.equal(closing, 2, "returning images are inert during the exit animation");
  assert.equal(await cards.count(), 1);
  await stack.waitFor();
  await page.locator('[data-canvas-batch-image][inert]').first().waitFor({ state: "detached" });
  await saved;
  assert.equal(doc.nodes.length, 4);
  assert.deepEqual(doc.connections, []);
  assert.equal(doc.viewport.zoom, 0.85);
  if (process.env.CANVAS_REVIEW_SCREENSHOTS) await page.screenshot({ path: `${process.env.CANVAS_REVIEW_SCREENSHOTS}/canvas-multi-folded.png` });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await root.locator('img[src*="editorial-fashion"]').first().waitFor();
  assert.equal(await cards.count(), 1);
  await toggle.press("Enter");
  assert.equal(await images.count(), 2);
  assert.equal(await stack.count(), 0);
  await toggle.press("Enter");
  assert.equal(await page.locator('[data-canvas-node-type="image"]').count(), 1, "reduced motion skips the exit");
  assert.equal(await stack.count(), 1);
  const toolbar = page.locator("[data-canvas-toolbar]");
  const history = toolbar.getByRole("button", { name: "生成历史" });
  await history.click();
  const panel = page.getByRole("tabpanel", { name: "生成历史" });
  const results = panel.getByRole("button", { name: /^插入资产/ });
  await results.first().waitFor();
  assert.equal(await results.count(), 3, "History includes each output but not the batch cover");
  assert.equal(libraryRequests, 0, "Opening this project's history never requests account-wide assets");
  const sidebar = page.getByRole("complementary", { name: "画布资源侧栏" });
  const nodeCount = sidebar.getByText("共 1 节点", { exact: true });
  assert.equal(await nodeCount.count(), 0, "The history tab does not report unrelated canvas totals");
  await page.locator('[data-canvas-panel-tab="canvas"]').click();
  await nodeCount.waitFor();
  const preview = page.locator('[data-slot="hover-card-content"]');
  await sidebar.getByText(source.prompt, { exact: true }).hover();
  await preview.locator('img[src*="editorial-fashion"]').waitFor();
  assert.equal(await preview.getByText(source.prompt, { exact: true }).count(), 1, "The generated title and identical prompt share one caption");
  assert.match(await preview.innerText(), /3 张/);
  assert.equal(await toggle.getAttribute("aria-expanded"), "false", "Previewing a group keeps it folded");
  const nodeSearch = sidebar.getByLabel("搜索节点标题或内容");
  await nodeSearch.hover();
  await preview.waitFor({ state: "hidden" });
  await nodeSearch.fill("无匹配");
  await sidebar.getByText("0 个结果", { exact: true }).waitFor();
  await nodeSearch.press("Escape");
  await nodeCount.waitFor();
  await sidebar.getByRole("button", { name: "缩略图视图" }).click();
  await sidebar.getByRole("button", { name: "选择", exact: true }).click();
  await sidebar.getByRole("button", { name: "全选可下载项" }).click();
  await sidebar.getByRole("button", { name: "导出 ZIP (1)" }).waitFor();
  await sidebar.getByRole("button", { name: "取消", exact: true }).click();
  await page.locator('[data-canvas-panel-tab="assets"]').click();
  await panel.getByRole("button", { name: "列表视图" }).click();
  assert.equal(await results.count(), 3);
  const switchSource = async name => {
    await panel.getByLabel("资产来源").click();
    await page.getByRole("option", { name }).click();
  };
  await switchSource("我的资产");
  await panel.getByRole("button", { name: "插入资产：海报简报" }).waitFor();
  await panel.getByRole("button", { name: "缩略图视图" }).click();
  await panel.getByLabel("资产类型").click();
  await page.getByRole("option", { name: "图片" }).click();
  await panel.getByRole("button", { name: "插入资产：参考海报" }).waitFor();
  assert.equal(await results.count(), 1);
  await switchSource(/当前画布/);
  const search = panel.getByLabel("搜索生成历史");
  await search.fill("不存在的结果");
  await panel.getByText("没有匹配的结果").waitFor();
  await search.fill("");
  await results.first().waitFor();
  if (process.env.CANVAS_REVIEW_SCREENSHOTS) await page.screenshot({ path: `${process.env.CANVAS_REVIEW_SCREENSHOTS}/canvas-project-history.png` });
  await results.first().click();
  assert.equal(await cards.count(), 2);
  assert.equal(await results.count(), 3, "Reinserting a result does not create another generation");
  await sidebar.getByRole("button", { name: "收起侧栏" }).click();
  await sidebar.waitFor({ state: "hidden" });
  for (const [label, type] of [["文本", "text"], ["图片", "image"], ["视频", "video"], ["音频", "audio"]]) {
    await toolbar.getByRole("button", { name: `添加${label}节点` }).click();
    await page.locator(`[data-canvas-node-type="${type}"][aria-selected="true"]`).waitFor();
  }
  assert.equal(await cards.count(), 6);
  const viewControls = page.locator("[data-canvas-view-controls]");
  const dock = page.locator("[data-canvas-workspace-dock]");
  const management = viewControls.getByRole("button", { name: "资产管理" });
  for (const width of [320, 390, 560, 1152, 1260, 1296, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.waitForFunction(() => {
      const dock = document.querySelector("[data-canvas-workspace-dock]").getBoundingClientRect();
      const view = document.querySelector("[data-canvas-view-controls]").getBoundingClientRect();
      return dock.left >= 0 && dock.right <= innerWidth && (view.bottom <= dock.top || view.right <= dock.left);
    });
    const fits = await toolbar.evaluate(el => Array.from(el.querySelectorAll("button")).every(button => {
      const rect = button.getBoundingClientRect();
      return rect.width && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
    }));
    assert.ok(fits, `All dock controls fit at ${width}px`);
    if (width === 1152 || width === 1440) {
      const viewBox = await viewControls.boundingBox();
      const dockBox = await dock.boundingBox();
      assert.equal(viewBox.y, dockBox.y, "View controls share the bottom row with the centered dock");
      await management.click();
      await sidebar.waitFor();
      await sidebar.evaluate(el => Promise.all(el.parentElement.getAnimations().map(animation => animation.finished)));
      const panelBox = await sidebar.boundingBox();
      assert.ok(panelBox.y + panelBox.height <= viewBox.y, "The sidebar stops above the view controls");
      assert.deepEqual(await viewControls.boundingBox(), viewBox);
      assert.deepEqual(await dock.boundingBox(), dockBox);
      const centered = await viewControls.locator('[data-slot="separator"]').evaluate(el => {
        const line = el.getBoundingClientRect(), row = el.parentElement.getBoundingClientRect();
        return Math.abs(line.top + line.height / 2 - row.top - row.height / 2) < 1;
      });
      assert.ok(centered, "Zoom divider stays vertically centered");
      await management.click();
      await sidebar.waitFor({ state: "hidden" });
      assert.deepEqual(await viewControls.boundingBox(), viewBox);
    }
    if (process.env.CANVAS_REVIEW_SCREENSHOTS && (width === 390 || width === 1440)) {
      await page.locator("[data-canvas-controls]").screenshot({ path: `${process.env.CANVAS_REVIEW_SCREENSHOTS}/canvas-node-dock-${width}.png` });
    }
  }
  await history.click();
  await results.first().waitFor();
  await page.getByRole("button", { name: "画布项目", exact: true }).click();
  const projects = page.locator("[data-canvas-project-menu]");
  const current = projects.getByRole("radio", { name: /系列海报/, checked: true });
  await current.waitFor();
  assert.match(await current.innerText(), /6 个节点/, "The current project counts the image batch once");
  await projects.getByRole("radio", { name: "网格" }).click();
  assert.equal(await projects.getByRole("switch", { name: "显示图片信息" }).count(), 0);
  await projects.getByRole("radio", { name: "网格", checked: true }).waitFor();
  await projects.getByRole("radio", { name: /第二个项目/ }).click();
  await page.waitForURL("**/canvas/another");
  await page.locator('[data-node-id="other-text"]').waitFor();
  await panel.getByRole("button", { name: "插入资产：新画布文案" }).waitFor();
  assert.equal(await results.count(), 1, "Switching projects removes the previous canvas history");
  await history.click();
  await page.locator('[data-node-id="other-text"]').click();
  await page.locator("[data-canvas-node-toolbar]").getByRole("button", { name: "生成图片", exact: true }).click();
  await page.locator('[data-canvas-node-type="image"][aria-selected="true"]').waitFor();
  assert.equal(await page.locator('[data-canvas-node-type="config"]').count(), 0);
  assert.equal(await page.locator("[data-connection-id]").count(), 1);
  assert.deepEqual(errors, []);
  console.log("Canvas batches, quick creation, project history isolation and text-to-image passed");
} finally {
  await browser.close();
}
