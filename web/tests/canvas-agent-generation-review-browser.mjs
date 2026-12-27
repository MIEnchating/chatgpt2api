import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const baseURL = process.env.CANVAS_BENCHMARK_URL || "http://127.0.0.1:8002";
const stamp = "2026-12-02T00:00:00Z";
const screenshotDir = process.env.CANVAS_REVIEW_SCREENSHOTS;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

async function fixture({ six = false, questions, library = false, running = false, manual = false, reconnect = false, mobile = false, idle = false, config = {}, contextUsage, replyText, usageHistory = false, compactUsage = false, historyOrdering = false, workflowProgress = false, blankSession = false, longHistory = false, titleFailure = false, panelWidth = 420, viewport = { width: 1440, height: 960 } } = {}) {
  const context = await browser.newContext({ viewport, colorScheme: "dark", isMobile: mobile, hasTouch: mobile });
  // Keep Vite assets real while isolating module loads from host Docker network changes.
  await context.route(url => url.origin === new URL(baseURL).origin && !/^\/(api|auth)\//.test(url.pathname), async route => {
    const response = await route.fetch({ maxRetries: 2 });
    await route.fulfill({ response });
  });
  const page = await context.newPage(), errors = [], requests = [], consoleErrors = [];
  page.setDefaultTimeout(30000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
  const node = { id: "poster", type: "image", title: "海报主视觉", prompt: "海盐香氛产品海报", x: 120, y: 160, width: 280, height: 280, scale_x: 1, scale_y: 1, generation_model: "image-a", generation_size: "1024x1024", generation_count: 1, generation_status: "idle" };
  const question = { id: "review", kind: "confirmation", purpose: "workflow_review", question: "确认这些提示词后生成？", reason: "系列提示词已准备好", options: ["确认审核并生成（推荐）", "暂不生成，保留提示词"], nodeIds: [node.id], request: "创建海报" };
  const state = { phase: "intake", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [], ...(!running && !manual && !idle ? { pendingQuestion: question } : {}) };
  const session = { id: "session", title: "生成确认", createdAt: stamp, updatedAt: stamp, engine: "native", agentState: state, ...(contextUsage ? { contextUsage } : {}), messages: [{ id: "user", role: "user", text: "创建海报", status: "success" }, { id: "assistant", role: "assistant", text: running ? "正在准备" : "请核对生成内容", status: running ? "running" : "waiting", replyToMessageID: "user" }], protocolMessages: [{ role: "user", content: "创建海报", id: "user" }, ...(manual ? [{ role: "assistant", content: "", toolCalls: [{ id: "create", name: "generate_image", arguments: {} }] }, { role: "tool", name: "generate_image", toolCallId: "create", content: JSON.stringify({ ok: true, nodeId: "poster", status: "idle", submitted: false }) }] : [])] };
  if (questions) {
    const args = { kind: "clarification", question: "确认海报需求", reason: "这些选择会影响海报的构图与配色。", options: [], questions };
    session.agentState.pendingQuestion = { ...args, id: "brief", request: "创建海报" };
    session.messages[1].trace = [{ id: "brief", type: "question", question: args.question }];
    session.protocolMessages.push({ role: "assistant", content: "", toolCalls: [{ id: "brief", name: "ask_user_question", arguments: args }] });
  }
  let doc = { id: "canvas-review-fixture", version: 1, revision: 1, title: "生成审核验收", updated_at: stamp, viewport: { zoom: 1, x: 0, y: 0 }, nodes: [node], connections: [], agent_sessions: [session], active_agent_session_id: session.id, agent_panel: { open: true, width: panelWidth, mode: "docked" }, agent_config: { textModel: "text-model" }, ...(running ? { agent_run: { id: "running-fixture", sessionId: session.id, assistantId: "assistant", engine: "langgraph", status: "running", updatedAt: stamp } } : {}) };
  if (six) doc.nodes.push({ id: "writing", type: "text", x: 470, y: 160, width: 340, height: 240, scale_x: 1, scale_y: 1, title: "海报文案", generation_text_model: "text-model", composer_content: "为海盐香氛写一句海报文案" });
  if (usageHistory) {
    session.messages = Array.from({ length: 50 }, (_, index) => [
      { id:`history-user-${index}`,role:"user",text:`历史请求 ${index}`,status:"success" },
      { id:`history-assistant-${index}`,role:"assistant",text:`历史回答 ${index}`,status:"success",modelAttempts:[{runId:`run-${index}`,requestId:`request-${index}`,step:1,attempt:1,purpose:"turn",status:"success",usage:{input_tokens:100,output_tokens:10,cache_read_tokens:50}}] },
    ]).flat();
  }
  if (historyOrdering) {
    session.title = "较早对话";
    session.updatedAt = "2026-12-01T00:00:00Z";
    const recent = structuredClone(session);
    recent.id = "recent-session"; recent.title = "较新对话"; recent.updatedAt = "2026-12-02T00:00:00Z";
    doc.agent_sessions.push(recent);
    doc.nodes[0] = { ...node, url: "/api/review-image/retained-result.png", generation_status: "success" };
  }
  const other = { ...structuredClone(doc), id: "canvas-other-fixture", title: "另一个画布", agent_run: undefined, nodes: [], agent_sessions: [{ ...structuredClone(session), messages: [{ id: "other-message", role: "assistant", status: "success", text: "另一个画布的独立内容" }], agentState: { ...state, pendingQuestion: undefined } }] };
  doc.agent_config = { ...doc.agent_config, ...config };
  if (idle) {
    session.messages.at(-1).status = "success";
    if (!usageHistory) session.messages.at(-1).modelAttempts = [
      { runId: "fixture", requestId: "first", step: 1, attempt: 1, purpose: "turn", status: "success", usage: { input_tokens: 1000, output_tokens: 200, cache_read_tokens: 500 } },
      { runId: "fixture", requestId: "summary", step: 2, attempt: 1, purpose: "summary", status: "success", usage: { input_tokens: 1000, output_tokens: 100, cache_read_tokens: 500 } },
    ];
  }
  if (workflowProgress) session.messages.at(-1).workflowRuns = [{ id: "workflow-fixture", rootNodeId: "poster", status: "error", members: [
    { nodeId: "brief", title: "创意 brief | 蓝调灯塔", status: "success" },
    { nodeId: "story", title: "三段式分镜 | 15秒连续摄影", status: "success" },
    { nodeId: "poster", title: "蓝调灯塔 | 15秒品牌成片", status: "error" },
  ] }];
  if (compactUsage) session.messages.at(-1).modelAttempts = [{ runId: "fixture", requestId: "compact-usage", step: 1, attempt: 1, purpose: "turn", status: "success", outputDurationMs: 26007, usage: { input_tokens: 565945, output_tokens: 1381, reasoning_tokens: 0, cache_read_tokens: 435212 } }];
  if (replyText !== undefined) session.messages.at(-1).text = replyText;
  if (blankSession) { session.messages = []; session.protocolMessages = []; session.title = "新对话"; }
  if (longHistory) {
    session.title = "蓝调灯塔产品短片：" + "这是一个非常长的对话标题".repeat(12);
    session.messages[0].text = "请直接完成蓝调灯塔海盐香氛品牌短片项目。".repeat(50);
    session.messages.at(-1).text = "回复中包含超长文本用来验证摘要的截断和按钮位置。".repeat(50);
    doc.agent_session_summaries = [{ id: session.id, title: session.title, message_count: 2, created_at: stamp, updated_at: stamp, prompt_preview: session.messages[0].text, response_preview: session.messages.at(-1).text, content_hash: "history-fixture", turn_count: 2, elapsed_ms: 543000, operation_count: 19 }];
  }
  if (mobile) {
    session.agentState.pendingQuestion = undefined;
    session.messages = [{ id: "welcome", role: "assistant", text: "请上传参考并描述海报要求", status: "success" }];
    session.protocolMessages = [];
  }
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQZkAAAAASUVORK5CYII=", "base64");
  let saveGate, runGate, uploadGate, titleGate;
  let failedUploads = new Set();
  let saveFailure = false, assetFailure = true, generatedTask;
  const savedAssets = six ? [{ id: "copy", kind: "text", title: "香氛素材", content: "海盐与松木", tags: [], visibility: "private", createdAt: stamp, updatedAt: stamp }] : [];
  await context.exposeBinding("recordReviewStream", (_, event) => requests.push(event));
  await page.route(url => /^\/(api|auth)\//.test(url.pathname), async route => {
    const req = route.request(), { pathname } = new URL(req.url());
    if (pathname.startsWith("/api/review-image/")) return route.fulfill({ contentType: "image/png", body: png });
    let body = { items: [], config: {}, preferences: {} };
    if (six && pathname === "/api/profile/agent-skills") body = { items: ["品牌文案", "摄影指导"].map((name, i) => ({ id: "skill-" + i, name, enabled: true, scope: "personal", description: i ? "分析构图和灯光" : "根据品牌调性撰写短句" })) };
    if (pathname === "/auth/session") body = { credential_id: "mock-review", role: "admin", subject_id: "review", name: "审核验收", menus: [] };
    if (pathname === "/api/profile/image-generation-preferences") body = { preferences: { default_text_model: "text-model", default_text_relay_token_names: ["fixture"], default_image_model: "image-a", default_image_relay_token_names: ["fixture"] } };
    if (pathname === "/api/profile/upstream-models") body = { data: ["text-model", "gpt-6.1-sol", "gpt-5", "image-a", "image-b"].map(id => ({ id })) };
    if (pathname === "/api/model-config") body = { config: { text_models: ["text-model", "gpt-6.1-sol", "gpt-5"], canvas_reasoning_efforts: { "gpt-6.1-sol": ["low", "medium", "high"], "gpt-5": ["low", "high"] }, image_models: ["image-a", "image-b"], video_models: [], audio_models: [], video_model_contracts: [], image_model_definitions: [] } };
    if (pathname === "/api/canvas") {
      if (reconnect) requests.push({ kind: "canvas", method: req.method(), query: new URL(req.url()).search, project: req.method() === "POST" ? req.postDataJSON().project_id : undefined });
      if (req.method() === "PUT") {
        requests.push({ kind: "save", body: req.postDataJSON() });
        if (saveGate) await saveGate.promise;
        if (saveFailure === true) return route.fulfill({ status: 500, json: { error: "验收模拟保存失败" } });
        doc = { ...req.postDataJSON(), revision: doc.revision + 1 };
        if (saveFailure === "after-save") return route.fulfill({ status: 500, json: { error: "模拟消息已保存但回执失败" } });
      }
      const selected = req.method() === "POST" ? req.postDataJSON().project_id : new URL(req.url()).searchParams.get("project_id");
      const current = selected === other.id ? other : doc;
      body = { document: current, projects: [doc, ...(reconnect ? [other] : [])].map(item => ({ id: item.id, title: item.title, revision: item.revision, node_count: item.nodes.length })), active_project_id: current.id };
    }
    if (pathname === "/api/canvas/agent-history") {
      body = { session: doc.agent_sessions.find(session => session.id === new URL(req.url()).searchParams.get("session_id")), revision: doc.revision };
    }
    if (pathname === "/api/canvas/agent-runs" && req.method() === "POST") {
      const run = req.postDataJSON(); requests.push({ kind: "run", body: run });
      if (runGate) await runGate.promise;
      const active = doc.agent_sessions.find(item => item.id === run.sessionId);
      if (active.pendingModelChanges?.runId === run.id) {
        active.modelChanges = [...active.modelChanges ?? [], ...active.pendingModelChanges.changes];
        delete active.pendingModelChanges;
      }
      doc = { ...doc, revision: doc.revision + 1, agent_run: { id: run.id, sessionId: run.sessionId, assistantId: run.assistantId, engine: "langgraph", status: "success", updatedAt: stamp }, agent_sessions: doc.agent_sessions.map(item => ({ ...item, agentState: { ...item.agentState, pendingQuestion: undefined, ...(run.mediaGenerationChoice ? { mediaGenerationDeferred: run.mediaGenerationChoice === "defer" } : {}) }, messages: item.messages.map(message => ({ ...message, status: "success" })) })) };
      if (mobile) {
        const active = doc.agent_sessions[0], reply = active.messages.find(message => message.id === run.assistantId);
        if (requests.filter(item => item.kind === "run").length === 1) {
          active.agentState.pendingQuestion = question;
          reply.status = "waiting"; reply.text = "请核对参考和生成内容";
          const references = active.messages.flatMap(message => message.references || []);
          doc.nodes[0] = { ...doc.nodes[0], generation_count: 2, generation_reference_urls: run.references.map(item => {
            const saved = references.find(reference => reference.id === item.id);
            assert.ok(saved?.url, "The fixture must resolve submitted reference IDs from the saved conversation");
            return saved.url;
          }) };
        } else {
          const confirmed = { ...doc.nodes[0] };
          const result = { ...confirmed, generation_status: "success", task_id: "mobile-original", url: "/api/review-image/result.png", natural_width: 1024, natural_height: 1024 };
          doc.nodes[0] = result;
          reply.text = "海报部分完成";
          reply.generationReviews = [{ id: "mobile-review", choice: "generate", items: [{ node: confirmed, result, submittedAt: stamp, slots: [{ index: 0, status: "success", node: result }, { index: 1, status: "error", error: "模拟第二张生成失败" }] }] }];
        }
      }
      body = { document: doc };
    }
    if (pathname === "/api/canvas/agent-runs" && req.method() === "DELETE") requests.push({ kind: "stop" });
    if (pathname === "/api/files" && req.method() === "POST") {
      const filename = req.postData()?.match(/filename="([^"]+)"/)?.[1];
      requests.push({ kind: "upload", filename });
      if (uploadGate) await uploadGate.promise;
      if (failedUploads.has(filename) || failedUploads.has(requests.filter(item => item.kind === "upload").length)) return route.fulfill({ status: 500, json: { detail: "模拟图片上传失败" } });
      body = { object: { url: "/api/review-image/reference.png", storageKey: "fixture-reference", mimeType: "image/png", width: 1, height: 1, bytes: png.length } };
    }
    if (pathname === "/api/profile/assets") {
      if (req.method() === "POST") {
        requests.push({ kind: "asset" });
        if (assetFailure) return route.fulfill({ status: 500, json: { error: "模拟手机保存资产失败" } });
        const asset = req.postDataJSON().item; savedAssets.push(asset); body = { item: asset };
      } else body = { items: savedAssets };
    }
    if (pathname === "/api/creation-tasks/chat-completions") {
      const input = req.postDataJSON(); requests.push({ kind: "title", body: input });
      if (titleGate) await titleGate.promise;
      body = { id: input.client_task_id, status: titleFailure ? "error" : "success", data: titleFailure ? [] : [{ text_response: "蓝调灯塔品牌短片" }] };
    }
    if (pathname === "/api/creation-tasks/image-edits" || pathname === "/api/creation-tasks/image-generations") {
      const raw = req.postData(); requests.push({ kind: "media", body: raw });
      const id = raw?.match(/name="client_task_id"\r\n\r\n([^\r]+)/)?.[1] || req.postDataJSON().client_task_id;
      const count = Number(raw?.match(/name="n"\r\n\r\n([^\r]+)/)?.[1] || req.postDataJSON()?.n);
      assert.equal(count, 1, "Mobile retry must submit only the failed image");
      generatedTask = { id, status: "success", mode: "generation", progress: 100, output_statuses: ["success"], data: [{ url: "/api/review-image/retry-0.png", storageKey: "mobile-retry-0", width: 1024, height: 1024 }] };
      body = generatedTask;
    }
    if (pathname === "/api/creation-tasks/events") return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "snapshot", items: generatedTask ? [generatedTask] : [], deleted_ids: [] })}\n\n` });
    if (pathname === "/api/creation-tasks") body = { items: generatedTask ? [generatedTask] : [], missing_ids: [] };
    assert.ok(!/image-generations|video-generations|audio-generations/.test(pathname) || mobile && pathname === "/api/creation-tasks/image-generations", "Only the isolated mobile image fixture may submit media requests");
    await route.fulfill({ json: body });
  });
  if (running) await page.addInitScript(({ doc, reconnect }) => {
    const fetch = window.fetch.bind(window);
    window.fetch = (request, options) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      if (url.pathname !== "/api/canvas/agent-runs" || url.searchParams.get("run_id") !== doc.agent_run.id || options?.method === "DELETE") return fetch(request, options);
      const attempt = Number(sessionStorage.getItem("review-stream-attempt") || 0) + 1;
      sessionStorage.setItem("review-stream-attempt", String(attempt));
      void window.recordReviewStream({ kind: "stream", attempt, project: url.searchParams.get("project_id"), run: url.searchParams.get("run_id") });
      options?.signal?.addEventListener("abort", () => { void window.recordReviewStream({ kind: "detach", attempt }); }, { once: true });
      const encoder = new TextEncoder();
      return Promise.resolve(new Response(new ReadableStream({ start(controller) {
        const push = document => controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "snapshot", document })}\n\n`));
        push(doc);
        if (reconnect && attempt === 1) { controller.close(); return; }
        if (reconnect) {
          const resumed = structuredClone(doc); resumed.revision++;
          resumed.agent_sessions[0].messages.at(-1).text = "连接已恢复，继续观察原任务";
          push(resumed);
        }
        window.updateReviewReply = (patch, status = "running") => {
          Object.assign(doc.agent_sessions[0].messages.at(-1), patch);
          doc.agent_run.status = status;
          doc.revision++;
          push(structuredClone(doc));
        };
        window.finishReviewRun = () => {
          const complete = structuredClone(doc); complete.revision += 2;
          complete.agent_run.status = "success"; complete.agent_run.updatedAt = "2026-12-02T00:01:00Z";
          complete.agent_sessions[0].messages.at(-1).status = "success";
          push(complete); controller.close();
        };
      } }), { headers: { "Content-Type": "text/event-stream" } }));
    };
  }, { doc, reconnect });
  await page.goto(library ? `${baseURL}/canvas` : `${baseURL}/canvas/${doc.id.slice("canvas-".length)}`, { waitUntil: "domcontentloaded" });
  await (library ? page.getByRole("button", { name: "Agent", exact: true }) : page.locator(questions ? "[data-agent-answer-input]" : "[data-agent-send]")).waitFor().catch(async error => {
    console.error({ errors, consoleErrors, text: (await page.locator("body").innerText()).slice(-3500) });
    throw error;
  });
  return { context, page, errors, consoleErrors, requests, png, savedAssets, pauseTitles: () => { let release; const promise = new Promise(resolve => { release = resolve; }); titleGate = { promise }; return () => { titleGate = undefined; release(); }; }, failUploadAt: names => { failedUploads = new Set(names); }, pauseUploads: () => { let release; const promise = new Promise(resolve => { release = resolve; }); uploadGate = { promise }; return () => { uploadGate = undefined; release(); }; }, pauseRuns: () => { let release; const promise = new Promise(resolve => { release = resolve; }); runGate = { promise }; return () => { runGate = undefined; release(); }; }, pauseSaves: () => { let release; const promise = new Promise(resolve => { release = resolve; }); saveGate = { promise }; return () => { saveGate = undefined; release(); }; }, setSaveFailure: value => { saveFailure = value; }, setAssetFailure: value => { assetFailure = value; } };
}

async function verifyQuestionBatch() {
  const questions = [
    { question: "生成图片的使用场景", options: ["线下展览", "社交媒体"] },
    { question: "画面中需要出现的元素", options: [] },
    { question: "你更喜欢哪种视觉风格", options: ["极简留白", "复古胶片", "自然光摄影", "手绘插画"] },
  ];
  const { page, context, requests, errors } = await fixture({ questions, panelWidth: 460 });
  try {
    const form = page.locator("[data-agent-answer-input]");
    const answer = form.getByRole("textbox");
    const composer = page.locator("[data-agent-input-area] > [data-agent-composer]");
    assert.equal(await composer.isVisible(), false);
    await page.getByRole("button", { name: "补充素材或直接回复" }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("contenteditable") === "true");
    await page.getByRole("button", { name: "收起输入框" }).click();
    assert.equal(await composer.isVisible(), false);
    await form.getByRole("radio").first().click();
    await page.keyboard.press("2");
    assert.equal(await answer.inputValue(), "社交媒体");
    await form.getByRole("button", { name: "下一题" }).click();
    await form.getByRole("button", { name: "跳过" }).click();
    await answer.fill("自然光摄影，保留一些留白");
    await page.getByRole("button", { name: "上一题", exact: true }).click();
    await form.getByRole("button", { name: "撤销跳过" }).waitFor();
    await form.getByRole("button", { name: "下一题" }).click();
    assert.equal(await answer.inputValue(), "自然光摄影，保留一些留白");
    assert.equal(await page.locator("[data-agent-question-record]").count(), 0);
    assert.equal(requests.filter(item => item.kind === "run").length, 0);
    await answer.focus();
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/questions-canvas.png`, clip: { x: 960, y: 0, width: 480, height: 960 } });
    const submitted = page.waitForResponse(response => new URL(response.url()).pathname === "/api/canvas/agent-runs" && response.request().method() === "POST");
    await form.getByRole("button", { name: "发送" }).click();
    await submitted;
    await form.waitFor({ state: "hidden" });
    await composer.waitFor();
    const runs = requests.filter(item => item.kind === "run");
    assert.equal(runs.length, 1);
    assert.equal(runs[0].body.userText, "生成图片的使用场景\n社交媒体\n\n画面中需要出现的元素\n已跳过\n\n你更喜欢哪种视觉风格\n自然光摄影，保留一些留白");
    assert.equal(runs[0].body.mediaGenerationChoice, undefined);
    const record = page.locator("[data-agent-question-record]");
    await record.waitFor();
    assert.equal(await record.count(), 1);
    assert.equal(await record.locator("xpath=ancestor::*[@data-agent-task-process]").count(), 0);
    assert.deepEqual(await record.locator("[data-agent-question-prompt]").allTextContents(), questions.map(q => q.question));
    assert.deepEqual(await record.locator("[data-agent-question-answer]").allTextContents(), ["社交媒体", "已跳过", "自然光摄影，保留一些留白"]);
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/questions-answered.png`, clip: { x: 960, y: 0, width: 480, height: 960 } });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

async function verifySubmissionAndCumulativeUsage() {
  const f = await fixture({idle:true});
  try {
    const {page,requests} = f;
    const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
    await editor.fill("保存之前保留我的草稿");
    const release = f.pauseSaves();
    await page.locator("[data-agent-send]").click();
    await page.getByText("正在保存消息",{exact:true}).waitFor();
    assert.equal(await editor.innerText(),"保存之前保留我的草稿");
    assert.equal(await page.locator("[data-agent-task]").last().locator("[data-agent-task-process]").count(),0,"Saving is not displayed as model execution");
    assert.equal(requests.filter(item=>item.kind === "run").length,0);
    if (screenshotDir) await page.screenshot({path:`${screenshotDir}/agent-saving-message.png`});
    await page.getByRole("button",{name:"取消发送",exact:true}).click();
    release();
    await page.getByText("发送已取消，输入草稿已保留，尚未请求模型。",{exact:true}).waitFor();
    assert.equal(requests.filter(item=>item.kind === "run" || item.kind === "stop").length,0);
    assert.equal(await editor.innerText(),"保存之前保留我的草稿");
    await page.waitForFunction(()=>!document.querySelector('button[aria-label="新对话"]')?.disabled);
    f.setSaveFailure(true);
    await editor.fill("保存失败也要保留草稿");
    await page.locator("[data-agent-send]").click();
    await page.getByText(/消息尚未发送，草稿已保留/).first().waitFor();
    assert.equal(await editor.innerText(),"保存失败也要保留草稿");
    assert.equal(requests.filter(item=>item.kind === "run").length,0);
    f.setSaveFailure(false);
    await page.waitForFunction(()=>!document.querySelector('button[aria-label="新对话"]')?.disabled);
    const releaseRun = f.pauseRuns();
    await page.locator("[data-agent-send]").click();
    await page.getByText("正在提交请求",{exact:true}).waitFor();
    assert.equal(await editor.innerText(),"");
    await page.getByRole("button",{name:"暂停执行",exact:true}).waitFor();
    releaseRun();
    await page.waitForFunction(()=>!document.querySelector('button[aria-label="新对话"]')?.disabled);
    assert.equal(requests.filter(item=>item.kind === "run").length,1);
    assert.equal(await editor.innerText(),"");
    assert.deepEqual(f.errors,[]);
  } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }
  const long = await fixture({idle:true,usageHistory:true});
  try {
    const {page}=long;
    assert.ok(await page.locator('[data-agent-message]').count()<100,"History must be windowed during this check");
    await page.getByRole("button",{name:"查看上下文",exact:true}).click();
    const usage=page.getByRole("group",{name:"当前对话累计用量",exact:true});
    await usage.getByLabel("输入 5000 Token",{exact:true}).waitFor();
    await usage.getByLabel("输出 500 Token",{exact:true}).waitFor();
    await usage.getByLabel("缓存命中率 50.0%",{exact:true}).waitFor();
    if (screenshotDir) await page.screenshot({path:`${screenshotDir}/agent-session-usage.png`});
    await page.keyboard.press("Escape");
    await page.reload();
    await page.getByRole("button",{name:"查看上下文",exact:true}).click();
    await usage.getByLabel("输入 5000 Token",{exact:true}).waitFor();
    assert.deepEqual(long.errors,[]);
  } finally { await long.context.unrouteAll({ behavior: "ignoreErrors" }); await long.context.close(); }
  console.log("PASS: pre-dispatch save cancellation and save failure preserve the draft without model submission; cumulative usage includes unmounted history and survives reload");
}

async function verifyModelSettings() {
  const f = await fixture({ idle: true, config: { textModel: "gpt-6.1-sol", textStreaming: false, modelSettings: { "gpt-6.1-sol": { callMethodId: "text-chat" } } }, contextUsage: { model: "gpt-6.1-sol", inputTokens: 60000, usedTokens: 60000, maxTokens: 365600, compacting: false, basis: "compression-budget" } });
  try {
    const { page, requests } = f;
    const usage = page.getByRole("group", { name: "本轮用量", exact: true });
    await usage.getByLabel("输入 2000 Token", { exact: true }).waitFor();
    await usage.getByLabel("输出 300 Token", { exact: true }).waitFor();
    await usage.getByLabel("缓存命中率 50.0%", { exact: true }).waitFor();
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/agent-turn-usage.png` });
    await page.getByRole("button", { name: /^模型与思考强度：/ }).click();
    await page.getByRole("slider", { name: "思考强度", exact: true }).waitFor();
    const saved = page.waitForResponse(response => response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/canvas");
    await page.getByRole("button", { name: "高", exact: true }).click();
    await saved;
    await page.keyboard.press("Escape");
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/agent-reasoning-settings.png` });
    await page.getByRole("button", { name: "查看上下文", exact: true }).click();
    const budget = page.getByLabel("上下文预算（Token）", { exact: true });
    await budget.fill("1");
    assert.equal(await page.getByRole("button", { name: "保存预算", exact: true }).isDisabled(), true);
    await budget.fill("64000");
    const budgetSaved = page.waitForResponse(response => response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/canvas");
    void budgetSaved.catch(() => {});
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/budget-before-save.png` });
    await page.getByRole("button", { name: "保存预算", exact: true }).click();
    await budgetSaved;
    await page.getByText("整理阈值：51,200 Token", { exact: true }).waitFor();
    const toggleSave = page.waitForResponse(response => response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/canvas");
    await page.getByRole("switch", { name: "自动整理上下文", exact: true }).click();
    await toggleSave;
    assert.equal(await page.getByRole("switch", { name: "自动整理上下文", exact: true }).isChecked(), false);
    await page.getByText("自动整理已关闭，接近预算时请手动整理。", { exact: false }).waitFor();
    await page.getByText("上下文已接近预算，自动整理已关闭，请在上下文面板中手动整理。", { exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "run").length, 0);
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/agent-context-budget.png` });
    await page.setViewportSize({ width: 390, height: 600 });
    await page.getByRole("button", { name: "恢复默认", exact: true }).scrollIntoViewIfNeeded();
    const bounds = await page.getByRole("button", { name: "恢复默认", exact: true }).boundingBox();
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 600);
    const scrollBounds = await page.locator('[data-slot="popover-content"]').filter({ has: budget }).evaluate(el => {
      const outer = el.getBoundingClientRect();
      return [...el.querySelectorAll('[data-slot="scroll-area"],[data-slot="scroll-area-scrollbar"]')].map(node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, outerLeft: outer.left, outerRight: outer.right }; });
    });
    assert.ok(scrollBounds.length > 0);
    assert.ok(scrollBounds.every(item => item.left >= item.outerLeft - 1 && item.right <= item.outerRight + 1), 'context scrollbars stay inside the popup');
    assert.ok(await budget.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(await page.locator('[aria-label="本轮用量"]').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/agent-context-budget-mobile.png` });
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1440, height: 960 });
    if (!await page.getByRole("button", { name: "Agent 对话模型", exact: true }).isVisible()) await page.getByRole("button", { name: /^模型与思考强度：/ }).click();
    await page.getByRole("button", { name: "Agent 对话模型", exact: true }).click();
    const switchSaved = page.waitForResponse(response => response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/canvas");
    await page.getByRole("option").filter({ has: page.getByText("gpt-5", { exact: true }) }).click();
    await switchSaved;
    await page.getByRole("button", { name: "查看上下文", exact: true }).click();
    assert.equal(await budget.inputValue(), "457000");
    assert.equal(await page.getByRole("switch", { name: "自动整理上下文", exact: true }).isChecked(), true);
    const secondSaved = page.waitForResponse(response => response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/canvas");
    await page.getByRole("button", { name: "128k", exact: true }).click();
    await secondSaved;
    await page.keyboard.press("Escape");
    assert.match(await page.getByRole("button", { name: /^模型与思考强度：/ }).innerText(), /低/);
    await page.getByRole("button", { name: /^模型与思考强度：/ }).click();
    const effortSaved = page.waitForResponse(response => response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/canvas");
    await page.getByRole("button", { name: "高", exact: true }).click();
    await effortSaved;
    if (!await page.getByRole("button", { name: "Agent 对话模型", exact: true }).isVisible()) await page.getByRole("button", { name: /^模型与思考强度：/ }).click();
    await page.getByRole("button", { name: "Agent 对话模型", exact: true }).click();
    const backSaved = page.waitForResponse(response => response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/canvas");
    await page.getByRole("option").filter({ has: page.getByText("gpt-6.1-sol", { exact: true }) }).click();
    await backSaved;
    await page.reload();
    await page.getByRole("button", { name: "查看上下文", exact: true }).click();
    assert.equal(await budget.inputValue(), "64000");
    assert.equal(await page.getByRole("switch", { name: "自动整理上下文", exact: true }).isChecked(), false);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "模型与思考强度：gpt-6.1-sol，高", exact: true }).waitFor();
    await page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]').fill("分析画布");
    await page.locator("[data-agent-send]").click();
    await page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
    assert.equal(requests.filter(item => item.kind === "run").at(-1).body.reasoningEffort, "high");
    assert.equal(requests.filter(item => item.kind === "run").at(-1).body.stream, true);
    assert.equal(requests.filter(item => item.kind === "run").at(-1).body.apiMode, "responses");
    assert.equal(await page.getByRole("button", { name: "运行设置", exact: true }).count(), 0);
    const config = requests.filter(item => item.kind === "save").at(-1).body.agent_config;
    assert.equal(config.modelSettings["gpt-6.1-sol"].contextWindowTokens, 64000);
    assert.equal(config.modelSettings["gpt-6.1-sol"].autoCompact, false);
    assert.equal(config.modelSettings["gpt-5"].contextWindowTokens, 128000);
    const session = requests.filter(item => item.kind === "save").at(-1).body.agent_sessions.find(item => item.id === "session");
    assert.deepEqual(session.reasoningEfforts, { "gpt-6.1-sol": "high", "gpt-5": "high" });
    assert.notEqual(config.modelSettings["gpt-5"].reasoningEffort, "high");
    assert.equal(config.modelSettings["gpt-5"].autoCompact, true);
    assert.deepEqual(f.errors, []);
  } catch (error) { console.error(error); if (screenshotDir) await f.page.screenshot({ path: `${screenshotDir}/settings-error.png` }); throw error; } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }
  const unknown = await fixture({ idle: true, config: { textModel: "text-model", textReasoningEffort: "high", textReasoningEnabled: true } });
  try {
    await unknown.page.getByRole("button", { name: "Agent 对话模型：text-model" }).click();
    assert.equal(await unknown.page.getByRole("slider", { name: "思考强度", exact: true }).count(), 0);
    await unknown.page.getByRole("button", { name: "Agent 对话模型", exact: true }).waitFor();
    await unknown.page.keyboard.press("Escape");
    await unknown.page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]').fill("分析画布");
    await unknown.page.locator("[data-agent-send]").click();
    await unknown.page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
    const body = unknown.requests.filter(item => item.kind === "run").at(-1).body;
    assert.equal(Object.hasOwn(body, "reasoningEffort"), false);
    assert.equal(Object.hasOwn(body, "reasoningEnabled"), false);
  } finally { await unknown.context.unrouteAll({ behavior: "ignoreErrors" }); await unknown.context.close(); }
  console.log("PASS: reasoning effort and context budgets persist; request values, unknown models and mobile scrolling verified");
}

async function verifyCanvasRanges() {
  const { context, page, errors } = await fixture({ idle: true });
  try {
    const clip = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=0x1d3749:s=320x180:d=8:r=10",
      "-an", "-c:v", "libx264", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]);
    await page.route("**/api/test-clip", route => route.fulfill({ contentType: "video/mp4", body: clip }));
    await page.evaluate(async () => {
      const { createElement } = (await import("/node_modules/.vite/deps/react.js")).default;
      const { createRoot } = (await import("/node_modules/.vite/deps/react-dom_client.js")).default;
      const { CanvasMediaTrimDialog } = await import("/src/app/canvas/canvas-media-trim-dialog.tsx");
      createRoot(document.body.appendChild(document.createElement("div"))).render(createElement(CanvasMediaTrimDialog, {
        node: { id: "video", type: "video", url: "/api/test-clip" }, busy: false, onClose: () => {},
        edit: { model: "video-model", models: ["video-model"], onCreate: (_, prompt) => { window.result = prompt; } },
      }));
    });
    const button = name => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog", { name: "视频分段编辑" });
    await button("编辑时间戳").click();
    const text = dialog.getByRole("textbox", { name: "片段时间戳和修改要求" });
    await text.fill("0-3 推进\n2-5 转身");
    await dialog.getByText(/与前一段重叠/).waitFor();
    assert.ok(await button("创建编辑节点").isDisabled());
    await text.fill("0-2.5 镜头缓慢推进\n2.5-5 人物转身看向镜头\n5-8 背景逐渐变暗");
    const end = dialog.getByRole("slider", { name: "截取结束时间" });
    assert.equal(await end.getAttribute("aria-valuenow"), "8");
    await end.press("Shift+ArrowLeft");
    assert.match(await text.inputValue(), /00:07\.90/);
    if (screenshotDir) await dialog.screenshot({ path: screenshotDir + "/timestamps.png" });
    await button("创建编辑节点").click();
    assert.equal(await page.evaluate(() => window.result), await text.inputValue());
    assert.deepEqual(errors, []);
    console.log("PASS typed ranges, invalid overlap, timeline handles and final prompt");
  } catch (error) {
    console.error(errors, (await page.locator("body").innerText()).slice(-500));
    throw error;
  } finally { await context.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); }
}

async function verifyCanvasSix() {
  const { context, page, errors, png, requests } = await fixture({ idle: true, six: true, viewport: { width: 1850, height: 1050 } });
  const button = name => page.getByRole("button", { name, exact: true });
  const snap = async name => { if (screenshotDir) await page.screenshot({ path: screenshotDir + "/" + name + ".png", animations: "disabled" }); };
  const tasks = [];
  try {
    page.setDefaultTimeout(9500);
    const editor = page.locator("[data-canvas-agent-panel] [contenteditable=true]").last();
    await editor.click();
    await page.keyboard.type("/");
    await page.getByRole("option", { name: /品牌文案/ }).waitFor();
    await snap("skills");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await button("移除 Skill 摄影指导").click();
    assert.equal(await editor.innerText().then(v => v.trim()), "");
    assert.equal(requests.filter(r => r.kind === "run").length, 0);
    console.log("PASS slash skill");
    const poster = page.locator("[data-node-id=poster]");
    await poster.click({ button: "right" });
    const copy = page.getByRole("menuitem", { name: "复制生成配置" });
    await copy.waitFor();
    await snap("settings");
    await copy.click();
    await page.locator("[data-canvas-node-type=image]").nth(1).waitFor();
    await page.mouse.click(1000, 105);
    await page.keyboard.press("Control+z");
    await page.locator("[data-canvas-node-type=image]").nth(1).waitFor({ state: "hidden" });
    console.log("PASS copy settings");
    await page.mouse.dblclick(975, 220);
    await button("从资产库选择").waitFor();
    await snap("assets");
    const chooser = page.waitForEvent("filechooser");
    await button("上传本地文件").click();
    await (await chooser).setFiles({ name: "sample.png", mimeType: "image/png", buffer: png });
    await page.locator("[data-canvas-node-type=image]").nth(1).waitFor();
    await page.mouse.click(1000, 105);
    await page.keyboard.press("Control+z");
    await page.locator("[data-canvas-node-type=image]").nth(1).waitFor({ state: "hidden" });
    console.log("PASS insert file");
    await poster.hover();
    const handle = await poster.locator("[data-connection-handle=target]").boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(430, 680, { steps: 10 });
    await page.mouse.up();
    const linkedChooser = page.waitForEvent("filechooser");
    await page.locator("[data-connection-create-menu]").getByText("上传本地文件").click();
    const linkedSave = page.waitForRequest(req => req.url().endsWith("/api/canvas") && req.method() === "PUT" && req.postDataJSON().connections?.length === 1);
    await (await linkedChooser).setFiles({ name: "linked.png", mimeType: "image/png", buffer: png });
    const linked = (await linkedSave).postDataJSON();
    assert.equal(linked.connections[0].to_node_id, "poster");
    assert.equal(linked.connections[0].from_node_id, linked.nodes.find(n => n.type === "image" && n.id !== "poster").id);
    await page.mouse.click(1000, 105);
    await page.keyboard.press("Control+z");
    await page.locator("[data-canvas-node-type=image]").nth(1).waitFor({ state: "hidden" });
    assert.equal(await page.locator("[data-connection-id]").count(), 0);
    console.log("PASS linked upload and undo");
    await page.mouse.dblclick(925, 250);
    await button("从资产库选择").click();
    await button("插入资产：香氛素材").click();
    const asset = page.locator("[data-canvas-node-type=text]").filter({ hasText: "海盐与松木" });
    await asset.waitFor();
    const position = await asset.boundingBox();
    assert.ok(Math.abs(position.x + position.width / 2 - 925) < 2 && Math.abs(position.y + position.height / 2 - 250) < 2);
    await page.mouse.click(1000, 105);
    await page.keyboard.press("Control+z");
    await asset.waitFor({ state: "hidden" });
    console.log("PASS asset picker uses double-click position");
    await page.route("**/api/creation-tasks/chat-completions", route => {
      const { client_task_id: id } = route.request().postDataJSON();
      const task = tasks.length === 1 ? { id, status: "error", error: "模拟失败", data: [] }
        : { id, status: "success", data: [{ text_response: tasks.length ? "让海风，停留在身上。" : "把海岸的清晨，装进一瓶香气。" }] };
      tasks.push(task);
      return route.fulfill({ json: task });
    });
    await page.route(url => url.pathname === "/api/creation-tasks", route => route.fulfill({ json: { items: tasks } }));
    await page.route(url => url.pathname === "/api/creation-tasks/events", route => route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify({ type: "snapshot", items: tasks, deleted_ids: [] }) + "\n\n" }));
    const writing = page.locator("[data-node-id=writing]");
    await writing.click();
    await button("生成版本数").click();
    await page.getByRole("menuitemradio", { name: "2 版", exact: true }).click();
    await button("开始生成").click();
    await writing.getByText("把海岸的清晨，装进一瓶香气。").waitFor();
    await button("展开文本版本").click();
    await page.locator("[data-canvas-node-type=text]").getByRole("button", { name: "重试", exact: true }).click();
    await button("设为主版本").waitFor();
    await page.mouse.move(100, 100);
    await page.waitForTimeout(400);
    await snap("versions");
    await button("设为主版本").click();
    await writing.getByText("让海风，停留在身上。").waitFor();
    assert.equal(tasks.length, 3);
    await page.keyboard.press("Control+z");
    await writing.getByText("把海岸的清晨，装进一瓶香气。").waitFor();
    await page.keyboard.press("Control+Shift+z");
    await writing.getByText("让海风，停留在身上。").waitFor();
    await button("收起文本版本").click();
    await page.keyboard.press("f");
    await page.waitForTimeout(500);
    const box = await writing.boundingBox(), panel = await page.locator("[data-canvas-agent-panel]").boundingBox();
    assert.ok(box.width > 340 && box.x + box.width < panel.x);
    await snap("focus");
    await page.reload({ waitUntil: "domcontentloaded" });
    await writing.getByText("让海风，停留在身上。").waitFor({ timeout: 30000 });
    await button("展开文本版本").click();
    await button("设为主版本").waitFor();
    assert.equal(tasks.length, 3);
    assert.deepEqual(errors, []);
    console.log("PASS text versions, retry, set primary and F");
  } catch (cause) {
    await snap("debug");
    console.error(errors, tasks, requests.map(r => r.kind), (await page.locator("body").innerText()).slice(-700));
    throw cause;
  } finally { await context.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); }
}

async function verifyLearning() {
  const { context, page, errors, requests } = await fixture({ idle: true });
  const button = name => page.getByRole("button", { name, exact: true });
  const entry = { id: "pref", scope: "personal", memory: true, name: "海报比例", content: "竖版", description: "", revision: 1, candidate: true, enabled: false };
  const writes = [];
  try {
    page.setDefaultTimeout(12000);
    await page.route("**/api/profile/agent-skills**", route => {
      const req = route.request();
      if (req.method() === "PUT") {
        const change = req.postDataJSON();
        writes.push(change);
        Object.assign(entry, change, { revision: entry.revision + 1, candidate: false, suggestion: "横版", previous: { name: "海报比例", description: "", enabled: true, content: "方形" } });
        return route.fulfill({ json: { item: entry } });
      }
      return route.fulfill({ json: { items: [entry] } });
    });
    await button("创作技能").click();
    await button("管理").click();
    await page.getByText("待审核", { exact: true }).waitFor();
    await button("编辑 海报比例").click();
    const memory = page.getByRole("textbox", { name: "个人记忆" });
    assert.equal(await memory.inputValue(), "竖版");
    const enabled = page.getByRole("checkbox", { name: "启用" });
    assert.equal(await enabled.isChecked(), false);
    await enabled.click();
    await button("保存").click();
    await page.getByText("有修改建议", { exact: true }).waitFor();
    assert.equal(writes[0].enabled, true);
    assert.equal(writes[0].memory, true);
    assert.equal(writes[0].revision, 1);
    await button("编辑 海报比例").click();
    await button("将建议填入正文").click();
    assert.equal(await memory.inputValue(), "横版");
    await button("恢复上一版到编辑框").click();
    assert.equal(await memory.inputValue(), "方形");
    assert.equal(writes.length, 1);
    await button("保存").click();
    await button("编辑 海报比例").waitFor();
    assert.equal(writes[1].content, "方形");
    assert.equal(writes[1].revision, 2);
    await page.keyboard.press("Escape");
    await button("创作技能").click();
    await page.getByText("暂无可用 Skill", { exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "run").length, 0);
    assert.deepEqual(errors, []);
    console.log("PASS personal memory candidate review, suggestion preview, rollback and picker isolation");
  } finally { await context.close(); }
}

async function verifyCreativeReuse() {
  await verifyLearning();
  const { context, page, errors, requests } = await fixture({ idle: true, viewport: { width: 1650, height: 940 } });
  const drafts = [], saves = [];
  const button = name => page.getByRole("button", { name, exact: true });
  try {
    page.setDefaultTimeout(9000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.route("**/api/creation-tasks/chat-completions", route => {
      const body = route.request().postDataJSON();
      drafts.push(JSON.parse(body.messages[1].content));
      return route.fulfill({ json: { id: body.client_task_id, status: "success", data: [{ text_response: JSON.stringify({
        name: "香氛产品海报", description: "为不同香型制作系列海报", content: "1. 提取产品的主色与香调。\n2. 用柔和的侧光拍摄主体。\n3. 以 1:1 构图，保留品牌留白。",
      }) }] } });
    });
    await page.route("**/api/profile/agent-skills", route => {
      if (route.request().method() === "POST") saves.push(route.request().postDataJSON());
      return route.fulfill({ json: { items: [] } });
    });
    await button("创作技能").click();
    await button("管理").click();
    const dialog = page.getByRole("dialog", { name: "Skill 管理" });
    for (const source of ["对话", "画布"]) {
      await button("生成草稿").click();
      if (source === "对话" && screenshotDir) {
        await page.getByRole("menuitem", { name: "从当前对话生成" }).waitFor();
        await page.locator('[role="dialog"]').screenshot({ animations: "disabled", path: screenshotDir + "/skill-sources.png" });
      }
      await page.getByRole("menuitem", { name: "从当前" + source + "生成" }).click();
      const editor = dialog.getByRole("textbox", { name: "创作规则" });
      await editor.waitFor();
      assert.match(await editor.inputValue(), /构图/);
      assert.equal(saves.length, 0);
      if (source === "对话") await dialog.getByRole("button", { name: "取消" }).click();
      else {
        if (screenshotDir) await dialog.screenshot({ path: screenshotDir + "/skill-draft.png" });
        await editor.fill("替换产品名称，沿用海报构图。");
        await dialog.getByRole("button", { name: "保存", exact: true }).click();
        await editor.waitFor({ state: "hidden" });
      }
    }
    assert.equal(saves[0].content, "替换产品名称，沿用海报构图。");
    assert.equal(drafts[0].conversation[0].text, "创建海报");
    assert.equal(drafts[1].nodes[0].prompt, "海盐香氛产品海报");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    console.log("PASS editable personal Skill drafts from conversation and canvas, cancel and save");
    await page.route(url => url.origin !== new URL(baseURL).origin, route => route.abort());
    const disabled = await page.evaluate(async () => (await import("/src/app/image/banana-prompts.ts")).DEFAULT_PROMPT_MARKET_SOURCES.map(({ id }) => ({ id, enabled: false })));
    await page.route("**/api/prompt-sources", route => route.fulfill({ json: { sources: [...disabled,
      { id: "fixture", label: "摄影", url: baseURL + "/api/test-covers", format: "generic-json", enabled: true },
    ] } }));
    await page.route("**/api/test-covers", route => route.fulfill({ json: { items: [
      { title: "海报", prompt: "深蓝夜空下的星际探索海报", coverUrl: baseURL + "/presets/stellar-poster.webp" },
    ] } }));
    await page.route("**/api/files", route => route.fulfill({ json: { object: {
      url: "/presets/stellar-poster.webp", storageKey: "fixture-poster", width: 768, height: 1024, mimeType: "image/webp",
    } } }));
    await button("生成历史").click();
    await page.locator('[data-canvas-panel-tab="prompts"]').click();
    const nodes = page.locator("[data-canvas-node]");
    const initial = await nodes.count();
    for (const choice of ["插入提示词", "插入图片", "图文一起插入"]) {
      if (choice === "插入图片") {
        await button("查看 海报").click();
        await button(choice).click();
      } else {
        await button("插入 海报").click();
        if (screenshotDir && choice === "图文一起插入") {
          await page.getByRole("menuitem", { name: choice }).waitFor();
          await page.screenshot({ animations: "disabled", clip: { x: 0, y: 0, width: 380, height: 400 }, path: screenshotDir + "/insert-menu.png" });
        }
        await page.getByRole("menuitem", { name: choice }).click();
      }
      await nodes.nth(initial).waitFor();
      if (choice === "图文一起插入") break;
      assert.equal(await nodes.count(), initial + 1);
      assert.equal(await nodes.last().getAttribute("data-canvas-node-type"), choice === "插入图片" ? "image" : "text");
      await button("撤销").click();
      await nodes.nth(initial).waitFor({ state: "detached" });
    }
    const box = page.locator("[data-canvas-selection]");
    const toolbar = page.getByRole("group", { name: "多选节点操作" });
    await toolbar.waitFor();
    await page.getByText("正在插入案例图片", { exact: true }).waitFor({ state: "hidden" });
    async function checkSelectionToolbar() {
      const bounds = await box.boundingBox();
      const actions = await toolbar.boundingBox();
      assert.ok(Math.abs(bounds.y - actions.y - actions.height - 12) < 1, "Multi-select actions stay 12px above the selection");
      assert.ok(Math.abs(bounds.x + bounds.width / 2 - actions.x - actions.width / 2) < 1, "Multi-select actions stay centered");
      return bounds;
    }
    const before = await checkSelectionToolbar();
    if (screenshotDir) await page.screenshot({ path: screenshotDir + "/multi-selection.png" });
    await toolbar.getByRole("button", { name: "复制所选节点" }).click();
    await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes("yunmian-canvas-nodes"));
    const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    assert.equal(copied.nodes.length, 2);
    assert.equal(copied.connections.length, 1);
    assert.equal(copied.connections[0].from_node_id, copied.nodes.find(node => node.type === "text").id);
    assert.equal(copied.connections[0].to_node_id, copied.nodes.find(node => node.type === "image").id);
    await page.mouse.move(before.x + 20, before.y + 40);
    await page.mouse.wheel(0, -80);
    await page.waitForFunction(width => document.querySelector("[data-canvas-selection]")?.getBoundingClientRect().width !== width, before.width);
    const [download] = await Promise.all([page.waitForEvent("download"), button("下载 2 个成品").click()]);
    assert.match(download.suggestedFilename(), /\.zip$/);
    const zoomed = await checkSelectionToolbar();
    const host = await page.locator("[data-canvas-export-root]").boundingBox();
    await page.mouse.move(host.x + 60, host.y + 150);
    await page.keyboard.down("Space");
    await page.mouse.down();
    await page.mouse.move(host.x + 85, host.y + 175, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up("Space");
    await page.waitForFunction(x => Math.abs(document.querySelector("[data-canvas-selection]").getBoundingClientRect().x - x) > 15, zoomed.x);
    await checkSelectionToolbar();
    await button("编组").click();
    await page.locator('[data-canvas-node-type="group"]').waitFor();
    await button("撤销").click();
    await page.locator('[data-canvas-node-type="group"]').waitFor({ state: "detached" });
    await button("撤销").click();
    await nodes.nth(initial).waitFor({ state: "detached" });
    await button("重做").click();
    await nodes.nth(initial + 1).waitFor();
    await page.locator("[data-canvas-export-root]").focus();
    await page.keyboard.press("Control+a");
    await toolbar.getByRole("button", { name: "删除所选节点" }).click();
    await nodes.first().waitFor({ state: "detached" });
    await button("撤销").click();
    await nodes.nth(initial + 1).waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS standalone text, image, linked insertion, undo, multi-select zoom, pan, copy, archive, grouping and deletion");
  } catch (error) {
    console.error(errors, requests.map(item => item.kind), (await page.locator("body").innerText()).slice(-1000));
    throw error;
  } finally { await context.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); }
}

async function verifyExecutionParameters() {
  const { page, context, errors } = await fixture({ running: true, panelWidth: 480, viewport: { width: 1280, height: 864 }, config: { textModel: "gpt-6.1-sol", autoGenerateMedia: true } });
  try {
    await page.waitForFunction(() => !!window.updateReviewReply);
    const plan = { id: "plan", type: "operation", kind: "plan", label: "规划创作步骤", detail: "", status: "success", tool: { name: "update_plan", input: { steps: [
      { id: "brief", title: "梳理产品卖点和视觉风格", status: "completed" },
      { id: "image", title: "生成海报主视觉", status: "in_progress" },
      { id: "video", title: "制作 10 秒宣传视频", status: "pending" },
    ] } } };
    const image = { id: "poster", title: "海报主视觉", type: "image", task_id: "image-job", generation_model: "GPT Image 2", generation_resolution: "2K", generation_size: "16:9", generation_quality: "high", generation_count: 4 };
    const operation = { id: "image", type: "operation", kind: "generate", label: "正在生成图片", detail: "", nodeId: "poster", status: "running" };
    const attempt = { runId: "run", requestId: "first", step: 1, attempt: 1, purpose: "turn", status: "success", model: "gpt-6.1-sol", reasoningEffort: "high" };
    const update = (patch, status = "running") => page.evaluate(([patch, status]) => window.updateReviewReply(patch, status), [patch, status]);
    await update({ text: "", trace: [plan, operation], modelAttempts: [attempt], mediaSubmissions: [image], elapsedMs: 18000 });
    const panel = page.locator("[data-canvas-agent-panel]");
    const process = panel.locator("[data-agent-task-process]");
    const params = process.getByRole("button", { name: "本次执行参数", exact: true });
    const toggle = process.locator("[data-agent-process-toggle]");
    const capture = async name => {
      await page.mouse.move(1, 1);
      await page.waitForTimeout(450);
      if (screenshotDir) await panel.screenshot({ path: screenshotDir + "/canvas-agent-" + name + ".png", animations: "disabled" });
      assert.equal(await process.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    };
    await params.click();
    await process.getByText(/GPT Image 2/).waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    await capture("run-settings");
    await toggle.click();
    await process.getByRole("progressbar", { name: "执行计划完成进度" }).waitFor();
    assert.equal(await params.getAttribute("aria-expanded"), "true");
    await params.click();
    await update({ status: "success", text: "主视觉和视频已经生成。海报保留了四版构图，视频沿用了同一组海盐蓝和暖白色调。", elapsedMs: 96000, trace: [{ ...operation, status: "success" }],
      mediaSubmissions: [image, { id: "trailer", title: "产品宣传片", type: "video", task_id: "video-job", generation_video_model: "Seedance 2.0", generation_video_size: "16:9", generation_video_seconds: 10, generation_video_resolution: "1080P", generation_video_audio: true }],
      canvasChanges: [{ id: "poster", kind: "node", label: "海报主视觉", action: "updated" }, { id: "trailer", kind: "node", label: "产品宣传片", action: "added" }],
      followUpActions: [{ title: "调整海报构图", prompt: "调整海报构图" }, { title: "创建竖屏版本", prompt: "创建竖屏版本" }],
    }, "success");
    await panel.getByText(/主视觉和视频已经生成/).waitFor();
    await params.click();
    await process.getByText(/Seedance 2.0/).waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    await capture("result-settings");
    await params.click();
    await panel.getByRole("button", { name: /画布改动/ }).click();
    await panel.getByRole("button", { name: "定位到海报主视觉", exact: true }).waitFor();
    await capture("result-changes");
    await panel.getByRole("button", { name: "定位到海报主视觉", exact: true }).click();
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

try {
  if (process.argv.includes("--execution-parameters-only")) { await verifyExecutionParameters(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--learning-only")) { await verifyLearning(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--ranges")) { await verifyCanvasRanges(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--canvas-six")) { await verifyCanvasSix(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--creative-reuse-only")) { await verifyCreativeReuse(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--questions-only")) { await verifyQuestionBatch(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--navigation-goal-only")) { await verifyNavigationAndGoal(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--title-and-history-only")) { await verifyTitleAndHistory(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--mode-menu-only")) { await verifyModeMenu(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--workflow-border-only")) { await verifyWorkflowBorder(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--composer-layout-only")) { await verifyComposerLayout(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--composer-settings-only")) { await verifyModelSettings(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--usage-style-only")) { await verifyUsageStyle(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--usage-only")) { await verifyVisiblePolish(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--presentation-only")) { await verifyContextAndMarkdown(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--history-only")) { await verifyHistoryOrderAndDeletion(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--paste-only")) { await verifyBatchPaste(); await browser.close(); process.exit(0); }
  if (process.argv.includes("--retry-only")) { await verifyDraftRetry(); await browser.close(); process.exit(0); }
  if (!process.argv.includes("--interaction-only")) {
    await verifyBatchPaste();
    await verifyDraftRetry();
    await verifyVisiblePolish();
    if (process.argv.includes("--polish-only")) { await browser.close(); process.exit(0); }
    await verifySubmissionAndCumulativeUsage();
    if (process.argv.includes("--submission-only")) { await browser.close(); process.exit(0); }
    await verifyModelSettings();
    if (process.argv.includes("--settings-only")) { await browser.close(); process.exit(0); }
  }
  await verifyQuestionBatch();
  const modes = await fixture({ idle: true });
  try {
    const { page, requests } = modes;
    const picker = page.locator("[data-agent-mode]");
    await page.getByRole("button", { name: "Agent 模式：确认后生成", exact: true }).waitFor();
    const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
    for (const [label, readOnly, autoGenerateMedia] of [["仅分析", true, false], ["自动生成", false, true], ["确认后生成", false, false]]) {
      await picker.click();
      const save = page.waitForResponse(response => {
        if (response.request().method() !== "PUT" || new URL(response.url()).pathname !== "/api/canvas") return false;
        const saved = response.request().postDataJSON().agent_config;
        return saved?.readOnly === readOnly && saved?.autoGenerateMedia === autoGenerateMedia;
      });
      await page.getByRole("menuitemradio", { name: new RegExp(`^${label}`) }).click();
      await save;
      assert.equal(requests.filter(item => item.kind === "run").length, label === "仅分析" ? 0 : label === "自动生成" ? 1 : 2);
      await page.reload();
      await page.getByRole("button", { name: `Agent 模式：${label}`, exact: true }).waitFor().catch(async error => {
        console.error({ expectedMode: label, actualMode: await picker.getAttribute("aria-label").catch(() => null), errors: modes.errors, config: requests.filter(item => item.kind === "save").at(-1)?.body.agent_config, body: (await page.locator("body").innerText()).slice(-1800) });
        throw error;
      });
      await editor.fill("检查当前海报节点是否符合要求");
      await page.locator("[data-agent-send]").click();
      await page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
      const run = requests.filter(item => item.kind === "run").at(-1).body;
      assert.equal(run.readOnly, readOnly);
      assert.equal(run.generation.autoGenerateMedia, autoGenerateMedia);
      assert.equal(await picker.getAttribute("aria-label"), `Agent 模式：${label}`);
    }
    assert.equal(await page.getByRole("button", { name: "运行设置", exact: true }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await picker.click();
    const menu = page.getByRole("menu"); await menu.waitFor();
    assert.ok(await menu.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(await menu.getByRole("menuitemradio").count(), 3);
    if (screenshotDir) {
      await page.screenshot({ path: `${screenshotDir}/agent-modes-mobile.png` });
      await menu.screenshot({ path: `${screenshotDir}/agent-modes-menu.png` });
    }
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1440, height: 960 });
    await picker.click();
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/agent-modes-desktop.png` });
    assert.deepEqual(modes.errors, []);
    console.log("PASS: creation mode selection persists, sends correct execution flags, fits mobile and removes duplicated native setting");
  } finally { await modes.context.unrouteAll({ behavior: "ignoreErrors" }); await modes.context.close(); }

  const savedAutomatic = await fixture({ idle: true, config: { autoGenerateMedia: true } });
  try { await savedAutomatic.page.getByRole("button", { name: "Agent 模式：自动生成", exact: true }).waitFor(); }
  finally { await savedAutomatic.context.unrouteAll({ behavior: "ignoreErrors" }); await savedAutomatic.context.close(); }

  const f = await fixture();
  try {
    const { page, requests } = f, card = page.locator("[data-agent-generation-review]");
    await card.waitFor();
    assert.equal(await page.locator("[data-agent-mode]").isDisabled(), true, "Pending confirmation locks execution mode changes");
    await card.getByLabel("提示词", { exact: true }).fill("修改后的海盐香氛海报提示词");
    await card.getByRole("button", { name: "海报主视觉生成模型", exact: true }).click();
    await page.getByRole("option", { name: "image-b" }).click();
    assert.equal(await card.getByRole("button", { name: "海报主视觉生成模型" }).innerText(), "image-b");
    if (screenshotDir) await card.locator("..").screenshot({ path: `${screenshotDir}/agent-generation-review-dark.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "Review fits a narrow panel");
    await card.getByRole("button", { name: "确认并生成", exact: true }).waitFor();
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/agent-generation-review-mobile.png` });
    f.setSaveFailure(true);
    await card.getByRole("button", { name: "确认并生成", exact: true }).click();
    await card.getByText(/保存失败|HTTP 500|验收模拟/, { exact: false }).waitFor();
    assert.equal(requests.filter(item => item.kind === "run").length, 0);
    assert.equal(await card.getByLabel("提示词", { exact: true }).inputValue(), "修改后的海盐香氛海报提示词");
    f.setSaveFailure(false);
    await card.getByRole("button", { name: "确认并生成", exact: true }).click();
    await page.waitForFunction(() => !document.querySelector("[data-agent-generation-review]"));
    assert.equal(requests.filter(item => item.kind === "run").length, 1);
    const saved = requests.filter(item => item.kind === "save").at(-1).body.nodes.find(item => item.id === "poster");
    assert.equal(saved.prompt, "修改后的海盐香氛海报提示词"); assert.equal(saved.generation_model, "image-b");
    assert.equal(requests.find(item => item.kind === "run").body.userText, "确认审核并生成（推荐）");
    assert.deepEqual(f.errors, []);
  } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }

  const deferred = await fixture({ manual: true });
  try {
    const card = deferred.page.locator("[data-agent-generation-review]");
    await card.waitFor(); await card.getByRole("button", { name: "暂不生成", exact: true }).click();
    await deferred.page.waitForFunction(() => !document.querySelector("[data-agent-generation-review]"));
    assert.equal(deferred.requests.filter(item => item.kind === "run").length, 1);
    assert.equal(deferred.requests.find(item => item.kind === "run").body.mediaGenerationChoice, "defer");
    assert.deepEqual(deferred.errors, []);
  } finally { await deferred.context.unrouteAll({ behavior: "ignoreErrors" }); await deferred.context.close(); }

  const recovery = await fixture({ running: true, reconnect: true });
  try {
    const { page, requests } = recovery;
    await page.getByText("连接已恢复，继续观察原任务", { exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "stream").length, 2);
    assert.equal(await page.locator("[data-agent-send]").getAttribute("aria-label"), "暂停执行");
    await page.reload();
    await page.getByText("连接已恢复，继续观察原任务", { exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "stream").length, 3);
    await page.getByRole("button", { name: "画布项目", exact: true }).click();
    await page.getByRole("radio", { name: /另一个画布/ }).click();
    await page.getByText("另一个画布的独立内容", { exact: true }).waitFor();
    await page.waitForFunction(() => location.pathname === "/canvas/other-fixture");
    await page.evaluate(() => window.finishReviewRun());
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText("正在准备", { exact: true }).count(), 0);
    assert.equal(await page.locator('[data-agent-message="assistant"]').count(), 0, "Late events cannot insert the previous canvas conversation");
    await page.getByText("另一个画布的独立内容", { exact: true }).waitFor();
    await page.getByRole("button", { name: "画布项目", exact: true }).click();
    await page.getByRole("radio", { name: /生成审核验收/ }).click();
    await page.getByText("连接已恢复，继续观察原任务", { exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "stream").length, 4);
    assert.ok(requests.filter(item => item.kind === "stream").every(item => item.project === "canvas-review-fixture" && item.run === "running-fixture"));
    assert.equal(requests.filter(item => item.kind === "run" || item.kind === "stop" || item.kind === "media").length, 0, "Reconnect, refresh and canvas switches must not submit or cancel the original task");
    assert.deepEqual(recovery.errors, []);
    console.log("PASS: disconnected stream reconnects to the original run; refresh and canvas switches isolate late events without submitting or cancelling tasks");
  } catch (error) {
    console.error({ path: new URL(recovery.page.url()).pathname, requests: recovery.requests.filter(item => item.kind !== "save"), errors: recovery.errors, text: (await recovery.page.locator("body").innerText()).slice(-3500) });
    throw error;
  } finally { await recovery.context.unrouteAll({ behavior: "ignoreErrors" }); await recovery.context.close(); }

  const mobile = await fixture({ mobile: true, viewport: { width: 390, height: 844 } });
  try {
    const { page, requests } = mobile;
    const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
    await page.getByRole("button", { name: "添加 Agent 资产", exact: true }).tap();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: "上传文件", exact: true }).tap();
    await (await chooser).setFiles({ name: "参考.png", mimeType: "image/png", buffer: mobile.png });
    await page.getByRole("button", { name: "移除附件 参考.png", exact: true }).waitFor();
    await editor.focus();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.insertText("按照参考图制作两张海盐香氛海报");
    await page.locator("[data-agent-send]").tap();
    const card = page.locator("[data-agent-generation-review]");
    await card.waitFor();
    const initialRun = requests.find(item => item.kind === "run").body;
    assert.equal(initialRun.references.length, 1);
    assert.equal(initialRun.references[0].source, "attachment");
    const savedReference = requests.filter(item => item.kind === "save").flatMap(item => item.body.agent_sessions).flatMap(item => item.messages).flatMap(item => item.references || []).find(item => item.id === initialRun.references[0].id);
    assert.match(savedReference.url, /review-image\/reference/);
    await page.setViewportSize({ width: 390, height: 480 });
    await card.getByLabel("提示词", { exact: true }).fill("手机审核后的海盐香氛海报");
    await card.getByRole("button", { name: "确认并生成", exact: true }).tap();
    const result = page.locator('[data-agent-generation-result="mobile-review"]');
    await result.getByText("部分完成", { exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "run").length, 2);
    await page.setViewportSize({ width: 390, height: 844 });
    await result.getByRole("button", { name: "预览海报主视觉", exact: true }).tap();
    const gallery = page.getByRole("dialog", { name: "图片预览", exact: true });
    await gallery.waitFor();
    assert.match(await gallery.locator("img").getAttribute("src"), /review-image\/result/);
    await gallery.getByRole("button", { name: "关闭", exact: true }).tap();
    const first = result.locator('[data-agent-result-slot="0"]');
    await first.getByRole("button", { name: "存入资产", exact: true }).tap();
    await page.getByText(/模拟手机保存资产失败/).first().waitFor();
    assert.equal(mobile.savedAssets.length, 0);
    mobile.setAssetFailure(false);
    await first.getByRole("button", { name: "存入资产", exact: true }).tap();
    await page.getByText("已保存到我的资产", { exact: true }).waitFor();
    assert.equal(mobile.savedAssets.length, 1);
    assert.equal(mobile.savedAssets[0].visibility, "private");
    await editor.fill("保留手机输入草稿");
    await result.getByRole("button", { name: "重新生成", exact: true }).tap();
    const retry = page.getByRole("dialog", { name: "重新生成", exact: true });
    await retry.waitFor();
    assert.equal(await retry.locator("textarea").inputValue(), "手机审核后的海盐香氛海报");
    await page.setViewportSize({ width: 390, height: 480 });
    await retry.locator("textarea").fill("手机重试确认后的提示词");
    await retry.getByRole("button", { name: "确认并生成", exact: true }).tap();
    await retry.waitFor({ state: "hidden" });
    const regenerated = page.locator('[data-agent-generation-result^="regenerate:"]');
    await regenerated.getByText("已完成", { exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "media").length, 1);
    assert.match(requests.find(item => item.kind === "media").body, /手机重试确认后的提示词/);
    assert.equal(await editor.innerText(), "保留手机输入草稿");
    assert.match(await first.locator("img").getAttribute("src"), /review-image\/result/);
    await page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
    await page.setViewportSize({ width: 390, height: 844 });
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/agent-mobile-workflow-audit.png` });
    await page.reload();
    await regenerated.getByText("已完成", { exact: true }).waitFor();
    await result.getByText("部分完成", { exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "media").length, 1);
    assert.equal(requests.filter(item => item.kind === "run").length, 2);
    assert.ok(await page.locator("[data-canvas-agent-panel]").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await regenerated.getByRole("button", { name: "对比原结果", exact: true }).tap();
    const comparison = page.getByRole("dialog", { name: "生成前后对比", exact: true });
    await comparison.waitFor();
    assert.equal(await comparison.locator('[data-agent-comparison-version="0"] img').count(), 1);
    assert.equal(await comparison.locator('[data-agent-comparison-version="1"] img').count(), 1);
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/agent-result-comparison-mobile.png` });
    await page.setViewportSize({ width: 390, height: 480 });
    assert.ok(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await comparison.getByRole("button", { name: "预览本次结果 海报主视觉", exact: true }).tap();
    await gallery.waitFor();
    assert.match(await gallery.locator("img").getAttribute("src"), /review-image\/retry-0/);
    await gallery.getByRole("button", { name: "关闭", exact: true }).tap();
    await comparison.getByRole("button", { name: "关闭", exact: true }).tap();
    await comparison.waitFor({ state: "hidden" });
    assert.equal(requests.filter(item => item.kind === "media").length, 1);
    assert.deepEqual(mobile.errors, []);
    console.log("PASS: mobile touch upload, reference submission, short-screen review, preview, asset save failure/retry, generation retry and refresh preserve both result batches");
  } catch (error) {
    console.error({ errors: mobile.errors, consoleErrors: mobile.consoleErrors, requests: mobile.requests.map(item => item.kind), text: (await mobile.page.locator("body").innerText()).slice(-3500) });
    throw error;
  } finally { await mobile.context.unrouteAll({ behavior: "ignoreErrors" }); await mobile.context.close(); }

  for (const input of ["pointer", "Space"]) {
    const f = await fixture({ running: true });
    try {
      const { page } = f, stop = page.locator("[data-agent-send]");
      await stop.waitFor(); assert.equal(await stop.getAttribute("aria-label"), "暂停执行");
      assert.equal(await page.locator("[data-agent-mode]").isDisabled(), true, "Running tasks lock execution mode changes");
      await page.waitForFunction(() => typeof window.finishReviewRun === "function");
      await stop.evaluate(el => { window.reviewStopButton = el; });
      if (input === "pointer") { const box = await stop.boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); }
      else { await stop.focus(); await page.keyboard.down("Space"); }
      await page.evaluate(() => window.finishReviewRun());
      await page.waitForFunction(() => document.querySelector("[data-agent-send]") !== window.reviewStopButton);
      const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
      await editor.evaluate(el => { el.textContent = "保留这条草稿"; el.dispatchEvent(new Event("input", { bubbles: true })); });
      await page.waitForFunction(() => document.querySelector("[data-agent-send]")?.disabled === false);
      if (input === "pointer") await page.mouse.up(); else await page.keyboard.up("Space");
      assert.equal(await editor.innerText(), "保留这条草稿");
      assert.equal(f.requests.filter(item => item.kind === "run").length, 0, `${input} release must not start a run`);
      assert.deepEqual(f.errors, []);
    } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }
  }
  const nodeContext = await browser.newContext();
  try {
    const page = await nodeContext.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/node-stop-fixture", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html><head><link rel="stylesheet" href="/src/app/globals.css"></head><body><div id="root"></div><script type="module">
      import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>t=>t; window.__vite_plugin_react_preamble_installed__=true;
      const React=(await import('/node_modules/.vite/deps/react.js')).default;
      const {createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
      const {CanvasGenerationFooter}=await import('/src/app/canvas/canvas-generation-footer.tsx');
      const {TooltipProvider}=await import('/src/components/ui/tooltip.tsx');
      const e=React.createElement; window.generated=0; window.stopped=0;
      function App(){ const [running,setRunning]=React.useState(true); window.setNodeRunning=setRunning; return e(CanvasGenerationFooter,{running,onGenerate:()=>window.generated++,onStop:()=>window.stopped++}); }
      createRoot(document.getElementById('root')).render(e(TooltipProvider,null,e(App)));
    </script></body></html>` }));
    await page.goto(`${baseURL}/node-stop-fixture`);
    for (const input of ["pointer", "Space"]) {
      await page.waitForFunction(() => typeof window.setNodeRunning === "function");
      await page.evaluate(() => { window.generated=0; window.stopped=0; window.setNodeRunning(true); });
      const stop=page.getByRole("button", {name:"停止生成",exact:true}); await stop.waitFor();
      await stop.evaluate(el => { window.nodeStopButton=el; });
      if(input==="pointer"){ const box=await stop.boundingBox(); await page.mouse.move(box.x+box.width/2,box.y+box.height/2); await page.mouse.down(); }
      else { await stop.focus(); await page.keyboard.down("Space"); }
      await page.evaluate(() => window.setNodeRunning(false));
      await page.getByRole("button",{name:"开始生成",exact:true}).waitFor();
      assert.equal(await page.evaluate(() => window.nodeStopButton.isConnected),false);
      if(input==="pointer") await page.mouse.up(); else await page.keyboard.up("Space");
      assert.deepEqual(await page.evaluate(() => [window.generated,window.stopped]),[0,0]);
      await page.getByRole("button",{name:"开始生成",exact:true}).click();
      assert.equal(await page.evaluate(() => window.generated),1);
    }
    assert.deepEqual(errors, []);
  } finally { await nodeContext.unrouteAll({ behavior: "ignoreErrors" }); await nodeContext.close(); }
  console.log("PASS: review edits, save failure, manual deferral, narrow layout, Agent and node pointer/Space stop races");
} finally { await browser.close(); }


async function verifyVisiblePolish() {
  const f = await fixture({ idle: true, usageHistory: true });
  try {
    const { page } = f;
    await page.getByRole("group", { name: "本轮用量", exact: true }).last().waitFor();
    const summary = page.getByRole("group", { name: "当前对话累计用量摘要", exact: true });
    assert.equal(await summary.count(), 0, "The composer must not repeat the per-turn usage row");
    assert.equal(await page.getByRole("group", { name: "当前对话累计用量", exact: true }).count(), 0);
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/agent-visible-usage.png` });
    await page.getByRole("button", { name: "查看上下文", exact: true }).click();
    const cumulative = page.getByRole("group", { name: "当前对话累计用量", exact: true });
    await cumulative.getByLabel("输入 5000 Token", { exact: true }).waitFor();
    await cumulative.getByLabel("输出 500 Token", { exact: true }).waitFor();
    await cumulative.getByLabel("缓存命中率 50.0%", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page.reload();
    await page.getByRole("group", { name: "本轮用量", exact: true }).last().waitFor();
    assert.equal(await summary.count(), 0);
    await page.getByRole("button", { name: "历史记录", exact: true }).click();
    const updated = page.locator(`time[datetime="${stamp}"]`);
    await updated.waitFor();
    assert.match(await updated.innerText(), /^更新于 /);
    assert.equal(await updated.innerText(), await page.evaluate(value => `更新于 ${new Date(value).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}`, stamp));
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/agent-history-updated.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await updated.waitFor();
    const panel = page.locator("[data-canvas-agent-panel]");
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.getByRole("button", { name: "返回对话", exact: true }).click();
    assert.equal(await summary.count(), 0);
    const turnUsage = page.getByRole("group", { name: "本轮用量", exact: true }).last();
    await turnUsage.waitFor();
    assert.ok(await turnUsage.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.getByRole("button", { name: "查看上下文", exact: true }).click();
    await cumulative.getByLabel("输入 5000 Token", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/agent-visible-usage-mobile.png` });
    assert.deepEqual(f.errors, []);
  } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }

  const live = await fixture({ running: true });
  try {
    const { page } = live;
    await page.waitForFunction(() => typeof window.updateReviewReply === "function");
    const partial = "正在起草海报方案\n\n```javascript\nconst poster =";
    await page.evaluate(text => window.updateReviewReply({ text, trace: [{ id: "text-live", type: "text", text }] }), partial);
    const animated = page.locator('[data-ai-element="message-response"][aria-busy="true"]');
    await animated.waitFor();
    assert.equal(await animated.count(), 1);
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/agent-streaming-reply.png` });
    await page.evaluate(text => window.updateReviewReply({ trace: [{ id: "text-live", type: "text", text }, { id: "tool", type: "operation", kind: "read", label: "读取画布", status: "running", detail: "查看节点" }] }), partial);
    await page.waitForFunction(() => !document.querySelector('[data-ai-element="message-response"][aria-busy="true"]'));
    const complete = "海报方案已完成。\n\n```javascript\nconst poster = '海盐香氛';\n```";
    await page.evaluate(text => window.updateReviewReply({ text, trace: [{ id: "text-next", type: "text", text }] }), complete);
    await animated.waitFor();
    await page.evaluate(text => window.updateReviewReply({ text, trace: [{ id: "tool", type: "operation", kind: "read", label: "读取画布", status: "success", detail: "已完成" }], modelAttempts: [{ runId: "running-fixture", requestId: "native-live", step: 2, attempt: 1, purpose: "turn", status: "running" }] }), complete);
    await animated.waitFor();
    assert.equal(await animated.count(), 1);
    await page.evaluate(() => window.updateReviewReply({ modelAttempts: [{ runId: "running-fixture", requestId: "native-live", step: 2, attempt: 1, purpose: "turn", status: "success" }] }));
    await page.waitForFunction(() => !document.querySelector('[data-ai-element="message-response"][aria-busy="true"]'));
    await page.evaluate(() => window.updateReviewReply({ status: "running" }, "cancelled"));
    await page.waitForFunction(() => !document.querySelector('[data-ai-element="message-response"][aria-busy="true"]'));
    assert.ok((await page.locator("[data-canvas-agent-panel]").innerText()).includes("海报方案已完成"));
    assert.deepEqual(live.errors, []);
  } finally { await live.context.unrouteAll({ behavior: "ignoreErrors" }); await live.context.close(); }
  console.log("PASS: per-turn usage remains visible without duplicate composer totals; cumulative usage is available in context after reload and on mobile; history and streaming behavior preserved");
}


async function verifyDraftRetry() {
  const f = await fixture({ idle: true });
  try {
    const { page, requests } = f;
    const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
    const send = page.locator("[data-agent-send]");
    const waitIdle = () => page.waitForFunction(() => !document.querySelector('button[aria-label="新对话"]')?.disabled);
    const lastMessages = () => { const body = requests.filter(item => item.kind === "save").at(-1).body; return body.agent_sessions.find(session => session.id === body.active_agent_session_id).messages; };
    const failSend = async (text, saveFailure = true, keepDraft = false) => {
      if (!keepDraft) await editor.fill(text);
      f.setSaveFailure(saveFailure);
      const count = requests.filter(item => item.kind === "save").length;
      await send.click();
      await page.waitForFunction(() => !document.querySelector('button[aria-label="新对话"]')?.disabled);
      assert.ok(requests.filter(item => item.kind === "save").length > count);
      await page.getByText(/消息尚未发送，草稿已保留/).first().waitFor();
      await page.getByRole("button", { name: "重试发送", exact: true }).waitFor();
      assert.ok((await editor.innerText()).includes(text));
      return lastMessages().slice(-2).map(item => item.id);
    };
    const ids = await failSend("保存失败后继续原消息");
    assert.deepEqual(await failSend("保存失败后继续原消息"), ids, "Repeated save failure must reuse both message IDs");
    f.setSaveFailure(false);
    await send.click(); await waitIdle();
    const run = requests.filter(item => item.kind === "run").at(-1).body;
    assert.deepEqual([run.userMessageId, run.assistantId], ids);
    assert.equal(lastMessages().filter(item => item.text === "保存失败后继续原消息").length, 1);
    await page.getByRole("button", { name: "发送", exact: true }).waitFor();
    const changed = await failSend("失败的原始草稿");
    await editor.fill("修改后的草稿");
    await page.getByRole("button", { name: "发送", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "重试发送", exact: true }).count(), 0);
    const edited = await failSend("修改后的草稿");
    assert.notDeepEqual(edited, changed, "Edited content starts a new request");
    f.setSaveFailure(false);
    await send.click(); await waitIdle();
    assert.equal(requests.filter(item => item.kind === "run").length, 2);
    const savedIds = await failSend("已保存但没有收到回执", "after-save");
    f.setSaveFailure(false);
    await send.click(); await waitIdle();
    const resumed = requests.filter(item => item.kind === "run").at(-1).body;
    assert.deepEqual([resumed.userMessageId, resumed.assistantId], savedIds);
    assert.equal(lastMessages().filter(item => item.text === "已保存但没有收到回执").length, 1);
    const beforeAttachment = await failSend("引用变更后是新的请求");
    await page.locator('input[type="file"][aria-label="上传 Agent 附件"]').setInputFiles({ name: "new-reference.png", mimeType: "image/png", buffer: f.png });
    await page.getByRole("button", { name: "预览附件 new-reference.png", exact: true }).waitFor();
    await page.getByRole("button", { name: "发送", exact: true }).waitFor();
    const withAttachment = await failSend("引用变更后是新的请求", true, true);
    assert.notDeepEqual(withAttachment, beforeAttachment);
    assert.deepEqual(await failSend("引用变更后是新的请求", true, true), withAttachment);
    await page.getByRole("button", { name: "新对话", exact: true }).click();
    const inNewSession = await failSend("引用变更后是新的请求");
    assert.notDeepEqual(inNewSession, withAttachment);
    if (screenshotDir) {
      await page.mouse.move(0, 0);
      await page.getByRole("button", { name: "重试发送", exact: true }).hover();
      await page.getByRole("tooltip").filter({ hasText: "重试发送" }).waitFor();
      await page.screenshot({ path: `${screenshotDir}/agent-retry-preserved.png` });
    }
    assert.deepEqual(f.errors, []);
    console.log("PASS: failed save and lost receipt reuse original message IDs without duplicate records; edited drafts, changed attachments and another session get new IDs; successful sends dispatch once");
  } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }
}


async function verifyBatchPaste() {
  const f = await fixture({ idle: true });
  try {
    const { page, requests } = f;
    const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
    await editor.fill("保留这段说明");
    const release = f.pauseUploads();
    const files = [{ name: "first.png", type: "image/png" }, { name: "notes.txt", type: "text/plain" }, { name: "second.png", type: "image/png" }, { name: "third.png", type: "image/png" }];
    await editor.evaluate((el, { files, data }) => {
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(data), value => value.charCodeAt(0));
      for (const file of files) transfer.items.add(new File([bytes], file.name, { type: file.type }));
      transfer.setData("text/plain", "不应该覆盖原草稿");
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }));
    }, { files, data: f.png.toString("base64") });
    await page.getByText("附件上传中…", { exact: true }).waitFor();
    assert.equal(await page.locator("[data-agent-send]").isDisabled(), true);
    release();
    for (const name of ["first.png", "second.png", "third.png"]) await page.getByRole("button", { name: `预览附件 ${name}`, exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector("[data-agent-send]")?.disabled);
    assert.equal(requests.filter(item => item.kind === "upload").length, 3);
    assert.ok((await editor.innerText()).includes("保留这段说明"));
    assert.equal((await editor.innerText()).includes("不应该覆盖原草稿"), false);
    assert.equal(requests.filter(item => item.kind === "run").length, 0);
    if (screenshotDir) await page.locator("[data-agent-input-area]").screenshot({ path: `${screenshotDir}/agent-batch-paste.png` });
    f.failUploadAt([5]);
    await editor.evaluate((el, data) => {
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(data), value => value.charCodeAt(0));
      for (const name of ["fourth.png", "failed.png", "sixth.png"]) transfer.items.add(new File([bytes], name, { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }));
    }, f.png.toString("base64"));
    for (const name of ["fourth.png", "sixth.png"]) await page.getByRole("button", { name: `预览附件 ${name}`, exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector("[data-agent-send]")?.disabled);
    assert.equal(await page.getByRole("button", { name: "预览附件 failed.png", exact: true }).count(), 0);
    assert.equal(requests.filter(item => item.kind === "upload").length, 6);
    assert.equal(requests.filter(item => item.kind === "run").length, 0);
    assert.deepEqual(f.errors, []);
    console.log("PASS: one paste uploads every image in order, ignores non-images, preserves the existing draft, continues after partial failure and blocks send until upload completes");
  } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }
  const starter = await fixture({ library: true, idle: true });
  try {
    const { page, requests } = starter;
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    const editor = page.locator('[data-canvas-agent-starter] [contenteditable="true"]');
    await editor.fill("创建时保留这段说明");
    await editor.evaluate((el, data) => {
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(data), value => value.charCodeAt(0));
      for (const name of ["starter-first.png", "starter-second.png"]) transfer.items.add(new File([bytes], name, { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }));
    }, starter.png.toString("base64"));
    for (const name of ["starter-first.png", "starter-second.png"]) await page.getByRole("button", { name: `预览附件 ${name}`, exact: true }).waitFor();
    assert.equal(requests.filter(item => item.kind === "upload").length, 2);
    assert.ok((await editor.innerText()).includes("创建时保留这段说明"));
    assert.equal(requests.filter(item => item.kind === "run").length, 0);
    if (screenshotDir) await page.getByRole("dialog").screenshot({ path: `${screenshotDir}/agent-starter-batch-paste.png` });
    assert.deepEqual(starter.errors, []);
    console.log("PASS: the new-canvas Agent starter accepts the same complete image batch without losing its prompt");
  } finally { await starter.context.unrouteAll({ behavior: "ignoreErrors" }); await starter.context.close(); }
}


async function verifyHistoryOrderAndDeletion() {
  const f = await fixture({ idle: true, historyOrdering: true });
  try {
    const { page, requests } = f;
    const order = () => page.getByRole("checkbox", { name: /^选择对话 / }).evaluateAll(elements => elements.map(el => el.getAttribute("aria-label")));
    await page.getByRole("button", { name: "历史记录", exact: true }).click();
    await page.getByRole("checkbox", { name: "选择对话 较新对话", exact: true }).waitFor();
    assert.deepEqual(await order(), ["选择对话 较新对话", "选择对话 较早对话"]);
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/agent-history-sorted.png` });
    await page.getByRole("button", { name: "返回对话", exact: true }).click();
    await page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]').fill("继续较早对话");
    await page.locator("[data-agent-send]").click();
    await page.waitForFunction(() => !document.querySelector('button[aria-label="新对话"]')?.disabled);
    await page.getByRole("button", { name: "历史记录", exact: true }).click();
    assert.deepEqual(await order(), ["选择对话 较早对话", "选择对话 较新对话"]);
    await page.reload();
    await page.getByRole("button", { name: "历史记录", exact: true }).click();
    await page.getByRole("checkbox", { name: "选择对话 较早对话", exact: true }).waitFor();
    assert.deepEqual(await order(), ["选择对话 较早对话", "选择对话 较新对话"]);
    const dialog = page.getByRole("dialog", { name: "删除对话记录？", exact: true });
    await page.getByRole("button", { name: "删除对话 较新对话", exact: true }).click();
    await dialog.getByText("将删除 1 条对话记录，此操作不可撤销。画布上的节点和成品会保留。", { exact: true }).waitFor();
    if (screenshotDir) await dialog.screenshot({ path: `${screenshotDir}/agent-delete-history.png` });
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    for (const name of ["较早对话", "较新对话"]) await page.getByRole("checkbox", { name: `选择对话 ${name}`, exact: true }).click();
    await page.getByRole("button", { name: "删除所选对话", exact: true }).click();
    await dialog.getByText("将删除 2 条对话记录，此操作不可撤销。画布上的节点和成品会保留。", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "删除全部对话", exact: true }).click();
    await dialog.getByText("将删除 2 条对话记录，此操作不可撤销。画布上的节点和成品会保留。", { exact: true }).waitFor();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/agent-delete-history-mobile.png` });
    const saved = page.waitForResponse(response => {
      if (response.request().method() !== "PUT" || new URL(response.url()).pathname !== "/api/canvas") return false;
      return !(response.request().postDataJSON().agent_sessions || []).some(session => session.id === "session" || session.id === "recent-session");
    });
    await dialog.getByRole("button", { name: "删除", exact: true }).click();
    await saved;
    await page.getByText("暂无历史对话", { exact: true }).waitFor();
    const nodes = requests.filter(item => item.kind === "save").at(-1).body.nodes;
    assert.equal(nodes.find(node => node.id === "poster").url, "/api/review-image/retained-result.png");
    assert.equal(requests.filter(item => item.kind === "run").length, 1);
    assert.deepEqual(f.errors, []);
    console.log("PASS: history orders newest activity first and survives reload; single, selected and all deletion prompts preserve canvas/media, including mobile");
  } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }
}


async function verifyContextAndMarkdown() {
  const code = "const message = '保留代码复制';\nconsole.log(message);";
  const f = await fixture({ idle: true, replyText: `示例代码：\n\n\`\`\`javascript\n${code}\n\`\`\``, config: { modelSettings: { "text-model": { reasoningEffort: "auto", contextWindowTokens: 100000, autoCompact: true } } }, contextUsage: { model: "text-model", inputTokens: 25100, usedTokens: 25100, maxTokens: 100000, compacting: false, basis: "compression-budget" } });
  try {
    const { page } = f;
    const trigger = page.getByRole("button", { name: "查看上下文", exact: true });
    await trigger.getByText("25.1%", { exact: true }).waitFor();
    await trigger.click();
    await page.getByText("上下文预算（Token）", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    const block = page.locator('[data-streamdown="code-block"]').first();
    const copy = block.locator('[data-streamdown="code-block-copy-button"]');
    await copy.waitFor();
    await block.locator('[data-streamdown="code-block-body"] pre code').waitFor();
    assert.equal(await block.locator('[data-streamdown="code-block-download-button"]').count(), 0);
    assert.equal(await block.locator("[class*='counter-reset']").count(), 0);
    await page.evaluate(() => {
      window.copiedAgentCode = [];
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async value => { window.copiedAgentCode.push(value); } } });
    });
    await copy.click();
    assert.equal((await page.evaluate(() => window.copiedAgentCode)).at(-1).trim(), code);
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/agent-context-code.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await trigger.getByText("25.1%", { exact: true }).waitFor();
    assert.ok(await page.locator("[data-canvas-agent-panel]").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/agent-context-code-mobile.png` });
    assert.deepEqual(f.errors, []);
    console.log("PASS: context percentage is visible at the trigger and detail remains accessible; Agent code hides download/line numbers, copies original text and fits mobile");
  } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }
}


async function verifyUsageStyle() {
  const f = await fixture({ idle: true, compactUsage: true, replyText: "已完成。" });
  try {
    const { page } = f;
    const row = page.getByRole("group", { name: "本轮用量", exact: true });
    await row.getByLabel("输入 565945 Token", { exact: true }).waitFor();
    assert.equal(await row.innerText(), "565.9K\n1,381\n0\n76.9%\n53.1");
    assert.equal(await row.locator("svg").count(), 5);
    await row.getByLabel("输入 565945 Token", { exact: true }).hover();
    await page.getByRole("tooltip").filter({ hasText: "输入 565945 Token" }).waitFor();
    await page.keyboard.press("Escape");
    await page.mouse.move(100, 100);
    await page.getByRole("tooltip").waitFor({ state: "hidden" });
    if (screenshotDir) await page.locator("[data-canvas-agent-panel]").screenshot({ path: `${screenshotDir}/usage-icons-desktop.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await row.waitFor();
    assert.ok(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(await row.evaluate(el => new Set(Array.from(el.querySelectorAll("span[aria-label]")).map(item => item.getBoundingClientRect().top)).size), 1);
    await row.getByLabel("输出 1381 Token", { exact: true }).focus();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "输出 1381 Token");
    await page.keyboard.press("Escape");
    await page.locator("[data-agent-send]").focus();
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/usage-icons-mobile.png` });
    assert.deepEqual(f.errors, []);
    console.log("PASS compact icon usage keeps exact accessible values and tooltips, five metrics fit one row on mobile");
  } finally { await f.context.unrouteAll({ behavior: "ignoreErrors" }); await f.context.close(); }
}


async function verifyComposerLayout() {
  for (const width of [320, 420, 520, 760]) {
    const f = await fixture({ idle: true, panelWidth: width, config: { textModel: "gpt-6.1-sol", autoGenerateMedia: true }, contextUsage: { model: "gpt-6.1-sol", inputTokens: 45334, usedTokens: 45334, maxTokens: 365600, compacting: false, basis: "compression-budget" } });
    try {
      const { page } = f;
      const chooser = page.getByRole('button', { name: /^模型与思考强度：/ });
      await chooser.waitFor();
      const verify = async () => {
        const bounds = await page.locator('[data-canvas-agent-composer-toolbar]').evaluate(toolbar => {
          const outer = toolbar.getBoundingClientRect();
          const items = Array.from(toolbar.querySelectorAll('button')).map(item => { const r = item.getBoundingClientRect(); return { label: item.getAttribute("aria-label"), left: r.left, right: r.right, center: r.y + r.height / 2, width: r.width }; });
          const style = getComputedStyle(toolbar);
          return { left: outer.left + parseFloat(style.paddingLeft), right: outer.right - parseFloat(style.paddingRight), scroll: toolbar.scrollWidth, width: toolbar.clientWidth, items };
        });
        assert.ok(bounds.scroll <= bounds.width + 1, `no overflow at ${width}: ${JSON.stringify(bounds)}`);
        assert.equal(bounds.items.length, 5);
        const mode = page.getByRole('button', { name: 'Agent 模式：自动生成', exact: true });
        assert.equal(await mode.innerText(), '自动生成', 'the mode label stays visible on narrow panels');
        assert.equal(await mode.locator('svg').count(), 1, 'only the dropdown arrow remains');
        assert.equal(bounds.items[0].label, "添加 Agent 资产");
        assert.equal(bounds.items.at(-1).label, "发送");
        assert.ok(Math.abs(bounds.items[0].left - bounds.left) <= 1, 'add assets stays on the left');
        assert.ok(Math.abs(bounds.items.at(-1).right - bounds.right) <= 1, 'send stays on the right');
        assert.ok(bounds.items.every(item => item.left >= bounds.left - 1 && item.right <= bounds.right + 1));
        assert.ok(bounds.items.every(item => Math.abs(item.center - bounds.items[0].center) <= 1), 'all controls stay on one line');
        for (let i = 1; i < bounds.items.length; i++) {
          assert.ok(bounds.items[i].left >= bounds.items[i - 1].right - 1, `controls never overlap: ${width} ${JSON.stringify(bounds)}`);
          if (i !== 2) assert.ok(bounds.items[i].left - bounds.items[i - 1].right <= 7, 'mode stays beside add, model and context stay beside send');
        }
        assert.equal(await mode.evaluate(el => el.offsetHeight), await chooser.evaluate(el => el.offsetHeight), 'selectors share the same height');
        for (const button of [chooser, mode]) {
          assert.equal(await button.evaluate(el => { const style = getComputedStyle(el); return parseFloat(style.borderTopWidth) > 0 && style.borderTopColor !== 'rgba(0, 0, 0, 0)'; }), true, 'text selectors have a visible outline');
        }
        assert.equal(await page.getByRole('button', { name: '查看上下文', exact: true }).innerText(), '');
      };
      if (screenshotDir) await page.locator('[data-agent-input-area]').screenshot({ path: `${screenshotDir}/check-${width}.png` });
      await verify();
      const notice = page.locator('[data-agent-message-scroll] [data-model-change]');
      assert.equal(await notice.count(), 0, 'loading a session is silent');
      const initialBounds = await chooser.boundingBox();
      await chooser.click();
      assert.equal(await page.getByRole('button', { name: 'Agent 对话模型', exact: true }).evaluate(el => el.offsetHeight), await chooser.evaluate(el => el.offsetHeight), 'inner model selector matches the toolbar height');
      assert.equal(await page.getByRole('button', { name: '恢复自动思考', exact: true }).count(), 0);
      assert.equal(await page.getByRole('button', { name: '自动', exact: true }).count(), 0);
      for (const effort of ['低', '中', '高', '低']) {
        await page.getByRole('button', { name: effort, exact: true }).click();
        await page.getByRole('button', { name: effort, exact: true, pressed: true }).waitFor();
        if (effort === '高') {
          await notice.getByText('推理强度已从 中 调整为 高', { exact: true }).waitFor({ timeout: 3000 });
          await page.getByRole('button', { name: effort, exact: true }).click();
          assert.equal(await notice.count(), 2, 'reselecting the same effort does not append a third record');
        }
        const bounds = await chooser.boundingBox();
        assert.ok(Math.abs(bounds.width - initialBounds.width) <= 1, 'changing effort never resizes the model button');
        assert.ok(Math.abs(bounds.x - initialBounds.x) <= 1, 'changing effort never moves the model button');
      }
      await page.keyboard.press('Escape');
      await page.locator('[data-canvas-agent-panel] [data-model-change]').getByText('推理强度已从 高 调整为 低', { exact: true }).waitFor({ timeout: 3000 });
      assert.match(await page.getByRole('button', { name: '查看上下文', exact: true }).getAttribute('data-tooltip'), /上下文用量：.+%/);
      if (screenshotDir) {
        await page.locator('[data-canvas-agent-panel]').screenshot({ path: `${screenshotDir}/composer-${width}.png` });
        await page.locator('[data-agent-input-area]').screenshot({ path: `${screenshotDir}/toolbar-${width}.png` });
      }
      const toolbar = page.locator('[data-canvas-agent-composer-toolbar]');
      const settings = page.locator('[data-canvas-agent-toolbar]').getByRole('group', { name: 'Agent 设置' });
      await settings.getByRole('button', { name: '图片和视频模型', exact: true }).click();
      for (const name of ['图片模型', '视频模型']) assert.equal(await page.getByRole('button', { name, exact: true }).evaluate(el => el.offsetHeight), await chooser.evaluate(el => el.offsetHeight), 'media model selectors match the toolbar height');
      if (screenshotDir && width === 420) await page.locator('[aria-label="媒体模型设置"]').screenshot({ path: `${screenshotDir}/media-models.png` });
      await page.getByRole('button', { name: '图片模型', exact: true }).click();
      await page.getByRole('combobox', { name: '搜索模型', exact: true }).waitFor();
      await page.getByRole('option').filter({ has: page.getByText('image-b', { exact: true }) }).click();
      assert.equal(await page.locator('[data-model-change=model]').count(), 0);
      await page.keyboard.press('Escape');
      await settings.getByRole('button', { name: '创作技能', exact: true }).click();
      await page.getByRole('button', { name: '管理', exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await toolbar.getByRole('button', { name: '添加 Agent 资产', exact: true }).click();
      assert.equal(await page.getByRole('menuitem').count(), 2);
      await page.getByRole('menuitem', { name: '上传文件', exact: true }).waitFor();
      await page.getByRole('menuitem', { name: '我的资产', exact: true }).waitFor();
      await page.keyboard.press('Escape');
      if (width === 420) {
        await chooser.click();
        await page.getByRole('slider', { name: '思考强度', exact: true }).focus();
        await page.keyboard.press('End');
        await page.getByRole('button', { name: '高', exact: true, pressed: true }).waitFor();
        await notice.getByText('推理强度已从 低 调整为 高', { exact: true }).waitFor({ timeout: 3000 });
        await page.mouse.move(20, 80);
        if (screenshotDir) {
          await page.screenshot({ path: `${screenshotDir}/model-reasoning.png` });
          await page.locator('[aria-label="模型与思考强度设置"]').screenshot({ path: `${screenshotDir}/model-reasoning-detail.png` });
        }
        await page.keyboard.press('Escape');
        await page.setViewportSize({ width: 390, height: 844 });
        await verify();
        if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/composer-mobile.png` });
        assert.equal(await page.locator('[data-agent-input-area] [data-model-change]').count(), 0);
        const changes = await notice.allTextContents();
        assert.equal(changes.length, 4);
        await page.locator('[data-agent-composer-scroll] [contenteditable=true][role=textbox]').fill('下一轮继续检查海报');
        const releaseSave = f.pauseSaves();
        const saving = page.waitForRequest(req => req.method() === "PUT" && new URL(req.url()).pathname === "/api/canvas");
        await page.locator('[data-agent-send]').click();
        await saving;
        assert.equal(await page.locator('[data-model-change=model]').count(), 0, "saving a message is not a dispatch");
        const releaseRun = f.pauseRuns();
        const dispatched = page.waitForRequest(req => req.method() === "POST" && req.url().includes("/api/canvas/agent-runs"));
        releaseSave();
        await dispatched;
        changes.push('图片模型已从 image-a 切换为 image-b');
        await notice.getByText(changes.at(-1), { exact: true }).waitFor({ timeout: 4000 });
        assert.deepEqual(await notice.allTextContents(), changes);
        releaseRun();
        const next = page.locator('[data-agent-message]').filter({ hasText: '下一轮继续检查海报' });
        await next.waitFor();
        assert.ok((await notice.last().boundingBox()).y < (await next.boundingBox()).y);
        await page.waitForFunction(() => document.querySelector('button[aria-label="新对话"]')?.disabled === false);
        assert.ok(!JSON.stringify(f.requests.find(item => item.kind === 'run').body).includes('推理强度已从'));
        await page.reload();
        await next.waitFor();
        assert.deepEqual(await notice.allTextContents(), changes, 'changes stay in their original turn after reload');
        await page.getByRole('button', { name: '新对话', exact: true }).click();
        const starter = page.getByRole('button', { name: /拆解视频分镜/ });
        await starter.waitFor();
        const submitted = f.requests.filter(item => item.kind === "run").length;
        await starter.click();
        const draft = page.locator('[data-agent-composer-scroll] [contenteditable=true][role=textbox]');
        await page.waitForFunction(() => document.activeElement?.getAttribute("contenteditable") === "true");
        assert.match(await draft.innerText(), /15 秒短片/);
        assert.equal(f.requests.filter(item => item.kind === "run").length, submitted, "a starter only fills the draft");
        assert.equal(await notice.count(), 0);
      }
      assert.deepEqual(f.errors, []);
    } finally { await f.context.unrouteAll({ behavior: 'ignoreErrors' }); await f.context.close(); }
  }
  console.log('PASS single-row composer, combined model/reasoning and directly accessible media/Skill tools at 320/420/520/760px and mobile');
}

async function verifyWorkflowBorder() {
  const f = await fixture({ idle: true, workflowProgress: true });
  try {
    const { page } = f;
    const card = page.locator('[data-agent-workflow-run="workflow-fixture"]');
    await card.waitFor();
    for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => { document.documentElement.classList.toggle('dark', theme === 'dark'); }, theme);
      await page.getByText('蓝调灯塔 | 15秒品牌成片', { exact: true }).waitFor();
      const shadow = await card.evaluate(el => getComputedStyle(el).boxShadow);
      assert.match(shadow, /inset/, 'workflow outline remains inside its painted bounds');
      const rect = await card.boundingBox();
      assert.ok(rect.width > 200 && rect.height > 100);
      if (screenshotDir) await card.screenshot({ path: `${screenshotDir}/workflow-border-${theme}.png` });
      await card.getByRole('button', { name: /工作流进度/ }).click();
      assert.equal(await card.getByText('蓝调灯塔 | 15秒品牌成片', { exact: true }).isVisible(), false);
      await card.getByRole('button', { name: /工作流进度/ }).click();
    }
    assert.deepEqual(f.errors, []);
    console.log('PASS workflow progress outline, expanded/collapsed states in dark and light themes');
  } finally { await f.context.unrouteAll({ behavior: 'ignoreErrors' }); await f.context.close(); }
}

async function verifyModeMenu() {
  const f = await fixture({ idle: true, panelWidth: 520, config: { textModel: "gpt-6.1-sol", autoGenerateMedia: true } });
  try {
    for (const theme of ['dark', 'light']) {
      await f.page.evaluate(theme => document.documentElement.classList.toggle('dark', theme === 'dark'), theme);
      await f.page.getByRole('button', { name: 'Agent 模式：自动生成', exact: true }).click();
      const menu = f.page.getByRole('menu');
      const selected = menu.getByRole('menuitemradio', { checked: true });
      const unselected = menu.getByRole('menuitemradio', { checked: false }).first();
      await selected.waitFor();
      assert.equal(await menu.getByRole('menuitemradio').locator('svg').count(), 1, 'only the selection checkmark remains');
      const selectedStyle = await selected.evaluate(el => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor, shadow: getComputedStyle(el).boxShadow }));
      assert.equal(selectedStyle.color, await unselected.evaluate(el => getComputedStyle(el).color), 'selection retains normal text colors');
      assert.equal(selectedStyle.shadow, 'none', 'checked menu items use the check indicator without an extra outline');
      for (const item of await menu.getByRole('menuitemradio').all()) {
        const description = item.locator('[data-agent-mode-description]');
        assert.ok((await description.innerText()).length > 0, 'each mode displays its description');
        assert.equal(await description.evaluate(el => el.offsetHeight), 16, 'each description occupies one line');
        assert.ok(await description.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'desktop descriptions are fully visible');
      }
      if (screenshotDir) await menu.screenshot({ path: `${screenshotDir}/mode-menu-${theme}.png` });
      await f.page.keyboard.press('Escape');
    }
    await f.page.setViewportSize({ width: 320, height: 700 });
    await f.page.getByRole('button', { name: 'Agent 模式：自动生成', exact: true }).click();
    const menu = f.page.getByRole('menu');
    await menu.waitFor();
    const bounds = await menu.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320);
    for (const description of await menu.locator('[data-agent-mode-description]').all()) {
      assert.equal(await description.evaluate(el => el.offsetHeight), 16);
    }
    if (screenshotDir) await menu.screenshot({ path: `${screenshotDir}/mode-menu-mobile.png` });
    assert.deepEqual(f.errors, []);
    console.log('PASS restrained Agent mode selection in dark and light themes');
  } finally { await f.context.unrouteAll({ behavior: 'ignoreErrors' }); await f.context.close(); }
}

async function verifyTitleAndHistory() {
  const early = await fixture({ idle: true, blankSession: true });
  try {
    const releaseRun = early.pauseRuns();
    await early.page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]').fill('请创建蓝调灯塔海盐香氛的品牌短片');
    await early.page.locator('[data-agent-send]').click();
    await early.page.locator('[data-canvas-agent-drag-handle]').getByText('蓝调灯塔品牌短片', { exact: true }).waitFor();
    assert.equal(await early.page.getByRole('button', { name: '新对话', exact: true }).isDisabled(), true, 'title can finish while the main conversation is still running');
    releaseRun();
    await early.page.waitForFunction(() => !document.querySelector('button[aria-label="新对话"]')?.disabled);
    await early.page.locator('[data-canvas-agent-drag-handle]').getByText('蓝调灯塔品牌短片', { exact: true }).waitFor();
    await early.page.reload();
    await early.page.locator('[data-canvas-agent-drag-handle]').getByText('蓝调灯塔品牌短片', { exact: true }).waitFor();
    assert.deepEqual(early.errors, []);
  } finally { await early.context.unrouteAll({ behavior: 'ignoreErrors' }); await early.context.close(); }
  for (const failure of [false, true]) {
    const f = await fixture({ idle: true, blankSession: true, titleFailure: failure });
    try {
      const { page, requests } = f;
      const releaseTitle = f.pauseTitles();
      const prompt = "请创建蓝调灯塔海盐香氛的品牌短片";
      await page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]').fill(prompt);
      await page.locator('[data-agent-send]').click();
      await page.waitForFunction(() => !document.querySelector('button[aria-label="新对话"]')?.disabled);
      assert.equal(requests.filter(item => item.kind === 'run').length, 1, 'main conversation starts before title task finishes');
      assert.equal(requests.filter(item => item.kind === 'title').length, 1);
      await page.locator('[data-canvas-agent-drag-handle]').getByText(prompt, { exact: true }).waitFor();
      releaseTitle();
      if (!failure) {
        await page.locator('[data-canvas-agent-drag-handle]').getByText('蓝调灯塔品牌短片', { exact: true }).waitFor();
        await page.waitForTimeout(500);
        assert.ok(requests.filter(item => item.kind === 'save').some(item => item.body.agent_sessions?.some(session => session.title === '蓝调灯塔品牌短片')));
      } else {
        await page.waitForTimeout(300);
        await page.locator('[data-canvas-agent-drag-handle]').getByText(prompt, { exact: true }).waitFor();
      }
      await page.reload();
      await page.locator('[data-canvas-agent-drag-handle]').getByText(failure ? prompt : '蓝调灯塔品牌短片', { exact: true }).waitFor();
      await page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]').fill('继续');
      await page.locator('[data-agent-send]').click();
      await page.waitForFunction(() => !document.querySelector('button[aria-label="新对话"]')?.disabled);
      assert.equal(requests.filter(item => item.kind === 'title').length, 1, 'later turns do not request another title');
      assert.deepEqual(f.errors, []);
    } catch (error) { console.error({ error, errors: f.errors, requests: f.requests.map(item => item.kind), text: (await f.page.locator("body").innerText()).slice(-1500) }); throw error; } finally { await f.context.unrouteAll({ behavior: 'ignoreErrors' }); await f.context.close(); }
  }
  const f = await fixture({ idle: true, longHistory: true, panelWidth: 760 });
  try {
    const { page } = f;
    await page.getByRole('button', { name: '历史记录', exact: true }).click();
    const row = page.locator('[data-agent-history-row]');
    await row.waitFor();
    for (const width of [320, 420, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.locator('[data-agent-message-scroll]').evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
      assert.ok(overflow.scroll <= overflow.width + 1, `history has no horizontal overflow: ${JSON.stringify(overflow)}`);
      const buttons = row.getByRole('button');
      const rect = await row.boundingBox();
      for (const button of await buttons.all()) { const bounds = await button.boundingBox(); assert.ok(bounds.x >= rect.x && bounds.x + bounds.width <= rect.x + rect.width + 1); }
      if (screenshotDir) await page.locator('[data-canvas-agent-panel]').screenshot({ path: `${screenshotDir}/history-${width}.png` });
    }
    await row.getByRole('button', { name: /^重命名对话 / }).click();
    const name = page.getByRole('textbox', { name: '对话名称', exact: true });
    await name.fill('重命名后的对话'); await name.press('Enter');
    await page.getByRole('checkbox', { name: '选择对话 重命名后的对话', exact: true }).waitFor();
    assert.deepEqual(f.errors, []);
  } finally { await f.context.unrouteAll({ behavior: 'ignoreErrors' }); await f.context.close(); }
  console.log('PASS independent AI title success/failure, persistence, one request per conversation, and long history rows on mobile');
}

async function verifyNavigationAndGoal() {
  const navigation = await fixture({ idle: true, usageHistory: true, panelWidth: 520 });
  try {
    const { page } = navigation;
    const trigger = page.locator('header').getByRole('button', { name: '对话目录', exact: true });
    await trigger.waitFor();
    assert.equal(await page.locator('[data-agent-message-scroll]').getByRole('button', { name: '对话目录', exact: true }).count(), 0);
    assert.equal(await page.locator('[data-agent-message="history-user-2"]').count(), 0, 'early turns start outside the transcript window');
    await trigger.click();
    const outline = page.locator('[data-slot="popover-content"][aria-label="对话目录"]');
    await outline.getByText('共 50 个回合', { exact: true }).waitFor();
    if (screenshotDir) await page.locator('[data-canvas-agent-panel]').screenshot({ path: `${screenshotDir}/outline-desktop.png` });
    await outline.getByRole('searchbox', { name: '搜索对话目录', exact: true }).fill('没有这个关键词');
    await outline.getByText('没有匹配的回合', { exact: true }).waitFor();
    await outline.getByRole('searchbox', { name: '搜索对话目录', exact: true }).fill('历史请求 2');
    await outline.getByRole('button', { name: '跳转到第 3 回合', exact: true }).click();
    await page.locator('[data-agent-message="history-user-2"]').waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-agent-message') === 'history-user-2');
    assert.equal(await outline.count(), 0);
    await trigger.click();
    assert.equal(await outline.getByRole('searchbox', { name: '搜索对话目录', exact: true }).inputValue(), '');
    await outline.getByRole('searchbox', { name: '搜索对话目录', exact: true }).fill('历史请求 49');
    await outline.getByRole('button', { name: '跳转到第 50 回合', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-agent-message') === 'history-user-49');
    await page.setViewportSize({ width: 320, height: 700 });
    await trigger.click();
    await outline.waitFor();
    const rect = await outline.boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= 321 && rect.y >= 0 && rect.y + rect.height <= 701);
    assert.ok(await outline.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/outline-mobile.png` });
    assert.deepEqual(navigation.errors, []);
  } finally { await navigation.context.unrouteAll({ behavior: 'ignoreErrors' }); await navigation.context.close(); }

  const goal = await fixture({ idle: true, panelWidth: 520 });
  try {
    const { page, requests } = goal;
    await page.getByRole('button', { name: '创作目标', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '创作目标', exact: true });
    const save = dialog.getByRole('button', { name: '保存目标', exact: true });
    assert.equal(await save.isDisabled(), true);
    await dialog.getByRole('textbox', { name: '目标描述', exact: true }).fill('完成蓝调灯塔海盐香氛的 15 秒品牌短片');
    await dialog.getByRole('textbox', { name: '验收条件 1', exact: true }).fill('完成创意 brief 和三段式分镜\n镜头与产品风格保持一致');
    await dialog.getByRole('button', { name: '添加验收条件', exact: true }).click();
    await dialog.getByRole('textbox', { name: '验收条件 2', exact: true }).fill('交付一支 16:9 的品牌短片，核对真实生成结果');
    assert.equal(await save.isDisabled(), false);
    await dialog.getByRole('combobox', { name: '状态', exact: true }).click();
    assert.equal(await page.getByRole('option', { name: '已验收', exact: true }).getAttribute('aria-disabled'), 'true');
    await page.getByRole('option', { name: '受阻', exact: true }).click();
    assert.equal(await save.isDisabled(), true);
    await dialog.getByRole('textbox', { name: '阻塞原因', exact: true }).fill('等待确认成片参考图');
    await save.click();
    await dialog.waitFor({ state: 'hidden' });
    const savedGoal = requests.filter(item => item.kind === 'save').at(-1).body.agent_sessions[0].goal;
    assert.equal(savedGoal.status, 'blocked');
    assert.equal(savedGoal.criteria.length, 2);
    assert.match(savedGoal.criteria[0].text, /\n/);
    await page.reload();
    await page.getByRole('button', { name: '创作目标', exact: true }).click();
    assert.equal(await dialog.getByRole('textbox', { name: '阻塞原因', exact: true }).inputValue(), '等待确认成片参考图');
    await dialog.getByRole('checkbox', { name: '验收第 1 项', exact: true }).click();
    await dialog.getByRole('checkbox', { name: '验收第 2 项', exact: true }).click();
    await dialog.getByRole('combobox', { name: '状态', exact: true }).click();
    await page.getByRole('option', { name: '已验收', exact: true }).click();
    for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => document.documentElement.classList.toggle('dark', theme === 'dark'), theme);
      if (screenshotDir) await dialog.screenshot({ path: `${screenshotDir}/goal-${theme}.png` });
    }
    await save.click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(requests.filter(item => item.kind === 'save').at(-1).body.agent_sessions[0].goal.status, 'complete');
    await page.getByRole('button', { name: '创作目标', exact: true }).click();
    await dialog.getByRole('textbox', { name: '目标描述', exact: true }).fill('不保存的改动');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '创作目标', exact: true }).click();
    assert.match(await dialog.getByRole('textbox', { name: '目标描述', exact: true }).inputValue(), /^完成蓝调灯塔/);
    for (let index = 3; index <= 12; index++) {
      await dialog.getByRole('button', { name: '添加验收条件', exact: true }).click();
      await dialog.getByRole('textbox', { name: `验收条件 ${index}`, exact: true }).fill(`验收项 ${index}：检查画面、声音和交付结果。`);
    }
    await page.setViewportSize({ width: 320, height: 560 });
    await save.waitFor();
    const rect = await save.boundingBox();
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 561, 'goal actions remain visible with a long checklist');
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await dialog.getByRole('textbox', { name: '验收条件 12', exact: true }).scrollIntoViewIfNeeded();
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/goal-mobile.png` });
    assert.equal(requests.filter(item => item.kind === 'run').length, 0, 'editing a goal does not start a model request');
    assert.deepEqual(goal.errors, []);
  } finally { await goal.context.unrouteAll({ behavior: 'ignoreErrors' }); await goal.context.close(); }
  console.log('PASS toolbar outline search and navigation across transcript windows; goal editing, acceptance, persistence, cancellation and mobile layout');
}
