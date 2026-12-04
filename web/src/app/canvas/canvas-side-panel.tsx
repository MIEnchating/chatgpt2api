import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { LoadingState } from "@/components/ui/loading-state";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ItemMedia } from "@/components/ui/item";
import { Toggle } from "@/components/ui/toggle";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { WaveformIcon as AudioLines } from "@phosphor-icons/react/dist/csr/Waveform";
import { BookOpenTextIcon as BookOpen } from "@phosphor-icons/react/dist/csr/BookOpenText";
import { CameraIcon as Camera } from "@phosphor-icons/react/dist/csr/Camera";
import { CaretRightIcon as ChevronRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { EyeIcon as Eye } from "@phosphor-icons/react/dist/csr/Eye";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { FolderOpenIcon as FolderOpen } from "@phosphor-icons/react/dist/csr/FolderOpen";
import { SelectionAllIcon as Group } from "@phosphor-icons/react/dist/csr/SelectionAll";
import { ImageSquareIcon as ImageIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { ImagesIcon as Images } from "@phosphor-icons/react/dist/csr/Images";
import { ArrowLineLeftIcon as ArrowLeftToLine } from "@phosphor-icons/react/dist/csr/ArrowLineLeft";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { ArrowCounterClockwiseIcon as RefreshCcw } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { MagnifyingGlassIcon as Search } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { SlidersHorizontalIcon as Settings2 } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { TextTIcon as Type } from "@phosphor-icons/react/dist/csr/TextT";
import { VideoCameraIcon as Video } from "@phosphor-icons/react/dist/csr/VideoCamera";
import type { Icon } from "@phosphor-icons/react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

import {
  fetchPromptMarketPrompts,
  normalizePromptMarketSources,
  preparePromptMarketEntries,
  searchPromptMarketEntries,
  type BananaPrompt,
  type PromptMarketEntry,
} from "@/app/image/banana-prompts";
import { PromptMarketSourceAlert } from "@/app/image/components/prompt-market-source-alert";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { canvasNodeTreeRows } from "@/app/canvas/canvas-node-tree";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/search-input";
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TooltipHint } from "@/components/ui/tooltip";
import { fetchPromptSourcesConfig, type ManagedImage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useStableCallback } from "@/lib/use-stable-callback";
import type { CanvasNode } from "@/services/api/canvas";

export type CanvasSidePanelTab = "canvas" | "assets" | "prompts";

type CanvasSidePanelProps = {
  sessionKey: string;
  nodes: CanvasNode[];
  selectedNodeIDs: Set<string>;
  open: boolean;
  width: number;
  tab: CanvasSidePanelTab;
  libraryImages: ManagedImage[];
  libraryLoading: boolean;
  onOpenChange: (open: boolean) => void;
  onWidthChange: (width: number) => void;
  onTabChange: (tab: CanvasSidePanelTab) => void;
  onFocusNode: (nodeID: string) => void;
  onInsertLibraryImage: (image: ManagedImage) => void;
  onOpenAssets: () => void;
  onInsertPrompt: (prompt: string, title: string) => void;
};

const PANEL_MIN_WIDTH = 260;
const PANEL_MAX_WIDTH = 480;

const NODE_META: Record<CanvasNode["type"], { label: string; icon: Icon }> = {
  image: { label: "图片", icon: ImageIcon },
  video: { label: "视频", icon: Video },
  audio: { label: "音频", icon: AudioLines },
  panorama: { label: "全景图", icon: Images },
  script: { label: "脚本", icon: Type },
  director: { label: "导演台", icon: Camera },
  group: { label: "组", icon: Group },
  text: { label: "文字", icon: Type },
  config: { label: "生成配置", icon: Settings2 },
};

const NODE_FILTERS: Array<{ value: "all" | CanvasNode["type"]; label: string }> = [
  { value: "all", label: "全部类型" },
  ...Object.entries(NODE_META).map(([value, meta]) => ({ value: value as CanvasNode["type"], label: meta.label })),
];

const STATUS_CLASS: Record<NonNullable<CanvasNode["generation_status"]>, string> = {
  idle: "bg-muted-foreground/35",
  loading: "bg-muted-foreground",
  success: "bg-muted-foreground",
  error: "bg-destructive",
};

const STATUS_LABEL: Record<NonNullable<CanvasNode["generation_status"]>, string> = {
  idle: "待生成",
  loading: "生成中",
  success: "已完成",
  error: "生成失败",
};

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
  const onInsertLibraryImage = useStableCallback(props.onInsertLibraryImage);
  const onOpenAssets = useStableCallback(props.onOpenAssets);
  const onInsertPrompt = useStableCallback(props.onInsertPrompt);
  return <MemoizedCanvasSidePanel {...props} onOpenChange={onOpenChange} onWidthChange={onWidthChange} onTabChange={onTabChange}
    onFocusNode={onFocusNode} onInsertLibraryImage={onInsertLibraryImage} onOpenAssets={onOpenAssets} onInsertPrompt={onInsertPrompt} />;
}

const MemoizedCanvasSidePanel = memo(CanvasSidePanelContent, (previous, next) => {
  if (previous.sessionKey !== next.sessionKey || previous.open !== next.open) return false;
  // Keep hidden filters and drafts mounted without rebuilding rows for canvas edits.
  if (!next.open) return true;
  return previous.nodes === next.nodes && previous.selectedNodeIDs === next.selectedNodeIDs && previous.width === next.width
    && previous.tab === next.tab && previous.libraryImages === next.libraryImages && previous.libraryLoading === next.libraryLoading;
});

function CanvasSidePanelContent({
  sessionKey,
  nodes,
  selectedNodeIDs,
  open,
  width,
  tab,
  libraryImages,
  libraryLoading,
  onOpenChange,
  onWidthChange,
  onTabChange,
  onFocusNode,
  onInsertLibraryImage,
  onOpenAssets,
  onInsertPrompt,
}: CanvasSidePanelProps) {
  const resizeRef = useRef<{ pointerID: number; startX: number; startWidth: number } | null>(null);
  const insertPromptRef = useRef(onInsertPrompt);
  insertPromptRef.current = (prompt, title) => {
    onInsertPrompt(prompt, title);
    if (window.matchMedia("(max-width: 767px)").matches) onOpenChange(false);
  };
  const insertPrompt = useCallback((prompt: string, title: string) => {
    insertPromptRef.current(prompt, title);
  }, []);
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
      {open ? <button type="button" aria-label="关闭画布侧栏" tabIndex={-1} style={{ bottom: "var(--canvas-dock-clearance)" }} className="pointer-events-auto absolute inset-0 z-0 bg-slate-950/20 backdrop-blur-[1px] md:hidden" onClick={() => onOpenChange(false)} /> : null}
      <Card role="complementary"
        aria-label="画布资源侧栏"
        className={cn("absolute top-0 bottom-[var(--canvas-dock-clearance)] left-0 z-10 flex min-h-0 max-w-[calc(100%-1.5rem)] flex-col pb-[env(safe-area-inset-bottom)] transition-[opacity,transform,box-shadow,border-color] duration-300 ease-in-out motion-reduce:transition-none md:bottom-[var(--canvas-side-panel-bottom)] md:max-w-none p-0 gap-0", open
    ? "pointer-events-auto translate-x-0 opacity-100" : "pointer-events-none -translate-x-full opacity-0")}
        style={{ width }}
      >
        <Tabs value={tab} onValueChange={(value) => onTabChange(value as CanvasSidePanelTab)} className="contents">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border/70 px-3">
          <TabsList className="h-auto min-w-0 flex-1" aria-label="画布侧栏">
            <TabsTrigger value="canvas" data-canvas-panel-tab="canvas" >画布</TabsTrigger>
            <TabsTrigger value="assets" data-canvas-panel-tab="assets" >生成历史</TabsTrigger>
            <TabsTrigger value="prompts" data-canvas-panel-tab="prompts" >素材库</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value={tab} className="min-h-0 flex-1 overflow-hidden" aria-label={tab === "canvas" ? "画布节点" : tab === "assets" ? "生成历史" : "素材库"}>
          {tab === "canvas" ? (
            <CanvasNodesTab nodes={nodes} selectedNodeIDs={selectedNodeIDs} onFocusNode={(nodeID) => { onFocusNode(nodeID); closeOnMobile(); }} />
          ) : tab === "assets" ? (
            <CanvasAssetsTab images={libraryImages} loading={libraryLoading} onInsert={(image) => { onInsertLibraryImage(image); closeOnMobile(); }} onOpenAssets={onOpenAssets} />
          ) : (
            <CanvasPromptsTab sessionKey={sessionKey} onInsert={insertPrompt} />
          )}
        </TabsContent>

        <div data-canvas-side-panel-footer className="flex h-16 shrink-0 items-center justify-between gap-3 border-t border-border/70 px-3">
          <TooltipHint content={"收起侧栏"}><Button type="button" variant="ghost" size="icon"  aria-label="收起侧栏" onClick={() => onOpenChange(false)}>
            <ArrowLeftToLine  />
          </Button></TooltipHint>
          <span role="status" className="text-xs tabular-nums text-muted-foreground">共 {nodes.length} 节点</span>
        </div>

        <button
          type="button"
          className="group absolute inset-y-0 right-0 z-30 hidden w-2 translate-x-1/2 cursor-col-resize touch-none outline-none md:block"
          aria-label="调整侧栏宽度"
          title="拖动调整宽度，方向键微调"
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

function CanvasNodesTab({ nodes, selectedNodeIDs, onFocusNode }: {
  nodes: CanvasNode[];
  selectedNodeIDs: Set<string>;
  onFocusNode: (nodeID: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState<"all" | CanvasNode["type"]>("all");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const filteredNodes = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return nodes.filter((node) => {
      if (type !== "all" && node.type !== type) return false;
      const meta = NODE_META[node.type];
      return !keyword || [node.title, node.prompt, node.composer_content, meta.label]
        .some((value) => String(value || "").toLowerCase().includes(keyword));
    });
  }, [nodes, query, type]);
  const treeRows = useMemo(() => canvasNodeTreeRows(nodes, filteredNodes, collapsedGroups), [nodes, filteredNodes, collapsedGroups]);

  useEffect(() => {
    const selectedID = [...selectedNodeIDs][0];
    if (selectedID) rowRefs.current[selectedID]?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [selectedNodeIDs]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2.5 border-b border-border/70 bg-muted/15 p-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-foreground">画布节点</span>
          <Badge variant="secondary" className="tabular-nums">{nodes.length}</Badge>
          {selectedNodeIDs.size ? <span className="ml-auto whitespace-nowrap text-[10px] tabular-nums text-primary">已选 {selectedNodeIDs.size}</span> : null}
        </div>
        <SearchInput value={query} onValueChange={setQuery}  placeholder="搜索节点标题或内容" aria-label="搜索节点标题或内容" />
        <div className="flex items-center justify-between gap-2">
          <Select value={type} onValueChange={(value) => setType(value as "all" | CanvasNode["type"])}>
            <SelectTrigger aria-label="节点类型筛选" className="w-32 shrink-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              {NODE_FILTERS.map((filter) => <SelectItem key={filter.value} value={filter.value}>{filter.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <span className="text-[11px] tabular-nums text-muted-foreground" role="status">{filteredNodes.length} 个结果</span>
        </div>
      </div>

      <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain [&>div]:block!"><div className="min-w-0 p-2">
        {treeRows.length ? (
          <div className="space-y-1">
            {treeRows.map(({ node, depth, hasChildren }) => (
              <div key={node.id} className="flex items-center gap-1" style={{ marginLeft: depth * 20 }}>
                {node.type === "group" && hasChildren ? <Button variant="ghost" size="icon-sm" type="button" aria-label={`${collapsedGroups.has(node.id) ? "展开" : "收起"}${node.title || "组"}`} aria-expanded={!collapsedGroups.has(node.id)} className="grid shrink-0 place-items-center" onClick={() => setCollapsedGroups((current) => { const next = new Set(current); if (next.has(node.id)) next.delete(node.id); else next.add(node.id); return next; })}><ChevronRight className={cn("size-4 transition-transform", !collapsedGroups.has(node.id) && "rotate-90")} /></Button> : null}
              <CanvasNodeRow
                key={node.id}
                ref={(element) => { rowRefs.current[node.id] = element; }}
                node={node}
                selected={selectedNodeIDs.has(node.id)}
                onClick={() => onFocusNode(node.id)}
              />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid min-h-48 place-items-center px-4 text-center text-xs text-muted-foreground">
            {nodes.length ? <SidePanelEmpty icon={Search} title="没有匹配的节点" description="试试其他关键词或筛选条件" action={query || type !== "all" ? { label: "清除筛选", onClick: () => { setQuery(""); setType("all"); } } : undefined} /> : <SidePanelEmpty icon={Images} title="画布暂无节点" description="从下方工具栏添加一个节点" />}
          </div>
        )}
      </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
    </div>
  );
}

const CanvasNodeRow = ({ ref, node, selected, onClick }: {
  ref?: React.Ref<HTMLButtonElement>;
  node: CanvasNode;
  selected: boolean;
  onClick: () => void;
}) => {
  const meta = NODE_META[node.type];
  const Icon = meta.icon;
  const preview = (node.type === "image" || node.type === "panorama") ? node.thumbnail_url || node.url : node.type === "video" ? node.thumbnail_url : "";
  const subtitle = node.type === "text" ? node.prompt || meta.label : meta.label;

  return (
    <Toggle variant="outline"
      ref={ref}
      type="button"
      pressed={selected}
      className="group relative flex min-h-14 min-w-0 flex-1 items-center text-left justify-start"
      onClick={onClick}
    >
      <ItemMedia variant={preview ? "image" : "icon"} className="size-10">
        {preview ? <AuthenticatedImage src={preview} alt="" className="size-full object-cover" /> : <Icon  />}
      </ItemMedia>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-foreground">{node.title || meta.label}</span>
        <span className="mt-0.5 block truncate text-[11px] leading-4 text-muted-foreground">{subtitle}</span>
      </span>
      {node.generation_status && node.generation_status !== "idle" ? (
        <TooltipHint content={STATUS_LABEL[node.generation_status]}>
          <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_CLASS[node.generation_status])} />
        </TooltipHint>
      ) : null}
    </Toggle>
  );
};

function SidePanelEmpty({ icon: Icon, title, description, action }: { icon: Icon; title: string; description: string; action?: { label: string; onClick: () => void } }) {
  return <EmptyState compact icon={Icon} title={title} description={description} className="min-h-48" action={action ? <Button type="button" variant="outline" size="sm" onClick={action.onClick}>{action.label}</Button> : undefined} />;
}

function CanvasAssetsTab({ images, loading, onInsert, onOpenAssets }: {
  images: ManagedImage[];
  loading: boolean;
  onInsert: (image: ManagedImage) => void;
  onOpenAssets: () => void;
}) {
  const [query, setQuery] = useState("");
  const filteredImages = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return keyword
      ? images.filter((image) => [image.name, image.prompt, image.model].some((value) => String(value || "").toLowerCase().includes(keyword)))
      : images;
  }, [images, query]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2.5 border-b border-border/70 bg-muted/15 p-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-foreground">生成历史</span>
          <Badge variant="secondary" className="tabular-nums">{images.length}</Badge>
          <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={onOpenAssets}>
            <FolderOpen  />全部资产
          </Button>
        </div>
        <SearchInput value={query} onValueChange={setQuery}  placeholder="搜索资产名称或提示词" aria-label="搜索资产" />
        <p className="text-[11px] text-muted-foreground">点击插入，或将资产拖到画布指定位置</p>
      </div>

      <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain [&>div]:block!"><div className="min-w-0 p-2.5">
        {loading && !images.length ? (
          <div className="grid grid-cols-2 gap-2 p-0.5" aria-label="正在加载资产">
            {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="aspect-square motion-reduce:animate-none" />)}
          </div>
        ) : filteredImages.length ? (
          <div className="grid grid-cols-2 gap-2">
            {filteredImages.map((image) => {
              const title = image.name || image.prompt || "图片";
              return (
                <Button variant="outline"
                  key={image.path}
                  type="button"
                  draggable
                  aria-label={`插入资产：${title}`}
                  className="group relative block h-auto w-full min-w-0 overflow-hidden whitespace-normal p-0 text-left"
                  onDragStart={(event) => {
                    event.dataTransfer.setData("application/x-yunmian-image", JSON.stringify(image));
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => onInsert(image)}
                >
                  <span className="relative block aspect-square overflow-hidden bg-muted">
                    <AuthenticatedImage src={image.thumbnail_url || image.url || image.path} alt={title} className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
                    <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2 pb-1.5 pt-5 text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">点击插入画布</span>
                  </span>
                  <span className="block truncate px-2 py-1.5 text-[11px] font-medium">{title}</span>
                </Button>
              );
            })}
          </div>
        ) : (
          images.length ? <SidePanelEmpty icon={Search} title="没有匹配的资产" description="试试名称、提示词或模型" action={query ? { label: "清除搜索", onClick: () => setQuery("") } : undefined} /> : <SidePanelEmpty icon={FolderOpen} title="暂无资产" description="生成或上传资产后，可从这里快速插入" action={{ label: "打开资产库", onClick: onOpenAssets }} />
        )}
      </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
    </div>
  );
}

const CanvasPromptsTab = memo(function CanvasPromptsTab({ sessionKey, onInsert }: { sessionKey: string; onInsert: (prompt: string, title: string) => void }) {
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

  const insert = (prompt: BananaPrompt) => {
    onInsert(prompt.prompt, prompt.title);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2.5 border-b border-border/70 bg-muted/15 p-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-foreground">素材库</span>
          <Badge variant="secondary" className="shrink-0 tabular-nums">{filteredPrompts.length}</Badge>
          <TooltipHint content="刷新素材库"><Button type="button" variant="ghost" size="icon" className="ml-auto" aria-label="刷新素材库" disabled={loading} onClick={() => load(true)}>{loading ? <Spinner className="size-3.5" /> : <RefreshCcw className="size-3.5" />}</Button></TooltipHint>
        </div>
        <SearchInput value={query} onValueChange={setQuery}  placeholder="搜索提示词" aria-label="搜索提示词" />
      </div>

      <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain [&>div]:block!"><div className="min-w-0 p-2">
        <PromptMarketSourceAlert sources={failedSources} loading={loading} onRetry={() => load(true)} />
        {loading && !prompts.length ? (
          <LoadingState className="min-h-48" label="正在加载提示词" />
        ) : error && !prompts.length ? (
          <EmptyState compact role="alert" title="提示词加载失败" description={error} className="min-h-48" action={<Button type="button" variant="outline" size="sm" onClick={() => load(true)}><RefreshCcw />重试</Button>} />
        ) : promptGroups.length ? (
          <div className="space-y-1">
            {promptGroups.map((category) => {
              const opened = expandedCategoryID === category.id;
              const visibleCount = visibleCounts[category.id] || SIDE_PANEL_PROMPT_CATEGORY_PAGE_SIZE;
              const visiblePrompts = category.prompts.slice(0, visibleCount);
              return (
                <section key={category.id} className="pb-1">
                  <Button variant="outline"
                    type="button"
                    className="sticky top-0 z-10 flex w-full items-center text-left justify-start"
                    aria-expanded={opened}
                    title={category.label !== category.id ? category.label : undefined}
                    onClick={() => setExpandedCategoryID((current) => current === category.id ? null : category.id)}
                  >
                    <ChevronRight className={cn("size-3.5 shrink-0 transition-transform", opened && "rotate-90")} />
                    <BookOpen className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{category.label || category.id}</span>
                    <Badge variant="secondary" className="shrink-0 tabular-nums">{category.prompts.length}</Badge>
                  </Button>
                  {opened ? (
                    <div className="space-y-1 pt-1">
                      {visiblePrompts.map((prompt) => <CanvasPromptRow key={`${prompt.source}:${prompt.id}`} prompt={prompt} onView={() => setDetail(prompt)} onInsert={() => insert(prompt)} />)}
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
      </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>

      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="flex max-h-[min(86dvh,680px)] w-[min(92vw,600px)] flex-col overflow-hidden sm:max-w-none">
          <DialogHeader className="shrink-0">
            <DialogTitle >{detail?.title || "提示词详情"}</DialogTitle>
            <DialogDescription>{detail ? `${detail.category} · ${detail.sourceLabel}` : ""}</DialogDescription>
          </DialogHeader>
          <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain [&>div]:block!"><div className="min-w-0 p-5">
            {detail?.preview ? <img src={detail.preview} alt={detail.title} className="mb-4 max-h-[min(18rem,22dvh)] w-full rounded-md border border-border bg-muted object-contain" /> : null}
            <p className="whitespace-pre-wrap break-words text-sm leading-6">{detail?.prompt}</p>
          </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
          <DialogFooter className="m-0 shrink-0">
            <Button type="button" variant="outline" onClick={() => setDetail(null)}>关闭</Button>
            <Button type="button" onClick={() => { if (detail) insert(detail); setDetail(null); }}><Plus />插入画布</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
});

function CanvasPromptRow({ prompt, onView, onInsert }: { prompt: BananaPrompt; onView: () => void; onInsert: () => void }) {
  return (
    <Card data-item-surface className="group flex min-h-14 items-center gap-2 px-1.5 py-1.5 flex-row">
      <PromptThumbnail prompt={prompt} />
      <Button data-item-action variant="ghost" type="button" className="min-w-0 flex-1 text-left justify-start h-auto flex-col items-start whitespace-normal [&>span]:w-full" onClick={onView}>
        <span className="block truncate text-xs font-medium text-foreground">{prompt.title}</span>
        <span className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground">{prompt.prompt}</span>
        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground/75">
          {[prompt.sourceLabel, formatSidePanelPromptDate(prompt.created)].filter(Boolean).join(" · ")}
        </span>
      </Button>
      <span className="flex shrink-0 items-center gap-0.5">
        <TooltipHint content={"查看详情"}><Button type="button" variant="ghost" size="icon" aria-label={`查看 ${prompt.title}`} onClick={onView}><Eye  /></Button></TooltipHint>
        <TooltipHint content={"插入画布"}><Button type="button" variant="ghost" size="icon"  aria-label={`插入 ${prompt.title}`} onClick={onInsert}><Plus  /></Button></TooltipHint>
      </span>
    </Card>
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
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground">
      {prompt.preview && !failed
        ? <img src={prompt.preview} alt="" loading="lazy" className="size-full object-cover" onError={() => setFailed(true)} />
        : <FileText className="size-4" />}
    </span>
  );
}
