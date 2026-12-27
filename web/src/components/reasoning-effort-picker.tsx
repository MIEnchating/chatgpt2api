import { ModelChangeContext } from "@/components/model-change-context";
import { EffortHeading, ModelChangeMarker } from "@/components/model-change-notice";
import { useContext, useEffect, useRef, useState, type ComponentProps } from "react";
import { BrainIcon } from "@phosphor-icons/react/dist/csr/Brain";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { ModelPicker } from "@/components/model-picker";
import { Button } from "@/components/ui/button";
import { InputGroupButton } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { reasoningEffortLabels, type ReasoningEffort } from "@/lib/reasoning-effort";
import { cn } from "@/lib/utils";

export type ReasoningChoice = {
  levels: readonly ReasoningEffort[];
  value?: ReasoningEffort;
  onChange: (value: ReasoningEffort) => void;
};

type ExplicitChoice = {
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
};

type ModelSelection = {
  models: ComponentProps<typeof ModelPicker>["options"];
  onModelChange: (model: string) => void;
};

export function ReasoningEffortPicker({ id, label, model, selection, choice, disabled, className, placeholder = "暂无可用文本模型" }: {
  id?: string;
  label: string;
  model?: string;
  selection?: ModelSelection;
  choice: ReasoningChoice | ExplicitChoice;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}) {
  const announce = useContext(ModelChangeContext);
  const dragStart = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const unavailable = Boolean(disabled || selection?.models.length === 0);
  useEffect(() => { setOpen(false); }, [model, unavailable]);

  const levels: readonly string[] = "options" in choice ? choice.options : choice.levels;
  const value = choice.value ?? levels[0] ?? "";
  const current = levels.indexOf(value);
  const effortLabel = (value: string) => Object.hasOwn(reasoningEffortLabels, value)
    ? reasoningEffortLabels[value as ReasoningEffort] : value;
  const summary = effortLabel(value);
  const selected = selection?.models.find(item => (typeof item === "string" ? item : item.value) === model);
  const modelName = typeof selected === "object" ? selected.label : model || (selection?.models.length ? "选择模型" : placeholder);
  const title = model === undefined ? summary : levels.length ? `${modelName} · ${summary}` : modelName;

  function announceEffort(index: number, previous: string) {
    const next = levels[index];
    if (unavailable || !next || previous === next) return;
    announce(<ModelChangeMarker kind="effort">{`推理强度已从 ${effortLabel(previous)} 调整为 ${effortLabel(next)}`}</ModelChangeMarker>);
  }

  function select(index: number) {
    if (unavailable || !levels[index] || current === index) return;
    if ("options" in choice) choice.onChange(choice.options[index]);
    else choice.onChange(choice.levels[index]);
  }

  if (!selection && !levels.length) return null;
  if (!selection && levels.length === 1) return <span id={id} className="text-sm">{summary}</span>;
  return <Popover open={open && !unavailable} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <InputGroupButton id={id} type="button" variant="outline" size="sm"
        className={cn("h-8 w-48 min-w-0 max-w-full shrink gap-1.5", className)}
        disabled={unavailable} data-tooltip={title}
        aria-label={model === undefined ? label : levels.length ? `模型与思考强度：${modelName}，${summary}` : `${label}：${modelName}`}>
        <span className="@container/choice min-w-0 flex-1">
          <span className="flex items-center justify-between gap-1.5">
            <span className="truncate">{model === undefined ? summary : modelName}</span>
            {model !== undefined && levels.length > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 @max-[5rem]/choice:hidden">
                <BrainIcon aria-hidden="true" className="size-4 @max-[8.5rem]/choice:hidden" />
                <span>{summary}</span>
              </span>
            )}
          </span>
        </span>
        <CaretDownIcon className="shrink-0" />
      </InputGroupButton>
    </PopoverTrigger>
    <PopoverContent side="top" align="end" aria-label={model === undefined ? label : "模型与思考强度设置"} className="w-80 max-w-[calc(100vw-1.5rem)] gap-4 p-4">
      {selection ? <ModelPicker priceKind={"levels" in choice ? "text" : undefined} label={label} value={model || ""} options={selection.models} onValueChange={selection.onModelChange} disabled={unavailable} placeholder={placeholder} className="h-8" />
        : model && <span className="truncate text-sm font-medium" data-tooltip={model}>{model}</span>}
      {levels.length > 1 ? <div className="grid min-w-0 gap-3">
        <EffortHeading />
        {/* Center the slider thumb on each corresponding button, accounting for the gap and thumb width. */}
        <Slider className="mx-auto" style={{ width: `calc((100% + 0.25rem) * ${(levels.length - 1) / levels.length} + 0.75rem)` }}
          aria-label="思考强度" aria-valuetext={summary} min={0} max={levels.length - 1} step={1} value={[Math.max(0, current)]} disabled={unavailable} onValueChange={([index]) => select(index)}
          onPointerDownCapture={() => { dragStart.current = value; }}
          onLostPointerCapture={() => { dragStart.current = null; }}
          onValueCommit={([index]) => announceEffort(index, dragStart.current ?? value)} />
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${levels.length}, minmax(0, 1fr))` }}>
          {levels.map((level, index) => <Button key={level} type="button" size="sm" variant={current === index ? "secondary" : "ghost"} className="h-8 min-w-0 px-0 text-xs" aria-pressed={current === index} disabled={unavailable} onClick={() => { select(index); announceEffort(index, value); }}>{effortLabel(level)}</Button>)}
        </div>
      </div> : levels.length === 1 && <p className="text-xs text-muted-foreground">思考强度 · {summary}</p>}
    </PopoverContent>
  </Popover>;
}
