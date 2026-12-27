import assert from "node:assert/strict";
import test from "node:test";
import { parseMotionPlan, rendererLabels } from "../src/lib/motion.ts";
import { projectUserTurn, planningPreview, addedAssets, reviewHistory, revisionFiles, directorReply, projectMessages, projectRequest, projectFlow, recordProduction, motionPreviewText, shotName, shotPreviewText, projectSteps, storyboardFrames } from "../src/app/motion/project.ts";
import { videoGenerationTaskRequestBody } from "../src/lib/video-request-normalizer.ts";

const project = {
  id: "project", stage: "planning", prompt: "给我的产品做个广告", model: "text",
  taskId: "plan", tokenName: "work", turns: [{ role: "user", content: "给我的产品做个广告", id: "one" }],
};
const plan = {
  title: "拾光", summary: "从一颗星开始", seconds: 5, size: "9:16", resolution: "720p", fps: 30,
  style: "studio", font: "serif", transition: "fade", audio: false, volume: 0, bpm: 120, music: "keys",
  scenes: [{ title: "", caption: "", shape: "particles", color: "#ff5500", note: 0, description: "光点汇成星星" }],
};

test("director preserves model changes with the project without sending them as dialogue", () => {
  const modelChanges = [{ afterId: "", kind: "effort", text: "推理强度已从 中 调整为 高" }];
  const updated = { ...project, modelChanges };
  assert.deepEqual(projectRequest(updated), projectRequest(project));
  const reply = directorReply(updated, JSON.stringify({ question: "产品是什么？" }));
  assert.deepEqual(reply.modelChanges, modelChanges);
  assert.deepEqual(projectMessages(reply).records, project.turns);
});

test("director asks for missing details without rendering and passes answers back in order", () => {
  const asked = directorReply(project, JSON.stringify({ question: "产品是什么？", choices: ["笔记软件", null, ""] }));
  assert.equal(asked.stage, "question");
  const { pending, records } = projectMessages(asked);
  assert.equal(pending.content, "产品是什么？");
  assert.deepEqual(records, project.turns);
  assert.deepEqual(asked.choices, ["笔记软件"]);
  assert.throws(() => projectRequest(asked));
  const answer = { role: "user", content: "你来定", id: "two" };
  const next = { ...asked, taskId: "new", stage: "planning", prompt: answer.content, turns: [...asked.turns, answer] };
  const answered = projectMessages(next);
  assert.equal(answered.pending, undefined);
  assert.deepEqual(answered.records, [...project.turns, pending, answer]);
  const body = videoGenerationTaskRequestBody(projectRequest(next));
  assert.deepEqual(body.dialogue, [{ role: "user", content: project.prompt }, { role: "assistant", content: "产品是什么？" }]);
  assert.equal(body.prompt, "你来定");
  assert.equal(body.plan_only, true);
  assert.ok(!("motion" in body));
});

test("director keeps one pending batch across reload and a numbered reply resumes planning", () => {
  const questions = [{ question: "产品？", options: [] }, { question: "受众？", options: ["学生", "上班族"] }];
  const asked = JSON.parse(JSON.stringify(directorReply(project, JSON.stringify({ questions }))));
  assert.deepEqual(asked.questions, questions);
  assert.equal(projectMessages(asked).pending.content, "1. 产品？\n2. 受众？");
  assert.throws(() => projectRequest(asked));
  const prompt = "1. 笔记软件\n2. 学生";
  const request = projectRequest({ ...asked, stage: "planning", prompt, turns: [...asked.turns, { role: "user", content: prompt }] });
  assert.equal(request.dialogue.at(-1).content, "1. 产品？\n2. 受众？");
  assert.equal(request.prompt, prompt);
  assert.equal(request.planOnly, true);
  for (const invalid of [[], [null, null], [questions[0], { question: " ", options: [] }], [...questions, ...questions, ...questions]]) {
    assert.throws(() => directorReply(project, JSON.stringify({ questions: invalid })));
  }
});

test("answered director questions stay paired with their options without changing model dialogue", () => {
  const questions = [{ question: "主体？", options: ["照片", "插画"] }, { question: "风格？", options: ["极简", "复古"] }];
  const asked = directorReply(project, JSON.stringify({ questions }));
  const answers = ["产品\n2. 以及包装盒", "已跳过"];
  const prompt = answers.map((answer,i) => `${i+1}. ${answer}`).join("\n");
  const reply = projectUserTurn(asked, "reply", prompt, [], answers);
  const next = JSON.parse(JSON.stringify({ ...asked, stage: "planning", prompt, questions: undefined, turns: [...asked.turns, reply] }));
  const view = projectMessages(next);
  assert.deepEqual(view.records.map(turn => turn.id), ["one", "reply"]);
  assert.deepEqual(view.records.at(-1).responses, questions.map((item,i) => ({ ...item, answer: answers[i] })));
  assert.deepEqual(projectRequest(next).dialogue.at(-1), { role:"assistant", content:"1. 主体？\n2. 风格？" });
  assert.equal(projectRequest(next).prompt, prompt);
  const single = directorReply(project, JSON.stringify({ question:"用哪种风格？",choices:["图形","像素"] }));
  assert.deepEqual(projectUserTurn(single, "reply", "像素", [], ["像素"]).responses,
    [{ question:"用哪种风格？", options:["图形","像素"], answer:"像素" }]);
  assert.equal(projectUserTurn(project, "plain", "继续", []).responses, undefined);
});

const brief = {
  title: "拾光", concept: "星星的轨迹", summary: "光点展开", direction: "点阵配合节拍",
  seconds: 5, size: "9:16", resolution: "720p", fps: 30, audio: false,
  shots: [{ start: 0, chapter: "星芒", description: "从角落飞出" }, { start: 3, chapter: "星空", description: "聚成星座" }],
};

test("the board owns the current plan and video while older exports survive a new edit", () => {
  const first = { url: "/first", title: "第一版" };
  const current = { url: "/saved", storageKey: "current", title: "第二版" };
  const turns = [
    { id: "one", role: "user", content: brief.summary },
    { id: "old", role: "assistant", content: "旧版已完成", video: first },
    { id: "plan", role: "assistant", content: brief.summary },
    { id: "done", role: "assistant", content: "成片已生成。你可以预览、下载，或告诉我想改哪里。", video: current },
  ];
  const done = { ...project, turns, brief, stage: "complete", taskId: "done", video: { ...current, url: "/refreshed" } };
  const view = projectMessages(done);
  assert.deepEqual(view.records.map(t => t.id), ["one", "old", "done"]);
  assert.deepEqual(view.records.filter(t => t.video).map(t => [t.version, t.current]), [[1, false], [2, true]]);
  assert.deepEqual(view.history, [first]);
  assert.equal(view.records.at(-1).content, "第 2 版成片已生成。");
  const selection = { task: "done", version: 1 };
  const previewing = projectMessages(done, selection);
  assert.deepEqual(previewing.preview, { version: 1, video: first });
  assert.deepEqual(previewing.records, view.records);
  assert.equal(done.video.url, "/refreshed");
  assert.equal(projectMessages(done).preview, undefined);
  assert.equal(projectMessages(done, { task: "done", version: 2 }).preview, undefined);
  assert.deepEqual(projectMessages({ ...done, turns: turns.slice(2) }).history, []);
  const editing = { ...done, stage: "planning", taskId: "next", video: undefined };
  assert.deepEqual(projectMessages(editing).history, [first, current]);
  assert.deepEqual(projectMessages(editing).records.filter(t => t.video).map(t => [t.version, t.current]), [[1, false], [2, false]]);
  assert.equal(projectMessages(editing, selection).preview, undefined);
  assert.deepEqual(projectMessages(editing, { task: "next", version: 2 }).preview, { version: 2, video: current });
  assert.equal(projectRequest(editing).dialogue.at(-2).content, brief.summary);
  assert.equal(turns[3].content.includes("下载"), true);
});

test("a director cannot bypass approval, inject source files, or send a renderable preset as a brief", () => {
  const review = directorReply(project, JSON.stringify({ ...brief, review: false, files: { "main.js": "test" } }));
  assert.equal(review.stage, "review");
  assert.deepEqual(review.brief, brief);
  assert.equal(review.plan, undefined);
  assert.throws(() => projectRequest(review));
  for (const bad of [plan, { ...brief, audio: "true" }, { ...brief, shots: [] }, { ...brief, shots: brief.shots.toReversed() },
    { ...brief, shots: [brief.shots[0], brief.shots[0]] }, { ...brief, seconds: 61 }, { ...brief, resolution: "4K", seconds: 60 }]) {
    assert.throws(() => directorReply(project, JSON.stringify(bad)));
  }
});

test("edits preserve the source for production and only share the brief during planning", () => {
  const previousFiles = { "main.js": "function draw(t) {}" };
  const review = directorReply({ ...project, previousFiles }, JSON.stringify(brief));
  const next = projectRequest({ ...review, stage: "planning", turns: [...review.turns, { role: "user", content: "变慢" }], prompt: "变慢" });
  assert.deepEqual(JSON.parse(next.dialogue.at(-1).content), brief);
  assert.equal(next.production, undefined);
  const approved = { ...review, stage: "rendering", taskId: "produce", reasoningEffort: "high" };
  const body = videoGenerationTaskRequestBody(projectRequest(approved));
  assert.deepEqual(body.production, { brief, files: previousFiles });
  assert.equal(body.reasoning_effort, "high");
  assert.equal(body.client_task_id, "produce");
  assert.ok(!("motion" in body || "plan_only" in body || "dialogue" in body));
});

test("shot titles strip only the matching display ordinal and preserve numeric subjects", () => {
  for (const [name, index, expected] of [
    ["01｜最后一束夕阳", 0, "最后一束夕阳"], ["02 | 藏起来的光", 1, "藏起来的光"],
    ["第 3 镜：第一道光", 2, "第一道光"], ["镜头04 · 光的折叠结构", 3, "光的折叠结构"],
    ["01:30 日出", 0, "01:30 日出"], ["1.5 倍速", 0, "1.5 倍速"], ["2026｜序章", 1, "2026｜序章"],
    ["01｜前奏", 1, "01｜前奏"], ["01｜", 0, "01｜"], ["12-24mm", 11, "12-24mm"],
  ]) assert.equal(shotName(name, index), expected);
});

test("collapsed shots skip a matching time label only when a description follows", () => {
  assert.equal(shotPreviewText("0–2秒。圆月升起。水面泛光。", 0, 2), "圆月升起。");
  assert.equal(shotPreviewText("2.5s – 4.0s: Boat arrives.", 2.5, 4), "Boat arrives.");
  assert.equal(shotPreviewText("4 秒至 6 秒\n帆船驶向画面右侧。", 4, 6), "帆船驶向画面右侧。");
  assert.equal(shotPreviewText("0–2秒。", 0, 2), "0–2秒。");
  assert.equal(shotPreviewText("0–2秒。圆月升起。", 0, 4), "0–2秒。");
  assert.equal(shotPreviewText("2–4秒内帆船驶过。", 2, 4), "2–4秒内帆船驶过。");
  assert.equal(shotPreviewText("12–24mm 镜头推近。", 12, 24), "12–24mm 镜头推近。");
});

test("motion previews keep a complete short sentence, time codes and decimal values", () => {
  assert.equal(motionPreviewText("计时器停在 25:00。光标出现。", 24), "计时器停在 25:00。");
  assert.equal(motionPreviewText("Zoom 1.5x. Fade out.", 24), "Zoom 1.5x.");
  assert.equal(motionPreviewText("当前浏览器无法编码此规格的 MP4。请使用 HTTPS 或新版浏览器。", 36), "当前浏览器无法编码此规格的 MP4。");
  assert.equal(motionPreviewText("按钮向内回弹，指尖的涟漪慢慢向外扩散", 12), "按钮向内回弹");
  assert.equal(motionPreviewText("🎬".repeat(26), 24), "🎬".repeat(24) + "…");
});

test("production progress is driven by actual stages through storage", () => {
  const steps = (stage, phase) => projectSteps({ stage }, phase).map(s => s.status);
  assert.equal(steps("question")[0], "in_progress");
  assert.deepEqual(steps("review"), ["in_progress", "pending", "pending", "pending"]);
  assert.deepEqual(steps("planning"), steps("review"));
  for (const [phase, index] of Object.entries({ authoring:1, checking:2, repairing:2, reviewing:2, rendering:3, saving:3 })) {
    assert.equal(steps("rendering", phase)[index], "in_progress");
    assert.equal(projectSteps({ stage: "failed", failedStage: "rendering" }, phase)[index].status, "deferred");
  }
  assert.ok(steps("complete").every(s => s === "completed"));
});

test("studio links only to available work and retracts stale frames on repairs", () => {
  const run = (phase, frames = 0, extra = {}, queued = false, stopping = false) =>
    projectFlow({ ...project, stage: "rendering", brief, ...extra }, phase, frames, 62, queued, stopping);
  assert.equal(run("authoring").tab, "process");
  assert.equal(run("authoring").steps[1].title, "制作动画");
  assert.equal(run("authoring").status, "正在编写动画工程");
  assert.equal(run("authoring").activePhase, "authoring");
  assert.equal(run("checking", 2).activePhase, "checking");
  assert.equal(run("checking", 2, {}, true).activePhase, undefined);
  assert.equal(run("checking", 2, {}, false, true).activePhase, undefined);
  assert.equal(run("checking", 2, { stage: "failed" }).activePhase, undefined);
  assert.equal(run("authoring").progressLabel, "第 2/4 步");
  assert.equal(run("repairing").progressLabel, "第 3/4 步");
  assert.equal(run("saving").progressLabel, "第 4/4 步");
  assert.equal(run("", 4, { stage: "complete", video: { url: "/video" } }).progressLabel, "已完成");
  assert.deepEqual(run("authoring").targets, ["plan", "process", undefined, undefined]);
  assert.equal(run("checking").targets[2], "process");
  assert.equal(run("reviewing", 2).hasVideo, false);
  assert.equal(run("reviewing", 4).targets[2], "process");
  assert.equal(run("rendering", 4).targets[3], "process");
  assert.equal(run("rendering", 4).targets[2], "video");
  assert.equal(run("", 0, { stage: "planning" }).targets[0], "plan");
  assert.equal(run("repairing", 4).hasVideo, false);
  const failed = { stage: "failed", failedStage: "rendering", failedPhase: "rendering" };
  assert.equal(run("", 4, failed).hasFrames, false);
  assert.equal(run("", 0, failed).hasProcess, false);
  assert.equal(run("", 0, failed).tab, "plan");
  assert.equal(run("", 0, { ...failed, events: [{ phase: "checking", detail: "第 1 版" }] }).hasProcess, true);
  const approved = { ...failed, artifact: { frames: [{}, {}, {}, {}] } };
  assert.equal(run("", 4, approved).hasFrames, true);
  assert.equal(run("", 4, approved).tab, "process");
  assert.equal(run("", 4, approved).hasVideo, true);
  assert.equal(run("rendering", 4).status, "渲染中 · 62%");
  assert.equal(run("rendering", 4, {}, true).rendering, false);
  assert.equal(run("rendering", 4, {}, false, true).status, "正在停止");
  assert.equal(run("saving", 4).current, 3);
  assert.deepEqual(run("saving", 4).steps.map(s => s.status), ["completed", "completed", "completed", "in_progress"]);
  assert.deepEqual(run("", 0, { stage: "review" }).targets, ["plan", undefined, undefined, undefined]);
  assert.deepEqual(run("", 4, { stage: "complete", video: { url: "/video" } }).targets, ["plan", "process", "video", "video"]);
  assert.equal(run("", 0, { stage: "planning" }).hasPlan, false);
  assert.equal(run("", 0, { stage: "review" }).hasProcess, false);
  assert.equal(run("", 0, { stage: "failed", failedStage: "rendering", failedPhase: "checking" }).current, 2);
  assert.equal(run("", 4, { stage: "complete", video: { url: "/video" } }).tab, "video");
});

test("live storyboard counts follow the current draft instead of the four production stages", () => {
  const shots = Array.from({ length: 12 }, (_, i) => ({
    chapter: `第 ${i + 1} 镜`, description: "镜头动作", start: i,
  }));
  const text = JSON.stringify({ title: "完整分镜", summary: "当前主计划", shots }).slice(0, -3);
  const flow = projectFlow({ ...project, stage: "planning" }, "planning", 0, 0, false, false, undefined, text);
  assert.equal(flow.draft?.shots.length, 12);
  assert.equal(flow.progressLabel, "已整理 11 镜 · 正在写第 12 镜");
  const queued = projectFlow({ ...project, stage: "planning" }, "planning", 0, 0, true, false, undefined, text);
  assert.equal(queued.progressLabel, "等待开始规划");
});

test("production activity coalesces streaming counts and preserves distinct review rounds", () => {
  let log = recordProduction([], "authoring", "已接收 15 个字符");
  log = recordProduction(log, "authoring", "已接收 25 个字符");
  assert.equal(log.length, 1);
  assert.equal(log[0].detail, "已接收 25 个字符");
  for (const phase of ["checking", "reviewing", "repairing", "checking", "reviewing"]) {
    log = recordProduction(log, phase, "");
  }
  assert.equal(log.length, 6);
  assert.equal(recordProduction(log, "unrelated", ""), log);
});

function savedStoryboard(project, text) {
  const raw = JSON.parse(text);
  return { ...project, title: raw.title, direction: raw.direction, concept: raw.concept, summary: raw.summary,
    stage: raw.review ? "review" : "rendering", plan: parseMotionPlan(text) };
}

test("inspiration prompts request the advertised duration and preserve their preview scenes through rendering", async () => {
  const { inspiration } = await import("../src/app/motion/inspiration.ts");
  const previews = Object.keys(rendererLabels).flatMap(renderer => {
    const group = inspiration[renderer];
    assert.ok(group.previews.length > 0, renderer);
    return group.previews;
  });
  assert.equal(new Set(previews.map(p => p.prompt)).size, previews.length);
  for (const { name, seconds, prompt, plan: sample } of previews) {
    assert.equal(Number(prompt.match(/(\d+)\s*秒/)?.[1]), seconds, name);
    const { options, ...format } = sample;
    const ready = savedStoryboard(project, JSON.stringify({ ...format, ...options }));
    const body = videoGenerationTaskRequestBody(projectRequest(ready));
    assert.deepEqual(body.motion.scenes, JSON.parse(JSON.stringify(options.scenes)));
  }
});

test("scene and layer controls reject malformed paths, gradients and animation curves before preview", () => {
  const layer = { color: "#af356e", ellipse: [30, 50], from: [12, 30, 5, 0], to: [50, 36, 20, 30],
    timing: [0.1, 0.8], via: [42, 18], opacity: [0, 1], easing: "out", endColor: "#ef4761" };
  const scene = { ...plan.scenes[0], shape: "vector", background: ["#faf2dd", "#ff88a0"], ink: "#884444", layers: [layer] };
  const make = changes => savedStoryboard(project, JSON.stringify({ ...plan, scenes: [{ ...scene, ...changes }] }));
  assert.deepEqual(make({}).plan.options.scenes[0], scene);
  assert.deepEqual(make({ shape: "voxelArt" }).plan.options.scenes[0].layers, [layer]);
  assert.throws(() => make({ shape: "voxelArt", layers: [] }));
  for (const invalid of [{ text: "mixed" }, { path: [] }, { ellipse: [0, 12] }, { opacity: [0, 2] }, { endColor: "red" },
    { easing: "invalid" }, { timing: [0.8, 0.4] }, { stroke: -4 }, { via: [201, 30] }, { font: "invalid" }]) {
    assert.throws(() => make({ layers: [{ ...layer, ...invalid }] }));
  }
  assert.throws(() => make({ background: ["invalid"] }));
  assert.throws(() => make({ ink: 123 }));
  assert.throws(() => make({ layers: Array(33).fill(layer) }));
});

test("closing titles preserve word spacing and accept up to 24 Unicode characters", () => {
  const create = title => savedStoryboard(project, JSON.stringify({
    ...plan, scenes: [{ ...plan.scenes[0], shape: "signal", title }],
  }));
  for (const title of ["MOTION DESIGN", "光".repeat(24)]) {
    const body = videoGenerationTaskRequestBody(projectRequest(create(title)));
    assert.equal(body.motion.scenes[0].title, title);
  }
  assert.throws(() => create("光".repeat(25)));
});

test("review and revision retain concept, chapter and camera independently of onscreen text", () => {
  const scene = { ...plan.scenes[0], chapter: "聚合", title: "FIELD", shape: "voxelText", camera: [-4, 4, 1] };
  const proposal = { ...plan, concept: "从无序到有序", direction: "镜头回正", review: true, scenes: [scene] };
  const review = savedStoryboard(project, JSON.stringify(proposal));
  assert.equal(review.stage, "review");
  assert.equal(review.title, plan.title);
  const render = videoGenerationTaskRequestBody(projectRequest({ ...review, stage: "rendering" }));
  assert.deepEqual(render.motion.scenes, [scene]);
  const revision = projectRequest({ ...review, stage: "planning", prompt: "换成蓝色",
    turns: [...review.turns, { role: "user", content: "换成蓝色" }] });
  const context = JSON.parse(revision.dialogue.at(-1).content);
  assert.equal(context.concept, proposal.concept);
  assert.equal(context.direction, proposal.direction);
  assert.deepEqual(context.scenes, [scene]);
  for (const patch of [{ title: " " }, { chapter: 42 }, { shape: "wave" }, { camera: [1, 2] },
    { camera: [91, 0, 1] }, { camera: [0, -76, 1] }, { camera: [0, 0, 0] }, { camera: [0, 0, "1"] }]) {
    assert.throws(() => savedStoryboard(project, JSON.stringify({ ...proposal, scenes: [{ ...scene, ...patch }] })));
  }
});

test("voxel shots meet at the same projected vertices and remain seekable out of order", async () => {
  const { drawVoxels } = await import("../../motion/animation.js");
  const film = { ...plan, seconds: 6, scenes: [
    { shape: "voxelTunnel", ink: "#101010", color: "#3344ff", camera: [0, 0, 0.8], cues: [0, 0.95] },
    { shape: "voxelWall", frame:"split", title:"变形", ink: "#eeeedd", color: "#ff4130", camera: [23, -18, 1], cues: [0, 0.88] },
  ] };
  function projectFrame(index, fraction, time) {
    const vertices = [];
    const colors = [];
    const context = { globalAlpha: 1, save() {}, translate(x,y) { vertices.push(x,y); }, restore() {}, beginPath() {}, closePath() {},
      fill() { colors.push(this.fillStyle); }, stroke() {}, moveTo() {}, fillRect() {},
      createRadialGradient() { return { addColorStop() {} }; }, lineTo(x, y) { vertices.push(x, y); } };
    drawVoxels(context, 1280, 720, film, index, fraction, time, film.scenes[index].ink);
    assert.ok(vertices.length > 1000 && vertices.every(Number.isFinite));
    return { vertices, colors };
  }
  const cut = projectFrame(0, 1, 3);
  const later = projectFrame(1, 0.9, 5.7);
  assert.notDeepEqual(later, cut);
  assert.deepEqual(projectFrame(1, 0, 3), cut);
  assert.deepEqual(projectFrame(1, 0.9, 5.7), later);
  film.scenes[1].cues = [0, 0.96];
  const beforeStrike = projectFrame(1, 0.9, 5.7);
  assert.notDeepEqual(beforeStrike.vertices, later.vertices);
  assert.notDeepEqual(beforeStrike.colors, later.colors);
});

test("spatial cues travel with the shot to the renderer and retime its sound", async () => {
  const { score } = await import("../../motion/score.mjs");
  const render = (shape, cues) => {
    const scene = { ...plan.scenes[0], shape, cues };
    const ready = savedStoryboard(project, JSON.stringify({ ...plan, scenes: [scene], audio: true, music: "foley", volume: 80 }));
    const body = videoGenerationTaskRequestBody(projectRequest(ready));
    assert.deepEqual(body.motion.scenes[0].cues, cues);
    return score({ ...body.motion, seconds: body.seconds }, 12000);
  };
  for (const shape of ["silk", "voxelCloud", "voxelSphere", "bloom"]) {
    const a = render(shape, [0, 0.4, 0.8]), b = render(shape, [0, 0.6, 0.8]);
    assert.ok(a.subarray(0, 48000).equals(b.subarray(0, 48000)));
    assert.ok(!a.subarray(96000, 101000).equals(b.subarray(96000, 101000)));
    for (const cues of [[], [0.3,0.3], [0.5,0.1], [1]]) assert.throws(() => render(shape, cues));
  }
  assert.throws(() => render("rings", [0.5]));
});

test("director effort follows clarifications, edits and resumed plans but never local rendering", () => {
  const start = { ...project, model: "gpt-6.3-astra", reasoningEffort: "max" };
  const asked = directorReply(start, JSON.stringify({ question: "品牌叫什么？" }));
  const continued = JSON.parse(JSON.stringify({ ...asked, prompt: "拾光", stage: "planning",
    turns: [...asked.turns, { role: "user", content: "拾光" }] }));
  const body = value => videoGenerationTaskRequestBody(projectRequest(value));
  assert.equal(body(start).reasoning_effort, "max");
  assert.equal(body(continued).reasoning_effort, "max");
  const ready = savedStoryboard(continued, JSON.stringify(plan));
  assert.ok(!("reasoning_effort" in body(ready)));
  assert.equal(body({ ...ready, stage: "planning", model: "gpt-6.1-terra", reasoningEffort: "none" }).reasoning_effort, "none");
  for (const reasoningEffort of [undefined, "auto"]) {
    assert.ok(!("reasoning_effort" in body({ ...start, reasoningEffort })));
  }
  assert.ok(!("reasoning_effort" in body(project)));
});

test("effort choices respect the selected model and select the first supported level", async () => {
  const { selectedReasoningEffort } = await import("../src/lib/reasoning-effort.ts");
  assert.equal(selectedReasoningEffort(["low", "high"], "none"), "low");
  assert.equal(selectedReasoningEffort(["none", "low", "high"], "none"), "none");
  assert.equal(selectedReasoningEffort(["low", "high"], "max"), "low");
  assert.equal(selectedReasoningEffort([], "low"), undefined);
  assert.equal(selectedReasoningEffort(["low", "medium", "high"]), "low");
});

test("sound study survives approval, rendering and director revision with all timing cues intact", async () => {
  const { default: reel } = await import("../../motion/testdata/resonance.json");
  const review = savedStoryboard(project, JSON.stringify(reel));
  assert.equal(review.stage, "review");
  assert.deepEqual(storyboardFrames(review.plan).cuts, [0, 3.5, 5, 6.5, 8, 11, 12.5, 15]);
  const body = videoGenerationTaskRequestBody(projectRequest({ ...review, stage: "rendering" }));
  assert.equal(body.motion.imprint, reel.imprint);
  assert.equal(body.motion.music, "foley");
  assert.deepEqual(body.motion.scenes, reel.scenes);
  const revision = projectRequest({ ...review, stage: "planning", turns: [...review.turns, { role: "user", content: "改色" }] });
  assert.deepEqual(JSON.parse(revision.dialogue.at(-1).content).scenes, reel.scenes);
  const wave = reel.scenes.find(scene => scene.shape === "fieldWave");
  for (const cues of [[], [0, 0.1, 0.1], [0.5, 0.2], [0, 1], [-0.1], ["0"], Array(9).fill(0).map((_, i) => i/10)]) {
    assert.throws(() => savedStoryboard(project, JSON.stringify({ ...reel, scenes: [{ ...wave, cues }] })));
  }
  for (const shape of ["typeBounce", "typeEcho", "typeFocus", "lockup"]) {
    assert.throws(() => savedStoryboard(project, JSON.stringify({ ...reel, scenes: [{ ...plan.scenes[0], shape, title: " " }] })));
  }
  assert.throws(() => savedStoryboard(project, JSON.stringify({ ...reel, imprint: "a".repeat(25) })));
});

test("the stills show the formed mesh, the unfolded fibres and the legible closing title", () => {
  const scenes = ["voxelSphere", "silk", "signal"].map(shape => ({ ...plan.scenes[0], shape, title: "变化" }));
  const { plan: ready } = savedStoryboard(project, JSON.stringify({ ...plan, seconds: 9, scenes }));
  const { stills, cuts } = storyboardFrames(ready);
  const positions = stills.map((t, i) => (t-cuts[i])/(cuts[i+1]-cuts[i]));
  assert.ok(positions[0] > 0.53 && positions[0] < 0.77);
  assert.ok(positions[1] > 0.6 && positions[1] < 0.74);
  assert.ok(positions[2] > 0.84 && positions[2] < 1);
});

test("a folded light sculpture and multi-stop path are available to any director", () => {
  const layer = { color: "#a126e0", ellipse: [40,50], from: [0,10,1,0], to: [50,50,60,90],
    keys: [[0.2,40,10,12,15],[0.6,60,70,80,120]] };
  const shot = { ...plan.scenes[0], shape: "silk", weave: [4,-3,92], camera: [30,-24,0.9], layers: [layer] };
  const make = change => savedStoryboard(project, JSON.stringify({ ...plan, scenes: [{ ...shot, ...change }] }));
  assert.deepEqual(projectRequest(make({})).motion.scenes, [shot]);
  for (const weave of [[-2, 1, 0], [13,0,42], [5,7,1], [6,-1,101], [0.25,0,9], [], ""]) {
    assert.throws(() => make({ weave }));
  }
  for (const keys of [[], [[0,1,1,1,1]], [[0.5,0,0,-3,0]], [[0.4,0,1,5]], [...layer.keys].reverse(), Array(9).fill(layer.keys[0])]) {
    assert.throws(() => make({ layers: [{ ...layer, keys }] }));
  }
  assert.throws(() => make({ layers: [{ ...layer, via: [50,50] }] }));
});

test("layer keys hit the authored poses without resetting opacity or losing the hold outside timing", async () => {
  const { motionPose } = await import("../../motion/animation.js");
  const layer = { from: [20,30,40,0], to: [50,60,80,360], keys: [[0.25,70,65,110,120],[0.75,46,60,65,320]],
    timing: [0.25,0.75], opacity: [0,1], easing: "linear" };
  assert.deepEqual(motionPose(layer, 0.1), [...layer.from,0]);
  assert.deepEqual(motionPose(layer, 0.375), [70,65,110,120,0.25]);
  assert.deepEqual(motionPose(layer, 0.5), [58,62.5,87.5,220,0.5]);
  assert.deepEqual(motionPose(layer, 0.625), [46,60,65,320,0.75]);
  assert.deepEqual(motionPose(layer, 1), [...layer.to,1]);
});

test("poster labels fit the frame at both orientations, including when rotated", async () => {
  const { fitPosterLabel } = await import("../../motion/animation.js");
  const metrics = { width: 530, actualBoundingBoxAscent: 42, actualBoundingBoxDescent: 36 };
  for (const [w,h] of [[1280,720],[720,1280]]) {
    for (const degrees of [0,37,90]) {
      const angle = degrees*Math.PI/180;
      const [x,y,size] = fitPosterLabel(w,h,metrics,0,0,100,angle);
      for (const dx of [-265,265]) for (const dy of [-42,36]) {
        const scale = size*Math.min(w,h)/10000;
        const u = x/100 + (dx*Math.cos(angle)-dy*Math.sin(angle))*scale/w;
        const v = y/100 + (dy*Math.cos(angle)+dx*Math.sin(angle))*scale/h;
        assert.ok(u >= 0.05 && u <= 0.95 && v >= 0.05 && v <= 0.95);
      }
    }
  }
  assert.deepEqual(fitPosterLabel(1280,720,metrics,40,72,6,0), [40,72,6]);
});

test("cubes converge on the wave origin and the field hands off to the string without a white frame", async () => {
  const { drawVoxels } = await import("../../motion/animation.js");
  const { drawField } = await import("../../motion/kinetic.js");
  const film = { ...plan, seconds: 12, transition: "cut", scenes: ["voxelCloud", "fieldWave", "signal"].map(
    shape => ({ shape, color: "#ffffff", ink: "#eeeeee", title: "" }),
  ) };
  const frame = (index, u) => {
    let radius = 0;
    const lights = [];
    const g = { globalAlpha: 1, save() {}, restore() {}, translate() {}, beginPath() {}, closePath() {},
      fill() {}, stroke() {}, moveTo() {}, lineTo(x,y) { radius = Math.max(radius, Math.hypot(x,y)); },
      createRadialGradient() { return { addColorStop() {} }; },
      fillRect(x,y,w,h) {
        if (this.fillStyle === "#eeeeee" && w >= 1280 && h >= 720 && this.globalAlpha > 0.5) assert.fail("full-frame flash");
      },
      arc(x,y,r) { lights.push([x,y,r]); },
    };
    if (index === 0) drawVoxels(g,1280,720,film,0,u,4*u,"#eeeeee");
    else drawField(g,1280,720,film,1,u,[0,4,8,12],"#eeeeee","#ffffff");
    return { radius, lights };
  };
  const start = frame(0,0.65);
  const near = frame(0,0.975);
  assert.ok(start.radius > 250 && near.radius > 0 && near.radius < start.radius / 2);
  assert.deepEqual(frame(0,1),frame(1,0));
  assert.equal(frame(1,1).lights.length,1);
  assert.deepEqual(frame(0,0.975),near);
  film.transition = "fade";
  assert.ok(frame(0,1).radius > 250);
});

test("particle waves join the vortex at the same coordinates, including after seeking backwards", async () => {
  const { drawField } = await import("../../motion/kinetic.js");
  const { default: film } = await import("../../motion/testdata/resonance.json");
  function dots(index, time) {
    const points = [];
    const g = { globalAlpha: 1, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, fill() {},
      createRadialGradient() { return { addColorStop() {} }; }, arc(x,y,r) { points.push(x,y,r); } };
    drawField(g,1280,720,film,index,time, [0,3.5,5,6.5,8,11,12.5,15], "#eeeeee","#ff4111");
    assert.ok(points.length > 3000 && points.every(Number.isFinite));
    return points;
  }
  const atCut = dots(4,1);
  const next = dots(5,0);
  assert.equal(next.length,atCut.length);
  assert.ok(next.every((n, i) => Math.abs(n-atCut[i]) < 1e-6));
  const later = dots(5,0.6);
  assert.notDeepEqual(later,atCut);
  assert.deepEqual(dots(4,1),atCut);
});

test("one foley cue moves the actual transient without changing duration or stereo layout", async () => {
  const { score } = await import("../../motion/score.mjs");
  const rate = 12000;
  const render = (cue, volume=80) => score({ ...plan, seconds: 3, music: "foley", volume,
    scenes: [{ ...plan.scenes[0], shape: "signal", cues: [cue] }] },rate);
  const a = render(0.25), b = render(0.5);
  assert.equal(a.length,3*rate*4);
  assert.ok(a.equals(render(0.25)));
  assert.ok(render(0.25,0).every(n => n === 0));
  const rms = (buf, at) => {
    let power = 0;
    for (let k = at*rate; k < (at+0.06)*rate; k++) power += buf.readInt16LE(4*k)**2;
    return Math.sqrt(power/(0.06*rate));
  };
  assert.ok(rms(a,0.75) > 2*rms(b,0.75));
  assert.ok(rms(b,1.5) > 2*rms(a,1.5));
});

test("a horizontal split reserves the left title column and a vertical split keeps the mesh above it", async () => {
  const { drawVoxels } = await import("../../motion/animation.js");
  const film = { ...plan, scenes: [{ ...plan.scenes[0], shape: "voxelWall", title: "合奏", frame: "split" }] };
  function bounds(w,h) {
    const vertices = [];
    let x = 0, y = 0;
    const context = { globalAlpha: 1, save() {}, translate(dx,dy) { x+=dx; y+=dy; }, restore() {}, beginPath() {}, closePath() {}, fill() {},
      stroke() {}, moveTo() {}, fillRect() {}, createRadialGradient() { return { addColorStop() {} }; },
      lineTo(a,b) { vertices.push([a+x,b+y]); } };
    drawVoxels(context,w,h,film,0,0.78,3.9,"#ffffff");
    assert.ok(vertices.length > 1000);
    return { x: Math.min(...vertices.map(p=>p[0]))/w, y: Math.max(...vertices.map(p=>p[1]))/h };
  }
  assert.ok(bounds(1280,720).x > 0.42);
  assert.ok(bounds(720,1280).y < 0.66);
});

test("pulse places the sound of a pluck on the requested frame while keeping the underlying beat", async () => {
  const { score } = await import("../../motion/score.mjs");
  const rate = 12000;
  const render = cue => score({ ...plan, seconds: 3, music: "pulse", volume: 72,
    scenes: [{ ...plan.scenes[0], shape: "signal", cues: [cue] }] },rate);
  const early = render(0.21), late = render(0.46);
  assert.deepEqual(early.subarray(0,rate*2),late.subarray(0,rate*2));
  assert.ok(!early.subarray(rate*2.6,rate*3).equals(late.subarray(rate*2.6,rate*3)));
  assert.ok(early.equals(render(0.21)));
});

test("project cache scope and ordered image IDs survive a question, reload, production and revision", () => {
  const images = Array.from({ length: 12 }, (_, i) => ({ id: "ref-" + i, name: "product-" + i + ".png" }));
  const initial = { ...project, images };
  const asked = directorReply(initial, JSON.stringify({ question: "希望突出什么？" }));
  const answer = { ...asked, taskId: "answer", stage: "planning", prompt: "包装", turns: [...asked.turns, {role:"user", content:"包装"}] };
  const approved = { ...directorReply(answer, JSON.stringify(brief)), taskId: "render", stage: "rendering" };
  for (const item of [initial, answer, approved, { ...approved, taskId: "revise", stage: "planning" }]) {
    const body = videoGenerationTaskRequestBody(projectRequest(JSON.parse(JSON.stringify(item))));
    assert.equal(body.project_id, project.id);
    assert.deepEqual(body.image_ids, images.map(image => image.id));
    assert.ok(!("prompt_cache_key" in body));
    assert.ok(!JSON.stringify(body).includes("product-"));
  }
});

test("a failed draft resumes after reload, while ordinary revisions start from the last approved source", () => {
  const draftFiles = { "main.js": "const x=;\nfunction draw(t){}" };
  const failed = { ...project, stage: "failed", failedStage: "rendering", brief, draftFiles, previousFiles: { "main.js": "old" } };
  const resumed = JSON.parse(JSON.stringify({ ...failed, stage: failed.failedStage, taskId: "retry" }));
  const body = videoGenerationTaskRequestBody(projectRequest(resumed));
  assert.deepEqual(body.production, { brief, files: draftFiles, resume: true });
  assert.equal(body.client_task_id, "retry");
  const revised = { ...resumed, stage: "planning", turns: [...project.turns, { role: "user", content: "慢一点" }] };
  assert.ok(!JSON.stringify(projectRequest(revised)).includes("function draw"));
});

test("switching renderers reuses the brief and model but never mixes source files", () => {
  const original = { ...project, stage: "complete", artifact: { files: { "main.js": "function draw(){}" } }, brief };
  assert.equal(revisionFiles(original, "hyperframes"), original.artifact.files);
  assert.equal(revisionFiles(original, "remotion"), undefined);
  const next = { ...original, renderer: "remotion", stage: "rendering", reasoningEffort: "high", draftFiles: { "Film.jsx": "export default ()=>null" } };
  const body = videoGenerationTaskRequestBody(projectRequest(next));
  assert.equal(body.renderer, "remotion");
  assert.equal(body.reasoning_effort, "high");
  assert.equal(body.model, project.model);
  assert.deepEqual(body.production, { brief, files: next.draftFiles, resume: true });
  assert.throws(() => videoGenerationTaskRequestBody({ renderer: "remotion", motion: plan }));
});

test("only newly submitted images belong to the turn while future requests inherit the project library", () => {
  const first = { id: "one", name: "产品.png" };
  const next = { id: "two", name: "底图.png" };
  const images = [first, next];
  const sent = addedAssets([first], images);
  assert.deepEqual(sent, [{ ...next, number: 2 }]);
  assert.deepEqual(addedAssets(images, images), []);
  assert.deepEqual(addedAssets(images, [next]), []);
  const restored = JSON.parse(JSON.stringify({ ...project, images, turns: [{ ...project.turns[0], images: sent }] }));
  assert.deepEqual(projectMessages(restored).records[0].images, sent);
  assert.deepEqual(projectRequest(restored).imageIds, ["one", "two"]);
  assert.deepEqual(projectRequest({ ...restored, stage: "rendering", brief }).imageIds, ["one", "two"]);
});

test("planning previews only streamed fields and never invents the next shot", () => {
  const text = JSON.stringify({ ...brief, title: '包含 "shots" 和 {花括号}', audio: false, shots: [
    {chapter:"第一镜", start:0, description:'第一句，"第二句"。'},
    {chapter:"转场",start:1.25,description:"推近镜头"},
  ] });
  for (let i = 0; i < text.length; i++) planningPreview(text.slice(0, i));
  const preview = planningPreview(text.slice(0,text.indexOf("镜头")));
  assert.equal(preview.summary, brief.summary);
  assert.equal(planningPreview('{"title":"短片","summary":"光点逐渐').summary, "光点逐渐");
  for (const suffix of ["\\", "\\u", "\\u89", "\\u89c"]) {
    assert.equal(planningPreview('{"direction":"暖色' + suffix).direction, "暖色");
  }
  assert.equal(planningPreview('{"direction":"暖色\\"').direction, '暖色"');
  assert.equal(preview.status, "正在写第 2 镜");
  assert.deepEqual(preview.shots[1], { chapter:"转场", start:1.25, description:"推近" });
  assert.equal(preview.shots[0].description, '第一句，"第二句"。');
  assert.equal(planningPreview(text).writing, false);
  assert.equal(planningPreview('{"questions":[{"question":"主题"}]}').shots.length, 0);
});

test("active model and browser phases show confirmed shot numbers only", () => {
  const active = { ...project, brief, stage: "rendering" };
  const run = (phase, shot, queued = false, stopping = false) => projectFlow(active, phase, 4, 70, queued, stopping, shot);
  assert.equal(run("checking", 1).workingShot, 0);
  assert.equal(run("rendering", 2).workingShot, 1);
  assert.equal(run("rendering", 2).tab, "process");
  assert.equal(run("rendering", 2).hasVideo, true);
  for (const phase of ["reviewing", "authoring", "repairing"]) {
    assert.equal(run(phase, 1).workingShot, 0);
    assert.equal(run(phase, 0).workingShot, undefined);
  }
  for (const phase of ["muxing", "saving"]) {
    assert.equal(run(phase, 1).workingShot, undefined);
    assert.equal(run(phase).hasFrames, true);
    assert.equal(run(phase).current, 3);
  }
  for (const shot of [0, 3, 1.5, undefined]) assert.equal(run("checking", shot).workingShot, undefined);
  assert.equal(run("checking", 1, true).workingShot, undefined);
  assert.equal(run("rendering", 1, false, true).workingShot, undefined);
});

test("resume preserves review notes without submitting them as model input", () => {
  const note = { note: "标题溢出，缩短字号", state: "pending", files: ["Film.jsx"] };
  const draft = { ...project, stage: "rendering", renderer: "remotion", brief, draftFiles: { "Film.jsx": "source" }, draftRevisions: [note] };
  const next = { note: "", files: ["scene-intro.jsx"], state: "checked" };
  assert.deepEqual(reviewHistory(draft, [next]), [note, next]);
  assert.deepEqual(reviewHistory(draft), [note]);
  assert.deepEqual(projectRequest(draft).production, { brief, files: draft.draftFiles, resume: true });
});

test("confirmation actions stay in model history without duplicating user bubbles", () => {
  const text = "确认计划，使用 Remotion 制作";
  const user = { id: "user", role: "user", content: text };
  const action = { ...user, id: "action", action: true };
  const next = { ...project, turns: [user, action, { ...user, id: "next", content: "换个颜色" }] };
  assert.deepEqual(projectMessages(next).records.map(turn => turn.id), ["user", "next"]);
  assert.equal(projectRequest(next).dialogue[1].content, text);
});

test("review requests preserve the browser cut sheet and frames without adding media generation fields", () => {
  const source = { ...project, stage: "rendering", brief, draftFiles: { "main.js": "draw" } };
  const request = projectRequest(source);
  const inspection = { cuts: "sheet", frames: [{ time: 0.25, image: "still" }] };
  const body = videoGenerationTaskRequestBody({ ...request, production: { ...request.production, inspection } });
  assert.equal(body.production.inspection, inspection);
  assert.equal(body.production.resume, true);
  assert.equal(body.production.files["main.js"], "draw");
  assert.equal(body.motion, undefined);
  assert.equal(body.plan_only, undefined);
});

test("mixed project assets keep per-kind numbers and send only the render contract", () => {
  const image = { name: "private.png", id: "i" };
  const clip = { name: "private.mp4", id: "v", kind: "video", durationMs: 2500, width: 320, height: 180,
    hasAudio: true, previewId: "p", previewKey: "server:p", storageKey: "server:v", mimeType: "video/mp4" };
  const track = { id: "a", name: "private.wav", storageKey: "server:a", kind: "audio", hasAudio: true, durationMs: 5000 };
  const gif = { ...clip, id: "gif", previewId: "g", hasAudio: false, mimeType: "image/gif" };
  const sent = addedAssets([], [clip, track, image, gif]);
  assert.deepEqual(sent.map(asset => asset.number), [1, 1, 1, 2]);
  assert.equal(addedAssets([clip, track, image], [track, image, gif])[0].number, 1);
  const restored = JSON.parse(JSON.stringify({ ...project, images: [image], media: [clip, track, gif],
    turns: [{ ...project.turns[0], images: sent }] }));
  assert.deepEqual(projectMessages(restored).records[0].images, sent);
  for (const renderer of ["hyperframes", "remotion"]) {
    for (const stage of ["planning", "rendering"]) {
      const body = videoGenerationTaskRequestBody(projectRequest({ ...restored, renderer, stage, brief }));
      assert.deepEqual(body.image_ids, ["i"]);
      assert.deepEqual(body.motion_media, [
        { kind: "video", id: "v", durationMs: 2500, width: 320, height: 180, hasAudio: true, previewId: "p" },
        { kind: "audio", id: "a", durationMs: 5000, hasAudio: true },
        { kind: "video", id: "gif", durationMs: 2500, width: 320, height: 180, hasAudio: false, previewId: "g" },
      ]);
      assert.doesNotMatch(JSON.stringify(body), /private\.|server:/);
    }
  }
});
