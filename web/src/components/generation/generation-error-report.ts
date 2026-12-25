import type { CanvasNode } from "@/services/api/canvas";
import type { ImageTurn, StoredImage } from "@/lib/image-conversation-types";

export type GenerationErrorDetails =
  | { node: CanvasNode; error?: string; time?: string; slot?: number }
  | { turn: ImageTurn; image: StoredImage }
  | { agentID: string; model?: string; time?: string | number; error: string };

const categories: [RegExp, string][] = [
  [/余额|额度|insufficient|quota/i, "可用额度不足"],
  [/限流|频繁|rate.?limit|\b429\b/i, "请求频率受限"],
  [/超时|timed?\s*out|deadline exceeded/i, "任务超时"],
  [/审核|安全策略|safety|content.policy|moderation/i, "内容审核未通过"],
  [/权限|未开通|unauthorized|forbidden|\b40[13]\b/i, "访问受限"],
  [/上传|upload/i, "素材上传失败"],
  [/下载|保存|download/i, "结果获取或保存失败"],
  [/参数|不支持|invalid|unsupported/i, "参数或模型能力不匹配"],
  [/网络|连接|network|connection|fetch failed/i, "网络连接失败"],
  [/不可用|unavailable|\b50[0234]\b/i, "服务暂时不可用"],
];

// Only emit public identifiers, bounded parameters and fixed descriptions. Raw errors can contain request bodies.
export function generationErrorReport(report: GenerationErrorDetails) {
  const node = "node" in report ? report.node : undefined;
  const turn = "turn" in report ? report.turn : undefined;
  const video = turn?.mode === "video" || node?.type === "video";
  const id = "agentID" in report ? report.agentID : "image" in report ? report.image.taskId : node?.task_id;
  const time = "turn" in report ? report.turn.createdAt : report.time || node?.generation_started_at;
  const model = "agentID" in report ? report.model : turn?.model ?? (video ? node?.generation_video_model :
    node?.type === "audio" ? node.generation_audio_model : node?.type === "text" ? node.generation_text_model : node?.generation_model);
  const size = turn?.size ?? (video ? node?.generation_video_size : node?.generation_size);
  const resolution = video ? turn?.videoResolution ?? node?.generation_video_resolution : turn?.sizeSelection?.resolution ?? node?.generation_resolution;
  const seconds = turn?.videoSeconds ?? node?.generation_video_seconds;
  const count = turn?.count ?? node?.generation_count;
  const quality = turn?.quality ?? node?.generation_quality;
  const format = turn?.outputFormat ?? node?.generation_output_format;
  const error = "image" in report ? report.image.error : report.error || node?.generation_error;
  const lines: string[] = [];
  const safeIdentifier = (value: string) => !/(?:^|[/.])(?:sk-|bearer|eyJ|data:)|:\/\//i.test(value);
  if (id && /^[\w.:-]{1,128}$/.test(id) && safeIdentifier(id)) lines.push(("agentID" in report ? "Agent ID " : "任务 ID ") + id);
  if (time && Number.isFinite(new Date(time).getTime())) lines.push("时间 " + new Date(time).toISOString());
  if (model && /^[\p{L}\d_. /()+:-]{1,100}$/u.test(model) && safeIdentifier(model)) lines.push("模型 " + model);
  if (size && /^(?:auto|adaptive|\d{1,5}(?:\.\d+)?[x:]\d{1,5}(?:\.\d+)?)$/i.test(size)) lines.push("尺寸 " + size);
  if (resolution && /^(?:auto|\d{1,4}[kp]?)$/i.test(resolution)) lines.push("分辨率 " + resolution);
  if (quality && /^(?:auto|low|medium|high|xhigh|max)$/.test(quality)) lines.push("质量 " + quality);
  if (format && /^(?:png|jpeg|webp|gif|svg)$/.test(format)) lines.push("格式 " + format);
  if (seconds && Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 3600) lines.push("时长 " + seconds + " 秒");
  if (count && Number.isSafeInteger(count) && count > 0 && count <= 100) lines.push("数量 " + count);
  if ("slot" in report && typeof report.slot === "number" && Number.isSafeInteger(report.slot)) lines.push("序号 " + (report.slot + 1));
  lines.push("错误摘要 " + (categories.find(([pattern]) => pattern.test(error || ""))?.[1] || "执行失败，未识别到具体原因"));
  return lines.join("\n");
}
