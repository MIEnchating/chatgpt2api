import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { validMotionBrief, type MotionBrief } from "@/lib/motion";

export function BriefDialog({ draft, onChange, close, save }: {
  draft: MotionBrief; onChange: (brief: MotionBrief) => void; close: () => void; save: () => void;
}) {
  const valid = validMotionBrief(draft);
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>调整分镜</DialogTitle>
        <DialogDescription>修改创意和时间后保存，确认计划才会制作。</DialogDescription>
      </DialogHeader>
      <ScrollArea className="-mx-6 min-h-0 flex-1" contentClassName="grid gap-5 px-6">
        <Field><FieldLabel>美术与声音设计</FieldLabel>
          <Textarea maxLength={2000} value={draft.direction} onChange={e => onChange({ ...draft, direction: e.target.value })} />
        </Field>
        <Field orientation="horizontal"><FieldLabel htmlFor="brief-audio">制作音轨</FieldLabel>
          <Switch id="brief-audio" checked={draft.audio} onCheckedChange={audio => onChange({ ...draft, audio })} />
        </Field>
        {draft.shots.map((shot, i) => {
          const update = (patch: Partial<typeof shot>) => onChange({ ...draft, shots: draft.shots.map((s, j) => i === j ? { ...s, ...patch } : s) });
          return <section className="grid gap-3" key={i}>
            <div className="flex items-center gap-3">
              <Field><FieldLabel>第 {i+1} 镜</FieldLabel>
                <Input value={shot.chapter} maxLength={48} onChange={e => update({ chapter: e.target.value })} />
              </Field>
              <Field className="w-28"><FieldLabel>起点（秒）</FieldLabel>
                <Input type="number" step="0.1" min={0} max={draft.seconds-0.1} disabled={!i} value={shot.start} onChange={e => update({ start: Number(e.target.value) })} />
              </Field>
            </div>
            <Textarea aria-label={`第 ${i+1} 镜说明`} maxLength={600} value={shot.description} onChange={e => update({ description: e.target.value })} />
          </section>;
        })}
      </ScrollArea>
      {!valid && <p role="alert">请补全分镜，并按时间顺序排列，每镜至少 0.1 秒。</p>}
      <DialogFooter>
        <Button variant="outline" onClick={close}>取消</Button>
        <Button onClick={save} disabled={!valid}>保存计划</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
