import { useMemo } from "react";
import { ArrowDownLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowDownLeft";
import { ArrowUpRightIcon } from "@phosphor-icons/react/dist/csr/ArrowUpRight";
import { BrainIcon } from "@phosphor-icons/react/dist/csr/Brain";
import { DatabaseIcon } from "@phosphor-icons/react/dist/csr/Database";
import { GaugeIcon } from "@phosphor-icons/react/dist/csr/Gauge";
import { TooltipHint } from "@/components/ui/tooltip";
import type { CanvasAssistantMessage } from "./agent/canvas-agent-types";
import { canvasAgentTurnUsage } from "./agent/canvas-agent-diagnostics";

const compactTokens = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const tokenCount = (value: number) => value >= 10000 ? compactTokens.format(value) : value.toLocaleString("zh-CN");

export function CanvasAgentUsage({ replies, scope = "turn", inherited = false }: { replies: readonly CanvasAssistantMessage[]; scope?: "turn" | "session"; inherited?: boolean }) {
  const usage = useMemo(() => canvasAgentTurnUsage(replies), [replies]);
  if (usage.input === undefined && usage.output === undefined) return null;
  const description = `${scope === "session" ? "当前完整对话" : "本轮"}已上报的模型用量，包含重试与摘要请求。${usage.partial ? "部分请求未上报用量。" : ""}${inherited ? "包含分支继承的历史，不表示本次新增计费。" : ""}`;
  const metrics = [
    { icon: ArrowDownLeftIcon, value: usage.input, label: `输入 ${usage.input} Token`, display: usage.input === undefined ? "" : tokenCount(usage.input), detail: "输入包含缓存命中。" },
    { icon: ArrowUpRightIcon, value: usage.output, label: `输出 ${usage.output} Token`, display: usage.output === undefined ? "" : tokenCount(usage.output), detail: "输出包含思考用量。" },
    { icon: BrainIcon, value: usage.reasoning, label: `思考 ${usage.reasoning} Token`, display: usage.reasoning === undefined ? "" : tokenCount(usage.reasoning), detail: "思考 Token 是输出的一部分，不重复累加。" },
    { icon: DatabaseIcon, value: usage.cacheRate, label: `缓存命中率 ${usage.cacheRate?.toFixed(1)}%`, display: `${usage.cacheRate?.toFixed(1)}%`, detail: "输入 Token 中已命中缓存的比例。" },
    { icon: GaugeIcon, value: scope === "turn" ? usage.outputTokensPerSecond : undefined, label: `输出速度 ${usage.outputTokensPerSecond?.toFixed(1)} Token/秒`, display: usage.outputTokensPerSecond?.toFixed(1), detail: "最近一次成功回复的输出速度，包含思考 Token；从首个输出事件计至最后输出事件，不含首字等待、工具或人工确认耗时；按本地接收事件计时，受网络传输影响。" },
  ];
  return <div role="group" aria-label={scope === "session" ? "当前对话累计用量" : "本轮用量"} aria-description={description} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
    {usage.partial ? <TooltipHint content={description}><span className="text-[11px]">部分</span></TooltipHint> : null}
    {metrics.filter(metric => metric.value !== undefined).map(({ icon: Icon, label, display, detail }) => <TooltipHint key={label} content={`${label}。${detail}${description}`}>
      <span aria-label={label} tabIndex={0} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap"><Icon aria-hidden="true" className="size-3.5" /><span aria-hidden="true">{display}</span></span>
    </TooltipHint>)}
  </div>;
}
