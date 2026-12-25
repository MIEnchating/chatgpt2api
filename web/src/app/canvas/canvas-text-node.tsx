import { cn } from "@/lib/utils";
import type { ReasoningChoice } from "@/components/reasoning-effort-picker";
import { reversePromptPresets } from "./canvas-text-generation";
import { CanvasGenerationFooter, type CanvasPromptOptimizationAction } from "@/app/canvas/canvas-generation-footer";
import { CanvasInlineModelSelect } from "@/app/canvas/canvas-inline-model-select";
import { CanvasPromptLibrary } from "@/app/canvas/canvas-prompt-library";
import { CanvasResourceMentionTextarea } from "@/app/canvas/canvas-resource-mention-textarea";
import type { CanvasResourceReference } from "@/app/canvas/canvas-resources";
import { PromptTextareaFrame } from "@/components/generation/prompt-textarea-frame";
import { CanvasNodeInputContent } from "./canvas-node-input";
import { CanvasNodeInputToolbar } from "@/app/canvas/canvas-node-input-toolbar";
import { useState } from "react";
import { ArrowsOutIcon as Maximize2 } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import type { CanvasNode } from "@/services/api/canvas";
import { Button } from "@/components/ui/button";
import { CodeBlockCopyButton } from "@/components/ui/code-block";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { CanvasNodeGenerationError } from "./canvas-node-generation-error";
import { Badge } from "@/components/ui/badge";
import { ImagePreview } from "@/components/image-preview";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";

export function CanvasTextNode({ node, referenceImage, onRetry, onActivate }: { node: CanvasNode; referenceImage?: string; onRetry: () => void; onActivate: () => void }) {
  const [open, setOpen] = useState(false);
  const text = node.prompt || "";
  if (!node.batch_child_ids?.length && node.generation_status === "error" && (!text || node.batch_root_id)) return <CanvasNodeGenerationError node={node} onRetry={onRetry} />;
  if (node.batch_child_ids?.length && node.generation_status === "error" && !text) {
    return <EmptyState compact icon={TextTIcon} className="size-full min-h-0 px-4 py-2" title="全部版本生成失败" description="展开版本列表后，可单独重试。" />;
  }
  if (!text && node.composer_content?.trim() && node.generation_status !== "loading") {
    if (referenceImage) {
      const preset = reversePromptPresets.find(item => item.prompt === node.composer_content);
      return <div className="grid size-full grid-cols-[32%_minmax(0,1fr)]">
        <ImagePreview src={referenceImage} alt="文本生成参考图" draggable={false} className="size-full min-h-0 object-cover" />
        <div className="flex min-h-0 min-w-0 flex-col justify-center gap-2 overflow-hidden px-5 py-3">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">待生成</Badge>
            <span className="truncate text-xs text-muted-foreground">{node.generation_text_model}</span>
          </div>
          <strong className="truncate text-lg font-medium">{preset?.label ?? "自定义要求"}</strong>
          <p className="line-clamp-2 text-sm leading-6 wrap-anywhere text-muted-foreground">{preset?.focus ?? node.composer_content}</p>
        </div>
      </div>;
    }
    return <EmptyState compact icon={TextTIcon} className="size-full min-h-0 px-4 py-2"
      title="等待生成结果" description="确认下方的生成要求后，点击箭头开始生成。" />;
  }
  return <>
    <div className="flex size-full flex-col bg-card" onDoubleClick={(event) => { event.stopPropagation(); setOpen(true); }}>
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-3">
        <span className={cn("min-w-0 truncate text-[11px] tabular-nums text-muted-foreground", node.batch_child_ids?.length && "mr-20", node.batch_root_id && "mr-28")}>{node.generation_status === "success" ? "生成结果" : "文本"} · {text.length} 字</span>
        {node.generation_status === "error" ? <Badge variant="destructive" data-tooltip={node.generation_error}>生成失败</Badge> : null}
        <div data-canvas-no-pan className="flex shrink-0 items-center gap-1" onDoubleClick={event => event.stopPropagation()}>
          <CodeBlockCopyButton value={text} disabled={!text} size="icon-xs" aria-label="复制文本" />
          <Button variant="ghost" size="icon-xs" aria-label="打开文本节点" onClick={() => setOpen(true)}><Maximize2 /></Button>
        </div>
      </div>
      <ScrollArea data-canvas-no-pan className="min-h-0 flex-1 select-text [&>[data-slot=scroll-area-scrollbar]]:z-40" contentClassName="px-4 py-3" onPointerDown={event => event.stopPropagation()} onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("[data-slot=scroll-area-scrollbar]")) return;
        if (!window.getSelection()?.isCollapsed) return;
        onActivate();
      }}>
        <div data-canvas-text-content className="whitespace-pre-wrap wrap-anywhere font-sans" style={{ fontSize: node.font_size || 14, lineHeight: 1.7 }}>
          {text || <span className="text-sm leading-6 text-muted-foreground">等待生成结果<br /><span className="text-xs">在下方输入要求，点击开始生成</span></span>}
        </div>
      </ScrollArea>
    </div>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent data-canvas-no-pan data-canvas-no-zoom className="h-[min(720px,calc(100dvh-2rem))] sm:max-w-3xl" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
        <DialogHeader><DialogTitle>{node.title || "文本节点"}</DialogTitle></DialogHeader>
        <div className="flex shrink-0 justify-end"><CodeBlockCopyButton value={text} disabled={!text} aria-label="复制全文" /></div>
        <ScrollArea className="min-h-0 flex-1 select-text" contentClassName="whitespace-pre-wrap wrap-anywhere" aria-label="文本节点全文">
          {text || "暂无文本内容"}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  </>;
}

export function CanvasReversePromptPresets({ value, disabled, onSelect }: {
  value: string;
  disabled: boolean;
  onSelect: (value: string) => void;
}) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="outline" size="sm" disabled={disabled}><SlidersHorizontalIcon />反推重点</Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent>
      <DropdownMenuRadioGroup value={value} onValueChange={onSelect}>
        {reversePromptPresets.map(item => <DropdownMenuRadioItem key={item.label} value={item.prompt}>{item.label}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function CanvasTextPromptPanel({ node, onCountChange, mentionReferences, onReferenceSelect, model, models, reasoning, running, cancelling, canGenerate, optimization, onPromptChange, onModelChange, onGenerate, onStop }: {
  node: CanvasNode;
  mentionReferences: readonly CanvasResourceReference[];
  onReferenceSelect: (reference: CanvasResourceReference) => void;
  model: string;
  models: string[];
  running: boolean;
  cancelling: boolean;
  canGenerate: boolean;
  optimization: CanvasPromptOptimizationAction;
  onPromptChange: (value: string, commit?: boolean) => void;
  reasoning: ReasoningChoice;
  onCountChange: (count: number) => void;
  onModelChange: (value: string) => void;
  onGenerate: () => void;
  onStop: () => void;
}) {
  const content = node.composer_content || "";

  return (
    <CanvasNodeInputContent toolbar={<CanvasNodeInputToolbar action={<CanvasGenerationFooter running={running} stopping={cancelling} disabled={running ? cancelling : !canGenerate} optimization={optimization} onGenerate={onGenerate} onStop={onStop} />}>
      <CanvasPromptLibrary onSelect={(value) => onPromptChange(value, true)} />
      <CanvasInlineModelSelect value={model} models={models} label="文本模型" reasoning={reasoning} onChange={onModelChange} />
      {!node.batch_root_id && <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" disabled={running} aria-label="生成版本数">{node.generation_count || 1} 版</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top">
          <DropdownMenuRadioGroup value={String(node.generation_count || 1)} onValueChange={value => onCountChange(Number(value))}>
            {Array.from({ length: 15 }, (_, i) => <DropdownMenuRadioItem key={i} value={String(i + 1)}>{i + 1} 版</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>}
    </CanvasNodeInputToolbar>}>
      <PromptTextareaFrame value={content} className="min-h-0 flex-1">
        <CanvasResourceMentionTextarea
          value={content}
          references={mentionReferences}
          onReferenceSelect={onReferenceSelect}
          onChange={onPromptChange}
          onBlur={(event) => onPromptChange(event.target.value, true)}
          onSubmit={() => { if (canGenerate && !running) onGenerate(); }}
          aria-label="文本生成要求"
          placeholder="输入生成或修改要求，@ 引用画布节点"
          containerClassName="min-h-full"
          className="min-h-full resize-none overflow-hidden py-0"
        />
      </PromptTextareaFrame>
    </CanvasNodeInputContent>
  );
}
