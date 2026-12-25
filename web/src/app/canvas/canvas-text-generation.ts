import type { CanvasNode } from "@/services/api/canvas";
import { resolveConfiguredModel } from "@/lib/model-config-selection";

export type CanvasTextGenerationPlan = {
  sourceContent: string;
  instruction: string;
  requestPrompt: string;
  count: number;
  createsChildNodes: boolean;
};

export function resolveCanvasTextModel(
  defaultModel: unknown,
  textModels: unknown,
) {
  return resolveConfiguredModel(textModels, defaultModel);
}

export function canvasTextGenerationPlan(sourceNode: CanvasNode): CanvasTextGenerationPlan {
  const sourceContent = sourceNode.type === "text" ? String(sourceNode.prompt || "").trim() : "";
  const instruction = String(sourceNode.composer_content ?? (sourceNode.type === "config" ? sourceNode.prompt : "") ?? "").trim();
  const editingTextNode = sourceNode.type === "text" && Boolean(sourceContent);
  const requestPrompt = editingTextNode
    ? `请根据要求修改以下文本。\n\n原文：\n${sourceContent}\n\n修改要求：\n${instruction}`
    : instruction;
  const count = sourceNode.batch_root_id ? 1 : Math.max(1, Math.min(15, Math.floor(sourceNode.generation_count || 1)));
  return {
    sourceContent,
    instruction,
    requestPrompt,
    count,
    createsChildNodes: sourceNode.type === "config" || count > 1,
  };
}

export const reversePromptPresets = [
  { label: "完整画面", focus: "主体、构图、风格、光线、色彩、材质、镜头和氛围" },
  { label: "视觉风格", focus: "画风、配色、光影、材质与笔触，省略具体人物和场景" },
  { label: "镜头构图", focus: "景别、机位、透视、主体位置、空间层次和景深" },
].map(({ label, focus }) => ({
  label,
  focus,
  prompt: `请根据参考图片反推一段适合用于 AI 生图的提示词。

要求：
1. 只输出提示词正文，不要解释。
2. 覆盖${focus}。
3. 尽量写成可直接用于生图模型的完整提示词。`,
}));
