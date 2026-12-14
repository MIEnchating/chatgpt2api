export const reasoningEffortLabels = {
  auto: "自动", none: "关闭", minimal: "极低", low: "低", medium: "中", high: "高", xhigh: "超高", max: "最高",
};

export type ReasoningEffort = keyof typeof reasoningEffortLabels;
export type ModelReasoningEfforts = Record<string, Exclude<ReasoningEffort, "auto">[]>;

export function selectedReasoningEffort(levels: readonly ReasoningEffort[], value?: string): ReasoningEffort {
  return levels.find(level => level === value) ?? "auto";
}

export function modelEffortLevels(efforts: ModelReasoningEfforts | undefined, model: string): ReasoningEffort[] {
  return efforts && Object.hasOwn(efforts, model) ? efforts[model] : [];
}

export function automaticEffortLabel(levels: readonly ReasoningEffort[], preference?: string) {
  const effort = selectedReasoningEffort(levels, preference);
  return effort === "auto" ? "自动" : "偏好 · " + reasoningEffortLabels[effort];
}
