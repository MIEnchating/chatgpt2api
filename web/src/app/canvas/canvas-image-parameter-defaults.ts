import { getImageSizeSelectionFromSize } from "@/lib/image-options";
import { imageDefaultsForModel } from "@/lib/workbench-preferences";
import { isImageQuality, type ImageGenerationPreferences } from "@/lib/api";
import type { CanvasNode } from "@/services/api/canvas";

export function defaultCanvasImageParameters(
  preferences?: ImageGenerationPreferences,
  model?: string,
): Partial<CanvasNode> {
  const { settings: workbench, format, compression, options } = imageDefaultsForModel(preferences, model);
  const size = workbench?.image_size_mode === "auto" ? "" : workbench?.image_size || "";
  const quality = workbench?.image_quality;
  const canvasImageCount = preferences?.canvas_default_image_count ?? 1;
  return {
    generation_size: size,
    generation_resolution: getImageSizeSelectionFromSize(size, workbench?.image_resolution).resolution,
    generation_quality: isImageQuality(quality) ? quality : undefined,
    generation_count: Number.isFinite(canvasImageCount) ? Math.max(1, Math.min(15, Math.floor(canvasImageCount))) : 1,
    generation_image_options: options,
    generation_output_format: format ?? "png",
    generation_output_compression: compression,
    generation_stream: preferences?.stream === true,
    generation_partial_images: Math.max(0, Math.min(3, preferences?.partial_images ?? 1)),
    generation_response_format_b64_json: preferences?.response_format_b64_json === true,
    generation_codex_cli_compatibility: preferences?.codex_cli_compatibility === true,
    generation_snap_to_multiple_16: workbench?.image_snap_to_multiple_16 !== false,
  };
}
