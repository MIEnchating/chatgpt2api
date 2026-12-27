import { reasoningEffortLabels, type ReasoningEffort } from "@/lib/reasoning-effort";
import { canvasAgentGenerationSummary } from "./canvas-agent-generation-review";
import type { CanvasAgentMediaSubmission, CanvasAssistantMessage } from "./canvas-agent-types";

export function canvasAgentExecutionParameters(replies: readonly CanvasAssistantMessage[]) {
  const rows: { label: string; value: string; nodeID?: string; title?: string }[] = [];
  const tasks = new Set<string>();
  const models = new Set<string>();
  function addModel(label: string, model?: string, effort?: string) {
    if (!model) return;
    const level = effort && Object.hasOwn(reasoningEffortLabels, effort) ? reasoningEffortLabels[effort as ReasoningEffort] : effort === "auto" ? undefined : effort;
    const value = level ? `${model} · 思考强度 ${level}` : model;
    const key = `${label}:${value}`;
    if (models.has(key)) return;
    models.add(key);
    rows.push({ label, value });
  }
  function addMedia(node: CanvasAgentMediaSubmission, pending?: string) {
    if (!pending && node.task_id) {
      if (tasks.has(node.task_id)) return;
      tasks.add(node.task_id);
    }
    const label = node.type === "video" ? "视频" : node.type === "audio" ? "音频" : node.type === "panorama" ? "全景图" : "生图";
    const value = canvasAgentGenerationSummary(node);
    if (value) rows.push({ label, value, nodeID: node.id, title: [node.title, pending].filter(Boolean).join(" · ") });
  }
  for (const reply of replies) {
    for (const attempt of reply.modelAttempts || []) {
      addModel(attempt.purpose === "review" ? "审阅" : attempt.purpose === "summary" ? "摘要" : "推理", attempt.model, attempt.reasoningEffort);
    }
    for (const turn of reply.codexTurns || []) addModel("Codex", turn.model, turn.reasoningEffort);
    for (const node of reply.mediaSubmissions || []) addMedia(node);
  }
  for (const reply of replies) {
    for (const review of reply.generationReviews || []) {
      for (const item of review.items) {
        if (review.choice === "defer") addMedia(item.node, "已暂缓");
        else if (item.result) addMedia({ ...item.node, ...item.result });
        else addMedia(item.node, item.submittedAt ? undefined : "待提交");
      }
    }
  }
  return rows;
}
