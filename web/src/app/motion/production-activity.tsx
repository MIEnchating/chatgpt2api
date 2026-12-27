import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ProductionVisual } from "./production-visual";
import { CodeBlockIcon } from "@phosphor-icons/react/dist/csr/CodeBlock";
import { FilmStripIcon } from "@phosphor-icons/react/dist/csr/FilmStrip";
import { PencilLineIcon } from "@phosphor-icons/react/dist/csr/PencilLine";
import { ScanIcon } from "@phosphor-icons/react/dist/csr/Scan";
import { CloudArrowUpIcon } from "@phosphor-icons/react/dist/csr/CloudArrowUp";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { FilmReelIcon } from "@phosphor-icons/react/dist/csr/FilmReel";
import { HourglassIcon } from "@phosphor-icons/react/dist/csr/Hourglass";
import { LightbulbIcon } from "@phosphor-icons/react/dist/csr/Lightbulb";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { TimerIcon } from "@phosphor-icons/react/dist/csr/Timer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Item } from "@/components/ui/item";
import { rendererLabels, type MotionSnapshot } from "@/lib/motion";
import { useNow } from "@/lib/use-now";
import { formatElapsedClock } from "@/lib/utils";
import type { ProductionEvent, Project, ProjectFlow } from "./project";
import type { RenderSample } from "./browser-render";
import "./production-activity.css";

export function ProductionElapsed({ start }: { start: string }) {
  const now = useNow();
  const since = Date.parse(start);
  if (!Number.isFinite(since)) return null;
  return <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums" aria-live="off">
    <TimerIcon className="size-4" aria-label="本次用时" />{formatElapsedClock(Math.floor((now - since) / 1000))}
  </span>;
}

export function PlanOverview({ title, summary }: { title: string; summary?: string }) {
  return <header className="grid min-w-0 gap-2 motion-safe:animate-in motion-safe:fade-in">
    {title && <h2 className="text-xl leading-tight font-semibold tracking-tight text-balance wrap-anywhere @min-[32rem]/board:text-2xl">{title}</h2>}
    {summary && <p aria-label="主计划" className="line-clamp-3 text-sm leading-6 whitespace-pre-line wrap-anywhere group-data-[state=open]/plan:line-clamp-none">{summary}</p>}
  </header>;
}

function ShotCaption({ name, description, time, writing }: {
  name: string; description: string; time?: string; writing?: boolean;
}) {
  return <div className="motion-caption pointer-events-none grid min-w-0 grid-cols-1 text-white">
    <span className="text-xs text-white/70 tabular-nums">{time}</span>
    <h3 className="truncate font-semibold tracking-tight">{name}</h3>
    <p className="wrap-anywhere text-white/80">{description}
      {writing && <span aria-hidden className="motion-pen ml-1 inline-block h-4 w-0.5 translate-y-0.5 bg-current" />}
    </p>
  </div>;
}

export function PlanningActivity({ project, flow }: { project: Project; flow: ProjectFlow }) {
  const draft = flow.draft!;
  const [selected, setSelected] = useState<number>();
  const latest = draft.shots.length - 1;
  const index = selected !== undefined && selected < latest ? selected : latest;
  const current = draft.shots[index];
  const following = index === latest;
  const planningStep = current ? 2 : draft.direction ? 1 : 0;
  return <ScrollArea className="flex-1 [container:board/size]" contentClassName="motion-planning mx-auto flex min-h-[100cqh] w-full max-w-6xl flex-col gap-3 p-4 @min-[36rem]/board:px-6">
    {current && <PlanOverview title={draft.title} summary={draft.summary || draft.concept} />}
    <Card className="flex-auto gap-3 py-3">
      <CardHeader className="items-center">
        <CardTitle role="status" className="flex min-w-0 items-center gap-2">
          {current ? <PencilLineIcon /> : <LightbulbIcon />}<span className="truncate">{flow.status}</span>
        </CardTitle>
        <CardAction className="self-center"><ProductionElapsed start={project.updatedAt} /></CardAction>
      </CardHeader>
      <CardContent className="relative flex min-w-0 flex-auto flex-col gap-2">
        <div className="motion-stage relative min-h-40 flex-auto overflow-hidden">
          {!current && <ProductionVisual phase="planning" />}
          {!current && <div className="motion-opening absolute inset-x-[6%] bottom-[12%] grid gap-3 text-white">
            <span className="text-xs font-medium tracking-widest">{rendererLabels[project.renderer ?? "hyperframes"]} · 创意策划</span>
            <h2 className="line-clamp-2 text-balance wrap-anywhere">{draft.title || project.title || project.prompt}</h2>
          </div>}
          {current && <div className="motion-split absolute inset-0 grid items-center" data-art="writing">
            <ShotCaption key={index} name={current.chapter} description={current.description}
              time={`第 ${index + 1} 镜` + (current.start === undefined ? "" : ` · ${current.start} 秒起`)} writing={following && draft.writing} />
            <div className="motion-art relative size-full overflow-hidden">
              <ProductionVisual phase="writing" shot={index + 1} />
            </div>
          </div>}
        </div>
        <ol className="flex min-w-0 items-center justify-between gap-1 pt-1 text-xs @min-[32rem]/board:text-sm">
          {["创意大纲", "画面风格", "分镜脚本"].map((name, i) =>
            <li key={name} aria-current={planningStep === i ? "step" : undefined}
              className="flex items-center gap-1.5 text-muted-foreground">
              {planningStep > i ? <CheckIcon /> : <span className="tabular-nums">0{i + 1}</span>}{name}
            </li>)}
        </ol>
      </CardContent>
    </Card>
    {!current && <div className="motion-outline grid min-w-0 gap-3 leading-6">
      {(draft.summary || draft.concept) && <p aria-label="主计划" className="line-clamp-3 text-sm leading-6 wrap-anywhere">{draft.summary || draft.concept}</p>}
      {draft.direction && <p className="line-clamp-2 text-sm leading-6 text-muted-foreground wrap-anywhere">{draft.direction}</p>}
    </div>}
    {current && <section aria-label="分镜草稿" className="grid min-w-0 grid-cols-1 gap-2">
      <div className="flex h-7 items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium"><FilmStripIcon className="size-4" />分镜草稿</h3>
        {following && <span className="text-xs text-muted-foreground tabular-nums">已整理 {draft.shots.length - Number(draft.writing)} 镜</span>}
        {!following && <Button size="xs" variant="outline" onClick={() => setSelected(undefined)}>回到最新分镜</Button>}
      </div>
      <div className="grid grid-cols-2 gap-1 @min-[30rem]/board:grid-cols-3 @min-[40rem]/board:grid-cols-4">
        {draft.shots.map((shot, i) => <Item key={i} size="xs" data-item-surface data-current={index === i} className="min-w-0 p-0 motion-safe:animate-in motion-safe:fade-in">
          <Button variant="ghost" data-item-action aria-pressed={index === i} aria-label={`预览第 ${i+1} 镜，${shot.chapter}`}
            onClick={() => setSelected(i === latest || i === selected ? undefined : i)}
            className="min-w-0 flex-1 justify-start gap-2 px-2">
            <span className="text-xs text-muted-foreground tabular-nums">{String(i+1).padStart(2,"0")}</span>
            <span className="truncate">{shot.chapter}</span>
            {draft.writing && i === latest && <PencilLineIcon className="ml-auto shrink-0" />}
          </Button>
        </Item>)}
      </div>
    </section>}
  </ScrollArea>;
}

const icons = { authoring: CodeBlockIcon, checking: ScanIcon, reviewing: EyeIcon, repairing: PencilLineIcon,
  rendering: FilmReelIcon, muxing: PackageIcon, saving: CloudArrowUpIcon };

export function ProductionActivity({ project, flow, detail, frames, names, cuts, select, sample, event, recheck }: {
  project: Project; flow: ProjectFlow; detail?: string; frames: MotionSnapshot[];
  event?: ProductionEvent; recheck?: ProductionEvent;
  names: string[]; cuts: number[]; select: (shot: number) => void; sample?: RenderSample;
}) {
  const { visualPhase: phase, workingShot } = flow;
  const seconds = cuts[names.length];
  const { fps, size, shots, summary } = project.brief!;
  const writing = phase === "authoring";
  const repairing = phase === "repairing";
  const version = event?.version;
  const issue = event?.note;
  const state = event?.result;
  const checking = phase === "checking", reviewing = phase === "reviewing";
  const exporting = phase === "rendering" || phase === "muxing" || phase === "saving";
  const Icon = icons[phase as keyof typeof icons] ?? HourglassIcon;
  const engine = rendererLabels[project.renderer ?? "hyperframes"];
  const rendered = sample?.frame ?? 0;
  const extracted = Math.floor(frames.length / 2);
  const shot = workingShot === undefined ? undefined : workingShot + 1;
  const subject = writing ? detail || "准备动画工程"
    : checking ? `已抽取 ${extracted}/${names.length} 镜`
    : reviewing ? `已核对 ${shot ?? 0}/${names.length} 镜`
    : exporting ? `MP4 · ${seconds} 秒 · ${fps} fps`
    : detail || "定位修改位置";
  const caption = writing ? (shot ? `分镜编写 · 第 ${shot}/${names.length} 镜` : `${engine} · 共 ${names.length} 镜`)
    : phase === "rendering" ? `${rendered} / ${seconds * fps} 帧`
    : repairing ? state === "已修改" ? "正在准备复检" : "修改后重新抽帧" : workingShot !== undefined ? names[workingShot] : undefined;
  const position = exporting ? rendered / (fps * seconds) * 100
    : checking ? extracted / names.length * 100
    : reviewing ? (shot ?? 0) / names.length * 100 : undefined;
  const reduced = useReducedMotion();
  const scene = checking || reviewing || (exporting && !sample) ? "inspection"
    : exporting ? "export" : phase === "repairing" ? "repairing" : "authoring";
  const [width, height] = size.split(":").map(Number);
  const portrait = width < height;
  const columns = portrait ? Math.min(names.length, 6) : Math.ceil(Math.sqrt(names.length));
  const rows = Math.ceil(names.length / columns);
  const sheetRatio = columns * width / (rows * height);
  const focus = checking || reviewing ? workingShot : undefined;
  const reference = repairing && workingShot !== undefined && frames.length === names.length * 2
    ? frames[workingShot * 2 + 1] : undefined;
  const returning = recheck?.shot;
  const frameId = (index: number) => reduced ? undefined : `${project.taskId}-frame-${index}`;
  const zoom = { duration: reduced ? 0 : .5, ease: [.2, .8, .2, 1] as const };
  const graphic = scene === "authoring" || scene === "repairing";
  const cursor = exporting ? rendered / fps : checking ? cuts[extracted]
    : reviewing ? cuts[shot ?? 0] : workingShot === undefined ? 0
    : cuts[workingShot] + (cuts[workingShot + 1] - cuts[workingShot]) * flow.writingStep / 3;
  const percent = Math.min(100, cursor / seconds * 100);
  const clock = `${Number(cursor.toFixed(2))} / ${seconds} 秒`;
  const step = Math.ceil(seconds / 4);
  const marks = Array.from({ length: Math.floor((seconds - step * .6) / step) + 1 }, (_, i) => i * step);
  const completed = checking ? extracted : reviewing ? shot ?? 0
    : exporting ? cuts.slice(1).filter(end => end <= cursor).length
    : writing && workingShot !== undefined ? workingShot + Number(flow.writingStep === 3) : 0;
  return <div className="flex min-w-0 flex-auto flex-col gap-3">
    <Card className="flex-auto gap-3 py-3">
      <CardHeader className="items-center">
        <CardTitle role="status" className="flex min-w-0 items-center gap-2">
          <Icon className="size-5 shrink-0" /><span className="truncate">{flow.status}</span>
        </CardTitle>
        <CardAction className="self-center"><ProductionElapsed start={project.updatedAt} /></CardAction>
      </CardHeader>
      <CardContent className="relative flex min-w-0 flex-auto flex-col gap-2">
        <div className="motion-stage relative min-h-36 flex-auto overflow-hidden">
          {repairing && <div className="motion-repair absolute inset-0 grid min-w-0 items-center">
            <div className="motion-repair-copy grid min-w-0 gap-3 text-white" role="status">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-200">
                {state === "已修改" ? <CheckCircleIcon weight="fill" className="size-5 shrink-0" />
                  : <WarningCircleIcon weight="fill" className="size-5 shrink-0" />}
                <span>{version && version + " · "}{state || "工程需修正"}</span>
              </div>
              <h3 className="truncate font-semibold">{workingShot === undefined ? "修正动画工程" : `第 ${shot} 镜 · ${names[workingShot]}`}</h3>
              <p className="line-clamp-3 text-sm leading-6 wrap-anywhere text-white/80" data-tooltip={issue}>
                {issue || "正在定位需要调整的画面和代码"}
              </p>
            </div>
            <div className="motion-repair-art relative grid size-full min-h-0 place-items-center">
              {reference && workingShot !== undefined ? <motion.div layoutId={frameId(workingShot)} transition={zoom}
                className="motion-evidence absolute inset-3" data-done={state === "已修改"}>
                <img alt={`第 ${shot} 镜修改前 · ${reference.time.toFixed(2)} 秒`} src={reference.image} className="size-full object-contain" />
              </motion.div> : <ProductionVisual phase="repairing" />}
            </div>
          </div>}
          {scene === "authoring" && <div className="motion-split absolute inset-0 grid items-center" data-art="authoring">
            <ShotCaption key={workingShot ?? "setup"}
              name={workingShot === undefined ? project.brief!.title : names[workingShot]}
              description={workingShot === undefined ? summary : shots[workingShot].description}
              time={workingShot === undefined ? `${engine} · ${seconds} 秒 · ${fps} fps`
                : `镜头 ${String(shot).padStart(2, "0")}   /   ${cuts[workingShot]} – ${cuts[workingShot + 1]} 秒`} />
            <div className="motion-art relative size-full overflow-hidden">
              <ProductionVisual phase="authoring" shot={shot} step={flow.writingStep} />
            </div>
          </div>}
          {(checking || reviewing) && <div role="status" className="motion-verdict absolute inset-x-0 top-0 flex items-center justify-center gap-2 text-sm font-medium text-white">
            {(reviewing || recheck) && <CheckCircleIcon className="size-5 text-emerald-300" weight="fill" />}
            {version && version + " · "}{recheck ? (returning ? `第 ${returning} 镜已修改` : "工程已修改") + (checking ? " · 重新抽帧" : " · 全片复检")
              : reviewing ? "抽帧完成" : "抽帧中"}
          </div>}
          <AnimatePresence initial={false}>
            {scene === "inspection" && <motion.div key="inspection"
              className="motion-screen absolute inset-0 flex items-center justify-center p-3"
              initial={false} animate={{ opacity: 1 }} exit={{ opacity: 0, pointerEvents: "none" }}
              transition={{ duration: reduced ? 0 : .18 }}>
              <div className="relative grid max-w-full min-w-0 auto-rows-fr gap-1.5"
                style={{ height: `min(100%, (100cqw - 1.5rem) / ${sheetRatio})`, aspectRatio: sheetRatio, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                {names.map((name, i) => {
                  const frame = frames[2*i + 1];
                  const checked = reviewing && i === workingShot;
                  return <motion.div key={i} layoutId={frameId(i)} transition={zoom} className="relative min-h-0 min-w-0"
                    style={{ zIndex: returning === i + 1 ? 1 : undefined }}>
                    <Item size="xs" data-item-surface data-current={checked} className="size-full overflow-hidden p-0">
                    <button type="button" data-item-action className="@container/still relative grid size-full place-items-center" disabled={!flow.hasFrames}
                      aria-label={`查看关键帧，第 ${i+1} 镜，${name}`} onClick={() => select(i)}>
                      {frame ? <img alt="" src={frame.image} className="motion-still absolute inset-0 size-full object-contain" />
                        : <span className="grid size-full place-items-center bg-white/5 text-xs text-white/60 tabular-nums">
                          {String(i+1).padStart(2, "0")}
                        </span>}
                      {returning === i + 1 && <span className="motion-revisit pointer-events-none absolute inset-0" aria-label={`第 ${i + 1} 镜已修改`} />}
                      {checked && <Badge variant="secondary" className="absolute right-1 bottom-1 @max-[8rem]/still:hidden"><CheckIcon />{i+1}</Badge>}
                    </button>
                    </Item>
                  </motion.div>;
                })}
                {focus !== undefined && <motion.div className="motion-gate pointer-events-none absolute top-0 left-0 z-10" data-checking={checking} aria-hidden
                  initial={false} animate={{ x: (focus % columns) * 100 + "%", y: Math.floor(focus / columns) * 100 + "%" }}
                  style={{ width: `calc((100% + 0.375rem) / ${columns})`, height: `calc((100% + 0.375rem) / ${rows})` }}
                  transition={{ duration: reduced ? 0 : 0.24, ease: [0.2, 0.75, 0.25, 1] }} />}
              </div>
            </motion.div>}
            {scene === "export" && <motion.div key="export" className="motion-screen absolute inset-0 flex items-center justify-center"
              initial={{ opacity: 0, scale: reduced ? 1 : 0.92 }} animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: reduced ? 0 : 0.44, ease: [0.2, 0.75, 0.25, 1] }}>
              <div className="motion-projector relative h-full max-w-full" data-phase={phase}
                style={{ aspectRatio: width / height }}>
                <img className="size-full object-contain" alt={`渲染预览，第 ${rendered} 帧`} src={sample?.image} />
              </div>
            </motion.div>}
          </AnimatePresence>
        </div>
        <div className="flex min-w-0 items-baseline justify-between gap-2 text-sm leading-5 tabular-nums">
          <span className="min-w-0 flex-1 truncate text-sm font-medium" data-tooltip={subject}>{subject}</span>
          {caption && <span data-tooltip={caption} className="max-w-[55%] truncate text-right text-muted-foreground">{caption}</span>}
        </div>
        {position !== undefined && <Progress key={checking ? "checking" : reviewing ? "reviewing" : "export"}
            value={position} aria-label={checking ? "分镜抽帧进度" : reviewing ? "关键帧审阅进度" : "成片制作进度"}
            className="absolute inset-x-0 -bottom-3 motion-reduce:[&>*]:transition-none" />}
      </CardContent>
    </Card>
    <section aria-label="分镜时间线" className="motion-timeline grid min-w-0 shrink-0 grid-cols-1 gap-2">
      <div className="flex min-w-0 items-center justify-between gap-3 text-sm">
        <h3 className="flex shrink-0 items-center gap-2 font-medium"><FilmStripIcon className="size-4" />分镜时间线</h3>
        <span className="truncate text-xs text-muted-foreground tabular-nums">{writing ? `已写完 ${completed}/${names.length} 镜 · 全片 ${seconds} 秒`
          : repairing ? shot ? `修正第 ${shot} 镜 · ${cuts[shot-1]} – ${cuts[shot]} 秒` : "定位修改范围" : clock}</span>
      </div>
      <div className="motion-track relative h-14 tabular-nums">
        {[...marks, seconds].map(time => <span key={time} aria-hidden
          className="absolute top-0 text-xs text-muted-foreground"
          style={{ left: time / seconds * 100 + "%", translate: time === seconds ? "-100%" : time ? "-50%" : "0" }}>{time}s</span>)}
        <div className="motion-ruler absolute inset-x-0 top-5 h-2 text-foreground/40" style={{ backgroundSize: 100 / (seconds * 4) + "% 100%" }} />
        {names.map((name, i) => <Button key={i} variant="ghost" tabIndex={-1} aria-label={`定位分镜，${name}`}
          onClick={() => select(i)} className="absolute bottom-0 h-6 overflow-hidden p-0"
          style={{ left: cuts[i] / seconds * 100 + "%", width: (cuts[i+1] - cuts[i]) / seconds * 100 + "%" }}>
          <span aria-hidden className="absolute inset-x-px inset-y-0.5 rounded-sm"
            style={{ background: `linear-gradient(105deg, hsl(${259 - 85 * cuts[i] / seconds} 78% 67%), hsl(${259 - 85 * cuts[i+1] / seconds} 78% 67%))` }} />
        </Button>)}
        {repairing && workingShot !== undefined && <span aria-hidden className="pointer-events-none absolute bottom-0 h-6 border-y-2 border-amber-300"
          style={{ left: cuts[workingShot] / seconds * 100 + "%", width: (cuts[workingShot+1] - cuts[workingShot]) / seconds * 100 + "%" }} />}
        {!repairing && <motion.div role="progressbar" aria-label="当前阶段的时间线位置" aria-valuenow={Math.round(percent)}
          aria-valuetext={writing ? [caption, subject].filter(Boolean).join(" · ") : clock}
          className="pointer-events-none absolute inset-x-0 top-5 bottom-0 bg-background/65"
          key={phase} initial={false} animate={{ left: percent + "%" }}
          transition={{ duration: reduced || exporting ? 0 : 0.44, ease: "easeOut" }}>
          <span className="motion-cursor absolute inset-y-0 left-0 w-0.5 -translate-x-1/2 bg-foreground" />
        </motion.div>}
      </div>
      <div className="motion-shots grid grid-cols-2 gap-1 @min-[30rem]/board:grid-cols-3 @min-[40rem]/board:grid-cols-4">
        {names.map((name, i) => {
          const current = i === workingShot;
          return <Item key={i} size="xs" data-item-surface data-current={current} className="min-w-0 p-0">
            <Button variant="ghost" data-item-action aria-current={current ? "step" : undefined}
              onClick={() => select(i)}
              aria-label={`查看第 ${i+1} 镜，${name}，${cuts[i]} 至 ${cuts[i+1]} 秒`}
              className="grid h-12 min-w-0 flex-1 grid-cols-[auto_1fr] gap-2 px-2 text-left tabular-nums">
              {exporting && flow.hasFrames ? <img src={frames[i*2+1].image} className="h-8 w-10 object-contain" alt="" />
                : <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  {repairing && current && <PencilLineIcon aria-label="修正中" />}{i < completed && <CheckIcon aria-label="已完成" />}{String(i+1).padStart(2, "0")}
                </span>}
              <span className="grid min-w-0 gap-0.5">
                <span className="truncate">{name}</span>
                <span className="motion-range truncate text-xs text-muted-foreground">{cuts[i]} – {cuts[i+1]}s</span>
              </span>
            </Button>
          </Item>;
        })}
      </div>
      {!graphic && <p className="line-clamp-2 min-h-10 text-sm leading-5 wrap-anywhere text-muted-foreground">
        {workingShot === undefined ? summary : shots[workingShot].description}
      </p>}
    </section>
  </div>;
}
