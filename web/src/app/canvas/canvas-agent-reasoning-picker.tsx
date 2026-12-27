import { ReasoningEffortPicker } from "@/components/reasoning-effort-picker";
import { canvasAgentModelSettings, type CanvasReasoningEffort } from "./agent/canvas-agent-model-settings";
import { modelEffortLevels, type ModelReasoningEfforts } from "@/lib/reasoning-effort";
import type { CanvasAgentConfig } from "./agent/canvas-agent-types";

export function CanvasAgentReasoningPicker({ config, canvasEfforts, model, models, disabled, onChange, onModelChange }: {
  config: Pick<CanvasAgentConfig, "modelSettings">;
  canvasEfforts: ModelReasoningEfforts;
  model: string;
  models: { value: string; label: string }[];
  disabled: boolean;
  onChange: (patch: Partial<CanvasAgentConfig>) => void;
  onModelChange: (model: string) => void;
}) {
  const settings = canvasAgentModelSettings(config, model, canvasEfforts);
  return <ReasoningEffortPicker label="Agent 对话模型" className="w-full" model={model} selection={{ models, onModelChange }} disabled={disabled}
    choice={{
      levels: modelEffortLevels(canvasEfforts, model),
      value: settings.reasoningEffort,
      onChange: (reasoningEffort: CanvasReasoningEffort) => onChange({ modelSettings: { ...config.modelSettings, [model]: { ...settings, reasoningEffort } } }),
    }} />;
}
