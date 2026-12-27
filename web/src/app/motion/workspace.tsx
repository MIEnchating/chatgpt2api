import { ModelChangeHistory, ModelChangeTimeline } from "@/components/model-change-notice";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { FilmSlateIcon } from "@phosphor-icons/react/dist/csr/FilmSlate";
import { FilmStripIcon } from "@phosphor-icons/react/dist/csr/FilmStrip";
import { SquareIcon } from "@phosphor-icons/react/dist/csr/Square";
import { PlusCircleIcon } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { NotePencilIcon } from "@phosphor-icons/react/dist/csr/NotePencil";
import { SidebarSimpleIcon } from "@phosphor-icons/react/dist/csr/SidebarSimple";
import { TrashSimpleIcon } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { toast } from "sonner";
import { AgentQuestionSummary } from "@/components/agent/agent-question-summary";
import { AgentQuestionCard } from "@/components/agent/agent-question-card";
import { Confirmation } from "@/components/ai-elements/confirmation";
import { Conversation } from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { Plan } from "@/components/ai-elements/plan";
import { PromptInput, PromptInputFooter, PromptInputSubmit } from "@/components/ai-elements/prompt-input";
import { RunStatus } from "@/components/ai-elements/run-status";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { rendererLabels, type MotionRenderer } from "@/lib/motion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RelayTokenRequiredDialog } from "@/components/relay-token-required-dialog";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageError, PageErrorRetry } from "@/components/page-error";
import { EmptyState } from "@/components/ui/empty-state";
import { InputGroupTextarea } from "@/components/ui/input-group";
import { Card, CardContent } from "@/components/ui/card";
import { Item } from "@/components/ui/item";
import { Badge } from "@/components/ui/badge";
import { ContentLoading } from "@/components/page-loading";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { useReasoningChoice } from "@/lib/use-reasoning-choice";
import { ReasoningEffortPicker } from "@/components/reasoning-effort-picker";
import type { ModelReasoningEfforts, ReasoningEffort } from "@/lib/reasoning-effort";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import { fetchModelConfig, fetchImageGenerationPreferences } from "@/lib/api";
import { resolveConfiguredModel } from "@/lib/model-config-selection";
import { useRelayTokenPreferences } from "@/lib/use-relay-token-preferences";
import { cn } from "@/lib/utils";
import { deleteImageConversationHistoryItem, fetchImageConversationHistoryPage } from "@/services/api/image-conversations";
import { projectAssets, motionPreviewText, projectMessages, projectFlow, type BoardTab, type ProjectSummary } from "./project";
import { FilmVersion, HistoricalFilm, Inspiration, Storyboard } from "./storyboard";
import { inspiration } from "./inspiration";
import { ProjectAttachments } from "./project-attachments";
import { useProjectAssets } from "./use-project-assets";
import { useVideoProject } from "./use-video-project";

function ProjectMessage({ text, assistant }: { text: string; assistant: boolean }) {
  const [expanded, setExpanded] = useState(false);
  if (assistant || (text.length <= 72 && text.split("\n").length <= 3)) {
    return <BubbleContent className="whitespace-pre-wrap leading-6 wrap-anywhere">{text}</BubbleContent>;
  }
  return <BubbleContent className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
    <span className={cn("whitespace-pre-wrap leading-6 wrap-anywhere", !expanded && "line-clamp-2")}>{text}</span>
    <TooltipButton size="icon-xs" variant="ghost" tooltip={expanded ? "收起消息" : "展开消息"}
      aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <CaretRightIcon className={expanded ? "-rotate-90" : "rotate-90"} />
    </TooltipButton>
  </BubbleContent>;
}

function ProjectProblem({ title, reason, cancelled, children }: {
  title: string; reason: string; cancelled?: boolean; children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const preview = motionPreviewText(reason, 36);
  return <div className="[&_[data-slot=item-actions]]:basis-full [&_[data-slot=item-actions]]:justify-end">
    <RunStatus status={cancelled ? "cancelled" : "error"} title={title} description={expanded ? reason : preview}>
      {preview !== reason && <TooltipButton size="icon-sm" variant="ghost"
        tooltip={expanded ? "收起详情" : "查看详情"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <CaretRightIcon className={expanded ? "-rotate-90" : "rotate-90"} />
      </TooltipButton>}
      {children}
    </RunStatus>
  </div>;
}

function ProjectEditor({ id, sessionKey, onSaved, onStatus, initialPrompt, models, efforts, preference, defaultModel, sidebar, toggleSidebar, openProjects, newProject }: {
  id: string; sessionKey: string; onSaved: (item: ProjectSummary) => void; initialPrompt: string; onStatus: (status: string) => void;
  models: string[]; efforts: ModelReasoningEfforts; preference?: ReasoningEffort; defaultModel: string; sidebar: boolean; toggleSidebar: () => void; openProjects: () => void; newProject: () => void;
}) {
  const { project, modelDraft, modelChanges, setModelChanges, loading, issue, saving, running, events, planningText, renderSample, phase, workingShot, writingStep, frames, progress, queued, stopping, send, stop, render, retry } = useVideoProject(id, sessionKey, onSaved);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [rendererChoice, setRendererChoice] = useState<MotionRenderer>();
  const renderer = rendererChoice ?? project?.renderer ?? "hyperframes";
  const examples = inspiration[renderer];
  const [modelChoice, setModelChoice] = useState("");
  const reasoningChoice = useReasoningChoice(efforts, preference);
  const [showKey, setShowKey] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  const [historySelection, setHistorySelection] = useState<{ task: string; version: number }>();
  const flow = project && projectFlow(project, phase, project.artifact?.frames.length ?? frames.length, progress, queued, stopping, workingShot, planningText, writingStep);
  const [view, setView] = useState<{ task: string; tab: BoardTab; shot: number; anchor?: "shots" | "summary" }>();
  const selected = view?.task === project?.taskId ? view : undefined;
  const shot = selected?.shot ?? flow?.workingShot ?? 0;
  const unavailable = (selected?.tab === "video" && !flow?.hasVideo) || (selected?.tab === "process" && !flow?.hasProcess);
  useEffect(() => {
    if (unavailable) setView(undefined);
  }, [unavailable]);
  const requestedTab = unavailable ? undefined : selected?.tab;
  const tab = requestedTab ?? flow?.tab ?? "plan";
  const status = issue ? "同步失败" : flow?.status ?? "";
  const listStatus = running && !issue ? "制作中" : status;
  useEffect(() => { onStatus(listStatus); }, [onStatus, listStatus]);
  const task = project?.taskId;
  const defaultTab = flow?.tab;
  useEffect(() => {
    if (!task || !defaultTab) return;
    setView(prev => prev?.task === task && defaultTab === "video" ? { task, tab: defaultTab, shot: prev.shot } : undefined);
  }, [task, defaultTab]);
  function navigate(next: BoardTab, index = shot, anchor?: "shots" | "summary") {
    if (!project) return;
    setHistorySelection(undefined);
    setView({ task: project.taskId, tab: next, shot: index, anchor });
    setShowBoard(true);
  }
  const input = useRef<HTMLTextAreaElement>(null);
  const { routeForModel, nextTokenNameForModel, refreshTokenModels } = useRelayTokenPreferences();
  const model = resolveConfiguredModel(models, modelChoice, project?.model, defaultModel);
  const saved = project?.model === model ? project.reasoningEffort : undefined;
  const choice = reasoningChoice(model, saved);
  const { levels, value: effort } = choice;
  const media = useProjectAssets(projectAssets(project), running || saving || !!issue);
  const busy = running || saving || !!issue || media.uploading;
  const stage = project?.stage;
  const compare = (stage === "complete" || project?.failedStage === "rendering") && project?.brief && renderer !== (project.renderer ?? "hyperframes");
  const canReview = (stage === "review" || compare) && project && (project.brief ?? project.plan);
  const choose = (value: string) => {
    setPrompt(value);
    input.current?.focus({ preventScroll: true });
    input.current?.scrollIntoView({ block: "nearest" });
  };

  function submit(text: string, confirm = false, answers?: string[]) {
    if (busy || !model || (confirm && media.changed)) return;
    const message = text.trim() || (media.changed ? "请根据当前素材重新设计制作计划。" : "");
    if (!message) return;
    if (Array.from(message).length > 2000) {
      toast.error("回答合计不能超过 2000 字，请精简后发送");
      return;
    }
    const route = routeForModel("text", model);
    if (route.status === "missing-selection") return setShowKey(true);
    if (route.status !== "ready") {
      refreshTokenModels();
      toast.info(route.status === "loading" ? "正在读取可用模型，请稍候" : "当前 Key 无法使用这个模型，请切换模型或检查设置");
      return;
    }
    const tokenName = nextTokenNameForModel("text", model);
    if (confirm && canReview) {
      setShowBoard(true);
      void render(canReview, true, { model, tokenName, reasoningEffort: effort, renderer });
      return;
    }
    void send(message, model, tokenName, effort, media.assets, renderer, answers);
    setPrompt("");
    return true;
  }

  if (loading) return <ContentLoading label="正在打开视频项目" className="flex-1" />;
  const messages = project && projectMessages(project, historySelection);
  const question = messages?.pending;
  const preview = messages?.preview;
  const hasBoard = !question || !!preview;
  const boardOpen = !!preview || (showBoard && !question);
  const enginePicker = (
    <Select value={renderer} disabled={busy || !!project?.plan && !project.brief} onValueChange={value => setRendererChoice(value as MotionRenderer)}>
      <SelectTrigger className={cn("w-auto shrink-0", project && "max-sm:gap-1 max-sm:px-1.5")} aria-label="动画引擎" data-tooltip={rendererLabels[renderer]}>
        {project && <FilmStripIcon className="sm:hidden" />}
        <span className={project ? "max-sm:sr-only" : undefined}><SelectValue /></span>
      </SelectTrigger>
      <SelectContent side="top" align="start">
        {Object.entries(rendererLabels).map(([value, name]) => <SelectItem key={value} value={value}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
  const modelControls = <>
    {!project && enginePicker}
    <ReasoningEffortPicker id="director-model" label="导演模型" model={model} choice={choice} disabled={busy}
      selection={{ models, onModelChange: setModelChoice }} className="max-w-[min(55%,18rem)]" />
  </>;
  const composer = (
    <PromptInput {...media.handlers}>
      {media.thumbnails}
      <InputGroupTextarea ref={input} rows={3} className={cn(
        "max-h-[25dvh] flex-none [@media(max-height:540px)]:min-h-14 [@media(max-height:540px)]:max-h-24",
        project ? "min-h-24" : "min-h-24 px-3 pt-3 md:text-base",
      )} maxLength={2000} value={prompt} onChange={e => setPrompt(e.target.value)}
        aria-label="视频描述" placeholder={running ? "可以先写下修改意见，制作结束后发送…" : media.assets.some(a => a.kind === "video") ? "例如，截取视频1的精彩片段，加上标题和字幕…" : media.assets.some(a => a.kind === "audio") ? "例如，用音频1做背景音乐，开头淡入，结尾淡出…" : project ? "描述想调整的地方…" : examples.placeholder}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit(prompt);
          }
        }} />
      <PromptInputFooter className={cn("gap-1.5", !project && "flex-wrap")}>
        {media.picker}
        {modelControls}
        {running ? <TooltipButton size="icon" variant="outline" tooltip="停止制作" disabled={stopping || saving || progress >= 100} onClick={() => void stop()}>{stopping ? <Spinner /> : <SquareIcon weight="fill" />}</TooltipButton>
          : <PromptInputSubmit disabled={busy || !model || (!prompt.trim() && !media.changed)} aria-label={project ? "发送" : "开始创作"} onClick={() => submit(prompt)}
            size={project ? "icon-sm" : "sm"} className={cn(!project && "h-8 px-4", !project && levels.length > 0 && "max-sm:w-8 max-sm:px-0")}>
            {!project && <span className={levels.length ? "max-sm:hidden" : undefined}>开始创作</span>}<ArrowUpIcon />
          </PromptInputSubmit>}
      </PromptInputFooter>
    </PromptInput>
  );
  const lastRecord = messages?.records.at(-1)?.id ?? "";
  return <ModelChangeTimeline draft={modelDraft} changes={modelChanges} onRecord={change => {
    setModelChanges(current => [...(current ?? []), { ...change, afterId: lastRecord }]);
  }}>
  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    <header className="flex min-h-12 shrink-0 items-center gap-1 border-b px-page py-1 sm:min-h-14 sm:gap-2">
      <TooltipButton size="icon" className="hidden lg:inline-flex" tooltip={sidebar ? "收起项目侧栏" : "展开项目侧栏"}
        aria-expanded={sidebar} aria-controls="motion-project-sidebar" onClick={toggleSidebar}>
        <SidebarSimpleIcon className="size-5" />
      </TooltipButton>
      <TooltipButton size="icon" className="lg:hidden" tooltip="项目列表" onClick={openProjects}><ClockCounterClockwiseIcon /></TooltipButton>
      <TooltipButton size="icon" className="lg:hidden" tooltip="新建项目" onClick={newProject}><PlusCircleIcon /></TooltipButton>
      <h1 data-tooltip={project?.title} className="min-w-0 flex-1 truncate text-sm font-semibold">{project?.title || "代码动画"}</h1>
      {project && !!messages?.history.length && <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" aria-label="历史成片" className="max-sm:px-1.5">
            <ClockCounterClockwiseIcon /><span className="hidden sm:inline">历史成片</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12} className="w-[min(23rem,calc(100vw-1.5rem))]">
          <DropdownMenuLabel className="flex items-center justify-between px-2 py-2">
            历史成片<Badge variant="secondary">{messages.history.length}</Badge>
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup value={String(preview?.version ?? "")}
            onValueChange={value => setHistorySelection({ task: project.taskId, version: Number(value) })}>
            {messages.history.toReversed().map((video, index) => {
              const version = messages.history.length - index;
              return <DropdownMenuRadioItem key={version} value={String(version)} textValue={video.title}
                className="gap-3 pl-2" aria-label={`第 ${version} 版，${video.title}`}>
                <FilmVersion video={video} version={version} />
              </DropdownMenuRadioItem>;
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>}
      {media.library}
      {project && enginePicker}
      {project && !question && <Button variant="outline" className="lg:hidden max-sm:px-2" onClick={() => {
        setHistorySelection(undefined);
        setShowBoard(!boardOpen);
      }}>
        {boardOpen ? "返回对话" : "计划与成片"}
      </Button>}
    </header>
    <RelayTokenRequiredDialog kind="text" open={showKey} onOpenChange={setShowKey} />
    {!project && !issue ? (
      <ScrollArea className="flex-1" contentClassName="mx-auto w-full max-w-5xl px-5 pt-[clamp(1.5rem,6dvh,4rem)] pb-8 sm:px-10 md:pt-[clamp(2rem,12dvh,9rem)]">
        <section aria-label="新建视频" className="grid gap-6 sm:gap-8">
          <div className="grid gap-3 text-center">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl lg:text-4xl">想做一条什么视频？</h2>
            <p className="text-sm leading-6 text-balance text-muted-foreground">
              说说你的想法，先看制作计划。<br className="sm:hidden" />确认后，模型编写动画并审片，由你的浏览器导出 MP4。
            </p>
          </div>
          <ModelChangeHistory />
          {composer}
        </section>
        <Inspiration examples={examples} choose={choose} />
      </ScrollArea>
    ) : (
      <div className={cn("grid min-h-0 flex-1 grid-cols-1 grid-rows-1", hasBoard && "lg:grid-cols-[clamp(22rem,36%,30rem)_minmax(0,1fr)]")}>
        <section aria-label="视频对话" className={cn("min-h-0 min-w-0 flex-col lg:flex", hasBoard && "lg:border-r", boardOpen ? "hidden" : "flex")}>
          <Conversation aria-label="项目对话" contentClassName={cn("gap-5 p-4 sm:p-5", question && "mx-auto w-full max-w-2xl sm:py-8")}>
            {lastRecord && <ModelChangeHistory />}
            {project && messages?.records.map(turn => <Fragment key={turn.id}>
            <Message from={turn.role} role="group" aria-label={turn.role === "user" ? "用户" : "助手"}>
              <MessageContent>
                {!!turn.images?.length && <ProjectAttachments assets={turn.images} />}
                {turn.responses?.length ? turn.responses.map((response, i) => <AgentQuestionSummary key={i} {...response} />)
                  : turn.video && turn.version ? <Item size="sm" variant="muted" data-item-surface data-current={preview?.video === turn.video} className="p-0">
                  <Button data-item-action variant="ghost" className="h-auto w-full min-w-0 justify-start gap-3 p-3" aria-label={turn.content + " " + turn.video.title}
                    aria-controls="motion-board" onClick={() => {
                      if (!turn.current && turn.version) setHistorySelection({ task: project.taskId, version: turn.version });
                      else navigate("video");
                    }}>
                    <FilmVersion video={turn.video} current={turn.current} version={turn.version} />
                    <CaretRightIcon />
                  </Button>
                </Item> : <Bubble variant={turn.role === "user" ? "muted" : "ghost"} className="max-w-[94%]">
                  <ProjectMessage text={turn.content} assistant={turn.role === "assistant"} />
                </Bubble>}
              </MessageContent>
            </Message>
            {turn.id !== lastRecord && <ModelChangeHistory afterId={turn.id} />}
            </Fragment>)}
            {flow && !question && running && <Card size="sm">
              <CardContent>
                <Plan steps={flow.steps} progressLabel={flow.progressLabel} running={running}
                  explanation="" summary={status} renderStep={(_step, i, line) => {
                    const target = flow.targets[i];
                    const current = i === flow.current;
                    const activity = flow.workingShot !== undefined ? `${flow.workingShot + 1}/${project?.brief?.shots.length} 镜`
                      : flow.activePhase && i >= 2 ? status : "";
                    if (!target) return <div className="flex min-h-8 items-center px-2">{line}</div>;
                    return <Item data-item-surface data-current={current} size="xs" className="flex-col items-stretch gap-0 p-0">
                      <Button variant="ghost" data-item-action className="w-full min-w-0 justify-between px-2"
                        aria-current={current ? "step" : undefined} aria-controls="motion-board"
                        onClick={() => navigate(target, current ? flow.workingShot ?? shot : shot, "summary")}>
                        {line}
                        {current && activity && <span className="ml-auto truncate text-xs text-muted-foreground tabular-nums">{activity}</span>}
                        <CaretRightIcon />
                      </Button>
                      {current && flow.rendering && <Progress aria-label="视频渲染进度" value={progress} />}
                    </Item>;
                  }} />
              </CardContent>
            </Card>}
            {question && <Message key={question.id} from="assistant">
              <MessageContent>
                <div {...media.handlers} className="grid min-w-0 gap-2">
                  {media.thumbnails}
                  <AgentQuestionCard
                    questions={project?.questions ?? [{ question: question.content, options: [...(project?.choices ?? []), "你来定，先看计划"] }]}
                    busy={busy}
                    submitDisabled={!model}
                    allowEmpty={media.changed}
                    maxLength={2000}
                    onAnswer={answers => submit(answers.length === 1 ? answers[0] : answers.map((answer, i) => `${i + 1}. ${answer}`).join("\n"), false, answers) === true}
                  />
                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                    {media.picker}{modelControls}
                  </div>
                </div>
              </MessageContent>
            </Message>}
            {canReview && media.changed && <Button disabled={busy || !model} onClick={() => submit(prompt)}>按新素材更新计划</Button>}
            {canReview && !media.changed && <Confirmation confirmation busy={busy} icon={FilmSlateIcon}
              title={compare ? "切换引擎制作" : "分镜计划已就绪"}
              description={compare ? "沿用分镜，重新调用模型。请先下载原工程。" : "制作时请保持此页面打开。"}>
              <div className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-2">
                <Button variant="outline" onClick={() => navigate("plan")}>查看分镜</Button>
                <Button disabled={busy || !model} onClick={() => submit(project.prompt, true)}>
                  {compare ? "用 " + rendererLabels[renderer] + " 重做" : "确认并制作"}
                </Button>
              </div>
            </Confirmation>}
            {project?.failedStage && !compare && <ProjectProblem key={project.taskId} cancelled={stage === "cancelled"}
              reason={project.error || (project.failedStage === "planning" ? "可重新规划" : project.artifact ? "审片结果已保留" : project.draftFiles ? "草稿已保存" : "分镜计划已保留")}
              title={stage === "cancelled" ? "已停止" : project.failedStage === "planning" ? "规划失败" : project.artifact ? "导出失败" : "制作失败"}>
              {!!project.draftRevisions?.length && <Button size="sm" variant="outline" onClick={() => navigate("process", shot, "summary")}>查看审片修改</Button>}
              <Button size="sm" variant="outline" disabled={busy || media.changed} onClick={retry}>
                {project.artifact ? "重新导出" : project.draftFiles ? "从草稿继续" : project.failedStage === "rendering" && project.brief ? "按计划重试" : "重试"}
              </Button>
            </ProjectProblem>}
            {issue && <ProjectProblem key={issue} title="项目同步失败" reason={issue}>
              <Button size="sm" variant="outline" onClick={() => window.location.reload()}>重新加载</Button>
            </ProjectProblem>}
            <ModelChangeHistory afterId={lastRecord} />
          </Conversation>
          {!question && <div className="grid shrink-0 grid-cols-1 gap-3 px-4 pb-4 sm:px-5 sm:pb-5">
            {(stage === "review" || stage === "complete") && !prompt && (
              <Suggestions>
                <Suggestion disabled={busy} onClick={choose} suggestion="保留画面风格和时长，加快开头节奏，把更多时间留给最后的主体展示。">调整节奏</Suggestion>
                {project?.brief?.size !== "9:16" && <Suggestion disabled={busy} onClick={choose} suggestion="改成 9:16 竖屏，重新安排主体、字幕和留白，保持原有内容和时长。">改成竖屏</Suggestion>}
                <Suggestion disabled={busy} onClick={choose} suggestion="换个风格，保留原始需求、时长和画幅，先给我三个和上一版明显不同的美术方向。选好后先看计划。">换个风格</Suggestion>
              </Suggestions>
            )}
            {composer}
          </div>}
        </section>
        {hasBoard && <section id="motion-board" aria-label="视频工作区" className={cn("min-h-0 min-w-0 flex-col lg:flex", boardOpen ? "flex" : "hidden")}>
          {preview ? <HistoricalFilm key={preview.version} {...preview} current={stage === "complete"}
            onBack={() => stage === "complete" ? navigate("video") : setHistorySelection(undefined)} />
            : project && flow && <Storyboard project={project} flow={flow} events={events} renderSample={renderSample} frames={frames} progress={progress} disabled={busy || media.changed}
            tab={tab} shot={shot} selection={selected} navigate={navigate}
            onShotChange={index => setView(prev => ({ task: project.taskId, tab: prev?.tab ?? tab, shot: index }))} save={plan => { void render(plan, false); setShowBoard(false); }} />}
        </section>}
      </div>
    )}
  </div>
  </ModelChangeTimeline>;
}

export function Workspace({ sessionKey }: { sessionKey: string }) {
  const location = useLocation();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [status, setStatus] = useState("");
  const [cursor, setCursor] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const pageRequest = useRef<AbortController | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [preference, setPreference] = useState<ReasoningEffort>();
  const [efforts, setEfforts] = useState<ModelReasoningEfforts>({});
  const [defaultModel, setDefaultModel] = useState("");
  const [sidebar, setSidebar] = useState(true);
  const [projectsOpen, setProjectsOpen] = useState(false);
  useEffect(() => {
    const desktop = matchMedia("(min-width: 64rem)");
    const closeProjects = () => setProjectsOpen(false);
    desktop.addEventListener("change", closeProjects);
    return () => desktop.removeEventListener("change", closeProjects);
  }, []);
  const [target, setTarget] = useState<ProjectSummary>();
  const [deleting, setDeleting] = useState(false);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const storageKey = "video-project:" + sessionKey;
  const [opened, setOpened] = useState(() => {
    const prompt = String(location.state?.prompt || "");
    let id = "";
    try {
      if (!prompt) id = sessionStorage.getItem(storageKey) || "";
    } catch {
      // The project list remains available when browser storage is blocked.
    }
    return { id, key: 0, prompt };
  });
  const [active, setActive] = useState(opened.id);
  const selectProject = useCallback((id: string) => {
    setActive(id);
    try {
      sessionStorage.setItem(storageKey, id);
    } catch {
      // Remembering the selection is independent of saving the project.
    }
  }, [storageKey]);
  useEffect(() => {
    if (location.state?.prompt) window.history.replaceState({ ...window.history.state, usr: null }, "");
  }, [location.state]);

  const onSaved = useCallback((item: ProjectSummary) => {
    setProjects(list => [{ id: item.id, title: item.title, updatedAt: item.updatedAt }, ...list.filter(row => row.id !== item.id)]);
    selectProject(item.id);
  }, [selectProject]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([fetchModelConfig(), fetchImageGenerationPreferences(), fetchImageConversationHistoryPage({ workspace: "motion", limit: 40, signal: controller.signal })])
      .then(([{ config }, { preferences }, list]) => {
        if (controller.signal.aborted) return;
        setProjects((list.items ?? []) as ProjectSummary[]);
        setCursor(list.next_cursor || "");
        setModels(config.text_models);
        setEfforts(config.text_reasoning_efforts);
        setPreference(preferences.default_text_reasoning_effort);
        setDefaultModel(resolveConfiguredModel(config.text_models, preferences.default_text_model, config.default_text_model));
      }).catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setPending(false); });
    return () => {
      controller.abort();
      pageRequest.current?.abort();
      pageRequest.current = null;
    };
  }, [sessionKey]);

  function open(id: string) {
    setProjectsOpen(false);
    if (id && active === id) return;
    setStatus("");
    selectProject(id);
    setOpened(prev => ({ id, key: prev.key + 1, prompt: "" }));
  }

  async function more() {
    if (!cursor || pageRequest.current) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoadingMore(true);
    try {
      const list = await fetchImageConversationHistoryPage({ workspace: "motion", cursor, limit: 40, signal: controller.signal });
      if (controller.signal.aborted) return;
      setProjects(prev => {
        const ids = new Set(prev.map(item => item.id));
        return [...prev, ...((list.items ?? []) as ProjectSummary[]).filter(item => !ids.has(item.id))];
      });
      setCursor(list.next_cursor || "");
    } catch {
      if (!controller.signal.aborted) toast.error("项目列表加载失败，请重试");
    } finally {
      if (pageRequest.current === controller) {
        pageRequest.current = null;
        setLoadingMore(false);
      }
    }
  }

  async function remove() {
    if (!target) return;
    setDeleting(true);
    try {
      await deleteImageConversationHistoryItem(target.id, { workspace: "motion" });
      pageRequest.current?.abort();
      pageRequest.current = null;
      setLoadingMore(false);
      setProjects(prev => prev.filter(p => p.id !== target.id));
      if (target.id === active) open("");
      setTarget(undefined);
    } catch { toast.error("删除项目失败"); }
    finally { setDeleting(false); }
  }

  if (pending) return <ContentLoading label="正在加载代码动画" />;
  if (error) {
    return (
      <PageError icon={FilmSlateIcon} title="无法加载代码动画" description={error}>
        <PageErrorRetry onClick={() => window.location.reload()} />
      </PageError>
    );
  }
  const projectList = <>
    <Button variant="outline" className="mb-1 w-full justify-start" onClick={() => open("")}>
      <NotePencilIcon />新建项目
    </Button>
    <ScrollArea className="flex-1" contentClassName="flex flex-col gap-1">
      {!projects.length && <EmptyState compact title="还没有视频项目" description="发送第一条消息后会自动保存。" />}
      {projects.map(item => {
        const current = active === item.id;
        return <Item key={item.id} size="xs" data-item-surface data-current={current} className="min-w-0 flex-nowrap gap-1 py-0 pr-1 pl-0">
          <TooltipHint content={item.title} side="right" sideOffset={44}>
            <Button type="button" variant="ghost" data-item-action aria-current={current || undefined}
              className="h-9 min-w-0 flex-1 justify-start gap-1.5 px-2 text-left font-normal" onClick={() => open(item.id)}>
              <span className="min-w-0 flex-1 truncate">{item.title}</span>
              {current && status && (status === "制作中"
                ? <Spinner aria-label="制作中" className="size-3.5 motion-reduce:animate-none" />
                : <span className="shrink-0 text-xs text-muted-foreground">{status}</span>)}
            </Button>
          </TooltipHint>
          <TooltipButton size="icon-xs" className="pointer-fine:opacity-0 pointer-fine:group-hover/item:opacity-100 pointer-fine:group-focus-within/item:opacity-100"
            tooltip="删除项目" aria-label={`删除项目：${item.title}`} onClick={() => setTarget(item)}><TrashSimpleIcon /></TooltipButton>
        </Item>;
      })}
      {cursor && <Button variant="ghost" size="sm" disabled={loadingMore} onClick={() => void more()}>
        {loadingMore && <Spinner />}
        {loadingMore ? "正在加载" : "加载更多"}
      </Button>}
    </ScrollArea>
  </>;
  return <div className={cn("relative grid h-full min-h-0 min-w-0 flex-1 grid-cols-1 overflow-hidden [--studio-sidebar-width:14.5rem] transition-[grid-template-columns] duration-200 ease-out motion-reduce:transition-none lg:grid-cols-[0px_minmax(0,1fr)] xl:[--studio-sidebar-width:15.5rem]",
    sidebar && "lg:grid-cols-[var(--studio-sidebar-width)_minmax(0,1fr)]")}>
    <aside id="motion-project-sidebar" aria-label="视频项目" aria-hidden={!sidebar} inert={!sidebar}
      className="hidden h-full min-h-0 overflow-hidden lg:block">
      <div className={cn("flex h-full w-(--studio-sidebar-width) flex-col gap-2 border-r px-3 pt-2 pb-3 transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none",
        !sidebar && "-translate-x-3 opacity-0")}>
        <h2 className="flex min-h-10 shrink-0 items-center gap-2 px-1.5 text-base font-semibold">
          <FilmSlateIcon className="size-5" />视频项目
          <Badge variant="secondary" className="tabular-nums">{projects.length}{cursor && "+"}</Badge>
        </h2>
        {projectList}
      </div>
    </aside>
    <Dialog open={projectsOpen} onOpenChange={setProjectsOpen}>
      <DialogContent className="flex h-[min(82dvh,760px)] w-[92vw] max-w-[460px] flex-col overflow-hidden sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>视频项目</DialogTitle>
          <DialogDescription className="sr-only">选择和管理视频项目。</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-4 sm:px-6">
          {projectList}
        </div>
      </DialogContent>
    </Dialog>
    <ProjectEditor key={opened.key} id={opened.id} sessionKey={sessionKey} onSaved={onSaved} onStatus={setStatus} models={models} efforts={efforts} preference={preference} defaultModel={defaultModel} initialPrompt={opened.prompt} sidebar={sidebar} toggleSidebar={() => setSidebar(open => !open)} openProjects={() => setProjectsOpen(true)} newProject={() => open("")} />
    <ConfirmDialog open={!!target} onOpenChange={value => { if (!value) setTarget(undefined); }} title="删除视频项目"
      description={target && `删除「${target.title}」的对话和计划？已保存到资产库的成片会保留。`}
      destructive confirmLabel="删除" busy={deleting} onConfirm={() => void remove()} />
  </div>;
}
