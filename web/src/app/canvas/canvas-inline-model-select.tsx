import { ReasoningEffortPicker, type ReasoningChoice } from "@/components/reasoning-effort-picker";
import { ModelPicker } from "@/components/model-picker";
import type { RelayTokenKind } from "@/lib/relay-token-selection";
import { cn } from "@/lib/utils";

export function CanvasInlineModelSelect({ value, models, label, onChange, reasoning, priceKind, className }: {
  value: string;
  models: readonly string[];
  label: string;
  onChange: (value: string) => void;
  reasoning?: ReasoningChoice;
  priceKind?: RelayTokenKind;
  className?: string;
}) {
  return <div data-canvas-inline-model className={cn("flex min-w-0 flex-1 items-center", className)}>
    {reasoning
      ? <ReasoningEffortPicker label={label} model={value} selection={{ models, onModelChange: onChange }} choice={reasoning} />
      : <ModelPicker priceKind={priceKind} value={value} options={models} label={label} onValueChange={onChange} className="w-auto max-w-full" />}
  </div>;
}
