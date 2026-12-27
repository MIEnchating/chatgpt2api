export const reasoningEffortLabels = {
  none: "关闭", minimal: "极低", low: "低", medium: "中", high: "高", xhigh: "超高", max: "最高",
};

export type ReasoningEffort = keyof typeof reasoningEffortLabels;
export type ModelReasoningEfforts = Record<string, ReasoningEffort[]>;

export function selectedReasoningEffort(levels: readonly ReasoningEffort[], ...candidates: (string | undefined)[]): ReasoningEffort | undefined {
  for (const value of candidates) {
    const supported = levels.find(level => level === value);
    if (supported) return supported;
  }
  return levels[0];
}

export function modelEffortLevels(efforts: ModelReasoningEfforts | undefined, model: string): ReasoningEffort[] {
  return efforts && Object.hasOwn(efforts, model) ? efforts[model] : [];
}
