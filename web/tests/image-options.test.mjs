import assert from "node:assert/strict";
import test from "node:test";
import { imageAdapterDefaults, installImageModelDefinitions } from "../src/lib/image-model-definitions.ts";

import {
  REFERENCE_IMAGE_ASPECT_RATIOS,
  IMAGE_WORKBENCH_QUALITY_OPTIONS,
  imageWorkbenchQualityOptions,
  buildCustomImageSize,
  buildImageSize,
  imageSizeSummary,
  calculateDefaultImageSize,
  getImageSizeSelectionFromSize,
  imageWorkbenchAcceptsReferenceImages,
  imageWorkbenchReferenceImageLimit,
  imageWorkbenchSupportsSize,
  normalizeReferenceImageQuality,
  resolveReferenceImageRequestSize,
} from "../src/lib/image-options.ts";

test("reference-project size presets and fallback dimensions stay aligned", () => {
  assert.equal(calculateDefaultImageSize("16:9"), "1920x1080");
  assert.equal(calculateDefaultImageSize("9:16"), "1080x1920");
  assert.equal(calculateDefaultImageSize("21:9"), "1568x672");
});

test("image workbench lists quality choices from low to high after automatic", () => {
  assert.deepEqual(
    IMAGE_WORKBENCH_QUALITY_OPTIONS.map(({ value, label }) => ({ value, label })),
    [
      { value: "", label: "自动" },
      { value: "low", label: "低" },
      { value: "medium", label: "中" },
      { value: "high", label: "高" },
    ],
  );
});

test("workbench applies native limits and keeps unknown relay channels unrestricted", () => {
  for (const [model, limit] of [
    ["gpt-image-2", 16],
    ["gemini-3.1-flash-image", 14],
    ["grok-imagine-image", 5],
    ["glm-image", 0],
    ["imagen-4-0-apimart", 0],
    ["custom-image-channel", Infinity],
  ]) {
    assert.equal(imageWorkbenchSupportsSize(model), true, model);
    assert.equal(imageWorkbenchAcceptsReferenceImages(model), limit > 0, model);
    assert.equal(imageWorkbenchReferenceImageLimit(model), limit, model);
  }
  assert.deepEqual(imageWorkbenchQualityOptions("grok-imagine-image").map(o => o.value), [""]);
  assert.deepEqual(imageWorkbenchQualityOptions("grok-imagine-image-2.0").map(o => o.value), ["", "low", "medium"]);
});

test("custom dimensions only snap when 16-multiple alignment is enabled", () => {
  assert.equal(buildCustomImageSize("999", "777", true), "1008x784");
  assert.equal(buildCustomImageSize("999", "777", false), "999x777");
  assert.equal(buildCustomImageSize("100", "100", true), "112x112");
  assert.equal(buildCustomImageSize("5000", "4000", true), "5008x4000");
});

test("saved Gemini resolution overrides ratio-only size inference", () => {
  const selection = getImageSizeSelectionFromSize("16:9", "2k");

  assert.equal(selection.mode, "ratio");
  assert.equal(selection.aspectRatio, "16:9");
  assert.equal(selection.resolution, "2k");
});

test("invalid saved resolution falls back to inferred size data", () => {
  const selection = getImageSizeSelectionFromSize("2048x2048", "not-a-resolution");

  assert.equal(selection.aspectRatio, "1:1");
  assert.equal(selection.resolution, "2k");
});

test("custom canvas dimensions stay custom instead of becoming a ratio preset during editing", () => {
  const selection = getImageSizeSelectionFromSize("8x1024");

  assert.equal(selection.mode, "custom");
  assert.equal(selection.aspectRatio, "");
  assert.equal(selection.customWidth, "8");
  assert.equal(selection.customHeight, "1024");
});

test("arbitrary custom dimensions are preserved while known presets remain ratio selections", () => {
  const custom = getImageSizeSelectionFromSize("853x1844");
  assert.equal(custom.mode, "custom");
  assert.equal(custom.customWidth, "853");
  assert.equal(custom.customHeight, "1844");

  const resizedPreset = getImageSizeSelectionFromSize("1008x2048", "2k");
  assert.equal(resizedPreset.mode, "custom");
  assert.equal(buildImageSize(resizedPreset), "1008x2048");

  const preset = getImageSizeSelectionFromSize("2048x1152");
  assert.equal(preset.mode, "ratio");
  assert.equal(preset.aspectRatio, "16:9");
  assert.equal(preset.resolution, "2k");
});

test("ratio-only requests use the reference service quality-to-pixel algorithm", () => {
  assert.equal(normalizeReferenceImageQuality(""), "auto");
  assert.equal(normalizeReferenceImageQuality("2K"), "medium");
  assert.equal(normalizeReferenceImageQuality("unknown"), "auto");
  assert.equal(resolveReferenceImageRequestSize("auto", "16:9"), "1280x720");
  assert.equal(resolveReferenceImageRequestSize("low", "1:1"), "1024x1024");
  assert.equal(resolveReferenceImageRequestSize("medium", "16:9"), "2816x1584");
  for (const quality of ["high", "xhigh", "max"]) {
    assert.equal(resolveReferenceImageRequestSize(quality, "9:16"), "2160x3840");
  }
  assert.equal(resolveReferenceImageRequestSize("auto", "2048x1152"), "2048x1152");
  assert.equal(resolveReferenceImageRequestSize("auto", "auto"), undefined);
});

test("extended image quality preserves ascending order while filtering configured capabilities", () => {
  for (const model of ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"]) {
    assert.deepEqual(imageWorkbenchQualityOptions(model).map(option => option.value), ["", "low", "medium", "high", "xhigh", "max"]);
  }
  installImageModelDefinitions({ "custom-quality": { ...imageAdapterDefaults("openai-image"), quality_values: ["max", "low", "high"] } });
  try {
    assert.deepEqual(imageWorkbenchQualityOptions("custom-quality").map(option => option.value), ["", "low", "high", "max"]);
  } finally { installImageModelDefinitions(); }
});

test("native image requests keep ratios separate from resolution and GPT presets stay within limits", () => {
  for (const [model, aspectRatio, resolution] of [["grok-imagine-image", "19.5:9", "1k"], ["gemini-nano-banana-3", "1:8", "8k"]]) {
    const size = buildImageSize({ mode: "ratio", aspectRatio, resolution }, { model });
    assert.equal(size, aspectRatio);
    const selection = getImageSizeSelectionFromSize(size, resolution);
    assert.equal(selection.aspectRatio, aspectRatio);
    assert.equal(selection.resolution, resolution);
  }
  for (const aspectRatio of REFERENCE_IMAGE_ASPECT_RATIOS) for (const resolution of ["1080p", "2k", "4k"]) {
    const size = buildImageSize({ mode: "ratio", aspectRatio, resolution });
    const [width, height] = size.split("x").map(Number);
    assert.equal(getImageSizeSelectionFromSize(size, resolution).aspectRatio, aspectRatio);
    assert.ok(Math.max(width, height) <= 3840 && width * height <= 8294400);
    assert.equal(width % 16 + height % 16, 0);
  }
});

test("restoring a configured resolution keeps the corresponding ratio, including sizes below the default pixel limit", () => {
  for (const resolution of ["512", "1k", "8k"]) for (const aspectRatio of REFERENCE_IMAGE_ASPECT_RATIOS) {
    const size = buildImageSize({ mode: "ratio", aspectRatio, resolution });
    const selected = getImageSizeSelectionFromSize(size, resolution);
    assert.equal(selected.mode, "ratio");
    assert.equal(selected.aspectRatio, aspectRatio);
    assert.equal(buildImageSize(selected), size);
  }
  assert.equal(getImageSizeSelectionFromSize("8x1024", "1k").mode, "custom");
});

test("independent resolution and aspect survive size serialization on supported routes", () => {
  for (const model of ["gemini-nano-banana-3", "nano-banana-2", "gpt-image-2-apimart"]) {
    const selection = getImageSizeSelectionFromSize("auto", "4k");
    assert.equal(buildImageSize(selection, {model}), "auto", model);
    assert.equal(imageSizeSummary(model, selection), "4K · 自动");
    assert.equal(imageSizeSummary(model, getImageSizeSelectionFromSize("21:9", "auto")), "自动 · 21:9");
    assert.equal(imageSizeSummary(model, getImageSizeSelectionFromSize("16:9", "4k")), "4K · 16:9");
  }
  assert.equal(imageSizeSummary("gpt-image-2", getImageSizeSelectionFromSize("auto","2k")), "2K · 1:1 · 2048×2048");
});

test("canvas inherits the saved resolution even when the aspect ratio is automatic", async () => {
  const { defaultCanvasImageParameters } = await import("../src/app/canvas/canvas-image-parameter-defaults.ts");
  const settings = defaultCanvasImageParameters({workbench:{image_size:"auto",image_size_mode:"ratio",image_resolution:"4k"}});
  assert.equal(settings.generation_size,"auto");
  assert.equal(settings.generation_resolution,"4k");
});

test("canvas uses the selected model's options and preserves zero values without carrying edit data", async () => {
  const { defaultCanvasImageParameters } = await import("../src/app/canvas/canvas-image-parameter-defaults.ts");
  const settings = defaultCanvasImageParameters({ workbench: { image_model: "other", image_output_format: "png" },
    partial_images: 0, image_model_settings: { "gpt-image-2.6": {
      image_output_format: "webp", image_output_compression: "0",
      image_options: { background: "transparent", complexity: "high", markup: "data:image/png;base64,abc" },
    } } }, "gpt-image-2.6");
  assert.equal(settings.generation_partial_images, 0);
  assert.equal(settings.generation_output_compression, 0);
  assert.deepEqual(settings.generation_image_options, { background: "transparent", complexity: "high" });
});
