import { imageAdapterDefaults, type ImageAdapterProtocol, configuredImageModel, imageProtocolLabels, type ImageModelDefinition } from "./image-model-definitions";

export type ImageModelRoute = "openai-image" | "google-gemini-image" | "xai-image" | "zhipu-image" | "agnes-image" | "kie-image" | "apimart-image";

export const imageModelRouteLabels: Record<ImageModelRoute, string> = {
  ...imageProtocolLabels,
  "zhipu-image": "Zhipu Images", "agnes-image": "Agnes Images", "kie-image": "KIE Images", "apimart-image": "APIMart Images",
};

const GOOGLE_GEMINI_IMAGE_MODELS = new Set([
  "gemini-3.1-flash-lite-image",
  "gemini-3.1-flash-image",
  "gemini-3.1-flash-image-preview",
  "gemini-3-pro-image",
  "gemini-3-pro-image-preview",
  "gemini-nano-banana-2.1",
  "gemini-nano-banana-3",
  "gemini-2.5-flash-image",
]);

const XAI_IMAGE_MODELS = new Set([
  "grok-2-image-1212",
  "grok-imagine-image",
  "grok-imagine-image-2026-03-02",
  "grok-imagine-image-quality",
  "grok-imagine-image-quality-20260403",
  "grok-imagine-image-quality-latest",
  "grok-imagine-image-pro",
  "grok-imagine-image-2.0",
]);

const XAI_IMAGE_ASPECT_RATIOS = new Set([
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "2:1",
  "1:2",
  "19.5:9",
  "9:19.5",
  "20:9",
  "9:20",
  "21:9",
  "5:2",
]);

const XAI_ONLY_IMAGE_ASPECT_RATIOS = new Set([
  "2:1",
  "1:2",
  "19.5:9",
  "9:19.5",
  "20:9",
  "9:20",
]);

const GOOGLE_GEMINI_IMAGE_ASPECT_RATIOS = new Set([
  "1:1",
  "1:4",
  "1:8",
  "2:3",
  "3:2",
  "3:4",
  "4:1",
  "4:3",
  "4:5",
  "5:4",
  "8:1",
  "9:16",
  "16:9",
  "21:9",
]);

const GOOGLE_GEMINI_STANDARD_ASPECT_RATIOS = new Set([
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "5:4",
  "9:16",
  "16:9",
  "21:9",
]);

const APIMART_IMAGE_ASPECT_RATIOS = new Set([
  "1:1", "2:1", "1:2", "3:1", "1:3", "5:4", "4:5", "16:9", "9:16",
  "4:3", "3:4", "3:2", "2:3", "21:9", "9:21",
]);

type APIMartImageCapabilities = {
  hasResolution: boolean;
  maxResolution: number;
  minResolution: number;
  hasCount: boolean;
  hasQuality: boolean;
  hasOutput: boolean;
  hasReferences: boolean;
  maxReferences: number;
};

function normalizedAPIMartImageModel(model: string) {
  return model.trim().toLowerCase().replace(/[_.]/g, "-").replaceAll("/", "-");
}

function isKnownAPIMartImageModel(model: string) {
  const raw = model.trim().toLowerCase();
  const value = normalizedAPIMartImageModel(model);
  if (!value || raw.includes("/")) return false;
  if (value === "z-image" || value === "nano-banana" || value === "nano-banana-pro" || value.startsWith("nano-banana-2") || value.startsWith("gpt-image-2-text-to-image") || value.startsWith("gpt-image-2-image-to-image")) return false;
  if (value.endsWith("-apimart")) return true;
  return ["gemini-31", "nano-banana2", "seedream", "seedance-4", "qwen", "wan2-7", "flux-2"]
    .some((prefix) => value.startsWith(prefix)) || value === "gpt-image-2-official" || value === "gpt-image-2-apimart";
}

function apimartImageCapabilities(model: string): APIMartImageCapabilities | null {
  if (!isKnownAPIMartImageModel(model)) return null;
  const value = normalizedAPIMartImageModel(model);
  const result: APIMartImageCapabilities = {
    hasResolution: true,
    maxResolution: 4,
    minResolution: 1,
    hasCount: true,
    hasQuality: false,
    hasOutput: false,
    hasReferences: value !== "grok-imagine-1-5-apimart" && value !== "imagen-4-0-apimart",
    maxReferences: Number.POSITIVE_INFINITY,
  };
  if (value.includes("gpt-image-2")) {
    result.hasQuality = true;
    result.hasOutput = value.includes("official");
  } else if (value.includes("gpt-4o-image")) {
    result.hasResolution = false;
  } else if (value.includes("gpt-image-1")) {
    result.hasResolution = false;
    result.hasQuality = true;
    result.hasOutput = true;
  } else if (value.includes("gemini-3-1-flash-lite")) {
    result.maxResolution = 1;
  } else if (value.includes("gemini-3-1") || value.includes("gemini-31") || value.includes("nano-banana2") || value.includes("gemini-3-pro") || value.includes("nano-banana-pro")) {
    result.hasCount = false;
  } else if (value.includes("gemini-2-5") || value.includes("nano-banana")) {
    result.maxResolution = 1;
    result.hasCount = false;
  } else if (value.includes("imagen")) {
    result.hasResolution = false;
    result.hasCount = false;
    result.hasReferences = false;
  } else if (value.includes("seedream-5-0-pro")) {
    result.maxResolution = 2;
    result.hasCount = false;
    result.maxReferences = 10;
  } else if (value.includes("seedream-5")) {
    result.minResolution = 2;
    result.hasOutput = true;
  } else if (value.includes("seedream-4-5") || value.includes("seedance-4-5")) {
    result.minResolution = 2;
  } else if (value.includes("qwen")) {
    result.maxResolution = 2;
  } else if (value.includes("z-image")) {
    result.maxResolution = 2;
    result.hasCount = false;
    result.hasReferences = false;
  } else if (value.includes("grok-imagine")) {
    result.hasResolution = false;
  } else if (value.includes("flux-2")) {
    result.hasCount = false;
  }
  return result;
}

function isGoogleGeminiImageModelName(value: string) {
  return GOOGLE_GEMINI_IMAGE_MODELS.has(value);
}

function isZhipuImageModelName(value: string) {
  return value === "glm-image" || value.startsWith("cogview-");
}

function isAgnesImageModelName(value: string) {
  const normalized = value.replace(/[\s_]+/g, "-");
  return normalized.startsWith("agnes-image") || normalized.startsWith("agens-image");
}

function isAgnesImage21Model(model: string) {
  return /^agnes-image-2\.[15](?:-|$)/.test(model.trim().toLowerCase().replace(/[\s_]+/g, "-"));
}

function isOfficialGPTImageModelName(value: string) {
  return value.startsWith("gpt-image-") || value === "chatgpt-image-latest" || value === "codex-gpt-image-2";
}

function isXAIImage20Model(model: string) {
  return model.trim().toLowerCase() === "grok-imagine-image-2.0";
}

function isOfficialXAIImageModelName(model: string) {
  const value = model.trim().toLowerCase();
  return XAI_IMAGE_MODELS.has(value) && value !== "grok-2-image-1212";
}

function isKIEImageModelName(model: string) {
  const value = model.trim().toLowerCase();
  if (isGoogleGeminiImageModelName(value) || isGPTImage2(value)) return false;
  if (!value.includes("/")) {
    return value === "z-image" ||
      value.includes("nano-banana") ||
      value.startsWith("gpt-image-2-") ||
      value.startsWith("imagen4");
  }
  if ([
    "bytedance/seedream",
    "bytedance/seedance-4",
    "flux-2/",
    "google/imagen4",
    "google/nano-banana",
    "gpt-image/1.5",
    "grok-imagine/",
    "grok-imagine-image-2-0/",
    "ideogram/",
    "qwen/",
    "qwen2/",
    "recraft/",
    "seedream/",
    "topaz/",
    "wan/2-7-image",
  ].some((prefix) => value.startsWith(prefix))) {
    return true;
  }
  return false;
}

function isKIEImageEditModel(model: string) {
  const value = model.trim().toLowerCase();
  return isKIEImageModelName(value) && (
    value.includes("image-to-image") || value.includes("image-edit") || value.includes("edit") ||
    value.includes("remix") || value.includes("character") || value.includes("upscale") ||
    value.includes("remove-background") || value.includes("extend")
  );
}

function isGoogleGemini3ImageModel(model: string) {
  const value = model.trim().toLowerCase();
  return value === "gemini-3.1-flash-lite-image" ||
    isGoogleGemini31FlashImageModel(value) ||
    value === "gemini-nano-banana-2.1" || value === "gemini-nano-banana-3" ||
    value === "gemini-3-pro-image" || value === "gemini-3-pro-image-preview";
}

function isGoogleGeminiFlashLiteImageModel(model: string) {
  return model.trim().toLowerCase() === "gemini-3.1-flash-lite-image";
}

function isGoogleGemini31FlashImageModel(model: string) {
  const value = model.trim().toLowerCase();
  return value === "gemini-3.1-flash-image" || value === "gemini-3.1-flash-image-preview";
}

function supportsGoogleGeminiExtendedAspectRatios(model: string) {
  return isGoogleGemini31FlashImageModel(model) || ["gemini-nano-banana-2.1", "gemini-nano-banana-3"].includes(model.trim().toLowerCase());
}

export function imageModelRoute(model: string): ImageModelRoute {
  const configured = configuredImageModel(model);
  if (configured) return configured.protocol;
  return defaultImageModelRoute(model);
}

export function defaultImageModelRoute(model: string): ImageModelRoute {
  const value = model.trim().toLowerCase();
  if (isKnownAPIMartImageModel(value)) {
    return "apimart-image";
  }
  if (isKIEImageModelName(value)) {
    return "kie-image";
  }
  if (XAI_IMAGE_MODELS.has(value)) {
    return "xai-image";
  }
  if (isGoogleGeminiImageModelName(value)) {
    return "google-gemini-image";
  }
  if (isZhipuImageModelName(value)) {
    return "zhipu-image";
  }
  if (isAgnesImageModelName(value)) {
    return "agnes-image";
  }
  return "openai-image";
}

export function supportsImageEditing(model: string) {
  const configured = configuredImageModel(model);
  if (configured) return configured.max_reference_images > 0;
  const route = imageModelRoute(model);
  if (route === "apimart-image") return apimartImageCapabilities(model)?.hasReferences === true;
  if (route === "kie-image") return isKIEImageEditModel(model);
  return route === "openai-image" || route === "google-gemini-image" || route === "xai-image" || route === "agnes-image";
}

export function supportsImageMask(model: string) {
  const configured = configuredImageModel(model);
  if (configured) return configured.mask;
  return imageModelRoute(model) === "openai-image";
}

export function imageReferenceImageLimit(model: string) {
  const configured = configuredImageModel(model);
  if (isGPTImage2(model) && imageModelRoute(model) === "openai-image") return Math.min(configured?.max_reference_images ?? 16, 16);
  if (configured) return configured.max_reference_images;
  const value = model.trim().toLowerCase();
  const route = imageModelRoute(model);
  if (route === "apimart-image") {
    const capabilities = apimartImageCapabilities(model);
    return capabilities?.hasReferences ? capabilities.maxReferences : 0;
  }
  if (route === "xai-image") {
    return isOfficialXAIImageModelName(model) ? 5 : 4;
  }
  if (route === "zhipu-image") return 0;
  if (route === "kie-image") {
    if (value.includes("upscale") || value.includes("remove-background") || value.endsWith("/extend")) return 1;
    if (value.includes("text-to-image") || value.includes("imagen4") || value.includes("z-image")) return 0;
    return value.includes("nano-banana-2") || value.includes("nano-banana-pro") ? 14 : 4;
  }
  if (route === "google-gemini-image") {
    if (isGoogleGemini3ImageModel(value)) {
      return 14;
    }
    if (value === "gemini-2.5-flash-image") {
      return 3;
    }
  }
  if (isOfficialGPTImageModelName(value)) {
    return 16;
  }
  return 4;
}

export function imageOutputCountLimit(model: string) {
  const configured = configuredImageModel(model);
  if (isGPTImage2(model) && imageModelRoute(model) === "openai-image") return Math.min(configured?.max_output_count ?? 10, 10);
  if (!configured && isOfficialXAIImageModelName(model)) return 10;
  if (configured) return configured.max_output_count;
  const capabilities = apimartImageCapabilities(model);
  return capabilities && !capabilities.hasCount ? 1 : 15;
}

export function supportsImageStreaming(model: string) {
  const configured = configuredImageModel(model);
  if (configured) return configured.streaming;
  if (imageModelRoute(model) === "apimart-image") return false;
  const route = imageModelRoute(model);
  return route === "openai-image";
}

export function supportsImageSize(model: string) {
  const configured = configuredImageModel(model);
  if (configured) return configured.exact_dimensions || configured.aspect_ratios.length > 0 || configured.resolutions.length > 0;
  return imageModelRoute(model) !== "xai-image" || isOfficialXAIImageModelName(model);
}

export function supportsImageExactDimensions(model: string) {
  const configured = configuredImageModel(model);
  if (configured) return configured.exact_dimensions;
  return isGPTImage2(model);
}

export function supportsImageAspectRatio(model: string, aspectRatio: string) {
  const configured = configuredImageModel(model);
  if (configured) return aspectRatio === "" || configured.aspect_ratios.includes(aspectRatio);
  const route = imageModelRoute(model);
  const value = model.trim().toLowerCase();
  if (route === "apimart-image") return aspectRatio === "" || APIMART_IMAGE_ASPECT_RATIOS.has(aspectRatio);
  if (route === "kie-image") {
    if (value.includes("recraft/") || value.includes("upscale") || value.includes("remove-background") || value.endsWith("/extend")) return aspectRatio === "";
    return aspectRatio === "" || ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "1:4", "1:8", "4:1", "4:5", "5:4", "8:1"].includes(aspectRatio);
  }
  if (route === "zhipu-image") return aspectRatio === "" || aspectRatio === "1:1" || aspectRatio === "16:9" || aspectRatio === "9:16" || aspectRatio === "4:3" || aspectRatio === "3:4";
  if (route === "agnes-image") {
    if (!isAgnesImage21Model(model)) return aspectRatio === "" || aspectRatio === "1:1" || aspectRatio === "16:9" || aspectRatio === "9:16" || aspectRatio === "4:3" || aspectRatio === "3:4";
    return aspectRatio === "" || ["1:1", "3:4", "4:3", "16:9", "9:16", "2:3", "3:2", "21:9"].includes(aspectRatio);
  }
  if (route === "xai-image") {
    return aspectRatio === "" || (isOfficialXAIImageModelName(model) && XAI_IMAGE_ASPECT_RATIOS.has(aspectRatio));
  }
  if (route === "google-gemini-image") {
    const value = model.trim().toLowerCase();
    const supported = supportsGoogleGeminiExtendedAspectRatios(value)
      ? GOOGLE_GEMINI_IMAGE_ASPECT_RATIOS
      : GOOGLE_GEMINI_STANDARD_ASPECT_RATIOS;
    return aspectRatio === "" || supported.has(aspectRatio);
  }
  return !["1:4", "1:8", "4:1", "4:5", "5:4", "8:1"].includes(aspectRatio) &&
    !XAI_ONLY_IMAGE_ASPECT_RATIOS.has(aspectRatio);
}

export function supportsImageResolution(model: string, resolution: string) {
  const configured = configuredImageModel(model);
  if (configured) return resolution === "auto" || resolution === "" || configured.resolutions.includes(resolution.toLowerCase());
  const route = imageModelRoute(model);
  const value = model.trim().toLowerCase();
  if (route === "apimart-image") {
    const capabilities = apimartImageCapabilities(model);
    if (!capabilities?.hasResolution) return resolution === "" || resolution === "auto";
    if (resolution === "" || resolution === "auto") return true;
    const levels: Record<string, number> = { "512": 1, "1k": 1, "2k": 2, "4k": 4 };
    const level = levels[resolution.toLowerCase()];
    return Boolean(level && level >= capabilities.minResolution && level <= capabilities.maxResolution);
  }
  if (route === "kie-image") {
    if (value.includes("flux-2") || value.includes("gpt-image-2") || (value.includes("nano-banana-2") && !value.includes("nano-banana-2-lite")) || value.includes("nano-banana-pro") || value.includes("wan/2-7-image") || value.includes("bytedance/seedream-v4")) return ["", "auto", "1k", "2k", "4k", "2K", "4K"].includes(resolution);
    return resolution === "" || resolution === "auto";
  }
  if (route === "zhipu-image") return ["auto", "1080p", "2k", "4k"].includes(resolution);
  if (route === "agnes-image") return ["auto", "1k", "2k", "4k"].includes(resolution);
  if (route === "xai-image") {
    return resolution === "auto" || (isOfficialXAIImageModelName(model) && ["1k", "2k"].includes(resolution));
  }
  if (route !== "google-gemini-image") {
    return ["auto", "1080p", "2k", "4k"].includes(resolution);
  }
  return resolution === "auto" || imageModelDefaults(model, route).resolutions.includes(resolution);
}

export function supportsStructuredImageParameters(model: string) {
  if (configuredImageModel(model)) return true;
  const value = model.trim().toLowerCase();
  const route = imageModelRoute(model);
  return isGPTImage2(model) || route === "google-gemini-image" || route === "agnes-image" || route === "kie-image" || route === "apimart-image" || isOfficialXAIImageModelName(value);
}

export function supportsImageOutputControls(model: string) {
  const configured = configuredImageModel(model);
  if (configured) return configured.output_controls;
  if (imageModelRoute(model) === "google-gemini-image") return false;
  const value = model.trim().toLowerCase();
  const apimart = apimartImageCapabilities(model);
  if (apimart) return apimart.hasOutput;
  return imageModelRoute(model) === "openai-image" || value.includes("nano-banana") || value.includes("qwen/") || value.includes("qwen2/") || value === "google/nano-banana" || value === "google/nano-banana-edit";
}

export function supportsImageQuality(model: string) {
  const configured = configuredImageModel(model);
  if (configured) return configured.quality_values.length > 0;
  const value = model.trim().toLowerCase();
  const apimart = apimartImageCapabilities(model);
  if (apimart) return apimart.hasQuality;
  return imageModelRoute(model) === "openai-image" || imageModelRoute(model) === "zhipu-image" || imageModelRoute(model) === "agnes-image" || isXAIImage20Model(model) || value.includes("seedream/4.5") || value.includes("seedream/5-") || value.includes("gpt-image/1.5");
}

export function supportsImageQualityValue(model: string, quality: string) {
  const configured = configuredImageModel(model);
  if (configured) return quality === "" || configured.quality_values.includes(quality);
  if (isGPTImage25Or26(model)) return ["", "low", "medium", "high", "xhigh", "max"].includes(quality);
  if (!quality) {
    return true;
  }
  if (imageModelRoute(model) === "apimart-image") {
    return supportsImageQuality(model) && ["low", "medium", "high"].includes(quality);
  }
  if (imageModelRoute(model) === "xai-image") {
    return isXAIImage20Model(model) && (quality === "low" || quality === "medium");
  }
  if (imageModelRoute(model) === "zhipu-image") return ["low", "medium", "high"].includes(quality);
  if (imageModelRoute(model) === "agnes-image") return ["low", "medium", "high"].includes(quality);
  return supportsImageQuality(model) && ["low", "medium", "high"].includes(quality);
}

export function isGPTImage26(model: string) {
  return ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"].includes(model.trim().toLowerCase());
}

export function isGPTImage25Or26(model: string) {
  return isGPTImage26(model) || /^gpt-image-2\.5-(sunburst|flare)(-2026-09-08)?$/.test(model.trim().toLowerCase());
}

export function isGPTImage2(model: string) {
  return isGPTImage25Or26(model) || ["gpt-image-2", "gpt-image-2-2026-04-21"].includes(model.trim().toLowerCase());
}

export function imageModelDefaults(model: string, protocol: ImageAdapterProtocol): ImageModelDefinition {
  const defaults = imageAdapterDefaults(protocol);
  const name = model.trim().toLowerCase();
  if (protocol === "google-gemini-image" && isGoogleGeminiImageModelName(name)) {
    if (supportsGoogleGeminiExtendedAspectRatios(name)) defaults.aspect_ratios = [...GOOGLE_GEMINI_IMAGE_ASPECT_RATIOS];
    if (isGoogleGemini31FlashImageModel(name)) defaults.resolutions.unshift("512");
    if (name === "gemini-nano-banana-3") defaults.resolutions.push("8k");
    if (isGoogleGeminiFlashLiteImageModel(name)) defaults.resolutions = ["1k"];
    if (name === "gemini-2.5-flash-image") {
      defaults.resolutions = [];
      defaults.max_reference_images = 3;
    }
  }
  if (protocol === "xai-image" && isXAIImage20Model(name)) defaults.quality_values = ["low", "medium"];
  if (protocol === "openai-image" && isGPTImage2(name)) {
    defaults.resolutions = ["1080p", "2k", "4k"];
    if (isGPTImage25Or26(name)) defaults.quality_values.push("xhigh", "max");
  }
  return defaults;
}

export function googleImageCapabilities(model: string, definition: ImageModelDefinition | undefined = configuredImageModel(model)) {
  const value = model.trim().toLowerCase();
  const enabled = (definition?.protocol || defaultImageModelRoute(model)) === "google-gemini-image";
  let thinkingLevels: string[] = [];
  let webSearch = false;
  let imageSearch = false;
  let transparentBackground = false;
  let imageTasks: string[] = [];
  if (enabled) {
    if (["gemini-nano-banana-3", "gemini-nano-banana-2.1"].includes(value)) {
      thinkingLevels = ["minimal", "medium", "high"];
      webSearch = imageSearch = true;
    } else if (["gemini-3.1-flash-image", "gemini-3.1-flash-image-preview", "gemini-3.1-flash-lite-image"].includes(value)) {
      thinkingLevels = ["minimal", "high"];
      webSearch = imageSearch = value !== "gemini-3.1-flash-lite-image";
    } else if (value === "gemini-3-pro-image" || value === "gemini-3-pro-image-preview") webSearch = true;
    if (value === "gemini-nano-banana-3") { transparentBackground = true; imageTasks = ["upscale", "svg_layering"]; }
    thinkingLevels = definition?.thinking_levels ?? thinkingLevels;
    webSearch = definition?.web_search ?? webSearch;
    imageSearch = definition?.image_search ?? imageSearch;
    transparentBackground = definition?.transparent_background ?? transparentBackground;
    imageTasks = definition?.image_tasks ?? imageTasks;
  }
  return { enabled, thinkingLevels, webSearch, imageSearch, transparentBackground, imageTasks };
}
