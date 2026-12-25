import { PlusCircleIcon } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { RowsIcon } from "@phosphor-icons/react/dist/csr/Rows";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import type { DragEventHandler, ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Item } from "@/components/ui/item";
import { TooltipButton } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { nodeMeta } from "./canvas-node-icons";

export function CanvasViewButton({ grid, onChange }: { grid: boolean; onChange: (grid: boolean) => void }) {
  return <TooltipButton type="button" tooltip={grid ? "列表视图" : "缩略图视图"} onClick={() => onChange(!grid)}>
    {grid ? <RowsIcon /> : <SquaresFourIcon />}
  </TooltipButton>;
}

export function CanvasAssetView({ grid, children }: { grid: boolean; children: ReactNode }) {
  return <div className={grid ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,108px),1fr))] gap-x-1 gap-y-2" : "space-y-0.5"}>
    {children}
  </div>;
}

export function CanvasAssetPreview({ grid, children }: { grid: boolean; children: ReactNode }) {
  return <Item variant="muted" className={cn("pointer-events-none relative shrink-0 justify-center overflow-hidden p-0",
    grid ? "aspect-[5/4] w-full" : "size-12")}>
    {children}
  </Item>;
}

type CanvasAssetTileProps = {
  grid: boolean;
  title: string;
  kind: keyof typeof nodeMeta;
  children: ReactNode;
  generatedAt?: number;
  disabled: boolean;
  onInsert: () => void;
  onDragStart: DragEventHandler<HTMLButtonElement>;
  onDragEnd?: DragEventHandler<HTMLButtonElement>;
};

export function CanvasAssetTile({ grid, title, kind, children, generatedAt, disabled, onInsert, onDragStart, onDragEnd }: CanvasAssetTileProps) {
  const { label, icon: Icon } = nodeMeta[kind];
  return (
    <Item data-item-surface className="group min-w-0 p-0">
      <Button data-item-action type="button" variant="ghost" disabled={disabled} draggable={!disabled}
        aria-label={`插入资产：${title}`} data-tooltip={title}
        className={cn("h-auto w-full min-w-0 justify-start gap-2.5 p-1.5 text-left", grid && "flex-col items-stretch gap-1.5 p-1")}
        onClick={onInsert} onDragStart={onDragStart} onDragEnd={onDragEnd}>
        <CanvasAssetPreview grid={grid}>
          {children}
          {grid && <Badge variant="secondary" className="absolute top-1.5 right-1.5 size-6 p-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"><PlusCircleIcon /></Badge>}
        </CanvasAssetPreview>
        <span className="@container flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[13px] leading-5">{title}</span>
          <span className="flex items-center gap-1 text-[11px] leading-4 font-normal text-muted-foreground">
            <Icon className="size-3.5" /><span className={generatedAt && generatedAt > 0 ? "sr-only @[120px]:not-sr-only" : undefined}>{label}</span>
            {generatedAt && generatedAt > 0 ? <time className="ml-auto truncate tabular-nums">{new Date(generatedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time> : null}
          </span>
        </span>
      </Button>
    </Item>
  );
}
