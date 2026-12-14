import { useEffect, useRef, useState } from "react";
import { ArrowUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUpLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { MonitorIcon } from "@phosphor-icons/react/dist/csr/Monitor";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { FilmSlateIcon } from "@phosphor-icons/react/dist/csr/FilmSlate";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { MusicNotesIcon } from "@phosphor-icons/react/dist/csr/MusicNotes";
import { Card, CardContent, CardDescription } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { RunStatus } from "@/components/ai-elements/run-status";
import { Trace, TraceLine, TraceIcon, TraceTitle, TraceDescription } from "@/components/ui/trace";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { Item, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { LoadingState } from "@/components/ui/loading-state";
import { MediaVideoPlayer } from "@/components/media-video-player";
import { Suggestion } from "@/components/ai-elements/suggestion";
import { downloadMyAsset } from "@/app/assets/asset-media";
import { resolveMediaURL } from "@/services/file-storage";
import { rendererLabels, motionDimensions, styles, transitions, fonts, musicStyles, shapes, type MotionPlan, type MotionBrief, type MotionSnapshot } from "@/lib/motion";
import { previews } from "./inspiration";
import { productionPhases, shotName, storyboardFrames, type Project, type ProductionEvent, type ProjectFlow, type BoardTab } from "./project";
import { MotionPlanDialog } from "./plan-dialog";
import { Frame } from "./motion-frame";
import { BriefDialog } from "./brief-dialog";
import { exportProject } from "./export-project";

export function Inspiration({ choose }: { choose: (text: string) => void }) {
  const [preview, setPreview] = useState("");
  return <section aria-label="创作灵感" className="mt-8 grid gap-4 sm:mt-12">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">创作灵感</h2>
      <span className="text-xs text-muted-foreground">点击示例填入描述</span>
    </div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
      {previews.map(({ name, prompt, plan }) => (
        <Card key={name} data-item-surface size="sm" className="min-w-0 gap-0 py-0"
          onMouseEnter={() => setPreview(name)} onMouseLeave={() => setPreview("")}>
          <Suggestion data-item-action suggestion={prompt} onClick={choose} variant="ghost"
            onFocus={() => setPreview(name)} onBlur={() => setPreview("")}
            className="h-auto w-full flex-col gap-0 p-0">
            <Frame plan={plan} time={2} preview={preview === name} />
            <span className="flex w-full items-center justify-between gap-2 p-3">{name}<ArrowUpLeftIcon /></span>
          </Suggestion>
        </Card>
      ))}
    </div>
  </section>;
}

export function HistoricalFilm({ video, version, current, onBack }: {
  video: NonNullable<Project["video"]>; version: number; current: boolean; onBack: () => void;
}) {
  const [src, setSrc] = useState<string>();
  const [ratio, setRatio] = useState(16 / 9);
  useEffect(() => {
    let active = true;
    void resolveMediaURL(video.storageKey, video.url).catch(() => "").then(url => {
      if (active) setSrc(url);
    });
    return () => { active = false; };
  }, [video.storageKey, video.url]);

  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4">
      <h2 className="flex min-w-0 flex-auto items-center gap-2 text-sm sm:flex-1" aria-live="polite">
        <Badge variant="secondary" className="shrink-0">历史成片 · 第 {version} 版</Badge>
        <span className="truncate" title={video.title}>{video.title}</span>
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
      onErrorCapture={({ target }) => { if (target instanceof HTMLVideoElement) setSrc(""); }}>
      {src === undefined ? <LoadingState label="正在加载历史成片" /> : src ?
        <div style={{ width: `min(100cqw, calc(100cqh * ${ratio}))` }}>
          <MediaVideoPlayer src={src} title={`第 ${version} 版 · ${video.title}`} aspectRatio={String(ratio)} />
        </div> : <EmptyState icon={FilmSlateIcon} title="无法预览这版成片" description="请检查视频文件是否仍然可用。" />}
    </div>
  </>;
}

function SceneDetails({ description }: { description: string }) {
  const [expanded, setExpanded] = useState(false);
  const chars = [...description];
  const long = chars.length > 18;
  return <div className="grid gap-2">
    <CardDescription className="wrap-anywhere">{long && !expanded ? chars.slice(0, 18).join("") + "…" : description}</CardDescription>
    {long && <Button size="xs" variant="link" className="w-fit px-0" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "收起" : "展开说明"}</Button>}
  </div>;
}

const reviewStates = {
  pending: "本轮结束时待复检", checked: "已重新抽帧", failed: "复检未通过", unapplied: "未应用",
};

export function Storyboard({ project, disabled, progress, flow, events, frames, save, tab, shot, selection, navigate, onShotChange }: {
  project: Project; disabled: boolean; progress: number; flow: ProjectFlow; events: ProductionEvent[]; frames: MotionSnapshot[];
  save: (plan: MotionPlan | MotionBrief) => void;
  tab: BoardTab; shot: number; selection?: { anchor?: "shots" | "summary" };
  navigate: (tab: BoardTab, shot?: number, anchor?: "shots" | "summary") => void; onShotChange: (shot: number) => void;
}) {
  const [sample, setSample] = useState(1);
  const [overview, setOverview] = useState(false);
  const [edit, setEdit] = useState<MotionPlan>();
  const [draft, setDraft] = useState<MotionBrief>();
  const [player, setPlayer] = useState<HTMLVideoElement | null>(null);
  const { plan, brief, artifact, stage } = project;
  const snapshots = flow.hasFrames ? artifact?.frames ?? frames : [];
  const film = stage === "complete" && project.video?.url ? project.video : undefined;
  const summary = useRef<HTMLDivElement>(null);
  const selectedShot = useRef<HTMLDivElement>(null);
  const active = shot;
  const anchorTime = brief?.shots[active]?.start;
  const lastPlayer = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    setOverview(false);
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
  if (stage === "planning") return <LoadingState label="导演正在设计视频" description="方案生成后，这里会展示每个镜头的画面和时长。" />;
  if (!plan && !brief) return <EmptyState icon={FilmSlateIcon} title="暂无制作计划"
    description="继续对话后，分镜和制作参数会显示在这里。" />;
  const format = brief ?? plan!;
  const { seconds, audio } = format;
  const { width, height } = motionDimensions(brief ? { ...brief, options: { fps: brief.fps } } : plan!);
  const cuts = brief ? [...brief.shots.map(shot => shot.start), seconds] : storyboardFrames(plan!).cuts;
  const stills = brief ? snapshots.filter((_, i) => i % 2 === 1).map(frame => frame.time) : storyboardFrames(plan!).stills;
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
  };
  const live = stage === "rendering";
  const activity = events.at(-1);
  const working = flow.workingShot;
  const detail = working !== undefined
    ? `${flow.rendering ? "按帧数估算，约" : "正在抽帧 · "}第 ${working + 1}/${names.length} 镜 · ${names[working]}`
    : flow.rendering ? undefined : activity?.detail;
  const changes = artifact?.revisions ?? project.draftRevisions ?? [];
  const previous = live ? events.slice(0, -1) : events;
  return <Tabs value={tab} onValueChange={value => navigate(value as BoardTab)} className="min-h-0 min-w-0 flex-1 gap-0">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4">
      <TabsList variant="line" aria-label="视频制作">
        <TabsTrigger value="plan">制作计划</TabsTrigger>
        {flow.hasProcess && <TabsTrigger value="process">制作过程</TabsTrigger>}
        {flow.hasVideo && <TabsTrigger value="video">{film ? "成片" : brief ? "工程抽帧" : "静态分镜"}</TabsTrigger>}
      </TabsList>
      <div className="flex flex-wrap items-center gap-2">
        {!live && <Button variant="outline" size="sm" disabled={disabled} onClick={() => brief ? setDraft(brief) : setEdit(plan)}>调整分镜</Button>}
        {film && artifact && brief && <Button variant="outline" size="sm" onClick={() => void exportProject(brief, artifact, project.images)}>下载工程</Button>}
        {film && <Button size="sm" onClick={() => void downloadMyAsset(film)}><DownloadSimpleIcon />导出视频</Button>}
      </div>
    </div>
    {live && <div className="grid min-w-0 gap-2 border-b px-4 py-3 xl:px-5">
      <div role="status" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
        <span className="flex items-center gap-2 font-medium"><Spinner />{flow.status}</span>
        <span className="text-xs text-muted-foreground">{flow.progressLabel}</span>
        {detail && (working !== undefined
          ? <Button size="sm" variant="link" className="h-auto min-w-0 max-w-full px-0" onClick={() => navigate("process", working, "shots")}>
            <span className="truncate">{detail}</span>
          </Button>
          : <span className="text-xs text-muted-foreground">{detail}</span>)}
      </div>
      {flow.rendering && <Progress value={progress} aria-label="成片制作进度" />}
    </div>}
    {brief && flow.hasProcess && <TabsContent value="process" className="flex min-h-0 min-w-0 flex-col data-[state=inactive]:hidden">
      <ScrollArea className="flex-1" contentClassName="mx-auto grid w-full max-w-5xl grid-cols-1 gap-3 p-3 sm:p-4 xl:px-5">
        {!live && !film && <div className="lg:hidden">
          <RunStatus status={stage === "cancelled" ? "cancelled" : "error"} title={flow.title}
            description={project.error || "制作已停止"} />
        </div>}
        <div ref={tab === "process" ? summary : undefined} className="grid min-w-0 gap-3">
          {changes.length > 0 && <Card size="sm" aria-label="审片修改">
            <CardContent className="grid min-w-0 gap-3">
              <h3 className="text-sm font-semibold">审片修改 · {changes.length} 次</h3>
              {changes.slice().reverse().map(({ note, files, state }, i) =>
                <Collapsible key={changes.length-i} defaultOpen={i === 0}>
                  <CollapsibleTrigger asChild>
                    <Button variant="ghost" size="sm" className="group/change h-auto w-full justify-start px-0">
                      <CaretDownIcon className="-rotate-90 group-aria-expanded/change:rotate-0" />
                      第 {changes.length-i} 次修改<Badge variant="secondary">{reviewStates[state]}</Badge>
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="grid gap-1 pt-1 text-sm wrap-anywhere">
                    <p className="leading-6">{note || "模型未提供文字说明。"}</p>
                    <p className="text-xs leading-5 text-muted-foreground">{files.length ? "改动文件 · " + files.join("、") : "工程文件没有变化"}</p>
                  </CollapsibleContent>
                </Collapsible>)}
            </CardContent>
          </Card>}
          {!changes.length && project.draftFiles && project.failedPhase === "reviewing" &&
            <CardDescription>这份草稿没有保存审片修改记录。继续制作时会先重新检查草稿。</CardDescription>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="mr-auto flex items-center gap-2 text-sm font-semibold">
              分镜时间线<Badge variant="secondary">{names.length} 镜</Badge>
            </h3>
            <span className="text-xs text-muted-foreground tabular-nums">{format.size} · {format.resolution} · {brief.fps} fps · {seconds} 秒</span>
          </div>
          <div className="@container/timeline grid min-w-0 grid-cols-1 gap-0.5">
            <div className="mb-2 flex min-w-0 gap-0.5 @md/timeline:hidden" aria-label="分镜时长">
              {brief.shots.map(({ start }, i) => <Button key={i} variant="outline" size="sm"
                aria-label={`第 ${i+1} 镜，${names[i]}，${(cuts[i+1]-start).toFixed(1)} 秒`} aria-pressed={active === i}
                style={{ flex: (cuts[i+1]-start) + " 1 0" }} className="min-w-5 px-0 tabular-nums"
                onClick={() => navigate("process", i, "shots")}>{i+1}</Button>)}
            </div>
            <div aria-hidden="true" className="hidden items-center gap-3 px-2.5 pb-1 text-xs text-muted-foreground tabular-nums @md/timeline:flex">
              <span className="w-5">#</span>
              <span className="basis-[32%]">镜头名称</span>
              <span className="flex flex-1 justify-between">
                <span>0s</span><span>{seconds / 2}s</span><span>{seconds}s</span>
              </span>
              <span className="w-21 text-right">起止时间</span>
              {flow.hasFrames && <span className="w-14 text-center">抽帧</span>}
            </div>
            {brief.shots.map(({ start, description }, i) => <Item key={i} ref={tab === "process" && i === active ? selectedShot : undefined}
              size="xs" data-item-surface data-current={i === active} className="min-w-0 flex-nowrap gap-1 p-0">
              <ItemContent className="min-w-0 gap-0">
                <button type="button" data-item-action aria-expanded={i === active}
                  className="flex w-full min-w-0 items-center gap-2 px-2.5 py-2 text-left @md/timeline:gap-3"
                  onClick={() => navigate("process", i, "shots")}>
                  <span className="w-5 shrink-0 text-xs text-muted-foreground tabular-nums">
                    {working === i ? <Spinner aria-label={flow.rendering ? "估算渲染位置" : "正在抽帧"} /> : String(i+1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium @md/timeline:flex-[0_0_32%]" title={names[i]}>{names[i]}</span>
                  <span aria-hidden="true" className="relative hidden h-px flex-1 bg-border @md/timeline:block">
                    <span className={cn("absolute top-1/2 h-2.5 min-w-px -translate-y-1/2", active === i ? "bg-foreground" : "bg-muted-foreground")}
                      style={{ left: start / seconds * 100 + "%", width: (cuts[i+1] - start) / seconds * 100 + "%" }} />
                  </span>
                  <span className="w-21 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{start.toFixed(1)} – {cuts[i+1].toFixed(1)}s</span>
                </button>
                {active === i && <p className="px-2.5 pb-3 pl-9.5 text-sm leading-6 wrap-anywhere text-muted-foreground @md/timeline:pl-10.5">{description}</p>}
              </ItemContent>
              {flow.hasFrames && <Button variant="ghost" size="sm" className="mr-2 h-auto shrink-0 p-0" aria-label={`查看第 ${i+1} 镜画面`} onClick={() => navigate("video", i, "shots")}>
                <img alt="" className="h-9 w-14 object-contain" src={snapshots[i*2+1].image} />
              </Button>}
            </Item>)}
          </div>
        </div>
        {previous.length > 0 && <Collapsible>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="group/log">
              <ClockCounterClockwiseIcon />执行记录<CaretDownIcon className="group-aria-expanded/log:rotate-180" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="grid gap-3 px-2 pt-3">
            <Trace aria-label="执行记录">
              {previous.map(({ phase, detail }, i) => <TraceLine key={i}>
                <TraceIcon><ClockCounterClockwiseIcon /></TraceIcon>
                <TraceTitle>{productionPhases[phase]?.replace(/^正在/, "")}</TraceTitle>
                {detail && <TraceDescription>{detail}</TraceDescription>}
              </TraceLine>)}
            </Trace>
          </CollapsibleContent>
        </Collapsible>}
      </ScrollArea>
    </TabsContent>}
    <TabsContent value="plan" className="flex min-h-0 min-w-0 flex-col data-[state=inactive]:hidden">
      <ScrollArea className="flex-1" contentClassName="mx-auto grid w-full max-w-5xl grid-cols-1 gap-6 p-4 sm:p-6">
        <div ref={tab === "plan" ? summary : undefined} className="grid min-w-0 gap-3">
          <h2 className="text-lg leading-7 font-semibold wrap-anywhere">{brief?.concept || project.concept || project.title}</h2>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline"><MonitorIcon />{format.size}</Badge>
            <Badge variant="outline"><ClockIcon />{seconds} 秒</Badge>
          </div>
          <p className="whitespace-pre-wrap leading-6 wrap-anywhere">{brief?.summary ?? project.summary}</p>
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="secondary" size="sm" className="group/details">制作说明与参数<CaretDownIcon className="group-aria-expanded/details:rotate-180" /></Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="grid gap-3 pt-4">
              {(brief?.direction || project.direction) && <p className="whitespace-pre-wrap leading-6 wrap-anywhere">{brief?.direction || project.direction}</p>}
              <div className="flex flex-wrap gap-2">
                {[width + " × " + height, ...settings].map(label => <Badge key={label} variant="secondary">{label}</Badge>)}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
        <div className="grid gap-4">
          <h3 className="text-sm font-semibold">分镜 · {names.length} 镜</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,12rem),1fr))] items-start gap-3">
            {names.map((_, i) => <Card key={i} ref={tab === "plan" && i === active ? selectedShot : undefined} size="sm" data-item-surface data-current={active === i} className="min-w-0">
              <CardContent className="grid gap-2">
                <button type="button" data-item-action className="flex justify-between gap-2 text-left" onClick={() => navigate("plan", i)}>
                  <strong className="wrap-anywhere">{String(i+1).padStart(2,"0")} {names[i]}</strong>
                  <span className="shrink-0 text-muted-foreground tabular-nums">{(cuts[i+1] - cuts[i]).toFixed(1)} 秒</span>
                </button>
                <SceneDetails description={descriptions[i]} />
              </CardContent>
            </Card>)}
          </div>
        </div>
      </ScrollArea>
    </TabsContent>
    <TabsContent value="video" className="flex min-h-0 min-w-0 flex-col data-[state=inactive]:hidden">
      <ScrollArea className="flex-1" contentClassName="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4 p-4 xl:p-6">
        <div ref={tab === "video" ? summary : undefined} className="grid min-w-0 grid-cols-1 gap-3">
        {film ? <>
          <MediaVideoPlayer videoRef={setPlayer} src={film.url} onPositionChange={syncShot}
            title={project.title} aspectRatio={width + " / " + height} className={overview ? "mx-auto max-h-[36dvh]" : "mx-auto max-h-[58dvh]"} />
          <div className="flex items-center justify-between gap-2 text-sm">
            <strong className="truncate">{active + 1} · {names[active]}</strong>
            <Button size="sm" variant="outline" aria-expanded={overview} onClick={() => setOverview(!overview)}>
              <SquaresFourIcon />{overview ? "收起分镜" : "查看全部分镜"}
            </Button>
          </div>
          {!overview && <div className="flex min-w-0 gap-1 overflow-x-auto">
            {names.map((_, i) => <Button key={i} size="sm" aria-label={`第 ${i+1} 镜，从 ${cuts[i].toFixed(1)} 秒开始`}
              style={{ flex: (cuts[i+1] - cuts[i]) + " 0 0" }} onClick={() => seek(cuts[i])}
              variant={i === active ? "secondary" : "outline"} aria-current={i === active ? "step" : undefined} className="min-w-max tabular-nums">
              {i+1} · {cuts[i].toFixed(1)}s
            </Button>)}
          </div>}
        </> : <>
          {brief && flow.hasFrames && <>
            <img alt={names[active]} className="mx-auto max-h-[42dvh] w-full object-contain" src={snapshots[2*active+sample].image} />
            <div className="flex flex-wrap items-center justify-center gap-2">
              {snapshots.slice(2*active,2*active+2).map((frame,i) => <Button key={i} variant="outline" size="sm" aria-pressed={i === sample}
                onClick={() => setSample(i)}>抽帧 {i+1} · {frame.time.toFixed(2)}s</Button>)}
            </div>
          </>}
          {plan && <Frame plan={plan} time={stills[active]} large />}
          <div className="grid gap-1">
            <strong className="wrap-anywhere">第 {active + 1} 镜 · {names[active]}</strong>
            <p className="text-sm wrap-anywhere text-muted-foreground">{descriptions[active]}</p>
          </div>
        </>}
        </div>
        {(overview || !film) && <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))]">
          {stills.map((time, i) => {
            return <Card key={i} data-item-surface data-current={i === active} className="min-w-0 py-0">
              <Button variant="ghost" data-item-action aria-pressed={active === i} className="h-auto w-full flex-col gap-2 p-0 pb-2" onClick={() => seek(film ? cuts[i] : time)}>
                {brief ? <img alt="" className="max-h-56 w-full object-contain" src={snapshots[i*2+1]?.image} /> : plan && <Frame plan={plan} time={time} />}
                <span className="max-w-full truncate px-2">{i+1} · {names[i]}</span>
              </Button>
            </Card>;
          })}
        </div>}
        {artifact && <Item variant="muted"><ItemContent><ItemTitle>{rendererLabels[artifact.renderer ?? "hyperframes"]} · 视觉审片 · 检查 {artifact.passes} 版</ItemTitle><ItemDescription>{artifact.review}</ItemDescription></ItemContent></Item>}
        {audio && plan && <Item variant="muted" size="xs"><MusicNotesIcon /><ItemContent><ItemTitle>{musicStyles[plan.options.music]} · {plan.options.bpm} BPM</ItemTitle></ItemContent><ItemDescription>音量 {plan.options.volume}%</ItemDescription></Item>}
      </ScrollArea>
    </TabsContent>
    {draft && <BriefDialog draft={draft} onChange={setDraft} close={() => setDraft(undefined)} save={() => { save(draft); setDraft(undefined); }} />}
    {edit && <MotionPlanDialog open setOpen={() => setEdit(undefined)} draft={edit} onChange={setEdit}
      onSave={() => { save(edit); setEdit(undefined); }} />}
  </Tabs>;
}
