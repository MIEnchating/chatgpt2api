import { useState } from "react";
import { selectedReasoningEffort, modelEffortLevels, type ModelReasoningEfforts, type ReasoningEffort } from "./reasoning-effort";

export function useReasoningChoice(efforts: ModelReasoningEfforts | undefined, preference?: ReasoningEffort, scope = "") {
  const [choices, setChoices] = useState<Record<string, ReasoningEffort>>({});
  return (model: string, saved?: ReasoningEffort) => {
    const key = JSON.stringify([scope, model]);
    const levels = modelEffortLevels(efforts, model);
    return {
      levels,
      value: selectedReasoningEffort(levels, choices[key], saved, preference),
      onChange: (value: ReasoningEffort) => setChoices(prev => ({ ...prev, [key]: value })),
    };
  };
}
