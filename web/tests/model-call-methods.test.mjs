import assert from "node:assert/strict";
import { afterEach, test } from "bun:test";
import { allCallMethods, exportCallMethods, importCallMethods, installModelCallMethods, reasoningProfile, textCallMethod } from "../src/lib/model-call-methods.ts";
import { normalizeCanvasAgentConfig } from "../src/app/canvas/agent/canvas-agent-starter.ts";
import { selectedReasoningEffort, modelEffortLevels } from "../src/lib/reasoning-effort.ts";
import { canvasAgentModelSettings, canvasAgentTextCall } from "../src/app/canvas/agent/canvas-agent-model-settings.ts";

afterEach(() => installModelCallMethods());
const custom = { id: "custom:proxy", name: "Native proxy", kind: "text", protocol: "messages", path: "/v1/provider/messages" };
test("text protocols, shared defaults and per-model overrides survive reload independently", () => {
  installModelCallMethods({ definitions: [custom], text_models: { claude: custom.id, gemini: "text-gemini" } });
  assert.deepEqual(allCallMethods().filter(item => item.kind === "text").map(item => item.protocol), ["responses", "chat", "messages", "gemini", "messages"]);
  assert.equal(textCallMethod("claude").path, "/v1/provider/messages");
  const config = normalizeCanvasAgentConfig({ textModel: "claude", modelSettings: { claude: { callMethodId: "text-messages" }, gemini: { callMethodId: "text-chat" } } });
  const restored = normalizeCanvasAgentConfig(JSON.parse(JSON.stringify(config)));
  assert.equal(restored.modelSettings.claude.callMethodId, undefined);
  assert.deepEqual(canvasAgentTextCall("claude"), { apiMode: "messages", callMethodId: custom.id });
  assert.deepEqual(canvasAgentTextCall("gemini"), { apiMode: "gemini", callMethodId: "text-gemini" });
  assert.equal(canvasAgentTextCall("unbound").apiMode, "responses");
});
test("canvas protocol overrides no longer replace administrator settings", () => {
  const config = normalizeCanvasAgentConfig({ textModel: "one", textApiMode: "chat" });
  assert.equal(config.textApiMode, undefined);
  assert.equal(canvasAgentTextCall("one").apiMode, "responses");
  assert.equal(canvasAgentTextCall("two").apiMode, "responses");
  assert.deepEqual(normalizeCanvasAgentConfig(JSON.parse(JSON.stringify(config))), config);
});
test("custom configuration export imports without credentials or model bindings", () => {
  const text = exportCallMethods({ definitions: [custom], text_models: { privateModel: custom.id } });
  assert.deepEqual(importCallMethods(text), [custom]);
  assert.ok(!text.includes("privateModel"));
  for (const changes of [{ api_key: "secret" }, { path: "https://example.com/v1/messages" }, { path: "/v1/../admin" }, { path: "/v1/messages?key=secret" }, { protocol: "script" }, { id: "text-chat" }]) {
    assert.throws(() => importCallMethods(JSON.stringify({ format: "chatgpt2api-call-methods", version: 1, definitions: [{ ...custom, ...changes }] })));
  }
  assert.throws(() => importCallMethods(JSON.stringify({ format: "chatgpt2api-call-methods", version: 1, definitions: [custom, custom] })));
});

test("the effective model binding decides whether a personal or explicit effort can be used", () => {
  const levels = modelEffortLevels({ claude: ["low", "high"] }, "claude");
  assert.equal(selectedReasoningEffort(levels, "high"), "high");
  assert.equal(selectedReasoningEffort(levels, "max"), "low");
  assert.equal(selectedReasoningEffort(levels, "auto", "high"), "high");
  assert.equal(selectedReasoningEffort(levels, "low", "high"), "low");
  assert.equal(selectedReasoningEffort(["none", "low"]), "none");
  assert.deepEqual(reasoningProfile({ protocol: "chat" }, "gpt-6.3-astra"), ["low", "medium", "high", "xhigh"]);
  assert.equal(reasoningProfile({ protocol: "responses" }, "gpt-6.3-astra").at(-1), "max");
  assert.deepEqual(modelEffortLevels({}, "constructor"), []);
  const saved = { modelSettings: { claude: { reasoningEffort: "low" } } };
  assert.equal(canvasAgentModelSettings(saved, "claude", { claude: levels }).reasoningEffort, "low");
  assert.equal(canvasAgentModelSettings(saved, "claude", {}).reasoningEffort, undefined);
});

test("unsupported protocols omit reasoning without losing saved OpenAI preferences", () => {
  const config = { modelSettings: { "gpt-6.1-sol": { callMethodId: "text-messages", reasoningEffort: "high" } } };
  installModelCallMethods({ definitions: [], text_models: { "gpt-6.1-sol": "text-messages" } });
  assert.equal(canvasAgentModelSettings(config, "gpt-6.1-sol", {}).reasoningEffort, undefined);
  installModelCallMethods({ definitions: [], text_models: { "gpt-6.1-sol": "text-responses" } });
  assert.equal(canvasAgentModelSettings(config, "gpt-6.1-sol", { "gpt-6.1-sol": ["high"] }).reasoningEffort, "high");
});

test("model groups inherit text methods for current and newly added models", () => {
 const settings = { definitions: [], text_models: { "gpt-own": "text-chat" }, text_groups: { GPT: "text-responses", Studio: "text-messages" } };
 const groups = { overrides: { "other-model": "Studio" }, order: ["Studio", "GPT"] };
 installModelCallMethods(settings, groups);
 for (const name of ["gpt-current", "gpt-future"]) assert.equal(textCallMethod(name).id, "text-responses");
 assert.equal(textCallMethod("gpt-own").id, "text-chat");
 assert.equal(textCallMethod("other-model").id, "text-messages");
 installModelCallMethods(settings, { ...groups, overrides: { "other-model": "Elsewhere" } });
 assert.equal(textCallMethod("other-model").id, "text-responses");
 assert.equal(settings.text_models["gpt-future"], undefined, "inheritance must not copy settings to model entries");
});

test("renaming a group moves its binding and merging keeps the target group binding", async () => {
 const { renameCallMethodGroup } = await import("../src/lib/model-call-methods.ts");
 const settings = { definitions: [], text_models: {}, text_groups: { GPT: "text-chat", Studio: "text-messages" }, image_groups: { GPT: { protocol: "openai-image" } } };
 const renamed = renameCallMethodGroup(settings, "GPT", "OpenAI");
 assert.equal(renamed.text_groups.OpenAI, "text-chat");
 assert.equal(renamed.text_groups.GPT, undefined);
 assert.equal(renamed.image_groups.OpenAI.protocol, "openai-image");
 const merged = renameCallMethodGroup(settings, "GPT", "Studio");
 assert.equal(merged.text_groups.Studio, "text-messages");
 assert.equal(merged.text_groups.GPT, undefined);
 assert.equal(settings.text_groups.GPT, "text-chat");
});

test("group image capabilities apply after saving without overwriting model exceptions", async () => {
 const { effectiveImageModelDefinitions } = await import("../src/lib/model-call-methods.ts");
 const group = { protocol: "xai-image" }, own = { protocol: "openai-image" };
 const result = effectiveImageModelDefinitions({ "image-own": own }, ["image-one", "image-new", "image-own", "unrelated"], { definitions: [], text_models: {}, image_groups: { Studio: group } }, { overrides: { "image-one": "Studio", "image-new": "Studio", "image-own": "Studio" }, order: [] });
 assert.equal(result["image-one"], group);
 assert.equal(result["image-new"], group);
 assert.equal(result["image-own"], own);
 assert.equal(result.unrelated, undefined);
});

test("image protocol display follows model overrides, group inheritance and built-in defaults", async () => {
  const { modelImageCallBinding } = await import("../src/lib/model-call-methods.ts");
  const { installImageModelDefinitions } = await import("../src/lib/image-model-definitions.ts");
  const settings = { definitions: [], text_models: {}, image_groups: { GPT: { protocol: "xai-image" } } };
  const own = { "gpt-image-2": { protocol: "google-gemini-image" } };
  assert.equal(modelImageCallBinding("gpt-image-2", own, settings).source, "model");
  assert.equal(modelImageCallBinding("gpt-image-2", own, settings).protocol, "google-gemini-image");
  assert.equal(modelImageCallBinding("gpt-image-2", {}, settings).source, "group");
  assert.equal(modelImageCallBinding("gpt-image-2", {}, settings).protocol, "xai-image");
  const empty = { definitions: [], text_models: {} };
  installImageModelDefinitions({ "grok-imagine-image": { protocol: "openai-image" } });
  try {
    assert.equal(modelImageCallBinding("grok-imagine-image", {}, empty).source, "default");
    assert.equal(modelImageCallBinding("grok-imagine-image", {}, empty).protocol, "xai-image");
    assert.equal(modelImageCallBinding("grok-imagine-image-2.0", {}, empty).label, "Grok Images");
    assert.equal(modelImageCallBinding("gemini-3.1-flash-image", {}, empty).protocol, "google-gemini-image");
    assert.equal(modelImageCallBinding("gpt-image-2", {}, empty).protocol, "openai-image");
  } finally { installImageModelDefinitions(); }
});

test("model aliases inherit a protocol-specific effort profile through a custom group method", () => {
  const method = { ...custom, reasoning_model: "claude-sonnet-4-6" };
  const definitions = importCallMethods(exportCallMethods({ definitions: [method], text_models: {} }));
  installModelCallMethods({ definitions, text_groups: { TEAM: custom.id }, text_models: { "team-direct": "text-chat" } });
  assert.equal(textCallMethod("team-model").reasoning_model, method.reasoning_model);
  assert.deepEqual(reasoningProfile(method, "team-model"), ["low", "medium", "high", "max"]);
  assert.deepEqual(reasoningProfile(method, "claude-opus-4-5"), ["low", "medium", "high"]);
  assert.deepEqual(reasoningProfile(method, "grok-4.3"), []);
  assert.equal(textCallMethod("team-direct").reasoning_model, undefined);
  assert.throws(() => importCallMethods(exportCallMethods({ definitions: [{ ...method, reasoning_model: "grok-4.3" }] })));
});
