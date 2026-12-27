// A blank anchor precedes the first turn. These entries never enter the model dialogue.
export type ModelChange = { afterId: string; kind: "model" | "effort"; text: string };

export function validModelChanges(value: unknown): ModelChange[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ModelChange => item && typeof item.afterId === "string"
    && (item.kind === "model" || item.kind === "effort") && typeof item.text === "string" && item.text.length > 0);
}

type ModelKind = "text" | "image" | "video" | "audio" | "codex";
type ModelOption = { value: string; label: string };
const modelNames = { text: "模型", image: "图片模型", video: "视频模型", audio: "音频模型", codex: "模型" };

// Each composer owns its choices. Only a request using the selected model consumes a change.
export class ModelChangeDraft {
  private selections = new Map<string, { kind: ModelKind; from: ModelOption; to: ModelOption }>();

  select(kind: ModelKind, previous: ModelOption, to: ModelOption, slot: string = kind) {
    const pending = this.selections.get(slot);
    const from = pending?.to.value === previous.value ? pending.from : previous;
    if (from.value === to.value) this.selections.delete(slot);
    else this.selections.set(slot, { kind, from, to });
  }

  changes(models: Record<string, string | undefined>, afterId: string): ModelChange[] {
    const changes: ModelChange[] = [];
    for (const [slot, { kind, from, to }] of this.selections) {
      if (models[slot] !== to.value) continue;
      const name = modelNames[kind];
      const text = from.label ? `${name}已从 ${from.label} 切换为 ${to.label}` : `${name}已选择 ${to.label}`;
      changes.push({ afterId, kind: "model", text });
    }
    return changes;
  }

  dispatch(models: Record<string, string | undefined>, afterId: string) {
    const changes = this.changes(models, afterId);
    for (const [slot, model] of Object.entries(models)) {
      if (model && this.selections.get(slot)?.to.value === model) this.selections.delete(slot);
    }
    return changes;
  }
}
