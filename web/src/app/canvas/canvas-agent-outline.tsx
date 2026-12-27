import { useMemo, useRef, useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { TreeStructureIcon } from "@phosphor-icons/react/dist/csr/TreeStructure";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Item, ItemContent, ItemGroup, ItemMedia } from "@/components/ui/item";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchInput } from "@/components/ui/search-input";
import { TooltipHint } from "@/components/ui/tooltip";
import { canvasAgentTaskGroups } from "./agent/canvas-agent-task-groups";
import type { CanvasAssistantMessage } from "./agent/canvas-agent-types";

export function CanvasAgentOutline({ messages, onNavigate, title, copyDisabled, onCopy }: {
  title: string;
  copyDisabled: boolean;
  onCopy: () => void;
  messages: CanvasAssistantMessage[];
  onNavigate: (messageID: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const navigating = useRef(false);
  const entries = useMemo(() => canvasAgentTaskGroups(messages).map((task, index) => {
    const message = task.request || task.replies[0];
    return { id: task.id, messageID: message?.id, number: index + 1, preview: message?.text.replace(/\s+/g, " ").trim() || "资产或回复" };
  }), [messages]);
  const search = query.trim().toLocaleLowerCase();
  const matches = entries.filter(entry => !search || entry.preview.toLocaleLowerCase().includes(search));
  return <Popover open={open} onOpenChange={value => {
    setOpen(value);
    if (value) { setQuery(""); navigating.current = false; }
  }}>
    <TooltipHint content={title + " · 对话目录"}><span className="inline-flex min-w-0 max-w-full"><PopoverTrigger asChild>
      <Button type="button" variant="ghost" size="sm" className="h-auto min-w-0 shrink justify-start px-0.5 py-0.5 text-sm" aria-label="对话目录">
        <span className="truncate">{title}</span><CaretDownIcon />
      </Button>
    </PopoverTrigger></span></TooltipHint>
    {open ? <PopoverContent side="bottom" align="start" aria-label="对话目录" className="w-96 max-w-[calc(100vw-2rem)]" onCloseAutoFocus={event => { if (navigating.current) event.preventDefault(); }}>
      <PopoverHeader className="flex-row items-center justify-between gap-2">
        <PopoverTitle>对话目录</PopoverTitle><span className="shrink-0 text-xs tabular-nums text-muted-foreground">共 {entries.length} 个回合</span>
      </PopoverHeader>
      <Button type="button" variant="outline" size="sm" disabled={copyDisabled} onClick={() => { setOpen(false); onCopy(); }}><CopyIcon />复制对话为 Markdown</Button>
      <SearchInput value={query} onValueChange={setQuery} placeholder="搜索本次对话…" aria-label="搜索对话目录" />
      <ScrollArea className="min-h-0 max-h-[min(24rem,55dvh)]" contentClassName="py-1">
        {matches.length ? <ItemGroup className="gap-1">
          {matches.map(entry => <Item key={entry.id} size="xs" data-item-surface className="min-w-0 p-0">
            <Button type="button" variant="ghost" data-item-action className="h-auto min-h-9 w-full min-w-0 items-start justify-start gap-2 px-2.5 py-2 text-left font-normal whitespace-normal" aria-label={`跳转到第 ${entry.number} 回合`} data-tooltip={entry.preview} disabled={!entry.messageID} onClick={() => {
              if (!entry.messageID) return;
              navigating.current = true;
              onNavigate(entry.messageID);
              setOpen(false);
            }}>
              <ItemMedia className="min-w-5 pt-0.5 text-xs tabular-nums text-muted-foreground">{String(entry.number).padStart(2, "0")}</ItemMedia>
              <ItemContent className="min-w-0"><span className="line-clamp-2 text-left text-sm leading-5 wrap-anywhere">{entry.preview}</span></ItemContent>
            </Button>
          </Item>)}
        </ItemGroup> : <EmptyState compact icon={TreeStructureIcon} title={entries.length ? "没有匹配的回合" : "还没有对话记录"} description={entries.length ? "试试其他关键词" : undefined} />}
      </ScrollArea>
    </PopoverContent> : null}
  </Popover>;
}
