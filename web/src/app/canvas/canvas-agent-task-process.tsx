import { Children, useState, useId, type ReactNode } from "react";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CrosshairIcon } from "@phosphor-icons/react/dist/csr/Crosshair";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { Task } from "@/components/ai-elements/task";
import { planProgressLabel } from "@/components/ai-elements/plan-progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CodeBlockCopyButton } from "@/components/ui/code-block";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Item } from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import type { AgentRunStatus } from "@/lib/agent-run-state";
import type { CanvasNode } from "@/services/api/canvas";
import { canvasAgentExecutionParameters } from "./agent/canvas-agent-execution-parameters";
import type { CanvasAgentPlan, CanvasAssistantMessage } from "./agent/canvas-agent-types";
import { CanvasAgentElapsed } from "./canvas-agent-elapsed";

export function CanvasAgentTaskProcess({
  status, timing, replies = [], nodes = [], onFocus, title, plan, children,
}: {
  status: AgentRunStatus;
  timing: Pick<CanvasAssistantMessage, "elapsedMs" | "processingStartedAt">;
  replies?: readonly CanvasAssistantMessage[];
  nodes?: readonly CanvasNode[];
  onFocus?: (id: string) => void;
  title?: string;
  plan?: CanvasAgentPlan;
  children: ReactNode;
}) {
  const [showParameters, setShowParameters] = useState(false);
  const parameterID = useId();
  const parameters = canvasAgentExecutionParameters(replies);
  const latest = replies.at(-1);
  const progress = plan?.steps.filter(step => step.status !== "deferred") || [];
  const current = progress.find(step => step.status === "in_progress");
  const showPlan = status === "running" && plan && progress.length > 0;
  const timed = timing.elapsedMs !== undefined || timing.processingStartedAt !== undefined;
  const hasTrace = Children.toArray(children).length > 0;
  const model = latest?.codexTurns?.at(-1)?.model || latest?.modelAttempts?.findLast(attempt => attempt.purpose === "turn")?.model;
  if (replies.length && !hasTrace && !timed && !parameters.length && !latest?.readOnly && (status === "success" || status === "waiting" || status === "error" && latest?.text)) return null;
  const prominent = status === "running" && showPlan || showParameters;
  return <div data-agent-task-process className="group/process min-w-0">
    <Item variant={prominent ? "muted" : "default"} size="xs" className={prominent ? "min-w-0" : "min-w-0 p-0"}>
      <Task status={status} title={title} defaultOpen={status === "running"}
        timingLabel={<span className="sr-only">执行耗时</span>}
        timing={timed ? <CanvasAgentElapsed {...timing} durationOnly /> : undefined}
        actions={parameters.length || latest?.readOnly ? <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1">
          {latest?.readOnly && <Badge variant="secondary">仅分析</Badge>}
          {parameters.length > 0 && <Button aria-expanded={showParameters} aria-controls={parameterID} onClick={() => setShowParameters(!showParameters)} className="group/parameters min-w-0 @max-[23rem]/agent:px-1" type="button" size="xs" variant="ghost" aria-label="本次执行参数" data-tooltip="本次执行参数">
            {model && <span className="max-w-28 truncate @max-[28rem]/agent:hidden">{model}</span>}
            {!model && <SlidersHorizontalIcon className="@max-[23rem]/agent:hidden" />}
            <span>参数</span>
            <CaretRightIcon className="group-aria-expanded/parameters:rotate-90" />
          </Button>}
        </div> : undefined}
        summary={<>
          {showPlan && <div className="grid gap-2 py-1.5">
            <div className="flex min-w-0 items-center justify-between gap-2 text-xs group-has-[[data-agent-process-toggle][aria-expanded=true]]/process:hidden">
              <span className="min-w-0 wrap-anywhere" role="status">{current?.title || "执行计划"}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{planProgressLabel(plan.steps)}</span>
            </div>
            <Progress aria-label="执行计划完成进度" value={progress.filter(step => step.status === "completed").length / progress.length * 100} />
          </div>}
          {parameters.length > 0 && <Collapsible open={showParameters}><CollapsibleContent id={parameterID} className="min-w-0" data-agent-parameters>
            <Separator className="my-2" />
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">本次执行参数</span>
              <CodeBlockCopyButton aria-label="复制本次执行参数" data-tooltip="复制本次执行参数" size="icon-xs" value={parameters.map(row => [row.label, row.title, row.value].filter(Boolean).join(" · ")).join("\n")} />
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 py-2 text-sm">
              {parameters.map(({ label, title, value, nodeID }, index) => {
                const locate = nodeID && onFocus && nodes.some(node => node.id === nodeID);
                return <div className="contents" key={index}>
                  <dt><Badge variant="outline">{label}</Badge></dt>
                  <dd className="flex min-w-0 items-center justify-between gap-2">
                    <div className="min-w-0 wrap-anywhere">
                      {title && <div className="text-xs text-muted-foreground">{title}</div>}
                      {value.split(" · ").map((part, i) => <span key={i} className="inline-block max-w-full wrap-anywhere">{i > 0 && " · "}{part}</span>)}
                    </div>
                    {locate && <Button type="button" variant="ghost" size="icon-xs" aria-label={`定位到${title || label}`} data-tooltip="定位到画布节点" onClick={() => onFocus(nodeID)}><CrosshairIcon /></Button>}
                  </dd>
                </div>;
              })}
            </dl>
          </CollapsibleContent></Collapsible>}
        </>}>
        {children}
      </Task>
    </Item>
  </div>;
}

const changeLabels = { added: "新增", updated: "修改", removed: "删除" };

export function CanvasAgentChanges({ replies, nodes, onFocus }: {
  replies: readonly CanvasAssistantMessage[];
  nodes: readonly CanvasNode[];
  onFocus?: (id: string) => void;
}) {
  const changes = replies.flatMap(reply => reply.canvasChanges || []);
  if (!changes.length) return null;
  const counts = Object.entries(changeLabels).flatMap(([key, label]) => {
    const count = changes.filter(change => change.action === key).length;
    return count ? [`${label} ${count}`] : [];
  });
  return <Collapsible className="mb-2 min-w-0">
    <CollapsibleTrigger asChild>
      <Button type="button" variant="ghost" size="sm" className="group/changes max-w-full justify-start">
        <CaretRightIcon className="group-aria-expanded/changes:rotate-90" />画布改动
        <span className="truncate text-xs text-muted-foreground">{counts.join(" · ")}</span>
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent className="space-y-1">
      {changes.map(({ id, label, kind, action }, index) => {
        const locate = kind === "node" && action !== "removed" && onFocus && nodes.some(node => node.id === id);
        const content = <><Badge variant="outline">{changeLabels[action]}</Badge>
          <span className="min-w-0 flex-1 truncate text-left">{label}</span>
          {locate ? <CrosshairIcon /> : <span className="text-xs text-muted-foreground">{kind === "connection" ? "连线" : "节点"}</span>}
        </>;
        return <Item key={index} size="xs" data-item-surface={locate || undefined} className={locate ? "p-0" : "py-1.5"}>
          {locate ? <Button type="button" variant="ghost" data-item-action className="h-auto w-full justify-start px-2.5 py-1.5 text-left" aria-label={`定位到${label}`} onClick={() => onFocus(id)}>{content}</Button> : content}
        </Item>;
      })}
    </CollapsibleContent>
  </Collapsible>;
}
