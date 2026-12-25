import type { ImageWorkbenchSettings, VideoWorkbenchSettings } from "@/lib/api";
import type { ImageTurn } from "@/lib/image-conversation-types";
import { imageGenerationRequestOptions } from "@/lib/image-generation-options";
import {
  imageOutputCountLimit, isGPTImage26, supportsImageAspectRatio, supportsImageExactDimensions,
  supportsImageOutputControls, supportsImageQualityValue, supportsImageResolution,
} from "@/lib/image-model-capabilities";
import { buildImageSize, imageWorkbenchReferenceImageLimit, supportsNativeImageRatio, type ImageSizeSelection } from "@/lib/image-options";
import { videoModelContract } from "@/lib/video-model-contracts";
import {
  videoWorkbenchDisplayResolution, videoWorkbenchDisplaySeconds, videoWorkbenchDisplaySize,
  videoSupportsDraft, supportsVideoMultimodalReferences,
} from "@/lib/video-model-capabilities";
import { videoParameterError } from "@/lib/video-parameters";
import { videoReferenceCombinationError } from "@/lib/video-request-normalizer";

export function reusedImageSettings(turn: ImageTurn, model: string, size: ImageSizeSelection, current: ImageWorkbenchSettings): ImageWorkbenchSettings {
  if (turn.referenceImages.length > imageWorkbenchReferenceImageLimit(model)) {
    throw new Error("当前模型不支持这组参考图，请先选择支持的模型");
  }
  const requested = turn.outputFormat || "png";
  const advanced = requested === "gif" || requested === "svg";
  const format = supportsImageOutputControls(model) && (!advanced || isGPTImage26(model)) ? requested : "png";
  const options = imageGenerationRequestOptions(model, format, { ...turn.imageOptions, markup: undefined }, turn.referenceImages.length > 0);
  const limit = format === "svg" || options.image_task ? 1 : Math.min(10, imageOutputCountLimit(model));
  const custom = size.mode === "custom" && supportsImageExactDimensions(model);
  const ratio = size.aspectRatio === "custom" ? size.customRatio : size.aspectRatio;
  const compatibleRatio = size.mode === "ratio" && supportsImageAspectRatio(model, ratio) ? size.aspectRatio : "";
  const resolution = size.mode === "ratio" && supportsImageResolution(model, size.resolution) ? size.resolution : "auto";
  const aspectRatio = compatibleRatio || (resolution !== "auto" && !supportsNativeImageRatio(model) ? "1:1" : "");
  const mode = custom ? "custom" : aspectRatio || resolution !== "auto" ? "ratio" : "auto";
  const imageSize = buildImageSize({ ...size, mode, aspectRatio, resolution }, {
    model, preserveAspectRatio: true, snapToMultiple16: current.image_snap_to_multiple_16,
  });
  return {
    ...current,
    image_size: imageSize || "auto", image_size_mode: mode,
    image_aspect_ratio: aspectRatio, image_resolution: resolution,
    image_custom_ratio: size.customRatio, image_custom_width: size.customWidth, image_custom_height: size.customHeight,
    image_quality: turn.quality && supportsImageQualityValue(model, turn.quality) ? turn.quality : "",
    image_count: Math.max(1, Math.min(limit, Math.floor(turn.count || 1))),
    image_options: options, image_output_format: format,
    image_output_compression: format === "jpeg" || format === "webp" ? String(turn.outputCompression ?? "") : "",
  };
}

export function reusedVideoSettings(turn: ImageTurn, model: string): VideoWorkbenchSettings {
  const contract = videoModelContract(model);
  if (!contract) throw new Error("请先选择可用的视频模型");
  const cap = contract.capability;
  const size = videoWorkbenchDisplaySize(contract, turn.size);
  const seconds = videoWorkbenchDisplaySeconds(contract, turn.videoSeconds ?? cap.default_seconds);
  const resolution = turn.videoDraft && videoSupportsDraft(model) ? "480p" : videoWorkbenchDisplayResolution(contract, turn.videoResolution || "");
  const generateAudio = cap.audio_control === "always" || (cap.audio_control === "toggle" && Boolean(turn.videoGenerateAudio));
  const watermark = cap.watermark && Boolean(turn.videoWatermark);
  const images = turn.referenceImages.length + (turn.videoReferenceImageURLs?.length || 0);
  const multimodal = Boolean(turn.videoReferenceVideoURLs?.length || turn.videoReferenceAudioURLs?.length || (images && supportsVideoMultimodalReferences(model)));
  const kind = multimodal ? "reference" : images || turn.videoFirstFrameURL || turn.videoLastFrameURL ? "image" : "text";
  const error = videoReferenceCombinationError({
    model, size, seconds: Number(seconds), resolution, generateAudio, watermark,
    referenceMode: multimodal ? "reference" : "first-frame",
    firstFrameURL: turn.videoFirstFrameURL, lastFrameURL: turn.videoLastFrameURL,
    referenceImageURLs: turn.videoReferenceImageURLs, ordinaryReferenceImageCount: images,
    referenceVideoURLs: turn.videoReferenceVideoURLs, referenceAudioURLs: turn.videoReferenceAudioURLs,
  });
  if (error) throw new Error(error);
  const parameters: VideoWorkbenchSettings["video_parameters"] = {};
  for (const parameter of cap.parameters || []) {
    const value = turn.videoParameters?.[parameter.name];
    if (value === undefined || (parameter.modes?.length && !parameter.modes.includes(kind))) continue;
    if (!videoParameterError(parameter, value)) parameters[parameter.name] = value;
  }
  return {
    video_size: size, video_seconds: seconds, video_resolution: resolution,
    video_generate_audio: generateAudio, video_watermark: watermark, video_parameters: parameters,
    video_task_count: Math.max(1, Math.min(6, Math.floor(turn.count || 1))),
  };
}
