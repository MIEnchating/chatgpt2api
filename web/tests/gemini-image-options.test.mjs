import assert from "node:assert/strict";
import test from "node:test";
import { googleImageCapabilities, imageModelRoute, supportsImageResolution } from "../src/lib/image-model-capabilities.ts";
import { normalizeImageGenerationOptions, imageGenerationRequestOptions } from "../src/lib/image-generation-options.ts";
import { calculateImageSize, parseImageSizeDimensions, imageWorkbenchQualityOptions } from "../src/lib/image-options.ts";
import { imageTaskOutputIndices, taskDataToStoredImage } from "../src/app/image/studio-task-results.ts";
import { expandImageTaskOutputSlots } from "../src/lib/image-task-state.ts";
import { workflowImageSettings } from "../src/app/workflows/workflow-image-parameters.ts";
import { installImageModelDefinitions, imageAdapterDefaults } from "../src/lib/image-model-definitions.ts";
import { usesNativeGeminiImageConversation, normalizeGeminiImageContext } from "../src/lib/gemini-image-conversation.ts";

test("Google image controls follow each official model's capabilities", () => {
  for (const [model, levels, webSearch, imageSearch] of [
    ["gemini-nano-banana-3", ["minimal", "medium", "high"], true, true],
    ["gemini-nano-banana-2.1", ["minimal", "medium", "high"], true, true],
    ["gemini-3.1-flash-image", ["minimal", "high"], true, true],
    ["gemini-3.1-flash-lite-image", ["minimal", "high"], false, false],
    ["gemini-3-pro-image", [], true, false],
  ]) {
    const capabilities = googleImageCapabilities(model);
    assert.equal(capabilities.enabled, true, model);
    assert.deepEqual(capabilities.thinkingLevels, levels, model);
    assert.equal(capabilities.webSearch, webSearch, model);
    assert.equal(capabilities.imageSearch, imageSearch, model);
  }
  assert.equal(imageModelRoute("gemini-nano-banana-3"), "google-gemini-image");
  assert.deepEqual(imageWorkbenchQualityOptions("gemini-nano-banana-3"), [{ value: "", label: "自动" }]);
  assert.equal(supportsImageResolution("gemini-nano-banana-3", "8k"), true);
  assert.equal(supportsImageResolution("gemini-nano-banana-2.1", "8k"), false);
});

test("saved Google settings preserve explicit false and ignore arbitrary fields", () => {
  assert.deepEqual(normalizeImageGenerationOptions({ thinking_level: "high", web_search: false, image_search: true, response_mode: "image_text", image_task: "upscale", injected: true }), { thinking_level: "high", web_search: false, image_search: true, response_mode: "image_text", image_task: "upscale" });
  assert.deepEqual(imageGenerationRequestOptions("gemini-nano-banana-3", undefined, { thinking_level: "high", web_search: false, image_search: true, background: "transparent" }, false), { thinking_level: "high", web_search: false, image_search: true, background: "transparent" });
  assert.deepEqual(imageGenerationRequestOptions("gemini-3-pro-image", undefined, { thinking_level: "high", web_search: true, image_search: true, background: "transparent" }, false), { web_search: true });
  assert.throws(() => imageGenerationRequestOptions("gemini-nano-banana-3", undefined, { image_task: "upscale" }, false), /参考图/);
  assert.throws(() => imageGenerationRequestOptions("gemini-nano-banana-3", undefined, { image_task: "upscale", web_search: true }, true), /搜索/);
});

test("8K presets retain their dimensions when restored for display", () => {
  assert.equal(calculateImageSize("8k", "1:1"), "8192x8192");
  assert.deepEqual(parseImageSizeDimensions(calculateImageSize("8k", "16:9")), { width: "10928", height: "6144" });
});

test("native multi-image outputs expand once without dropping original slots", () => {
  const slots = [{ id: "original", taskId: "task", status: "loading", url: "" }];
  const tasks = new Map([["task", { id: "task", status: "success", data: [{ url: "/layer-0.png" }, { url: "/layer-1.png" }, { url: "/layer-2.svg" }] }]]);
  const expanded = expandImageTaskOutputSlots(slots, tasks);
  assert.equal(expanded.length, 3);
  assert.equal(expanded[0], slots[0]);
  assert.deepEqual(expanded.map((image) => image.taskId), ["task", "task", "task"]);
  assert.equal(expandImageTaskOutputSlots(expanded, tasks), expanded);
  assert.equal(expandImageTaskOutputSlots(slots, new Map([["task", { ...tasks.get("task"), status: "running" }]])), slots);
});

test("configured Google aliases preserve explicitly disabled capabilities", () => {
  try {
    installImageModelDefinitions({ "custom-google": { ...imageAdapterDefaults("google-gemini-image"), thinking_levels: ["high"], web_search: true, image_search: false, transparent_background: true, image_tasks: ["upscale"] }, "gemini-nano-banana-3": { ...imageAdapterDefaults("google-gemini-image"), thinking_levels: [], web_search: false, image_tasks: [] } });
    const custom = googleImageCapabilities("custom-google");
    assert.deepEqual(custom.thinkingLevels, ["high"]);
    assert.equal(custom.webSearch, true);
    assert.equal(custom.imageSearch, false);
    assert.equal(custom.transparentBackground, true);
    const official = googleImageCapabilities("gemini-nano-banana-3");
    assert.deepEqual(official.thinkingLevels, []);
    assert.deepEqual(official.imageTasks, []);
    assert.equal(official.webSearch, false);
  } finally { installImageModelDefinitions({}); }
});

test("image and text responses retain both outputs for rendering", () => {
  const result = taskDataToStoredImage({ id: "image", status: "loading" }, { id: "task", status: "success", count: 1, data: [{ url: "https://example.test/result.png", text_response: "生成说明" }] }, 0, "private");
  assert.equal(result.status, "success");
  assert.equal(result.url, "https://example.test/result.png");
  assert.equal(result.text_response, "生成说明");
});

test("native conversation context survives task result updates", () => {
  const context = { prompt: "生成红色海报", content: { role: "model", parts: [{ image_url: "/images/result.png", thoughtSignature: "opaque-signature" }] } };
  const result = taskDataToStoredImage({ id: "image", status: "loading" }, { id: "task", status: "success", count: 1, data: [{ url: "/images/result.png", gemini_context: context }] }, 0, "private");
  assert.deepEqual(result.geminiContext, context);
  assert.deepEqual(normalizeGeminiImageContext(JSON.parse(JSON.stringify(result.geminiContext))), context);
  const message = taskDataToStoredImage({ id: "message", status: "loading" }, { id: "task-text", status: "success", output_type: "text", data: [{ text_response: "说明", gemini_context: context }] }, 0, "private");
  assert.deepEqual(message.geminiContext, context);
  assert.equal(message.status, "message");
});

test("only Google image models bypass the creation Agent", () => {
  for (const model of ["gemini-nano-banana-3", "gemini-nano-banana-2.1", "gemini-3.1-flash-image", "gemini-3-pro-image", "gemini-2.5-flash-image"]) assert.equal(usesNativeGeminiImageConversation(model, "generate"), true);
  assert.equal(usesNativeGeminiImageConversation("gpt-image-2.6-sunburst", "generate"), false);
  assert.equal(usesNativeGeminiImageConversation("grok-imagine-image", "generate"), false);
  assert.equal(usesNativeGeminiImageConversation("gemini-nano-banana-3", "video"), false);
  try {
    installImageModelDefinitions({ "google-alias": imageAdapterDefaults("google-gemini-image") });
    assert.equal(usesNativeGeminiImageConversation("google-alias", "generate"), true);
  } finally { installImageModelDefinitions({}); }
});

test("workflow Google settings restore native 8K and explicit search controls", () => {
  const settings = workflowImageSettings({ size: "16:9", image_resolution: "8k", image_options: { web_search: false, image_search: true, thinking_level: "high" }, quality: "auto", count: "1" });
  assert.equal(settings.resolution, "8k");
  assert.equal(settings.aspectRatio, "16:9");
  assert.deepEqual(settings.imageOptions, { web_search: false, image_search: true, thinking_level: "high" });
});

test("interleaved outputs expand after each task's final slot in one pass", () => {
  let reads = 0;
  const images = Array.from({ length: 100 }, (_, i) => ({ id: "slot" + i, get taskId() { reads++; return "t" + i % 50; }, status: "loading" }));
  const tasks = new Map(Array.from({ length: 50 }, (_, i) => ["t" + i, { status: "success", data: [{}, {}, {}] }]));
  const result = expandImageTaskOutputSlots(images, tasks);
  assert.equal(result.length, 150);
  assert.deepEqual(result.slice(49, 55).map(item => item.id), ["slot49", "slot50", "t0-output-2", "slot51", "t1-output-2", "slot52"]);
  assert.ok(reads < images.length * 6, `read task IDs ${reads} times`);
});

test("output positions include preceding finished images of the same task only", () => {
  const images = [
    { id: "a", status: "success" }, { id: "other", taskId: "b" },
    { id: "third", taskId: "a" }, { id: "fourth", taskId: "b" }, { id: "last", taskId: "a" },
  ];
  assert.deepEqual(imageTaskOutputIndices(images), [0, 0, 1, 1, 2]);
});
