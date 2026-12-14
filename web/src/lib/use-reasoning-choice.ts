import { useState } from "react";
import { selectedReasoningEffort, modelEffortLevels, type ModelReasoningEfforts, type ReasoningEffort } from "./reasoning-effort";

export function useReasoningChoice(efforts: ModelReasoningEfforts | undefined, preference: ReasoningEffort) {
  const [choices, setChoices] = useState<Record<string, ReasoningEffort>>({});
  return (model: string, saved?: ReasoningEffort) => {
    const levels = modelEffortLevels(efforts, model);
    return {
      levels, preference,
      value: selectedReasoningEffort(levels, Object.hasOwn(choices, model) ? choices[model] : saved),
      onChange: (value: ReasoningEffort) => setChoices(prev => ({ ...prev, [model]: value })),
    };
  };
}
