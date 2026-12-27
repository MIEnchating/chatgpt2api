import { usesNativeGeminiImageConversation } from "@/lib/gemini-image-conversation";
import { ModelPicker } from "@/components/model-picker";

export function CreationModelSelector({ kind, value, options, isDisabled, onChange, onOpen, comparison }: {
  comparison?: { models: string[]; onChange: (models: string[]) => void };
  kind: "image" | "video";
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  isDisabled: (model: string) => boolean;
  onChange: (model: string) => void;
  onOpen: () => void;
}) {
  const currentLabel = comparison && comparison.models.length > 1 ? comparison.models.join("、") : options.find((option) => option.value === value)?.label || "暂无可用模型";

  return <ModelPicker value={value} options={options} onValueChange={onChange}
    label={`选择模型，当前 ${currentLabel}`} className="w-auto max-w-72 shrink"
    comparison={comparison && { ...comparison, hint: models => models.length > 15 ? "最多选择 15 个模型" :
      models.length > 1 && models.some(model => usesNativeGeminiImageConversation(model, "image")) ? "含原生多轮模型，整组直接生成" : "按选择顺序对比，首选模型控制参数" }}
    isModelDisabled={isDisabled} priceKind={kind}
    onOpenChange={open => { if (open) onOpen(); }} />;
}
