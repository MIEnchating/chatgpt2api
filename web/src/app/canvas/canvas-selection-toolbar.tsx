import { useState } from "react";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { TrashSimpleIcon } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { toast } from "sonner";
import { CanvasActionAnchor, CanvasNodeActionBar } from "./canvas-node-toolbar";
import { Spinner } from "@/components/ui/spinner";
import { TooltipButton } from "@/components/ui/tooltip";
import type { CanvasDocument, CanvasNode } from "@/services/api/canvas";
import { visibleCanvasNodes } from "./canvas-batches";
import { canvasNodeBounds, canGroupCanvasNodes } from "./canvas-groups";
import { canvasSelectionDeliverableIDs, downloadCanvasDeliverables } from "./canvas-media-download";

export function CanvasSelectionToolbar({ nodes, ids, viewport, size, onGroup, onCopy, onDelete }: {
  nodes: CanvasNode[];
  ids: Set<string>;
  viewport: CanvasDocument["viewport"];
  size: { width: number; height: number };
  onGroup: () => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const selected = visibleCanvasNodes(nodes).filter(node => ids.has(node.id));
  if (selected.length < 2) return null;
  const bounds = canvasNodeBounds(selected);
  const left = viewport.x + bounds.left * viewport.zoom - 14;
  const right = viewport.x + bounds.right * viewport.zoom + 14;
  const top = viewport.y + bounds.top * viewport.zoom - 14;
  const bottom = viewport.y + bounds.bottom * viewport.zoom + 14;
  if (left >= size.width || right <= 0 || top >= size.height || bottom <= 0) return null;
  const files = canvasSelectionDeliverableIDs(ids, nodes);
  async function download() {
    setDownloading(true);
    try {
      await downloadCanvasDeliverables(files, nodes, "画布选区.zip", true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "下载失败");
    } finally {
      setDownloading(false);
    }
  }
  return <div className="pointer-events-none absolute inset-0 z-20 @container">
    <div data-canvas-selection className="absolute" style={{ left, top, width: right - left, height: bottom - top }}>
      <div aria-hidden className="absolute inset-0 rounded-xl border border-dashed border-primary" />
      <CanvasActionAnchor>
        <CanvasNodeActionBar>
          <span className="px-2 text-xs whitespace-nowrap tabular-nums">已选 {ids.size}</span>
          <TooltipButton tooltip="编组" disabled={!canGroupCanvasNodes(selected)} onClick={onGroup}><SquaresFourIcon /></TooltipButton>
          <TooltipButton tooltip="复制所选节点" onClick={onCopy}><CopyIcon /></TooltipButton>
          <TooltipButton tooltip={files.length ? `下载 ${files.length} 个成品` : "暂无可下载的成品"} disabled={downloading || !files.length} onClick={() => void download()}>{downloading ? <Spinner /> : <DownloadSimpleIcon />}</TooltipButton>
          <TooltipButton tooltip="删除所选节点" onClick={onDelete}><TrashSimpleIcon /></TooltipButton>
        </CanvasNodeActionBar>
      </CanvasActionAnchor>
    </div>
  </div>;
}
