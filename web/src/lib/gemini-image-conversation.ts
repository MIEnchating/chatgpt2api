import { imageModelRoute } from "./image-model-capabilities";

export type GeminiImageContext = {
  prompt: string;
  content: { role: "model"; parts: Record<string, unknown>[] };
};

export function usesNativeGeminiImageConversation(model: string, mode: string) {
  return mode !== "video" && imageModelRoute(model) === "google-gemini-image";
}

export function normalizeGeminiImageContext(value: unknown): GeminiImageContext | undefined {
  if (!value || typeof value !== "object") return;
  const context = value as Record<string, unknown>;
  if (typeof context.prompt !== "string" || !context.content || typeof context.content !== "object") return;
  const content = context.content as Record<string, unknown>;
  if (content.role !== "model" || !Array.isArray(content.parts) || !content.parts.length || content.parts.some(part => !part || typeof part !== "object" || Array.isArray(part))) return;
  return value as GeminiImageContext;
}
