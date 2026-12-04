import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS, contextTokenBudget } from "./agent/canvas-agent-memory";

export function CanvasAgentContextBudget({ value, disabled, autoCompact = true, onAutoCompactChange, onChange }: {
  value: number;
  autoCompact?: boolean;
  onAutoCompactChange?: (enabled: boolean) => void;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [limit] = useState(Math.max(value, DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS));
  const [saved, setSaved] = useState(value);
  if (saved !== value) {
    setSaved(value);
    setDraft(String(value));
  }
  const number = Number(draft);
  const valid = draft.trim() !== "" && Number.isSafeInteger(number) && number >= 2 && number <= limit;
  return <Field className="gap-2 border-t pt-3">
    <FieldLabel htmlFor="canvas-agent-context-budget">上下文预算（Token）</FieldLabel>
    <Input id="canvas-agent-context-budget" type="number" min={2} max={limit} step={1}
      value={draft} disabled={disabled} aria-invalid={!valid}
      onChange={event => setDraft(event.target.value)} />
    <div className="flex flex-wrap gap-1">
      {[32000, 64000, 128000, 256000].filter(size => size <= limit).map(size => <Button
        key={size} type="button" size="sm" variant="outline" disabled={disabled}
        onClick={() => { setDraft(String(size)); onChange(size); }}
      >{size / 1000}k</Button>)}
    </div>
    <div className="flex items-center justify-between gap-3">
      <FieldLabel htmlFor="canvas-agent-auto-compact">自动整理上下文</FieldLabel>
      <Switch id="canvas-agent-auto-compact" checked={autoCompact} disabled={disabled} onCheckedChange={onAutoCompactChange} />
    </div>
    <p className="text-xs text-muted-foreground">应用侧预算，不代表模型实际窗口。{autoCompact ? "达到预算的 80% 时自动整理历史。" : "自动整理已关闭，接近预算时请手动整理。"}</p>
    {valid && autoCompact
      ? <p className="text-xs text-muted-foreground">整理阈值：{contextTokenBudget(number).toLocaleString()} Token</p>
      : !valid ? <p role="alert" className="text-xs text-destructive">请输入 2–{limit.toLocaleString()} 之间的整数。</p> : null}
    <div className="flex gap-2">
      <Button type="button" size="sm" disabled={disabled || !valid || number === value}
        onClick={() => onChange(number)}>保存预算</Button>
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => {
        setDraft(String(DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS));
        onChange(DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS);
      }}>恢复默认</Button>
    </div>
  </Field>;
}
