import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fonts, frames, motionDimensions, motionTitleLimit, musicStyles, ratios, resolutions, shapes, styles, transitions, usesMotionCamera, usesMotionCues, validMotionScene, type MotionPlan, type MotionOptions, type MotionScene } from "@/lib/motion";
import { storyboardFrames } from "./project";
import { Frame } from "./motion-frame";
import { motionCamera } from "../../../../motion/kinetic.js";

function Choice<T extends string>({ label, options, value, change }: {
  label: string; options: Partial<Record<T, string>>; value: T; change: (value: T) => void;
}) {
  return <Field>
    <FieldLabel>{label}</FieldLabel>
    <Select value={value} onValueChange={v => change(v as T)}>
      <SelectTrigger aria-label={label} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>{Object.keys(options).map(id => <SelectItem key={id} value={id}>{options[id as T]}</SelectItem>)}</SelectContent>
    </Select>
  </Field>;
}

function Range({ label, value, min, max, change }: {
  label: string; value: number; min: number; max: number; change: (value: number) => void;
}) {
  return <Field>
    <FieldLabel>{label} · {value}</FieldLabel>
    <Slider aria-label={label} min={min} max={max} step={1} value={[value]} onValueChange={([v]) => change(v)} />
  </Field>;
}

function CameraControls({ scene, change }: { scene: MotionScene; change: (camera: number[]) => void }) {
  const [yaw, pitch, zoom] = motionCamera(scene);
  return <>
    <Range label="水平角度 °" min={-90} max={90} value={yaw} change={value => change([value, pitch, zoom])} />
    <Range label="俯仰角度 °" min={-75} max={75} value={pitch} change={value => change([yaw, value, zoom])} />
    <Range label="镜头缩放 %" min={40} max={200} value={Math.round(zoom * 100)} change={value => change([yaw, pitch, value / 100])} />
  </>;
}

function motionPlanProblem(plan: MotionPlan) {
  const { maxSeconds } = motionDimensions(plan);
  if (plan.seconds > maxSeconds) return `当前画质最长支持 ${maxSeconds} 秒`;
  if (!plan.options.scenes.every(validMotionScene)) return "请检查分镜，排印和体素文字需要标题";
  return "";
}

export function MotionPlanDialog({ open, setOpen, draft, onChange, onSave }: {
  open: boolean;
  setOpen: (open: boolean) => void;
  draft: MotionPlan;
  onChange: (plan: MotionPlan) => void;
  onSave: () => void;
}) {
  const [selected, setSelected] = useState("0");
  const opts = draft.options;
  const problem = motionPlanProblem(draft);
  const { width, height } = motionDimensions(draft);
  const scenes = opts.scenes;
  const { cuts, stills } = storyboardFrames(draft);
  const update = (next: Partial<MotionOptions>) => onChange({ ...draft, options: { ...opts, ...next } });
  const edit = (i: number, scene: Partial<MotionScene>) => update({ scenes: scenes.map((s, j) => i === j ? { ...s, ...scene } : s) });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>调整分镜</DialogTitle>
          <DialogDescription>{width} × {height} · {opts.fps} fps · {draft.seconds} 秒 · MP4</DialogDescription>
        </DialogHeader>
        <ScrollArea data-slot="dialog-body" className="min-h-0 flex-1" contentClassName="grid gap-6 px-1 pb-2">
          <div className="grid gap-2">
            <Frame plan={draft} time={stills[Number(selected)]} />
            <Choice label="静态分镜" value={selected} change={setSelected}
              options={Object.fromEntries(scenes.map((scene, i) => [String(i), `第 ${i + 1} 镜 ${scene.chapter || scene.title}`]))} />
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Choice label="画幅" value={draft.size} options={Object.fromEntries(ratios.map(r => [r, r]))} change={size => onChange({ ...draft, size })} />
            <Choice label="画质" value={draft.resolution} options={Object.fromEntries(Object.keys(resolutions).map(r => [r, r]))} change={resolution => onChange({ ...draft, resolution })} />
            <Choice label="帧率" value={String(opts.fps)} options={{ "24": "24 fps", "30": "30 fps", "60": "60 fps" }} change={v => update({ fps: Number(v) })} />
            <Choice label="画面风格" value={opts.style} options={styles} change={style => update({ style })} />
            <Choice label="转场" value={opts.transition} options={transitions} change={transition => update({ transition })} />
            <Choice label="字体" value={opts.font} options={fonts} change={font => update({ font })} />
            <Field><FieldLabel>片名角标</FieldLabel><Input aria-label="片名角标" placeholder="留空隐藏时间码" maxLength={24}
              value={opts.imprint ?? ""} onChange={e => update({ imprint: e.target.value })} /></Field>
            <Range label="时长（秒）" min={Math.max(3, scenes.length)} max={60} value={draft.seconds} change={seconds => onChange({ ...draft, seconds })} />
            <Field orientation="horizontal">
              <FieldLabel htmlFor="motion-audio">合成配乐</FieldLabel>
              <Switch id="motion-audio" checked={draft.audio} onCheckedChange={audio => onChange({ ...draft, audio })} />
            </Field>
            {draft.audio && <>
              <Choice label="配乐风格" value={opts.music} options={musicStyles} change={music => update({ music })} />
              <Range label="节拍 BPM" min={60} max={180} value={opts.bpm} change={bpm => update({ bpm })} />
              <Range label="音量 %" min={0} max={100} value={opts.volume} change={volume => update({ volume })} />
            </>}
          </div>
          <h3 className="text-sm font-medium">分镜 · {opts.count} 镜</h3>
          {scenes.map((scene, i) => (
            <div key={i} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field><FieldLabel>第 {i + 1} 镜 · {(cuts[i+1]-cuts[i]).toFixed(1)} 秒</FieldLabel><Input aria-label={`标题 ${i + 1}`} value={scene.title} placeholder="标题可留空" maxLength={motionTitleLimit} onChange={e => edit(i, { title: e.target.value })} /></Field>
              <Field className="col-span-2"><FieldLabel>文案</FieldLabel><Input aria-label={`文案 ${i + 1}`} placeholder="文案可留空" maxLength={28} value={scene.caption} onChange={e => edit(i, { caption: e.target.value })} /></Field>
              <div className="flex min-w-0 items-end gap-1">
                <Choice label="图形" value={scene.shape} options={scene.layers?.length ? { ...shapes, vector: "自绘图层", voxelArt: "体素剪影" } : shapes}
                  change={shape => edit(i, { shape, camera: usesMotionCamera(shape) ? scene.camera : undefined,
                    weave: shape === "silk" ? scene.weave : undefined, cues: usesMotionCues(shape) ? scene.cues : undefined })} />
                <Input type="color" className="w-10 shrink-0 p-1" aria-label={`强调色 ${i + 1}`} value={scene.color} onChange={e => edit(i, { color: e.target.value })} />
              </div>
              <Choice label="构图" value={scene.frame ?? (scene.title ? "split" : "wide")} options={frames} change={frame => edit(i, { frame })} />
              <Range label="时长权重" min={1} max={8} value={scene.weight ?? 1} change={weight => edit(i, { weight })} />
              {usesMotionCamera(scene.shape) && <CameraControls scene={scene} change={camera => edit(i, { camera })} />}
              {scene.shape === "silk" && <>
                <Range label="花瓣数" min={1} max={12} value={scene.weave?.[0] ?? 5}
                  change={n => edit(i, { weave: [n, scene.weave?.[1] ?? 2, scene.weave?.[2] ?? 76] })} />
                <Range label="扭转圈数" min={-6} max={6} value={scene.weave?.[1] ?? 2}
                  change={n => edit(i, { weave: [scene.weave?.[0] ?? 5, n, scene.weave?.[2] ?? 76] })} />
                <Range label="展开幅度" min={0} max={100} value={scene.weave?.[2] ?? 76}
                  change={n => edit(i, { weave: [scene.weave?.[0] ?? 5, scene.weave?.[1] ?? 2, n] })} />
              </>}
            </div>
          ))}
        </ScrollArea>
        <div className="flex items-center justify-end gap-3">
          {problem && <span role="alert" className="text-sm text-destructive">{problem}</span>}
          <Button disabled={!!problem} onClick={onSave}>保存修改</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
