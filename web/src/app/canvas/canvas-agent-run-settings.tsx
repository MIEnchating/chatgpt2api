import { useEffect, useState } from "react";
import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { TooltipHint } from "@/components/ui/tooltip";
import type { CanvasAgentConfig } from "./agent/canvas-agent-types";

export function CanvasAgentRunSettings({ config, busy, onChange }: {
  config: CanvasAgentConfig;
  busy: boolean;
  onChange: (patch: Partial<CanvasAgentConfig>) => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (busy) setOpen(false); }, [busy]);
  return <>
    <TooltipHint content="媒体生成设置"><Button type="button" size="icon" variant="ghost" aria-label="媒体生成设置" aria-haspopup="dialog" aria-expanded={open && !busy} disabled={busy} onClick={() => setOpen(true)}><SlidersHorizontalIcon /></Button></TooltipHint>
    {open && !busy ? <Dialog open onOpenChange={setOpen}><DialogContent className="sm:max-w-sm">
      <DialogHeader><DialogTitle>媒体生成设置</DialogTitle><DialogDescription>设置本地 Codex 的媒体生成方式。</DialogDescription></DialogHeader>
      <div className="flex items-center gap-3"><ImageSquareIcon /><Label htmlFor="canvas-agent-auto-generate" className="flex-1">自动生成媒体</Label><Switch id="canvas-agent-auto-generate" checked={config.autoGenerateMedia === true} onCheckedChange={autoGenerateMedia => onChange({ autoGenerateMedia })} /></div>
      <p className="text-xs text-muted-foreground">关闭后先创建节点，由你确认生成。</p>
      <DialogFooter><Button onClick={() => setOpen(false)}>完成</Button></DialogFooter>
    </DialogContent></Dialog> : null}
  </>;
}
