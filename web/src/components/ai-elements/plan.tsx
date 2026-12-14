import type { ReactNode } from "react";
// AI Elements pattern: https://ui.shadcn.com/docs/ai-elements/radix/plan
import { CheckCircleIcon as CircleCheck } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleIcon as Circle } from "@phosphor-icons/react/dist/csr/Circle";
import { RadioButtonIcon as CircleDot } from "@phosphor-icons/react/dist/csr/RadioButton";
import { ClockIcon as Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { PathIcon as Route } from "@phosphor-icons/react/dist/csr/Path";
import { planProgressLabel } from "./plan-progress";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
} from "@/components/ui/trace";
export type PlanStep = {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed" | "deferred";
};

export function Plan({
  steps,
  explanation,
  running,
  renderStep,
  summary,
  progressLabel,
}: {
  steps: PlanStep[];
  explanation: string;
  running: boolean;
  summary?: string;
  progressLabel?: string;
  renderStep?: (step: PlanStep, index: number, line: ReactNode) => ReactNode;
}) {
  return (
    <Trace data-ai-element="plan">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status={running ? "running" : undefined}>
            <TraceIcon>
              <Route />
            </TraceIcon>
            <TraceTitle>执行计划</TraceTitle>
            <TraceDescription>
              {progressLabel ?? planProgressLabel(steps)}
            </TraceDescription>
            {summary && <span className="truncate text-xs group-aria-expanded/trace-collapsible-trigger:hidden">{summary}</span>}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          {explanation ? (
            <p className="mb-3 whitespace-pre-wrap text-sm">{explanation}</p>
          ) : null}
          <Trace role="list">
            {steps.map((step, index) => {
              const line = <TraceLine
                key={step.id}
                role={renderStep ? undefined : "listitem"}
                className="items-start"
                status={
                  step.status === "in_progress" && running
                    ? "running"
                    : step.status === "pending" || step.status === "deferred"
                      ? "pending"
                      : undefined
                }
              >
                <TraceIcon>
                  {step.status === "completed" ? (
                    <CircleCheck />
                  ) : step.status === "deferred" ? (
                    <Clock />
                  ) : step.status === "in_progress" ? (
                    <CircleDot />
                  ) : (
                    <Circle />
                  )}
                </TraceIcon>
                <TraceTitle className="whitespace-normal break-words">
                  {step.title}
                  {step.status === "deferred" ? " · 暂缓" : ""}
                </TraceTitle>
              </TraceLine>;
              return renderStep ? <div key={step.id} role="listitem" className="min-w-0">{renderStep(step, index, line)}</div> : line;
            })}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
