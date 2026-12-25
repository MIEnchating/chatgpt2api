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
import { Skeleton } from "@/components/ui/skeleton";
import { Item } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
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
      {!flow.activePhase ? <Waiting /> : current ?
        <CardContent className="grid min-h-44 content-center gap-3">
          <div aria-hidden className="flex h-6 items-center gap-1">
            {draft.shots.map((_, i) => <span key={i} className="motion-cut h-2 flex-1 rounded-full"
              style={{ background: `hsl(${258 - i * 6} 85% 70%)` }} />)}
          </div>
          <div key={draft.shots.length} className="flex items-center gap-3 motion-safe:animate-in motion-safe:slide-in-from-right-4 motion-safe:fade-in">
            <span className="text-4xl text-muted-foreground tabular-nums">{String(draft.shots.length).padStart(2,"0")}</span>
            <h3 className="truncate text-lg font-medium">{current.chapter}</h3>
            {current.start !== undefined && <Badge variant="outline">{current.start}s</Badge>}
          </div>
          <div className="line-clamp-3 text-sm leading-6 wrap-anywhere">{current.description}
            {draft.writing && <span aria-hidden className="motion-pen ml-1 inline-block h-4 w-0.5 translate-y-0.5 bg-current" />}
          </div>
        </CardContent> : <ProductionVisual phase="planning" />}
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

function Waiting() {
  return <div aria-hidden className="grid h-32 place-items-center">
    <HourglassIcon className="motion-hourglass size-12" weight="duotone" />
  </div>;
}

const icons = { authoring: CodeBlockIcon, checking: ScanIcon, reviewing: EyeIcon, repairing: PencilLineIcon,
  rendering: FilmReelIcon, muxing: PackageIcon, saving: CloudArrowUpIcon };

export function ProductionActivity({ project, flow, detail, frames, names, cuts, select, sample }: {
  project: Project; flow: ProjectFlow; detail?: string; frames: MotionSnapshot[];
  names: string[]; cuts: number[]; select: (shot: number) => void; sample?: RenderSample;
}) {
  const { activePhase: phase, workingShot } = flow;
  const seconds = cuts[names.length];
  const fps = project.brief!.fps;
  const checking = phase === "checking", reviewing = phase === "reviewing";
  const rendering = phase === "rendering", output = phase === "muxing" || phase === "saving";
  const Icon = icons[phase as keyof typeof icons] ?? HourglassIcon;
  const pair = reviewing && workingShot !== undefined ? frames.slice(workingShot*2, workingShot*2+2) : [];
  const engine = rendererLabels[project.renderer ?? "hyperframes"];
  const subject = workingShot !== undefined ? `${reviewing ? "已核对" : ""}第 ${workingShot + 1}/${names.length} 镜 · ${names[workingShot]}`
    : output ? `MP4 · ${seconds} 秒 · ${fps} fps`
    : reviewing ? "全片对照"
    : phase === "authoring" ? "动画工程 · " + engine : engine + " · " + project.model;
  const rendered = sample?.frame ?? 0;
  const position = rendered / (fps * seconds) * 100;
  const caption = checking ? [detail, `采样 ${frames.length}/4`].filter(Boolean).join(" · ")
    : rendering ? `${rendered} / ${seconds * fps} 帧`
    : reviewing ? `${frames.length} 张关键帧` : detail;
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <Card key={phase} className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2">
      <CardHeader className="items-center">
        <CardTitle role="status" className="flex min-w-0 items-center gap-2">
          <Icon className="size-5 shrink-0" /><span>{flow.status}</span>
        </CardTitle>
        <CardAction className="self-center"><ProductionElapsed start={project.updatedAt} /></CardAction>
      </CardHeader>
      {phase === "authoring" || phase === "repairing" ? <ProductionVisual phase={phase} />
        : checking ? <CardContent className="grid grid-cols-2 gap-3 @min-[40rem]/board:grid-cols-4">
          {["首帧","前段","后段","尾帧"].map((label,i) => <figure key={i} className="grid gap-1">
            <div className="relative grid aspect-video max-h-[18dvh] w-full min-w-0 overflow-hidden">
              {frames[i] ? <img key={frames[i].time} src={frames[i].image} alt={label} className="absolute size-full object-contain motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95" />
                : <Skeleton className="size-full motion-reduce:animate-none" />}
              {i === frames.length && <span aria-hidden className="motion-scan" />}
            </div>
            <figcaption className="flex justify-between text-xs text-muted-foreground tabular-nums">
              {label}{frames[i] ? <span>{frames[i].time.toFixed(2)}s</span> : i === frames.length && <Spinner className="size-3" />}
            </figcaption>
          </figure>)}
        </CardContent>
        : reviewing ? <CardContent className={pair.length || frames.length < 5 ? "grid grid-cols-2 gap-3" : "grid grid-cols-4 gap-1"}>
          {(pair.length ? pair : frames).map((frame, i) => <figure key={frame.time} className="grid min-w-0 gap-2 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-2">
            <div className="relative overflow-hidden">
              <img alt={frame.time.toFixed(2) + " 秒"} src={frame.image} className="max-h-60 w-full object-contain" />
              <span aria-hidden className="motion-lens" style={{ animationDelay: i * -0.21 + "s" }} />
            </div>
            {!!pair.length && <figcaption className="flex justify-between text-xs text-muted-foreground tabular-nums">
              <span>{i ? "后段" : "前段"}</span>{frame.time.toFixed(2)}s
            </figcaption>}
          </figure>)}
        </CardContent>
        : rendering ? <CardContent className="grid gap-4">
          {sample ? <img src={sample.image} alt={`渲染预览，第 ${sample.frame} 帧`} className="max-h-[36dvh] w-full object-contain" />
            : <Skeleton className="aspect-video max-h-[36dvh] w-full motion-reduce:animate-none" />}
          <div className="grid gap-2">
            <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
              <span>{(rendered / fps).toFixed(2)}s</span><span>{seconds.toFixed(2)}s</span>
            </div>
            <div className="relative">
              <Progress value={position} aria-label="成片制作进度" className="h-2 motion-reduce:[&>*]:transition-none" />
              {cuts.slice(1,-1).map(cut => <span aria-hidden key={cut} className="absolute inset-y-0 w-0.5 bg-card" style={{ left: cut / seconds * 100 + "%" }} />)}
              <span aria-hidden className="motion-playhead absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: position + "%" }} />
            </div>
          </div>
        </CardContent>
        : output ? <div className="flex h-44 items-center justify-center gap-8 overflow-hidden">
          <div className="relative aspect-video w-2/5 max-w-56">
            {frames.slice(-3).map((frame,i) => <img key={frame.time} alt="" src={frame.image}
              className={phase === "muxing" ? "motion-fold absolute size-full object-contain" : "absolute size-full object-contain"}
              style={{ animationDelay: i * 0.25 + "s" }} />)}
          </div>
          <div aria-hidden className="flex items-center gap-1.5">
            {[0,1,2].map(i => <span key={i} className="motion-packet size-1.5 rounded-full bg-muted-foreground" style={{ animationDelay: i * 0.18 + "s" }} />)}
          </div>
          <Icon weight="duotone" className={phase === "saving" ? "motion-upload size-12" : "size-12"} />
        </div> : <Waiting />}
      <CardContent className="grid min-w-0 gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
          <span key={workingShot} className="min-w-0 flex-1 truncate text-sm font-medium motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1">{subject}</span>
          {caption && <span className="max-w-full truncate text-muted-foreground">{caption}</span>}
        </div>
        {workingShot !== undefined && !rendering && <p key={workingShot} className="line-clamp-2 text-sm leading-relaxed wrap-anywhere text-muted-foreground motion-safe:animate-in motion-safe:fade-in">
          {project.brief!.shots[workingShot].description}
        </p>}
      </CardContent>
    </Card>
    {flow.hasFrames ? (!reviewing || pair.length > 0) && <section aria-label="关键帧导航" className="grid grid-cols-3 gap-2 @min-[32rem]/board:grid-cols-4">
      {names.map((name,i) => <Item key={i} data-item-surface data-current={i === workingShot} variant="muted" size="xs"
        className="motion-still min-w-0 overflow-hidden p-0" style={{ animationDelay: i * 30 + "ms" }}>
        <button type="button" data-item-action className="w-full min-w-0 text-left" aria-label={`查看第 ${i+1} 镜，${name}`}
          aria-current={i === workingShot ? "step" : undefined} onClick={() => select(i)}>
          <img alt="" src={frames[2*i+1].image} className="aspect-video w-full object-contain" />
          <span className="flex min-w-0 gap-2 p-2 text-xs">
            <span className="text-muted-foreground tabular-nums">{String(i+1).padStart(2,"0")}</span>
            <span className="truncate">{name}</span>
          </span>
        </button>
      </Item>)}
    </section> : <section aria-label="分镜时间线" className="grid min-w-0 grid-cols-1 gap-1">
      <div className="mb-1 flex items-center justify-between px-2">
        <h3 className="flex items-center gap-2 text-sm font-medium"><FilmStripIcon className="size-4" />分镜时间线</h3>
        <span className="text-xs text-muted-foreground">{names.length} 镜 · {seconds} 秒</span>
      </div>
      {names.map((name, i) => {
        const start = cuts[i];
        const duration = cuts[i+1] - start;
        const current = i === workingShot;
        return <Item key={i} size="xs" data-item-surface data-current={current} className="min-w-0 p-0">
          <Button variant="ghost" data-item-action aria-current={current ? "step" : undefined}
            aria-label={`查看第 ${i+1} 镜，${name}，${start} 至 ${cuts[i+1]} 秒`} onClick={() => select(i)}
            className="grid h-9 min-w-0 flex-1 grid-cols-[1.25rem_32%_1fr_2.5rem] gap-2 px-2 text-left tabular-nums @min-[32rem]/board:gap-4">
            {current ? <Spinner /> : <span className="text-xs text-muted-foreground">{String(i+1).padStart(2,"0")}</span>}
            <span className="truncate" data-tooltip={name}>{name}</span>
            <span aria-hidden="true" className="relative h-2 rounded-full bg-muted">
              <span className={current ? "motion-track absolute inset-y-0 overflow-hidden rounded-full" : "absolute inset-y-0 rounded-full"} style={{
                left: start / seconds * 100 + "%", width: duration / seconds * 100 + "%",
                background: `hsl(${258 - 65 * start / seconds} 85% 70%)`,
              }} />
            </span>
            <span className="text-right text-xs text-muted-foreground">{duration.toFixed(1)}s</span>
          </Button>
        </Item>;
      })}
    </section>}
  </div>;
}
