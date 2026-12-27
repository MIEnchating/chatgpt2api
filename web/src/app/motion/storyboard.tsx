import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUpLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { MonitorIcon } from "@phosphor-icons/react/dist/csr/Monitor";
import { FilmSlateIcon } from "@phosphor-icons/react/dist/csr/FilmSlate";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { MusicNotesIcon } from "@phosphor-icons/react/dist/csr/MusicNotes";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { FileZipIcon } from "@phosphor-icons/react/dist/csr/FileZip";
import { cn } from "@/lib/utils";
import { Trace, TraceLine, TraceIcon, TraceTitle, TraceDescription } from "@/components/ui/trace";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { Item, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { LoadingState } from "@/components/ui/loading-state";
import { MediaVideoPlayer } from "@/components/media-video-player";
import { Suggestion } from "@/components/ai-elements/suggestion";
import { AssetVideoThumbnail } from "@/app/assets/asset-display";
import { downloadMyAsset } from "@/app/assets/asset-media";
import { resolveMediaURL } from "@/services/file-storage";
import { rendererLabels, motionDimensions, styles, transitions, fonts, musicStyles, shapes, type MotionPlan, type MotionBrief, type MotionSnapshot } from "@/lib/motion";
import type { MotionInspiration } from "./inspiration";
import { projectAssets, productionPhases, shotName, shotPreviewText, storyboardFrames, type Project, type ProductionEvent, type ProjectFlow, type BoardTab } from "./project";

import type { RenderSample } from "./browser-render";
import { PlanOverview, PlanningActivity, ProductionActivity, ProductionElapsed } from "./production-activity";
import { Frame } from "./motion-frame";
import { BriefDialog } from "./brief-dialog";
import { toast } from "sonner";

const MotionPlanDialog = lazy(() => import("./plan-dialog").then(module => ({ default: module.MotionPlanDialog })));

export function Inspiration({ examples, choose }: { examples: MotionInspiration; choose: (text: string) => void }) {
  const [preview, setPreview] = useState("");
  return <section aria-label="创作灵感" className="@container mt-8 grid gap-4 sm:mt-12">
    <div className="flex items-center justify-between gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold">创作灵感</h2>
        <span className="text-xs text-muted-foreground" aria-live="polite">{examples.focus}</span>
      </div>
      <span className="shrink-0 text-xs text-muted-foreground">点击示例填入描述</span>
    </div>
    <div className="grid grid-cols-2 gap-3 @min-[28rem]:grid-cols-3 @min-[36rem]:gap-4 @min-[54rem]:grid-cols-6">
      {examples.previews.map(({ name, seconds, prompt, plan }) => (
        <Card key={name} data-item-surface size="sm" className="min-w-0 gap-0 py-0"
          onMouseEnter={() => setPreview(name)} onMouseLeave={() => setPreview("")}>
          <Suggestion data-item-action suggestion={prompt} onClick={choose} variant="ghost"
            onFocus={() => setPreview(name)} onBlur={() => setPreview("")}
            className="h-auto w-full flex-col gap-0 p-0">
            <Frame plan={plan} time={2} preview={preview === name} />
            <span className="flex w-full items-center gap-1.5 px-2 py-3 @min-[20rem]:px-3">
              <span>{name}</span><span className="text-muted-foreground">{seconds} 秒</span><ArrowUpLeftIcon className="ml-auto" />
            </span>
          </Suggestion>
        </Card>
      ))}
    </div>
  </section>;
}

type Film = NonNullable<Project["video"]>;

function useFilmSource(video: Film) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let active = true;
    void resolveMediaURL(video.storageKey, video.url).catch(() => "").then(url => {
      if (active) setSrc(url);
    });
    return () => { active = false; };
  }, [video.storageKey, video.url]);

  return { src, onError: () => setSrc("") };
}

export function FilmVersion({ video, version, current }: { video: Film; version: number; current?: boolean }) {
  const { src, onError } = useFilmSource(video);
  return <>
    <span aria-hidden className="grid h-12 w-20 shrink-0 place-items-center overflow-hidden" onErrorCapture={onError}>
      {src ? <AssetVideoThumbnail key={src} src={src} eager={false} /> : <FilmSlateIcon className="size-6" />}
    </span>
    <span className="grid min-w-0 flex-1 grid-cols-1 gap-1.5 text-left">
      <span className="truncate font-medium" data-tooltip={video.title}>{video.title}</span>
      <span className="flex min-w-0 items-center gap-2 text-xs">
        <Badge variant="secondary">第 {version} 版</Badge>
        <span className="truncate text-muted-foreground">{[current && "当前", video.renderer && rendererLabels[video.renderer],
          video.seconds && video.seconds + " 秒", video.resolution].filter(Boolean).join(" · ")}</span>
      </span>
    </span>
  </>;
}

export function HistoricalFilm({ video, version, current, onBack }: {
  video: NonNullable<Project["video"]>; version: number; current: boolean; onBack: () => void;
}) {
  const { src, onError } = useFilmSource(video);
  const [ratio, setRatio] = useState(16 / 9);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4">
      <h2 className="flex min-w-0 flex-auto items-center gap-2 text-sm sm:flex-1" aria-live="polite">
        <Badge variant="secondary" className="shrink-0">历史成片 · 第 {version} 版</Badge>
        <span className="truncate" data-tooltip={video.title}>{video.title}</span>
      </h2>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={onBack}>{current ? "返回当前成片" : "返回当前任务"}</Button>
        <Button size="sm" onClick={() => void downloadMyAsset({ ...video, title: `${video.title}-第${version}版` })}>
          <DownloadSimpleIcon />导出视频
        </Button>
      </div>
    </div>
    <div className="flex min-h-0 flex-1 items-center justify-center p-3 [container-type:size] sm:p-4"
      onLoadedMetadataCapture={({ target }) => {
        if (target instanceof HTMLVideoElement && target.videoHeight) setRatio(target.videoWidth / target.videoHeight);
      }}
      onErrorCapture={({ target }) => { if (target instanceof HTMLVideoElement) onError(); }}>
      {src === undefined ? <LoadingState label="正在加载历史成片" /> : src ?
        <div style={{ width: `min(100cqw, calc(100cqh * ${ratio}))` }}>
          <MediaVideoPlayer src={src} title={`第 ${version} 版 · ${video.title}`} aspectRatio={String(ratio)} />
        </div> : <EmptyState icon={FilmSlateIcon} title="无法预览这版成片" description="请检查视频文件是否仍然可用。" />}
    </div>
  </>;
}

const reviewStates = {
  pending: "本轮结束时待复检", checked: "已重新抽帧", failed: "复检未通过", unapplied: "未应用",
};

export function Storyboard({ project, disabled, progress, flow, events, frames, renderSample, save, tab, shot, selection, navigate, onShotChange }: {
  project: Project; disabled: boolean; progress: number; flow: ProjectFlow; events: ProductionEvent[]; frames: MotionSnapshot[];
  renderSample?: RenderSample;
  save: (plan: MotionPlan | MotionBrief) => void;
  tab: BoardTab; shot: number; selection?: { anchor?: "shots" | "summary" };
  navigate: (tab: BoardTab, shot?: number, anchor?: "shots" | "summary") => void; onShotChange: (shot: number) => void;
}) {
  const [sample, setSample] = useState(1);
  const [expanded, setExpanded] = useState<number>();
  const [edit, setEdit] = useState<MotionPlan>();
  const [draft, setDraft] = useState<MotionBrief>();
  const [player, setPlayer] = useState<HTMLVideoElement | null>(null);
  const { plan, brief, artifact, stage } = project;
  const snapshots = flow.hasFrames ? artifact?.frames ?? frames : [];
  const film = stage === "complete" && project.video?.url ? project.video : undefined;
  const summary = useRef<HTMLDivElement>(null);
  const selectedShot = useRef<HTMLDivElement>(null);
  const active = Math.max(0, Math.min(shot, (brief?.shots.length ?? plan?.options.scenes.length ?? 1) - 1));
  const timeline = plan && storyboardFrames(plan);
  const anchorTime = brief?.shots[active]?.start ?? timeline?.cuts[active];
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = strip.current;
    const item = row?.children[active];
    if (!row || !item) return;
    const { left, right } = item.getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    if (left < bounds.left) row.scrollLeft -= bounds.left - left;
    if (right > bounds.right) row.scrollLeft += right - bounds.right;
  }, [tab, active]);
  const lastPlayer = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    setExpanded(undefined);
  }, [project.taskId, tab]);
  useEffect(() => {
    setSample(1);
  }, [project.taskId]);
  useEffect(() => {
    const opened = player && player !== lastPlayer.current;
    lastPlayer.current = player;
    if (selection?.anchor) {
      const section = selection.anchor === "shots" && tab !== "video" ? selectedShot.current : summary.current;
      section?.scrollIntoView({ block: "nearest" });
    }
    if (!player || anchorTime === undefined || (!opened && selection?.anchor !== "shots")) return;
    const jump = () => { player.currentTime = anchorTime; };
    if (player.readyState >= 1) {
      jump();
      return;
    }
    player.addEventListener("loadedmetadata", jump, { once: true });
    return () => player.removeEventListener("loadedmetadata", jump);
  }, [selection, tab, anchorTime, player]);
  if (stage === "planning") return <PlanningActivity project={project} flow={flow} />;
  if (!plan && !brief) return <EmptyState icon={FilmSlateIcon} title="暂无制作计划"
    description="提交创作描述后，这里会展示分镜和制作参数。" />;
  const format = brief ?? plan!;
  const concept = brief?.concept ?? project.concept;
  const synopsis = brief?.summary ?? project.summary ?? concept;
  const { seconds, audio } = format;
  const { width, height } = motionDimensions(brief ? { ...brief, options: { fps: brief.fps } } : plan!);
  const cuts = brief ? [...brief.shots.map(shot => shot.start), seconds] : timeline!.cuts;
  const stills = brief ? snapshots.filter((_, i) => i % 2 === 1).map(frame => frame.time) : timeline!.stills;
  const names = brief ? brief.shots.map((shot, i) => shotName(shot.chapter, i)) : plan!.options.scenes.map((scene, i) => shotName(scene.chapter || scene.title || (scene.shape === "vector" ? "插画" : scene.shape === "voxelArt" ? "体素剪影" : shapes[scene.shape]), i));
  const descriptions = brief ? brief.shots.map(shot => shot.description) : plan!.options.scenes.map((scene, i) => project.descriptions?.[i] || scene.caption || names[i]);
  const settings = brief ? [brief.fps + " fps", audio ? "原创音轨" : "静音"] : [
    plan!.options.fps + " fps", styles[plan!.options.style], transitions[plan!.options.transition],
    fonts[plan!.options.font], audio ? musicStyles[plan!.options.music] + " · " + plan!.options.bpm + " BPM" : "静音"];
  const syncShot = (time: number) => {
    const index = Math.max(0, cuts.slice(0, -1).findLastIndex(t => t <= time + 0.00001));
    if (index !== active) onShotChange(index);
  };
  const seek = (time: number) => {
    syncShot(time);
    if (player) player.currentTime = time;
    summary.current?.scrollIntoView({ block: "nearest" });
  };
  const live = stage === "rendering";
  const latest = live ? events.at(-1) : undefined;
  const activity = latest?.phase === flow.activePhase ? latest?.detail : undefined;
  const history = latest ? events.slice(0, -1) : events;
  const recheck = flow.visualPhase === "checking" || flow.visualPhase === "reviewing"
    ? history.findLast(item => item.phase === "repairing" && item.result === "已修改") : undefined;
  const working = flow.workingShot;
  const detail = working !== undefined
    ? `第 ${working + 1} / ${names.length} 镜 · ${names[working]}`
    : undefined;
  const changes = artifact?.revisions ?? project.draftRevisions ?? [];
  const specs = <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 text-xs text-muted-foreground tabular-nums @min-[30rem]/board:gap-x-4 [&_svg]:size-4">
    <span className="flex items-center gap-1.5"><ClockIcon /><span>{seconds} 秒 · {names.length} 镜</span></span>
    <span className="flex items-center gap-1.5" data-tooltip={width + " × " + height}><MonitorIcon /><span>{format.size} · {format.resolution} · {settings[0]}</span></span>
    <span className="hidden items-center gap-1.5 @min-[30rem]/board:flex"><MusicNotesIcon /><span>{settings.at(-1)}</span></span>
  </div>;
  const process = tab === "process";
  const showingActivity = process && live;
  const confirming = stage === "review" && !flow.hasProcess && !flow.hasVideo;
  const storyboard = tab !== "video" && !showingActivity && (!process || flow.hasFrames) && <section aria-label={process ? "分镜预览" : "分镜脚本"} className="@container min-w-0">
    <div className={cn("grid grid-cols-1", confirming ? "gap-0 @min-[34rem]:gap-1" : live ? "gap-1.5 @min-[19rem]:grid-cols-2" : "gap-3 @min-[33rem]:grid-cols-2")}>
      {names.map((name, i) => {
        const selected = active === i && (!confirming || expanded === i);
        const open = !process && expanded === i;
        const description = descriptions[i];
        return <Item key={i} data-item-surface data-current={selected} variant={confirming ? "default" : "muted"} size="sm"
          ref={selected ? selectedShot : undefined} className={cn("min-w-0 items-stretch self-start overflow-hidden p-0", process && "motion-still", live && open && "col-span-full")}
          style={process ? { animationDelay: i * 30 + "ms" } : undefined}>
          <button type="button" data-item-action aria-expanded={process ? undefined : open}
            aria-describedby={process || (live && !open) ? undefined : "motion-description-" + i}
            aria-label={`第 ${i+1} 镜，${name}，从 ${cuts[i].toFixed(1)} 秒开始，持续 ${(cuts[i+1]-cuts[i]).toFixed(1)} 秒`}
            className="flex w-full min-w-0 flex-col text-left"
            onClick={() => {
              if (process) return navigate("video", i, "shots");
              setExpanded(open ? undefined : i);
              navigate(tab, i, "shots");
            }}>
            {confirming && <div className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 px-2 py-1.5 @min-[34rem]:gap-x-3 @min-[34rem]:py-2.5 @min-[34rem]:grid-cols-[auto_minmax(6rem,1fr)_minmax(0,2fr)_5.75rem_auto]">
              <span className="text-xs text-muted-foreground tabular-nums">{String(i + 1).padStart(2, "0")}</span>
              <span className="truncate text-sm font-medium" data-tooltip={name}>{name}</span>
              <span className="col-start-3 row-start-1 text-right text-xs text-muted-foreground tabular-nums @min-[34rem]:col-start-4">
                {cuts[i]} – {cuts[i+1]}s
              </span>
              <CaretDownIcon className={cn("col-start-4 row-start-1 size-3.5 @min-[34rem]:col-start-5", open && "rotate-180")} />
              <p id={"motion-description-" + i} className={cn("col-span-full col-start-2 text-sm leading-6 text-muted-foreground",
                open ? "whitespace-pre-wrap wrap-anywhere" : "truncate @min-[34rem]:col-span-1 @min-[34rem]:col-start-3 @min-[34rem]:row-start-1")}>
                {open ? description : shotPreviewText(description, cuts[i], cuts[i+1])}
              </p>
            </div>}
            {process && <div className="grid w-full grid-cols-2 gap-px">
              {snapshots.slice(i*2, i*2+2).map(frame =>
                <img key={frame.time} alt={`${name} · ${frame.time.toFixed(2)} 秒`} src={frame.image} className="max-h-60 w-full object-contain" />)}
            </div>}
            {!confirming && <div className={cn("grid w-full min-w-0 grid-cols-1 gap-1.5", live ? "px-3 py-2" : "p-3 @min-[40rem]:px-4")}>
              <div className="flex min-w-0 items-center gap-2">
                {working === i ? <Spinner aria-label={flow.title} /> : <Badge variant={selected ? "secondary" : "outline"}>{String(i+1).padStart(2,"0")}</Badge>}
                <span className="min-w-0 flex-1 truncate text-sm font-medium" data-tooltip={name}>{name}</span>
                <span className={cn("shrink-0 text-xs text-muted-foreground tabular-nums", live && !open && "@max-[32rem]:hidden")}>
                  {open ? `时长 ${(cuts[i+1]-cuts[i]).toFixed(1)}s` : `${cuts[i].toFixed(1)} – ${cuts[i+1].toFixed(1)}s`}
                </span>
                {!process && <CaretDownIcon className={cn("size-3.5 shrink-0", open && "rotate-180")} />}
              </div>
              {!process && (!live || open) && <p id={"motion-description-" + i} className={cn("text-sm leading-relaxed text-muted-foreground",
                open ? "whitespace-pre-wrap wrap-anywhere" : "truncate")}>{open ? description : shotPreviewText(description, cuts[i], cuts[i+1])}</p>}
            </div>}
          </button>
        </Item>;
      })}
    </div>
  </section>;
  const review = artifact && <Item variant="muted" size="sm"><ItemContent className="min-w-0">
    <ItemTitle>{rendererLabels[artifact.renderer ?? "hyperframes"]} · 第 {artifact.passes} 版审片通过</ItemTitle>
    <ItemDescription className="line-clamp-none wrap-anywhere">{artifact.review}</ItemDescription>
  </ItemContent></Item>;
  const records = <>
    {review}
    <Trace aria-label="制作记录">
      {history.map(({ phase, detail, version, result, note }, i) => <div key={i} className="min-w-0 flex-col gap-1">
        {version && history[i-1]?.version !== version && <h4 className="pt-2 text-sm font-medium">{version}</h4>}
        <TraceLine className="flex-wrap" status={result?.includes("未通过") ? "error" : undefined}>
          <TraceIcon><ClockCounterClockwiseIcon /></TraceIcon>
          <TraceTitle>{result && result !== "抽帧完成" ? result : productionPhases[phase]?.replace(/^正在/, "")}</TraceTitle>
          {detail && <TraceDescription className="max-w-full shrink text-xs whitespace-normal wrap-anywhere">{detail}</TraceDescription>}
        </TraceLine>
        {note && <p className="pl-6 text-sm leading-5 wrap-anywhere">{note}</p>}
      </div>)}
    </Trace>
  </>;
  const revisions = changes.length > 0 && <Card size="sm" aria-label="审片修改">
    <CardContent className="grid min-w-0 gap-2">
      <ItemTitle>审片修改 · {changes.length} 次</ItemTitle>
      {changes.slice().reverse().map(({ note, files, state }, i) => <Collapsible key={changes.length-i}>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="group/change h-auto w-full justify-start gap-2 px-0">
            <CaretDownIcon className="-rotate-90 group-aria-expanded/change:rotate-0" />
            第 {changes.length-i} 次修改 <Badge variant="secondary">{reviewStates[state]}</Badge>
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="grid gap-1 pb-3 pl-7 text-sm wrap-anywhere">
          <p className="leading-6">{note || "模型未提供文字说明。"}</p>
          <p className="text-xs text-muted-foreground">{files.length ? "改动文件 · " + files.join("、") : "工程文件没有变化"}</p>
        </CollapsibleContent>
      </Collapsible>)}
    </CardContent>
  </Card>;
  const hasRecords = history.length > 0 || !!artifact;
  return <Tabs value={tab} onValueChange={value => navigate(value as BoardTab)} className="@container/board min-h-0 min-w-0 flex-1 gap-0">
    <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 [@media(max-height:600px)]:py-2 @min-[36rem]/board:px-6">
      {confirming ? <h2 className="flex items-center gap-2 font-medium"><FilmSlateIcon className="size-5" />分镜计划</h2> : <TabsList aria-label="视频制作">
        <TabsTrigger value="plan" className="px-1.5 @min-[22rem]/board:px-2 @min-[36rem]/board:px-4">分镜计划</TabsTrigger>
        {flow.hasProcess && <TabsTrigger value="process" className="px-1.5 @min-[22rem]/board:px-2 @min-[36rem]/board:px-4">制作过程</TabsTrigger>}
        {(flow.hasVideo || live) && <TabsTrigger disabled={!flow.hasVideo} value="video" className="px-1.5 @min-[22rem]/board:px-2 @min-[36rem]/board:px-4">{film ? "成片" : brief ? "关键帧" : "静态分镜"}</TabsTrigger>}
      </TabsList>}
      <div className="ml-auto flex items-center gap-2">
        {showingActivity && (hasRecords || changes.length > 0) && <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" aria-label="制作记录" data-tooltip="制作记录" className="@max-[32rem]/board:w-8 @max-[32rem]/board:px-0">
              <ClockCounterClockwiseIcon /><span className="@max-[32rem]/board:hidden">制作记录</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[min(24rem,90vw)]">
            <ScrollArea className="max-h-[60dvh]" contentClassName="grid gap-3 p-1">
              {records}
              {revisions}
            </ScrollArea>
          </PopoverContent>
        </Popover>}
        {!live && tab === "plan" && <Button variant="outline" aria-label="调整分镜" data-tooltip="调整分镜" className="@max-[32rem]/board:w-8 @max-[32rem]/board:px-0" disabled={disabled} onClick={() => brief ? setDraft(brief) : setEdit(plan)}>
          <PencilSimpleIcon /><span className="@max-[32rem]/board:hidden">调整分镜</span>
        </Button>}
        {artifact && brief && tab !== "plan" && <Button variant="outline" aria-label="下载工程" data-tooltip="下载工程"
          className="min-w-8 @max-[32rem]/board:w-8 @max-[32rem]/board:px-0"
          onClick={() => void import("./export-project").then(module => module.exportProject(brief, artifact, projectAssets(project))).catch(() => toast.error("工程导出组件加载失败"))}>
          <FileZipIcon /><span className="@max-[32rem]/board:hidden">下载工程</span>
        </Button>}
        {film && tab === "video" && <Button aria-label="导出视频" data-tooltip="导出视频" className="min-w-8 @max-[32rem]/board:w-8 @max-[32rem]/board:px-0"
          onClick={() => void downloadMyAsset(film)}><DownloadSimpleIcon /><span className="@max-[32rem]/board:hidden">导出视频</span></Button>}
      </div>
    </div>
    {live && !showingActivity && <div className="mx-auto grid w-full max-w-6xl gap-2 px-4 pb-4 @min-[36rem]/board:px-6">
      <div role="status" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
        <span className="flex items-center gap-2 font-medium"><Spinner /><span>{flow.status}</span></span>
        {working !== undefined && <Button size="sm" variant="link" className="h-auto min-w-0 max-w-full px-0"
          onClick={() => navigate("process", working, "shots")}>
          <span className="truncate">{detail}</span>
        </Button>}
        {!flow.rendering && activity && <span className="text-xs text-muted-foreground">{activity}</span>}
        <span className="ml-auto"><ProductionElapsed start={project.updatedAt} /></span>
      </div>
      {flow.rendering && <Progress value={progress} aria-label="成片制作进度" />}
    </div>}
    {showingActivity ? <TabsContent value="process" className="flex min-h-0 min-w-0 flex-col">
      <ScrollArea className="flex-1 [container-type:size]" contentClassName="mx-auto flex min-h-[100cqh] w-full max-w-6xl flex-col px-4 pt-1 pb-4 [@media(max-height:600px)]:pb-2 @min-[36rem]/board:px-6">
        <section ref={summary} className="flex flex-auto flex-col">
          <ProductionActivity project={project} flow={flow} detail={activity} event={latest} recheck={recheck}
            frames={flow.hasFrames ? snapshots : frames} names={names} cuts={cuts} sample={renderSample}
            select={i => navigate(flow.hasFrames ? "video" : "plan", i, "shots")} />
        </section>
      </ScrollArea>
    </TabsContent> : tab !== "video" && <TabsContent key={tab} value={tab} className="flex min-h-0 min-w-0 flex-col">
      <ScrollArea className="flex-1" contentClassName={cn("mx-auto grid w-full max-w-6xl grid-cols-1 px-4 pt-1 @min-[36rem]/board:px-6", live || confirming ? "gap-3 pb-3" : "gap-5 pb-6")}>
        <section ref={summary} className="grid min-w-0 grid-cols-1 gap-3 empty:hidden">
          {!process && <Collapsible className="group/plan grid min-w-0 grid-cols-1 gap-3">
            <PlanOverview title={brief?.title ?? project.title} summary={synopsis} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {specs}
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" aria-label="方案详情" className="group/details @max-[23rem]/board:px-1.5"><span className="@max-[23rem]/board:hidden">方案详情</span><CaretDownIcon className="group-aria-expanded/details:rotate-180" /></Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent className="grid gap-2 text-sm leading-6 whitespace-pre-wrap wrap-anywhere">
              {concept && concept !== synopsis && <p className="font-medium">{concept}</p>}
              <p className="text-muted-foreground">{brief?.direction || project.direction}</p>
              <span className="text-xs @min-[30rem]/board:hidden">{settings.at(-1)}</span>
              {plan && <div className="flex flex-wrap gap-2">
                {settings.slice(1,-1).map(label => <Badge key={label} variant="secondary">{label}</Badge>)}
                {audio && <Badge variant="secondary">音量 {plan.options.volume}%</Badge>}
              </div>}
            </CollapsibleContent>
          </Collapsible>}
          {process && project.failedStage && <p role="status" className={cn("text-sm", flow.hasFrames && "lg:hidden")}>
            {flow.steps[flow.current]?.title} · {flow.title}
          </p>}
          {process && hasRecords && <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="group/log"><ClockCounterClockwiseIcon />制作记录<CaretDownIcon className="group-aria-expanded/log:rotate-180" /></Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="grid gap-3 px-2 pt-3">
              {records}
            </CollapsibleContent>
          </Collapsible>}
        </section>
        {process && revisions}
        {confirming && <div aria-label="镜头时长分布" className="flex h-1.5 gap-0.5">
          {names.map((name, i) => <span key={i} className="rounded-xs" data-tooltip={`${name} · ${cuts[i]} – ${cuts[i+1]} 秒`}
            style={{ flex: cuts[i+1] - cuts[i], background: `hsl(${259 - 85 * cuts[i] / seconds} 68% 66%)` }} />)}
        </div>}
        {storyboard}
      </ScrollArea>
    </TabsContent>}
    {tab === "video" && <TabsContent value="video" className="flex min-h-0 min-w-0 flex-col">
      <ScrollArea className="flex-1 [container-type:size]" contentClassName="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4 px-4 pt-1 pb-6 @min-[36rem]/board:px-6">
        <div ref={summary} className="grid min-w-0 grid-cols-1 gap-3">
          {film ? <div className="mx-auto w-full" style={{ maxWidth: `calc(max(12rem, 100cqh - 12rem) * ${width / height})` }}>
            <MediaVideoPlayer videoRef={setPlayer} src={film.url} onPositionChange={syncShot}
              title={project.title} aspectRatio={width + " / " + height} />
          </div> : <>
            {brief && flow.hasFrames && <>
              <img alt={names[active]} className="mx-auto max-h-[42dvh] w-full object-contain" src={snapshots[2*active+sample]?.image} />
              <div className="flex flex-wrap items-center justify-center gap-2">
                {snapshots.slice(2*active,2*active+2).map((frame,i) => <Button key={i} variant="outline" size="sm" aria-pressed={i === sample}
                  onClick={() => setSample(i)}>抽帧 {i+1} · {frame.time.toFixed(2)}s</Button>)}
              </div>
            </>}
            {plan && <Frame plan={plan} time={stills[active]} large />}
          </>}
        </div>
        <div ref={strip} className="grid min-w-0 auto-cols-[minmax(5rem,1fr)] grid-flow-col gap-2 overflow-x-auto" aria-label="分镜时间线">
          {names.map((name, i) => <Item key={i} data-item-surface data-current={i === active} variant="muted" size="xs"
            className="min-w-0 items-stretch overflow-hidden p-0">
            <button type="button" data-item-action aria-current={i === active ? "step" : undefined} data-tooltip={name}
              aria-label={film ? `第 ${i+1} 镜，${name}，从 ${cuts[i].toFixed(1)} 秒开始` : `第 ${i+1} 镜，${name}`}
              className="flex w-full min-w-0 flex-col items-center" onClick={() => seek(film ? cuts[i] : stills[i])}>
              {brief && flow.hasFrames ? <img alt="" className="max-h-28 w-full object-contain" src={snapshots[i*2+1].image} />
                : plan && <Frame plan={plan} time={stills[i]} />}
              <span className="max-w-full truncate px-1 py-1.5 text-xs tabular-nums">{cuts[i].toFixed(1)}s</span>
            </button>
          </Item>)}
        </div>
      </ScrollArea>
    </TabsContent>}
    {draft && <BriefDialog draft={draft} onChange={setDraft} close={() => setDraft(undefined)} save={() => { save(draft); setDraft(undefined); }} />}
    {edit && <Suspense fallback={<LoadingState label="正在加载分镜编辑器" />}><MotionPlanDialog open setOpen={() => setEdit(undefined)} draft={edit} onChange={setEdit}
      onSave={() => { save(edit); setEdit(undefined); }} /></Suspense>}
  </Tabs>;
}
