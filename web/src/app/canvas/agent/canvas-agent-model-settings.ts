import { textCallMethod, type TextAPIMode } from "@/lib/model-call-methods";
import { DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS } from "./canvas-agent-memory";
import type { CanvasAgentConfig } from "./canvas-agent-types";
import capabilities from "../../../../../internal/protocol/chat_model_capabilities.json";
import { selectedReasoningEffort, type ReasoningEffort } from "@/lib/reasoning-effort";

export { reasoningEffortLabels, type ReasoningEffort as CanvasReasoningEffort } from "@/lib/reasoning-effort";

export function canvasAgentReasoningEfforts(model: string): ReasoningEffort[] {
  const { apiMode } = canvasAgentTextCall(model);
  const group = capabilities.find(item => item.models.includes(model) && item.modes.includes(apiMode));
  return ["auto", ...(group?.efforts as ReasoningEffort[] ?? [])];
}

export function canvasAgentReasoningEffort(model: string, value?: string): ReasoningEffort {
  return selectedReasoningEffort(canvasAgentReasoningEfforts(model), value);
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
