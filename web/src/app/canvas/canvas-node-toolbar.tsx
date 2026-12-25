import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import type { CanvasDocument, CanvasNode } from "@/services/api/canvas";

export function CanvasNodeActionBar({ children, leading, trailing, preview }: {
  children: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  preview?: boolean;
}) {
  return <Card data-canvas-node-quick-actions={preview ? undefined : ""} aria-label={preview ? "快捷工具预览" : "节点快捷操作"}
    className="w-fit max-w-full flex-row items-center gap-1 p-1.5">
    {leading}
    {children && <ScrollAreaRoot type="auto" className="relative -mb-1.5 min-w-0 overflow-hidden pb-1.5">
      <ScrollAreaViewport className="w-full overscroll-x-contain" onWheel={event => {
        if (!event.deltaX && !event.shiftKey && !event.ctrlKey) event.currentTarget.scrollLeft += event.deltaY;
      }}>
        <div className="flex w-max items-center gap-1" inert={preview}>{children}</div>
      </ScrollAreaViewport>
      <ScrollBar orientation="horizontal" className="data-horizontal:h-1.5" />
    </ScrollAreaRoot>}
    {trailing}
  </Card>;
}

export function CanvasActionAnchor({ nodeID, children }: { nodeID?: string; children: ReactNode }) {
  return <div data-canvas-node-toolbar data-canvas-no-pan data-toolbar-node-id={nodeID} role="group"
    aria-label={nodeID ? "选中节点操作" : "多选节点操作"}
    className="pointer-events-auto absolute bottom-full left-1/2 mb-3 flex w-max max-w-[calc(100cqw-1rem)] -translate-x-1/2 items-center">
    {children}
  </div>;
}

export function CanvasNodeToolbar({ node, viewport, expanded, editor, children }: {
  node: Pick<CanvasNode, "id" | "x" | "y" | "width" | "height">;
  viewport: CanvasDocument["viewport"];
  expanded: boolean;
  editor: ReactNode;
  children: ReactNode;
}) {
  // Mirror the node bounds in screen space so the controls keep their own scale.
  const bounds = {
    left: node.x * viewport.zoom + viewport.x,
    top: node.y * viewport.zoom + viewport.y,
    width: node.width * viewport.zoom,
    height: node.height * viewport.zoom,
  };

  return <div data-canvas-node-overlays className="pointer-events-none absolute inset-x-0 top-0 bottom-[var(--canvas-dock-clearance)] z-20 @container" onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()}>
    <div className="absolute" style={bounds}>
      <CanvasActionAnchor nodeID={node.id}>{children}</CanvasActionAnchor>
      <div data-canvas-node-input-anchor data-canvas-no-pan hidden={!expanded}
        className="pointer-events-auto absolute top-full left-1/2 mt-3 w-[calc(100cqw-1rem)] max-w-[640px] -translate-x-1/2">
        {editor}
      </div>
    </div>
  </div>;
}
