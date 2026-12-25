import { useState } from "react";
import { AgentStepIcon } from "@/components/agent/agent-step-icon";
import { AGENT_STEP_STATUS } from "@/components/agent/agent-step-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { TraceCollapsibleTrigger } from "@/components/ui/trace";
import type { CanvasAgentWorkflowRun } from "./agent/canvas-agent-types";

const labels = {
  success: "已完成", error: "失败", interrupted: "已中断",
  waiting: "等待依赖", skipped: "未执行", changed: "画布已变化",
};

export function CanvasAgentWorkflowProgress({ run, onFocus }: {
  run: CanvasAgentWorkflowRun;
  onFocus?: (nodeID: string) => void;
}) {
  const [open, setOpen] = useState(run.status !== "success");
  const total = run.members.length;
  const completed = run.members.filter(member => member.status === "success").length;
  return (
    <Card size="sm" className="min-w-0 gap-0 ring-inset" data-agent-workflow-run={run.id}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CardContent className="space-y-3">
          <TraceCollapsibleTrigger className="min-h-7 w-full gap-2">
            <span className="min-w-0 flex-1 text-left font-medium text-foreground">工作流进度</span>
            <span className="shrink-0 text-xs tabular-nums">{completed}/{total}</span>
            <Badge variant={run.status === "error" ? "destructive" : "secondary"}>{run.status === "running" ? "运行中" : labels[run.status]}</Badge>
          </TraceCollapsibleTrigger>
          <Progress value={total ? (completed / total) * 100 : 0} aria-label="工作流完成进度" getValueLabel={() => `已完成 ${completed} 项，共 ${total} 项`} />
        </CardContent>
        <CollapsibleContent>
          <CardContent className="pt-2">
            <ul className="space-y-1">
              {run.members.map(member => {
                const progress = member.status === "running" && member.progress !== undefined ? Math.round(member.progress) : undefined;
                const stepStatus = member.status === "skipped" ? "interrupted" : member.status;
                return <li key={member.nodeId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-xs">
                  {onFocus ? <Button type="button" size="sm" variant="ghost" className="h-auto min-h-8 min-w-0 justify-start whitespace-normal px-0 text-left font-normal wrap-anywhere" onClick={() => onFocus(member.nodeId)}>{member.title}</Button> : <span className="min-w-0 py-1.5 wrap-anywhere">{member.title}</span>}
                  <span className={`inline-flex items-center gap-1 ${member.status === "error" ? "text-destructive" : "text-muted-foreground"}`}>
                    <AgentStepIcon icon={AGENT_STEP_STATUS[stepStatus].icon} status={stepStatus} className="size-3.5 shrink-0" />
                    <span>{member.status === "running" ? (progress === undefined ? "生成中" : `生成中 ${progress}%`) : labels[member.status]}</span>
                  </span>
                  {progress !== undefined ? <Progress className="col-span-2" value={progress} aria-label={`${member.title}生成进度`} /> : null}
                </li>;
              })}
            </ul>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
