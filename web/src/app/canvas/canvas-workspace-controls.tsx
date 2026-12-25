import { AgentIcon } from "@/components/agent/agent-icon";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Card } from "@/components/ui/card";
import { Toggle } from "@/components/ui/toggle";
import { CaretDownIcon as ChevronDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { QuestionIcon as CircleHelp } from "@phosphor-icons/react/dist/csr/Question";
import { FolderOpenIcon as FolderOpen } from "@phosphor-icons/react/dist/csr/FolderOpen";
import { SquaresFourIcon as Grid2X2 } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { HandIcon as Hand } from "@phosphor-icons/react/dist/csr/Hand";
import { ClockCounterClockwiseIcon as History } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { MagnetIcon as Magnet } from "@phosphor-icons/react/dist/csr/Magnet";
import { MapTrifoldIcon as Map } from "@phosphor-icons/react/dist/csr/MapTrifold";
import { CursorIcon as MousePointer2 } from "@phosphor-icons/react/dist/csr/Cursor";
import { SidebarSimpleIcon as PanelLeft } from "@phosphor-icons/react/dist/csr/SidebarSimple";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { ArrowBendUpRightIcon as Redo2 } from "@phosphor-icons/react/dist/csr/ArrowBendUpRight";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { ArrowBendUpLeftIcon as Undo2 } from "@phosphor-icons/react/dist/csr/ArrowBendUpLeft";
import { UploadSimpleIcon as Upload } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { GraphIcon as Waypoints } from "@phosphor-icons/react/dist/csr/Graph";
import { useState, type ReactNode } from "react";

import { canvasWorkspaceControlsLayout, type CanvasTool } from "./canvas-workspace-layout";
import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM } from "@/app/canvas/canvas-viewport";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipHint } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { CanvasNode } from "@/services/api/canvas";
import { CanvasScriptNavigation } from "./canvas-script-navigation";

import type { CanvasCreatableNodeType } from "./canvas-node-specs";
import { canvasQuickActions, nodeMeta } from "./canvas-node-icons";

export const CANVAS_DOCK_BREAKPOINT = 560;
export const CANVAS_DOCK_MIN_WIDTH = 282;
export const CANVAS_DOCK_COMPACT_WIDTH = 316;
export const CANVAS_DOCK_WIDTH = 537;

function NodeOptions({ types, onCreate }: { types: CanvasCreatableNodeType[]; onCreate: (type: CanvasCreatableNodeType) => void }) {
  return types.map(type => {
    const { label, description, icon: Icon } = nodeMeta[type];
    return (
      <Button variant="ghost" key={type} type="button" className="flex w-full items-center text-left justify-start h-auto min-h-8 whitespace-normal py-1" onClick={() => onCreate(type)}>
        <Icon />
        <span className="min-w-0"><span className="block text-xs font-medium">{label}</span><span className="block text-[11px] leading-5 text-muted-foreground">{description}</span></span>
      </Button>
    );
  });
}

export function CanvasNodeCreatePalette({ types, point, viewport, connecting, onUpload, onAssets, onCreate }: {
  point: { x: number; y: number };
  viewport: { width: number; height: number };
  connecting?: boolean;
  onUpload: () => void;
  onAssets: () => void;
  types: CanvasCreatableNodeType[];
  onCreate: (type: CanvasCreatableNodeType) => void;
}) {
  const width = Math.min(272, Math.max(0, viewport.width - 24));
  const height = Math.min(532, Math.max(0, viewport.height - 24));
  return (
    <Card data-connection-create-menu={connecting || undefined} data-node-create-menu={!connecting || undefined} data-canvas-no-pan className="absolute z-[60] flex flex-col overflow-hidden gap-0 p-0" style={{ width, maxHeight: height, left: Math.max(12, Math.min(point.x, viewport.width - width - 12)), top: Math.max(12, Math.min(point.y, viewport.height - height - 12)) }}>
      <p className="shrink-0 border-b border-border/70 px-3 py-2.5 text-xs font-semibold">{connecting ? "创建节点并连接" : "添加到画布"}</p>
      <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain"><div className="min-w-0 p-1.5"><NodeOptions types={types} onCreate={onCreate} /></div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
      <Separator />
      <div className="grid shrink-0 gap-1 p-1.5">
        <Button variant="ghost" size="sm" className="justify-start" onClick={onUpload}><Upload />上传本地文件</Button>
        <Button variant="ghost" size="sm" className="justify-start" onClick={onAssets}><FolderOpen />从资产库选择</Button>
      </div>
    </Card>
  );
}

type CanvasWorkspaceControlsProps = {
  controlsRef: (element: HTMLDivElement | null) => void;
  readOnly?: boolean;
  width: number;
  zoom: number;
  selectedCount: number;
  canUndo: boolean;
  canRedo: boolean;
  uploading: boolean;
  miniMapOpen: boolean;
  hasNodes: boolean;
  assetsOpen: boolean;
  agentOpen: boolean;
  agentRunning?: boolean;
  onAgent: () => void;
  managementOpen: boolean;
  historyOpen: boolean;
  showConnections: boolean;
  snapToGrid: boolean;
  types: CanvasCreatableNodeType[];
  onCreate: (type: CanvasCreatableNodeType) => void;
  onUpload: () => void;
  onAssets: () => void;
  onManagement: () => void;
  onHistory: () => void;
  onArrange: () => void;
  onToggleConnections: () => void;
  onToggleSnap: () => void;
  tool: CanvasTool;
  onToolChange: (tool: CanvasTool) => void;
  onUndo: () => void;
  onRedo: () => void;
  onDelete: () => void;
  onZoom: (zoom: number) => void;
  onFocusSelection: () => void;
  onFit: () => void;
  scripts: readonly CanvasNode[];
  nodes: readonly CanvasNode[];
  onFocusNode: (id: string) => void;
  onFitScript: (id: string) => void;
  onMiniMap: () => void;
  onShortcuts: () => void;
};

export function CanvasWorkspaceControls(props: CanvasWorkspaceControlsProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const compact = props.width < CANVAS_DOCK_BREAKPOINT;
  const { stacked, showManagementLabel } = canvasWorkspaceControlsLayout(props.width, props.agentOpen);
  const create = (type: CanvasCreatableNodeType) => { setCreateOpen(false); props.onCreate(type); };
  const surface = "pointer-events-auto flex h-12 max-w-full items-center justify-center gap-1 rounded-xl border border-border/80 bg-card px-1.5";
  return (
    <div ref={props.controlsRef} data-canvas-controls className={cn("pointer-events-none absolute inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 flex items-center", stacked ? "flex-col gap-2" : "h-12 justify-center")}>
      <div data-canvas-view-controls role="group" aria-label="画布视图" className={cn(surface, !stacked && "absolute left-0", stacked && !compact && "self-start")}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant={props.managementOpen ? "secondary" : "ghost"} size={showManagementLabel ? "default" : "icon"} aria-label="资产管理" aria-expanded={props.managementOpen} onClick={props.onManagement}>
              <PanelLeft />{showManagementLabel && "资产管理"}
            </Button>
          </TooltipTrigger>
          <TooltipContent>资产管理</TooltipContent>
        </Tooltip>
        <ControlButton label="整理画布" disabled={props.readOnly || !props.hasNodes} onClick={props.onArrange}><Grid2X2 /></ControlButton>
        <ControlButton label="画布小地图" active={props.miniMapOpen} disabled={!props.hasNodes} onClick={props.onMiniMap}><Map /></ControlButton>
        <ControlButton label={props.showConnections ? "隐藏节点连线" : "显示节点连线"} active={props.showConnections} onClick={props.onToggleConnections}><Waypoints /></ControlButton>
        <ControlButton label="网格吸附" active={props.snapToGrid} onClick={props.onToggleSnap}><Magnet /></ControlButton>
        <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
        <CanvasZoomOptions selectedCount={props.selectedCount} onFocusSelection={props.onFocusSelection} zoom={props.zoom} onZoom={props.onZoom} onFit={props.onFit} scripts={props.scripts} nodes={props.nodes} onFitScript={props.onFitScript} onFocusNode={props.onFocusNode} />
      </div>
      <div data-canvas-workspace-dock className="flex w-max max-w-full items-center gap-1.5 sm:gap-2">
        <div className={cn(surface, "min-w-0", compact && "h-auto py-1.5 [&_button]:size-7 [&_button]:p-0")}>
          <div data-canvas-toolbar role="group" aria-label="画布操作" className={cn("flex items-center gap-1", compact && "flex-col")}>
            <div className="flex items-center gap-1">
              <Popover open={createOpen && !props.readOnly} onOpenChange={setCreateOpen}>
                <TooltipHint content={"添加节点"}><span className="inline-flex shrink-0"><PopoverTrigger asChild><Button size="icon"  aria-label="添加节点" disabled={props.readOnly}><Plus  /></Button></PopoverTrigger></span></TooltipHint>
                <PopoverContent side="top" align="center" className="w-[272px]"><ScrollArea data-slot="popover-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
                  <p className="px-2 py-2 text-xs font-semibold">添加到画布</p>
                  <NodeOptions types={props.types} onCreate={create} />
                  <div className="mt-1 border-t border-border pt-1"><Button variant="ghost" className="w-full justify-start" disabled={props.uploading} onClick={() => { setCreateOpen(false); props.onUpload(); }}>{props.uploading ? <Spinner /> : <Upload />}上传资产</Button></div>
                </ScrollArea></PopoverContent>
              </Popover>
              {canvasQuickActions.map(({ type, icon: Icon, label }) => props.types.includes(type) ? (
                <ControlButton key={type} label={label} disabled={props.readOnly} onClick={() => create(type)}><Icon /></ControlButton>
              ) : null)}
              <CanvasToolPicker tool={props.tool} onChange={props.onToolChange} />
            </div>
            {!compact && <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />}
            <div className="flex items-center gap-1">
              <ControlButton label="资产库" disabled={props.readOnly} active={props.assetsOpen} onClick={props.onAssets}><FolderOpen /></ControlButton>
              <ControlButton label="生成历史" disabled={props.readOnly} active={props.historyOpen} onClick={props.onHistory}><History /></ControlButton>
              <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
              <ControlButton label="撤销" disabled={props.readOnly || !props.canUndo} onClick={props.onUndo}><Undo2 /></ControlButton>
              <ControlButton label="重做" disabled={props.readOnly || !props.canRedo} onClick={props.onRedo}><Redo2 /></ControlButton>
              <ControlButton label={props.selectedCount ? `删除所选（${props.selectedCount}）` : "删除所选"} disabled={props.readOnly || !props.selectedCount} danger onClick={props.onDelete}><Trash2 /></ControlButton>
              <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
              <ControlButton label="快捷键" onClick={props.onShortcuts}><CircleHelp /></ControlButton>
            </div>
          </div>
        </div>
        {!props.agentOpen ? <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="outline" size="xs" data-canvas-agent-trigger aria-label={props.agentRunning ? "Agent 正在执行，打开对话" : "打开 Agent"} aria-expanded={props.agentOpen} onClick={props.onAgent} className="pointer-events-auto relative size-12 flex-col gap-0.5">
              <AgentIcon className="size-5" />
              Agent
              {props.agentRunning ? <Spinner className="absolute -right-1 -top-1 size-3.5" /> : null}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{props.agentRunning ? "Agent 正在执行 · 点击查看进度或停止" : "打开 Agent 对话"}</TooltipContent>
        </Tooltip> : null}
      </div>
    </div>
  );
}

function CanvasToolPicker({ tool, onChange }: { tool: CanvasTool; onChange: (tool: CanvasTool) => void }) {
  const [open, setOpen] = useState(false);
  const label = tool === "select" ? "选择工具（V）" : "抓手工具（H）";
  return <Popover open={open} onOpenChange={setOpen}>
    <TooltipHint content={label}><span className="inline-flex shrink-0"><PopoverTrigger asChild><Button type="button" variant="secondary" size="icon" aria-label={label} >{tool === "select" ? <MousePointer2  /> : <Hand  />}</Button></PopoverTrigger></span></TooltipHint>
    <PopoverContent side="top" align="start" className="w-48" aria-label="画布工具"><ScrollArea data-slot="popover-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
      <div role="group" aria-label="选择画布工具" className="flex flex-col gap-1">
        {([{ value: "select", label: "选择 / 移动", description: "选中、框选和拖动节点", key: "V", icon: MousePointer2 }, { value: "pan", label: "抓手", description: "平移画布，不移动节点", key: "H", icon: Hand }] as const).map(({ value, label, description, key, icon: Icon }) => <Toggle  key={value} type="button" pressed={tool === value} aria-description={description} onClick={() => { onChange(value); setOpen(false); }} className="flex w-full shrink-0 items-center text-left justify-start h-auto min-h-8 whitespace-normal py-2">
          <Icon className="shrink-0" /><span className="min-w-0 flex-1 whitespace-nowrap text-xs font-medium">{label}</span><Kbd>{key}</Kbd>
        </Toggle>)}
      </div>
    </ScrollArea></PopoverContent>
  </Popover>;
}

function CanvasZoomOptions({ selectedCount, onFocusSelection, zoom, onZoom, onFit, scripts, nodes, onFitScript, onFocusNode }: Pick<CanvasWorkspaceControlsProps, "selectedCount" | "onFocusSelection" | "zoom" | "onZoom" | "onFit" | "scripts" | "nodes" | "onFitScript" | "onFocusNode">) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const percentage = Math.round(zoom * 100);
  const apply = (value: number) => { onZoom(value); setOpen(false); };
  const commit = () => {
    const value = Number(draft.trim());
    if (!draft.trim() || !Number.isFinite(value)) { setDraft(String(percentage)); return; }
    apply(Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, value / 100)));
  };
  const shortcut = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setDraft(String(percentage)); }}>
      <PopoverTrigger asChild><Button variant="ghost" className="tabular-nums" aria-label="缩放比例">{percentage}%<ChevronDown  /></Button></PopoverTrigger>
      <PopoverContent side="top" align="start" className="max-h-[min(640px,var(--radix-popover-content-available-height))] w-[min(320px,calc(100vw-2rem))]"><ScrollArea data-slot="popover-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
        <form className="relative mb-2" onSubmit={(event) => { event.preventDefault(); commit(); }}>
          <Input type="number" min={CANVAS_MIN_ZOOM * 100} max={CANVAS_MAX_ZOOM * 100} step="any" aria-label="缩放百分比" className="pr-8 tabular-nums" value={draft} onChange={(event) => setDraft(event.target.value)} />
          <span className="pointer-events-none absolute right-3 top-2.5 text-sm text-muted-foreground">%</span>
        </form>
        <Button variant="ghost" className="w-full justify-between" disabled={zoom >= CANVAS_MAX_ZOOM} onClick={() => apply(zoom * 1.2)}>放大<Kbd>{shortcut} +</Kbd></Button>
        <Button variant="ghost" className="w-full justify-between" disabled={zoom <= CANVAS_MIN_ZOOM} onClick={() => apply(zoom / 1.2)}>缩小<Kbd>{shortcut} −</Kbd></Button>
        <Button variant="ghost" className="w-full justify-between" onClick={() => { onFit(); setOpen(false); }}>适合屏幕<Kbd>{shortcut} 0</Kbd></Button>
        {selectedCount > 0 && <Button variant="ghost" className="w-full justify-between" onClick={() => { setOpen(false); onFocusSelection(); }}>聚焦选中节点<Kbd>F</Kbd></Button>}
        {scripts.length ? <CanvasScriptNavigation scripts={scripts} nodes={nodes} onFitScript={id => { onFitScript(id); setOpen(false); }} onFocusNode={id => { onFocusNode(id); setOpen(false); }} /> : null}
        <div className="my-1 border-t border-border" />
        {[0.5, 1, CANVAS_MAX_ZOOM].map((value) => <Button key={value} variant="ghost" className="w-full justify-start" onClick={() => apply(value)}>缩放至{value * 100}%</Button>)}
      </ScrollArea></PopoverContent>
    </Popover>
  );
}

function ControlButton({ label, active, danger, children, ...props }: { label: string; active?: boolean; danger?: boolean; children: ReactNode } & React.ComponentProps<typeof Button>) {
  return <Tooltip><TooltipTrigger asChild><Button type="button" variant={danger ? "destructive" : active ? "secondary" : "ghost"} size="icon" aria-label={label} aria-pressed={active} className="shrink-0" {...props}>{children}</Button></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
}
