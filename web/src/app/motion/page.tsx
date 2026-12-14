import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { FilmSlateIcon } from "@phosphor-icons/react/dist/csr/FilmSlate";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { SidebarSimpleIcon } from "@phosphor-icons/react/dist/csr/SidebarSimple";
import { TrashSimpleIcon } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { toast } from "sonner";
import { CanvasAgentAnswerInput } from "@/app/canvas/canvas-agent-answer-input";
import { downloadMyAsset } from "@/app/assets/asset-media";
import { Confirmation } from "@/components/ai-elements/confirmation";
import { Conversation } from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { Plan } from "@/components/ai-elements/plan";
import { PromptInput, PromptInputFooter, PromptInputSubmit } from "@/components/ai-elements/prompt-input";
import { RunStatus } from "@/components/ai-elements/run-status";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { ModelPicker } from "@/components/model-picker";
import { RelayTokenRequiredDialog } from "@/components/relay-token-required-dialog";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { InputGroupTextarea } from "@/components/ui/input-group";
import { Item, ItemContent, ItemTitle } from "@/components/ui/item";
import { LoadingState } from "@/components/ui/loading-state";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { reasoningEffortLabels, selectedReasoningEffort, type ModelReasoningEfforts, type ReasoningEffort } from "@/lib/reasoning-effort";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import { fetchModelConfig, fetchImageGenerationPreferences } from "@/lib/api";
import { resolveConfiguredModel } from "@/lib/model-config-selection";
import { useAuthGuard } from "@/lib/use-auth-guard";
import { useRelayTokenPreferences } from "@/lib/use-relay-token-preferences";
import { cn } from "@/lib/utils";
import { deleteImageConversationHistoryItem, fetchImageConversationHistoryPage } from "@/services/api/image-conversations";
import { projectMessages, projectFlow, shotName, type BoardTab, type ProjectSummary } from "./project";
import { Inspiration, Storyboard } from "./storyboard";
import { useProjectImages } from "./use-project-images";
import { useVideoProject } from "./use-video-project";

function ProjectEditor({ id, sessionKey, onSaved, onStatus, initialPrompt, models, efforts, defaultModel, sidebar, openProjects, newProject }: {
  id: string; sessionKey: string; onSaved: (item: ProjectSummary) => void; initialPrompt: string; onStatus: (status: string) => void;
  models: string[]; efforts: ModelReasoningEfforts; defaultModel: string; sidebar: boolean; openProjects: () => void; newProject: () => void;
}) {
  const { project, loading, issue, saving, running, events, phase, frames, progress, queued, stopping, send, stop, render, retry } = useVideoProject(id, sessionKey, onSaved);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [modelChoice, setModelChoice] = useState("");
  const [choices, setChoices] = useState<Record<string, ReasoningEffort>>({});
  const [showKey, setShowKey] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  const flow = project && projectFlow(project, phase, project.artifact?.frames.length ?? frames.length, progress, queued, stopping);
  const [view, setView] = useState<{ task: string; tab: BoardTab; shot: number; anchor?: "shots" | "summary" }>();
  const selected = view?.task === project?.taskId ? view : undefined;
  const shot = selected?.shot ?? 0;
  const tab = selected?.tab ?? flow?.tab ?? "plan";
  const status = issue ? "同步失败" : flow?.status ?? "";
  const listStatus = running && !issue ? "制作中" : status;
  useEffect(() => { onStatus(listStatus); }, [onStatus, listStatus]);
  const task = project?.taskId;
  const defaultTab = flow?.tab;
  useEffect(() => {
    if (!task || !defaultTab) return;
    setView(prev => ({ task, tab: defaultTab, shot: prev?.task === task ? prev.shot : 0 }));
  }, [task, defaultTab]);
  function navigate(next: BoardTab, index = shot, anchor?: "shots" | "summary") {
    if (!project) return;
    setView({ task: project.taskId, tab: next, shot: index, anchor });
    setShowBoard(true);
  }
  const input = useRef<HTMLTextAreaElement>(null);
  const { routeForModel, nextTokenNameForModel, refreshTokenModels } = useRelayTokenPreferences();
  const model = resolveConfiguredModel(models, modelChoice, project?.model, defaultModel);
  const levels = Object.hasOwn(efforts, model) ? efforts[model] : [];
  const saved = project?.model === model ? project.reasoningEffort : undefined;
  const effort = selectedReasoningEffort(levels, choices[model] ?? saved);
  const media = useProjectImages(project?.images, running || saving || !!issue);
  const busy = running || saving || !!issue || media.uploading;
  const stage = project?.stage;
  const canReview = project?.stage === "review" && (project.brief ?? project.plan);
  const choose = (value: string) => {
    setPrompt(value);
    input.current?.focus({ preventScroll: true });
    input.current?.scrollIntoView({ block: "nearest" });
  };

  function submit(text: string, confirm = false) {
    if (busy || !model || (confirm && media.changed)) return;
    const message = text.trim() || (media.changed ? "请根据当前素材重新设计制作计划。" : "");
    if (!message) return;
    const route = routeForModel("text", model);
    if (route.status === "missing-selection") return setShowKey(true);
    if (route.status !== "ready") {
      refreshTokenModels();
      toast.info(route.status === "loading" ? "正在读取可用模型，请稍候" : "当前 Key 无法使用这个模型，请切换模型或检查设置");
      return;
    }
    const tokenName = nextTokenNameForModel("text", model);
    if (confirm && canReview) {
      void render(canReview, true, { model, tokenName, reasoningEffort: effort });
      return;
    }
    void send(message, model, tokenName, effort, media.images);
    setPrompt("");
  }

  if (loading) return <LoadingState label="正在打开视频项目" className="flex-1" />;
  const messages = project && projectMessages(project);
  const question = messages?.pending;
  const modelControls = <>
    {levels.length > 0 && <Select value={effort} disabled={busy}
      onValueChange={value => setChoices(prev => ({ ...prev, [model]: selectedReasoningEffort(levels, value) }))}>
      <SelectTrigger className="w-auto shrink-0" aria-label="思考等级">
        <span>思考</span><SelectValue />
      </SelectTrigger>
      <SelectContent side="top" align="end">
        <SelectGroup>
          <SelectLabel>思考等级</SelectLabel>
          <SelectItem value="auto">自动</SelectItem>
          {levels.map(level => <SelectItem key={level} value={level}>{reasoningEffortLabels[level]}</SelectItem>)}
        </SelectGroup>
      </SelectContent>
    </Select>}
    {models.length ? <div className="min-w-0 max-w-[65%]">
      <ModelPicker id="director-model" label="导演模型" value={model} options={models.map(value => ({ value, label: value }))} onValueChange={setModelChoice} disabled={busy} />
    </div> : <span className="text-xs text-muted-foreground">尚未配置文本模型</span>}
  </>;
  const composer = (
    <PromptInput {...media.handlers}>
      {media.thumbnails}
      <InputGroupTextarea ref={input} rows={3} className={cn("max-h-[25dvh]", !project && "min-h-24 px-4 pt-4 md:text-base")} maxLength={2000} value={prompt} onChange={e => setPrompt(e.target.value)}
        aria-label="视频描述" placeholder={project ? "继续对话，或说说想调整的地方…" : "比如，做一段咖啡店开业短片，让杯口的热气慢慢变成「早安」…"}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit(prompt);
          }
        }} />
      <PromptInputFooter className={cn("flex-wrap justify-end gap-2", !project && "px-3 pb-3")}>
        {media.picker}
        {modelControls}
        {running ? <Button size="sm" variant="outline" disabled={stopping || saving || progress >= 100} onClick={() => void stop()}>停止</Button>
          : <PromptInputSubmit disabled={busy || !model || (!prompt.trim() && !media.changed)} aria-label={project ? "发送" : "开始创作"} onClick={() => submit(prompt)}
            size={project ? "icon-sm" : "sm"} className={cn("ml-0", !project && "h-8 px-4", !project && levels.length > 0 && "max-sm:w-8 max-sm:px-0")}>
            {!project && <span className={levels.length ? "max-sm:hidden" : undefined}>开始创作</span>}<ArrowUpIcon />
          </PromptInputSubmit>}
      </PromptInputFooter>
    </PromptInput>
  );
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:pr-5">
      {!sidebar && <TooltipButton tooltip="项目列表" onClick={openProjects}><SidebarSimpleIcon className="size-5" /></TooltipButton>}
      <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{project?.title || "视频工作室"}</h1>
      {project && !question && <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setShowBoard(!showBoard)}>
        {showBoard ? "返回对话" : "计划与成片"}
      </Button>}
      <Button variant="outline" aria-label="新建项目" onClick={newProject}>
        <PlusIcon /><span className={project ? "hidden sm:inline" : undefined}>新建项目</span>
      </Button>
    </header>
    <RelayTokenRequiredDialog kind="text" open={showKey} onOpenChange={setShowKey} />
    {!project && !issue ? (
      <ScrollArea className="flex-1" contentClassName="mx-auto w-full max-w-5xl px-5 pt-[clamp(1.5rem,6dvh,4rem)] pb-8 sm:px-10 md:pt-[clamp(2rem,12dvh,9rem)]">
        <section aria-label="新建视频" className="grid gap-6 sm:gap-8">
          <div className="grid gap-3 text-center">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl lg:text-4xl">想做一条什么视频？</h2>
            <p className="text-sm leading-6 text-balance text-muted-foreground">
              说说你的想法，先看制作计划。<br className="sm:hidden" />确认后，我会编写动画、检查画面并导出成片。
            </p>
          </div>
          {composer}
        </section>
        <Inspiration choose={choose} />
      </ScrollArea>
    ) : (
      <div className={cn("grid min-h-0 flex-1 grid-cols-1 grid-rows-1", !question && "lg:grid-cols-[clamp(22rem,36%,32rem)_minmax(0,1fr)]")}>
        <section aria-label="视频对话" className={cn("min-h-0 min-w-0 flex-col lg:flex", !question && "lg:border-r", showBoard && !question ? "hidden" : "flex")}>
          <Conversation aria-label="项目对话" contentClassName={cn("gap-4", question && "mx-auto w-full max-w-2xl sm:py-8")}>
            {project && messages?.records.map(turn => <Message key={turn.id} from={turn.role} role="group" aria-label={turn.role === "user" ? "用户" : "助手"}>
              <MessageContent>
                <Bubble variant={turn.role === "user" ? "muted" : "ghost"} className="max-w-[84%]">
                  <BubbleContent className="whitespace-pre-wrap leading-6 wrap-anywhere">{turn.role === "assistant" && turn.content === project.brief?.summary && flow?.hasPlan ?
                    <Button variant="link" size="sm" className="h-auto max-w-full justify-start p-0" onClick={() => navigate("plan", shot, "summary")}>
                      <FilmSlateIcon />查看制作计划<CaretRightIcon />
                    </Button> : turn.content}</BubbleContent>
                </Bubble>
                {turn.video && <Button variant="link" size="sm" className="self-start px-0" onClick={() => turn.video && void downloadMyAsset(turn.video)}>下载此版视频</Button>}
              </MessageContent>
            </Message>)}
            {project && flow && !question && <Plan steps={flow.steps} progressLabel={flow.progressLabel} running={running} explanation="" summary={running ? status : undefined} renderStep={(_step, i, line) => {
              const target = flow.targets[i];
              const current = i === flow.current;
              const detail = current && running && !queued && !stopping ? events.at(-1)?.detail : "";
              if (!target) return <div className="grid gap-1 px-2 py-1">{line}{detail && <span className="pl-6 text-xs text-muted-foreground">{detail}</span>}</div>;
              return <div className="grid min-w-0 gap-1">
                <Button variant="ghost" size="sm" className="h-auto w-full min-w-0 justify-between gap-1 px-2 py-1"
                  aria-current={current ? "step" : undefined} aria-controls="motion-board" onClick={() => navigate(target, shot, target === "plan" ? "shots" : "summary")}>
                  {line}
                  {current && running ? <Spinner /> : <CaretRightIcon />}
                </Button>
                {detail && <span role="status" className="pl-8 text-xs text-muted-foreground tabular-nums">{detail}</span>}
                {current && flow.rendering && <Progress aria-label="视频渲染进度" value={progress} />}
              </div>;
            }} />}
            {project?.brief && flow?.hasPlan && <div className="grid min-w-0 gap-2">
              <div className={cn("flex items-center gap-2 text-xs", tab === "process" && "lg:hidden")}>
                <span className="shrink-0 text-muted-foreground">分镜 {shot+1}/{project.brief.shots.length}</span>
                <strong className="truncate">{shotName(project.brief.shots[shot].chapter, shot)}</strong>
              </div>
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="分镜定位">
                {tab === "process" && <span className="mr-1 hidden text-xs text-muted-foreground lg:inline">分镜</span>}
                {project.brief.shots.map((scene, i) => <TooltipHint key={i} content={shotName(scene.chapter, i)}>
                  <Button size="icon-sm" variant="outline" aria-label={`定位第 ${i+1} 镜 · ${shotName(scene.chapter, i)}`} aria-pressed={shot === i}
                    onClick={() => navigate(flow.hasVideo ? "video" : tab, i, "shots")}>
                    {i+1}
                  </Button>
                </TooltipHint>)}
              </div>
            </div>}
            {(stage === "review" || stage === "complete") && !prompt && (
              <Suggestions>
                <Suggestion disabled={busy} onClick={choose} suggestion="换个风格，保留原始需求、时长和画幅，先给我三个和上一版明显不同的美术方向。选好后先看计划。">换个风格</Suggestion>
              </Suggestions>
            )}
            {question && <Message key={question.id} from="assistant">
              <MessageContent>
                <Confirmation title={question.content} busy={busy}>
                  <div {...media.handlers} className="grid min-w-0 gap-2">
                  {media.thumbnails}
                  <CanvasAgentAnswerInput
                    options={[...new Set([...(project?.choices ?? []).map(choice => choice.trim()), "你来定，先看计划"])].map(label => ({ label }))}
                    value={prompt} onChange={setPrompt} onSelect={setPrompt} onSubmitAnswer={submit}
                    disabled={busy} maxLength={2000}
                    actions={<>
                      {media.picker}
                      {modelControls}
                      <Button type="button" size="sm" onClick={() => submit(prompt)} disabled={busy || !model || (!prompt.trim() && !media.changed)}>回答并继续<ArrowUpIcon /></Button>
                    </>}
                  />
                  </div>
                </Confirmation>
              </MessageContent>
            </Message>}
            {canReview && media.changed && <Button disabled={busy || !model} onClick={() => submit(prompt)}>按新素材更新计划</Button>}
            {canReview && !media.changed && <Confirmation confirmation title="计划已就绪" description="确认后将多次调用所选模型编写工程和审阅截图。需要调整时，直接回复修改意见。"
              actions={<Button disabled={busy} onClick={() => submit(project.prompt, true)}>确认并制作</Button>} />}
            {project?.failedStage && <RunStatus status={stage === "cancelled" ? "cancelled" : "error"} description={project.error || "制作已停止"}
              title={stage === "cancelled" ? "已停止" : project.failedStage === "planning" ? "计划生成失败" : project.draftFiles ? "制作中断，工程草稿已保存" : "视频制作失败"}>
              <Button size="sm" variant="outline" disabled={busy || media.changed} onClick={retry}>
                {project.draftFiles ? "从草稿继续" : project.failedStage === "rendering" && project.brief ? "按计划重试" : "重试"}
              </Button>
            </RunStatus>}
            {issue && <RunStatus status="error" title="项目同步失败" description={issue}>
              <Button size="sm" variant="outline" onClick={() => window.location.reload()}>重新加载</Button>
            </RunStatus>}
          </Conversation>
          {!question && <div className="shrink-0 p-4">{composer}</div>}
        </section>
        {!question && <section id="motion-board" aria-label="视频工作区" className={cn("min-h-0 min-w-0 flex-col lg:flex", showBoard ? "flex" : "hidden")}>
          {project && flow && <Storyboard project={project} flow={flow} events={events} frames={frames} progress={progress} disabled={busy || media.changed}
            tab={tab} shot={shot} selection={selected} navigate={navigate}
            onShotChange={index => setView(prev => ({ task: project.taskId, tab: prev?.tab ?? tab, shot: index }))} save={plan => { void render(plan, false); setShowBoard(false); }} />}
        </section>}
      </div>
    )}
  </div>;
}

function Workspace({ sessionKey }: { sessionKey: string }) {
  const location = useLocation();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [status, setStatus] = useState("");
  const [cursor, setCursor] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [efforts, setEfforts] = useState<ModelReasoningEfforts>({});
  const [defaultModel, setDefaultModel] = useState("");
  const [sidebar, setSidebar] = useState<boolean>();
  useEffect(() => {
    const query = matchMedia("(min-width: 1280px)");
    const resize = () => setSidebar(query.matches ? undefined : false);
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);
  const showProjects = sidebar ?? (projects.length > 0 && matchMedia("(min-width: 1280px)").matches);
  const [target, setTarget] = useState<ProjectSummary>();
  const [deleting, setDeleting] = useState(false);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const storageKey = "video-project:" + sessionKey;
  const [opened, setOpened] = useState(() => ({ id: location.state?.prompt ? "" : sessionStorage.getItem(storageKey) || "", key: 0, prompt: String(location.state?.prompt || "") }));
  const [active, setActive] = useState(opened.id);
  useEffect(() => {
    if (location.state?.prompt) window.history.replaceState({ ...window.history.state, usr: null }, "");
  }, [location.state]);

  const onSaved = useCallback((item: ProjectSummary) => {
    setProjects(list => [{ id: item.id, title: item.title, updatedAt: item.updatedAt }, ...list.filter(row => row.id !== item.id)]);
    setActive(item.id);
    sessionStorage.setItem(storageKey, item.id);
  }, [storageKey]);

  useEffect(() => {
    let mounted = true;
    void Promise.all([fetchModelConfig(), fetchImageGenerationPreferences(), fetchImageConversationHistoryPage({ workspace: "motion", limit: 40 })])
      .then(([{ config }, { preferences }, list]) => {
        if (!mounted) return;
        setProjects((list.items ?? []) as ProjectSummary[]);
        setCursor(list.next_cursor || "");
        setModels(config.text_models);
        setEfforts(config.text_reasoning_efforts);
        setDefaultModel(resolveConfiguredModel(config.text_models, preferences.default_text_model, config.default_text_model));
      }).catch(err => { if (mounted) setError(err.message); })
      .finally(() => { if (mounted) setPending(false); });
    return () => { mounted = false; };
  }, [sessionKey]);

  function open(id: string) {
    if (id && active === id) {
      if (!matchMedia("(min-width: 1280px)").matches) setSidebar(false);
      return;
    }
    setStatus("");
    setActive(id);
    setOpened(prev => ({ id, key: prev.key + 1, prompt: "" }));
    sessionStorage.setItem(storageKey, id);
    if (!matchMedia("(min-width: 1280px)").matches) setSidebar(false);
  }

  async function more() {
    try {
      const list = await fetchImageConversationHistoryPage({ workspace: "motion", cursor, limit: 40 });
      setProjects(prev => {
        const ids = new Set(prev.map(item => item.id));
        return [...prev, ...((list.items ?? []) as ProjectSummary[]).filter(item => !ids.has(item.id))];
      });
      setCursor(list.next_cursor || "");
    } catch { toast.error("项目列表已变化，请刷新后重试"); }
  }

  async function remove() {
    if (!target) return;
    setDeleting(true);
    try {
      await deleteImageConversationHistoryItem(target.id, { workspace: "motion" });
      setProjects(prev => prev.filter(p => p.id !== target.id));
      if (target.id === active) open("");
      setTarget(undefined);
    } catch { toast.error("删除项目失败"); }
    finally { setDeleting(false); }
  }

  if (pending) return <LoadingState label="正在加载视频工作室" />;
  if (error) return <EmptyState title="无法加载视频工作室" description={error} action={<Button onClick={() => window.location.reload()}>重试</Button>} />;
  return <div className="relative flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
    {showProjects && <aside aria-label="视频项目" className="absolute inset-y-0 left-0 z-10 flex w-full shrink-0 flex-col border-r bg-background sm:w-60 xl:static">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b pr-3 pl-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><FilmSlateIcon className="size-4" />视频项目</h2>
        <TooltipButton tooltip="收起项目列表" onClick={() => setSidebar(false)}><SidebarSimpleIcon /></TooltipButton>
      </div>
      <ScrollArea className="flex-1" contentClassName="grid w-full grid-cols-1 gap-1 p-3">
        {!projects.length && <EmptyState compact title="还没有视频项目" description="发送第一条消息后会自动保存。" />}
        {projects.map(item => <Item key={item.id} size="xs" data-item-surface data-selected={active === item.id} className="min-w-0 flex-nowrap">
          <ItemContent className="min-w-0">
            <TooltipHint content={item.title} side="right" className="max-w-72 wrap-anywhere">
              <button type="button" aria-label={item.title} data-item-action className="grid w-full min-w-0 grid-cols-1 gap-1 text-left" onClick={() => open(item.id)}>
                <ItemTitle className="w-full min-w-0">
                  {item.id === active && status === "制作中" && <Spinner aria-label="进行中" />}
                  <span className="truncate">{item.title}</span>
                </ItemTitle>
                {item.id === active && status && status !== "制作中" && <span className="truncate text-xs text-muted-foreground tabular-nums">{status}</span>}
              </button>
            </TooltipHint>
          </ItemContent>
          <TooltipButton tooltip="删除项目" onClick={() => setTarget(item)}><TrashSimpleIcon /></TooltipButton>
        </Item>)}
        {cursor && <Button variant="ghost" size="sm" onClick={() => void more()}>加载更多</Button>}
      </ScrollArea>
    </aside>}
    <ProjectEditor key={opened.key} id={opened.id} sessionKey={sessionKey} onSaved={onSaved} onStatus={setStatus} models={models} efforts={efforts} defaultModel={defaultModel} initialPrompt={opened.prompt} sidebar={showProjects} openProjects={() => setSidebar(true)} newProject={() => open("")} />
    <ConfirmDialog open={!!target} onOpenChange={value => { if (!value) setTarget(undefined); }} title="删除视频项目" description={`删除「${target?.title}」的对话和计划？已保存到资产库的成片会保留。`} destructive confirmLabel="删除" busy={deleting} onConfirm={() => void remove()} />
  </div>;
}

export default function MotionPage() {
  const { session, isCheckingAuth } = useAuthGuard(undefined, "/studio");
  return isCheckingAuth || !session ? <LoadingState label="正在加载视频工作室" /> : <Workspace key={session.key} sessionKey={session.key} />;
}
