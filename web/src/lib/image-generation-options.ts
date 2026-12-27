import { isGPTImage2, isGPTImage25Or26, imageModelRoute, isGPTImage26, googleImageCapabilities } from "./image-model-capabilities";

export type ImageGenerationOptions = {
  complexity?: "low" | "medium" | "high";
  background?: "auto" | "opaque" | "transparent";
  frame_count?: number;
  frame_duration_ms?: number;
  markup?: string;
  thinking_level?: "minimal" | "low" | "medium" | "high";
  web_search?: boolean;
  image_search?: boolean;
  response_mode?: "image" | "image_text";
  image_task?: "upscale" | "svg_layering";
};

export function normalizeImageGenerationOptions(value: unknown): ImageGenerationOptions {
  if (!value || typeof value !== "object") return {};
  const options = value as Record<string, unknown>;
  return {
    ...(["minimal", "low", "medium", "high"].includes(String(options.thinking_level)) ? { thinking_level: options.thinking_level as ImageGenerationOptions["thinking_level"] } : {}),
    ...(typeof options.web_search === "boolean" ? { web_search: options.web_search } : {}),
    ...(typeof options.image_search === "boolean" ? { image_search: options.image_search } : {}),
    ...(["image", "image_text"].includes(String(options.response_mode)) ? { response_mode: options.response_mode as ImageGenerationOptions["response_mode"] } : {}),
    ...(["upscale", "svg_layering"].includes(String(options.image_task)) ? { image_task: options.image_task as ImageGenerationOptions["image_task"] } : {}),
    ...(["low", "medium", "high"].includes(String(options.complexity)) ? { complexity: options.complexity as ImageGenerationOptions["complexity"] } : {}),
    ...(["auto", "opaque", "transparent"].includes(String(options.background)) ? { background: options.background as ImageGenerationOptions["background"] } : {}),
    ...(Number.isInteger(options.frame_count) && Number(options.frame_count) >= 2 && Number(options.frame_count) <= 16 ? { frame_count: Number(options.frame_count) } : {}),
    ...(Number.isInteger(options.frame_duration_ms) && Number(options.frame_duration_ms) >= 20 && Number(options.frame_duration_ms) <= 2000 ? { frame_duration_ms: Number(options.frame_duration_ms) } : {}),
    ...(typeof options.markup === "string" && options.markup.startsWith("data:image/png;base64,") ? { markup: options.markup } : {}),
  };
}

export function reusableImageOptions(value: ImageGenerationOptions | undefined, format?: string) {
  const options = normalizeImageGenerationOptions(value);
  delete options.markup;
  delete options.image_task;
  if (format !== "gif") {
    delete options.frame_count;
    delete options.frame_duration_ms;
  }
  return options;
}

export function imageGenerationRequestOptions(model: string, format: string | undefined, options: ImageGenerationOptions | undefined, edit: boolean) {
  const google = googleImageCapabilities(model);
  if (google.enabled) {
    const normalized = normalizeImageGenerationOptions(options);
    const controls: ImageGenerationOptions = {};
    if (normalized.thinking_level && google.thinkingLevels.includes(normalized.thinking_level)) controls.thinking_level = normalized.thinking_level;
    if (google.webSearch && normalized.web_search !== undefined) controls.web_search = normalized.web_search;
    if (google.imageSearch && normalized.image_search !== undefined) controls.image_search = normalized.image_search;
    if (google.transparentBackground && normalized.background) controls.background = normalized.background;
    if (normalized.response_mode) controls.response_mode = normalized.response_mode;
    if (normalized.image_task && google.imageTasks.includes(normalized.image_task)) controls.image_task = normalized.image_task;
    if (controls.image_task === "upscale") {
      if (!edit) throw new Error("图片放大需要参考图");
      if (controls.background && controls.background !== "auto") throw new Error("图片放大不设置背景");
      if (controls.web_search || controls.image_search || controls.thinking_level) throw new Error("图片放大不使用搜索或思考等级");
    }
    return controls;
  }
  if (!isGPTImage2(model) || imageModelRoute(model) !== "openai-image") {
    if (format === "svg" || format === "gif") throw new Error("当前模型未适配 SVG 或 GIF 输出");
    return {};
  }
  if (!isGPTImage26(model) && (format === "svg" || format === "gif")) throw new Error("当前模型未适配 SVG 或 GIF 输出");
  if (options?.markup && !isGPTImage25Or26(model)) throw new Error("当前模型不支持标注编辑");
  if (options?.markup && !edit) throw new Error("标注编辑需要上传原始参考图");
  if (options?.background === "transparent" && format && format !== "png" && format !== "webp") throw new Error("透明背景需要 PNG 或 WebP 格式");
  if (format === "gif") {
    for (const [key, min, max] of [["frame_count", 2, 16], ["frame_duration_ms", 20, 2000]] as const) {
      const value = options?.[key];
      if (value !== undefined && (!Number.isInteger(value) || value < min || value > max)) throw new Error(`${key} 必须是 ${min}-${max} 的整数`);
    }
  }
  const normalized = normalizeImageGenerationOptions(options);
  if (!isGPTImage26(model)) delete normalized.complexity;
  delete normalized.thinking_level; delete normalized.web_search; delete normalized.image_search; delete normalized.response_mode; delete normalized.image_task;
  if (format !== "gif") { delete normalized.frame_count; delete normalized.frame_duration_ms; }
  return normalized;
}

export function imageOutputSupportsStreaming(format: string | undefined) {
  return format !== "svg" && format !== "gif";
}
