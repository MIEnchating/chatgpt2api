import { unzipSync } from "fflate";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const baseURL = process.env.CANVAS_BENCHMARK_URL || "http://127.0.0.1:8002";
const screenshots = process.env.CANVAS_RESULTS_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const mediaDir = await mkdtemp(path.join(tmpdir(), "agent-media-actions-"));
const stamp = "2026-12-02T00:00:00Z";
try {
  if (!process.argv.includes("--tasks-only")) {
  await verifyAttachmentThumbnails();
  if (process.argv.includes("--attachments-only")) { await browser.close(); await rm(mediaDir, { recursive: true, force: true }); process.exit(0); }
  await verifyEfficientResults();
  if (process.argv.includes("--efficient-only")) { await browser.close(); await rm(mediaDir, { recursive: true, force: true }); process.exit(0); }
  await verifyPreviewLifecycle();
  }
  if (!process.argv.includes("--preview-only")) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark" });
  const page = await context.newPage(), errors = [], runs = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  const node = { id: "poster", type: "image", title: "海盐香氛海报", prompt: "已确认的海盐香氛提示词", x: 140, y: 140, width: 280, height: 280, scale_x: 1, scale_y: 1, generation_model: "image-model", generation_size: "1024x1024", generation_count: 1, task_id: "media-first", generation_status: "loading", generation_progress: 42 };
  const review = { id: "review", choice: "generate", items: [{ node: { ...node, task_id: undefined, generation_status: "idle" }, result: node }] };
  const candidates = [{ id: "favorite:one", title: "香氛广告主视觉", prompt: "冷色海岸，海盐香氛瓶身，留出品牌标题空间。", category: "产品海报", source: "已收藏 · 海报模板", tags: ["香氛", "海岸"] }];
  const trace = { id: "search", type: "operation", kind: "read", label: "搜索提示词库", status: "success", detail: "", tool: { name: "search_prompts", input: { keyword: "香氛", category: "", limit: 5 }, output: { ok: true, total: 1, items: candidates } } };
  const session = { id: "session", title: "成品与候选验收", engine: "native", createdAt: stamp, updatedAt: stamp, agentState: { phase: "intake", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: ["media-first"], completedTaskIds: [] }, protocolMessages: [], messages: [{ id: "user", role: "user", text: "搜索香氛海报参考，并生成海报", status: "success" }, { id: "assistant", role: "assistant", text: "正在生成确认的海报", status: "running", generationReviews: [review], trace: [trace] }] };
  let doc = { id: "results-fixture", version: 1, title: "成品与候选验收", revision: 1, updated_at: stamp, nodes: [node], connections: [], agent_sessions: [session], active_agent_session_id: "session", agent_panel: { open: true, width: 420, mode: "docked" }, agent_run: { id: "run", sessionId: "session", assistantId: "assistant", status: "running", engine: "langgraph", updatedAt: stamp } };
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQZkAAAAASUVORK5CYII=", "base64");
  await page.route(url => /^\/(api|auth)\//.test(url.pathname), async route => {
    const req = route.request(), { pathname } = new URL(req.url());
    let body = { items: [], config: {}, preferences: {} };
    if (pathname.startsWith("/api/result-")) return route.fulfill({ contentType: "image/png", body: image });
    if (pathname === "/auth/session") body = { credential_id: "mock-results", role: "admin", subject_id: "results", name: "验收", menus: [] };
    if (pathname === "/api/model-config") body = { config: { image_models: ["image-model"], text_models: ["text-model"], video_models: [], audio_models: [], video_model_contracts: [], image_model_definitions: [] } };
    if (pathname === "/api/canvas") {
      if (req.method() === "PUT") doc = { ...req.postDataJSON(), revision: doc.revision + 1 };
      body = { document: doc, projects: [{ id: doc.id, title: doc.title, revision: doc.revision }], active_project_id: doc.id };
    }
    if (pathname === "/api/canvas/agent-runs" && req.method() === "POST") runs.push(req.postDataJSON());
    await route.fulfill({ json: body });
  });
  await page.addInitScript(doc => {
    const fetch = window.fetch.bind(window);
    window.fetch = (request, options) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      if (url.pathname !== "/api/canvas/agent-runs" || url.searchParams.get("run_id") !== "run") return fetch(request, options);
      const encoder = new TextEncoder();
      return Promise.resolve(new Response(new ReadableStream({ start(controller) {
        const push = document => controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "snapshot", document })}\n\n`));
        push(doc);
        window.completeResultFixture = () => {
          const complete = structuredClone(doc); complete.revision++;
          complete.agent_run.status = "success"; complete.agent_run.updatedAt = "2026-12-02T00:01:00Z";
          complete.nodes[0] = { ...complete.nodes[0], generation_status: "success", generation_progress: 100, url: "/api/result-first.png" };
          const message = complete.agent_sessions[0].messages.at(-1);
          message.status = "success"; message.text = "海报已完成";
          message.generationReviews[0].items[0].result = complete.nodes[0];
          complete.agent_sessions[0].agentState.pendingTaskIds = [];
          complete.agent_sessions[0].agentState.completedTaskIds = ["media-first"];
          window.finishedResultDoc = complete;
          push(complete); controller.close();
        };
      } }), { headers: { "Content-Type": "text/event-stream" } }));
    };
  }, doc);
  if (process.argv.includes("--tasks-only")) {
    const tasks = { id: "task-list", type: "operation", kind: "read", status: "success", label: "查询生成任务", detail: "找到 3 个生成任务",
      tool: { name: "list_generation_tasks", output: { ok: true, total: 3, scope: "all", queriedAt: stamp, counts: { running: 1, queued: 1, error: 1 }, items: [
        { taskId: "a", source: "canvas", nodeId: "poster", title: "海盐香氛海报", status: "running" },
        { taskId: "b", source: "video", conversationId: "movie", title: "海岸航拍", status: "queued" },
        { taskId: "c", source: "image", conversationId: "photo", title: "瓶身特写", status: "error" },
        { taskId: "invalid", source: "unknown", status: "error", title: "无效条目" },
      ] } } };
    doc.agent_run = undefined;
    doc.agent_sessions[0].messages = [{ id: "user", role: "user", text: "查一下画布和创作台的生成任务", status: "success" },
      { id: "assistant", role: "assistant", text: "有 1 个任务正在生成，1 个排队，1 个失败。", status: "success", trace: [tasks] }];
    await page.goto(baseURL + "/canvas/" + doc.id);
    const list = page.locator('[data-agent-generation-tasks="task-list"]');
    await list.getByText("运行中 1", { exact: true }).waitFor();
    assert.equal(await list.getByRole("button", { name: "打开对话" }).count(), 2);
    assert.equal(await list.getByText("无效条目").count(), 0);
    await list.getByRole("button", { name: "定位", exact: true }).click();
    await page.locator('[data-node-id="poster"][aria-selected="true"]').waitFor();
    if (screenshots) await list.screenshot({ path: screenshots + "/tasks.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => window.addEventListener("chatgpt2api:image-open-conversation", event => window.taskTarget = event.detail.conversationId));
    await list.getByRole("button", { name: "打开对话" }).first().click();
    await page.waitForURL("**/studio");
    assert.equal(await page.evaluate(() => window.taskTarget), "movie");
    assert.equal(runs.length, 0);
    assert.deepEqual(errors, []);
    console.log("PASS generation task snapshot, node focus and studio navigation");
    await context.close(); await browser.close(); await rm(mediaDir, { recursive: true, force: true }); process.exit(0);
  }
  await page.goto(baseURL + "/canvas/" + doc.id);
  const card = page.locator('[data-agent-generation-result="review"]');
  await card.waitFor();
  assert.equal(await card.locator("[data-agent-generation-title]").innerText(), "生成图片");
  await card.locator('[data-slot="badge"]').getByText("生成中", { exact: true }).waitFor();
  assert.equal(await card.getByRole("progressbar").getAttribute("aria-valuenow"), "42");
  await card.getByRole("button", { name: "查看确认内容", exact: true }).click();
  await card.getByText("已确认的海盐香氛提示词", { exact: true }).waitFor();
  const search = page.locator('[data-agent-prompt-search="search"]');
  await search.getByText("香氛广告主视觉", { exact: true }).waitFor();
  await search.getByRole("button", { name: "引用到输入框", exact: true }).click();
  const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
  assert.match(await editor.innerText(), /冷色海岸/); assert.match(await editor.innerText(), /已收藏 · 海报模板/);
  assert.equal(runs.length, 0, "Quoting a candidate cannot submit a model or generation request");
  await page.evaluate(() => window.completeResultFixture());
  await card.getByText("已完成", { exact: true }).waitFor();
  await card.getByRole("button", { name: "预览海盐香氛海报", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "图片预览", exact: true });
  await dialog.waitFor(); assert.match(await dialog.locator("img").getAttribute("src"), /result-first/);
  await page.keyboard.press("Escape");
  doc = await page.evaluate(() => window.finishedResultDoc);
  await page.reload(); await card.getByText("已完成", { exact: true }).waitFor();
  doc = { ...doc, revision: doc.revision + 1, nodes: [{ ...doc.nodes[0], task_id: "media-later", url: "/api/result-later.png", prompt: "后来改过的提示词" }] };
  await page.reload();
  await card.getByText("已完成", { exact: true }).waitFor();
  assert.match(await card.locator("img").getAttribute("src"), /result-first/);
  await card.getByRole("button", { name: "查看确认内容", exact: true }).click();
  await card.getByText("已确认的海盐香氛提示词", { exact: true }).waitFor();
  if (screenshots) await page.screenshot({ path: `${screenshots}/agent-generation-results-dark.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  if (screenshots) await page.screenshot({ path: `${screenshots}/agent-generation-results-mobile.png` });
  await page.emulateMedia({ colorScheme: "light" });
  if (screenshots) await page.screenshot({ path: `${screenshots}/agent-generation-results-light.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  let imageFailure = true;
  const reloads = [];
  await page.route("**/images/agent-reload.png?signature=fixture", async route => {
    reloads.push(route.request().url());
    await route.fulfill(imageFailure ? { status: 503, body: "temporary image failure" } : { contentType: "image/png", body: image });
  });
  const frozenResult = doc.agent_sessions[0].messages.at(-1).generationReviews[0].items[0];
  frozenResult.result.url = "/images/agent-reload.png?signature=fixture";
  frozenResult.node.generation_reference_urls = ["/images/agent-reload.png?signature=fixture"];
  doc.revision++;
  await page.reload();
  await card.getByRole("button", { name: "重新加载", exact: true }).waitFor();
  if (screenshots) await page.screenshot({ path: `${screenshots}/agent-image-reload.png` });
  const failedAttempt = page.waitForResponse(response => response.url().includes("/images/agent-reload.png"));
  await card.getByRole("button", { name: "重新加载", exact: true }).click();
  await failedAttempt;
  await card.getByRole("button", { name: "重新加载", exact: true }).waitFor();
  imageFailure = false;
  const before = reloads.length;
  await card.getByRole("button", { name: "重新加载", exact: true }).click();
  await card.locator('img[src^="blob:"]').waitFor();
  assert.equal(reloads.length, before + 1);
  assert.equal(await page.getByRole("dialog").count(), 0, "Reload must not activate the overlaid gallery trigger");
  imageFailure = true;
  await card.getByRole("button", { name: "预览海盐香氛海报", exact: true }).click();
  await dialog.getByRole("button", { name: "重新加载", exact: true }).waitFor();
  imageFailure = false;
  await dialog.getByRole("button", { name: "重新加载", exact: true }).click();
  await dialog.locator('img[src^="blob:"]').waitFor();
  await page.keyboard.press("Escape");
  imageFailure = true;
  await card.getByRole("button", { name: "查看确认内容", exact: true }).click();
  await card.getByRole("button", { name: "预览附件 参考图 1", exact: true }).click();
  await dialog.getByRole("button", { name: "重新加载", exact: true }).waitFor();
  imageFailure = false;
  await dialog.getByRole("button", { name: "重新加载", exact: true }).click();
  await dialog.locator('img[src^="blob:"]').waitFor();
  await page.keyboard.press("Escape");
  assert.equal(runs.length, 0, "Reloading result and reference images never submits a generation or Agent run");
  console.log("PASS: result and reference image reload, authenticated signed URL preservation, overlay isolation and no generation submission");
  assert.deepEqual(errors, []);
  await context.close();
  console.log("PASS: generation history and candidate regression");
  if (!process.argv.includes("--reload-only")) {
    await verifyMediaActions();
    console.log("PASS: generation history, result downloads and reference actions, grouped result/reference galleries, inline video/audio and pause on hide, narrow layout");
  }
  }
} finally { await browser.close(); await rm(mediaDir, { recursive: true, force: true }); }


async function verifyMediaActions() {
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=320x180:d=4:r=12", "-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(mediaDir, "sample.mp4")]);
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=330:duration=4", path.join(mediaDir, "sample.wav")]);
  const videoBytes = await readFile(path.join(mediaDir, "sample.mp4"));
  const audioBytes = await readFile(path.join(mediaDir, "sample.wav"));
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQZkAAAAASUVORK5CYII=", "base64");
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark" });
  try {
    const page = await context.newPage(), errors = [], runs = [], files = [], savedAssets = [], generations = [];
    let assetFailure = true, saveFailure = false, generatedTask, queriedTask, queryMissing = false;
    const queriedIDs = [], recoveries = [];
    page.setDefaultTimeout(15000);
    page.on("pageerror", error => errors.push(error.message));
    const base = { x: 100, y: 100, width: 240, height: 180, scale_x: 1, scale_y: 1, generation_status: "success" };
    const first = { ...base, id: "first", type: "image", title: "原版海报", task_id: "original", url: "/api/actions-first.png", prompt: "确认时的原始提示词", generation_model: "image-model", generation_count: 3, natural_width: 1024, natural_height: 768, bytes: 2048, generation_reference_urls: ["/api/actions-reference-one.png", "/api/actions-reference-two.png"] };
    const second = { ...first, id: "second", title: "第二张海报", url: "/api/actions-second.png" };
    const video = { ...base, id: "video", type: "video", title: "短片成品", task_id: "video-task", url: "/api/actions-video.mp4", prompt: "短片提示词", generation_video_model: "video-model" };
    const audio = { ...base, id: "audio", type: "audio", title: "配音成品", task_id: "audio-task", url: "/api/actions-audio.wav", prompt: "配音提示词", generation_audio_model: "audio-model" };
    const review = { id: "actions", choice: "generate", items: [{ node: first, result: first, outputs: [second], slots: [{ index: 0, status: "success", node: first }, { index: 1, status: "error", error: "第二张图片生成失败" }, { index: 2, status: "success", node: second }] }, { node: video, result: video }, { node: audio, result: audio }] };
    review.items.forEach(item => { item.submittedAt = stamp; });
    review.items[0].taskError = "上游返回：图片处理被限流，请稍后重试";
    const session = { id: "media-session", title: "成品操作验收", engine: "native", createdAt: stamp, updatedAt: stamp, agentState: { phase: "complete", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] }, protocolMessages: [], messages: [{ id: "user", role: "user", text: "制作海报、短片和配音", status: "success" }, { id: "assistant", role: "assistant", text: "成品已完成", status: "success", generationReviews: [review] }] };
    let doc = { id: "media-actions", version: 1, title: "成品操作验收", revision: 1, updated_at: stamp, nodes: [{ ...first, task_id: "later", url: "/api/actions-later.png", prompt: "后来替换的提示词" }], connections: [], agent_sessions: [session], active_agent_session_id: session.id, agent_panel: { open: true, width: 500, mode: "docked" } };
    const completed = structuredClone(doc);
    completed.agent_run = { id: "partial-run", sessionId: session.id, assistantId: "assistant", status: "success", engine: "langgraph", updatedAt: "2026-12-02T00:01:00Z" };
    completed.revision++;
    doc.agent_run = { ...completed.agent_run, status: "running", updatedAt: stamp };
    const pendingMessage = doc.agent_sessions[0].messages.at(-1);
    pendingMessage.status = "running";
    pendingMessage.generationReviews[0].items[0].taskError = undefined;
    pendingMessage.generationReviews[0].items[1].result = { ...video, url: undefined, generation_status: "loading" };
    pendingMessage.generationReviews[0].items[2].result = { ...audio, url: undefined, generation_status: "loading" };
    pendingMessage.generationReviews[0].items[0].result = { ...first, generation_status: "loading" };
    pendingMessage.generationReviews[0].items[0].slots = [{ index: 0, status: "success", node: first }, { index: 1, status: "running" }, { index: 2, status: "queued" }];
    await page.addInitScript(({ initial, completed }) => {
      const fetch = window.fetch.bind(window);
      window.fetch = (request, options) => {
        const url = new URL(request instanceof Request ? request.url : request, location.href);
        if (url.pathname !== "/api/canvas/agent-runs" || url.searchParams.get("run_id") !== "partial-run") return fetch(request, options);
        const encoder = new TextEncoder();
        return Promise.resolve(new Response(new ReadableStream({ start(controller) {
          const push = document => controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "snapshot", document })}\n\n`));
          push(initial);
          window.finishPartialFixture = () => { push(completed); controller.close(); };
        } }), { headers: { "Content-Type": "text/event-stream" } }));
      };
    }, { initial: doc, completed });
    await page.route(url => /^\/(api|auth)\//.test(url.pathname), async route => {
      const req = route.request(), { pathname } = new URL(req.url());
      if (pathname.startsWith("/api/actions-")) {
        files.push(pathname);
        return route.fulfill({ contentType: pathname.endsWith("mp4") ? "video/mp4" : pathname.endsWith("wav") ? "audio/wav" : "image/png", body: pathname.endsWith("mp4") ? videoBytes : pathname.endsWith("wav") ? audioBytes : png });
      }
      let body = { items: [], config: {}, preferences: {} };
      if (pathname === "/auth/session") body = { credential_id: "mock-actions", role: "admin", subject_id: "media-actions", name: "验收", menus: [] };
      if (pathname === "/api/model-config") body = { config: { image_models: ["image-model"], text_models: ["text-model"], video_models: ["video-model"], audio_models: ["audio-model"], video_model_contracts: [], image_model_definitions: [] } };
      if (pathname === "/api/profile/image-generation-preferences") body = { preferences: { default_text_model: "text-model", default_text_relay_token_names: ["fixture"], default_image_model: "image-model", default_image_relay_token_names: ["fixture"] } };
      if (pathname === "/api/profile/upstream-models") body = { data: ["text-model", "image-model"].map(id => ({ id })) };
      if (pathname === "/api/profile/assets") {
        if (req.method() === "POST") {
          if (assetFailure) return route.fulfill({ status: 500, json: { error: "模拟保存资产失败" } });
          const asset = req.postDataJSON().item;
          savedAssets.push(asset);
          body = { item: asset };
        } else body = { items: savedAssets };
      }
      if (pathname === "/api/creation-tasks/image-edits" || pathname === "/api/creation-tasks/image-generations") {
        generations.push({ url: pathname, body: req.postData() });
        const requestID = req.postData()?.match(/name="client_task_id"\r\n\r\n([^\r]+)/)?.[1] || req.postDataJSON()?.client_task_id;
        const count = Number(req.postData()?.match(/name="n"\r\n\r\n([^\r]+)/)?.[1] || req.postDataJSON()?.n);
        assert.equal(count, 1, "The retry must request only the one failed output");
        generatedTask = { id: requestID, status: "success", mode: "generation", progress: 100, output_statuses: ["success"], data: [{ url: "/api/actions-regenerated.png", storageKey: "regenerated", width: 800, height: 600, bytes: 1024 }] };
        body = generatedTask;
      }
      if (pathname === "/api/creation-tasks/events") return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "snapshot", items: generatedTask ? [generatedTask] : [], deleted_ids: [] })}\n\n` });
      if (pathname === "/api/creation-tasks") {
        const ids = new URL(req.url()).searchParams.get("ids") || "";
        queriedIDs.push(ids);
        body = { items: queryMissing ? [] : queriedTask ? [queriedTask] : generatedTask ? [generatedTask] : [], missing_ids: [] };
      }
      if (pathname.endsWith("/video-recovery")) {
        recoveries.push(pathname);
        queriedTask = { ...queriedTask, status: "success", can_recover_video: false, data: [{ video_url: "/api/actions-video.mp4", storageKey: "recovered-video", width: 320, height: 180 }] };
        body = queriedTask;
      }
      if (pathname === "/api/canvas") {
        if (req.method() === "PUT") {
          if (saveFailure) return route.fulfill({ status: 500, json: { error: "模拟保存画布失败" } });
          doc = { ...req.postDataJSON(), revision: doc.revision + 1 };
        }
        body = { document: doc, projects: [{ id: doc.id, title: doc.title, revision: doc.revision }], active_project_id: doc.id };
      }
      if (pathname === "/api/canvas/agent-runs" && req.method() === "POST") runs.push(req.postDataJSON());
      await route.fulfill({ json: body });
    });
    await page.goto(`${baseURL}/canvas/media-actions`);
    const card = page.locator('[data-agent-generation-result="actions"]'); await card.waitFor();
    assert.equal(await card.locator("[data-agent-generation-title]").innerText(), "生成结果");
    for (const kind of ["图片", "视频", "音频"]) await card.getByLabel(`媒体类型：${kind}`, { exact: true }).waitFor();
    await card.locator('[data-slot="badge"]').getByText("生成中", { exact: true }).waitFor();
    await card.locator('[data-agent-result-slot="0"]').getByRole("button", { name: "下载", exact: true }).waitFor();
    await card.locator('[data-agent-result-slot="1"]').getByText("生成中", { exact: true }).waitFor();
    await card.locator('[data-agent-result-slot="2"]').getByText("等待生成", { exact: true }).waitFor();
    assert.equal(await card.getByText("第二张图片生成失败", { exact: true }).count(), 0);
    const pendingVideo = card.locator('[data-agent-pending-media="video"]');
    const pendingAudio = card.locator('[data-agent-pending-media="audio"]');
    await pendingVideo.getByText("视频生成中…", { exact: true }).waitFor();
    await pendingAudio.getByText("音频生成中…", { exact: true }).waitFor();
    const videoFrame = await pendingVideo.boundingBox(), audioFrame = await pendingAudio.boundingBox();
    assert.ok(Math.abs(videoFrame.width / videoFrame.height - 16 / 9) < 0.01);
    assert.equal(Math.round(audioFrame.height), 96);
    const recordedTime = await card.locator("[data-agent-generation-time]").first().getAttribute("datetime");
    assert.equal(recordedTime, stamp.replace("Z", ".000Z"));
    assert.match(await card.locator("[data-agent-generation-time]").first().innerText(), /2026\/12\/02 08:00:00/);
    if (screenshots) {
      await pendingVideo.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${screenshots}/agent-pending-media.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const narrowVideo = await pendingVideo.boundingBox();
    assert.ok(Math.abs(narrowVideo.width / narrowVideo.height - 16 / 9) < 0.01);
    assert.equal(Math.round((await pendingAudio.boundingBox()).height), 96);
    await page.setViewportSize({ width: 1440, height: 1000 });
    doc = completed;
    await page.evaluate(() => window.finishPartialFixture());
    await card.getByText("部分完成", { exact: true }).waitFor();
    await card.getByText("第二张图片生成失败", { exact: true }).waitFor();
    await card.locator("[data-agent-task-error]").getByText("上游返回：图片处理被限流，请稍后重试", { exact: true }).waitFor();
    assert.equal(await card.locator('[data-agent-result-slot]').getByText("上游返回：图片处理被限流，请稍后重试", { exact: true }).count(), 0);
    await card.locator('[data-agent-result-media="video"] [data-app-video-player]').waitFor();
    const completedVideo = await card.locator('[data-agent-result-media="video"] [data-app-video-player]').boundingBox();
    assert.ok(Math.abs(completedVideo.height - videoFrame.height) < 2);
    assert.equal(await card.locator("[data-agent-generation-time]").first().getAttribute("datetime"), recordedTime);
    console.log("PASS: video/audio placeholders retain preview space, real timestamps and batch errors");
    await card.locator("[data-agent-generation-summary]").getByText("image-model · 3 张", { exact: true }).waitFor();
    const panel = page.locator("[data-canvas-agent-panel]");
    const resize = page.getByRole("separator", { name: "调整 Agent 面板宽度" });
    assert.equal(Math.round((await panel.boundingBox()).width), 500);
    const handle = await resize.boundingBox();
    await page.mouse.move(handle.x + 3, handle.y + 100);
    await page.mouse.down();
    await page.mouse.move(handle.x - 117, handle.y + 100, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => Math.round(document.querySelector("[data-canvas-agent-panel]").getBoundingClientRect().width) === 620);
    await resize.focus();
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => Math.round(document.querySelector("[data-canvas-agent-panel]").getBoundingClientRect().width) === 640);
    await page.waitForTimeout(800);
    assert.equal(doc.agent_panel.width, 640);
    console.log("PASS: Agent width drag and keyboard updates persist in the project");
    const slotRects = await card.locator("[data-agent-result-slot]").evaluateAll(els => els.map(el => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y })));
    assert.equal(slotRects[0].y, slotRects[1].y);
    assert.ok(slotRects[1].x > slotRects[0].x, "Desktop results must be side by side");
    const firstMedia = card.locator('[data-agent-result-media="first"]');
    const frame = await firstMedia.locator('[data-slot="attachment-media"]').boundingBox();
    assert.ok(frame.width > 96 && Math.abs(frame.height - frame.width) < 2, "Result previews use a square frame");
    assert.equal(await firstMedia.locator("img").evaluate(image => getComputedStyle(image).objectFit), "contain");
    await firstMedia.getByRole("button", { name: "预览原版海报", exact: true }).click();
    const gallery = page.getByRole("dialog", { name: "图片预览", exact: true }); await gallery.waitFor();
    assert.match(await gallery.locator("img").getAttribute("src"), /actions-first/);
    await page.keyboard.press("ArrowRight");
    await gallery.locator('img[src*="actions-second"]').waitFor();
    await gallery.getByRole("button", { name: "上一张", exact: true }).click();
    await gallery.locator('img[src*="actions-first"]').waitFor();
    await page.keyboard.press("Escape");
    await card.getByRole("button", { name: "查看确认内容", exact: true }).first().click();
    await card.getByRole("button", { name: "预览附件 参考图 2", exact: true }).click();
    await gallery.locator('img[src*="actions-reference-two"]').waitFor();
    await page.keyboard.press("ArrowLeft");
    await gallery.locator('img[src*="actions-reference-one"]').waitFor();
    await page.keyboard.press("Escape");
    console.log("PASS: grouped result and reference galleries");
    const batchDownload = page.waitForEvent("download");
    const batchFileStart = files.length;
    await card.getByRole("button", { name: "下载本批成品（4）", exact: true }).click();
    const archive = await batchDownload;
    assert.equal(archive.suggestedFilename(), "本批成品.zip");
    const archived = unzipSync(new Uint8Array(await readFile(await archive.path())));
    assert.equal(Object.keys(archived).length, 4);
    assert.equal(archived["1-原版海报.png"].length, png.length);
    assert.equal(archived["3-短片成品.mp4"].length, videoBytes.length);
    assert.equal(archived["4-配音成品.wav"].length, audioBytes.length);
    assert.ok(files.slice(batchFileStart).includes("/api/actions-first.png"));
    assert.ok(!files.slice(batchFileStart).includes("/api/actions-later.png"), "Batch export must never read a replacement canvas version");
    assert.equal(generations.length, 0);
    console.log("PASS: historical batch ZIP uses frozen image/video/audio outputs, excludes the failed slot and ignores replacement canvas nodes");
    const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
    await editor.fill("已有草稿");
    await card.getByRole("button", { name: "复用提示词", exact: true }).first().click();
    assert.equal(await editor.innerText(), "已有草稿\n\n确认时的原始提示词");
    await firstMedia.getByRole("button", { name: "加入参考", exact: true }).click();
    await firstMedia.getByRole("button", { name: "加入参考", exact: true }).click();
    const draft = page.locator('[data-agent-composer-scroll]');
    assert.equal(await draft.getByRole("button", { name: "移除附件 原版海报", exact: true }).count(), 1);
    assert.match(await draft.locator("img").first().getAttribute("src"), /actions-first/);
    assert.equal(await firstMedia.locator("[data-agent-media-info]").innerText(), "1024 × 768 · 2 KB");
    const downloaded = page.waitForEvent("download");
    await firstMedia.getByRole("button", { name: "下载", exact: true }).click();
    const download = await downloaded;
    assert.equal(download.suggestedFilename(), "原版海报.png");
    assert.equal((await readFile(await download.path())).length, png.length);
    await firstMedia.getByRole("button", { name: "存入资产", exact: true }).click();
    await page.getByText(/模拟保存资产失败/).first().waitFor();
    assert.equal(savedAssets.length, 0);
    assetFailure = false;
    await firstMedia.getByRole("button", { name: "存入资产", exact: true }).click();
    await page.waitForFunction(() => document.body.innerText.includes("已保存到我的资产"));
    assert.equal(savedAssets[0].url, "/api/actions-first.png");
    assert.equal(savedAssets[0].width, 1024);
    assert.equal(savedAssets[0].visibility, "private");
    await firstMedia.getByRole("button", { name: "存入资产", exact: true }).click();
    await page.getByText("该内容已在我的资产中", { exact: true }).waitFor();
    assert.equal(savedAssets.length, 1);
    console.log("PASS: prompt reuse, reference deduplication, download and asset save");
    const videoElement = card.locator('[data-agent-result-media="video"] video');
    const audioElement = card.locator('[data-agent-result-media="audio"] audio');
    await videoElement.waitFor(); await audioElement.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-agent-generation-result] video, [data-agent-generation-result] audio')].every(media => media.readyState >= 1));
    await card.locator('[data-agent-result-media="video"] [data-agent-media-info]').getByText(/320 × 180/).waitFor();
    await card.locator('[data-agent-result-media="audio"] [data-agent-media-info]').getByText(/4 秒/).waitFor();
    await videoElement.evaluate(async element => { element.muted = true; await element.play(); window.playedVideo = element; });
    await audioElement.evaluate(async element => { element.muted = true; await element.play(); window.playedAudio = element; });
    await page.waitForFunction(() => window.playedVideo.currentTime > 0 && window.playedAudio.currentTime > 0);
    await page.getByRole("button", { name: "收起 Agent", exact: true }).click();
    await page.waitForFunction(() => window.playedVideo.paused && window.playedAudio.paused);
    assert.equal(await page.locator('[data-agent-generation-result] video, [data-agent-generation-result] audio').count(), 0);
    assert.equal(runs.length, 0, "Result actions must only update the draft or download files");
    assert.ok(!files.includes("/api/actions-later.png") || files.includes("/api/actions-first.png"));
    await page.getByRole("button", { name: "打开 Agent", exact: true }).click();
    await card.waitFor();
    assert.equal(await videoElement.evaluate(element => element.paused), true);
    assert.equal(await audioElement.evaluate(element => element.paused), true);
    await audioElement.evaluate(async element => { element.muted = true; await element.play(); window.historyAudio = element; });
    await page.getByRole("button", { name: "历史记录", exact: true }).click();
    await page.waitForFunction(() => window.historyAudio.paused);
    await page.getByRole("button", { name: "返回对话", exact: true }).click();
    await card.waitFor();
    if (screenshots) {
      await card.locator('[data-agent-result-grid]').scrollIntoViewIfNeeded();
      await card.locator('[data-agent-result-grid]').screenshot({ path: `${screenshots}/agent-result-grid.png` });
      await page.screenshot({ path: `${screenshots}/agent-result-actions.png` });
      await card.locator('[data-agent-result-media="video"]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${screenshots}/agent-result-inline-player.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (screenshots) {
      await card.locator('[data-agent-result-grid]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${screenshots}/agent-result-actions-mobile.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const draftBeforeRegeneration = await editor.innerText();
    await card.getByRole("button", { name: "重新生成", exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: "重新生成", exact: true });
    await confirmation.waitFor();
    assert.equal(await confirmation.locator("textarea").inputValue(), "确认时的原始提示词");
    await confirmation.getByText("本次默认补生成 1 张，可在参数中调整数量。原有结果会保留。", { exact: true }).waitFor();
    assert.equal(generations.length, 0);
    await confirmation.getByRole("button", { name: "暂不生成", exact: true }).click();
    await confirmation.waitFor({ state: "hidden" });
    assert.equal(generations.length, 0);
    await card.getByRole("button", { name: "重新生成", exact: true }).click();
    await confirmation.locator("textarea").fill("重新确认后的海报提示词");
    saveFailure = true;
    await confirmation.getByRole("button", { name: "确认并生成", exact: true }).click();
    await confirmation.getByText("执行记录保存失败，请重试后继续生成", { exact: true }).waitFor();
    assert.equal(generations.length, 0);
    assert.equal(await confirmation.locator("textarea").inputValue(), "重新确认后的海报提示词");
    saveFailure = false;
    await confirmation.getByRole("button", { name: "确认并生成", exact: true }).click();
    await confirmation.waitFor({ state: "hidden" });
    const retryCard = page.locator('[data-agent-generation-result^="regenerate:"]');
    await retryCard.locator('[data-slot="badge"]').getByText("已完成", { exact: true }).waitFor();
    assert.equal(generations.length, 1);
    assert.ok(generations[0].body.includes("重新确认后的海报提示词"));
    assert.match(await firstMedia.locator("img").getAttribute("src"), /actions-first/);
    assert.equal(await editor.innerText(), draftBeforeRegeneration);
    await page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
    await page.reload();
    await retryCard.locator('[data-slot="badge"]').getByText("已完成", { exact: true }).waitFor();
    assert.equal(generations.length, 1);
    assert.equal(Math.round((await page.locator("[data-canvas-agent-panel]").boundingBox()).width), 640);
    await retryCard.getByRole("button", { name: "对比原结果", exact: true }).click();
    const comparison = page.getByRole("dialog", { name: "生成前后对比", exact: true });
    await comparison.waitFor();
    const originalVersion = comparison.locator('[data-agent-comparison-version="0"]');
    const retryVersion = comparison.locator('[data-agent-comparison-version="1"]');
    assert.equal(await originalVersion.locator("img").count(), 2);
    assert.equal(await retryVersion.locator("img").count(), 1);
    assert.match(await originalVersion.locator("img").first().getAttribute("src"), /actions-first/);
    assert.match(await retryVersion.locator("img").first().getAttribute("src"), /actions-regenerated/);
    const changes = comparison.getByRole("region", { name: "提示词与参数变化", exact: true });
    await changes.getByText("确认时的原始提示词", { exact: true }).waitFor();
    await changes.getByText("重新确认后的海报提示词", { exact: true }).waitFor();
    await changes.getByText("image-model · 1 张", { exact: true }).waitFor();
    await originalVersion.getByRole("button", { name: "预览原结果 原版海报", exact: true }).click();
    await gallery.waitFor();
    await page.keyboard.press("Escape");
    await comparison.waitFor();
    if (screenshots) await page.screenshot({ path: `${screenshots}/agent-result-comparison.png` });
    await page.setViewportSize({ width: 390, height: 480 });
    assert.ok(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await retryVersion.getByRole("button", { name: "预览本次结果 原版海报", exact: true }).click();
    await gallery.waitFor();
    assert.match(await gallery.locator("img").getAttribute("src"), /actions-regenerated/);
    await page.keyboard.press("Escape");
    await comparison.getByRole("button", { name: "关闭", exact: true }).click();
    await comparison.waitFor({ state: "hidden" });
    assert.equal(generations.length, 1, "Comparison and downloads must not submit another generation");
    await page.setViewportSize({ width: 1440, height: 1000 });
    console.log("PASS: failed-only retry creates one output; original/new images and prompt/count changes remain comparable after refresh and at narrow height");
    const queryButton = card.getByRole("button", { name: "查询原任务", exact: true }).first();
    queryMissing = true;
    await queryButton.click();
    await card.getByText("原任务暂时不可用，已保留当前结果，请稍后重试", { exact: true }).waitFor();
    assert.match(await firstMedia.locator("img").getAttribute("src"), /actions-first/);
    queryMissing = false;
    queriedTask = { id: "original", mode: "generation", status: "running", created_at: "2026-12-03T10:10:10Z", output_statuses: ["success", "running", "success"], data: [{ url: "/api/actions-first.png", storageKey: "first" }, {}, { url: "/api/actions-second.png", storageKey: "second" }] };
    await queryButton.click();
    await card.locator('[data-slot="badge"]').getByText("生成中", { exact: true }).waitFor();
    queriedTask = { ...queriedTask, status: "success", output_statuses: ["success", "success", "success"], data: [{ url: "/api/actions-first.png", storageKey: "first" }, { url: "/api/actions-recovered.png", storageKey: "recovered" }, { url: "/api/actions-second.png", storageKey: "second" }] };
    await queryButton.click();
    await card.locator('[data-slot="badge"]').getByText("已完成", { exact: true }).waitFor();
    await card.locator('img[src*="actions-recovered"]').waitFor();
    assert.equal(await card.locator("[data-agent-task-error]").count(), 0);
    assert.equal(await card.locator("[data-agent-generation-time]").first().getAttribute("datetime"), recordedTime);
    assert.equal(generations.length, 1, "Original task queries cannot submit media generation");
    assert.equal(doc.nodes.find(node => node.id === "first").task_id, "later");
    assert.equal(recoveries.length, 0);
    await page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
    await page.reload();
    await card.locator('[data-slot="badge"]').getByText("已完成", { exact: true }).waitFor();
    await card.locator('img[src*="actions-recovered"]').waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS: original task queries preserve results on failure, refresh progress and persist recovered results");
    const storedReview = doc.agent_sessions[0].messages.find(message => message.generationReviews?.some(review => review.id === "actions")).generationReviews.find(review => review.id === "actions");
    storedReview.items[1].result = { ...storedReview.items[1].result, url: undefined, generation_status: "error", generation_error: "查询中断" };
    doc.revision++;
    queriedTask = { id: "video-task", mode: "video", status: "error", can_recover_video: true, data: [] };
    await page.reload();
    const videoSection = card.getByRole("region", { name: "短片成品", exact: true });
    await videoSection.getByRole("button", { name: "查询原任务", exact: true }).click();
    await videoSection.locator("video").waitFor();
    assert.deepEqual(recoveries, ["/api/creation-tasks/video-task/video-recovery"]);
    assert.ok(queriedIDs.includes("original"));
    assert.ok(queriedIDs.includes("video-task"));
    assert.equal(generations.length, 1);
    await page.getByRole("button", { name: "切换为悬浮", exact: true }).click();
    assert.equal(Math.round((await page.locator("[data-canvas-agent-panel]").boundingBox()).width), 640);
    const floatingHandle = await page.getByRole("separator", { name: "调整 Agent 面板宽度" }).boundingBox();
    await page.mouse.move(floatingHandle.x + 3, floatingHandle.y + 100);
    await page.mouse.down();
    await page.mouse.move(floatingHandle.x - 77, floatingHandle.y + 100, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(() => Math.round(document.querySelector("[data-canvas-agent-panel]").getBoundingClientRect().width) === 720);
    if (screenshots) await page.screenshot({ path: `${screenshots}/agent-panel-resized.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.getByRole("separator", { name: "调整 Agent 面板宽度" }).isVisible(), false);
    assert.ok(await page.locator("[data-canvas-agent-panel]").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(generations.length, 1);
    assert.deepEqual(errors, []);
    console.log("PASS: video queries recover the original task, floating resize and narrow viewport constraints");
    console.log("PASS: confirmed regeneration preserves original results, handles save failure and survives reload");
    const storedMessage = doc.agent_sessions[0].messages.find(message => message.generationReviews?.some(review => review.id === "actions"));
    const unknownVideo = storedMessage.generationReviews.find(review => review.id === "actions").items[1];
    unknownVideo.result = { ...unknownVideo.result, generation_status: "error", url: undefined, generation_error: "暂时无法同步后台任务，重新进入画布后将继续恢复。" };
    unknownVideo.taskError = "与供应商的连接中断，回执尚未核实";
    doc.revision++;
    await page.reload();
    await card.locator('[data-slot="badge"]').getByText("结果待核实", { exact: true }).waitFor();
    const pendingSection = card.getByRole("region", { name: "短片成品", exact: true });
    await pendingSection.locator("[data-agent-result-unverified]").getByText("结果待核实", { exact: true }).waitFor();
    assert.equal(await pendingSection.getByRole("button", { name: "重新生成", exact: true }).count(), 0);
    assert.equal(await pendingSection.getByText("生成失败", { exact: true }).count(), 0);
    assert.equal(generations.length, 1);
    if (screenshots) {
      await pendingSection.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${screenshots}/agent-result-unverified-mobile.png` });
    }
    queriedTask = { id: "video-task", mode: "video", status: "error", submission_status: "unknown", error: "未取得供应商确认回执", data: [] };
    await pendingSection.getByRole("button", { name: "查询原任务", exact: true }).click();
    await pendingSection.getByText("未取得供应商确认回执", { exact: true }).waitFor();
    assert.equal(await pendingSection.getByRole("button", { name: "重新生成", exact: true }).count(), 0);
    await page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
    await page.reload();
    await card.locator('[data-slot="badge"]').getByText("结果待核实", { exact: true }).waitFor();
    queriedTask = { ...queriedTask, submission_status: "confirmed", error: "供应商明确拒绝请求" };
    await pendingSection.getByRole("button", { name: "查询原任务", exact: true }).click();
    await pendingSection.locator("[data-agent-task-error]").getByText("生成失败", { exact: true }).waitFor();
    await pendingSection.getByRole("button", { name: "重新生成", exact: true }).click();
    await page.getByRole("dialog", { name: "重新生成", exact: true }).getByRole("button", { name: "暂不生成", exact: true }).click();
    assert.equal(generations.length, 1);
    queriedTask = { id: "video-task", mode: "video", status: "success", submission_status: "confirmed", data: [{ video_url: "/api/actions-video.mp4", storageKey: "confirmed-video" }] };
    await pendingSection.getByRole("button", { name: "查询原任务", exact: true }).click();
    await pendingSection.locator("video").waitFor();
    await page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
    const typedMessage = doc.agent_sessions[0].messages.find(message => message.generationReviews?.some(review => review.id === "actions"));
    const typedItems = typedMessage.generationReviews.find(review => review.id === "actions").items;
    typedMessage.generationReviews.push({ id: "video-kind", choice: "generate", items: [typedItems[1]] }, { id: "audio-kind", choice: "generate", items: [typedItems[2]] });
    doc.revision++;
    await page.reload();
    assert.equal(await page.locator('[data-agent-generation-result="video-kind"] [data-agent-generation-title]').innerText(), "生成视频");
    assert.equal(await page.locator('[data-agent-generation-result="audio-kind"] [data-agent-generation-title]').innerText(), "生成音频");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await pendingSection.scrollIntoViewIfNeeded();
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(generations.length, 1);
    assert.deepEqual(errors, []);
    console.log("PASS: unverified results survive reload, query the same task and unlock regeneration only after confirmed failure; media headings identify each type");
  } finally { await context.close(); }
}


async function verifyPreviewLifecycle() {
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, colorScheme: "dark" });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(20000);
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.route(url => url.pathname === "/__agent-preview-fixture", route => route.fulfill({ contentType: "text/html", body: '<html class="dark"><head><link rel="stylesheet" href="/src/app/globals.css"></head><body><div id="root"></div></body></html>' }));
    await page.goto(`${baseURL}/__agent-preview-fixture`);
    await page.evaluate(async () => {
      const RefreshRuntime = (await import('/@react-refresh')).default;
      RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => value => value; window.__vite_plugin_react_preamble_installed__ = true;
      const React = (await import('/node_modules/.vite/deps/react.js')).default;
      const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
      const { CanvasAgentAttachments } = await import('/src/app/canvas/canvas-agent-attachments.tsx');
      const { CanvasAgentPromptContent, CanvasAgentPromptChipInput } = await import('/src/app/canvas/canvas-agent-prompt-chip-input.tsx');
      const { CanvasAgentUsage } = await import('/src/app/canvas/canvas-agent-usage.tsx');
      const { CanvasAgentGenerationResults } = await import('/src/app/canvas/canvas-agent-generation-results.tsx');
      const { TooltipProvider } = await import('/src/components/ui/tooltip.tsx');
      const { Button } = await import('/src/components/ui/button.tsx');
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQZkAAAAASUVORK5CYII=';
      function Fixture() {
        const [active, setActive] = React.useState(true);
        const [present, setPresent] = React.useState(true);
        const [draft, setDraft] = React.useState('');
        window.setPreviewActive = setActive; window.setPreviewPresent = setPresent; window.setComposerDraft = setDraft;
        const reference = { id:'reference',nodeID:'node',label:'图片1',title:'参考图片',kind:'image',active:true,previewURL:png };
        const result = { id:'result',type:'image',title:'测试成品',url:present?png:undefined,generation_status:present?'success':'error',prompt:'测试',generation_model:'test-model' };
        const attachments = present ? [{ id:'one',type:'image',title:'参考一',url:png },{ id:'two',type:'image',title:'参考二',url:png }] : [];
        return React.createElement(TooltipProvider, null,
          React.createElement('main', { style:{padding:24} },
            React.createElement(Button, { id:'outside', onClick:()=>{} }, '外部焦点'),
            React.createElement('section', { 'data-canvas-agent-panel':true, inert:!active, style:{padding:24,maxWidth:600} },
              React.createElement('div', { id:'attachments' }, React.createElement(CanvasAgentAttachments, { active, attachments })),
              React.createElement('div', { id:'message-reference' }, React.createElement(CanvasAgentPromptContent, { active, value:'参考 @图片1', references:present?[reference]:[] })),
              React.createElement('div', { id:'result' }, React.createElement(CanvasAgentGenerationResults, {active,review:{id:'preview-test',choice:'generate',items:[{node:result,result}]},nodes:[]})),
              React.createElement('div', { id:'composer' }, React.createElement(CanvasAgentPromptChipInput, { active, value:draft, onChange:setDraft, references:present?[reference]:[], attachments, onRemoveAttachments:()=>setPresent(false) })),
              React.createElement(CanvasAgentUsage, { replies:[{modelAttempts:[{runId:'r',requestId:'reply',attempt:1,purpose:'turn',status:'success',outputDurationMs:2000,elapsedMs:45000,usage:{input_tokens:2000,output_tokens:100,reasoning_tokens:30,cache_read_tokens:1000}}]}] })
            )
          )
        );
      }
      window.fixtureRoot = createRoot(document.getElementById('root'));
      window.fixtureRoot.render(React.createElement(Fixture));
    });
    const dialog = page.getByRole('dialog', { name:'图片预览', exact:true });
    for (const selector of ['#attachments','#message-reference','#composer','#result']) {
      const origin = page.locator(selector).getByRole('button', { name:selector === '#result' ? '预览测试成品' : /预览附件/ }).first();
      await origin.click(); await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'detached'});
      await page.waitForFunction(selector => document.querySelector(selector)?.contains(document.activeElement), selector);
      await origin.click(); await dialog.waitFor();
      await page.evaluate(()=>window.setPreviewActive(false));
      await dialog.waitFor({state:'detached'});
      await page.evaluate(()=>window.setPreviewActive(true));
      assert.equal(await dialog.count(),0,'Reopening the panel cannot reopen a dismissed preview');
      await origin.click(); await dialog.waitFor();
      await page.evaluate(()=>window.setPreviewPresent(false));
      await dialog.waitFor({state:'detached'});
      await page.evaluate(()=>window.setPreviewPresent(true));
      assert.equal(await dialog.count(),0,'Reinserting a removed image cannot reopen its preview');
    }
    await page.evaluate(()=>window.setComposerDraft('参考 @图片1'));
    await page.locator('#composer').getByRole('button', {name:'预览附件 图片1',exact:true}).click();
    await dialog.waitFor();
    await page.evaluate(()=>window.setComposerDraft(''));
    await dialog.waitFor({state:'detached'});
    await page.evaluate(()=>window.setComposerDraft('参考 @图片1'));
    assert.equal(await dialog.count(),0,'Reinserting an editor reference does not restore an old preview');
    const origin = page.locator('#attachments').getByRole('button', { name:'预览附件 参考二', exact:true });
    await origin.click(); await dialog.waitFor();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label') === '预览附件 参考二');
    const usage = page.getByRole('group', {name:'本轮用量', exact:true});
    await usage.getByLabel('思考 30 Token', {exact:true}).waitFor();
    await usage.getByLabel('输出速度 50.0 Token/秒', {exact:true}).waitFor();
    if (screenshots) await usage.screenshot({ path:`${screenshots}/agent-output-speed.png` });
    await page.setViewportSize({width:390,height:844});
    assert.ok(await usage.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if (screenshots) await page.screenshot({ path:`${screenshots}/agent-output-speed-mobile.png` });
    assert.deepEqual(errors,[]);
    console.log('PASS: result, attachment, message reference and composer previews restore focus, close on hide/removal and never reopen; measured output and reasoning fit mobile');
  } finally { await context.close(); }
}


async function verifyEfficientResults() {
  const context = await browser.newContext({viewport:{width:1100,height:820},colorScheme:'dark'});
  const page = await context.newPage(), requests = [], errors = [];
  page.setDefaultTimeout(20000);
  page.on('pageerror',error=>errors.push(error.message));
  const pixels=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQZkAAAAASUVORK5CYII=','base64');
  try {
    await page.route('**/__agent-efficiency-fixture', route=>route.fulfill({contentType:'text/html',body:'<html class="dark"><head><link rel="stylesheet" href="/src/app/globals.css"></head><body><div id="root"></div></body></html>'}));
    await page.route('**/api/efficiency-*', route=>{requests.push(route.request().url());return route.fulfill({contentType:'image/png',body:pixels});});
    await page.goto(`${baseURL}/__agent-efficiency-fixture`);
    await page.evaluate(async()=>{
      const RefreshRuntime=(await import('/@react-refresh')).default;
      RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>value=>value;window.__vite_plugin_react_preamble_installed__=true;
      const React=(await import('/node_modules/.vite/deps/react.js')).default;
      const {createRoot} = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
      const {TooltipProvider}=await import('/src/components/ui/tooltip.tsx');
      const {CanvasAgentGenerationResults}=await import('/src/app/canvas/canvas-agent-generation-results.tsx');
      const {CanvasAgentPromptSearch}=await import('/src/app/canvas/canvas-agent-prompt-search.tsx');
      const node={id:'original',type:'image',title:'高分辨率成品',prompt:'原图提示词',url:'/api/efficiency-original.png',thumbnail_url:'/api/efficiency-thumbnail.png',natural_width:4096,natural_height:4096,bytes:8000000,generation_status:'success',generation_model:'image-model'};
      window.efficientQuotes=[];
      const item={id:'candidate',title:'完整创作提示词',prompt:'第一行：海盐香氛海报\n第二行：保持主体清晰\n第三行：预留标题空间\n第四行：使用冷色调',source:'我的素材',category:'海报',tags:[]};
      createRoot(document.getElementById('root')).render(React.createElement(TooltipProvider,null,React.createElement('main',{style:{maxWidth:420,padding:16}},
        React.createElement(CanvasAgentGenerationResults,{review:{id:'efficient',choice:'generate',items:[{node,result:node}]},nodes:[],onAddReference:value=>window.efficientQuotes.push(value.url)}),
        React.createElement(CanvasAgentPromptSearch,{entry:{id:'search',type:'operation',status:'success',kind:'read',tool:{name:'search_prompts',input:{},output:{items:[item],total:1}}},onUsePrompt:value=>window.efficientQuotes.push(value)})
      )));
    });
    const card=page.locator('[data-agent-generation-result="efficient"]');
    await card.locator('img[src*="efficiency-thumbnail"]').waitFor();
    await card.locator('[data-agent-media-info]').getByText(/4096 × 4096/).waitFor();
    assert.equal(requests.filter(url=>url.includes('efficiency-original')).length,0,'Card must not fetch the original');
    await card.getByRole('button',{name:'加入参考',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>window.efficientQuotes),['/api/efficiency-original.png']);
    await card.getByRole('button',{name:'预览高分辨率成品',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'图片预览',exact:true});
    await dialog.locator('img[src*="efficiency-original"]').waitFor();
    await page.keyboard.press('Escape');
    const downloaded=page.waitForEvent('download');
    await card.getByRole('button',{name:'下载',exact:true}).click();
    assert.equal((await downloaded).suggestedFilename(),'高分辨率成品.png');
    const prompt=page.locator('[data-agent-prompt-candidate="candidate"]');
    assert.equal(await prompt.locator('p').filter({hasText:'第一行：'}).count(),1);
    await prompt.getByRole('button',{name:'查看提示词',exact:true}).click();
    assert.equal(await prompt.locator('p').filter({hasText:'第一行：'}).count(),1);
    await prompt.getByRole('button',{name:'引用到输入框',exact:true}).click();
    assert.match((await page.evaluate(()=>window.efficientQuotes)).at(-1),/第四行：使用冷色调/);
    if(screenshots)await page.screenshot({path:`${screenshots}/agent-thumbnails-and-prompts.png`});
    await prompt.getByRole('button',{name:'收起提示词',exact:true}).click();
    assert.equal(await prompt.locator('p').filter({hasText:'第一行：'}).count(),1);
    await page.setViewportSize({width:390,height:844});
    assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.ok(await prompt.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.deepEqual(errors,[]);
    console.log('PASS: thumbnail-only card loading, original preview/download/reference, original dimensions and nonduplicated expandable prompt');
  } finally {await context.close();}
}


async function verifyAttachmentThumbnails() {
  const context = await browser.newContext({ viewport: { width: 1100, height: 960 }, colorScheme: "dark" });
  const page = await context.newPage(), requests = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(30000);
  await context.route(url => url.origin === new URL(baseURL).origin && !url.pathname.startsWith("/api/") && url.pathname !== "/__reference-thumbnails", async route => route.fulfill({ response: await route.fetch({ maxRetries: 2 }) }));
  const pixels = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQZkAAAAASUVORK5CYII=", "base64");
  try {
    await page.route("**/__reference-thumbnails", route => route.fulfill({ contentType: "text/html", body: '<html class="dark"><head><link rel="stylesheet" href="/src/app/globals.css"></head><body><div id="root"></div></body></html>' }));
    await page.route("**/api/reference-thumbnail-*", route => { requests.push(route.request().url()); return route.fulfill({ contentType: "image/png", body: pixels }); });
    await page.route("**/api/profile/**", route => route.fulfill({ json: { preferences: {}, data: [] } }));
    await page.goto(`${baseURL}/__reference-thumbnails`);
    await page.evaluate(async () => {
      const RefreshRuntime = (await import("/@react-refresh")).default;
      RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => value => value; window.__vite_plugin_react_preamble_installed__ = true;
      const React = (await import("/node_modules/.vite/deps/react.js")).default;
      const { createRoot } = (await import("/node_modules/.vite/deps/react-dom_client.js")).default;
      const { TooltipProvider } = await import("/src/components/ui/tooltip.tsx");
      const { CanvasAgentAttachments } = await import("/src/app/canvas/canvas-agent-attachments.tsx");
      const { CanvasAgentPromptContent, CanvasAgentPromptChipInput } = await import("/src/app/canvas/canvas-agent-prompt-chip-input.tsx");
      const { CanvasAgentGenerationReview } = await import("/src/app/canvas/canvas-agent-generation-review.tsx");
      const { RelayTokenPreferencesContext } = await import("/src/lib/use-relay-token-preferences.ts");
      const e = React.createElement;
      const attachment = { id: "attachment", source: "attachment", type: "image", title: "高清附件", url: "/api/reference-thumbnail-attachment-original.png", thumbnailUrl: "/api/reference-thumbnail-small.png" };
      const reference = { id: "reference", nodeID: "reference", kind: "image", label: "图片1", title: "高清参考图", active: true, previewURL: "/api/reference-thumbnail-node-original.png", thumbnailURL: "/api/reference-thumbnail-small.png" };
      const refNode = { id: "reference", type: "image", title: "高清参考图", url: reference.previewURL, thumbnail_url: reference.thumbnailURL, x: 0, y: 0, width: 100, height: 100 };
      const output = { id: "output", type: "image", title: "新海报", prompt: "参考图片制作海报", x: 200, y: 0, width: 100, height: 100, generation_model: "image-a", generation_count: 1 };
      window.thumbnailActions = 0;
      function App() {
        const [value, setValue] = React.useState("参考 @图片1");
        return e(TooltipProvider, null, e("main", { id: "reference-thumbnails", style: { maxWidth: 460, padding: 16, display: "grid", gap: 16 } },
          e("section", { id: "message-attachments" }, e("h3", null, "消息附件"), e(CanvasAgentAttachments, { attachments: [attachment] })),
          e("section", { id: "inline-reference" }, e("h3", null, "消息内引用"), e(CanvasAgentPromptContent, { value: "参考 @图片1", references: [reference] })),
          e("section", { id: "reference-composer" }, e("h3", null, "输入框引用与附件"), e(CanvasAgentPromptChipInput, { value, onChange: setValue, references: [reference], attachments: [attachment], onSubmit: () => window.thumbnailActions++ })),
          e("section", { id: "review-reference" }, e(RelayTokenPreferencesContext.Provider, { value: { isReady: true, tokenNames: { text: [], image: [], video: [], audio: [] }, modelsByToken: {}, failedModelTokenNames: [], tokenNameForModel: () => "", nextTokenNameForModel: () => "", setTokenNames: async () => {}, refreshTokenModels() {} } }, e(CanvasAgentGenerationReview, { active: true, nodeIDs: ["output"], nodes: [refNode, output], connections: [{ id: "edge", from_node_id: "reference", to_node_id: "output" }], mediaModels: { image: { options: ["image-a"] }, video: { options: [] } }, audioModels: [], generation: { imageModel: "image-a" }, busy: false, onChange() {}, onPersist: async () => {}, onAnswer: () => { window.thumbnailActions++; return true; } }))),
          e("section", { id: "plain-attachment" }, e(CanvasAgentAttachments, { attachments: [{ ...attachment, id: "plain", title: "无缩略图附件", thumbnailUrl: undefined, url: "/api/reference-thumbnail-plain-original.png" }] }))
        ));
      }
      createRoot(document.getElementById("root")).render(e(App));
    });
    for (const selector of ["#message-attachments", "#inline-reference", "#reference-composer", "#review-reference"]) {
      await page.locator(`${selector} img[src*="reference-thumbnail-small"]`).first().waitFor().catch(async error => { console.error({ errors, body: await page.locator("body").innerText() }); throw error; });
    }
    await page.locator('#plain-attachment img[src*="plain-original"]').waitFor();
    assert.equal(requests.filter(url => /(?:attachment|node)-original/.test(url)).length, 0, "Small chips must not fetch available originals");
    if (screenshots) await page.locator("#reference-thumbnails").screenshot({ path: `${screenshots}/agent-reference-thumbnails.png` });
    for (const [selector, name, original] of [
      ["#message-attachments", "预览附件 高清附件", "attachment-original"],
      ["#inline-reference", "预览附件 图片1", "node-original"],
      ["#reference-composer", "预览附件 高清附件", "attachment-original"],
      ["#review-reference", "预览附件 参考图 1", "node-original"],
    ]) {
      await page.locator(selector).getByRole("button", { name, exact: true }).click();
      await page.getByRole("dialog", { name: "图片预览", exact: true }).locator(`img[src*="${original}"]`).waitFor();
      await page.keyboard.press("Escape");
    }
    await page.setViewportSize({ width: 390, height: 1000 });
    assert.ok(await page.locator("#reference-thumbnails").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(await page.evaluate(() => window.thumbnailActions), 0);
    assert.deepEqual(errors, []);
    console.log("PASS: message, inline, composer and confirmation references load thumbnails and preview original images; images without thumbnails remain usable and previewing never generates");
  } finally { await context.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); }
}
