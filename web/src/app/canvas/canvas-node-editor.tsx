import { Button } from "@/components/ui/button";
import { PromptInput } from "@/components/ai-elements/prompt-input";
import { Card } from "@/components/ui/card";
import { useState, type ReactNode } from "react";
import { ArrowsOutIcon as Maximize2 } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import { ArrowsInIcon as Minimize2 } from "@phosphor-icons/react/dist/csr/ArrowsIn";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TooltipButton } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function CanvasNodeEditor({ title, open, children, headerActions, onClose, subtitle = "输入与参数", preview }: {
  title: string;
  subtitle?: string;
  preview?: ReactNode;
  open: boolean;
  children: ReactNode;
  headerActions?: ReactNode;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const resize = expanded && open
    ? <TooltipButton tooltip="还原输入框" onClick={() => setExpanded(false)}><Minimize2 /></TooltipButton>
    : <TooltipButton tooltip="放大输入框" onClick={() => { setShowPreview(false); setExpanded(true); }}><Maximize2 /></TooltipButton>;
  if (expanded && open) return <Dialog open onOpenChange={setExpanded}>
    <DialogContent data-canvas-node-editor data-canvas-no-pan data-canvas-no-zoom data-expanded="true" aria-describedby={undefined} showCloseButton={false}
      className={cn("sm:max-w-none", cn("h-[min(760px,calc(100dvh-2rem))] [&_.canvas-prompt-scroll-frame]:h-[min(52dvh,480px)] [&_.canvas-prompt-editor-resize]:h-[min(52dvh,480px)]", "group/editor w-[min(880px,calc(100%-2rem))]"))}
      onEscapeKeyDown={(event) => { if (event.isComposing || event.keyCode === 229) event.preventDefault(); }}
      onPointerDown={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <DialogHeader className={preview ? "pr-36" : "pr-28"}>
        <DialogTitle className="flex min-w-0 items-center gap-2"><span className="truncate" data-tooltip={title}>{title}</span><span className="shrink-0 text-xs text-muted-foreground">{subtitle}</span></DialogTitle>
      </DialogHeader>
      <div className="absolute right-2 top-2 flex items-center gap-1">{headerActions}{preview ? <Button size="sm" variant="ghost" onClick={() => setShowPreview(!showPreview)}>{showPreview ? "源码" : "预览"}</Button> : null}{resize}</div>
      {showPreview && preview ? <div className="min-h-0 flex-1 overflow-hidden">{preview}</div> : null}
      <div className={cn("min-h-0 flex-1", showPreview && preview && "hidden")}><PromptInput className="h-full min-h-0 flex-col items-stretch">{children}</PromptInput></div>
    </DialogContent>
  </Dialog>;

  return <Card className={cn("gap-0 overflow-visible p-0", !open && "hidden")}>
    <PromptInput data-canvas-node-editor data-expanded="false" aria-label={`${title}，节点编辑`} className="group/editor relative flex h-[clamp(7rem,calc(100dvh-var(--canvas-dock-clearance)-8.5rem),12.5rem)] min-h-0 w-full flex-col items-stretch" onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }}>
      <div className="absolute right-2 top-2 z-30 flex items-center gap-1">
        {headerActions}
        {resize}
      </div>
      <div className="min-h-0 w-full flex-1">{children}</div>
    </PromptInput>
  </Card>;
}
