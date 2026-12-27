import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { canvasAgentMessageRunStatus } from "../src/app/canvas/agent/canvas-agent-run-state.ts";
import { canvasAgentToolMessage } from "../src/app/canvas/agent/canvas-agent-presentation.ts";
import { Task } from "../src/components/ai-elements/task.tsx";
import { Tool, ToolDetails } from "../src/components/ai-elements/tool.tsx";
import { RunStatus } from "../src/components/ai-elements/run-status.tsx";
import { CanvasAgentQuestionCard } from "../src/app/canvas/canvas-agent-interaction.tsx";
import { CanvasAgentExecution } from "../src/app/canvas/canvas-agent-execution.tsx";
import { CanvasAgentExecutionTrace } from "../src/app/canvas/canvas-agent-execution-trace.tsx";
import { CanvasEngine } from "../src/app/canvas/canvas-engine.tsx";
import { ImageResults } from "../src/app/image/components/image-results.tsx";
import { Conversation } from "../src/components/ai-elements/conversation.tsx";
import { TooltipProvider } from "../src/components/ui/tooltip.tsx";

const render = (component, props, ...children) => renderToStaticMarkup(createElement(component, props, ...children));

test("canvas generation reports elapsed time and known progress without covering previews or exports", () => {
 const view = (node, exporting = false) => render(TooltipProvider, {}, createElement(CanvasEngine, {
  tool: "select", viewport: { x: 0, y: 0, zoom: 1 }, canvasSize: { width: 800, height: 600 }, exporting,
  nodes: [{ id: "output", x: 40, y: 40, width: 320, height: 180, generation_status: "loading", ...node }],
  connections: [], selectedNodeIDs: new Set(),
 }));
 for (const [type, label] of Object.entries({ image: "图片", video: "视频", panorama: "全景图", audio: "音频" })) {
  const html = view({ type });
  assert.ok(html.includes(`正在生成${label}`));
  assert.match(html, /\d\d:\d\d/);
  assert.doesNotMatch(html, /role="progressbar"|空.+?节点</);
 }
 assert.match(view({ type: "video", generation_progress: 0 }), /aria-valuenow="0"/);
 assert.match(view({ type: "image", height: 80, generation_progress: 37 }), /aria-valuenow="37"/);
 const preview = view({ type: "image", url: "/preview.png", generation_progress: 43 });
 assert.match(preview, /生成中.*43%/);
 assert.doesNotMatch(preview, /role="progressbar"/);
 assert.doesNotMatch(view({ type: "image" }, true), /正在生成图片/);
 assert.doesNotMatch(view({ type: "image", generation_status: "success" }), /正在生成图片/);
});

test("video results preserve queued, saving, stopped and recoverable failure states", () => {
 const now = "2026-11-10T00:00:00Z";
 const scenarios = [
  { status: "loading", taskStatus: "queued", runStatus: "waiting", title: "视频排队中" },
  { status: "loading", taskStatus: "running", runStatus: "running", title: "正在生成视频" },
  { status: "loading", taskStatus: "running", taskProgress: 0, runStatus: "running", title: "正在生成视频" },
  { status: "loading", taskStatus: "running", taskProgress: 42, runStatus: "running", title: "正在生成视频" },
  { status: "loading", taskStatus: "running", taskProgress: 100, runStatus: "running", title: "正在保存视频", body: "正在获取生成结果" },
  { status: "error", runStatus: "error", title: "视频生成失败", body: "重试视频生成", error: "isolated failure" },
  { status: "error", canRecoverVideo: true, runStatus: "error", title: "原视频任务待恢复", body: "恢复原任务", error: "isolated save failure" },
  { status: "cancelled", canRecoverVideo: true, runStatus: "cancelled", title: "原视频任务待恢复", body: "恢复原任务" },
  { status: "cancelled", runStatus: "cancelled", title: "视频生成已终止", body: "此视频任务已停止" },
 ];
 for (const scenario of scenarios) {
  const turn = { id: "turn", createdAt: now, processingStartedAt: now, prompt: "隔离视频提示词", model: "isolated-video", mode: "video", size: "auto", count: 1, status: scenario.status === "loading" ? scenario.taskStatus === "queued" ? "queued" : "generating" : scenario.status, referenceImages: [], images: [{ id: "video", mediaType: "video", ...scenario }] };
  const html = render(TooltipProvider, {}, createElement(Conversation, {}, createElement(ImageResults, {
   conversationId: "conversation", selectedConversation: { id: "conversation", turns: [turn] }, progressByTurnKey: { "conversation:turn": { message: "正在生成视频" } }, formatConversationTime: () => "刚刚",
  })));
  if (scenario.status === "loading") {
   assert.match(html, /aria-label="视频 1"/);
   assert.doesNotMatch(html, /data-ai-element="run-status"/);
  } else {
   assert.match(html, new RegExp(`data-ai-element="run-status" data-status="${scenario.runStatus}"`));
   assert.ok(html.includes("视频 1 · isolated-video"));
   assert.match(html, /data-slot="card-footer"/);
  }
  assert.ok(html.includes(scenario.title), scenario.title);
  if (scenario.body) assert.ok(html.includes(scenario.body), scenario.body);
  if (scenario.status === "loading") assert.match(html, /终止生成/);
  else assert.doesNotMatch(html, />终止生成</);
  const activeIndicators = html.match(/<(?=[^>]*data-active="true")[^>]*generation-dots[^>]*>/g) || [];
  assert.equal(activeIndicators.length, scenario.runStatus === "running" ? 1 : 0, "Only running video tasks animate");
  if (scenario.status === "error") assert.match(html, /aria-label="复制脱敏报错信息"/);
  assert.equal(html.split(`>${scenario.title}<`).length - 1, 1, "The task status is shown once");
  const hasProgress = scenario.taskProgress !== undefined && scenario.taskProgress < 100;
  assert.equal(html.includes('data-slot="progress"'), hasProgress, "Only reported generation progress is shown");
  if (hasProgress) assert.ok(html.includes(`aria-valuenow="${scenario.taskProgress}"`));
  if (scenario.taskProgress === 100) assert.doesNotMatch(html, /data-status="success"|data-slot="progress"/);
  if (scenario.error) assert.ok(html.includes(scenario.error));
 }
});

test("the current server execution overrides stale canvas message status", () => {
 for (const status of ["waiting", "interrupted", "cancelled", "error", "success"]) {
  assert.equal(canvasAgentMessageRunStatus({ id: "current", status: "running" }, { assistantId: "current", status }), status);
 }
 assert.equal(canvasAgentMessageRunStatus({ id: "history", status: "success" }, { assistantId: "current", status: "error" }), "success");
 assert.equal(canvasAgentMessageRunStatus({ id: "current", status: "thinking" }), "running");
});
test("a pending user question prevents presenting a task as complete", () => {
 assert.equal(canvasAgentMessageRunStatus({ id: "current", status: "success" }, { assistantId: "current", status: "success" }, true), "waiting");
 assert.equal(canvasAgentMessageRunStatus({ id: "current", status: "waiting" }, { assistantId: "current", status: "running" }, true), "running");
});
test("task headers distinguish saved terminal and waiting states", () => {
 for (const [status, label] of Object.entries({ waiting: "等待处理", interrupted: "执行中断", cancelled: "已停止", error: "执行失败" })) {
  const html = render(Task, { status, timing: "1s" }, "已保存的工具记录");
  assert.ok(html.includes(label)); assert.match(html, /aria-expanded="true"/); assert.doesNotMatch(html, /执行完成/);
 }
 assert.match(render(Task, { status: "success", timing: "1s" }, "记录"), /aria-expanded="false"/);
});
test("running task headers and activity lines use the same spinner", async () => {
 const { AgentActivityLine } = await import("../src/components/agent/agent-activity-line.tsx");
 const task = render(Task, { status: "running", timing: "1s" }, "记录");
 const activity = render(AgentActivityLine, {}, "正在处理任务");
 const spinner = html => html.match(/<svg(?=[^>]*data-slot="spinner")([^>]*)>/)?.[1].match(/class="([^"]*)"/)?.[1];
 assert.ok(spinner(task));
 assert.ok(spinner(activity));
 assert.equal(spinner(task), spinner(activity));
});
test("failed tools expose both copyable input and output for repair", () => {
 const html = render(Tool, { title: "校验配置", state: "output-error" }, createElement(ToolDetails, { name: "validate_contracts", input: { model: "test" }, output: "schema invalid" }));
 assert.match(html, /执行失败/); assert.match(html, /schema invalid/); assert.match(html, /复制工具输入/); assert.match(html, /复制工具输出/);
});
test("tools preserve stopped and explicit status labels and distinguish pending work from approval", () => {
 assert.match(render(Tool, { title: "读取文档", state: "output-denied" }), /已停止/);
 assert.match(render(Tool, { title: "读取文档", state: "output-denied", statusLabel: "已中断" }), /已中断/);
 assert.match(render(Tool, { title: "更新配置", state: "output-available", statusLabel: "已调整" }), /已调整/);
 const pending = render(Tool, { title: "生成图片", state: "pending" });
 assert.match(pending, /data-state="pending"/);
 assert.match(pending, /data-status="pending"/);
 assert.match(pending, /待继续/);
 assert.doesNotMatch(pending, /等待确认|data-slot="spinner"/);
 assert.match(render(Tool, { title: "删除文件", state: "approval-requested" }), /等待确认/);
});

test("paused canvas tools and unstarted nodes remain pending without requesting approval", () => {
 const base = { id: "paused", type: "operation", kind: "read", label: "读取画布", detail: "", status: "running", tool: { name: "get_canvas_summary", input: {} } };
 const paused = render(CanvasAgentExecution, { nodes: [], running: false, entry: base });
 assert.match(paused, /data-state="pending"/);
 assert.match(paused, /待继续/);
 assert.doesNotMatch(paused, /approval-requested|data-slot="spinner"/);
 const idle = render(CanvasAgentExecution, { nodes: [{ id: "image", type: "image", title: "参考图" }], running: false, entry: { ...base, kind: "generate", status: "waiting", nodeId: "image" } });
 assert.match(idle, /待生成/);
 assert.match(idle, /data-state="pending"/);
 assert.doesNotMatch(idle, /approval-requested/);
});
test("running tools stay collapsed and canvas errors expose readable messages instead of JSON", () => {
 const html = render(Tool, { title: "继续节点生成", state: "input-available", expandOnRunning: false }, "参数");
 assert.match(html, /aria-expanded="false"/);
 assert.equal(canvasAgentToolMessage({ code: "media_retry_requires_confirmation", message: "请先征得用户明确同意", ok: false }), "请先征得用户明确同意");
 assert.equal(canvasAgentToolMessage('{"code":"media_retry_requires_confirmation","message":"请先征得用户明确同意","ok":false}'), "请先征得用户明确同意");
 assert.equal(canvasAgentToolMessage(""), undefined);
});
test("canvas read steps without visible details cannot expand an empty panel", () => {
 const html = render(CanvasAgentExecution, { nodes: [], running: false, entry: { id: "read", type: "operation", kind: "read", label: "已读取画布", detail: "内部读取摘要", status: "success", tool: { name: "get_canvas_summary", input: {}, output: { ok: true, nodeCount: 12 } } } });
 assert.match(html, /已读取画布/);
 assert.doesNotMatch(html, /aria-expanded|trace-collapsible-trigger|内部读取摘要/);
});
test("canvas failed steps expand only their readable error details", () => {
 const html = render(CanvasAgentExecution, { nodes: [], running: false, entry: { id: "failed", type: "operation", kind: "read", label: "读取画布失败", detail: "内部错误", status: "error", tool: { name: "get_canvas_summary", input: {}, output: { ok: false, message: "画布版本已更新，请重新读取" } } } });
 assert.match(html, /aria-expanded="true"/);
 assert.match(html, /画布版本已更新，请重新读取/);
 assert.doesNotMatch(html, /内部错误|&quot;ok&quot;/);
});
test("canvas execution shows plans, workflow contents and failed node context", () => {
 const base = { id: "step", type: "operation", label: "正在更新执行计划", status: "success", detail: "操作已完成" };
 const plan = render(CanvasAgentExecution, { nodes: [], running: false, entry: { ...base, kind: "plan", tool: { name: "update_plan", input: { steps: [{ id: "one", title: "制作分镜", status: "in_progress" }] } } } });
 assert.match(plan, /执行计划/); assert.match(plan, /制作分镜/);
 const workflow = render(CanvasAgentExecution, { nodes: [], running: false, entry: { ...base, kind: "workflow", label: "搭建画布工作流", tool: { name: "create_canvas_workflow", input: { steps: [{ key: "one", title: "林夏" }, { key: "two", title: "公寓", dependsOn: ["one"] }] } } } });
 assert.match(workflow, /林夏/); assert.match(workflow, /公寓（依赖：林夏）/);
 const failed = render(CanvasAgentExecution, { nodes: [], running: false, entry: { ...base, kind: "edit", label: "正在更新节点", status: "error", detail: "节点不存在", tool: { name: "update_node", input: { nodeId: "missing-node" } } } });
 assert.match(failed, /missing-node/); assert.match(failed, /节点不存在/);
});
test("a tool batch containing an execution plan does not nest a second progress plan", () => {
 const html = render(CanvasAgentExecutionTrace, {
  nodes: [], running: true, renderText: (text) => text,
  entries: [
   { id: "read", type: "operation", kind: "read", label: "已读取节点", status: "success", detail: "", tool: { name: "get_node", input: {}, output: { ok: true } } },
   { id: "plan", type: "operation", kind: "plan", label: "正在更新执行计划", status: "success", detail: "", tool: { name: "update_plan", input: { steps: [{ id: "check", title: "核对任务", status: "in_progress" }] }, output: { ok: true } } },
  ],
 });
 assert.match(html, /执行计划/);
 assert.match(html, /核对任务/);
 assert.doesNotMatch(html, /执行步骤/);
});
test("confirmation displays its reason without selecting or submitting an answer", () => {
 let answers = 0;
 const html = render(CanvasAgentQuestionCard, { active: true, busy: false, onAnswer: () => { answers++; return true; }, question: { id: "approval", kind: "confirmation", question: "删除选中节点？", reason: "删除后相关连线会清理", options: ["确认删除", "取消"], request: "删除节点" } });
 assert.match(html, /需要确认/); assert.match(html, /删除后相关连线会清理/); assert.match(html, /Agent 等待确认/); assert.equal(answers, 0);
});
test("canvas and studio present one editable question at a time with a shared progress header", () => {
 const questions = [{ question: "这组图的风格？", options: ["电影感", "极简"] }, { question: "品牌名称？", options: [] }];
 const canvas = render(CanvasAgentQuestionCard, { active: true, busy: false, onAnswer: () => true, question: { id: "q", questions, options: [], question: "需求", kind: "clarification" } });
 const studio = renderStudioImage({ studioAgent: { runId: "run", model: "planner" } }, { id: "run", status: "waiting", events: [], result: { tasks: [], question: { callId: "q", text: "需求", questions } } });
 for (const html of [canvas, studio]) {
   assert.match(html, /第 1 题，共 2 题/);
   assert.match(html, /这组图的风格？/);
   assert.doesNotMatch(html, /品牌名称？/);
   assert.match(html, /跳过/);
   assert.equal((html.match(/data-slot="questionnaire-choice"/g) || []).length, 2);
 }
});

test("stopping feedback stays distinct from a completed cancellation", () => {
 const html = render(RunStatus, { status: "running", stopping: true });
 assert.match(html, /正在停止/); assert.match(html, /aria-busy="true"/); assert.doesNotMatch(html, /执行完成/);
});

test("tasks without process content do not expose an empty disclosure", () => {
 for (const status of ["success", "running", "error"]) {
  const html = render(Task, { status, timing: "1s" }, [null, false, undefined]);
  assert.match(html, /data-ai-element="task"/);
  assert.doesNotMatch(html, /aria-expanded|data-agent-process-toggle/);
 }
});

test("failed canvas tasks expose retry even without response text", async () => {
 const { CanvasAgentConversation } = await import("../src/app/canvas/canvas-agent-conversation.tsx");
 const { Conversation } = await import("../src/components/ai-elements/conversation.tsx");
 const { TooltipProvider } = await import("../src/components/ui/tooltip.tsx");
 const renderConversation = props => render(TooltipProvider, {}, createElement(Conversation, {}, createElement(CanvasAgentConversation, props)));
 const retryButton = html => html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find(button => button.replace(/<[^>]*>/g, "") === "重试");
 const props = { messages: [{ id: "user", role: "user", text: "继续生成" }, { id: "agent", role: "assistant", text: "", status: "running" }], nodes: [], onRetry() {}, onEdit() {}, editDisabled: false, busy: false };
 for (const status of ["error", "interrupted", "cancelled"]) {
  const html = renderConversation({ ...props, run: { assistantId: "agent", status }, resumable: true, onResume() {} });
  assert.match(html, /data-agent-retry-actions/);
  assert.ok(retryButton(html));
  assert.doesNotMatch(html, /继续未完成任务/);
 }
 const busy = renderConversation({ ...props, run: { assistantId: "agent", status: "error" }, busy: true });
 assert.match(retryButton(busy), /^<button[^>]*disabled=""/);
 const uncertain = renderConversation({ ...props, messages: [{ id: "user", role: "user", text: "继续" }, { id: "agent", role: "assistant", text: "执行状态待核实：工具任务已结束，但未返回执行结果。请先核对画布状态。", status: "error" }], resumable: true, onResume() {} });
 assert.match(uncertain, /data-agent-status-unknown="true"/);
 assert.match(uncertain, /执行状态待核实/);
 assert.doesNotMatch(uncertain, /data-agent-retry-actions|继续未完成任务|aria-label="重试"/);
 for (const extra of [{ run: { assistantId: "agent", status: "running" } }, { run: { assistantId: "agent", status: "waiting" }, pendingQuestion: "确认删除？", resumable: true, onResume() {} }]) {
  const html = renderConversation({ ...props, ...extra });
  assert.doesNotMatch(html, /data-agent-retry-actions|aria-label="重试"/);
 }
 const awaitingMediaChoice = renderConversation({ ...props, run: { assistantId: "agent", status: "waiting" }, resumable: false, onResume() {} });
 assert.doesNotMatch(awaitingMediaChoice, /data-agent-retry-actions|继续未完成任务/);
});

function renderStudioImage(turn, agentRun) {
 const base = {
  id: "turn", createdAt: "2026-11-10T00:00:00Z", prompt: "海报", model: "image-model", mode: "generate", size: "1024x1024",
  count: 1, status: "queued", referenceImages: [], images: [{ id: "placeholder", status: "loading", taskStatus: "queued" }],
 };
 return render(TooltipProvider, {}, createElement(Conversation, {}, createElement(ImageResults, {
  conversationId: "conversation", selectedConversation: { id: "conversation", turns: [{ ...base, ...turn }] },
  progressByTurnKey: { "conversation:turn": { agentRun } }, formatConversationTime: () => "刚刚",
 })));
}

test("studio shows the original generation parameters beside prompt reuse", () => {
 const prompt = turn => renderStudioImage(turn).split('data-message-role="assistant"')[0].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
 const single = prompt({ status: "success", images: [{ id: "one", status: "success", url: "/one.png" }] });
 assert.match(single, /海报 image-model 自动 1:1 1 张 复用提示词/);
 assert.doesNotMatch(single, /刚刚|文生图|你|编辑/);
 const batch = prompt({ size: "3136x1344", sizeSelection: { mode: "ratio", aspectRatio: "21:9", resolution: "2k" }, quality: "high", count: 3 });
 assert.match(batch, /image-model 高 21:9 2K 3 张 复用提示词/);
 assert.match(prompt({ size: "1008x784", sizeSelection: { mode: "custom" } }), /1008×784 1 张/);
 assert.match(prompt({ size: "auto" }), /自动 自动画幅 1 张/);
 assert.match(prompt({ mode: "video", size: "16:9", videoResolution: "720p", videoSeconds: 5 }), /720p · 5 秒 16:9 1 个视频/);
 assert.doesNotMatch(prompt({ mode: "chat" }), /1 张|1:1/);
});

test("studio planning, questions and submitted images use live Agent state instead of the original queue slot", () => {
 const turn = { studioAgent: { runId: "run", model: "planner" } };
 const run = { id: "run", status: "running", events: [{ stage: "generating" }], result: { tasks: [] } };
 const planning = renderStudioImage(turn, run);
 assert.ok(planning.includes("智能生成") && planning.includes("正在分析需求"));
 assert.doesNotMatch(planning, /排队中|文生图|0 \/ 1|任务在后台执行/);
 const waiting = renderStudioImage(turn, { ...run, status: "waiting", result: { tasks: [], question: { text: "需要几张？", callId: "q" } } });
 assert.match(waiting, /需要几张？/);
 assert.doesNotMatch(waiting, /排队中|data-slot="spinner"|正在生成图片/);
 const submitted = renderStudioImage(turn, { ...run, events: [{ stage: "tool", status: "running", tool: "get_generation_task", message: "等待媒体任务完成" }],
  result: { tasks: [{ id: "a", settings: { size: "1536x1024" } }, { id: "b", settings: { size: "1024x1536" } }] } });
 assert.ok(submitted.includes("已返回 0 / 2 张") && submitted.includes("image-model"));
 assert.match(submitted.split('data-message-role="assistant"')[0], /多尺寸[\s\S]*2 张/);
 assert.match(submitted, /aria-expanded="false"/);
 assert.ok(submitted.includes("1536×1024") && submitted.includes("1024×1536"));
 assert.equal((submitted.match(/data-slot="spinner"/g) || []).length, 1);
 assert.doesNotMatch(submitted, /排队中|任务在后台执行|0 \/ 1/);
});

test("an out-of-order Agent result is actionable in its slot while the rest of the turn is running", () => {
 const turn = {
  studioAgent: { runId: "run", model: "planner" },
  images: [
   { id: "observer", status: "loading", taskStatus: "queued" },
   { id: "second-0", taskId: "second", status: "success", url: "/images/second.png" },
  ],
 };
 const html = renderStudioImage(turn, { id: "run", status: "running", events: [], result: {
  tasks: [{ id: "first", settings: { size: "1536x640" } }, { id: "second", settings: { size: "1088x640" } }],
 } });
 assert.match(html, /第 1 张 · 1536×640[\s\S]*data-image-result-card/);
 assert.match(html, /已返回 1 \/ 2 张/);
 assert.equal(html.split("data-image-result-card").length - 1, 1);
 assert.match(html, /终止生成任务/);
 assert.match(html, />下载</);
 for (const label of ["查看原图", "局部重绘", "加入编辑", "公开图片"]) {
  const button = html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0];
  assert.ok(button, label);
  assert.doesNotMatch(button, /disabled=""/);
 }
 assert.doesNotMatch(html, /正在整理结果|已完成/);
});

test("completed studio results keep the collapsed process above the image and the caption below it", () => {
 const url = "https://example.test/generated/poster.png";
 const turn = {
  studioAgent: { runId: "run", model: "planner" }, status: "success",
  images: [
   { id: "saved", status: "success", url, width: 1536, height: 1024 },
   { id: "answer", status: "message", text_response: `活动海报已生成。图片： ${url}\n\n[设计说明](https://example.test/guide)` },
  ],
 };
 const html = renderStudioImage(turn, { id: "run", status: "success", events: [{ stage: "tool", status: "success", message: "生成图片" }] });
 assert.doesNotMatch(html, /已生成 \d+ 张|data-result-header/);
 assert.doesNotMatch(html, /执行完成|结果已保存|>已完成<|Agent 回复|>模型回复</);
 assert.match(html, />下载</);
 assert.match(html, /查看生成详情/);
 assert.equal(html.split("data-agent-process-toggle").length - 1, 1);
 assert.match(html, /<button(?=[^>]*data-agent-process-toggle)(?=[^>]*aria-expanded="false")[^>]*>[\s\S]*生成过程[\s\S]*data-image-result-card[\s\S]*活动海报已生成/);
 assert.ok(!html.includes(`href="${url}"`));
 assert.doesNotMatch(html, /打开原文件|图片：|poster\.png<\/a>/);
 assert.match(html, /查看原图/);
 assert.match(html, /href="https:\/\/example.test\/guide"[^>]*>设计说明/);
 const direct = renderStudioImage({ status: "success", images: turn.images.slice(0, 1) });
 assert.doesNotMatch(direct, /已生成 \d+ 张|data-result-header/);
 assert.doesNotMatch(direct, /data-agent-process-toggle|>已完成</);
});

test("smart generation identifies the historical mode and keeps downloads outside the collapsed steps", () => {
 const turn = {
  studioAgent: { runId: "run", model: "planner" }, status: "success", count: 2,
  images: [
   { id: "first", status: "success", url: "/one.png", width: 1536, height: 640 },
   { id: "second", status: "success", url: "/two.png", width: 1088, height: 640 },
  ],
 };
 const run = { id: "run", status: "success", events: [{ stage: "tool", status: "success", message: "生成图片" }] };
 const html = renderStudioImage(turn, run);
 const [prompt, reply] = html.split('data-message-role="assistant"');
 assert.match(prompt, /智能生成[\s\S]*多尺寸[\s\S]*2 张/);
 assert.doesNotMatch(reply, /多尺寸/);
 assert.match(reply, /生成过程[\s\S]*1 步[\s\S]*<\/button>[\s\S]*下载全部[\s\S]*data-image-result-card/);
 assert.match(renderStudioImage(turn), /下载全部/);
 assert.doesNotMatch(renderStudioImage({ ...turn, studioAgent: undefined }), /智能生成/);
});

test("studio keeps image actions on each card and batch downloads in the header", () => {
 const first = { id: "one", status: "success", url: "/one.png", width: 1536, height: 640 };
 const second = { id: "two", status: "success", url: "/two.webp", width: 1088, height: 640 };
 for (const images of [[first], [first, second]]) {
  const html = renderStudioImage({ status: "success", count: images.length, images });
  const [header, ...cards] = html.split("data-image-result-card");
  assert.equal(cards.length, images.length);
  assert.doesNotMatch(header, /已生成 \d+ 张|查看生成详情|>下载</);
  assert.equal(header.includes("下载全部"), images.length > 1);
  for (const card of cards) {
   assert.match(card, /公开图片/);
   assert.match(card, /查看生成详情/);
   assert.match(card, />下载</);
   assert.doesNotMatch(card, /下载全部|下载已选/);
  }
 }
});

test("studio video cards keep per-result metadata, references and actions separate from batch controls", () => {
 const first = { id: "one", status: "success", mediaType: "video", videoUrl: "/one.mp4", resolution: "720p", width: 1280, height: 720, generationDurationMs: 31000 };
 const second = { ...first, id: "two", videoUrl: "/two.mp4", width: 1920, height: 1080, generationDurationMs: 76000 };
 for (const images of [[first], [first, second]]) {
  const html = renderStudioImage({
   mode: "video", status: "success", size: "16:9", count: images.length, images,
   videoReferenceVideoURLs: ["/ref.mp4"], videoReferenceAudioURLs: ["/ref.wav"],
  });
  const [header, ...cards] = html.split("data-video-result-card");
  assert.equal(cards.length, images.length);
  assert.match(header, /预览参考视频 1/);
  assert.match(header, /预览参考音频 1/);
  assert.doesNotMatch(header, /移除参考|已生成|查看生成详情|>下载</);
  if (images.length === 1) assert.doesNotMatch(header, /data-result-header|耗时/);
  else { assert.match(header, /下载全部/); assert.doesNotMatch(header, /最长耗时|本轮总耗时/); }
  assert.match(cards[0], /1280 × 720[\s\S]*耗时 00:31/);
  if (cards[1]) assert.match(cards[1], /1920 × 1080[\s\S]*耗时 01:16/);
  for (const card of cards) {
   assert.match(card, /draggable="true"[\s\S]*引用视频[\s\S]*查看生成详情[\s\S]*>下载</);
   assert.doesNotMatch(card, /下载全部|下载已选|公开图片|局部重绘/);
  }
 }
});

test("studio captions avoid repeated previews without losing text-only replies or retry controls", () => {
 const url = "https://example.test/generated/hero.png";
 const note = `活动横幅 ![原图](${url})`;
 const html = renderStudioImage({
  studioAgent: { runId: "run", model: "planner" }, status: "success", images: [
   { id: "saved", status: "success", url, text_response: note },
   { id: "reply", status: "message", text_response: note },
  ],
 });
 assert.equal(html.split("活动横幅").length - 1, 1);
 assert.ok(!html.includes(`href="${url}"`));
 assert.doesNotMatch(html, /<img[^>]+hero\.png/);
 const onlyLink = renderStudioImage({ status: "success", images: [
  { id: "saved", status: "success", url, text_response: `图片：[打开原文件](${url})` },
 ] });
 assert.doesNotMatch(onlyLink, /打开原文件|图片：|data-ai-element="message-response"/);
 const text = renderStudioImage({ status: "message", images: [{ id: "reply", status: "message", text_response: "请补充尺寸" }] });
 assert.match(text, /请补充尺寸/);
 assert.match(text, /重试生成/);
 assert.doesNotMatch(text, /已生成 1 张图片/);
});

test("studio keeps delivered images distinct from a failed Agent and explains group restrictions", () => {
 const html = renderStudioImage({
  studioAgent: { runId: "run", model: "planner" }, status: "error", images: [{ id: "saved", status: "success", url: "/saved.png" }],
 }, { id: "run", status: "error", error: "媒体任务失败或已停止", events: [
  { stage: "tool", tool: "get_generation_task", status: "error", output: "Image generation is not enabled for this group (no charge for this request)." },
 ] });
 assert.match(html, /当前分组未开通生图/);
 assert.doesNotMatch(html, /继续任务/);
 assert.doesNotMatch(html, /已生成 \d+ 张/);
 assert.match(html, /data-image-result-card/);
 assert.doesNotMatch(html, />已完成<|排队中|正在生成图片/);
});

test("studio times individual media tasks during generation and retains their reported duration", () => {
 const taskCreatedAt = new Date(Date.now() - 29000).toISOString();
 const image = { id: "img", taskCreatedAt, status: "loading", taskStatus: "running" };
 const active = renderStudioImage({ status: "generating", images: [image] });
 assert.match(active, /正在生成图片[\s\S]*role="timer"[\s\S]*耗时 [0-9]{2}:[0-9]{2}/);
 assert.equal(active.split('role="timer"').length - 1, 1);
 assert.doesNotMatch(renderStudioImage({ images: [{ ...image, taskStatus: "queued" }] }), /role="timer"|耗时/);
 const preview = renderStudioImage({ status: "generating", images: [{ ...image, url: "/preview.png" }] });
 assert.match(preview, /正在生成图片[\s\S]*role="timer"/);
 const result = { ...image, status: "success", taskStatus: "success", url: "/done.png", width: 5440, height: 3060, generationDurationMs: 31000 };
 const completed = renderStudioImage({ status: "success", images: [result] });
 const [header, card] = completed.split("data-image-result-card");
 assert.doesNotMatch(header, /data-result-header|5440 × 3060|耗时/);
 assert.match(card, /5440 × 3060[\s\S]*耗时 00:31[\s\S]*查看生成详情/);
 assert.doesNotMatch(completed, /role="timer"/);
 const batch = renderStudioImage({ status: "success", completedAt: "2026-11-10T00:01:45Z", count: 3, images: [
  result, { ...result, id: "second", generationDurationMs: 66000 }, { ...result, id: "third", generationDurationMs: undefined },
 ] });
 const [summary, first, second, third] = batch.split("data-image-result-card");
 assert.match(summary, /本轮总耗时 01:45/);
 assert.match(first, /耗时 00:31/);
 assert.match(second, /耗时 01:06/);
 assert.doesNotMatch(third, /耗时/);
});

test("direct image loading distinguishes queueing from generation and uses only reported progress", () => {
 const queued = renderStudioImage({});
 assert.equal(queued.split("图片排队中").length - 1, 1);
 assert.doesNotMatch(queued, /data-slot="spinner"|data-slot="progress"/);
 const running = progress => renderStudioImage({ status: "generating", images: [{ id: "img", status: "loading", taskStatus: "running", taskProgress: progress }] });
 assert.match(running(), /正在生成图片/);
 assert.doesNotMatch(running(), /data-slot="progress"/);
 assert.match(running(37), /aria-valuenow="37"/);
 const preview = renderStudioImage({ status: "generating", images: [{ id: "img", status: "loading", taskStatus: "running", taskProgress: 37, url: "/partial.png" }] });
 assert.match(preview, /正在生成图片 · 37%/);
 assert.doesNotMatch(preview, /查看原图|公开图片|已完成/);
 assert.doesNotMatch(running(100), />已完成<|data-slot="progress"/);
});

test("large Agent batches resolve completed images without rescanning slots", () => {
  let reads = 0;
  const tasks = Array.from({ length: 40 }, (_, i) => ({ id: "task" + i, settings: { size: "1024x1024" } }));
  const images = tasks.map(({ id }) => ({
    id: id + "-0", status: "success", url: "/images/" + id + ".png",
    get taskId() { reads++; return id; },
  })).reverse();
  const html = renderStudioImage({ studioAgent: { runId: "run", model: "planner" }, images }, {
    id: "run", status: "running", events: [], result: { tasks },
  });
  assert.equal(html.split("data-image-result-card").length - 1, tasks.length);
  assert.ok(reads < tasks.length * 12, `read task IDs ${reads} times`);
});

test("comparison cards show each model and split task time from the complete turn", () => {
 const images = ["first-model", "second-model"].map(model => ({
   model, id: model, status: "success", url: "/" + model + ".png", generationDurationMs: 45000,
   taskCreatedAt: "2026-11-10T00:00:05Z", taskStartedAt: "2026-11-10T00:00:15Z", taskUpdatedAt: "2026-11-10T00:00:50Z",
 }));
 const html = renderStudioImage({ status: "success", count: 2, images, imageTargets: images.map(({ model }) => ({ model })), completedAt: "2026-11-10T00:01:30Z" });
 const [header, first, second] = html.split("data-image-result-card");
 assert.match(header, /本轮总耗时 01:30/);
 assert.match(first, /first-model[\s\S]*任务耗时 00:45/);
 assert.match(second, /second-model[\s\S]*任务耗时 00:45[\s\S]*用此模型再生成一张/);
});
