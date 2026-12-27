import assert from "node:assert/strict";
import test from "node:test";
import { parseCanvasAgentSessions } from "../src/app/canvas/agent/canvas-agent-sessions.ts";
import { canvasAgentManualMediaNodeIDs } from "../src/app/canvas/agent/canvas-agent-execution.ts";
import { canvasVideoParameters, canvasVideoSettingsValue, canvasVideoSettingsPatch } from "../src/app/canvas/canvas-video-parameters.ts";

test("regeneration copies submitted settings into a clean draft without reusing paid tasks or result URLs", async () => {
  const { canvasAgentRegenerationDraft } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "original", type: "image", title: "海报", prompt: "本地提示词", x: 100, y: 120, width: 300, height: 200, generation_model: "old-model", generation_count: 3 };
  const result = { ...node, prompt: "实际提交的完整提示词", generation_model: "submitted-model", generation_reference_urls: ["/reference.png"], generation_status: "error", generation_error: "failed", generation_progress: 100, generation_started_at: 42, task_id: "paid-task", url: "/kept.png", batch_child_ids: ["child-a", "child-b", "child-c"], script_node_id: "script" };
  const draft = canvasAgentRegenerationDraft({ node, result }, "retry");
  assert.equal(draft.id, "retry");
  assert.equal(draft.prompt, result.prompt);
  assert.equal(draft.generation_model, "submitted-model");
  assert.equal(draft.generation_count, 3);
  assert.deepEqual(draft.generation_reference_urls, ["/reference.png"]);
  draft.generation_reference_urls.push("/new.png");
  assert.deepEqual(result.generation_reference_urls, ["/reference.png"]);
  assert.equal(draft.generation_status, "idle");
  for (const key of ["task_id", "url", "batch_child_ids", "script_node_id", "generation_error", "generation_started_at", "generation_progress"]) assert.equal(draft[key], undefined);
  assert.equal(result.url, "/kept.png");
});

test("partial image regeneration defaults to only failed and cancelled slots without changing successful outputs", async () => {
  const { canvasAgentRegenerationDraft } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "batch", type: "image", generation_count: 4, prompt: "confirmed" };
  const result = { ...node, task_id: "original", generation_status: "success", url: "/kept.png" };
  const item = { node, result, slots: [{ index: 0, status: "success", node: result }, { index: 1, status: "error" }, { index: 2, status: "success", node: { ...result, id: "third", url: "/third.png" } }, { index: 3, status: "cancelled" }] };
  assert.equal(canvasAgentRegenerationDraft(item, "retry").generation_count, 2);
  assert.equal(item.node.generation_count, 4);
  assert.equal(item.slots[0].node.url, "/kept.png");
  item.slots[3].status = "running";
  assert.throws(() => canvasAgentRegenerationDraft(item, "retry"), /尚未结束/);
});

test("regeneration source links resolve across history windows within the saved conversation", async () => {
  const { canvasAgentGenerationSources } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const item = { node: { id: "poster", type: "image", prompt: "original" } };
  const original = { id: "original", choice: "generate", items: [item] };
  const retry = { id: "retry", choice: "generate", source: { reviewId: "original", nodeId: "poster" }, items: [{ node: { id: "new-poster", type: "image" } }] };
  const messages = [{ role: "assistant", generationReviews: [original] }, ...Array.from({ length: 40 }, () => ({ role: "user", text: "later" })), { role: "assistant", generationReviews: [retry] }];
  assert.equal(canvasAgentGenerationSources(messages).get("retry"), item);
  assert.equal(canvasAgentGenerationSources(messages.slice(1)).has("retry"), false);
  assert.equal(canvasAgentGenerationSources([{ role: "user", generationReviews: [original] }, messages.at(-1)]).has("retry"), false);
  assert.equal(canvasAgentGenerationSources([messages.at(-1), messages[0]]).has("retry"), false);
});

test("saved regeneration links retain their origin and reject malformed or self-referencing identities", () => {
  const review = { id: "new", choice: "generate", source: { reviewId: "original", nodeId: "poster" }, items: [{ node: { id: "retry", type: "image" } }] };
  const session = { id: "s", title: "retry", messages: [{ id: "a", role: "assistant", text: "done", generationReviews: [review] }], protocolMessages: [], createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z", agentState: { phase: "complete", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] } };
  assert.deepEqual(parseCanvasAgentSessions([session])[0].messages[0].generationReviews[0].source, review.source);
  for (const source of [null, { reviewId: 7, nodeId: "poster" }, { reviewId: "original", nodeId: "" }, { reviewId: "new", nodeId: "poster" }]) {
    assert.throws(() => parseCanvasAgentSessions([{ ...session, messages: [{ ...session.messages[0], generationReviews: [{ ...review, source }] }] }]), /对话记录数据无效/);
  }
});

test("result comparison reports submitted prompt, count and explicit false changes without runtime noise", async () => {
  const { canvasAgentGenerationChanges } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "before", type: "image", prompt: "local", generation_model: "model", generation_count: 3 };
  const before = { node, result: { ...node, prompt: "submitted", generation_status: "success", generation_progress: 100 } };
  const after = { node: { ...node, id: "after", prompt: "edited", generation_count: 1 } };
  assert.deepEqual(canvasAgentGenerationChanges(before, after), [{ label: "提示词", before: "submitted", after: "edited" }, { label: "模型与参数", before: "model · 3 张", after: "model · 1 张" }]);
  assert.deepEqual(canvasAgentGenerationChanges(before, { node: before.result, result: { ...before.result, generation_status: "loading", generation_progress: 23, task_id: "different" } }), []);
  assert.deepEqual(canvasAgentGenerationChanges({ node: { type: "video", generation_video_watermark: true } }, { node: { type: "video", generation_video_watermark: false } }), [{ label: "视频水印", before: "开启", after: "关闭" }]);
});

test("native regeneration batches show each child once and keep failed children in their original slots", async () => {
  const { canvasAgentReviewedOutputs, canvasAgentReviewedSlots, canvasAgentReviewedStatus } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "batch", type: "image", generation_count: 3 };
  const result = { ...node, task_id: "new-task", generation_status: "success", url: "/first.png", batch_child_ids: ["a", "b", "c"] };
  const outputs = [
    { ...result, id: "a", batch_child_ids: undefined },
    { ...result, id: "b", batch_child_ids: undefined, generation_status: "error", url: "", generation_error: "failed" },
    { ...result, id: "c", batch_child_ids: undefined, url: "/third.png" },
  ];
  const item = { node, result, outputs };
  assert.deepEqual(canvasAgentReviewedOutputs(item, []).map(node => node.url), ["/first.png", "/third.png"]);
  assert.deepEqual(canvasAgentReviewedSlots(item, []).map(slot => slot.status), ["success", "error", "success"]);
  assert.equal(canvasAgentReviewedStatus({ id: "review", choice: "generate", items: [item] }, []), "部分完成");
  assert.deepEqual(canvasAgentReviewedOutputs(item, [{ ...outputs[0], task_id: "later", url: "/replacement.png" }]).map(node => node.url), ["/first.png", "/third.png"]);
});

test("regeneration retains media settings and accepts recorded panorama children with their own task identities", async () => {
  const { canvasAgentRegenerationDraft } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const video = { id: "video", type: "video", generation_video_audio: false, generation_video_watermark: false, generation_video_seconds: 8, generation_video_parameters: { seed: 12 } };
  const draft = canvasAgentRegenerationDraft({ node: video }, "new-video");
  assert.equal(draft.generation_video_audio, false);
  assert.equal(draft.generation_video_watermark, false);
  assert.equal(draft.generation_video_seconds, 8);
  draft.generation_video_parameters.seed = 20;
  assert.equal(video.generation_video_parameters.seed, 12);
  const panorama = { id: "panorama", type: "panorama", task_id: "task-one", generation_status: "success", batch_child_ids: ["one", "two"] };
  const child = { ...panorama, id: "two", task_id: "task-two", batch_root_id: "panorama", batch_child_ids: undefined, url: "/two.png" };
  const review = { id: "review", choice: "generate", items: [{ node: panorama, result: panorama, outputs: [child] }] };
  const session = { id: "s", title: "审核", messages: [{ id: "a", role: "assistant", text: "完成", generationReviews: [review] }], protocolMessages: [], createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", agentState: { phase: "complete", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] } };
  assert.equal(parseCanvasAgentSessions([session])[0].messages[0].generationReviews[0].items[0].outputs[0].task_id, "task-two");
  child.batch_root_id = "unrelated";
  assert.throws(() => parseCanvasAgentSessions([session]), /对话记录数据无效/);
});

test("manual confirmation contains only this turn's unsubmitted media nodes with idle live status", () => {
  const result = (id, values) => ({ role: "tool", toolCallId: id, content: JSON.stringify({ nodeId: id, ...values }) });
  const ids = ["idle", "completed", "running", "failed", "submitted", "deleted"];
  const messages = [
    { role: "assistant", toolCalls: ids.map(id => ({ id, name: "generate_image", arguments: {} })) },
    ...ids.map(id => result(id, { ok: true, status: "idle", submitted: id === "submitted" })),
    result("failed", { status: "failed" }),
    result("unrelated", { status: "idle", submitted: false }),
    { role: "tool", toolCallId: "invalid", content: "{" },
  ];
  const nodes = [
    { id: "idle", generation_status: "idle" }, { id: "completed", generation_status: "success" },
    { id: "running", generation_status: "loading" }, { id: "failed", generation_status: "error" },
    { id: "submitted", generation_status: "idle" }, { id: "unrelated", generation_status: "idle" },
  ];
  assert.deepEqual(canvasAgentManualMediaNodeIDs(messages, nodes), ["idle"]);
});

test("shared video review settings preserve explicit false and reject invalid duration", () => {
  const node = { generation_video_model: "sora-2", generation_video_seconds: 10, generation_video_audio: false, generation_video_watermark: false };
  const current = canvasVideoSettingsValue(canvasVideoParameters(node));
  assert.equal(current.taskCount, 1);
  const patch = canvasVideoSettingsPatch(node.generation_video_model, { generateAudio: false, watermark: false, seconds: "not-a-number", parameters: { seed: 12 } });
  assert.deepEqual(patch, { generation_video_audio: false, generation_video_watermark: false, generation_video_parameters: { seed: 12 } });
});

test("persisted generation questions validate their node identities before rendering a review", () => {
  const question = { id: "q", kind: "confirmation", purpose: "workflow_review", question: "确认生成", reason: "", request: "创建海报", options: ["确认"], nodeIds: ["poster"] };
  const session = { id: "s", title: "审核", messages: [], protocolMessages: [], createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", agentState: { phase: "intake", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [], pendingQuestion: question } };
  assert.deepEqual(parseCanvasAgentSessions([session])[0].agentState.pendingQuestion.nodeIds, ["poster"]);
  for (const patch of [{ nodeIds: "poster" }, { nodeIds: [12] }, { nodeId: 12 }]) {
    assert.throws(() => parseCanvasAgentSessions([{ ...session, agentState: { ...session.agentState, pendingQuestion: { ...question, ...patch } } }]), /对话记录数据无效/);
  }
});

test("confirmed generation cards follow their task and retain the original result after node reuse or deletion", async () => {
  const { canvasAgentReviewedResult, canvasAgentReviewedStatus } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "poster", type: "image", prompt: "confirmed", generation_status: "idle" };
  const result = { ...node, task_id: "first", generation_status: "success", url: "/first.png" };
  const review = { id: "review", choice: "generate", items: [{ node, result }] };
  assert.equal(canvasAgentReviewedStatus(review, [result]), "已完成");
  const later = { ...result, task_id: "second", url: "/second.png" };
  assert.equal(canvasAgentReviewedResult(review.items[0], [later]).url, "/first.png");
  assert.equal(canvasAgentReviewedResult(review.items[0], []).url, "/first.png");
  const live = { ...result, generation_status: "loading", generation_progress: 42 };
  const inProgress = { ...review, items: [{ node, result: { ...live, generation_progress: 0 } }] };
  assert.equal(canvasAgentReviewedResult(inProgress.items[0], [live]).generation_progress, 42);
  assert.equal(canvasAgentReviewedStatus(inProgress, [live]), "生成中");
  assert.equal(canvasAgentReviewedStatus(inProgress, [{ ...live, generation_status: "error" }]), "生成失败");
  assert.equal(canvasAgentReviewedResult(review.items[0], [{ ...result, url: "/manually-replaced.png" }]).url, "/first.png");
  assert.equal(canvasAgentReviewedStatus({ ...review, choice: "defer" }, [result]), "暂不生成");
  assert.equal(review.items[0].node.prompt, "confirmed");
});

test("saved generation cards reject invalid decisions and mismatched result identities", () => {
  const node = { id: "poster", type: "image", prompt: "confirmed" };
  const review = { id: "review", choice: "generate", items: [{ node, result: { ...node, task_id: "task", url: "/result.png" } }] };
  const session = { id: "s", title: "审核", messages: [{ id: "a", role: "assistant", text: "完成", generationReviews: [review] }], protocolMessages: [], createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", agentState: { phase: "intake", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] } };
  assert.equal(parseCanvasAgentSessions([session])[0].messages[0].generationReviews[0].items[0].result.task_id, "task");
  for (const invalid of [{ ...review, choice: "approved" }, { ...review, items: [{ node, result: { ...node, id: "other" } }] }, { ...review, items: [{ node: { ...node, generation_reference_urls: "bad" } }] }]) {
    assert.throws(() => parseCanvasAgentSessions([{ ...session, messages: [{ ...session.messages[0], generationReviews: [invalid] }] }]), /对话记录数据无效/);
  }
});

test("prompt search tool preserves filters and candidates keep their source without accepting malformed rows", async () => {
  const { normalizeCanvasAgentAction } = await import("../src/app/canvas/agent/canvas-agent-tools.ts");
  const { canvasAgentPromptCandidates } = await import("../src/app/canvas/agent/canvas-agent-prompt-search.ts");
  const { canvasAgentActionTrace } = await import("../src/app/canvas/agent/canvas-agent-trace.ts");
  const action = normalizeCanvasAgentAction("search_prompts", { keyword: " 海盐 ", category: "海报", limit: 5 }, "search");
  assert.equal(action.arguments.keyword, "海盐");
  assert.throws(() => normalizeCanvasAgentAction("search_prompts", { keyword: "", category: "", limit: 50 }));
  const item = { id: "favorite:one", title: "海报", prompt: "original prompt", category: "海报", source: "已收藏", tags: [] };
  const output = { ok: true, total: 1, items: [item, { ...item, prompt: 42 }, null] };
  assert.deepEqual(canvasAgentPromptCandidates(output), [item]);
  assert.deepEqual(canvasAgentPromptCandidates(null), []);
  const trace = canvasAgentActionTrace(action, output);
  assert.equal(trace.kind, "read");
  assert.equal(trace.tool.name, "search_prompts");
  assert.equal(trace.tool.output, output);
});

test("result attachments keep the recorded URL and storage identity instead of referencing a mutable node", async () => {
  const { canvasAgentResultReference, canvasAgentReviewedOutputs } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "image", type: "image", title: "结果", url: "/old.png", storage_key: "old", task_id: "original", generation_status: "success", mime_type: "image/png" };
  const reference = canvasAgentResultReference(node);
  assert.equal(reference.source, "attachment");
  assert.equal(reference.url, "/old.png");
  assert.equal(reference.storageKey, "old");
  assert.equal(canvasAgentResultReference(node).id, reference.id);
  assert.equal(canvasAgentResultReference({ ...node, type: "panorama" }).type, "image");
  assert.throws(() => canvasAgentResultReference({ ...node, generation_status: "loading" }));
  assert.throws(() => canvasAgentResultReference({ ...node, type: "text" }));
  const next = { ...node, id: "second", url: "/second.png" };
  assert.deepEqual(canvasAgentReviewedOutputs({ node, result: node, outputs: [next, { ...next, id: "failed", generation_status: "error" }] }, [{ ...node, task_id: "later", url: "/later.png" }]).map(item => item.url), ["/old.png", "/second.png"]);
});

test("image slots retain reported order, partial successes and per-output failures", async () => {
  const { canvasAgentReviewedSlots, canvasAgentReviewedOutputs, canvasAgentReviewedStatus } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "batch", type: "image", generation_count: 3 };
  const first = { ...node, id: "task:output:0", task_id: "task", generation_status: "success", url: "/first.png" };
  const item = { node, result: { ...node, task_id: "task", generation_status: "loading" }, slots: [{ index: 0, status: "success", node: first }, { index: 1, status: "running" }, { index: 2, status: "queued" }] };
  assert.equal(canvasAgentReviewedSlots(item, []).length, 3);
  assert.deepEqual(canvasAgentReviewedOutputs(item, []), [first]);
  assert.equal(canvasAgentReviewedStatus({ id: "review", choice: "generate", items: [item] }, []), "生成中");
  item.slots[1] = { index: 1, status: "error", error: "failed" };
  item.slots[2] = { index: 2, status: "cancelled" };
  assert.equal(canvasAgentReviewedStatus({ id: "review", choice: "generate", items: [item] }, []), "部分完成");
  assert.deepEqual(canvasAgentReviewedOutputs(item, [{ ...first, url: "/later.png" }]), [first]);
});

test("media details show measured dimensions and duration rather than requested settings or generation elapsed time", async () => {
  const { canvasAgentMediaInfo } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  assert.equal(canvasAgentMediaInfo({ generation_size: "4096x4096", generation_video_seconds: 60, duration_ms: 45000, width: 200, height: 200 }), "");
  assert.equal(canvasAgentMediaInfo({ natural_width: 1024, natural_height: 768, bytes: 2048 }), "1024 × 768 · 2 KB");
  assert.equal(canvasAgentMediaInfo({}, { width: 1920, height: 1080, duration: 5.125 }), "1920 × 1080 · 5.13 秒");
  assert.equal(canvasAgentMediaInfo({ media_metadata: { width: 320, height: 180, duration_ms: 4200 } }), "320 × 180 · 4.2 秒");
  assert.equal(canvasAgentMediaInfo({}, { duration: Infinity }), "");
});

test("completed batches show only returned results when no per-image states were recorded", async () => {
  const { canvasAgentReviewedSlots, canvasAgentReviewedStatus } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "image", type: "image", generation_count: 3 };
  const result = { ...node, generation_status: "success", url: "/image.png" };
  const item = { node, result };
  assert.equal(canvasAgentReviewedSlots(item, []).length, 1);
  assert.equal(canvasAgentReviewedStatus({ id: "review", choice: "generate", items: [item] }, []), "已完成");
});

test("persisted image slots reject mismatched tasks, indices and unusable success nodes", () => {
  const node = { id: "image", type: "image" };
  const result = { ...node, task_id: "task", generation_status: "loading" };
  const output = { ...result, id: "task:output:0", generation_status: "success", url: "/image.png" };
  const review = { id: "review", choice: "generate", items: [{ node, result, slots: [{ index: 0, status: "success", node: output }, { index: 1, status: "running" }] }] };
  const session = { id: "s", title: "审核", messages: [{ id: "a", role: "assistant", text: "生成中", generationReviews: [review] }], protocolMessages: [], createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", agentState: { phase: "intake", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] } };
  assert.equal(parseCanvasAgentSessions([session])[0].messages[0].generationReviews[0].items[0].slots[0].node.url, output.url);
  for (const patch of [{ index: 2 }, { status: "bogus" }, { status: "error" }, { node: { ...output, task_id: "other" } }, { node: { ...output, url: "" } }, { node: { ...output, generation_status: "loading" } }]) {
    const invalid = structuredClone(session);
    Object.assign(invalid.messages[0].generationReviews[0].items[0].slots[0], patch);
    assert.throws(() => parseCanvasAgentSessions([invalid]), /对话记录数据无效/);
  }
});

test("persistent parameter summaries distinguish requested settings from media metadata", async () => {
  const { canvasAgentGenerationSummary } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  assert.equal(canvasAgentGenerationSummary({ type: "image", generation_model: "image-model", generation_count: 3, generation_size: "16:9", natural_width: 1920, natural_height: 1080 }), "image-model · 16:9 · 3 张");
  assert.equal(canvasAgentGenerationSummary({ type: "video", generation_video_model: "video-model", generation_video_resolution: "1080p", generation_video_seconds: 8, generation_video_audio: false }), "video-model · 1080p · 8 秒 · 无声");
  assert.equal(canvasAgentGenerationSummary({ type: "audio", generation_audio_model: "audio-model", generation_audio_grok_voice: "eve", generation_audio_grok_format: "wav", generation_audio_grok_speed: 1.2 }), "audio-model · eve · wav · 1.2 倍速");
});

test("querying the original task preserves confirmed content, partial successes and output order", async () => {
  const { canvasAgentQueriedResult } = await import("../src/app/canvas/agent/canvas-agent-task-query.ts");
  const { canvasAgentReviewedStatus } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "poster", type: "image", prompt: "confirmed", generation_model: "model", generation_count: 3 };
  const result = { ...node, task_id: "original", generation_status: "error" };
  const item = { node, result };
  const task = { id: "original", status: "running", output_statuses: ["success", "error", "queued"], data: [{ url: "/first.png", width: 1024, height: 768, bytes: 2048 }] };
  const updated = canvasAgentQueriedResult(item, task);
  assert.equal(updated.node, node);
  assert.equal(updated.result.task_id, "original");
  assert.deepEqual(updated.slots.map(slot => slot.status), ["success", "error", "queued"]);
  assert.equal(updated.slots[0].node.natural_width, 1024);
  const finished = canvasAgentQueriedResult(updated, { id: "original", status: "error", output_statuses: ["success", "error", "error"], data: [] });
  assert.equal(finished.slots[0].node.url, "/first.png");
  assert.equal(canvasAgentReviewedStatus({ id: "review", choice: "generate", items: [finished] }, []), "部分完成");
  assert.throws(() => canvasAgentQueriedResult(item, { ...task, id: "later" }), /不一致/);
  assert.equal(item.result.generation_status, "error");
});

test("queried video and audio results use only the recorded task and image previews cannot become final results", async () => {
  const { canvasAgentQueriedResult } = await import("../src/app/canvas/agent/canvas-agent-task-query.ts");
  for (const type of ["video", "audio"]) {
    const node = { id: type, type };
    const item = { node, result: { ...node, task_id: "original", generation_status: "error" } };
    const updated = canvasAgentQueriedResult(item, { id: "original", status: "success", data: [{ [`${type}_url`]: "/result", storageKey: "stored", bytes: 4096 }] });
    assert.equal(updated.result.url, "/result");
    assert.equal(updated.result.storage_key, "stored");
    assert.equal(updated.result.generation_status, "success");
  }
  const node = { id: "image", type: "image", generation_count: 1 };
  const updated = canvasAgentQueriedResult({ node, result: { ...node, task_id: "original" } }, { id: "original", status: "success", output_statuses: ["success"], data: [{ url: "/preview.png", preview: true }] });
  assert.equal(updated.slots[0].status, "error");
  assert.equal(updated.slots[0].node, undefined);
});

test("querying independent panorama tasks updates only their recorded output slots", async () => {
  const { canvasAgentQueriedResult } = await import("../src/app/canvas/agent/canvas-agent-task-query.ts");
  const node = { id: "panorama", type: "panorama", generation_count: 2 };
  const result = { ...node, task_id: "task-a", generation_status: "error", batch_child_ids: ["a", "b"] };
  const outputs = ["a", "b"].map(id => ({ ...node, id, batch_root_id: node.id, task_id: `task-${id}`, generation_status: "error" }));
  const first = canvasAgentQueriedResult({ node, result, outputs }, { id: "task-a", status: "success", output_statuses: ["success"], data: [{ url: "/a.png" }] });
  assert.deepEqual(first.slots.map(slot => slot.status), ["success", "error"]);
  const second = canvasAgentQueriedResult(first, { id: "task-b", status: "success", output_statuses: ["success"], data: [{ url: "/b.png" }] });
  assert.deepEqual(second.slots.map(slot => slot.node.url), ["/a.png", "/b.png"]);
  assert.equal(second.result.task_id, "task-a");
  assert.equal(second.result.generation_status, "success");
  assert.throws(() => canvasAgentQueriedResult(second, { id: "unrelated-task", status: "success", data: [{ url: "/other.png" }] }), /不一致/);
});

test("generation timestamps use recorded submission time and never node creation or query time", async () => {
  const { canvasAgentGenerationTime } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const { canvasAgentQueriedResult } = await import("../src/app/canvas/agent/canvas-agent-task-query.ts");
  const node = { id: "image", type: "image", created_at: "2026-11-01T00:00:00Z" };
  const item = { node, result: { ...node, task_id: "original", generation_started_at: Date.parse("2026-12-02T00:10:20Z") } };
  assert.equal(canvasAgentGenerationTime(item), "2026-12-02T00:10:20.000Z");
  assert.equal(canvasAgentGenerationTime({ node }), undefined);
  assert.equal(canvasAgentGenerationTime({ node, result: { ...item.result, generation_started_at: Infinity } }), undefined);
  const queried = canvasAgentQueriedResult(item, { id: "original", status: "running", created_at: "2026-12-02T00:10:22Z", updated_at: "2026-12-03T00:00:00Z" });
  assert.equal(canvasAgentGenerationTime(queried), "2026-12-02T00:10:22.000Z");
  const later = canvasAgentQueriedResult(queried, { id: "original", status: "error", created_at: "2026-12-04T00:00:00Z" });
  assert.equal(later.submittedAt, queried.submittedAt);
});

test("queried errors remain at batch level unless they belong to a single image task", async () => {
  const { canvasAgentQueriedResult } = await import("../src/app/canvas/agent/canvas-agent-task-query.ts");
  const node = { id: "image", type: "image", generation_count: 3 };
  const item = { node, result: { ...node, task_id: "original", generation_status: "loading" } };
  const task = { id: "original", status: "error", error: "上游限流，请稍后重试", output_statuses: ["error", "error", "error"], data: [] };
  const batch = canvasAgentQueriedResult(item, task);
  assert.equal(batch.taskError, task.error);
  assert.ok(batch.slots.every(slot => slot.error !== task.error));
  const single = canvasAgentQueriedResult({ ...item, node: { ...node, generation_count: 1 } }, { ...task, output_statuses: ["error"] });
  assert.equal(single.slots[0].error, task.error);
  const recovered = canvasAgentQueriedResult(batch, { ...task, status: "running", error: undefined });
  assert.equal(recovered.taskError, undefined);
});

test("persisted task errors and submission timestamps reject malformed values", () => {
  const node = { id: "image", type: "image" };
  const review = { id: "review", choice: "generate", items: [{ node, result: { ...node, task_id: "original" }, submittedAt: "2026-12-02T00:10:20Z", taskError: "原任务失败" }] };
  const session = { id: "s", title: "审核", messages: [{ id: "a", role: "assistant", text: "失败", generationReviews: [review] }], protocolMessages: [], createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", agentState: { phase: "complete", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] } };
  assert.equal(parseCanvasAgentSessions([session])[0].messages[0].generationReviews[0].items[0].taskError, "原任务失败");
  for (const patch of [{ submittedAt: "invalid" }, { submittedAt: 123 }, { taskError: {} }]) {
    const invalid = structuredClone(session);
    Object.assign(invalid.messages[0].generationReviews[0].items[0], patch);
    assert.throws(() => parseCanvasAgentSessions([invalid]), /对话记录数据无效/);
  }
});

test("interrupted generation records remain unverified until their own task is confirmed", async () => {
  const { canvasAgentReviewedStatus, canvasAgentReviewedResult } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const { canvasAgentQueriedResult } = await import("../src/app/canvas/agent/canvas-agent-task-query.ts");
  const { PENDING_CANVAS_GENERATION_RECOVERY_ERROR } = await import("../src/app/canvas/canvas-generation-context.ts");
  const node = { id: "video", type: "video" };
  const result = { ...node, task_id: "original", generation_status: "error", generation_error: PENDING_CANVAS_GENERATION_RECOVERY_ERROR };
  const item = { node, result };
  const review = { id: "review", choice: "generate", items: [item] };
  assert.equal(canvasAgentReviewedStatus(review, []), "结果待核实");
  assert.equal(canvasAgentReviewedStatus(review, [{ ...result, task_id: "later", generation_status: "success", url: "/later.mp4" }]), "结果待核实");
  const recovered = { ...result, generation_status: "success", generation_error: "", url: "/original.mp4" };
  assert.equal(canvasAgentReviewedStatus(review, [recovered]), "已完成");
  assert.equal(canvasAgentReviewedResult(item, [recovered]).url, "/original.mp4");
  const failed = { ...result, generation_status: "error", generation_error: "供应商明确拒绝请求" };
  assert.equal(canvasAgentReviewedStatus(review, [failed]), "结果待核实");
  const confirmed = canvasAgentQueriedResult(item, { id: "original", mode: "video", status: "error", submission_status: "confirmed", error: failed.generation_error });
  assert.equal(canvasAgentReviewedStatus({ ...review, items: [confirmed] }, [failed]), "生成失败");
  assert.equal(result.generation_error, PENDING_CANVAS_GENERATION_RECOVERY_ERROR);
});

test("unverified results block paid regeneration and exclude unusable image URLs", async () => {
  const { canvasAgentRegenerationDraft, canvasAgentReviewedStatus, canvasAgentReviewedOutputs, canvasAgentResultNeedsVerification } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const { INTERRUPTED_CANVAS_GENERATION_ERROR } = await import("../src/app/canvas/canvas-generation-context.ts");
  const node = { id: "image", type: "image", generation_count: 2 };
  const result = { ...node, task_id: "original", generation_status: "error", generation_error: INTERRUPTED_CANVAS_GENERATION_ERROR };
  assert.throws(() => canvasAgentRegenerationDraft({ node, result }, "new"), /先查询原任务/);
  const success = { ...result, generation_status: "success", generation_error: "", url: "/kept.png" };
  const stale = { ...success, id: "stale", url: "blob:old-page" };
  const item = { node, result, slots: [{ index: 0, status: "success", node: success }, { index: 1, status: "success", node: stale }] };
  assert.equal(canvasAgentResultNeedsVerification(item, []), true);
  assert.equal(canvasAgentReviewedStatus({ id: "review", choice: "generate", items: [item] }, []), "结果待核实");
  assert.deepEqual(canvasAgentReviewedOutputs(item, []).map(node => node.url), ["/kept.png"]);
  const loading = { node, result: { ...result, generation_status: "loading", generation_error: "" } };
  assert.equal(canvasAgentResultNeedsVerification(loading, []), false);
  assert.equal(canvasAgentReviewedStatus({ id: "review", choice: "generate", items: [loading] }, []), "生成中");
});

test("video submission uncertainty remains unverified until a query reports a definitive outcome", async () => {
  const { canvasAgentQueriedResult } = await import("../src/app/canvas/agent/canvas-agent-task-query.ts");
  const { canvasAgentReviewedStatus, canvasAgentRegenerationDraft } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const node = { id: "video", type: "video" };
  const item = { node, result: { ...node, task_id: "original", generation_status: "loading" } };
  const unknown = { id: "original", mode: "video", status: "error", submission_status: "unknown", error: "未收到供应商回执" };
  const pending = canvasAgentQueriedResult(item, unknown);
  const review = { id: "review", choice: "generate", items: [pending] };
  assert.equal(pending.taskError, unknown.error);
  assert.equal(canvasAgentReviewedStatus(review, []), "结果待核实");
  assert.throws(() => canvasAgentRegenerationDraft(pending, "new"), /先查询原任务/);
  const failed = canvasAgentQueriedResult(pending, { ...unknown, submission_status: "confirmed", error: "模型拒绝请求" });
  assert.equal(canvasAgentReviewedStatus({ ...review, items: [failed] }, []), "生成失败");
  assert.equal(canvasAgentRegenerationDraft(failed, "new").id, "new");
  const completed = canvasAgentQueriedResult(pending, { ...unknown, status: "success", submission_status: "confirmed", error: undefined, data: [{ video_url: "/original.mp4" }] });
  assert.equal(canvasAgentReviewedStatus({ ...review, items: [completed] }, []), "已完成");
});

test("Agent keeps library groups, scoped references and task snapshots through tool dispatch", async () => {
  const { normalizeCanvasAgentAction } = await import("../src/app/canvas/agent/canvas-agent-tools.ts");
  const { canvasAgentActionTrace } = await import("../src/app/canvas/agent/canvas-agent-trace.ts");
  const search = normalizeCanvasAgentAction("search_assets", { keyword: "香氛", kind: "image", group: "海报" });
  assert.equal(search.arguments.group, "海报");
  assert.throws(() => normalizeCanvasAgentAction("create_asset_node", { url: "/other" }));
  assert.equal(normalizeCanvasAgentAction("save_node_asset", { nodeId: "one", group: "成品" }).arguments.group, "成品");
  const references = normalizeCanvasAgentAction("list_references", { scope: "canvas", sessionId: "previous" });
  assert.equal(references.arguments.sessionId, "previous");
  assert.throws(() => normalizeCanvasAgentAction("list_references", { scope: "other" }));
  const tasks = normalizeCanvasAgentAction("list_generation_tasks", { scope: "video", status: "error", page: 2 });
  assert.throws(() => normalizeCanvasAgentAction("list_generation_tasks", { pageSize: 21 }));
  const result = { ok: true, total: 1, counts: { error: 1 } };
  const trace = canvasAgentActionTrace(tasks, result);
  assert.equal(trace.kind, "read");
  assert.equal(trace.tool.input.page, 2);
  assert.equal(trace.tool.output, result);
});

test("execution parameters retain distinct submissions without counting the same review twice", async () => {
  const { canvasAgentExecutionParameters } = await import("../src/app/canvas/agent/canvas-agent-execution-parameters.ts");
  const image = { id: "poster", type: "image", task_id: "a", generation_model: "image-original", generation_count: 4 };
  const attempt = { model: "text-original", reasoningEffort: "high", purpose: "turn" };
  const rows = canvasAgentExecutionParameters([{
    modelAttempts: [attempt, attempt, { ...attempt, reasoningEffort: "low" }],
    mediaSubmissions: [image, { ...image, task_id: "b", generation_count: 1 }],
    generationReviews: [
      { choice: "generate", items: [{ node: image, result: { ...image, generation_model: "edited-later" } }] },
      { choice: "defer", items: [{ node: { id: "video", type: "video", generation_video_model: "video-b", generation_video_audio: false } }] },
    ],
  }]);
  assert.deepEqual(rows.map(row => row.value), ["text-original · 思考强度 高", "text-original · 思考强度 低", "image-original · 4 张", "image-original · 1 张", "video-b · 无声"]);
  assert.equal(rows.at(-1).title, "已暂缓");
  assert.deepEqual(canvasAgentExecutionParameters([{ modelAttempts: [{ purpose: "turn" }] }]), []);
});
