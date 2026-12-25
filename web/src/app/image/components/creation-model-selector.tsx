import { ModelPicker } from "@/components/model-picker";

export function CreationModelSelector({ kind, value, options, isDisabled, onChange, onOpen }: {
  kind: "image" | "video";
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  isDisabled: (model: string) => boolean;
  onChange: (model: string) => void;
  onOpen: () => void;
}) {
  const currentLabel = options.find((option) => option.value === value)?.label || "暂无可用模型";

  return <ModelPicker value={value} options={options} onValueChange={onChange}
    label={`选择模型，当前 ${currentLabel}`} className="w-auto max-w-72 shrink"
    isModelDisabled={isDisabled} priceKind={kind}
    onOpenChange={open => { if (open) onOpen(); }} />;
}
