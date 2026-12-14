import { useRef, useState } from "react";
import { useAgentExecution } from "@/components/agent/use-agent-execution";
import { Confirmation } from "@/components/ai-elements/confirmation";
import { AgentActivityLine } from "@/components/agent/agent-activity-line";
import { Task } from "@/components/ai-elements/task";
import { Tool, ToolDetails, type ToolState } from "@/components/ai-elements/tool";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { PromptInput, PromptInputFooter, PromptInputSubmit } from "@/components/ai-elements/prompt-input";
import { Button } from "@/components/ui/button";
import { InputGroupTextarea } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TraceLine, TraceTitle } from "@/components/ui/trace";
import { httpRequest } from "@/lib/request";
import { resumeAgentExecution, type AgentExecution } from "@/lib/agent-executions";
import type { StudioAgentResult } from "@/lib/studio-agent";

type StudioRun = AgentExecution<StudioAgentResult>;

function studioActivity(run: StudioRun) {
  switch (run.status) {
    case "waiting": return run.result?.question ? "等待你回答" : "等待处理";
    case "interrupted": return "执行中断";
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

type StudioAgentProcessProps = {
  runId: string;
  model: string;
  active: boolean;
  liveRun?: StudioRun;
  needsResult: boolean;
  onResume: () => void;
};

export function StudioAgentProcess({ runId, model, active, liveRun, needsResult, onResume }: StudioAgentProcessProps) {
  // The queue already provides live updates and the final execution snapshot.
  const history = useAgentExecution<StudioAgentResult>("studio", active || Boolean(liveRun), () => undefined, runId);
  const run = liveRun ?? (active ? null : history.run);
  const { refresh } = history;
  const error = active || liveRun ? "" : history.error;
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef(false);
  const [actionError, setActionError] = useState("");
  const question = run?.status === "waiting" ? run.result?.question : undefined;
  async function resume() {
    if (pendingRef.current || question && !answer.trim()) return;
    pendingRef.current = true;
    setBusy(true); setActionError("");
    try {
      if (question) {
        await httpRequest(`/api/agent-runs?id=${encodeURIComponent(runId)}`, { method: "POST", body: { callId: question.callId, answer: answer.trim() } });
        setAnswer("");
      } else await resumeAgentExecution(runId);
      onResume();
      if (!active) refresh();
    } catch (failure) { setActionError(failure instanceof Error ? failure.message : "继续任务失败"); }
    finally { pendingRef.current = false; setBusy(false); }
  }
  if (!run) {
    if (active) return <AgentActivityLine>正在准备智能生成</AgentActivityLine>;
    return error ? <Alert variant="destructive"><AlertDescription>{error}<Button size="sm" variant="outline" onClick={refresh}>重新读取</Button></AlertDescription></Alert> : null;
  }

  const events = run.events.filter(event => event.stage !== "generating");
  const steps = events.filter(event => event.stage === "tool").length;
  const failedTool = events.findLast(event => event.stage === "tool" && event.status === "error");
  const groupDenied = run.status === "error" && failedTool?.tool === "get_generation_task" &&
    typeof failedTool.output === "string" && /image generation is not enabled for this group/i.test(failedTool.output);
  const failure = groupDenied ? "当前分组未开通生图。请在图片渠道中选择支持生图的 Key，再重新生成。" : run.error;
  const canResume = !groupDenied && !question && run.status !== "running" && run.status !== "success";
  return <section aria-label="智能生成执行过程" className="min-w-0 space-y-2">
    <Task status={run.status} title={run.status === "success" ? "生成过程" : `Agent · ${studioActivity(run)}`} defaultOpen={false}
      timingLabel="· " timing={steps ? `${steps} 步` : undefined}>
      {model ? <TraceLine><TraceTitle>规划模型 · {model}</TraceTitle></TraceLine> : null}
      {events.map((event, index) => {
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
        return <Tool key={key} title={text} state={state} expandOnRunning={false} expandOnError={false} statusLabel={state === "output-denied" ? run.status === "cancelled" ? "已停止" : "已中断" : undefined}>
          {event.input !== undefined || event.output !== undefined ? <ToolDetails name={typeof event.tool === "string" ? event.tool : ""} input={event.input} output={event.output} /> : null}
        </Tool>;
      })}
    </Task>
    {failure ? <Alert variant="destructive"><AlertDescription className="[overflow-wrap:anywhere]">{failure}</AlertDescription></Alert> : null}
    {run.status === "success" && needsResult ? <Button size="sm" variant="outline" onClick={onResume}>读取已完成结果</Button> : null}
    {canResume ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void resume()}>继续任务</Button> : null}
    {question ? <Confirmation title={question.text} busy={busy}>
      <form className="flex w-full min-w-0 flex-col gap-2" onSubmit={event => { event.preventDefault(); void resume(); }}>
        <PromptInput>
          <InputGroupTextarea value={answer} onChange={event => setAnswer(event.target.value)} aria-label="回答 Agent" maxLength={12000} disabled={busy} />
          <PromptInputFooter>
            <PromptInputSubmit type="submit" size="sm" disabled={busy || !answer.trim()} aria-busy={busy}>{busy ? <Spinner aria-hidden="true" /> : null}回答并继续</PromptInputSubmit>
          </PromptInputFooter>
        </PromptInput>
      </form>
    </Confirmation> : null}
    {error || actionError ? <Alert variant="destructive"><AlertDescription>{actionError || error}</AlertDescription></Alert> : null}
  </section>;
}
