import { textCallMethod, type TextAPIMode } from "@/lib/model-call-methods";
import { DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS } from "./canvas-agent-memory";
import type { CanvasAgentConfig } from "./canvas-agent-types";
import capabilities from "../../../../../internal/protocol/chat_model_capabilities.json";

export type CanvasReasoningEffort = "auto" | "low" | "medium" | "high";
export const reasoningEffortLabels: Record<CanvasReasoningEffort, string> = { auto: "自动", low: "低", medium: "中", high: "高" };

export function canvasAgentReasoningEfforts(model: string): CanvasReasoningEffort[] {
  const declared = Object.hasOwn(capabilities, model)
    ? (capabilities as Record<string, CanvasReasoningEffort[]>)[model]
    : [];
  return ["auto", ...declared];
}

export function canvasAgentReasoningEffort(model: string, value?: string): CanvasReasoningEffort {
  return canvasAgentReasoningEfforts(model).find(effort => effort === value) || "auto";
}

export function canvasAgentModelSettings(config: Pick<CanvasAgentConfig, "modelSettings">, model: string) {
  const saved = Object.hasOwn(config.modelSettings || {}, model) ? config.modelSettings?.[model] : undefined;
  const native = ["messages", "gemini"].includes(textCallMethod(model)?.protocol || "");
  return {
    reasoningEffort: native ? "auto" as const : canvasAgentReasoningEffort(model, saved?.reasoningEffort),
    contextWindowTokens: saved?.contextWindowTokens ?? DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS,
    autoCompact: saved?.autoCompact !== false,
  };
}

export function canvasAgentTextCall(model: string): { apiMode: TextAPIMode; callMethodId: string } {
  const method = textCallMethod(model);
  return { apiMode: (method?.protocol || "responses") as TextAPIMode, callMethodId: method?.id || "text-responses" };
}
