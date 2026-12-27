import { formatElapsedClock } from "@/lib/utils";
import type { StoredImage } from "@/lib/image-conversation-types";
import { GenerationErrorCopy } from "@/components/generation/generation-error-copy";
import { useRef, useState, type ReactNode } from "react";
import { ChatCenteredTextIcon } from "@phosphor-icons/react/dist/csr/ChatCenteredText";
import { ClockCountdownIcon } from "@phosphor-icons/react/dist/csr/ClockCountdown";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { VideoCameraIcon } from "@phosphor-icons/react/dist/csr/VideoCamera";
import { useAgentExecution } from "@/components/agent/use-agent-execution";
import { AgentQuestionCard } from "@/components/agent/agent-question-card";
import { formatAgentAnswers } from "@/lib/agent-questions";
import { AgentActivityLine } from "@/components/agent/agent-activity-line";
import { Task } from "@/components/ai-elements/task";
import { Tool, ToolDetails, type ToolState } from "@/components/ai-elements/tool";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription } from "@/components/ui/alert";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TraceLine, TraceTitle } from "@/components/ui/trace";
import { formatImageSizeDisplay, IMAGE_QUALITY_OPTIONS } from "@/lib/image-options";
import { httpRequest } from "@/lib/request";
import { resumeAgentExecution, type AgentExecution } from "@/lib/agent-executions";
import type { StudioAgentResult } from "@/lib/studio-agent";

type StudioRun = AgentExecution<StudioAgentResult>;

const stepIcons: Record<string, ReactNode> = {
  get_history: <ChatCenteredTextIcon />,
  get_generation_config: <GearIcon />,
  set_generation_parameters: <SlidersHorizontalIcon />,
  generate_image: <ImageSquareIcon />,
  edit_image: <PaintBrushIcon />,
  generate_video: <VideoCameraIcon />,
  get_generation_task: <ClockCountdownIcon />,
};

function parameterChanges(input: unknown, video: boolean) {
  if (!input || typeof input !== "object") return;
  const changes = [];
  if ("size" in input && typeof input.size === "string") {
    changes.push(input.size === "auto" ? "自动画幅" : formatImageSizeDisplay(input.size));
  }
  if ("image_resolution" in input && typeof input.image_resolution === "string") {
    changes.push(input.image_resolution === "auto" ? "自动分辨率" : input.image_resolution.toUpperCase());
  }
  if ("quality" in input) {
    const quality = IMAGE_QUALITY_OPTIONS.find(option => option.value === input.quality);
    if (quality) changes.push(quality.label + "画质");
    else if (input.quality === "auto") changes.push("自动画质");
  }
  if ("output_format" in input && typeof input.output_format === "string") changes.push(input.output_format.toUpperCase());
  if ("resolution" in input && typeof input.resolution === "string") changes.push(input.resolution);
  if ("seconds" in input && typeof input.seconds === "number") changes.push(input.seconds === -1 ? "智能时长" : input.seconds + " 秒");
  if ("generate_audio" in input && typeof input.generate_audio === "boolean") changes.push(input.generate_audio ? "含声音" : "静音");
  if ("watermark" in input && typeof input.watermark === "boolean") changes.push(input.watermark ? "含水印" : "无水印");
  if ("n" in input && typeof input.n === "number") changes.push(`${input.n} ${video ? "个视频" : "张"}`);
  return changes.join(" · ") || undefined;
}

function studioProcessRows(events: StudioRun["events"]) {
  const rows: { event: StudioRun["events"][number]; waits: number }[] = [];
  for (const event of events) {
    if (event.stage === "generating") continue;
    const wait = event.stage === "tool" && event.tool === "get_generation_task" &&
      event.status === "success" && event.input === undefined && event.output === undefined;
    const last = rows.at(-1);
    if (wait && last?.waits && last.event.message === event.message) {
      last.waits++;
      continue;
    }
    rows.push({ event, waits: wait ? 1 : 0 });
  }
  return rows;
}

function studioActivity(run: StudioRun) {
  switch (run.status) {
    case "waiting": return run.result?.question ? "等待你回答" : "等待处理";
    case "interrupted": {
      const last = run.events.at(-1);
      return !run.result?.question && last?.tool === "ask_user_question" && last.status === "success"
        ? "回答已保存，请继续任务"
        : "执行中断";
    }
    case "cancelled": return "已停止";
    case "error": return "执行失败";
  }
  const last = run.events.at(-1);
  if (last?.stage === "retrying") return "正在重试模型请求";
  if (last?.stage === "tool" && last.status === "running" && typeof last.message === "string") {
    return last.tool === "get_generation_task" ? "等待生成结果" : last.message;
  }
  if (run.result?.tasks?.length) return "正在核对生成结果";
  return run.events.some(event => event.tool === "get_generation_config") ? "正在准备生成参数" : "正在分析需求";
}

function stageTime(ms: number) {
  return ms < 1000 ? "<1 秒" : formatElapsedClock(Math.round(ms / 1000));
}

export function StudioTaskTiming({ images, result }: { images: StoredImage[]; result?: StudioAgentResult }) {
  const timings = images.flatMap(image => {
    const queued = Date.parse(image.taskCreatedAt || "");
    const started = Date.parse(image.taskStartedAt || "");
    const finished = Date.parse(image.taskUpdatedAt || "");
    if (!(queued <= started && started <= finished) || image.status === "loading") return [];
    return [{ image, queue: started - queued, generation: finished - started }];
  });
  if (!timings.length && !result?.planningMs && !result?.reviewMs) return null;
  return <div className="space-y-1 text-xs text-muted-foreground tabular-nums">
    {result?.planningMs ? <div>思考与规划 {stageTime(result.planningMs)}</div> : null}
    {timings.map(({ image, queue, generation }, index) => <div key={image.id} className="flex min-w-0 flex-wrap gap-x-2">
      <span className="truncate">{image.model || `任务 ${index + 1}`}</span>
      <span>排队 {stageTime(queue)}</span><span>生成与保存 {stageTime(generation)}</span>
    </div>)}
    {result?.reviewMs ? <div>结果检查与回复 {stageTime(result.reviewMs)}</div> : null}
    {timings.length > 1 ? <div>任务可并行执行，各项耗时不累加。</div> : null}
  </div>;
}

type StudioAgentProcessProps = {
  images?: StoredImage[];
  runId: string;
  model: string;
  active: boolean;
  liveRun?: StudioRun;
  needsResult: boolean;
  video: boolean;
  actions?: ReactNode;
  onExpand: () => void;
  onResume: () => void;
};

export function StudioAgentProcess({ images, runId, model, active, liveRun, needsResult, video, actions, onExpand, onResume }: StudioAgentProcessProps) {
  // The queue already provides live updates and the final execution snapshot.
  const history = useAgentExecution<StudioAgentResult>("studio", active || Boolean(liveRun), () => undefined, runId);
  const run = liveRun ?? (active ? null : history.run);
  const { refresh } = history;
  const error = active || liveRun ? "" : history.error;
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef(false);
  const [actionError, setActionError] = useState("");
  const question = run?.status === "waiting" ? run.result?.question : undefined;
  const questions = question?.questions?.length ? question.questions : question ? [{ question: question.text }] : [];
  async function resume(answer = "") {
    if (pendingRef.current || question && !answer.trim()) return;
    pendingRef.current = true;
    setBusy(true); setActionError("");
    try {
      if (question) {
        await httpRequest(`/api/agent-runs?id=${encodeURIComponent(runId)}`, { method: "POST", body: { callId: question.callId, answer: answer.trim() } });
      } else await resumeAgentExecution(runId);
      onResume();
      if (!active) refresh();
    } catch (failure) { setActionError(failure instanceof Error ? failure.message : "继续任务失败"); }
    finally { pendingRef.current = false; setBusy(false); }
  }
  if (!run) {
    return <>
      {active || actions ? <div className="flex flex-wrap items-center gap-2">
        {active ? <AgentActivityLine>正在准备智能生成</AgentActivityLine> : null}
        {actions}
      </div> : null}
      {error ? <ErrorAlert><AlertDescription>{error}</AlertDescription><Button size="sm" variant="outline" onClick={refresh}>重新读取</Button></ErrorAlert> : null}
    </>;
  }

  const rows = studioProcessRows(run.events);
  const steps = run.events.filter(event => event.stage === "tool").length;
  const failedTool = run.events.findLast(event => event.stage === "tool" && event.status === "error");
  const groupDenied = run.status === "error" && failedTool?.tool === "get_generation_task" &&
    typeof failedTool.output === "string" && /image generation is not enabled for this group/i.test(failedTool.output);
  const failure = groupDenied ? "当前分组未开通生图。请在图片渠道中选择支持生图的 Key，再重新生成。" : run.error;
  const canResume = !groupDenied && !question && run.status !== "running" && run.status !== "success";
  return <section aria-label="智能生成执行过程" className="min-w-0 space-y-2">
    <Task status={run.status} title={run.status === "success" ? "生成过程" : studioActivity(run)} defaultOpen={false} actions={actions} onExpand={onExpand}
      timingLabel="· " timing={steps ? `${steps} 步` : undefined}>
      {rows.length || model ? <ScrollArea className="max-h-[min(22rem,45dvh)]" contentClassName="space-y-2 p-1">
        <StudioTaskTiming images={images ?? []} result={run.result} />
        {model ? <TraceLine><TraceTitle>规划模型 · {model}</TraceTitle></TraceLine> : null}
        {rows.map(({ event, waits }, index) => {
          const key = String(event.sequence ?? index);
          const text = typeof event.message === "string" ? event.message : "处理任务";
          if (event.stage === "assistant") return <Message key={key} from="assistant"><MessageContent><MessageResponse>{text}</MessageResponse></MessageContent></Message>;
          if (event.stage !== "tool") return <TraceLine key={key} status={event.status === "error" ? "error" : undefined}><TraceTitle className="whitespace-pre-wrap break-words">{text}</TraceTitle></TraceLine>;
          let state: ToolState = "pending";
          if (event.status === "error") state = "output-error";
          else if (event.status === "success") state = "output-available";
          else if (event.status === "running") {
            if (run.status === "running") state = "input-available";
            else if (run.status !== "waiting") state = "output-denied";
          }
          const name = typeof event.tool === "string" ? event.tool : "";
          let title = text;
          let statusLabel = waits > 1 ? `${waits} 次` : undefined;
          if (state === "output-denied") statusLabel = run.status === "cancelled" ? "已停止" : "已中断";
          if (state === "output-available" && name === "set_generation_parameters") {
            title = typeof event.model === "string" ? `调整参数 · ${event.model}` : "调整参数";
            statusLabel = parameterChanges(event.input, video);
          }
          return <Tool key={key} title={title} state={state} icon={state === "output-available" ? stepIcons[name] : undefined}
            expandOnRunning={false} expandOnError={false} statusLabel={statusLabel}>
            {event.input !== undefined || event.output !== undefined ? <ToolDetails name={name} input={event.input} output={event.output} /> : null}
          </Tool>;
        })}
      </ScrollArea> : null}
    </Task>
    {failure ? <ErrorAlert><AlertDescription className="[overflow-wrap:anywhere]">{failure}<GenerationErrorCopy agentID={run.id} model={model} time={run.updatedAt} error={failure} /></AlertDescription></ErrorAlert> : null}
    {run.status === "success" && needsResult ? <Button size="sm" variant="outline" onClick={onResume}>读取已完成结果</Button> : null}
    {canResume ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void resume()}>继续任务</Button> : null}
    {question ? <AgentQuestionCard
      key={question.callId}
      questions={questions}
      maxLength={12000}
      busy={busy}
      onAnswer={answers => {
        const answer = formatAgentAnswers(questions, answers);
        if (new TextEncoder().encode(answer).length > 12000) {
          setActionError("回答过长，请精简后再发送（含题目最多 12000 字节）。");
          return false;
        }
        void resume(answer);
        return true;
      }}
    /> : null}
    {error || actionError ? <ErrorAlert><AlertDescription>{actionError || error}</AlertDescription></ErrorAlert> : null}
  </section>;
}
