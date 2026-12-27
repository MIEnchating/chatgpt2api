import { modelGroupName, type ModelGroups } from "./model-groups";
import profiles from "../../../internal/model/chat_model_capabilities.json";
import builtins from "../../../internal/model/model_call_methods.json";
import type { ImageModelDefinition, ImageModelDefinitions } from "./image-model-definitions";
import { defaultImageModelRoute, imageModelRouteLabels, type ImageModelRoute } from "./image-model-capabilities";

export type TextAPIMode = "chat" | "responses" | "messages" | "gemini";
export type CallMethodKind = "text" | "image" | "video" | "audio";
export type ModelCallMethod = { id: string; name: string; kind: CallMethodKind; protocol: string; path: string; reasoning_model?: string; image?: ImageModelDefinition };
export type ModelCallMethods = { definitions: ModelCallMethod[]; text_models: Record<string, string>; text_groups?: Record<string, string>; image_groups?: Record<string, ImageModelDefinition> };
export function reasoningProfile(method: ModelCallMethod, name: string) {
  const model = name.replace(/^models\//, "");
  const target = profiles.some(item => item.models.includes(model)) ? model : method.reasoning_model;
  return profiles.find(item => target && item.models.includes(target) && item.modes.includes(method.protocol))?.efforts ?? [];
}

export function reasoningProfiles(protocol: string) {
  return profiles.filter(profile => profile.modes.includes(protocol)).flatMap(profile => profile.models);
}

export const builtinCallMethods = builtins as ModelCallMethod[];
let installedGroups: ModelGroups | undefined;
let installed: ModelCallMethods = { definitions: [], text_models: {} };
export function installModelCallMethods(value?: ModelCallMethods, groups?: ModelGroups) { installed = value || { definitions: [], text_models: {} }; installedGroups = groups; }
export function configuredModelGroups() { return installedGroups; }
export function configuredCallMethods() { return installed; }
export function allCallMethods(settings: ModelCallMethods = installed) { return [...builtinCallMethods, ...settings.definitions]; }
export function textCallMethod(model: string, id?: string, settings: ModelCallMethods = installed, groups = installedGroups) {
  const selected = id || modelTextCallBinding(model, settings, groups)?.id || "text-responses";
  return allCallMethods(settings).find(item => item.id === selected && item.kind === "text");
}
export function validCallMethodId(id: unknown): id is string { return typeof id === "string" && (/^custom:[\w-]{1,80}$/.test(id) || builtinCallMethods.some(item => item.id === id)); }
export function exportCallMethods(settings: ModelCallMethods) {
  return JSON.stringify({ format: "chatgpt2api-call-methods", version: 1, definitions: settings.definitions }, null, 2);
}
export function importCallMethods(text: string): ModelCallMethod[] {
  if (text.length > 1024 * 1024) throw new Error("配置文件不能超过 1 MB");
  const data = JSON.parse(text) as Record<string, unknown>;
  if (!data || data.format !== "chatgpt2api-call-methods" || data.version !== 1 || !Array.isArray(data.definitions) || data.definitions.length > 200 || Object.keys(data).some(key => !["format", "version", "definitions"].includes(key))) throw new Error("请选择版本 1 的调用方式配置文件");
  const ids = new Set<string>();
  return data.definitions.map((raw: unknown) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("调用方式格式无效");
    const item = raw as ModelCallMethod;
    if (!validCallMethodId(item.id) || !item.id.startsWith("custom:") || ids.has(item.id) || typeof item.name !== "string" || !item.name.trim() || item.name.length > 120 || typeof item.path !== "string" || typeof item.protocol !== "string" || !["text", "image"].includes(item.kind) || Object.keys(item).some(key => !["id", "name", "kind", "protocol", "path", "image", "reasoning_model"].includes(key))) throw new Error("调用方式字段或 ID 无效");
    if (!builtinCallMethods.some(base => base.kind === item.kind && base.protocol === item.protocol) || !/^\/v1(?:beta)?\//.test(item.path) || /[?#\\%\s]|\.\.|\/\//.test(item.path)) throw new Error("调用协议或相对端点无效");
    if (item.reasoning_model !== undefined && (item.kind !== "text" || !reasoningProfiles(item.protocol).includes(item.reasoning_model))) throw new Error("思考等级模板与调用协议不匹配");
    ids.add(item.id);
    return item;
  });
}

export function modelTextCallBinding(model: string, settings: ModelCallMethods, groups?: ModelGroups) {
  if (Object.hasOwn(settings.text_models, model) && settings.text_models[model]) return { id: settings.text_models[model], source: "model" as const };
  const group = modelGroupName(model, groups);
  const id = settings.text_groups && Object.hasOwn(settings.text_groups, group) ? settings.text_groups[group] : undefined;
  return id ? { id, source: "group" as const, group } : undefined;
}

export function modelImageCallBinding(model: string, definitions: ImageModelDefinitions | undefined, settings: ModelCallMethods, groups?: ModelGroups) {
  const group = modelGroupName(model, groups);
  const own = definitions && Object.hasOwn(definitions, model) ? definitions[model] : undefined;
  const inherited = settings.image_groups && Object.hasOwn(settings.image_groups, group) ? settings.image_groups[group] : undefined;
  const definition = own || inherited;
  const protocol: ImageModelRoute = definition?.protocol || defaultImageModelRoute(model);
  return { protocol, definition, label: imageModelRouteLabels[protocol], source: own ? "model" as const : inherited ? "group" as const : "default" as const, group };
}
export function renameCallMethodGroup(settings: ModelCallMethods, from: string, to: string): ModelCallMethods {
  if (from === to || !to.trim()) return settings;
  const text_groups = { ...settings.text_groups }, image_groups = { ...settings.image_groups };
  if (Object.hasOwn(text_groups, from) && !Object.hasOwn(text_groups, to)) text_groups[to] = text_groups[from];
  if (Object.hasOwn(image_groups, from) && !Object.hasOwn(image_groups, to)) image_groups[to] = image_groups[from];
  delete text_groups[from]; delete image_groups[from];
  return { ...settings, text_groups, image_groups };
}

export function effectiveImageModelDefinitions(definitions: ImageModelDefinitions | undefined, models: readonly string[], settings: ModelCallMethods | undefined, groups?: ModelGroups): ImageModelDefinitions {
  const result = { ...definitions };
  for (const model of models) {
    const group = modelGroupName(model, groups);
    const definition = settings?.image_groups && Object.hasOwn(settings.image_groups, group) ? settings.image_groups[group] : undefined;
    if (!Object.hasOwn(result, model) && definition) result[model] = definition;
  }
  return result;
}
