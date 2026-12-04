import { useState } from "react";
import { Tool } from "@/components/ai-elements/tool";
import { Item, ItemContent, ItemTitle, ItemDescription, ItemActions } from "@/components/ui/item";
import { Button } from "@/components/ui/button";
import { CodeBlockCopyButton } from "@/components/ui/code-block";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { EmptyState } from "@/components/ui/empty-state";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import type { CanvasAgentTraceEntry } from "./agent/canvas-agent-types";

import { canvasAgentPromptCandidates, type CanvasAgentPromptCandidate } from "./agent/canvas-agent-prompt-search";

export function CanvasAgentPromptSearch({ entry, onUsePrompt }: {
  entry: Extract<CanvasAgentTraceEntry, { type: "operation" }>;
  onUsePrompt?: (text: string) => void;
}) {
  const output = entry.tool?.output;
  const result = output && typeof output === "object" ? output as Record<string, unknown> : {};
  const input = entry.tool?.input && typeof entry.tool.input === "object" ? entry.tool.input as Record<string, unknown> : {};
  const candidates = canvasAgentPromptCandidates(output);
  const running = entry.status === "running";
  const failed = entry.status === "error";
  return <Tool title="搜索提示词库" data-agent-prompt-search={entry.id} state={running ? "input-available" : failed ? "output-error" : "output-available"} expandOnSuccess>
    <div className="grid min-w-0 gap-2">
      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{[typeof input.keyword === "string" && input.keyword ? `关键词：${input.keyword}` : "全部关键词", typeof input.category === "string" && input.category ? `分类：${input.category}` : "", typeof result.total === "number" ? `共 ${result.total} 条` : ""].filter(Boolean).join(" · ")}</p>
      <p className="text-xs text-muted-foreground">已收藏提示词与可见文本素材</p>
      {candidates.length ? <ScrollArea className="max-h-96 min-w-0" contentClassName="grid gap-2 pr-2">
        {candidates.map(item => <PromptCandidate key={item.id} item={item} onUsePrompt={onUsePrompt} />)}
      </ScrollArea> : <EmptyState compact title={running ? "正在搜索…" : failed ? "搜索失败" : "没有匹配的提示词"} description={failed ? typeof result.message === "string" ? result.message : entry.detail : running ? undefined : "可更换关键词，或先收藏提示词、添加文本素材。"} />}
    </div>
  </Tool>;
}


function PromptCandidate({ item, onUsePrompt }: { item: CanvasAgentPromptCandidate; onUsePrompt?: (text: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  return <Item variant="outline" size="sm" className="min-w-0" data-agent-prompt-candidate={item.id}>
    <ItemContent className="min-w-0">
      <ItemTitle className="whitespace-normal [overflow-wrap:anywhere]">{item.title}</ItemTitle>
      <ItemDescription>{item.source}{item.category ? ` · ${item.category}` : ""}</ItemDescription>
      <Collapsible open={expanded} onOpenChange={setExpanded}>
        <CollapsibleTrigger asChild><Button type="button" variant="ghost" size="sm">{expanded ? "收起提示词" : "查看提示词"}</Button></CollapsibleTrigger>
        {expanded ? <CollapsibleContent><p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{item.prompt}</p></CollapsibleContent> : <p className="line-clamp-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{item.prompt}</p>}
      </Collapsible>
      {item.truncated ? <p className="text-xs text-muted-foreground">正文较长，当前为前 8000 字节选。</p> : null}
      {item.tags.length ? <div className="flex flex-wrap gap-1">{item.tags.map(tag => <Badge key={tag} variant="secondary">{tag}</Badge>)}</div> : null}
    </ItemContent>
    <ItemActions className="w-full justify-end">
      <CodeBlockCopyButton value={item.prompt} aria-label={`复制提示词${item.truncated ? "节选" : ""} ${item.title}`} />
      {onUsePrompt ? <Button type="button" size="sm" variant="outline" onClick={() => onUsePrompt(`提示词参考${item.truncated ? "（节选）" : ""}：${item.title}\n来源：${item.source}\n\n${item.prompt}`)}>引用到输入框</Button> : null}
    </ItemActions>
  </Item>;
}
