import { ErrorAlert } from "@/components/error-alert";
import { useId, useState } from "react";
import { nanoid } from "nanoid";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { CrosshairIcon as Target } from "@phosphor-icons/react/dist/csr/Crosshair";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TooltipHint } from "@/components/ui/tooltip";
import type { CanvasAgentGoal } from "./agent/canvas-agent-types";

const statusLabel = { active: "进行中", paused: "已暂停", blocked: "受阻", complete: "已验收" };

export function CanvasAgentGoalControl({ goal, busy, canAutoContinue, onSave, onContinue }: {
  goal?: CanvasAgentGoal;
  busy: boolean;
  canAutoContinue: boolean;
  onSave: (value: CanvasAgentGoal | undefined) => Promise<void>;
  onContinue: (goal: CanvasAgentGoal, rounds?: number) => boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<CanvasAgentGoal>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [rounds, setRounds] = useState(0);
  const canContinue = goal?.status === "active" && JSON.stringify(goal) === JSON.stringify(draft);
  const done = draft?.criteria.filter(item => item.done).length ?? 0;
  const canSave = draft && draft.objective.trim() && draft.criteria.length > 0 && draft.criteria.every(item => item.text.trim())
    && (draft.status !== "complete" || done === draft.criteria.length)
    && (draft.status !== "blocked" || draft.blocker?.trim());
  const progress = goal ? `${statusLabel[goal.status]} · ${goal.criteria.filter(item => item.done).length}/${goal.criteria.length}` : "";

  function edit() {
    setError("");
    setRounds(0);
    setDraft(goal ? structuredClone(goal) : { objective: "", status: "active", criteria: [{ id: nanoid(), text: "", done: false }] });
  }

  async function save(value?: CanvasAgentGoal) {
    if (busy || saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave(value ? {
        objective: value.objective.trim(),
        status: value.status,
        criteria: value.criteria.map(item => ({ ...item, text: item.text.trim() })),
        ...(value.status === "blocked" ? { blocker: value.blocker?.trim() } : {}),
      } : undefined);
      setDraft(undefined);
    } catch (error) {
      setError(error instanceof Error ? error.message : "目标保存失败");
    } finally {
      setSaving(false);
    }
  }

  return <>
    <TooltipHint content={goal ? `创作目标 · ${progress}` : "创作目标"}>
      <Button type="button" size="icon" variant={goal ? "secondary" : "ghost"} aria-label="创作目标" aria-haspopup="dialog" onClick={edit}><Target /></Button>
    </TooltipHint>
    {draft ? <Dialog open onOpenChange={open => { if (!open && !saving) setDraft(undefined); }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>创作目标</DialogTitle>
          <DialogDescription>为当前对话记录目标，并逐项确认验收条件。</DialogDescription>
        </DialogHeader>
        <ScrollArea className="min-h-0 flex-1" contentClassName="grid gap-5 py-1">
          <Field>
            <FieldLabel htmlFor={`${id}-objective`}>目标描述</FieldLabel>
            <Textarea id={`${id}-objective`} placeholder="描述你希望完成的创作结果" rows={3} className="min-h-24 max-h-40 resize-none" value={draft.objective} maxLength={500} disabled={busy || saving} onChange={event => setDraft({ ...draft, objective: event.target.value })} />
          </Field>
          <Field orientation="horizontal" className="justify-between">
            <FieldLabel htmlFor={`${id}-status`}>状态</FieldLabel>
            <Select value={draft.status} disabled={busy || saving} onValueChange={(status: CanvasAgentGoal["status"]) => setDraft({ ...draft, status })}>
              <SelectTrigger id={`${id}-status`} className="w-36 shrink-0"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(statusLabel).map(([value, label]) => <SelectItem key={value} value={value} disabled={value === "complete" && (!done || done !== draft.criteria.length)}>{label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {draft.status === "blocked" ? <Field>
            <FieldLabel htmlFor={`${id}-blocker`}>阻塞原因</FieldLabel>
            <Textarea id={`${id}-blocker`} placeholder="说明当前遇到的问题" rows={2} className="max-h-32 resize-none" value={draft.blocker || ""} maxLength={500} disabled={busy || saving} onChange={event => setDraft({ ...draft, blocker: event.target.value })} />
          </Field> : null}
          <Field>
            <div className="flex items-center justify-between gap-2"><FieldLabel>验收清单</FieldLabel><span className="text-xs tabular-nums text-muted-foreground">{done}/{draft.criteria.length} 已验收</span></div>
            <Progress value={draft.criteria.length ? done / draft.criteria.length * 100 : 0} aria-label="验收进度" className="h-1.5" />
            <div className="grid gap-2">
            {draft.criteria.map((item, index) => <InputGroup key={item.id} className="items-start">
              <InputGroupAddon className="shrink-0 pt-2.5">
              <Checkbox aria-label={`验收第 ${index + 1} 项`} checked={item.done} disabled={busy || saving} onCheckedChange={checked => setDraft({
                ...draft,
                status: draft.status === "complete" && checked !== true ? "active" : draft.status,
                criteria: draft.criteria.map(criterion => criterion.id === item.id ? { ...criterion, done: checked === true } : criterion),
              })} />
              </InputGroupAddon>
              <InputGroupTextarea aria-label={`验收条件 ${index + 1}`} placeholder={`验收条件 ${index + 1}`} rows={1} className="min-h-9 min-w-0 max-h-28" value={item.text} maxLength={200} disabled={busy || saving} onChange={event => setDraft({
                ...draft,
                status: draft.status === "complete" ? "active" : draft.status,
                criteria: draft.criteria.map(criterion => criterion.id === item.id ? { ...criterion, text: event.target.value, done: false } : criterion),
              })} />
              <InputGroupAddon align="inline-end"><InputGroupButton type="button" size="icon-xs" aria-label={`移除第 ${index + 1} 项`} disabled={busy || saving || draft.criteria.length === 1} onClick={() => setDraft({ ...draft, criteria: draft.criteria.filter(criterion => criterion.id !== item.id) })}><X /></InputGroupButton></InputGroupAddon>
            </InputGroup>)}
            </div>
            <Button type="button" size="sm" variant="outline" className="justify-self-start" disabled={busy || saving || draft.criteria.length >= 12} onClick={() => setDraft({
              ...draft,
              status: draft.status === "complete" ? "active" : draft.status,
              criteria: [...draft.criteria, { id: nanoid(), text: "", done: false }],
            })}><Plus />添加验收条件</Button>
          </Field>
          {canContinue && canAutoContinue ? <Field>
            <FieldLabel htmlFor={`${id}-rounds`}>本次自动续跑</FieldLabel>
            <Select value={String(rounds)} disabled={busy || saving} onValueChange={value => setRounds(Number(value))}>
              <SelectTrigger id={`${id}-rounds`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="0">关闭</SelectItem>
                {[1, 2, 3].map(count => <SelectItem key={count} value={String(count)}>最多续跑 {count} 轮</SelectItem>)}
              </SelectContent>
            </Select>
          </Field> : null}
          {error ? <ErrorAlert role="alert">{error}</ErrorAlert> : null}
        </ScrollArea>
        <DialogFooter className="flex-row flex-wrap items-center">
          {goal ? <Button type="button" variant="ghost" className="mr-auto" disabled={busy || saving} onClick={() => { void save(); }}>清除目标</Button> : null}
          <div className="flex min-w-0 flex-1 flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={() => setDraft(undefined)}>取消</Button>
          {canContinue ? <Button type="button" variant="outline" disabled={busy || saving} onClick={() => {
            if (onContinue(goal, canAutoContinue ? rounds : 0)) setDraft(undefined);
          }}>{canAutoContinue && rounds > 0 ? "开始自动续跑" : "继续目标"}</Button> : null}
          <Button type="button" disabled={busy || saving || !canSave} onClick={() => void save(draft)}>{saving ? "正在保存" : "保存目标"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog> : null}
  </>;
}
