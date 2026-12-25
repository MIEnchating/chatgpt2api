import { GenerationErrorCopy } from "@/components/generation/generation-error-copy";
import { ErrorIndicator } from "@/components/error-alert";
import { ArrowClockwiseIcon as RefreshCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import type { CanvasNode } from "@/services/api/canvas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { canvasGenerationNeedsRecovery } from "./canvas-generation-context";

export function CanvasNodeGenerationError({ node, onRetry }: { node: CanvasNode; onRetry: () => void }) {
  const recovering = canvasGenerationNeedsRecovery(node);
  return <div className="flex size-full flex-col items-center justify-center gap-3 bg-card px-6 text-center">
    <ErrorIndicator />
    <ScrollArea data-canvas-no-pan className="max-h-[calc(100%-88px)] max-w-[260px] select-text" contentClassName="whitespace-pre-wrap wrap-anywhere px-1 text-xs leading-5" onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
      {node.generation_error || "生成失败"}
    </ScrollArea>
    {recovering ? <Badge variant="secondary">待同步</Badge> : null}
    <div className="flex items-center gap-1"><Button variant="outline" data-canvas-no-pan type="button" onMouseDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onRetry(); }}><RefreshCw />{recovering ? "同步原任务" : "重试"}</Button><GenerationErrorCopy node={node} /></div>
  </div>;
}
