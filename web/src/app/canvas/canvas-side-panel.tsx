import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { SquareIcon } from "@phosphor-icons/react/dist/csr/Square";
import { CheckSquareIcon } from "@phosphor-icons/react/dist/csr/CheckSquare";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { CanvasAssetPreview, CanvasAssetTile, CanvasAssetView, CanvasViewButton } from "./canvas-asset-view";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { canvasLogicalNodes } from "./canvas-batches";
import { canDownloadCanvasNode, canvasSelectionDeliverableIDs, downloadCanvasDeliverables } from "./canvas-media-download";
import { toast } from "sonner";
import { nodeMeta } from "./canvas-node-icons";
import type { CanvasGenerationResult } from "./canvas-history";
import { Spinner } from "@/components/ui/spinner";
import { LoadingState } from "@/components/ui/loading-state";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Item, ItemMedia } from "@/components/ui/item";
import { Toggle } from "@/components/ui/toggle";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { BookOpenTextIcon as BookOpen } from "@phosphor-icons/react/dist/csr/BookOpenText";
import { CaretRightIcon as ChevronRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { hasPromptPreview } from "@/app/image/prompt-preview-file";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { ImagesIcon as Images } from "@phosphor-icons/react/dist/csr/Images";
import { ArrowLineLeftIcon as ArrowLeftToLine } from "@phosphor-icons/react/dist/csr/ArrowLineLeft";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { MagnifyingGlassIcon as Search } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import type { Icon } from "@phosphor-icons/react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";

import {
  fetchPromptMarketPrompts,
  normalizePromptMarketSources,
  preparePromptMarketEntries,
  searchPromptMarketEntries,
  type BananaPrompt,
  type PromptMarketEntry,
} from "@/app/image/banana-prompts";
import { PromptMarketSourceAlert } from "@/app/image/components/prompt-market-source-alert";
import { AssetVideoThumbnail } from "@/app/assets/asset-display";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { canvasNodeTreeRows } from "@/app/canvas/canvas-node-tree";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/search-input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import { fetchPromptSourcesConfig } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useStableCallback } from "@/lib/use-stable-callback";
import type { CanvasNode } from "@/services/api/canvas";

export type CanvasSidePanelTab = "canvas" | "assets" | "prompts";

export type CanvasPromptInsertMode = "text" | "image" | "both";
type CanvasSidePanelProps = {
  disabledModules: readonly string[];
  sessionKey: string;
  nodes: CanvasNode[];
  selectedNodeIDs: Set<string>;
  open: boolean;
  width: number;
  tab: CanvasSidePanelTab;
  generationResults: CanvasGenerationResult[];
  onOpenChange: (open: boolean) => void;
  onWidthChange: (width: number) => void;
  onTabChange: (tab: CanvasSidePanelTab) => void;
  onFocusNode: (nodeID: string) => void;
  onInsertResult: (id: string) => void;
  renderAssets: (source: "my-assets" | "library", grid: boolean, closeOnMobile: () => void) => ReactNode;
  onInsertPrompt: (prompt: BananaPrompt, mode: CanvasPromptInsertMode) => Promise<boolean>;
};

const PANEL_MIN_WIDTH = 260;
const PANEL_MAX_WIDTH = 480;

const NODE_FILTERS: Array<{ value: "all" | CanvasNode["type"]; label: string }> = [
  { value: "all", label: "全部类型" },
  ...Object.entries(nodeMeta).map(([value, meta]) => ({ value: value as CanvasNode["type"], label: meta.label })),
];

type SidePanelPromptData = {
  prompts: PromptMarketEntry[];
  failedSources: string[];
  categories: Array<{ id: string; label: string; builtin?: boolean }>;
};

type SidePanelPromptCacheEntry = {
  data: SidePanelPromptData;
  expiresAt: number;
};

const sidePanelPromptCache = new Map<string, SidePanelPromptCacheEntry>();
const sidePanelPromptRequests = new Map<string, Promise<SidePanelPromptData>>();
const SIDE_PANEL_PROMPT_CATEGORY_PAGE_SIZE = 12;
const SIDE_PANEL_PROMPT_CACHE_TTL_MS = 5 * 60_000;
const SIDE_PANEL_PROMPT_CACHE_LIMIT = 8;

function cachedSidePanelPrompts(sessionKey: string) {
  const key = sessionKey.trim();
  const cached = sidePanelPromptCache.get(key);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    sidePanelPromptCache.delete(key);
    return null;
  }
  return cached.data;
}

function cacheSidePanelPrompts(sessionKey: string, data: SidePanelPromptData) {
  sidePanelPromptCache.delete(sessionKey);
  sidePanelPromptCache.set(sessionKey, { data, expiresAt: Date.now() + SIDE_PANEL_PROMPT_CACHE_TTL_MS });
  while (sidePanelPromptCache.size > SIDE_PANEL_PROMPT_CACHE_LIMIT) {
    const oldestKey = sidePanelPromptCache.keys().next().value;
    if (typeof oldestKey !== "string") break;
    sidePanelPromptCache.delete(oldestKey);
  }
}

function loadSidePanelPrompts(sessionKey: string, force = false) {
  const key = sessionKey.trim();
  if (!key) return Promise.reject(new Error("登录会话无效"));
  if (force) sidePanelPromptCache.delete(key);
  const cached = cachedSidePanelPrompts(key);
  if (cached) return Promise.resolve(cached);
  const currentRequest = sidePanelPromptRequests.get(key);
  if (currentRequest && !force) return currentRequest;
  const pending = fetchPromptSourcesConfig()
    .then(async ({ sources: configuredSources }) => {
      const sources = normalizePromptMarketSources(configuredSources);
      const { prompts, failedSources } = await fetchPromptMarketPrompts(undefined, sources);
      return {
        prompts: preparePromptMarketEntries(prompts),
        failedSources,
        categories: sources.filter((source) => source.enabled).map(({ id, label, builtin }) => ({ id, label, builtin })),
      };
    });
  let tracked: Promise<SidePanelPromptData>;
  tracked = pending
    .then((data) => {
      if (sidePanelPromptRequests.get(key) === tracked && !data.failedSources.length) {
        cacheSidePanelPrompts(key, data);
      }
      return data;
    })
    .finally(() => {
      if (sidePanelPromptRequests.get(key) === tracked) {
        sidePanelPromptRequests.delete(key);
      }
    });
  sidePanelPromptRequests.set(key, tracked);
  return tracked;
}

export function CanvasSidePanel(props: CanvasSidePanelProps) {
  const onOpenChange = useStableCallback(props.onOpenChange);
  const onWidthChange = useStableCallback(props.onWidthChange);
  const onTabChange = useStableCallback(props.onTabChange);
  const onFocusNode = useStableCallback(props.onFocusNode);
  const onInsertResult = useStableCallback(props.onInsertResult);
  const renderAssets = useStableCallback(props.renderAssets);
  const onInsertPrompt = useStableCallback(props.onInsertPrompt);
  return <MemoizedCanvasSidePanel {...props} onOpenChange={onOpenChange} onWidthChange={onWidthChange} onTabChange={onTabChange}
    onFocusNode={onFocusNode} onInsertResult={onInsertResult} renderAssets={renderAssets} onInsertPrompt={onInsertPrompt} />;
}

const MemoizedCanvasSidePanel = memo(CanvasSidePanelContent, (previous, next) => {
  if (previous.sessionKey !== next.sessionKey || previous.open !== next.open) return false;
  // Keep hidden filters and drafts mounted without rebuilding rows for canvas edits.
  if (!next.open) return true;
  return previous.disabledModules === next.disabledModules && previous.nodes === next.nodes && previous.selectedNodeIDs === next.selectedNodeIDs && previous.width === next.width
    && previous.tab === next.tab && previous.generationResults === next.generationResults;
});

function CanvasSidePanelContent({
  disabledModules,
  sessionKey,
  nodes,
  selectedNodeIDs,
  open,
  width,
  tab,
  generationResults,
  onOpenChange,
  onWidthChange,
  onTabChange,
  onFocusNode,
  onInsertResult,
  renderAssets,
  onInsertPrompt,
}: CanvasSidePanelProps) {
  const logicalNodes = useMemo(() => canvasLogicalNodes(nodes), [nodes]);
  const resizeRef = useRef<{ pointerID: number; startX: number; startWidth: number } | null>(null);
  const insertPromptRef = useRef(onInsertPrompt);
  insertPromptRef.current = async (prompt, mode) => {
    const inserted = await onInsertPrompt(prompt, mode);
    if (inserted && window.matchMedia("(max-width: 767px)").matches) onOpenChange(false);
    return inserted;
  };
  const insertPrompt = useCallback<CanvasSidePanelProps["onInsertPrompt"]>((prompt, mode) => insertPromptRef.current(prompt, mode), []);
  const closeOnMobile = () => {
    if (window.matchMedia("(max-width: 767px)").matches) onOpenChange(false);
  };

  const startResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    resizeRef.current = { pointerID: event.pointerId, startX: event.clientX, startWidth: width };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const resize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = resizeRef.current;
    if (!active || active.pointerID !== event.pointerId) return;
    onWidthChange(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, active.startWidth + event.clientX - active.startX)));
  };

  const stopResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeRef.current?.pointerID !== event.pointerId) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div
      data-canvas-side-panel
      data-canvas-no-zoom
      data-open={open}
      inert={!open}
      aria-hidden={!open}
      className="pointer-events-none absolute inset-0 z-50 min-h-0 shrink-0 transition-[width] duration-300 ease-in-out motion-reduce:transition-none md:relative md:inset-auto md:z-30 md:w-[var(--canvas-side-panel-width)] [@media(max-height:540px)]:fixed [@media(max-height:540px)]:inset-3 [@media(max-height:540px)]:z-[60]"
      style={{ "--canvas-side-panel-width": `${open ? width : 0}px` } as CSSProperties}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        event.stopPropagation();
        onOpenChange(false);
      }}
    >
      {open ? <button type="button" aria-label="关闭画布侧栏" tabIndex={-1} style={{ bottom: "var(--canvas-dock-clearance)" }} className="pointer-events-auto absolute inset-0 z-0 bg-slate-950/20 md:hidden" onClick={() => onOpenChange(false)} /> : null}
      <Card role="complementary"
        aria-label="画布资源侧栏"
        className={cn("absolute top-0 bottom-[var(--canvas-dock-clearance)] left-0 z-10 flex min-h-0 max-w-[calc(100%-1.5rem)] flex-col pb-[env(safe-area-inset-bottom)] transition-[opacity,transform,box-shadow,border-color] duration-300 ease-in-out motion-reduce:transition-none md:max-w-none p-0 gap-0", open
    ? "pointer-events-auto translate-x-0 opacity-100" : "pointer-events-none -translate-x-full opacity-0")}
        style={{ width }}
      >
        <Tabs value={tab} onValueChange={(value) => onTabChange(value as CanvasSidePanelTab)} className="contents">
        <div className="flex shrink-0 items-center gap-2 border-b px-3 pt-2 pb-1">
          <TabsList variant="line" className="min-w-0 flex-1" aria-label="画布侧栏">
            <TabsTrigger value="canvas" data-canvas-panel-tab="canvas">画布</TabsTrigger>
            <TabsTrigger value="assets" data-canvas-panel-tab="assets">生成历史</TabsTrigger>
            <TabsTrigger value="prompts" data-canvas-panel-tab="prompts">素材库</TabsTrigger>
          </TabsList>
          <TooltipButton type="button" tooltip="收起侧栏" onClick={() => onOpenChange(false)}><ArrowLeftToLine /></TooltipButton>
        </div>

        <TabsContent value={tab} className="min-h-0 flex-1 overflow-hidden" aria-label={tab === "canvas" ? "画布节点" : tab === "assets" ? "生成历史" : "素材库"}>
          {tab === "canvas" ? (
            <CanvasNodesTab disabledModules={disabledModules} nodes={logicalNodes} allNodes={nodes} selectedNodeIDs={selectedNodeIDs} onFocusNode={(nodeID) => { onFocusNode(nodeID); closeOnMobile(); }} />
          ) : tab === "assets" ? (
            <CanvasGenerationHistory results={generationResults} disabledModules={disabledModules} onInsert={(id) => { onInsertResult(id); closeOnMobile(); }} renderAssets={renderAssets} closeOnMobile={closeOnMobile} />
          ) : (
            <CanvasPromptsTab disabledModules={disabledModules} sessionKey={sessionKey} onInsert={insertPrompt} />
          )}
        </TabsContent>

        <button
          type="button"
          className="group absolute inset-y-0 right-0 z-30 hidden w-2 translate-x-1/2 cursor-col-resize touch-none outline-none md:block"
          aria-label="调整侧栏宽度"
          data-tooltip="拖动调整宽度，方向键微调"
          onPointerDown={startResize}
          onPointerMove={resize}
          onPointerUp={stopResize}
          onPointerCancel={stopResize}
          onKeyDown={(event) => {
            const nextWidth = event.key === "ArrowLeft" ? width - 16 : event.key === "ArrowRight" ? width + 16 : null;
            if (nextWidth === null) return;
            event.preventDefault();
            onWidthChange(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, nextWidth)));
          }}
        >
          <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary" />
          <span className="absolute left-1/2 top-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-border transition-colors group-hover:bg-primary group-focus-visible:bg-primary" />
        </button>
        </Tabs>
      </Card>
    </div>
  );
}

function CanvasNodesTab({ nodes, allNodes, disabledModules, selectedNodeIDs, onFocusNode }: {
  allNodes: CanvasNode[];
  disabledModules: readonly string[];
  nodes: CanvasNode[];
  selectedNodeIDs: Set<string>;
  onFocusNode: (nodeID: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedType, setType] = useState<"all" | CanvasNode["type"]>("all");
  const filters = useMemo(() => NODE_FILTERS.filter(filter =>
    (filter.value !== "config" && !disabledModules.includes(filter.value)) || nodes.some(node => node.type === filter.value)
  ), [disabledModules, nodes]);
  const type = filters.some(filter => filter.value === selectedType) ? selectedType : "all";
  const [grid, setGrid] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [checked, setChecked] = useState(new Set<string>());
  const [exporting, setExporting] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const filteredNodes = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return nodes.filter((node) => {
      if (type !== "all" && node.type !== type) return false;
      const meta = nodeMeta[node.type];
      return !keyword || [node.title, node.prompt, node.document_source, node.composer_content, meta.label]
        .some((value) => String(value || "").toLowerCase().includes(keyword));
    });
  }, [nodes, query, type]);
  const treeRows = useMemo(() => grid ? filteredNodes.map(node => ({ node, depth: 0, hasChildren: false }))
    : canvasNodeTreeRows(nodes, filteredNodes, collapsedGroups), [nodes, filteredNodes, collapsedGroups, grid]);
  const available = filteredNodes.filter(canDownloadCanvasNode);
  const chosen = available.filter(node => checked.has(node.id)).map(node => node.id);
  const all = available.length > 0 && chosen.length === available.length;

  async function downloadSelection() {
    if (exporting || !chosen.length) return;
    setExporting(true);
    try {
      await downloadCanvasDeliverables(canvasSelectionDeliverableIDs(new Set(chosen), allNodes), allNodes, "画布成品.zip", true);
      setChoosing(false);
      setChecked(new Set());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出失败");
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    const selectedID = [...selectedNodeIDs][0];
    if (selectedID) rowRefs.current[selectedID]?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [selectedNodeIDs]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2 px-3 pt-3 pb-1">
        <SearchInput value={query} onValueChange={setQuery} placeholder="搜索节点标题或内容" aria-label="搜索节点标题或内容" />
        <div className="@container flex items-center gap-1">
          <Select value={type} onValueChange={(value) => setType(value as typeof type)}>
            <SelectTrigger size="sm" aria-label="节点类型筛选" className="w-fit shrink-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              {filters.map((filter) => <SelectItem key={filter.value} value={filter.value}>{filter.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <span className="mr-auto min-w-0 truncate text-xs text-muted-foreground tabular-nums" role="status">
            <span className="sr-only @[254px]:not-sr-only">{query.trim() || type !== "all" ? `${filteredNodes.length} 个结果` : `共 ${nodes.length} 节点`}</span>
            <Badge aria-hidden="true" variant="secondary" className="@[254px]:hidden">{filteredNodes.length}</Badge>
          </span>
          <Button type="button" variant="ghost" size="sm" className="px-1.5" disabled={exporting}
            onClick={() => { setChoosing(!choosing); setChecked(new Set()); }}>
            <CheckSquareIcon className="hidden @[270px]:block" />{choosing ? "取消" : "选择"}
          </Button>
          <CanvasViewButton grid={grid} onChange={setGrid} />
        </div>
        {choosing ? <div className="flex flex-wrap items-center justify-between gap-1">
          <Button variant="ghost" size="sm" disabled={!available.length || exporting} onClick={() => setChecked(new Set(all ? [] : available.map(node => node.id)))}>{all ? "取消全选" : "全选可下载项"}</Button>
          <Button size="sm" disabled={exporting || !chosen.length} onClick={() => void downloadSelection()}>{exporting ? <Spinner /> : <DownloadSimpleIcon />}导出 ZIP ({chosen.length})</Button>
        </div> : null}
      </div>

      <ScrollArea className="flex-1" contentClassName="px-1.5 pt-1 pb-3" onWheel={event => event.stopPropagation()}>
        {treeRows.length ? (
          <CanvasAssetView grid={grid}>
            {treeRows.map(({ node, depth, hasChildren }) => (
              <div key={node.id} className="flex min-w-0 items-center gap-1" style={{ marginLeft: Math.min(depth * 16, 64) }}>
                {!grid && node.type === "group" && hasChildren ? <Button variant="ghost" size="icon-sm" type="button" aria-label={`${collapsedGroups.has(node.id) ? "展开" : "收起"}${node.title || "组"}`} aria-expanded={!collapsedGroups.has(node.id)} className="grid shrink-0 place-items-center" onClick={() => setCollapsedGroups((current) => { const next = new Set(current); if (next.has(node.id)) next.delete(node.id); else next.add(node.id); return next; })}><ChevronRight className={cn("size-4 transition-transform", !collapsedGroups.has(node.id) && "rotate-90")} /></Button> : null}
              <CanvasNodeRow
                key={node.id}
                ref={(element) => { rowRefs.current[node.id] = element; }}
                node={node}
                grid={grid}
                choosing={choosing}
                disabled={choosing && (!canDownloadCanvasNode(node) || exporting)}
                selected={choosing ? checked.has(node.id) : selectedNodeIDs.has(node.id)}
                onClick={() => {
                  if (!choosing) return onFocusNode(node.id);
                  setChecked(current => {
                    const next = new Set(current);
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    return next;
                  });
                }}
              />
              </div>
            ))}
          </CanvasAssetView>
        ) : (
          <div className="grid min-h-48 place-items-center px-4 text-center text-xs text-muted-foreground">
            {nodes.length ? <SidePanelEmpty icon={Search} title="没有匹配的节点" description="试试其他关键词或筛选条件" action={query || type !== "all" ? { label: "清除筛选", onClick: () => { setQuery(""); setType("all"); } } : undefined} /> : <SidePanelEmpty icon={Images} title="画布暂无节点" description="从下方工具栏添加一个节点" />}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

const CanvasNodeRow = ({ ref, node, selected, grid, choosing, disabled, onClick }: {
  choosing: boolean;
  grid: boolean;
  disabled: boolean;
  ref?: React.Ref<HTMLButtonElement>;
  node: CanvasNode;
  selected: boolean;
  onClick: () => void;
}) => {
  const meta = nodeMeta[node.type];
  const Icon = meta.icon;
  const preview = (node.type === "image" || node.type === "panorama") ? node.thumbnail_url || node.url : node.type === "video" ? node.thumbnail_url : "";
  const videoURL = node.type === "video" && !preview ? node.url : "";
  const count = node.type === "image" ? node.batch_child_ids?.length : 0;
  const dimensions = node.natural_width && node.natural_height ? `${node.natural_width} × ${node.natural_height}` : "";
  const details = [meta.label, count && count > 1 ? `${count} 张` : "", dimensions].filter(Boolean).join(" · ");
  const subtitle = !grid && node.type === "text" && node.prompt && node.prompt !== node.title ? node.prompt : details;
  const loading = node.generation_status === "loading";
  const failed = node.generation_status === "error";
  const button = (
    <Item data-item-surface data-selected={selected} className="min-w-0 flex-1 p-0">
      <Toggle data-item-action disabled={disabled} ref={ref} type="button" pressed={selected} onClick={onClick}
        className={cn("relative h-auto min-w-0 flex-1 justify-start gap-2.5 p-1.5 text-left", grid && "flex-col items-stretch gap-1.5 p-1")}>
        <CanvasAssetPreview grid={grid}>
          {videoURL ? <AssetVideoThumbnail key={videoURL} src={videoURL} eager={false} /> : preview ? <AuthenticatedImage src={preview} alt="" className="size-full object-cover" /> :
            grid && node.type === "text" && node.prompt ? <span className="line-clamp-4 whitespace-pre-wrap wrap-anywhere px-1 text-xs leading-5">{node.prompt}</span> : <Icon className="size-5" />}
        </CanvasAssetPreview>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[13px] leading-5">{node.title || meta.label}</span>
          <span className="flex min-w-0 items-center gap-1 text-xs leading-4 font-normal text-muted-foreground">
            {loading ? <><Spinner className="size-3.5" />生成中</> : failed ? <><WarningCircleIcon className="size-3.5 text-destructive" />生成失败</> :
              <span className="truncate">{subtitle}</span>}
          </span>
        </span>
        {selected && (grid ? <Badge variant="secondary" className="absolute top-2 right-2 size-5 p-0"><CheckIcon /></Badge> : <CheckIcon />)}
        {choosing && !selected && !disabled && <SquareIcon className={cn("text-muted-foreground", grid && "absolute top-2 right-2")} />}
      </Toggle>
    </Item>
  );
  const text = node.document_source || node.prompt || node.composer_content;
  const hasMedia = Boolean(preview || videoURL);
  if (!hasMedia && !text) return button;
  const mediaClass = "mx-auto block h-auto max-h-[min(52dvh,26rem,calc(100dvh-10rem))] w-auto max-w-full object-contain";
  return <HoverCard openDelay={320} closeDelay={80}>
    <HoverCardTrigger asChild><div className="flex min-w-0 flex-1">{button}</div></HoverCardTrigger>
    <HoverCardContent side="right" sideOffset={grid ? 10 : 26} collisionPadding={12}
      className={cn("max-w-[min(23rem,80vw,var(--radix-hover-card-content-available-width))] overflow-hidden p-0",
        hasMedia ? "w-fit min-w-44" : "w-80")}>
      {node.type === "video" && node.url ? <video src={node.url} muted playsInline preload="metadata" controls className={mediaClass} /> :
        preview ? <AuthenticatedImage src={node.url || preview} alt={node.title || meta.label} className={mediaClass} /> : null}
      <CanvasPreviewCaption node={node} text={text} details={details} hasMedia={hasMedia} />
    </HoverCardContent>
  </HoverCard>;
};

function CanvasPreviewCaption({ node, text, details, hasMedia }: {
  node: CanvasNode;
  text?: string;
  details: string;
  hasMedia: boolean;
}) {
  const { icon: Icon, label } = nodeMeta[node.type];
  const title = node.title?.trim();
  const description = text?.trim();
  const showTitle = title && title !== label && !description?.replace(/\s+/g, " ").startsWith(title.replace(/\s+/g, " "));
  // Let the media size the card even when the prompt is long.
  return (
    <div className="flex min-w-0 flex-col gap-1.5 px-3 py-2.5 [contain:inline-size]">
      {showTitle && <p className="line-clamp-2 text-[13px] leading-5 font-medium wrap-anywhere">{title}</p>}
      {description && <p className={cn("whitespace-pre-wrap wrap-anywhere", hasMedia ? "line-clamp-3" : "line-clamp-6",
        showTitle ? "text-xs leading-4.5 text-muted-foreground" : "text-[13px] leading-5")}>{description}</p>}
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums"><Icon className="size-3.5" />{details}</span>
    </div>
  );
}

function SidePanelEmpty({ icon: Icon, title, description, action }: { icon: Icon; title: string; description: string; action?: { label: string; onClick: () => void } }) {
  return <EmptyState compact icon={Icon} title={title} description={description} className="min-h-48" action={action ? <Button type="button" variant="outline" size="sm" onClick={action.onClick}>{action.label}</Button> : undefined} />;
}

function CanvasGenerationHistory({ results, disabledModules, onInsert, renderAssets, closeOnMobile }: {
  results: CanvasGenerationResult[];
  disabledModules: readonly string[];
  onInsert: (id: string) => void;
  renderAssets: CanvasSidePanelProps["renderAssets"];
  closeOnMobile: () => void;
}) {
  const [grid, setGrid] = useState(true);
  const [source, setSource] = useState<"history" | "my-assets" | "library">("history");
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-3 pt-3 pb-2">
        <Select value={source} onValueChange={value => setSource(value as typeof source)}>
          <SelectTrigger aria-label="资产来源" size="sm" className="mr-auto w-fit"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="history">当前画布（{results.length}）</SelectItem>
            <SelectItem value="my-assets">我的资产</SelectItem>
            <SelectItem value="library">资产库</SelectItem>
          </SelectContent>
        </Select>
        <TooltipHint content="点击插入，或将资产拖到画布指定位置">
          <span tabIndex={0} role="img" aria-label="点击插入，或将资产拖到画布指定位置" className="grid size-7 place-items-center text-muted-foreground"><InfoIcon className="size-4" /></span>
        </TooltipHint>
        <CanvasViewButton grid={grid} onChange={setGrid} />
      </div>
      {source === "history" ? <CanvasResults grid={grid} results={results} disabledModules={disabledModules} onInsert={onInsert} /> : renderAssets(source, grid, closeOnMobile)}
    </div>
  );
}

function CanvasResults({ grid, results, disabledModules, onInsert }: {
  grid: boolean;
  results: CanvasGenerationResult[];
  disabledModules: readonly string[];
  onInsert: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return results;
    return results.filter(({ node }) => [
      node.title, node.prompt, node.composer_content, nodeMeta[node.type].label,
      node.generation_model, node.generation_video_model, node.generation_audio_model, node.generation_text_model,
    ].some(value => value?.toLowerCase().includes(keyword)));
  }, [results, query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3 pb-2">
        <SearchInput value={query} onValueChange={setQuery} placeholder="搜索标题、提示词或模型" aria-label="搜索生成历史" />
      </div>
      <ScrollArea className="flex-1" contentClassName="px-1.5 pt-1 pb-3" onWheel={event => event.stopPropagation()}>
        {filtered.length ? (
          <CanvasAssetView grid={grid}>
            {filtered.map(({ id, node, generatedAt }) => {
              const { icon: Icon, label } = nodeMeta[node.type];
              return (
                <CanvasAssetTile key={id} grid={grid} title={node.title || node.prompt || label} kind={node.type}
                  disabled={disabledModules.includes(node.type)} generatedAt={generatedAt} onInsert={() => onInsert(id)}
                  onDragStart={event => {
                    event.dataTransfer.setData("application/x-canvas-generation-result", id);
                    event.dataTransfer.effectAllowed = "copy";
                  }}>
                  {node.type === "image" || node.type === "panorama" ? <AuthenticatedImage src={node.thumbnail_url || node.url || ""} alt="" className="size-full object-cover" />
                    : node.type === "video" && node.url ? <AssetVideoThumbnail src={node.url} eager={false} />
                    : node.type === "text" && grid ? <span className="line-clamp-4 whitespace-pre-wrap wrap-anywhere px-2 text-xs leading-5 font-normal">{node.prompt}</span>
                    : <Icon className="size-5" />}
                </CanvasAssetTile>
              );
            })}
          </CanvasAssetView>
        ) : results.length ? <SidePanelEmpty icon={Search} title="没有匹配的结果" description="试试其他标题、提示词或模型" action={{ label: "清除搜索", onClick: () => setQuery("") }} />
          : <SidePanelEmpty icon={Images} title="当前画布暂无生成记录" description="生成的文本、图片、视频和音频会显示在这里" />}
      </ScrollArea>
    </div>
  );
}

const CanvasPromptsTab = memo(function CanvasPromptsTab({ sessionKey, onInsert, disabledModules }: { sessionKey: string; onInsert: CanvasSidePanelProps["onInsertPrompt"]; disabledModules: readonly string[] }) {
  const initialData = cachedSidePanelPrompts(sessionKey);
  const [prompts, setPrompts] = useState<PromptMarketEntry[]>(() => initialData?.prompts || []);
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; label: string; builtin?: boolean }>>(() => initialData?.categories || []);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState("");
  const [expandedCategoryID, setExpandedCategoryID] = useState<string | null>(null);
  const [visibleCounts, setVisibleCounts] = useState<Record<string, number>>({});
  const [detail, setDetail] = useState<BananaPrompt | null>(null);
  const requestVersionRef = useRef(0);

  const load = useCallback((force = false) => {
    const requestVersion = ++requestVersionRef.current;
    setLoading(true);
    setError("");
    void loadSidePanelPrompts(sessionKey, force)
      .then((data) => {
        if (requestVersionRef.current !== requestVersion) return;
        setPrompts(data.prompts);
        setFailedSources(data.failedSources);
        setCategories(data.categories);
      })
      .catch((loadError: unknown) => {
        if (requestVersionRef.current === requestVersion) {
          setError(loadError instanceof Error ? loadError.message : "提示词加载失败");
        }
      })
      .finally(() => {
        if (requestVersionRef.current === requestVersion) setLoading(false);
      });
  }, [sessionKey]);

  useEffect(() => {
    const cached = cachedSidePanelPrompts(sessionKey);
    setPrompts(cached?.prompts || []);
    setFailedSources([]);
    setCategories(cached?.categories || []);
    setDetail(null);
    setExpandedCategoryID(null);
    setVisibleCounts({});
    load();
    return () => {
      requestVersionRef.current += 1;
    };
  }, [load, sessionKey]);

  const filteredPrompts = useMemo(() => searchPromptMarketEntries(prompts, query), [prompts, query]);

  const promptGroups = useMemo(() => {
    const promptsByCategory = new Map<string, BananaPrompt[]>();
    filteredPrompts.forEach(({ localized: prompt }) => {
      const categoryID = prompt.source.trim() || "unknown";
      const items = promptsByCategory.get(categoryID);
      if (items) items.push(prompt);
      else promptsByCategory.set(categoryID, [prompt]);
    });
    const configuredIDs = new Set(categories.map(({ id }) => id));
    return [
      ...categories.map((category) => ({ ...category, prompts: promptsByCategory.get(category.id) || [] })),
      ...[...promptsByCategory.entries()]
        .filter(([id]) => !configuredIDs.has(id))
        .map(([id, categoryPrompts]) => ({ id, label: categoryPrompts[0]?.sourceLabel || id, prompts: categoryPrompts })),
    ].filter((category) => category.prompts.length > 0);
  }, [categories, filteredPrompts]);

  useEffect(() => setVisibleCounts({}), [prompts, query]);

  useEffect(() => {
    setExpandedCategoryID((current) => (
      current && promptGroups.some((category) => category.id === current)
        ? current
        : promptGroups[0]?.id || null
    ));
  }, [promptGroups]);

  const [inserting, setInserting] = useState(false);
  const allowText = !disabledModules.includes("text");
  const allowImage = !disabledModules.includes("image");
  async function insert(prompt: BananaPrompt, mode: CanvasPromptInsertMode) {
    if (inserting) return;
    setInserting(true);
    try {
      if (await onInsert(prompt, mode)) setDetail(current => current === prompt ? null : current);
    } finally {
      setInserting(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-1">
        <SearchInput value={query} onValueChange={setQuery} placeholder="搜索提示词" aria-label="搜索提示词" containerClassName="flex-1" />
        <TooltipButton type="button" tooltip="刷新素材库" disabled={loading} onClick={() => load(true)}>
          {loading ? <Spinner /> : <ArrowClockwiseIcon />}
        </TooltipButton>
      </div>
      <ScrollArea className="flex-1" contentClassName="px-1.5 pt-1 pb-3" onWheel={event => event.stopPropagation()}>
        <PromptMarketSourceAlert sources={failedSources} loading={loading} onRetry={() => load(true)} />
        {loading && !prompts.length ? (
          <LoadingState className="min-h-48" label="正在加载提示词" />
        ) : error && !prompts.length ? (
          <EmptyState compact role="alert" title="提示词加载失败" description={error} className="min-h-48" action={<Button type="button" variant="outline" size="sm" onClick={() => load(true)}><ArrowClockwiseIcon />重试</Button>} />
        ) : promptGroups.length ? (
          <div className="space-y-1">
            {promptGroups.map((category) => {
              const opened = expandedCategoryID === category.id;
              const visibleCount = visibleCounts[category.id] || SIDE_PANEL_PROMPT_CATEGORY_PAGE_SIZE;
              const visiblePrompts = category.prompts.slice(0, visibleCount);
              return (
                <section key={category.id} className="pb-1">
                  <Button variant="ghost" size="sm"
                    type="button"
                    className="w-full justify-start gap-1.5 px-1.5 text-left"
                    aria-expanded={opened}
                    data-tooltip={category.label !== category.id ? category.label : undefined}
                    onClick={() => setExpandedCategoryID((current) => current === category.id ? null : category.id)}
                  >
                    <ChevronRight className={cn("size-3.5 shrink-0 transition-transform", opened && "rotate-90")} />
                    <span className="min-w-0 flex-1 truncate">{category.label || category.id}</span>
                    <Badge variant="secondary" className="shrink-0 tabular-nums">{category.prompts.length}</Badge>
                  </Button>
                  {opened ? (
                    <div className="space-y-0.5 pt-1">
                      {visiblePrompts.map((prompt) => <CanvasPromptRow key={`${prompt.source}:${prompt.id}`} prompt={prompt} onView={() => setDetail(prompt)} busy={inserting} allowText={allowText} allowImage={allowImage && hasPromptPreview(prompt)} onInsert={mode => void insert(prompt, mode)} />)}
                      {visiblePrompts.length < category.prompts.length ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="w-full"
                          onClick={() => setVisibleCounts((current) => ({
                            ...current,
                            [category.id]: Math.min(category.prompts.length, visibleCount + SIDE_PANEL_PROMPT_CATEGORY_PAGE_SIZE),
                          }))}
                        >
                          加载更多（{visiblePrompts.length}/{category.prompts.length}）
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : (
          prompts.length ? <SidePanelEmpty icon={Search} title="没有匹配的提示词" description="试试其他关键词" action={query ? { label: "清除搜索", onClick: () => setQuery("") } : undefined} /> : <SidePanelEmpty icon={BookOpen} title="暂无提示词" description="素材库加载后会显示在这里" action={{ label: "重新加载", onClick: () => load(true) }} />
        )}
      </ScrollArea>

      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="flex max-h-[min(86dvh,680px)] w-[min(92vw,600px)] flex-col overflow-hidden sm:max-w-none">
          <DialogHeader className="shrink-0">
            <DialogTitle >{detail?.title || "提示词详情"}</DialogTitle>
            <DialogDescription>{detail ? [detail.category, detail.sourceLabel, formatSidePanelPromptDate(detail.created)].filter(Boolean).join(" · ") : ""}</DialogDescription>
          </DialogHeader>
          <ScrollArea className="flex-1" contentClassName="p-5" onWheel={event => event.stopPropagation()}>
            {detail && hasPromptPreview(detail) ? <img src={detail.preview} alt={detail.title} className="mb-4 max-h-[min(18rem,22dvh)] w-full rounded-md border border-border bg-muted object-contain" /> : null}
            <p className="whitespace-pre-wrap break-words text-sm leading-6">{detail?.prompt}</p>
          </ScrollArea>
          <DialogFooter className="m-0 shrink-0">
            {detail && allowText ? <Button type="button" variant="outline" disabled={inserting} onClick={() => void insert(detail, "text")}><FileText />插入提示词</Button> : null}
            {detail && allowImage && hasPromptPreview(detail) ? <>
              <Button type="button" variant="outline" disabled={inserting} onClick={() => void insert(detail, "image")}><Images />插入图片</Button>
              {allowText ? <Button type="button" disabled={inserting} onClick={() => void insert(detail, "both")}>{inserting ? <Spinner /> : <Plus />}图文一起插入</Button> : null}
            </> : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
});

function CanvasPromptRow({ prompt, onView, onInsert, busy, allowText, allowImage }: {
  prompt: BananaPrompt;
  onView: () => void;
  onInsert: (mode: CanvasPromptInsertMode) => void;
  busy: boolean;
  allowText: boolean;
  allowImage: boolean;
}) {
  return (
    <Item data-item-surface className="min-w-0 flex-nowrap gap-1 p-1.5">
      <Button data-item-action type="button" variant="ghost" className="h-auto min-w-0 flex-1 justify-start gap-2.5 p-0 text-left" aria-label={`查看 ${prompt.title}`} onClick={onView}>
        <PromptThumbnail prompt={prompt} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[13px] leading-5">{prompt.title}</span>
          <span className="line-clamp-2 whitespace-normal text-xs leading-4 font-normal wrap-anywhere text-muted-foreground">{prompt.prompt}</span>
        </span>
      </Button>
      {allowImage && allowText ? <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`插入 ${prompt.title}`}><Plus /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onInsert("text")}><FileText />插入提示词</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onInsert("image")}><Images />插入图片</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onInsert("both")}><Plus />图文一起插入</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu> : allowText || allowImage ? <Button variant="ghost" size="icon-sm" disabled={busy}
        aria-label={allowText ? "插入提示词" : "插入图片"} onClick={() => onInsert(allowText ? "text" : "image")}><Plus /></Button> : null}
    </Item>
  );
}

function formatSidePanelPromptDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function PromptThumbnail({ prompt }: { prompt: BananaPrompt }) {
  const [failed, setFailed] = useState(false);
  return (
    <ItemMedia variant="image" className="size-14">
      {hasPromptPreview(prompt) && !failed
        ? <img src={prompt.preview} alt="" loading="lazy" className="size-full object-cover" onError={() => setFailed(true)} />
        : <FileText className="size-4" />}
    </ItemMedia>
  );
}
