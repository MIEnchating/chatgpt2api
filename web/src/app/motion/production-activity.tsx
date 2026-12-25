import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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
import type { Project, ProjectFlow } from "./project";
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
  return <div className="motion-caption pointer-events-none absolute grid min-w-0 grid-cols-1 text-white">
    <span className="text-xs text-white/70 tabular-nums">{time}</span>
    <h3 className="truncate font-semibold tracking-tight">{name}</h3>
    <p className="wrap-anywhere text-white/80">{description}
      {writing && <span aria-hidden className="motion-pen ml-1 inline-block h-4 w-0.5 translate-y-0.5 bg-current" />}
    </p>
  </div>;
}

export function PlanningActivity({ project, flow }: { project: Project; flow: ProjectFlow }) {
  const draft = flow.draft!;
  const current = draft.shots.at(-1);
  return <ScrollArea className="@container/board flex-1" contentClassName="mx-auto grid w-full max-w-4xl grid-cols-1 gap-4 p-4 @min-[36rem]/board:p-6">
    {(draft.title || draft.summary || draft.concept) && <PlanOverview title={draft.title} summary={draft.summary || draft.concept} />}
    <Card>
      <CardHeader>
        <CardTitle role="status" className="flex items-center gap-2">
          {current ? <PencilLineIcon /> : <LightbulbIcon />}{flow.status}
        </CardTitle>
        <CardAction><ProductionElapsed start={project.updatedAt} /></CardAction>
      </CardHeader>
      <CardContent>
        <div className="motion-stage relative overflow-hidden">
          <ProductionVisual phase={current ? "writing" : "planning"} shot={current && draft.shots.length} />
          {current && <ShotCaption key={draft.shots.length} name={current.chapter} description={current.description}
            time={current.start === undefined ? undefined : `${current.start} 秒起`} writing={draft.writing} />}
        </div>
      </CardContent>
      <CardContent className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate text-sm">{project.model}</span>
        <Badge variant="secondary">{rendererLabels[project.renderer ?? "hyperframes"]}</Badge>
      </CardContent>
    </Card>
    {!current && draft.direction && <div className="grid gap-2 px-2">
      <p className="line-clamp-2 text-sm text-muted-foreground wrap-anywhere">{draft.direction}</p>
    </div>}
    {current && <section aria-label="分镜草稿" className="grid min-w-0 grid-cols-1 gap-2">
      {draft.shots.slice(0,-1).map((shot, i) => <Item key={i} variant="muted" className="flex-nowrap motion-safe:animate-in motion-safe:slide-in-from-top-2">
        <Badge variant="outline">{String(i+1).padStart(2,"0")}</Badge>
        <span className="max-w-1/3 shrink-0 truncate font-medium">{shot.chapter}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{shot.description}</span>
        {shot.start !== undefined && <span className="text-xs tabular-nums">{shot.start}s</span>}
      </Item>)}
    </section>}
  </ScrollArea>;
}

const icons = { authoring: CodeBlockIcon, checking: ScanIcon, reviewing: EyeIcon, repairing: PencilLineIcon,
  rendering: FilmReelIcon, muxing: PackageIcon, saving: CloudArrowUpIcon };

export function ProductionActivity({ project, flow, detail, frames, names, cuts, select, sample }: {
  project: Project; flow: ProjectFlow; detail?: string; frames: MotionSnapshot[];
  names: string[]; cuts: number[]; select: (shot: number) => void; sample?: RenderSample;
}) {
  const { visualPhase: phase, workingShot } = flow;
  const seconds = cuts[names.length];
  const { fps, size, shots, summary } = project.brief!;
  const [peek, setPeek] = useState<number>();
  const checking = phase === "checking", reviewing = phase === "reviewing";
  const exporting = phase === "rendering" || phase === "muxing" || phase === "saving";
  const Icon = icons[phase as keyof typeof icons] ?? HourglassIcon;
  const engine = rendererLabels[project.renderer ?? "hyperframes"];
  const subject = workingShot !== undefined ? `${reviewing ? "已核对" : ""}第 ${workingShot + 1}/${names.length} 镜 · ${names[workingShot]}`
    : exporting ? `MP4 · ${seconds} 秒 · ${fps} fps`
    : reviewing ? "全片对照"
    : checking ? "检查画面与转场"
    : engine + " · " + project.model;
  const rendered = sample?.frame ?? 0;
  const caption = checking ? [detail, `已抽取 ${frames.length / 2}/${names.length} 镜`].filter(Boolean).join(" · ")
    : phase === "rendering" ? `${rendered} / ${seconds * fps} 帧`
    : reviewing ? `${frames.length} 张关键帧` : detail;
  const position = exporting ? rendered / (fps * seconds) * 100
    : checking ? frames.length / (2 * names.length) * 100
    : reviewing && workingShot !== undefined ? (workingShot + 1) / names.length * 100 : undefined;
  const reduced = useReducedMotion();
  const scene = checking || reviewing || (exporting && !sample) ? "inspection"
    : exporting ? "export" : phase === "repairing" ? "repairing" : "authoring";
  const [width, height] = size.split(":").map(Number);
  const portrait = width < height;
  const columns = portrait ? Math.min(names.length, 6) : Math.ceil(Math.sqrt(names.length));
  const rows = Math.ceil(names.length / columns);
  const sheetRatio = columns * width / (rows * height);
  const focus = checking || reviewing ? workingShot : undefined;
  const graphic = scene === "authoring" || scene === "repairing";
  const cursor = exporting ? rendered / fps : workingShot === undefined ? undefined : cuts[workingShot];
  const contextShot = peek ?? (!graphic ? workingShot : undefined);
  const clipActions = (i: number) => ({
    onPointerEnter: () => setPeek(i), onPointerLeave: () => setPeek(undefined),
    onFocus: () => setPeek(i), onBlur: () => setPeek(undefined),
    onClick: () => select(i),
  });
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <Card>
      <CardHeader className="items-center">
        <CardTitle role="status" className="flex min-w-0 items-center gap-2">
          <Icon className="size-5 shrink-0" /><span className="truncate">{flow.status}</span>
        </CardTitle>
        <CardAction className="self-center"><ProductionElapsed start={project.updatedAt} /></CardAction>
      </CardHeader>
      <CardContent className="grid min-w-0 gap-3">
        <div className="motion-stage relative overflow-hidden">
          <ProductionVisual phase={scene} shot={graphic && workingShot !== undefined ? workingShot + 1 : undefined} />
          {graphic && workingShot !== undefined && <ShotCaption key={workingShot} name={names[workingShot]}
            description={shots[workingShot].description} time={`${cuts[workingShot]} – ${cuts[workingShot + 1]} 秒`} />}
          <AnimatePresence initial={false}>
            {scene === "inspection" && <motion.div key="inspection"
              className="absolute inset-0 flex items-center justify-center p-3"
              initial={{ opacity: 0, scale: reduced ? 1 : 0.89 }}
              animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: reduced ? 1 : 1.06, pointerEvents: "none" }}
              transition={{ duration: reduced ? 0 : 0.36, ease: "easeOut" }}>
              <div className="relative grid max-w-full min-w-0 auto-rows-fr gap-1.5"
                style={{ height: `min(100%, (100cqw - 1.5rem) / ${sheetRatio})`, aspectRatio: sheetRatio, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                {names.map((name, i) => {
                  const frame = frames[2*i+1];
                  const checked = reviewing && i === workingShot;
                  return <Item key={i} size="xs" data-item-surface data-current={checked} className="min-h-0 min-w-0 overflow-hidden p-0">
                    <button type="button" data-item-action className="@container/still relative grid size-full place-items-center" disabled={!flow.hasFrames}
                      aria-label={`查看关键帧，第 ${i+1} 镜，${name}`} onClick={() => select(i)}>
                      {frame ? <img alt="" src={frame.image} className="motion-still absolute inset-0 size-full object-contain" />
                        : <span className="grid size-full place-items-center bg-white/5 text-xs text-white/60 tabular-nums">
                          {String(i+1).padStart(2, "0")}
                        </span>}
                      {checked && <Badge variant="secondary" className="absolute right-1 bottom-1 @max-[8rem]/still:hidden"><CheckIcon />{i+1}</Badge>}
                    </button>
                  </Item>;
                })}
                {focus !== undefined && <motion.div className="motion-gate pointer-events-none absolute top-0 left-0" data-checking={checking} aria-hidden
                  initial={false} animate={{ x: (focus % columns) * 100 + "%", y: Math.floor(focus / columns) * 100 + "%" }}
                  style={{ width: `calc((100% + 0.375rem) / ${columns})`, height: `calc((100% + 0.375rem) / ${rows})` }}
                  transition={{ duration: reduced ? 0 : 0.24, ease: [0.2, 0.75, 0.25, 1] }} />}
              </div>
            </motion.div>}
            {scene === "export" && <motion.div key="export" className="absolute inset-0 flex items-center justify-center"
              initial={{ opacity: 0, scale: reduced ? 1 : 0.92 }} animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: reduced ? 0 : 0.44, ease: [0.2, 0.75, 0.25, 1] }}>
              <div className="motion-projector relative h-full max-w-full" data-phase={phase}
                style={{ aspectRatio: width / height }}>
                <img className="size-full object-contain" alt={`渲染预览，第 ${rendered} 帧`} src={sample?.image} />
              </div>
            </motion.div>}
          </AnimatePresence>
        </div>
        <div className="flex min-w-0 items-center justify-between gap-2 text-xs tabular-nums">
          <span className="min-w-0 flex-1 truncate text-sm font-medium" data-tooltip={subject}>{subject}</span>
          {caption && <span className="max-w-[50%] truncate text-muted-foreground">{caption}</span>}
        </div>
        <div className="relative h-1">
          {position !== undefined && <Progress key={checking ? "checking" : reviewing ? "reviewing" : "export"}
            value={position} aria-label={checking ? "分镜抽帧进度" : reviewing ? "关键帧审阅进度" : "成片制作进度"}
            className="motion-reduce:[&>*]:transition-none" />}
        </div>
      </CardContent>
    </Card>
    <section aria-label="分镜时间线" className="grid min-w-0 grid-cols-1 gap-3">
      <div className="flex min-w-0 items-center justify-between gap-3 text-sm">
        <h3 className="flex shrink-0 items-center gap-2 font-medium"><FilmStripIcon className="size-4" />分镜时间线</h3>
        <span className="truncate text-xs text-muted-foreground tabular-nums">{peek !== undefined
          ? `${names[peek]} · ${cuts[peek]} – ${cuts[peek + 1]} 秒`
          : `${names.length} 镜 · ${seconds} 秒 · ${fps} fps`}</span>
      </div>
      <div className="relative h-9">
        <div className="motion-ruler absolute inset-x-0 top-0 h-2 bg-foreground/35" />
        {names.map((name, i) => <Button key={i} variant="ghost" tabIndex={-1} aria-label={`定位分镜，${name}`}
          {...clipActions(i)} className="absolute inset-y-0 h-full overflow-hidden p-0"
          style={{ left: cuts[i] / seconds * 100 + "%", width: (cuts[i+1] - cuts[i]) / seconds * 100 + "%" }}>
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-5 rounded-sm motion-safe:transition-opacity"
            style={{
              background: `linear-gradient(105deg, hsl(${266 - 86 * cuts[i] / seconds} 82% 67%), hsl(${266 - 86 * cuts[i+1] / seconds} 82% 69%))`,
              opacity: peek === i || workingShot === i ? 1 : 0.55,
            }} />
        </Button>)}
        {exporting && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 bg-background/55"
          style={{ width: (1 - rendered / (fps * seconds)) * 100 + "%" }} />}
        {cursor !== undefined && <motion.div aria-hidden className="motion-cursor pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
          initial={false} animate={{ left: cursor / seconds * 100 + "%" }}
          transition={{ duration: reduced || exporting ? 0 : 0.22, ease: "easeOut" }} />}
      </div>
      <div className="grid grid-cols-2 gap-1 @min-[32rem]/board:grid-cols-3 @min-[40rem]/board:grid-cols-4">
        {names.map((name, i) => {
          const current = i === workingShot;
          return <Item key={i} size="xs" data-item-surface data-current={current} className="min-w-0 p-0">
            <Button variant="ghost" data-item-action aria-current={current ? "step" : undefined}
              {...clipActions(i)}
              aria-label={`查看第 ${i+1} 镜，${name}，${cuts[i]} 至 ${cuts[i+1]} 秒`}
              className="grid h-14 min-w-0 flex-1 grid-cols-[auto_1fr] gap-2 px-2 text-left tabular-nums">
              {exporting && flow.hasFrames ? <img src={frames[i*2+1].image} className="h-8 w-10 object-contain" alt="" />
                : <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  {reviewing && current && <CheckIcon />}{String(i+1).padStart(2, "0")}
                </span>}
              <span className="grid min-w-0 gap-0.5">
                <span className="truncate">{name}</span>
                <span className="truncate text-xs text-muted-foreground">{cuts[i]} – {cuts[i+1]}s</span>
              </span>
            </Button>
          </Item>;
        })}
      </div>
      <p className="line-clamp-2 min-h-10 text-sm leading-5 wrap-anywhere text-muted-foreground">
        {contextShot === undefined ? summary : shots[contextShot].description}
      </p>
    </section>
  </div>;
}
