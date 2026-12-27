import type { ImageGenerationPreferences } from "@/lib/api";
import type { VideoSettingsValue } from "@/components/generation/video-settings-panel";
import { videoModelContract } from "@/lib/video-model-contracts";
import { videoSecondsIsValid, videoSupportsDraft, resolveVideoSeconds, supportsVideoFrameReferences, supportsVideoMultimodalReferences, videoAudioControl, videoDefaultReferenceMode, videoDefaultResolution, videoDefaultSeconds, videoDefaultSize, videoSizeOptions, videoWorkbenchDisplayResolution, videoWorkbenchResolutionOptions, videoWorkbenchSecondsOptions } from "@/lib/video-model-capabilities";
import type { CanvasNode } from "@/services/api/canvas";

export function defaultCanvasVideoParameters(model: string, preferences: ImageGenerationPreferences) {
  const current = preferences.workbench;
  const settings = preferences.video_model_settings?.[model] ?? (!current.video_model || current.video_model === model ? current : undefined);
  return canvasVideoParameters({
    generation_video_model: model,
    generation_video_size: settings?.video_size,
    generation_video_resolution: settings?.video_resolution,
    generation_video_seconds: settings?.video_seconds ? Number(settings.video_seconds) : undefined,
    generation_video_parameters: settings?.video_parameters,
    generation_video_audio: settings?.video_generate_audio,
    generation_video_watermark: settings?.video_watermark,
  });
}

export function canvasVideoParameters(node?: Partial<CanvasNode> | null, contract = videoModelContract(node?.generation_video_model || "")) {
  const model = node?.generation_video_model || "";
  const source = contract ?? model;
  const audio = videoAudioControl(source);
  const sizes = videoSizeOptions(source);
  const normalizedSeconds = resolveVideoSeconds(source, node?.generation_video_seconds);
  const defaultSize = videoDefaultSize(source);
  const storedSize = String(node?.generation_video_size || "");
  const normalizedSize = sizes.includes(storedSize) ? storedSize : defaultSize;
  let referenceMode = videoDefaultReferenceMode(source);
  if (node?.generation_video_reference_mode === "reference" && supportsVideoMultimodalReferences(source)) {
    referenceMode = "reference";
  } else if (node?.generation_video_reference_mode === "first-frame" && supportsVideoFrameReferences(source)) {
    referenceMode = "first-frame";
  }
  return {
    generation_video_draft: node?.generation_video_draft === true && videoSupportsDraft(model, contract),
    generation_video_draft_source_task_id: node?.generation_video_draft_source_task_id,
    generation_video_model: model,
    generation_video_size: normalizedSize,
    generation_video_seconds: normalizedSeconds,
    generation_video_parameters: node?.generation_video_parameters,
    generation_video_resolution: videoWorkbenchDisplayResolution(source, node?.generation_video_resolution || ""),
    generation_video_audio: audio === "toggle" ? (node?.generation_video_audio ?? false) : audio === "always",
    generation_video_watermark: node?.generation_video_watermark ?? false,
    generation_video_reference_mode: referenceMode,
    generation_video_reference_image_urls: Array.isArray(node?.generation_video_reference_image_urls) ? node.generation_video_reference_image_urls : [],
    generation_video_reference_urls: Array.isArray(node?.generation_video_reference_urls) ? node.generation_video_reference_urls : [],
    generation_video_reference_audio_urls: Array.isArray(node?.generation_video_reference_audio_urls) ? node.generation_video_reference_audio_urls : [],
    exclude_upstream_text: node?.exclude_upstream_text ?? false,
    generation_video_first_frame_node_id: node?.generation_video_first_frame_node_id,
    generation_video_last_frame_node_id: node?.generation_video_last_frame_node_id,
    generation_video_last_frame_url: node?.generation_video_last_frame_url || "",
  };
}

export function canvasVideoModelPatch(model: string) {
  const source = videoModelContract(model) ?? model;
  const presets = videoWorkbenchSecondsOptions(source);
  const seconds = presets.find((value) => value > 0) || videoDefaultSeconds(source);
  const resolutions = videoWorkbenchResolutionOptions(source);
  return {
    generation_video_model: model,
    generation_video_size: videoDefaultSize(source),
    generation_video_seconds: seconds,
    generation_video_parameters: {},
    generation_video_resolution: resolutions[0] || videoDefaultResolution(source),
    generation_video_reference_mode: videoDefaultReferenceMode(source),
  };
}

export function canvasVideoSettingsValue(params: ReturnType<typeof canvasVideoParameters>): VideoSettingsValue {
  return {
    draft: params.generation_video_draft,
    size: params.generation_video_size,
    seconds: String(params.generation_video_seconds),
    parameters: params.generation_video_parameters,
    resolution: params.generation_video_resolution || "",
    generateAudio: params.generation_video_audio,
    watermark: params.generation_video_watermark,
    taskCount: 1,
  };
}

export function canvasVideoSettingsPatch(model: string, patch: Partial<VideoSettingsValue>): Partial<CanvasNode> {
  return {
    ...(patch.draft !== undefined ? { generation_video_draft: patch.draft } : {}),
    ...(patch.size !== undefined ? { generation_video_size: patch.size } : {}),
    ...(patch.parameters !== undefined ? { generation_video_parameters: patch.parameters } : {}),
    ...(patch.seconds !== undefined && videoSecondsIsValid(model, Number(patch.seconds)) ? { generation_video_seconds: Number(patch.seconds) } : {}),
    ...(patch.resolution !== undefined ? { generation_video_resolution: patch.resolution } : {}),
    ...(patch.generateAudio !== undefined ? { generation_video_audio: patch.generateAudio } : {}),
    ...(patch.watermark !== undefined ? { generation_video_watermark: patch.watermark } : {}),
  };
}
