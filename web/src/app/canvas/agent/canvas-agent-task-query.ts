import type { CreationTask, CreationTaskData } from "@/lib/api";
import { generationOutputBytes } from "@/lib/generation-task-contract";
import { taskDataIsPreview } from "@/lib/image-task-state";
import type { CanvasNode } from "@/services/api/canvas";
import { PENDING_CANVAS_GENERATION_RECOVERY_ERROR } from "../canvas-generation-context";
import { canvasAgentReviewedSlots, type CanvasAgentReviewItem } from "./canvas-agent-generation-review";

export function canvasAgentQueriedResult(item: CanvasAgentReviewItem, task: CreationTask): CanvasAgentReviewItem {
  const original = item.result;
  const batchIDs = original?.batch_child_ids;
  const independentOutputs = (item.outputs || []).filter(output => batchIDs?.includes(output.id) && output.batch_root_id === original?.id);
  const independent = independentOutputs.some(output => output.task_id !== original?.task_id);
  if (!original?.task_id || task.id !== original.task_id && !independentOutputs.some(output => output.task_id === task.id)) throw new Error("原任务与生成记录不一致");
  item = { ...item, ...(item.submittedAt || !task.created_at || !Number.isFinite(Date.parse(task.created_at)) ? {} : { submittedAt: task.created_at }), ...(independent ? {} : { taskError: task.error }) };
  const active = task.status === "queued" || task.status === "running";
  const media = (data?: CreationTaskData): Partial<CanvasNode> => ({
    url: data?.url || data?.video_url || data?.audio_url,
    storage_key: data?.storageKey || data?.storage_key,
    natural_width: data?.width, natural_height: data?.height,
    bytes: generationOutputBytes(data), mime_type: data?.mime_type,
  });
  const result: CanvasNode = { ...original, generation_status: active ? "loading" : task.status === "success" ? "success" : "error", generation_progress: task.progress, generation_error: task.error || (task.status === "cancelled" ? "原任务已停止" : undefined) };
  if (task.mode === "video" && !active && task.status !== "success" && (task.submission_status === "unknown" || task.can_recover_video)) result.generation_error = PENDING_CANVAS_GENERATION_RECOVERY_ERROR;
  if (item.node.type === "image" || item.node.type === "panorama") {
    const previousSlots = canvasAgentReviewedSlots(item, []);
    const count = Math.max(task.output_statuses?.length || 0, task.data?.length || 0, previousSlots.length, item.node.generation_count || 1);
    const slots = Array.from({ length: count }, (_, index) => {
      const child = independentOutputs.find(output => output.id === batchIDs?.[index]);
      if (independent && child?.task_id !== task.id && previousSlots[index]) return previousSlots[index];
      const data = task.data?.[independent ? 0 : index];
      const reported = task.output_statuses?.[independent ? 0 : index];
      const success = !taskDataIsPreview(data) && Boolean(data?.url || data?.video_url) && (reported === "success" || !reported && !active && task.status === "success");
      if (success) return { index, status: "success" as const, node: { ...original, ...media(data), id: `${task.id}:output:${index}`, generation_status: "success" as const, generation_error: undefined } };
      const previous = previousSlots[index];
      if (previous?.status === "success" && previous.node?.url) return previous;
      const status = reported === "cancelled" ? "cancelled" as const : reported === "error" ? "error" as const : active ? reported === "queued" || task.status === "queued" ? "queued" as const : "running" as const : "error" as const;
      const error = (independent || count === 1) && task.error ? task.error : status === "cancelled" ? "这张图片已停止生成" : "这张图片未返回可用结果";
      return { index, status, ...(status === "running" || status === "queued" ? {} : { error }) };
    });
    const first = slots.find(slot => slot.node)?.node;
    if (independent) result.generation_status = slots.some(slot => slot.status === "queued" || slot.status === "running") ? "loading" : slots.some(slot => slot.status === "error" || slot.status === "cancelled") ? "error" : "success";
    return { ...item, result: { ...result, ...(first ? media({ url: first.url, storageKey: first.storage_key, width: first.natural_width, height: first.natural_height, bytes: first.bytes, mime_type: first.mime_type }) : {}) }, slots };
  }
  const data = task.data?.find(data => data.url || data.video_url || data.audio_url);
  if (task.status === "success" && !data && !original.url) throw new Error("原任务没有返回可用成品");
  return { ...item, result: { ...result, ...(task.status === "success" && data ? media(data) : {}) } };
}
