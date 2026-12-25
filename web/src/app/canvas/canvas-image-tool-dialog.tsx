import { useState, type CSSProperties, type KeyboardEventHandler, type ReactNode } from "react";
import { ArrowsOutIcon } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import { ArrowsInIcon } from "@phosphor-icons/react/dist/csr/ArrowsIn";
import { TooltipButton } from "@/components/ui/tooltip";
import type { Icon } from "@phosphor-icons/react";
import { CanvasImageViewport } from "./canvas-image-viewport";
import { EditableImageFrame } from "@/components/editable-image-frame";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import type { useEditableImageSource } from "@/components/use-editable-image-source";
import { cn } from "@/lib/utils";

export function CanvasImageToolDialog({
  open, busy, source, zoomable, onKeyDown, title, icon: Icon, description, children, settings, dragCursor, secondaryAction, confirm, disabled, onClose, onConfirm,
}: {
  open: boolean;
  busy: boolean;
  source: ReturnType<typeof useEditableImageSource>;
  title: string;
  icon: Icon;
  description: ReactNode;
  children: ReactNode;
  settings: ReactNode;
  dragCursor?: string;
  zoomable?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  secondaryAction?: { label: string; pending: boolean; onClick: () => void };
  confirm: string;
  disabled?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose(); }}>
    <DialogContent onKeyDown={onKeyDown} data-canvas-no-pan data-canvas-no-zoom showCloseButton={!busy}
      className={cn("w-[min(96vw,1080px)] max-w-[calc(100%-1rem)] gap-0 p-0 sm:max-w-none md:h-[clamp(640px,86dvh,840px)]", dragCursor && "tool-dragging")}
      style={{ "--tool-cursor": dragCursor } as CSSProperties}>
      <DialogHeader className="flex-row items-center gap-2 py-2 pr-12 pl-4 sm:gap-4 sm:py-3 sm:pl-5">
        <DialogTitle className="flex shrink-0 items-center gap-2 sm:text-lg"><Icon className="hidden size-5 sm:block" /><span>{title}</span></DialogTitle>
        <TooltipButton className="md:hidden" tooltip={expanded ? "收起预览" : "展开预览"} aria-pressed={expanded}
          onClick={() => setExpanded(!expanded)}>{expanded ? <ArrowsInIcon /> : <ArrowsOutIcon />}</TooltipButton>
        <Separator orientation="vertical" className="my-1 hidden sm:block" />
        <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
          {source.width > 0 && `原图  ${source.width} × ${source.height} px`}
        </span>
      </DialogHeader>
      <Separator />
      <div className="flex min-h-0 flex-col md:grid md:flex-1 md:grid-cols-[minmax(0,1fr)_clamp(310px,32vw,352px)]">
        <div className={cn("canvas-grid canvas-image-preview-grid relative flex min-h-0 shrink-0 flex-col md:h-full",
          expanded ? "h-[min(62dvh,calc(100dvh-15rem))]" : "h-[clamp(108px,33dvh,380px)]")}>
          {zoomable ? <CanvasImageViewport key={source.url} source={source} description={description}>{children}</CanvasImageViewport> : <>
            <EditableImageFrame source={source} className="min-h-0 flex-1">
              <div className="absolute inset-3 flex items-center justify-center [container-type:size] md:inset-8"
                style={{ "--image-width": `min(100cqw, ${100 * source.width / (source.height || 1)}cqh)` } as CSSProperties}>
                {children}
              </div>
            </EditableImageFrame>
            <DialogDescription className="flex shrink-0 items-center justify-center gap-2 px-3 pb-3 text-center text-xs leading-5 md:pb-5">
              {description}
            </DialogDescription>
          </>}
        </div>
        <ScrollArea className="min-h-0 flex-1" contentClassName="flex flex-col gap-3 p-4 md:gap-5 md:p-6">
          {settings}
        </ScrollArea>
      </div>
      <DialogFooter className="mx-0 mb-0 shrink-0 flex-row flex-wrap items-center justify-end px-2 py-3 sm:px-5">
        <Button variant="outline" className="sm:min-w-20" disabled={busy} onClick={onClose}>取消</Button>
        {secondaryAction && <Button variant="outline" disabled={busy || !source.url} onClick={secondaryAction.onClick}>
          {secondaryAction.pending ? "导出中" : secondaryAction.label}
        </Button>}
        <Button className="sm:min-w-28 max-sm:flex-1" disabled={busy || disabled || !source.url} onClick={onConfirm}>
          {busy && !secondaryAction?.pending ? "处理中" : <><Icon /><span>{confirm}</span></>}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
