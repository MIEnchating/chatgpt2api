// AI Elements pattern: https://ui.shadcn.com/docs/ai-elements/radix/task
import { Children, useEffect, useState, type ReactNode } from "react";
import { CheckCircleIcon as CircleCheck } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { ClockIcon as Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { WarningCircleIcon as CircleAlert } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { PauseCircleIcon as Pause } from "@phosphor-icons/react/dist/csr/PauseCircle";
import { SquareIcon as Square } from "@phosphor-icons/react/dist/csr/Square";
import { AGENT_RUN_STATE, type AgentRunStatus } from "@/lib/agent-run-state";
import { Spinner } from "@/components/ui/spinner";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
  TraceDescription,
} from "@/components/ui/trace";
export function Task({
  status,
  title,
  defaultOpen,
  timing,
  timingLabel,
  actions,
  summary,
  onExpand,
  children,
}: {
  status: AgentRunStatus;
  title?: string;
  defaultOpen?: boolean;
  timing?: ReactNode;
  timingLabel?: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
  onExpand?: () => void;
  children: ReactNode;
}) {
  const complete = status === "success";
  const running = status === "running";
  const label = title || AGENT_RUN_STATE[status].label;
  const Icon = complete ? CircleCheck : status === "error" ? CircleAlert : status === "interrupted" ? Pause : status === "cancelled" ? Square : Clock;
  const [expanded, setExpanded] = useState(defaultOpen ?? !complete);
  useEffect(() => setExpanded(defaultOpen ?? !complete), [complete, defaultOpen]);
  const line = (
    <TraceLine status={running ? "running" : status === "error" ? "error" : undefined}>
      <TraceIcon>{running ? <Spinner aria-hidden="true" /> : <Icon />}</TraceIcon>
      <TraceTitle>{label}</TraceTitle>
      {timing !== undefined && timing !== null ? <TraceDescription className="flex items-center gap-1">
        {timingLabel || (complete ? "用时" : "已处理")}{timing}
      </TraceDescription> : null}
    </TraceLine>
  );
  const hasContent = Children.toArray(children).length > 0;
  const trigger = hasContent ? (
    <TraceCollapsibleTrigger data-agent-process-toggle aria-label={label} className="min-h-8">
      {line}
    </TraceCollapsibleTrigger>
  ) : line;
  const header = actions ? (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      {trigger}
      {actions}
    </div>
  ) : trigger;
  return (
    <Trace data-ai-element="task" data-status={status}>
      {hasContent ? (
        <TraceCollapsible open={expanded} onOpenChange={open => {
          if (open) onExpand?.();
          setExpanded(open);
        }}>
          {header}
          {summary}
          <TraceCollapsibleContent data-agent-process-content>
            <Trace>{children}</Trace>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      ) : summary ? <div className="min-w-0">{header}{summary}</div> : header}
    </Trace>
  );
}
