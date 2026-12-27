import { reasoningEffortLabels } from "./reasoning-effort";
import { videoSupportsDraft } from "./video-model-capabilities.ts";
import { normalizeVideoParameters, videoDurationValue } from "./video-parameters.ts";
import type { VideoParameterValues } from "./video-model-contracts";
import {
  videoContractGenerationMode,
  videoContractMaterialError,
  videoContractRuleError,
  videoContractUIState,
  videoModelContract,
  type VideoModelContract,
  type VideoModelGenerationMode,
} from "./video-model-contracts.ts";

export function videoWorkbenchReferenceLimitError(model: string, imageCount: number, videoCount: number, audioCount: number) {
  const contract = videoModelContract(model);
  if (!contract) return "";
  const limits = contract.capability.references;
  if (imageCount > limits.image) return `当前模型参考图最多 ${limits.image} 张`;
  if (videoCount > limits.video) return `当前模型参考视频最多 ${limits.video} 个`;
  if (audioCount > limits.audio) return `当前模型参考音频最多 ${limits.audio} 个`;
  if (limits.total > 0 && imageCount + videoCount + audioCount > limits.total) return `当前模型参考资产合计最多 ${limits.total} 个`;
  return "";
}

export type VideoRequestInput = {
  draft?: boolean;
  draftSourceTaskId?: string;
  parameters?: VideoParameterValues;
  model?: string;
  size?: string;
  seconds?: number;
  resolution?: string;
  generateAudio?: boolean;
  watermark?: boolean;
  referenceMode?: "first-frame" | "reference";
  referenceImageURLs?: string[];
  firstFrameURL?: string;
  lastFrameURL?: string;
  referenceVideoURLs?: string[];
  referenceAudioURLs?: string[];
  systemPrompt?: string;
};

export type VideoGenerationTaskRequestInput = VideoRequestInput & {
  renderer?: import("./motion").MotionRenderer;
  projectId?: string;
  imageIds?: string[];
  motionMedia?: import("./motion").MotionMedia[];
  motion?: import("./motion").MotionOptions;
  production?: { brief: import("./motion").MotionBrief; files?: Record<string, string>; resume?: boolean; inspection?: import("./motion").MotionInspection };
  planOnly?: boolean;
  reasoningEffort?: import("./reasoning-effort").ReasoningEffort;
  dialogue?: { role: "user" | "assistant"; content: string }[];
  clientTaskId: string;
  prompt: string;
  relayTokenName?: string;
  workflowInputs?: Record<string, string | number | boolean>;
};

export type NormalizedVideoRequest = {
  parameters?: VideoParameterValues;
  model: string;
  size?: string;
  seconds: number;
  resolution?: string;
  generateAudio?: boolean;
  watermark?: boolean;
  referenceMode: "first-frame" | "reference";
  firstFrameURL?: string;
  lastFrameURL?: string;
  referenceImageURLs: string[];
  referenceVideoURLs: string[];
  referenceAudioURLs: string[];
};

export type VideoReferenceCombinationInput = VideoRequestInput & { ordinaryReferenceImageCount?: number };

function cleanURLs(values: string[] | undefined) {
  return (values || []).map((value) => String(value || "").trim()).filter(Boolean);
}

function videoRequestRuleValues(input: VideoReferenceCombinationInput, contract: VideoModelContract) {
  const counts = contractMaterialCounts(input, inferredGenerationKind(input));
  const capability = contract.capability;
  return {
    first_frame: counts.first_frame,
    last_frame: counts.last_frame,
    reference_image: counts.image,
    reference_video: counts.video,
    reference_audio: counts.audio,
    generate_audio: capability.audio_control === "always" || (capability.audio_control === "toggle" && Boolean(input.generateAudio)),
    size: selectedOption(capability.sizes, input.size, capability.default_size),
    resolution: selectedOption(capability.resolutions, input.resolution, capability.default_resolution),
    duration: videoDurationValue(capability, input.seconds),
    watermark: capability.watermark && Boolean(input.watermark),
  };
}

function resolveVisibleVideoRequest<T extends VideoReferenceCombinationInput>(input: T, contract: VideoModelContract) {
  const state = videoContractUIState(contract, videoRequestRuleValues(input, contract));
  return {
    input: {
      ...input,
      ...(state.hidden.has("first_frame") ? { firstFrameURL: "" } : {}),
      ...(state.hidden.has("last_frame") ? { lastFrameURL: "" } : {}),
      ...(state.hidden.has("reference_image") ? { referenceImageURLs: [], ordinaryReferenceImageCount: 0 } : {}),
      ...(state.hidden.has("reference_video") ? { referenceVideoURLs: [] } : {}),
      ...(state.hidden.has("reference_audio") ? { referenceAudioURLs: [] } : {}),
      ...(state.hidden.has("size") ? { size: "" } : {}),
      ...(state.hidden.has("resolution") ? { resolution: "" } : {}),
      ...(state.hidden.has("duration") ? { seconds: undefined } : {}),
      ...(state.hidden.has("generate_audio") ? { generateAudio: undefined } : {}),
      ...(state.hidden.has("watermark") ? { watermark: undefined } : {}),
    },
    uiState: state,
  };
}

function inferredGenerationKind(input: VideoReferenceCombinationInput): VideoModelGenerationMode["kind"] {
  const hasFrames = Boolean(String(input.firstFrameURL || "").trim() || String(input.lastFrameURL || "").trim());
  const images = input.ordinaryReferenceImageCount ?? cleanURLs(input.referenceImageURLs).length;
  const videos = cleanURLs(input.referenceVideoURLs).length;
  const audios = cleanURLs(input.referenceAudioURLs).length;
  if ((input.referenceMode === "reference" && images > 0) || videos + audios > 0) return "reference";
  if (hasFrames || images > 0) return "image";
  return "text";
}

function contractMaterialCounts(input: VideoReferenceCombinationInput, kind: VideoModelGenerationMode["kind"]) {
  const firstFrame = String(input.firstFrameURL || "").trim();
  const lastFrame = String(input.lastFrameURL || "").trim();
  const images = Math.max(0, Math.floor(input.ordinaryReferenceImageCount ?? cleanURLs(input.referenceImageURLs).length));
  let remainingImages = images;
  let firstFrameCount = firstFrame ? 1 : 0;
  let lastFrameCount = lastFrame ? 1 : 0;
  if (kind === "image" && !firstFrame) {
    if (remainingImages > 0) {
      firstFrameCount = 1;
      remainingImages -= 1;
    }
    if (!lastFrame && remainingImages > 0) {
      lastFrameCount = 1;
      remainingImages -= 1;
    }
  }
  return {
    first_frame: firstFrameCount,
    last_frame: lastFrameCount,
    image: kind === "reference" ? images : kind === "image" ? remainingImages : 0,
    video: cleanURLs(input.referenceVideoURLs).length,
    audio: cleanURLs(input.referenceAudioURLs).length,
  };
}

function removeFrameAliases<T extends VideoReferenceCombinationInput>(input: T): T {
  const frames = new Set([String(input.firstFrameURL || "").trim(), String(input.lastFrameURL || "").trim()]);
  const images = cleanURLs(input.referenceImageURLs);
  const ordinaryImages = images.filter((url) => !frames.has(url));
  return {
    ...input,
    referenceImageURLs: ordinaryImages,
    ...(input.ordinaryReferenceImageCount === undefined ? {} : {
      ordinaryReferenceImageCount: Math.max(0, input.ordinaryReferenceImageCount - (images.length - ordinaryImages.length)),
    }),
  };
}

export function videoReferenceCombinationError(input: VideoReferenceCombinationInput) {
  const contract = videoModelContract(input.model || "");
  if (!contract) return `视频模型 ${String(input.model || "").trim() || "未选择"} 未配置启用的视频模型契约`;
  const { input: visibleInput } = resolveVisibleVideoRequest(removeFrameAliases(input), contract);
  const kind = inferredGenerationKind(visibleInput);
  const counts = contractMaterialCounts(visibleInput, kind);
  const materialError = videoContractMaterialError(contract, kind, counts);
  if (materialError) return materialError;
  return videoContractRuleError(contract, videoRequestRuleValues(visibleInput, contract));
}

export function composeVideoPrompt(prompt: string, systemPrompt?: string) {
  const userPrompt = String(prompt || "").trim();
  const system = String(systemPrompt || "").trim();
  return (system ? `${system}\n\n${userPrompt}` : userPrompt).trim();
}

export function normalizeStoredVideoSeconds(value: unknown) {
  const seconds = Math.round(Number(value));
  if (!Number.isFinite(seconds)) return undefined;
  return seconds === -1 ? -1 : Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, seconds));
}

function selectedOption<T extends string | number>(options: T[], requested: unknown, fallback: T): T {
  return options.find((option) => String(option).toLowerCase() === String(requested ?? "").trim().toLowerCase()) ?? fallback;
}

function modeLimit(contract: VideoModelContract, kind: VideoModelGenerationMode["kind"], field: "image" | "video" | "audio") {
  return videoContractGenerationMode(contract, kind)?.materials[field].max || 0;
}

export function normalizeVideoRequest(input: VideoReferenceCombinationInput): NormalizedVideoRequest {
  const model = String(input.model || "").trim();
  const contract = videoModelContract(model);
  if (!contract) {
    throw new Error(`视频模型 ${model || "未选择"} 未配置启用的视频模型契约`);
  }
  const { input: visibleInput } = resolveVisibleVideoRequest(removeFrameAliases(input), contract);
  return normalizeVisibleVideoRequest(visibleInput, contract);
}

function normalizeVisibleVideoRequest(visibleInput: VideoReferenceCombinationInput, contract: VideoModelContract): NormalizedVideoRequest {
  const kind = inferredGenerationKind(visibleInput);
  const images = cleanURLs(visibleInput.referenceImageURLs);
  const videos = cleanURLs(visibleInput.referenceVideoURLs);
  const audios = cleanURLs(visibleInput.referenceAudioURLs);
  const firstFrame = String(visibleInput.firstFrameURL || "").trim();
  const lastFrame = String(visibleInput.lastFrameURL || "").trim();
  const capability = contract.capability;
  if (!videoContractGenerationMode(contract, kind)) {
    throw new Error(`当前视频模型不支持${kind === "image" ? "图生视频" : kind === "reference" ? "参考资产生视频" : "文生视频"}`);
  }
  const materialError = videoContractMaterialError(contract, kind, contractMaterialCounts(visibleInput, kind));
  if (materialError) throw new Error(materialError);
  const normalizedKind = kind;
  const size = capability.sizes.length > 0
    ? selectedOption(capability.sizes, visibleInput.size, capability.default_size)
    : "";
  const seconds = videoDurationValue(capability, visibleInput.seconds);
  const resolution = capability.resolutions.length > 0
    ? selectedOption(capability.resolutions, visibleInput.resolution, capability.default_resolution)
    : "";
  const referenceMode = normalizedKind === "reference" ? "reference" : "first-frame";
  const imageLimit = normalizedKind === "reference"
    ? modeLimit(contract, normalizedKind, "image")
    : (videoContractGenerationMode(contract, "image")?.materials.total.max || 0);
  const normalizedImages = images.slice(0, imageLimit);
  const normalizedVideos = videos.slice(0, modeLimit(contract, normalizedKind, "video"));
  const normalizedAudios = audios.slice(0, modeLimit(contract, normalizedKind, "audio"));
  const audioControl = capability.audio_control;
  return {
    model: String(visibleInput.model || "").trim(),
    ...(capability.parameters?.length || visibleInput.parameters ? {parameters: normalizeVideoParameters(contract, kind, Object.fromEntries(Object.entries(visibleInput.parameters || {}).filter(([name]) => {
      const parameter = capability.parameters?.find(item => item.name === name);
      return !parameter?.modes?.length || parameter.modes.includes(kind);
    })))} : {}),
    ...(size ? { size } : {}),
    seconds,
    ...(resolution ? { resolution } : {}),
    ...(audioControl === "none" || visibleInput.generateAudio === undefined ? {} : { generateAudio: audioControl === "always" || Boolean(visibleInput.generateAudio) }),
    ...(capability.watermark && visibleInput.watermark !== undefined ? { watermark: Boolean(visibleInput.watermark) } : {}),
    referenceMode,
    ...(normalizedKind === "image" && firstFrame ? { firstFrameURL: firstFrame } : {}),
    ...(normalizedKind === "image" && lastFrame ? { lastFrameURL: lastFrame } : {}),
    referenceImageURLs: normalizedImages,
    referenceVideoURLs: normalizedVideos,
    referenceAudioURLs: normalizedAudios,
  };
}

export function videoGenerationTaskRequestBody(input: VideoGenerationTaskRequestInput) {
  if (input.renderer === "hyperframes" || input.renderer === "remotion") {
    const request = {
      renderer: input.renderer, client_task_id: input.clientTaskId, prompt: input.prompt,
      model: input.model, token_name: input.relayTokenName,
    };
    if (input.planOnly || input.production) return {
      ...request, project_id: input.projectId, ...(input.imageIds?.length && { image_ids: input.imageIds }),
      ...(input.motionMedia?.length && { motion_media: input.motionMedia }),
      ...(input.planOnly ? { plan_only: true, ...(input.dialogue && { dialogue: input.dialogue }) } : { production: input.production }),
      ...(input.reasoningEffort && Object.hasOwn(reasoningEffortLabels, input.reasoningEffort) && { reasoning_effort: input.reasoningEffort }),
    };
    if (input.renderer === "remotion" || !input.motion?.scenes) throw new Error("请在代码动画生成并确认制作计划");
    return {
      ...request, size: input.size, seconds: input.seconds, generate_audio: input.generateAudio,
      resolution: input.resolution, motion: input.motion,
    };
  }

  if (input.draftSourceTaskId) {
    if (!videoSupportsDraft(input.model || "")) throw new Error("当前模型不支持样片转正片");
    return { client_task_id: input.clientTaskId, model: input.model, draft_source_task_id: input.draftSourceTaskId, ...(input.relayTokenName ? { token_name: input.relayTokenName } : {}) };
  }
  if (input.draft && !videoSupportsDraft(input.model || "")) throw new Error("当前模型不支持样片生成");
  const model = String(input.model || "").trim();
  const contract = videoModelContract(model);
  if (!contract) throw new Error(`视频模型 ${model || "未选择"} 未配置启用的视频模型契约`);
  // Visibility is evaluated once, before hidden values are reset to defaults.
  const { input: visibleInput, uiState } = resolveVisibleVideoRequest(removeFrameAliases(input), contract);
  const normalized = normalizeVisibleVideoRequest(visibleInput, contract);
  const validationError = videoContractRuleError(contract, videoRequestRuleValues(normalized, contract));
  if (validationError) throw new Error(validationError);
  const kind = inferredGenerationKind(normalized);
  const generationMode = videoContractGenerationMode(contract, kind);
  if (!generationMode) throw new Error("当前视频模型不支持所选生成模式");
  const prompt = composeVideoPrompt(input.prompt, input.systemPrompt);
  return {
    client_task_id: input.clientTaskId,
    ...(input.draft ? { draft: true } : {}),
    ...(prompt || contract.capability.prompt?.required !== false ? {prompt} : {}),
    model: normalized.model,
    ...(normalized.parameters && Object.keys(normalized.parameters).length ? { parameters: normalized.parameters } : {}),
    ...(normalized.size && !uiState.hidden.has("size") ? { size: normalized.size } : {}),
    ...(contract.request.duration_field && !uiState.hidden.has("duration") ? { seconds: normalized.seconds } : {}),
    ...(normalized.resolution && !uiState.hidden.has("resolution") ? { resolution: normalized.resolution } : {}),
    ...(normalized.generateAudio === undefined ? {} : { generate_audio: normalized.generateAudio }),
    ...(normalized.watermark === undefined ? {} : { watermark: normalized.watermark }),
    generation_mode: generationMode.request_value || generationMode.id,
    reference_mode: normalized.referenceMode,
    ...(normalized.firstFrameURL ? { first_frame_url: normalized.firstFrameURL } : {}),
    ...(normalized.lastFrameURL ? { last_frame_url: normalized.lastFrameURL } : {}),
    ...(normalized.referenceImageURLs.length ? { reference_image_urls: normalized.referenceImageURLs } : {}),
    ...(normalized.referenceVideoURLs.length ? { reference_video_urls: normalized.referenceVideoURLs } : {}),
    ...(normalized.referenceAudioURLs.length ? { reference_audio_urls: normalized.referenceAudioURLs } : {}),
    ...(input.workflowInputs ? { workflow_inputs: input.workflowInputs } : {}),
    ...(input.relayTokenName ? { token_name: input.relayTokenName } : {}),
  };
}
