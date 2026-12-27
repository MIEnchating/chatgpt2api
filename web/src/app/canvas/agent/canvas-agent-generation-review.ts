import { formatImageFileSize } from "@/lib/image-size";
import { IMAGE_QUALITY_OPTIONS } from "@/lib/image-options";
import { canvasDocumentValuesEqual } from "../canvas-document-equality";
import type { CanvasNode } from "@/services/api/canvas";
import { canvasGenerationNeedsRecovery } from "../canvas-generation-context";
import type { CanvasAgentMediaSubmission, CanvasAgentImageSlot, CanvasAssistantMessage, CanvasAssistantReference, CanvasAgentGenerationReviewRecord } from "./canvas-agent-types";

export type CanvasAgentReviewItem = CanvasAgentGenerationReviewRecord["items"][number];
export type CanvasAgentRegenerate = (node: CanvasNode, onSubmitted: (item: CanvasAgentReviewItem) => void) => Promise<CanvasAgentReviewItem>;
export type CanvasAgentQueryResult = (item: CanvasAgentReviewItem, signal: AbortSignal) => Promise<CanvasAgentReviewItem>;

export function canvasAgentGenerationTime(item: CanvasAgentReviewItem) {
  if (item.submittedAt && Number.isFinite(Date.parse(item.submittedAt))) return new Date(item.submittedAt).toISOString();
  const started = item.result?.generation_started_at;
  return started && Number.isFinite(started) && started > 0 && Number.isFinite(new Date(started).getTime()) ? new Date(started).toISOString() : undefined;
}

export function canvasAgentGenerationSummary(node: CanvasAgentMediaSubmission) {
  if (node.type === "video") return [node.generation_video_model, node.generation_video_resolution, node.generation_video_size, node.generation_video_seconds ? `${node.generation_video_seconds} 秒` : "", node.generation_video_audio === undefined ? "" : node.generation_video_audio ? "有声" : "无声"].filter(Boolean).join(" · ");
  if (node.type === "audio") return [node.generation_audio_model, node.generation_audio_gemini_voice || node.generation_audio_glm_voice || node.generation_audio_grok_voice || node.generation_audio_mimo_voice || node.generation_audio_voice, node.generation_audio_glm_format || node.generation_audio_grok_format || node.generation_audio_mimo_format || node.generation_audio_format, node.generation_audio_glm_speed || node.generation_audio_grok_speed || node.generation_audio_speed ? `${node.generation_audio_glm_speed || node.generation_audio_grok_speed || node.generation_audio_speed} 倍速` : ""].filter(Boolean).join(" · ");
  const quality = IMAGE_QUALITY_OPTIONS.find(option => option.value === node.generation_quality)?.label || node.generation_quality;
  return [node.generation_model, node.generation_size === "auto" ? "自动尺寸" : node.generation_size, node.generation_resolution === "auto" ? "" : node.generation_resolution, quality ? `质量：${quality}` : "", `${node.generation_count || 1} 张`].filter(Boolean).join(" · ");
}

export function canvasAgentRegenerationDraft(item: CanvasAgentReviewItem, id: string): CanvasNode {
  if (canvasAgentResultNeedsVerification(item, [])) throw new Error("原任务结果待核实，请先查询原任务");
  const slots = canvasAgentReviewedSlots(item, []);
  if (slots.some(slot => slot.status === "queued" || slot.status === "running")) throw new Error("原批次尚未结束，请等待完成后再补生成");
  const failedCount = slots.filter(slot => slot.status === "error" || slot.status === "cancelled").length;
  const source = { ...item.node, ...item.result };
  const parameters = Object.fromEntries(Object.entries(source).filter(([key]) => key.startsWith("generation_") && !["generation_status", "generation_error", "generation_progress", "generation_started_at", "generation_batch_started_at", "generation_batch_total", "generation_batch_completed"].includes(key)));
  return {
    ...structuredClone(parameters),
    ...(failedCount ? { generation_count: failedCount } : {}),
    id, type: item.node.type, title: item.node.title,
    prompt: source.type === "panorama" ? source.panorama_source_prompt || source.prompt : source.prompt || item.node.prompt,
    ...(source.camera_control ? { camera_control: structuredClone(source.camera_control) } : {}),
    x: item.node.x, y: item.node.y + item.node.height + 72,
    width: item.node.width, height: item.node.height, scale_x: 1, scale_y: 1,
    exclude_upstream_text: true, generation_status: "idle",
  };
}

export function canvasAgentGenerationSources(messages: readonly CanvasAssistantMessage[]) {
  const reviews = new Map<string, CanvasAgentGenerationReviewRecord>();
  const sources = new Map<string, CanvasAgentReviewItem>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const review of message.generationReviews || []) {
      const source = review.source;
      if (source) {
        const item = reviews.get(source.reviewId)?.items.find(item => item.node.id === source.nodeId);
        if (item && item.node.type === review.items[0]?.node.type) sources.set(review.id, item);
      }
      reviews.set(review.id, review);
    }
  }
  return sources;
}

export function canvasAgentGenerationChanges(before: CanvasAgentReviewItem, after: CanvasAgentReviewItem) {
  const left = { ...before.node, ...before.result }, right = { ...after.node, ...after.result };
  const fields: [string, (node: CanvasNode) => unknown][] = [
    ["提示词", node => node.type === "panorama" ? node.panorama_source_prompt || node.prompt : node.prompt],
    ["模型与参数", canvasAgentGenerationSummary],
    ["图片选项", node => node.generation_image_options],
    ["视频扩展参数", node => node.generation_video_parameters],
    ["视频水印", node => node.generation_video_watermark],
    ["镜头控制", node => node.camera_control],
    ["参考图片", node => node.type === "video" ? node.generation_video_reference_image_urls : node.generation_reference_urls],
    ["参考视频", node => node.generation_video_reference_urls],
    ["参考音频", node => node.generation_video_reference_audio_urls],
  ];
  const format = (value: unknown): string => value === undefined || value === "" ? "未设置" : typeof value === "string" ? value : typeof value === "boolean" ? value ? "开启" : "关闭" : JSON.stringify(value, null, 2);
  return fields.flatMap(([label, read]) => canvasDocumentValuesEqual(read(left), read(right)) ? [] : [{ label, before: format(read(left)), after: format(read(right)) }]);
}

export function canvasAgentReviewedResult(item: CanvasAgentGenerationReviewRecord["items"][number], nodes: readonly CanvasNode[]) {
  const result = item.result;
  if (!result) return undefined;
  if ((result.generation_status === "success" || result.generation_status === "error") && !canvasGenerationNeedsRecovery(result)) return result;
  const live = nodes.find(node => node.id === result.id);
  if (live?.generation_status === "error" && result.generation_status === "error") return result;
  return live && result.task_id && live.task_id === result.task_id ? live : result;
}

export function canvasAgentResultNeedsVerification(item: CanvasAgentReviewItem, nodes: readonly CanvasNode[]) {
  const result = canvasAgentReviewedResult(item, nodes);
  if (result && result.generation_status !== "loading" && canvasGenerationNeedsRecovery(result)) return true;
  return [...(item.slots || []).flatMap(slot => slot.node ? [slot.node] : []), ...(item.outputs || [])].some(node => node.generation_status === "success" && canvasGenerationNeedsRecovery(node));
}

export function canvasAgentReviewedStatus(review: CanvasAgentGenerationReviewRecord, nodes: readonly CanvasNode[]) {
  if (review.choice === "defer") return "暂不生成";
  if (review.items.some(item => canvasAgentResultNeedsVerification(item, nodes))) return "结果待核实";
  const slots = review.items.flatMap(item => canvasAgentReviewedSlots(item, nodes));
  if (slots.some(slot => slot.status === "running")) return "生成中";
  if (slots.some(slot => slot.status === "queued")) return "等待生成";
  if (slots.some(slot => slot.status === "error" || slot.status === "cancelled") && slots.some(slot => slot.node)) return "部分完成";
  if (slots.length && slots.every(slot => slot.status === "error" || slot.status === "cancelled")) return "生成失败";
  const results = review.items.map(item => canvasAgentReviewedResult(item, nodes));
  if (results.some(node => node?.generation_status === "loading")) return "生成中";
  if (results.some(node => node?.generation_status === "error")) return "生成失败";
  if (results.length && results.every(node => node?.generation_status === "success" && node.url)) return "已完成";
  return "待生成";
}

export function canvasAgentReviewedOutputs(item: CanvasAgentGenerationReviewRecord["items"][number], nodes: readonly CanvasNode[]) {
  if (item.slots?.length) return item.slots.flatMap(slot => slot.status === "success" && slot.node?.url && !canvasGenerationNeedsRecovery(slot.node) ? [slot.node] : []);
  const result = canvasAgentReviewedResult(item, nodes);
  if (result?.batch_child_ids?.length) return canvasAgentReviewedSlots(item, nodes).flatMap(slot => slot.status === "success" && slot.node?.url && !canvasGenerationNeedsRecovery(slot.node) ? [slot.node] : []);
  if (result?.generation_status !== "success" || !result.url || canvasGenerationNeedsRecovery(result)) return [];
  return [result, ...(item.outputs || []).filter(output => output.generation_status === "success" && output.url && !canvasGenerationNeedsRecovery(output))];
}

export function canvasAgentResultReference(node: CanvasNode): CanvasAssistantReference {
  if (!["image", "panorama", "video", "audio"].includes(node.type) || !node.url || node.generation_status !== "success") throw new Error("该成品尚未就绪");
  return {
    id: `attachment-result:${node.id}:${node.task_id || node.url}`,
    source: "attachment",
    type: node.type === "panorama" ? "image" : node.type as "image" | "video" | "audio",
    title: node.title || "生成结果",
    url: node.url,
    thumbnailUrl: node.thumbnail_url,
    storageKey: node.storage_key,
    mimeType: node.mime_type,
  };
}

export function canvasAgentReviewedSlots(item: CanvasAgentGenerationReviewRecord["items"][number], nodes: readonly CanvasNode[]): CanvasAgentImageSlot[] {
  if (item.node.type !== "image" && item.node.type !== "panorama") return [];
  if (item.slots?.length) return item.slots;
  const result = canvasAgentReviewedResult(item, nodes);
  if (result?.batch_child_ids?.length) return result.batch_child_ids.map((id, index) => {
    const node = (item.outputs || []).find(node => node.id === id)
      || nodes.find(node => node.id === id && node.task_id === result.task_id);
    const missing = !node && (result.generation_status === "success" || result.generation_status === "error");
    return {
      index,
      status: node?.generation_status === "success" && node.url ? "success" : missing || node?.generation_status === "error" || result.generation_status === "error" ? "error" : "running",
      ...(node?.generation_status === "success" && node.url ? { node } : {}),
      ...(node?.generation_error ? { error: node.generation_error } : missing ? { error: "这张图片的结果已不可用" } : {}),
    };
  });
  const outputs = canvasAgentReviewedOutputs(item, nodes);
  const count = result?.generation_status === "success" ? outputs.length : Math.max(1, item.node.generation_count || 1, outputs.length);
  return Array.from({ length: count }, (_, index) => ({
    index,
    status: outputs[index] ? "success" : result?.generation_status === "error" ? "error" : result?.generation_status === "loading" ? "running" : "queued",
    ...(outputs[index] ? { node: outputs[index] } : {}),
    ...(result?.generation_status === "error" && count === 1 ? { error: result.generation_error } : {}),
  }));
}

export function canvasAgentMediaInfo(node: CanvasNode, measured?: { width?: number; height?: number; duration?: number }) {
  const width = node.media_metadata?.width || node.natural_width || measured?.width;
  const height = node.media_metadata?.height || node.natural_height || measured?.height;
  const duration = measured?.duration || (node.media_metadata?.duration_ms ? node.media_metadata.duration_ms / 1000 : undefined);
  return [
    width && height ? `${width} × ${height}` : "",
    node.bytes && node.bytes > 0 ? formatImageFileSize(node.bytes) : "",
    duration && Number.isFinite(duration) && duration > 0 ? `${Number(duration.toFixed(2))} 秒` : "",
  ].filter(Boolean).join(" · ");
}
