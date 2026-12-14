import { useEffect, useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { Button } from "@/components/ui/button";
import { InputGroupButton } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { CanvasAgentModelPicker } from "./canvas-agent-model-picker";
import { canvasAgentModelSettings, reasoningEffortLabels, type CanvasReasoningEffort } from "./agent/canvas-agent-model-settings";
import { automaticEffortLabel, modelEffortLevels, type ModelReasoningEfforts } from "@/lib/reasoning-effort";
import type { CanvasAgentConfig } from "./agent/canvas-agent-types";

export function CanvasAgentReasoningPicker({ config, canvasEfforts, preference, model, models, disabled, onChange, onModelChange }: {
  config: CanvasAgentConfig;
  canvasEfforts: ModelReasoningEfforts;
  preference: CanvasReasoningEffort;
  model: string;
  models: { value: string; label: string }[];
  disabled: boolean;
  onChange: (patch: Partial<CanvasAgentConfig>) => void;
  onModelChange: (model: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const settings = canvasAgentModelSettings(config, model, canvasEfforts);
  const efforts: CanvasReasoningEffort[] = ["auto", ...modelEffortLevels(canvasEfforts, model)];
  const label = settings.reasoningEffort === "auto" ? automaticEffortLabel(efforts, preference) : reasoningEffortLabels[settings.reasoningEffort];
  useEffect(() => { setOpen(false); }, [model, disabled]);
  function setEffort(effort: CanvasReasoningEffort) {
    if (disabled || !efforts.includes(effort)) return;
    onChange({ modelSettings: { ...config.modelSettings, [model]: { ...settings, reasoningEffort: effort } } });
  }
  return <Popover open={open && !disabled} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <InputGroupButton type="button" variant="outline" size="sm" className="h-7 w-full min-w-0 justify-start gap-1 @max-[24rem]/agent:px-1" disabled={disabled || !models.length} title={`${model || "未选择"} · ${label}`} aria-label={`模型与思考强度：${model || "未选择"}，${label}`}>
        <span className="min-w-0 truncate">{models.find(item => item.value === model)?.label || "选择模型"}</span><span className="shrink-0 text-center @max-[22rem]/agent:hidden">{label}</span><CaretDownIcon className="shrink-0" />
      </InputGroupButton>
    </PopoverTrigger>
    <PopoverContent side="top" align="end" aria-label="模型与思考强度设置" className="w-72 max-w-[calc(100vw-2rem)]">
      <div className="grid gap-2">
        <CanvasAgentModelPicker className="h-7 w-full min-w-0" model={model} models={models} codex={false} disabled={disabled} onChange={onModelChange} />
        <span className="text-xs font-medium">思考等级 · {label}</span>
        {efforts.length > 1 ? <div className="grid gap-3">
          <Slider className="mx-2 w-[calc(100%-1rem)]" aria-label="思考强度" aria-valuetext={label} min={0} max={efforts.length - 1} step={1} value={[Math.max(0, efforts.indexOf(settings.reasoningEffort))]} disabled={disabled} onValueChange={([value]) => setEffort(efforts[value])} />
          <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${efforts.length}, minmax(0, 1fr))` }}>{efforts.map(effort => <Button key={effort} type="button" size="sm" variant={settings.reasoningEffort === effort ? "secondary" : "ghost"} className="h-7 px-1 text-xs" aria-pressed={settings.reasoningEffort === effort} disabled={disabled} onClick={() => setEffort(effort)}>{reasoningEffortLabels[effort]}</Button>)}</div>
        </div> : <p className="text-xs text-muted-foreground">使用模型默认思考强度</p>}
      </div>
    </PopoverContent>
  </Popover>;
}
