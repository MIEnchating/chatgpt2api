import type { VideoSettingsValue } from "@/components/generation/video-settings-panel";
import { videoSecondsIsValid } from "@/lib/video-model-capabilities";
import { videoSupportsDraft } from "@/lib/video-model-capabilities";
import { resolveVideoSeconds, supportsVideoFrameReferences, supportsVideoMultimodalReferences, videoAudioControl, videoDefaultReferenceMode, videoDefaultResolution, videoDefaultSeconds, videoDefaultSize, videoSizeOptions, videoWorkbenchDisplayResolution, videoWorkbenchResolutionOptions, videoWorkbenchSecondsOptions } from "@/lib/video-model-capabilities";
import type { CanvasNode } from "@/services/api/canvas";

export function canvasVideoParameters(node?: CanvasNode | null) {
	const model = node?.generation_video_model || "";
	const sizes = videoSizeOptions(model);
	const normalizedSeconds = resolveVideoSeconds(model, node?.generation_video_seconds);
	const defaultSize = videoDefaultSize(model);
	const storedSize = String(node?.generation_video_size || "");
	const normalizedSize = sizes.includes(storedSize) ? storedSize : defaultSize;
	let referenceMode = videoDefaultReferenceMode(model);
  if (node?.generation_video_reference_mode === "reference" && supportsVideoMultimodalReferences(model)) {
    referenceMode = "reference";
  } else if (node?.generation_video_reference_mode === "first-frame" && supportsVideoFrameReferences(model)) {
    referenceMode = "first-frame";
  }
	return {
    generation_video_draft: node?.generation_video_draft === true && videoSupportsDraft(model),
    generation_video_draft_source_task_id: node?.generation_video_draft_source_task_id,
    generation_video_model: model,
		generation_video_size: normalizedSize,
		generation_video_seconds: normalizedSeconds,
    generation_video_parameters: node?.generation_video_parameters,
			generation_video_resolution: videoWorkbenchDisplayResolution(model, node?.generation_video_resolution || ""),
	    generation_video_audio: videoAudioControl(model) === "toggle" ? (node?.generation_video_audio ?? false) : videoAudioControl(model) === "always",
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
  const presets = videoWorkbenchSecondsOptions(model);
  const seconds = presets.find((value) => value > 0) || videoDefaultSeconds(model);
  const resolutions = videoWorkbenchResolutionOptions(model);
  return {
    generation_video_model: model,
    generation_video_size: videoDefaultSize(model),
    generation_video_seconds: seconds,
    generation_video_parameters: {},
    generation_video_resolution: resolutions[0] || videoDefaultResolution(model),
    generation_video_reference_mode: videoDefaultReferenceMode(model),
  };
}

export function canvasVideoSettingsValue(node: CanvasNode): VideoSettingsValue {
  const params = canvasVideoParameters(node);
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
