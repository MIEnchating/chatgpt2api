import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Choice } from "./choice";
import { motionDimensions, ratios, resolutions, validMotionBrief, type MotionBrief } from "@/lib/motion";

export function BriefDialog({ draft, onChange, close, save }: {
  draft: MotionBrief; onChange: (brief: MotionBrief) => void; close: () => void; save: () => void;
}) {
  const valid = validMotionBrief(draft);
  const { width, height, maxSeconds } = motionDimensions({ ...draft, options: { fps: draft.fps } });
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>调整分镜</DialogTitle>
        <DialogDescription>{width} × {height} · {draft.seconds} 秒 · {draft.shots.length} 镜 · MP4</DialogDescription>
      </DialogHeader>
      <ScrollArea className="-mx-6 min-h-0 flex-1" contentClassName="grid gap-5 px-6">
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
          <Choice label="画幅" options={Object.fromEntries(ratios.map(r => [r, r]))} value={draft.size} change={size => onChange({ ...draft, size })} />
          <Choice label="分辨率" options={Object.fromEntries(Object.keys(resolutions).map(r => [r, r]))} value={draft.resolution} change={resolution => onChange({ ...draft, resolution })} />
          <Choice label="帧率" options={{ "24": "24 fps", "30": "30 fps", "60": "60 fps" }} value={String(draft.fps)} change={v => onChange({ ...draft, fps: Number(v) })} />
          <Field><FieldLabel htmlFor="brief-seconds">时长（秒）</FieldLabel>
            <Input type="number" id="brief-seconds" min={3} max={maxSeconds} value={draft.seconds || ""} onChange={e => onChange({ ...draft, seconds: Number(e.target.value) })} />
          </Field>
        </div>
        <Field><FieldLabel htmlFor="brief-direction">美术与声音设计</FieldLabel>
          <Textarea id="brief-direction" className="max-h-48" maxLength={2000} value={draft.direction} onChange={e => onChange({ ...draft, direction: e.target.value })} />
        </Field>
        <Field orientation="horizontal"><FieldLabel htmlFor="brief-audio">制作音轨</FieldLabel>
          <Switch id="brief-audio" checked={draft.audio} onCheckedChange={audio => onChange({ ...draft, audio })} />
        </Field>
        {draft.shots.map((shot, i) => {
          const update = (patch: Partial<typeof shot>) => onChange({ ...draft, shots: draft.shots.map((s, j) => i === j ? { ...s, ...patch } : s) });
          return <section className="grid gap-3 border-t pt-4" key={i}>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
              <Field><FieldLabel htmlFor={"brief-shot-" + i}>第 {i+1} 镜</FieldLabel>
                <Input id={"brief-shot-" + i} value={shot.chapter} maxLength={48} onChange={e => update({ chapter: e.target.value })} />
              </Field>
              <Field><FieldLabel htmlFor={"brief-start-" + i}>起点（秒）</FieldLabel>
                <Input id={"brief-start-" + i} type="number" step="0.1" min={0} max={draft.seconds-0.1} disabled={!i} value={shot.start} onChange={e => update({ start: Number(e.target.value) })} />
              </Field>
            </div>
            <Textarea aria-label={`第 ${i+1} 镜说明`} maxLength={600} value={shot.description} onChange={e => update({ description: e.target.value })} />
          </section>;
        })}
      </ScrollArea>
      {!valid && <p role="alert" className="text-sm">{draft.seconds > maxSeconds || draft.seconds < 3 || !Number.isInteger(draft.seconds)
        ? `当前规格支持 3 至 ${maxSeconds} 秒，请填写整数或调低分辨率、帧率。`
        : "请补全分镜和美术设计，并按时间顺序排列，每镜至少 0.1 秒。"}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={close}>取消</Button>
        <Button onClick={save} disabled={!valid}>保存计划</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
