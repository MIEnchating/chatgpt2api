import { validModelChanges } from "./model-changes";
import { reasoningEffortLabels, type ReasoningEffort } from "./reasoning-effort";
import { httpRequest } from "./request";
import { watchAgentExecution, type AgentExecution } from "./agent-executions";
import type { ImageTurn, StoredImage, StudioImageTarget, StudioWorkbench } from "./image-conversation-types";
import { normalizeImageGenerationOptions } from "./image-generation-options";
import { isImageOutputFormat, isImageQuality, supportsImageOutputCompression } from "./api";
import { getImageSizeSelectionFromSize, isImageResolution, supportsNativeImageRatio } from "./image-options";

export type StudioAgent = { runId: string; model: string; tokenName: string; reasoningEffort?: ReasoningEffort };
export type StudioAgentResult = {
  settings: Record<string, unknown>;
  completedAt?: string;
  planningMs?: number;
  reviewMs?: number;
  targets?: Record<string, unknown>[];
  tasks: { id: string; error?: string; referenceIds?: string[]; settings: Record<string, unknown> }[];
  question?: { callId: string; text: string; questions?: { question: string; options: string[] }[] };
  text: string;
};

export function normalizeStudioWorkbench(value: StudioWorkbench | undefined): StudioWorkbench | undefined {
  const settings = value?.settings;
  if (!settings || typeof settings !== "object" || !["image", "video"].includes(settings.composer_mode)) return;
  if (typeof settings.smart_context_enabled !== "boolean" || typeof settings.context_text_model !== "string"
    || typeof settings.image_model !== "string" || typeof settings.video_model !== "string"
    || [settings.image_custom_width, settings.image_custom_height, settings.image_custom_ratio, settings.image_output_compression,
      settings.video_size, settings.video_seconds, settings.video_resolution].some(field => typeof field !== "string")
    || [settings.image_snap_to_multiple_16, settings.video_generate_audio, settings.video_watermark].some(field => typeof field !== "boolean")
    || !Number.isInteger(settings.image_count) || !Number.isInteger(settings.video_task_count)
    || !settings.video_parameters || typeof settings.video_parameters !== "object" || Array.isArray(settings.video_parameters)
    || Object.values(settings.video_parameters).some(field => !["string", "number", "boolean"].includes(typeof field))) return;
  const reasoning = Object.fromEntries(Object.entries(value.reasoning || {}).filter(([, effort]) =>
    typeof effort === "string" && Object.hasOwn(reasoningEffortLabels, effort)));
  return {
    ...(Array.isArray(value.additionalModels) ? { additionalModels: [...new Set(value.additionalModels.filter(model => typeof model === "string" && model && model !== settings.image_model))] } : {}),
    reasoning, videoDraft: value.videoDraft === true,
    ...(value.modelChanges ? { modelChanges: validModelChanges(value.modelChanges) } : {}),
    settings: { ...settings, image_options: { ...normalizeImageGenerationOptions(settings.image_options), markup: undefined } },
  };
}

export function normalizeStudioAgent(value: unknown): StudioAgent | undefined {
  if (!value || typeof value !== "object") return;
  const item = value as Record<string, unknown>;
  if (typeof item.runId !== "string" || !item.runId || typeof item.model !== "string" || !item.model || typeof item.tokenName !== "string") return;
  const agent: StudioAgent = { runId: item.runId, model: item.model, tokenName: item.tokenName };
  const effort = item.reasoningEffort;
  if (typeof effort === "string" && Object.hasOwn(reasoningEffortLabels, effort)) {
    agent.reasoningEffort = effort as StudioAgent["reasoningEffort"];
  }
  return agent;
}

export async function startStudioAgent(conversationId: string, turn: ImageTurn, signal: AbortSignal) {
  const agent = turn.studioAgent;
  if (!agent) throw new Error("缺少智能生成配置");
  return (await httpRequest<{ run: AgentExecution<StudioAgentResult> }>("/api/creation-tasks/agent", {
    method: "POST", signal, body: { conversationId, turnId: turn.id, runId: agent.runId, model: agent.model, tokenName: agent.tokenName, reasoningEffort: agent.reasoningEffort },
  })).run;
}

export async function waitStudioAgent(id: string, signal: AbortSignal, onProgress: (run: AgentExecution<StudioAgentResult>) => void) {
  const run = await watchAgentExecution<StudioAgentResult>(id, signal, (next) => { if (next) onProgress(next); }, { awaitResume: true });
  if (!run) throw new Error("智能生成任务不存在");
  if (run.status === "success" && run.result) return { ...run.result, completedAt: run.updatedAt };
  throw new Error(run.error || "智能生成已中断，可从已保存进度继续");
}

function submittedImageTarget(target: StudioImageTarget, actual: Record<string, unknown>): StudioImageTarget {
  const size = typeof actual.size === "string" ? actual.size : target.size;
  const resolution = typeof actual.image_resolution === "string" ? actual.image_resolution.toLowerCase() : undefined;
  return {
    model: target.model, tokenName: target.tokenName, size,
    sizeSelection: getImageSizeSelectionFromSize(size, resolution),
    quality: isImageQuality(actual.quality) ? actual.quality : undefined,
    outputFormat: isImageOutputFormat(actual.output_format) ? actual.output_format : undefined,
    outputCompression: typeof actual.output_compression === "number" ? actual.output_compression : undefined,
    imageOptions: normalizeImageGenerationOptions(actual),
    stream: actual.stream === true, partialImages: typeof actual.partial_images === "number" ? actual.partial_images : 0,
  };
}

export function studioAgentTurnResult(turn: ImageTurn, result: StudioAgentResult, images: StoredImage[]): ImageTurn {
  const settings = (turn.imageTargets ? result.tasks.find(task => task.settings.model === turn.model) : result.tasks.at(-1))?.settings || result.settings;
  const targets = turn.imageTargets?.map(target => {
    const actual = result.tasks.find(task => task.settings.model === target.model)?.settings;
    return actual ? submittedImageTarget(target, actual) : target;
  });
  if (targets && result.tasks.length > targets.length) {
    images = images.map(image => {
      const actual = result.tasks.find(task => task.id === image.taskId)?.settings;
      const target = targets.find(entry => entry.model === actual?.model);
      return target && actual ? { ...image, generationTarget: submittedImageTarget(target, actual) } : image;
    });
  }
  const size = typeof settings.size === "string" ? settings.size : turn.size;
  const resolution = typeof settings.image_resolution === "string" ? settings.image_resolution.toLowerCase() : undefined;
  const sizeSelection = size === turn.size ? turn.sizeSelection : undefined;
  const outputFormat = isImageOutputFormat(settings.output_format) ? settings.output_format : turn.outputFormat;
  const imageOptions = { ...turn.imageOptions, ...normalizeImageGenerationOptions(settings) };
  if (outputFormat !== "gif") {
    delete imageOptions.frame_count;
    delete imageOptions.frame_duration_ms;
  }
  return {
    ...turn, size, completedAt: result.completedAt, imageTargets: targets,
    sizeSelection: turn.mode !== "video" && isImageResolution(resolution) && supportsNativeImageRatio(turn.model)
      ? getImageSizeSelectionFromSize(size, resolution) : sizeSelection,
    count: images.length || turn.count,
    ...(turn.mode === "video" ? {
      videoReferenceMode: settings.reference_mode === "reference" || settings.reference_mode === "first-frame" ? settings.reference_mode : turn.videoReferenceMode,
      videoSeconds: typeof settings.seconds === "number" ? settings.seconds : turn.videoSeconds,
      videoResolution: typeof settings.resolution === "string" ? settings.resolution : turn.videoResolution,
      videoGenerateAudio: typeof settings.generate_audio === "boolean" ? settings.generate_audio : turn.videoGenerateAudio,
      videoWatermark: typeof settings.watermark === "boolean" ? settings.watermark : turn.videoWatermark,
      videoParameters: settings.parameters && typeof settings.parameters === "object" ? settings.parameters as ImageTurn["videoParameters"] : turn.videoParameters,
    } : {
      quality: settings.quality === "auto" ? undefined : isImageQuality(settings.quality) ? settings.quality : turn.quality,
      outputFormat,
      outputCompression: outputFormat && supportsImageOutputCompression(outputFormat)
        ? (typeof settings.output_compression === "number" ? settings.output_compression : turn.outputCompression) : undefined,
      stream: typeof settings.stream === "boolean" ? settings.stream : turn.stream,
      partialImages: typeof settings.partial_images === "number" ? settings.partial_images : turn.partialImages,
      imageOptions,
    }),
    images: result.text ? [...images, { id: `${turn.id}-agent-message`, status: "message", text_response: result.text }] : images,
    status: images.some(image => image.status === "error") ? "error" : images.length ? "success" : "message",
    error: images.find(image => image.status === "error")?.error,
  };
}

export function conversationComposerMode(conversation: { composerMode?: "image" | "video"; turns: Pick<ImageTurn, "mode">[] } | null): "image" | "video" {
  return conversation?.composerMode || (conversation?.turns.at(-1)?.mode === "video" ? "video" : "image");
}
