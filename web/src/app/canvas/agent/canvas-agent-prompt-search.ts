export type CanvasAgentPromptCandidate = { id: string; title: string; prompt: string; category: string; source: string; tags: string[]; truncated?: boolean };

export function canvasAgentPromptCandidates(output: unknown): CanvasAgentPromptCandidate[] {
  if (!output || typeof output !== "object" || !("items" in output) || !Array.isArray(output.items)) return [];
  return output.items.filter((item): item is CanvasAgentPromptCandidate => Boolean(item) && typeof item === "object"
    && ["id", "title", "prompt", "category", "source"].every(key => typeof item[key] === "string") && Array.isArray(item.tags) && item.tags.every((tag: unknown) => typeof tag === "string"));
}
