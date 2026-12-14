import { textCallMethod, type TextAPIMode } from "@/lib/model-call-methods";
import { DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS } from "./canvas-agent-memory";
import type { CanvasAgentConfig } from "./canvas-agent-types";
import { selectedReasoningEffort, modelEffortLevels, type ModelReasoningEfforts } from "@/lib/reasoning-effort";

export { reasoningEffortLabels, type ReasoningEffort as CanvasReasoningEffort } from "@/lib/reasoning-effort";

export function canvasAgentModelSettings(config: Pick<CanvasAgentConfig, "modelSettings">, model: string, efforts: ModelReasoningEfforts) {
  const saved = Object.hasOwn(config.modelSettings || {}, model) ? config.modelSettings?.[model] : undefined;
  return {
    reasoningEffort: selectedReasoningEffort(modelEffortLevels(efforts, model), saved?.reasoningEffort),
    contextWindowTokens: saved?.contextWindowTokens ?? DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS,
    autoCompact: saved?.autoCompact !== false,
  };
}

export function canvasAgentTextCall(model: string): { apiMode: TextAPIMode; callMethodId: string } {
  const method = textCallMethod(model);
  return { apiMode: (method?.protocol || "responses") as TextAPIMode, callMethodId: method?.id || "text-responses" };
}
