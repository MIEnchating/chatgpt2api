import { CanvasNodeView, type NodeViewProps } from "./canvas-node-renderers";
import { nodeMeta } from "./canvas-node-icons";
import { canUploadCanvasMedia, isCanvasMergedVideo, nodeSpecs } from "./canvas-node-specs";
import { CanvasDocumentPreview } from "./canvas-document-node";
import { contentFormats, contentInputText } from "./canvas-content";
import { CanvasGroupNode } from "./canvas-group-node";
import { Progress } from "@/components/ui/progress";

import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { createCanvasAlignmentContext, calculateCanvasAlignment, type CanvasAlignmentContext, type CanvasAlignmentGuides } from "./canvas-alignment";
import { CaretRightIcon as ChevronRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ImagesIcon as Images } from "@phosphor-icons/react/dist/csr/Images";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { StarIcon as Star } from "@phosphor-icons/react/dist/csr/Star";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useNow } from "@/lib/use-now";
import { useStableCallback } from "@/lib/use-stable-callback";
import { useContentStableNodes } from "./use-content-stable-nodes";

import { CanvasConnectionFlow } from "./canvas-connection-flow";
import { CanvasNodeToolbar } from "./canvas-node-toolbar";
import { CanvasNodeEditor } from "./canvas-node-editor";
import type { CanvasTool } from "./canvas-workspace-layout";


import { GenerationDots } from "@/components/generation/generation-progress";
import { normalizeGenerationProgress } from "@/lib/generation-task-contract";
import { OverflowMarqueeText } from "@/components/overflow-marquee-text";
import { activeCanvasConnectionPath, canvasConnectionPath, canvasConnectionRelations, canvasScriptReferenceConnectionIDs, findCanvasConnectionDropTarget, resolveCanvasConnection, type CanvasConnectionHandleType as HandleType, type CanvasConnectionOrigin as ConnectionOrigin, type CanvasPoint as Point } from "@/app/canvas/canvas-connections";
import { buildCanvasConnectionIndex, canvasConnectionIndexMatchesGeometry, canvasConnectionsInViewport, canvasGridMetrics, canvasNodesInViewport, updateCanvasConnectionGeometry, zoomCanvasViewport, type CanvasConnectionIndex } from "@/app/canvas/canvas-viewport";
import { canvasExportTransform, type CanvasExportBounds } from "@/app/canvas/canvas-export";
import { canvasNodeAspectRatio } from "@/app/canvas/canvas-node-geometry";
import { expandCanvasGroupNodeIDs, findCanvasGroupDropTargetForNodes, findContainingCanvasGroupID, snapCanvasNodesIntoGroup } from "@/app/canvas/canvas-groups";
import { canvasConfigPromptDisplay, canvasSnapshotInputIndex } from "@/app/canvas/canvas-config-inputs";
import { canvasImageBatchOwners, canvasBatchDisplayConnections, expandCanvasBatchNodeIDs, visibleCanvasNodes } from "@/app/canvas/canvas-batches";
import { scriptProductionSummary, scriptProgress } from "@/app/canvas/canvas-script";


import { TooltipButton } from "@/components/ui/tooltip";

import type { CanvasConnection, CanvasDocument, CanvasNode } from "@/services/api/canvas";
import type { ImageGenerationPreferences } from "@/lib/api";
import { cn } from "@/lib/utils";

type SelectionBox = { start: Point; current: Point; initialIDs: string[]; additive: boolean };

// Shared fallback so nodes without config inputs keep a stable prop reference.
const EMPTY_CONFIG_INPUT_SUMMARY = { text: 0, image: 0, video: 0, audio: 0, prompt: "" };

function formatImageBytes(bytes?: number) {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatGenerationElapsed(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

type CanvasEngineProps = {
  disabledModules?: readonly string[];
  tool: CanvasTool;
  nodes: CanvasNode[];
  connections: CanvasConnection[];
  showConnections: boolean;
  snapToGrid: boolean;
  imageDisplay?: ImageGenerationPreferences["canvas_image_display"];
  viewport: CanvasDocument["viewport"];
  background: CanvasDocument["background"];
  showImageInfo: boolean;
  canvasSize: { width: number; height: number };
  exporting?: boolean;
  exportBounds?: CanvasExportBounds;
  selectedNodeIDs: Set<string>;
  selectedConnectionID: string;
  panelNodeID: string;
  pickableIDs?: ReadonlySet<string> | null;
  loadingNodeID: string;
  pendingConnectionActive: boolean;
  onNodeGeometryChange: (nodes: CanvasNode[]) => void;
  onNodesCommit: () => void;
  onViewportChange: (viewport: CanvasDocument["viewport"], commit?: boolean) => void;
  onSelectionChange: (nodeIDs: Set<string>, connectionID?: string) => void;
  onConnect: (sourceID: string, targetID: string) => void;
  canConnect: (sourceID: string, targetID: string) => boolean;
  onConnectionDropEmpty: (origin: ConnectionOrigin, position: Point, menu: Point) => void;
  onTitleChange: (nodeID: string, title: string) => void;
  onNodePanelToggle: (nodeID: string) => void;
  onNodeMediaLoad: (nodeID: string, width: number, height: number, bytes?: number, sourceURL?: string, durationMS?: number) => void;
  onViewImage: (nodeID: string) => void;
  onFocusNode: (nodeID: string) => void;
  onDirectorOpen: (nodeID: string) => void;
  onScriptOpen: (nodeID: string) => void;
  onNodeRetry: (nodeID: string) => void;
  onNodeActivate: (nodeID: string) => void;
  onToggleBatch: (nodeID: string) => void;
  onSetBatchPrimary: (nodeID: string) => void;
  onDownloadImage: (nodeID: string) => void;
  onCopyBatchImage: (nodeID: string) => void;
  onNodeContextMenu: (event: ReactMouseEvent, nodeID: string) => void;
  onConnectionContextMenu: (event: ReactMouseEvent<SVGPathElement>, connectionID: string) => void;
  onCanvasContextMenu: (event: ReactMouseEvent, position: Point) => void;
  onCanvasDoubleClick: (event: ReactMouseEvent, position: Point) => void;
  renderNodePanel: (node: CanvasNode) => ReactNode;
  renderNodeEditorActions?: (node: CanvasNode) => ReactNode;
  renderNodeQuickActions?: (node: CanvasNode) => ReactNode;
  onDrop?: (event: React.DragEvent<HTMLDivElement>, position: Point) => void;
};

export function CanvasEngine({
  disabledModules = [],
  tool,
  nodes,
  connections: referenceConnections,
  showConnections,
  snapToGrid,
  imageDisplay = "original",
  viewport,
  background,
  showImageInfo,
  canvasSize,
  exporting = false,
  exportBounds,
  selectedNodeIDs,
  selectedConnectionID,
  panelNodeID,
  pickableIDs,
  loadingNodeID,
  pendingConnectionActive,
  onNodeGeometryChange: onNodeGeometryChangeProp,
  onNodesCommit: onNodesCommitProp,
  onViewportChange: onViewportChangeProp,
  onSelectionChange: onSelectionChangeProp,
  onConnect: onConnectProp,
  canConnect: canConnectProp,
  onConnectionDropEmpty: onConnectionDropEmptyProp,
  onTitleChange: onTitleChangeProp,
  onNodePanelToggle,
  onNodeMediaLoad: onNodeMediaLoadProp,
  onViewImage: onViewImageProp,
  onFocusNode: onFocusNodeProp,
  onDirectorOpen: onDirectorOpenProp,
  onScriptOpen: onScriptOpenProp,
  onNodeRetry: onNodeRetryProp,
  onNodeActivate: onNodeActivateProp,
  onToggleBatch: onToggleBatchProp,
  onSetBatchPrimary: onSetBatchPrimaryProp,
  onDownloadImage,
  onCopyBatchImage,
  onNodeContextMenu: onNodeContextMenuProp,
  onConnectionContextMenu,
  onCanvasContextMenu,
  onCanvasDoubleClick,
  renderNodePanel,
  renderNodeEditorActions,
  renderNodeQuickActions,
  onDrop,
}: CanvasEngineProps) {
  // The page passes inline closures; stabilize them so memoized nodes and window listeners are not rebuilt every frame.
  const onNodeGeometryChange = useStableCallback(onNodeGeometryChangeProp);
  const onNodesCommit = useStableCallback(onNodesCommitProp);
  const onViewportChange = useStableCallback(onViewportChangeProp);
  const onSelectionChange = useStableCallback(onSelectionChangeProp);
  const onConnect = useStableCallback(onConnectProp);
  const canConnect = useStableCallback(canConnectProp);
  const onConnectionDropEmpty = useStableCallback(onConnectionDropEmptyProp);
  const onTitleChange = useStableCallback(onTitleChangeProp);
  const onNodeMediaLoad = useStableCallback(onNodeMediaLoadProp);
  const onViewImage = useStableCallback(onViewImageProp);
  const onFocusNode = useStableCallback(onFocusNodeProp);
  const onDirectorOpen = useStableCallback(onDirectorOpenProp);
  const onScriptOpen = useStableCallback(onScriptOpenProp);
  const onNodeRetry = useStableCallback(onNodeRetryProp);
  const onNodeActivate = useStableCallback(onNodeActivateProp);
  const onToggleBatch = useStableCallback(onToggleBatchProp);
  const onSetBatchPrimary = useStableCallback(onSetBatchPrimaryProp);
  const onNodeContextMenu = useStableCallback(onNodeContextMenuProp);
  const connectionArrowID = useId();
  const contentStableNodes = useContentStableNodes(nodes);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef(nodes);
  const viewportRef = useRef(viewport);
  const selectedRef = useRef(selectedNodeIDs);
  const frameRef = useRef<number | null>(null);
  const interactionPointerRef = useRef<number | null>(null);
  const panRef = useRef({ active: false, startX: 0, startY: 0, initialX: 0, initialY: 0, moved: false, preserveSelection: false });
  const dragRef = useRef<{ active: boolean; moved: boolean; clickedNodeID: string; startX: number; startY: number; initial: Array<{ id: string; x: number; y: number }>; movingIDs: ReadonlySet<string>; nodesSnapshot: readonly CanvasNode[] }>({ active: false, moved: false, clickedNodeID: "", startX: 0, startY: 0, initial: [], movingIDs: new Set(), nodesSnapshot: [] });
  const alignmentRef = useRef<CanvasAlignmentContext | null>(null);
  const [alignmentGuides, setAlignmentGuides] = useState<CanvasAlignmentGuides>({});
  const resizeRef = useRef<{ active: boolean; pointerID: number; nodeID: string; corner: ResizeCorner; node: CanvasNode | null }>({ active: false, pointerID: -1, nodeID: "", corner: "bottom-right", node: null });
  const connectionRef = useRef<ConnectionOrigin | null>(null);
  const pendingConnectionWasActiveRef = useRef(false);
  const selectionRef = useRef<SelectionBox | null>(null);
  const pendingSelectionRef = useRef<Set<string> | null>(null);
  const spacePressedRef = useRef(false);
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const syncToolCursor = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const resize = resizeRef.current;
    const cursor = panRef.current.active || dragRef.current.active ? "grabbing"
      : resize.active ? (resize.corner === "top-left" || resize.corner === "bottom-right" ? "nwse-resize" : "nesw-resize")
      : connectionRef.current || selectionRef.current ? "crosshair"
      : spacePressedRef.current || toolRef.current === "pan" ? "grab" : "";
    container.classList.toggle("tool-dragging", Boolean(cursor));
    container.toggleAttribute("data-canvas-interacting", panRef.current.active || dragRef.current.active || resize.active);
    container.style.setProperty("--tool-cursor", cursor);
  }, []);
  useEffect(() => { syncToolCursor(); }, [tool, syncToolCursor]);
  const [connecting, setConnecting] = useState<ConnectionOrigin | null>(null);
  const [mouseWorld, setMouseWorld] = useState<Point>({ x: 0, y: 0 });
  const [connectionTargetID, setConnectionTargetID] = useState("");
  const [dropTargetGroupID, setDropTargetGroupID] = useState("");
  const [hoveredNodeID, setHoveredNodeID] = useState("");
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);

  nodesRef.current = nodes;
  viewportRef.current = viewport;
  selectedRef.current = selectedNodeIDs;

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
  }, []);

  const configSummaryCacheRef = useRef(new Map<string, typeof EMPTY_CONFIG_INPUT_SUMMARY>());
  const connectionIndexRef = useRef<CanvasConnectionIndex | null>(null);
  const canvasInputIndex = useMemo(() => canvasSnapshotInputIndex(contentStableNodes, referenceConnections), [referenceConnections, contentStableNodes]);
  const connections = useMemo(() => canvasBatchDisplayConnections(contentStableNodes, referenceConnections), [contentStableNodes, referenceConnections]);
  const nodeByID = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const reducedMotion = useReducedMotion();
  const animateBatches = !exporting && !reducedMotion;
  const batchVisibleNodes = useMemo(() => visibleCanvasNodes(nodes), [nodes]);
  const imageOwners = useMemo(() => canvasImageBatchOwners(nodes), [nodes]);
  const imageSlots = useMemo(() => {
    const slots = new Map<string, CanvasNode[]>();
    for (const image of batchVisibleNodes) {
      const owner = imageOwners.get(image.id);
      if (!owner) continue;
      const images = slots.get(owner);
      if (images) images.push(image);
      else slots.set(owner, [image]);
    }
    return slots;
  }, [batchVisibleNodes, imageOwners]);
  const renderedNodes = useMemo(() => {
    const inView = exporting ? batchVisibleNodes : canvasNodesInViewport(batchVisibleNodes, viewport, canvasSize);
    if (!imageSlots.size) return inView;
    // Keep the owner mounted when only a result at the edge of the group is visible.
    const ids = new Set(inView.map(node => imageOwners.get(node.id) || node.id));
    return batchVisibleNodes.filter(node => ids.has(node.id));
  }, [batchVisibleNodes, canvasSize, exporting, viewport, imageSlots, imageOwners]);
  const connectionNodeIDs = useMemo(() => new Set(batchVisibleNodes.filter(node => !imageOwners.has(node.id)).map(node => node.id)), [batchVisibleNodes, imageOwners]);
  const connectionNodeIDsRef = useRef(connectionNodeIDs);
  connectionNodeIDsRef.current = connectionNodeIDs;
  const renderedNodeIDs = useMemo(() => new Set(renderedNodes.map((node) => node.id)), [renderedNodes]);
  const connectionIndex = useMemo(() => {
    const previous = connectionIndexRef.current;
    if (previous?.connections === connections && (previous.nodesSnapshot === nodes || canvasConnectionIndexMatchesGeometry(previous, nodeByID))) return previous;
    const next = buildCanvasConnectionIndex(connections, nodeByID);
    next.nodesSnapshot = nodes;
    return next;
  }, [connections, nodeByID, nodes]);
  useLayoutEffect(() => {
    connectionIndex.nodesSnapshot = nodes;
    connectionIndexRef.current = connectionIndex;
  }, [connectionIndex, nodes]);
  const renderedConnectionIndices = exporting
    ? connections.map((_, index) => index)
    : canvasConnectionsInViewport(connectionIndex, viewport, canvasSize);
  const scriptCompletedSteps = useMemo(() => new Map(contentStableNodes.flatMap((node) =>
    node.type === "script" && node.script_project
      ? [[node.id, scriptProgress(node.script_project, contentStableNodes, canvasInputIndex.nodeByID).steps] as const]
      : [],
  )), [canvasInputIndex, contentStableNodes]);
  const scriptProductionSummaries = useMemo(() => new Map(contentStableNodes.flatMap(node => node.type === "script" && node.script_project ? [[node.id, scriptProductionSummary(node.script_project, contentStableNodes)] as const] : [])), [contentStableNodes]);
  const configInputSummaries = useMemo(() => {
    const summaries = new Map<string, typeof EMPTY_CONFIG_INPUT_SUMMARY>();
    contentStableNodes.forEach((node) => {
      if (node.type !== "config") return;
      const inputs = canvasInputIndex.configInputsByNodeID.get(node.id) || [];
      summaries.set(node.id, {
        prompt: canvasConfigPromptDisplay(node.composer_content ?? node.prompt ?? "", inputs),
        text: inputs.filter((input) => input.type === "text").length,
        image: inputs.filter((input) => input.type === "image").length,
        video: inputs.filter((input) => input.type === "video").length,
        audio: inputs.filter((input) => input.type === "audio").length,
      });
    });
    // Reuse unchanged summary objects so memoized config nodes skip re-rendering while other nodes move.
    const previous = configSummaryCacheRef.current;
    summaries.forEach((summary, id) => {
      const earlier = previous.get(id);
      if (earlier && earlier.prompt === summary.prompt && earlier.text === summary.text && earlier.image === summary.image && earlier.video === summary.video && earlier.audio === summary.audio) summaries.set(id, earlier);
    });
    configSummaryCacheRef.current = summaries;
    return summaries;
  }, [canvasInputIndex, contentStableNodes]);
  const groupChildCounts = useMemo(() => {
    const counts = new Map<string, number>();
    contentStableNodes.forEach((node) => {
      if (node.group_id) counts.set(node.group_id, (counts.get(node.group_id) || 0) + 1);
    });
    return counts;
  }, [contentStableNodes]);
  useEffect(() => {
    if (hoveredNodeID && !renderedNodeIDs.has(hoveredNodeID)) setHoveredNodeID("");
  }, [hoveredNodeID, renderedNodeIDs]);

  function screenToWorld(clientX: number, clientY: number) {
    const rect = containerRef.current?.getBoundingClientRect();
    const current = viewportRef.current;
    if (!rect) return { x: 0, y: 0 };
    return { x: (clientX - rect.left - current.x) / current.zoom, y: (clientY - rect.top - current.y) / current.zoom };
  }

  const connectionFor = useCallback((origin: ConnectionOrigin, otherID: string) => {
    const connection = resolveCanvasConnection(origin, otherID, nodesRef.current);
    return connection && canConnect(connection.sourceID, connection.targetID) ? connection : null;
  }, [canConnect]);

  const connectionTargetAt = useCallback((point: Point, origin: ConnectionOrigin) => {
    return findCanvasConnectionDropTarget({
      nodes: nodesRef.current.filter(node => connectionNodeIDsRef.current.has(node.id)),
      point,
      zoom: viewportRef.current.zoom,
      origin,
      canConnect: (current, otherNodeID) => Boolean(connectionFor(current, otherNodeID)),
    });
  }, [connectionFor]);

  function selectNode(event: ReactMouseEvent, nodeID: string) {
    const next = new Set(selectedRef.current);
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      if (next.has(nodeID)) next.delete(nodeID);
      else next.add(nodeID);
    } else if (!next.has(nodeID)) {
      next.clear();
      next.add(nodeID);
    }
    onSelectionChange(next, "");
    return next;
  }

  function captureNodeSelection(event: ReactPointerEvent, nodeID: string) {
    if (event.button !== 0 || !event.isPrimary || interactionPointerRef.current !== null) return;
    if (spacePressedRef.current || toolRef.current === "pan") {
      pendingSelectionRef.current = null;
      return;
    }
    pendingSelectionRef.current = selectNode(event, nodeID);
  }

  function startNodeDrag(event: ReactPointerEvent, nodeID: string) {
    if (event.button !== 0 || !event.isPrimary || interactionPointerRef.current !== null) return;
    if (spacePressedRef.current || toolRef.current === "pan") return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("[data-connection-handle],[data-resize-handle]")) return;
    if (target?.closest("[data-canvas-no-pan]") && !target.closest("[data-canvas-node-drag]")) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionPointerRef.current = event.pointerId;
    const selected = pendingSelectionRef.current ?? selectNode(event, nodeID);
    const draggedIDs = expandCanvasBatchNodeIDs(expandCanvasGroupNodeIDs(selected, nodesRef.current), nodesRef.current);
    pendingSelectionRef.current = null;
    alignmentRef.current = createCanvasAlignmentContext(batchVisibleNodes, draggedIDs);
    setAlignmentGuides({});
    dragRef.current = {
      active: true,
      moved: false,
      clickedNodeID: nodeID,
      startX: event.clientX,
      startY: event.clientY,
      initial: nodesRef.current.filter((node) => draggedIDs.has(node.id)).map((node) => ({ id: node.id, x: node.x, y: node.y })),
      movingIDs: draggedIDs,
      nodesSnapshot: nodesRef.current,
    };
    syncToolCursor();
  }

  function startResize(event: ReactPointerEvent<HTMLDivElement>, node: CanvasNode, corner: ResizeCorner) {
    if (event.button !== 0 || !event.isPrimary || interactionPointerRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionPointerRef.current = event.pointerId;
    resizeRef.current = { active: true, pointerID: event.pointerId, nodeID: node.id, corner, node: { ...node } };
    syncToolCursor();
  }

  function startConnection(event: ReactPointerEvent, nodeID: string, handleType: HandleType) {
    if (event.button !== 0 || !event.isPrimary || interactionPointerRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionPointerRef.current = event.pointerId;
    const origin = { nodeID, handleType };
    connectionRef.current = origin;
    syncToolCursor();
    setConnecting(origin);
    setMouseWorld(screenToWorld(event.clientX, event.clientY));
    setConnectionTargetID("");
    onSelectionChange(pendingSelectionRef.current ?? selectedRef.current, "");
    pendingSelectionRef.current = null;
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || interactionPointerRef.current !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target && !event.currentTarget.contains(target)) return;
    const overCanvasControl = Boolean(target?.closest("[data-canvas-no-pan]"));
    const overNodeOrConnection = Boolean(target?.closest("[data-canvas-node],[data-connection-id]"));
    if (!overCanvasControl && !overNodeOrConnection && event.button === 0) {
      event.currentTarget.focus({ preventScroll: true });
    }
    if (event.button === 0 && !overNodeOrConnection && document.activeElement instanceof HTMLElement && (document.activeElement.isContentEditable || document.activeElement instanceof HTMLMediaElement)) {
      document.activeElement.blur();
    }
    const pan = toolRef.current === "pan" || spacePressedRef.current || event.button === 1 || Boolean(pickableIDs && !target?.closest("[data-pick-reference]"));
    if (pickableIDs && !pan) return;
    if (overCanvasControl && (!pan || !overNodeOrConnection)) return;
    if (!pan && overNodeOrConnection) return;
    if (event.button !== 0 && event.button !== 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionPointerRef.current = event.pointerId;
    if (event.button === 0 && !pan) {
      event.preventDefault();
      const point = screenToWorld(event.clientX, event.clientY);
      const selection = { start: point, current: point, additive: event.shiftKey, initialIDs: event.shiftKey ? Array.from(selectedRef.current) : [] };
      selectionRef.current = selection;
      syncToolCursor();
      setSelectionBox(selection);
      if (!event.shiftKey) onSelectionChange(new Set(), "");
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    panRef.current = { active: true, startX: event.clientX, startY: event.clientY, initialX: viewportRef.current.x, initialY: viewportRef.current.y, moved: false, preserveSelection: true };
    syncToolCursor();
  }

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let wheelFrame: number | null = null;
    const handleWheel = (event: WheelEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      // Capture pinch/modified-wheel before nested editors can stop propagation.
      // Node surfaces zoom with the canvas; editors and detached controls keep native scrolling.
      const zoomGesture = event.ctrlKey || event.metaKey;
      const overNode = Boolean(target?.closest("[data-canvas-node]"));
      const overEditor = Boolean(target?.closest("input,textarea,[contenteditable='true'],[role='dialog'],[role='listbox']"));
      const overScrollRegion = Boolean(target?.closest("[data-slot='scroll-area'],[data-radix-scroll-area-viewport],[data-scrollable],[data-canvas-no-zoom]"));
      if (!zoomGesture && (overEditor || overScrollRegion || (!overNode && target?.closest("[data-canvas-no-pan]")))) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = container.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      const next = zoomCanvasViewport(viewportRef.current, { x: event.clientX - rect.left, y: event.clientY - rect.top }, delta);
      // Compose zoom steps in the ref immediately, but publish at most one viewport update per frame.
      viewportRef.current = next;
      if (wheelFrame !== null) return;
      wheelFrame = requestAnimationFrame(() => {
        wheelFrame = null;
        onViewportChange(viewportRef.current, true);
      });
    };
    container.addEventListener("wheel", handleWheel, { passive: false, capture: true });
    return () => {
      container.removeEventListener("wheel", handleWheel, { capture: true });
      if (wheelFrame !== null) cancelAnimationFrame(wheelFrame);
    };
  }, [onViewportChange]);

  useEffect(() => {
    if (pendingConnectionActive) {
      pendingConnectionWasActiveRef.current = true;
      return;
    }
    if (!pendingConnectionWasActiveRef.current) return;
    pendingConnectionWasActiveRef.current = false;
    connectionRef.current = null;
    setConnecting(null);
    setConnectionTargetID("");
  }, [pendingConnectionActive]);

  useEffect(() => {
    // Space is handled in the capture phase so controls inside parameter panels (select triggers, switches) cannot consume it first.
    let spaceConsumed = false;
    const handleSpaceDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const parameterPanel = target?.closest("[data-canvas-parameter-panel]");
      const inNode = Boolean(target?.closest("[data-canvas-node],[data-canvas-node-toolbar],[data-canvas-node-input-anchor]"));
      const textEntry = target?.closest("input,textarea,select,[contenteditable='true'],[role='listbox'],[role='option']");
      // Dialog close restores focus to node buttons; Space must still activate canvas panning.
      const overlay = target?.closest("[role='dialog'],[role='alertdialog'],[role='menu'],[data-slot='popover-content']");
      if (textEntry || overlay && overlay !== parameterPanel) return;
      if (!parameterPanel && !inNode && target?.closest("[data-canvas-no-pan]")) return;
      event.preventDefault();
      event.stopPropagation();
      spaceConsumed = true;
      spacePressedRef.current = true;
      syncToolCursor();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      connectionRef.current = null;
      selectionRef.current = null;
      setConnecting(null);
      setConnectionTargetID("");
      setSelectionBox(null);
      syncToolCursor();
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      if (spaceConsumed) {
        // Buttons activate on keyup; swallow it so releasing the pan key never clicks the focused control.
        event.preventDefault();
        event.stopPropagation();
        spaceConsumed = false;
      }
      spacePressedRef.current = false;
      syncToolCursor();
    };
    window.addEventListener("keydown", handleSpaceDown, true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp, true);
    return () => {
      window.removeEventListener("keydown", handleSpaceDown, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp, true);
      spacePressedRef.current = false;
      syncToolCursor();
    };
  }, [syncToolCursor]);

  useEffect(() => {
    const cancelPendingFrame = () => {
      if (frameRef.current === null) return;
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
    const scheduleFrame = (callback: () => void) => {
      cancelPendingFrame();
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        callback();
      });
    };
    let dragPointer: { clientX: number; clientY: number; altKey: boolean } | null = null;
    const draggedNodesAt = (clientX: number, clientY: number, disableSnapping: boolean) => {
      const drag = dragRef.current;
      let dx = (clientX - drag.startX) / viewportRef.current.zoom;
      let dy = (clientY - drag.startY) / viewportRef.current.zoom;
      const anchor = drag.initial.find((node) => node.id === drag.clickedNodeID);
      const initialByID = new Map(drag.initial.map((item) => [item.id, item]));
      if (snapToGrid && !disableSnapping && anchor) {
        // Snap the dragged anchor while preserving group and multi-selection offsets.
        const gridSize = canvasGridMetrics(viewportRef.current).size / viewportRef.current.zoom;
        dx = Math.round((anchor.x + dx) / gridSize) * gridSize - anchor.x;
        dy = Math.round((anchor.y + dy) / gridSize) * gridSize - anchor.y;
      }
      if (!snapToGrid && !disableSnapping) {
        if (drag.nodesSnapshot !== nodesRef.current) {
          // Rebuild after external edits, keeping drag bounds in their original coordinate space.
          const alignmentNodes = nodesRef.current.filter((node) => connectionNodeIDsRef.current.has(node.id)).map((node) => {
            const initial = initialByID.get(node.id);
            return initial ? { ...node, x: initial.x, y: initial.y } : node;
          });
          alignmentRef.current = createCanvasAlignmentContext(alignmentNodes, drag.movingIDs);
        }
        const aligned = calculateCanvasAlignment(alignmentRef.current, { x: dx, y: dy }, 6 / viewportRef.current.zoom);
        dx = aligned.offset.x;
        dy = aligned.offset.y;
        setAlignmentGuides(aligned.guides);
      } else {
        setAlignmentGuides({});
      }
      const changedGeometry = new Map<string, CanvasNode | undefined>(drag.initial.map((item) => [item.id, undefined]));
      const movingNodes: CanvasNode[] = [];
      const groups: CanvasNode[] = [];
      const nodes = nodesRef.current.map((node) => {
        const initial = initialByID.get(node.id);
        const next = initial ? { ...node, x: initial.x + dx, y: initial.y + dy } : node;
        if (initial) {
          changedGeometry.set(node.id, next);
          if (next.type !== "group" && !(next.type === "image" && next.batch_root_id)) movingNodes.push(next);
        }
        if (next.type === "group" && connectionNodeIDsRef.current.has(next.id)) groups.push(next);
        return next;
      });
      if (!snapToGrid && !disableSnapping) drag.nodesSnapshot = nodes;
      return { nodes, movingNodes, groups, changedGeometry };
    };
    const updateDraggedConnectionIndex = (changedGeometry: ReadonlyMap<string, { x: number; y: number; width: number; height: number } | undefined>, nodesSnapshot: CanvasNode[]) => {
      const index = connectionIndexRef.current;
      if (!index || index.connections !== connections) return;
      updateCanvasConnectionGeometry(index, changedGeometry, nodesSnapshot);
    };
    const applyNodeDrag = (clientX: number, clientY: number, disableSnapping: boolean) => {
      if (!dragRef.current.active) return;
      const dragged = draggedNodesAt(clientX, clientY, disableSnapping);
      setDropTargetGroupID(findCanvasGroupDropTargetForNodes(dragged.movingNodes, dragged.groups, dragRef.current.movingIDs)?.id || "");
      updateDraggedConnectionIndex(dragged.changedGeometry, dragged.nodes);
      onNodeGeometryChange(dragged.nodes);
    };
    const applyNodeResize = (clientX: number, clientY: number) => {
      const resize = resizeRef.current;
      const start = resize.node;
      if (!resize.active || !start) return;
      const left = resize.corner.includes("left");
      const top = resize.corner.includes("top");
      // Use the opposite corner as a fixed anchor and resolve the pointer in
      // world coordinates. This avoids drift when the canvas is zoomed.
      const pointer = screenToWorld(clientX, clientY);
      const anchorX = left ? start.x + start.width : start.x;
      const anchorY = top ? start.y + start.height : start.y;
      const rawWidth = Math.max(0, left ? anchorX - pointer.x : pointer.x - anchorX);
      const rawHeight = Math.max(0, top ? anchorY - pointer.y : pointer.y - anchorY);
      let width = Math.max(220, rawWidth);
      let height = Math.max(160, rawHeight);
      if ((start.type === "image" && !start.free_resize) || start.type === "video") {
        const ratio = canvasNodeAspectRatio(start);
        if (rawWidth / ratio >= rawHeight) height = width / ratio;
        else width = height * ratio;
        if (height < 160) { height = 160; width = height * ratio; }
        if (width < 220) { width = 220; height = width / ratio; }
      }
      let resizedNode: CanvasNode | undefined;
      const next = nodesRef.current.map((node) => {
        if (node.id !== start.id) return node;
        resizedNode = { ...node, x: left ? anchorX - width : start.x, y: top ? anchorY - height : start.y, width, height };
        return resizedNode;
      });
      updateDraggedConnectionIndex(new Map([[start.id, resizedNode]]), next);
      onNodeGeometryChange(next);
    };
    const applyConnectionDrag = (clientX: number, clientY: number) => {
      const origin = connectionRef.current;
      if (!origin) return;
      const point = screenToWorld(clientX, clientY);
      const targetID = connectionTargetAt(point, origin).nodeID;
      setMouseWorld(point);
      setConnectionTargetID(targetID);
    };
    const applySelectionDrag = (clientX: number, clientY: number) => {
      const selection = selectionRef.current;
      if (!selection) return;
      const point = screenToWorld(clientX, clientY);
      const current = { ...selection, current: point };
      selectionRef.current = current;
      setSelectionBox(current);
      const left = Math.min(current.start.x, point.x);
      const top = Math.min(current.start.y, point.y);
      const right = Math.max(current.start.x, point.x);
      const bottom = Math.max(current.start.y, point.y);
      const ids = new Set(current.additive ? current.initialIDs : []);
      const owners = canvasImageBatchOwners(nodesRef.current);
      visibleCanvasNodes(nodesRef.current).forEach((node) => {
        if (left < node.x + node.width && right > node.x && top < node.y + node.height && bottom > node.y) ids.add(owners.get(node.id) || node.id);
      });
      onSelectionChange(ids, "");
    };
    const handleMove = (event: PointerEvent) => {
      if (event.pointerId !== interactionPointerRef.current) return;
      if (panRef.current.active) {
        const dx = event.clientX - panRef.current.startX;
        const dy = event.clientY - panRef.current.startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) panRef.current.moved = true;
        if (!panRef.current.moved) return;
        scheduleFrame(() => {
          const next = { ...viewportRef.current, x: panRef.current.initialX + dx, y: panRef.current.initialY + dy };
          viewportRef.current = next;
          onViewportChange(next);
        });
        return;
      }
      if (dragRef.current.active) {
        dragPointer = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey };
        if (Math.abs(event.clientX - dragRef.current.startX) > 3 || Math.abs(event.clientY - dragRef.current.startY) > 3) dragRef.current.moved = true;
        if (!dragRef.current.moved) return;
        const { clientX, clientY, altKey } = event;
        scheduleFrame(() => applyNodeDrag(clientX, clientY, altKey));
        return;
      }
      if (resizeRef.current.active && resizeRef.current.node && resizeRef.current.pointerID === event.pointerId) {
        const { clientX, clientY } = event;
        scheduleFrame(() => applyNodeResize(clientX, clientY));
        return;
      }
      if (connectionRef.current) {
        scheduleFrame(() => applyConnectionDrag(event.clientX, event.clientY));
        return;
      }
      if (selectionRef.current) {
        scheduleFrame(() => applySelectionDrag(event.clientX, event.clientY));
      }
    };

    const handleUp = (event: PointerEvent) => {
      if (event.pointerId !== interactionPointerRef.current) return;
      interactionPointerRef.current = null;
      dragPointer = null;
      if (panRef.current.active) {
        const wasMoved = panRef.current.moved;
        const wasCancelled = event.type === "pointercancel";
        const dx = event.clientX - panRef.current.startX;
        const dy = event.clientY - panRef.current.startY;
        panRef.current.active = false;
        syncToolCursor();
        cancelPendingFrame();
        if (!wasCancelled && wasMoved) {
          const next = { ...viewportRef.current, x: panRef.current.initialX + dx, y: panRef.current.initialY + dy };
          viewportRef.current = next;
          onViewportChange(next, true);
        } else if (wasCancelled && wasMoved) {
          onViewportChange(viewportRef.current, true);
        } else if (!wasCancelled && !panRef.current.preserveSelection) {
          onSelectionChange(new Set(), "");
        }
      }
      if (dragRef.current.active) {
        const wasClick = event.type !== "pointercancel" && !dragRef.current.moved;
        const clickedNodeID = dragRef.current.clickedNodeID;
        const moved = dragRef.current.moved;
        cancelPendingFrame();
        if (event.type !== "pointercancel" && moved) {
          const movedIDs = new Set(dragRef.current.initial.map((item) => item.id));
          const dragged = draggedNodesAt(event.clientX, event.clientY, event.altKey);
          updateDraggedConnectionIndex(dragged.changedGeometry, dragged.nodes);
          const movedNodes = dragged.nodes;
          const targetGroup = findCanvasGroupDropTargetForNodes(dragged.movingNodes, dragged.groups, movedIDs);
          onNodeGeometryChange(targetGroup
            ? snapCanvasNodesIntoGroup(movedIDs, movedNodes, targetGroup)
            : movedNodes.map((node) => {
              if (!movedIDs.has(node.id) || node.type === "group" || node.type === "image" && node.batch_root_id) return node;
              const groupID = findContainingCanvasGroupID(node, dragged.groups);
              return node.group_id === groupID ? node : { ...node, group_id: groupID };
            }));
        }
        dragRef.current.active = false;
        dragRef.current.moved = false;
        dragRef.current.clickedNodeID = "";
        dragRef.current.initial = [];
        dragRef.current.movingIDs = new Set();
        dragRef.current.nodesSnapshot = [];
        alignmentRef.current = null;
        setAlignmentGuides({});
        setDropTargetGroupID("");
        if (moved) onNodesCommit();
        else if (wasClick && clickedNodeID) onNodeActivate(clickedNodeID);
      }
      if (resizeRef.current.active && resizeRef.current.pointerID === event.pointerId) {
        cancelPendingFrame();
        if (event.type !== "pointercancel") applyNodeResize(event.clientX, event.clientY);
        resizeRef.current.active = false;
        resizeRef.current.pointerID = -1;
        resizeRef.current.node = null;
        onNodesCommit();
      }
      const origin = connectionRef.current;
      if (origin) {
        cancelPendingFrame();
        connectionRef.current = null;
        setConnectionTargetID("");
        if (event.type === "pointercancel") {
          setConnecting(null);
        } else {
          const point = screenToWorld(event.clientX, event.clientY);
          const dropTarget = connectionTargetAt(point, origin);
          const connection = connectionFor(origin, dropTarget.nodeID);
          if (connection) {
            setConnecting(null);
            onConnect(connection.sourceID, connection.targetID);
          } else if (dropTarget.isNearNode) {
            setConnecting(null);
          } else {
            setMouseWorld(point);
            const rect = containerRef.current?.getBoundingClientRect();
            if (rect) onConnectionDropEmpty(origin, point, { x: event.clientX - rect.left, y: event.clientY - rect.top });
          }
        }
      }
      if (selectionRef.current) {
        cancelPendingFrame();
        if (event.type !== "pointercancel") applySelectionDrag(event.clientX, event.clientY);
        selectionRef.current = null;
        setSelectionBox(null);
      }
      syncToolCursor();
    };

    const handleAlt = (event: KeyboardEvent) => {
      if (event.key !== "Alt" || event.repeat || event.isComposing || !dragRef.current.active || !dragRef.current.moved || !dragPointer) return;
      event.preventDefault();
      const pointer = { ...dragPointer, altKey: event.type === "keydown" };
      dragPointer = pointer;
      scheduleFrame(() => applyNodeDrag(pointer.clientX, pointer.clientY, pointer.altKey));
    };

    const handleBlur = () => {
      dragPointer = null;
      interactionPointerRef.current = null;
      cancelPendingFrame();
      if (panRef.current.active && panRef.current.moved) onViewportChange(viewportRef.current, true);
      if (dragRef.current.active && dragRef.current.moved) onNodesCommit();
      if (resizeRef.current.active) onNodesCommit();
      panRef.current.active = false;
      dragRef.current.active = false;
      dragRef.current.moved = false;
      dragRef.current.clickedNodeID = "";
      dragRef.current.initial = [];
      dragRef.current.movingIDs = new Set();
      dragRef.current.nodesSnapshot = [];
      alignmentRef.current = null;
      setAlignmentGuides({});
      setDropTargetGroupID("");
      resizeRef.current.active = false;
      resizeRef.current.pointerID = -1;
      resizeRef.current.node = null;
      connectionRef.current = null;
      selectionRef.current = null;
      spacePressedRef.current = false;
      syncToolCursor();
      setConnecting(null);
      setConnectionTargetID("");
      setSelectionBox(null);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    window.addEventListener("keydown", handleAlt);
    window.addEventListener("keyup", handleAlt);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      window.removeEventListener("keydown", handleAlt);
      window.removeEventListener("keyup", handleAlt);
      window.removeEventListener("blur", handleBlur);
    };
  }, [connectionFor, connectionTargetAt, connections, onConnect, onConnectionDropEmpty, onNodeActivate, onNodeGeometryChange, onNodesCommit, onSelectionChange, onViewportChange, snapToGrid, syncToolCursor]);

  const selectTitle = useStableCallback(selectNode);
  const nodeHandlers = {
    onPointerDown: useStableCallback(startNodeDrag),
    onSelectCapture: useStableCallback(captureNodeSelection),
    onResize: useStableCallback(startResize),
    onConnect: useStableCallback(startConnection),
    onTitleChange,
    onActivate: onNodeActivate,
    onViewImage,
    onFocusNode,
    onDirectorOpen,
    onScriptOpen,
    onRetry: onNodeRetry,
    onToggleBatch,
    onSetBatchPrimary,
    onDownloadImage: useStableCallback(onDownloadImage),
    onCopyBatchImage: useStableCallback(onCopyBatchImage),
    onContextMenu: onNodeContextMenu,
    onMediaLoad: onNodeMediaLoad,
    onHoverStart: setHoveredNodeID,
    onHoverEnd: useStableCallback((nodeID: string) => setHoveredNodeID((current) => (current === nodeID ? "" : current))),
  };
  const preview = connectionPreview(connecting, connectionTargetID, mouseWorld, nodeByID);
  const activeNodeID = exporting ? "" : selectedNodeIDs.size > 1
    ? ""
    : hoveredNodeID || (selectedNodeIDs.size === 1 ? Array.from(selectedNodeIDs)[0] : "");
  const related = useMemo(() => canvasConnectionRelations(activeNodeID, connections), [activeNodeID, connections]);
  const scriptReferenceConnectionIDs = useMemo(() => canvasScriptReferenceConnectionIDs(contentStableNodes, connections), [contentStableNodes, connections]);
  const exportViewport = exporting && exportBounds ? { zoom: 1, x: -exportBounds.minX, y: -exportBounds.minY } : viewport;
  const grid = canvasGridMetrics(exportViewport);
  const canvasBackgroundStyle = {
    backgroundImage: background === "plain"
      ? "none"
      : background === "grid"
        ? "linear-gradient(var(--canvas-grid-line) 1px, transparent 1px), linear-gradient(90deg, var(--canvas-grid-line) 1px, transparent 1px)"
        : `radial-gradient(circle, var(--canvas-grid-dot) ${grid.dotSize}px, transparent ${grid.dotSize + 0.2}px)`,
    backgroundSize: background === "plain" ? undefined : `${grid.size}px ${grid.size}px`,
    backgroundPosition: background === "plain" ? undefined : `${grid.x}px ${grid.y}px`,
  } satisfies CSSProperties;
  const selectedNode = !exporting && tool === "select" && selectedNodeIDs.size === 1 ? nodeByID.get([...selectedNodeIDs][0]) : null;
  const actionNode = selectedNode && !disabledModules.includes(selectedNode.type) ? selectedNode : null;
  const spec = actionNode && !isCanvasMergedVideo(actionNode) ? nodeSpecs[actionNode.type] : null;
  const editorOpen = Boolean(actionNode && spec?.editor && panelNodeID === actionNode.id);
  const pickedSources = useMemo(() => pickableIDs
    ? new Set(connections.filter(edge => edge.to_node_id === panelNodeID).map(edge => edge.from_node_id))
    : null, [pickableIDs, connections, panelNodeID]);

  return (
    <div
      ref={containerRef}
      data-canvas-export-root
      data-canvas-tool={tool}
      tabIndex={-1}
      className="canvas-grid absolute inset-0 cursor-default touch-none select-none overflow-clip"
      style={{
        ...canvasBackgroundStyle,
        ...(exporting && exportBounds ? { width: exportBounds.width, height: exportBounds.height, right: "auto", bottom: "auto" } : {}),
      }}
      onPointerDown={handlePointerDown}
      onPointerDownCapture={(event) => { if (toolRef.current === "pan" || spacePressedRef.current || event.button === 1) handlePointerDown(event); }}
      onContextMenu={(event) => {
        if (pickableIDs) { event.preventDefault(); event.stopPropagation(); return; }
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest("[data-canvas-node],[data-connection-id],[data-canvas-no-pan]")) return;
        onCanvasContextMenu(event, screenToWorld(event.clientX, event.clientY));
      }}
      onDoubleClickCapture={(event) => {
        if (!pickableIDs && toolRef.current !== "pan" && !spacePressedRef.current) return;
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest("[data-canvas-no-pan]")) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onDoubleClick={(event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest("[data-canvas-node],[data-connection-id],[data-canvas-no-pan]")) return;
        event.preventDefault();
        event.stopPropagation();
        onCanvasDoubleClick(event, screenToWorld(event.clientX, event.clientY));
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => onDrop?.(event, screenToWorld(event.clientX, event.clientY))}
    >
      <div inert={!!pickableIDs} className="absolute origin-top-left" style={{
        transform: exporting && exportBounds ? canvasExportTransform(exportBounds) : `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
      }}>
        <svg data-canvas-connections className="pointer-events-none absolute top-0 left-0 z-[6] overflow-visible" style={{ width: exporting && exportBounds ? exportBounds.width : 10000, height: exporting && exportBounds ? exportBounds.height : 10000 }}>
          <defs>
            <marker id={connectionArrowID} viewBox="0 0 10 10" refX="11" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
            </marker>
          </defs>
          {showConnections && renderedConnectionIndices.map((connectionIndexValue) => {
            const connection = connections[connectionIndexValue];
            if (!connection) return null;
            const from = nodeByID.get(connection.from_node_id);
            const to = nodeByID.get(connection.to_node_id);
            if (!from || !to || !connectionNodeIDs.has(from.id) || !connectionNodeIDs.has(to.id)) return null;
            const start = { x: from.x + from.width, y: from.y + from.height / 2 };
            const end = { x: to.x, y: to.y + to.height / 2 };
            const path = canvasConnectionPath(start, end);
            const selected = !exporting && (selectedConnectionID === connection.id || selectedNodeIDs.has(from.id) || selectedNodeIDs.has(to.id));
            const active = selected || (!exporting && related.connectionIDs.has(connection.id));
            if (!active && scriptReferenceConnectionIDs.has(connection.id)) return null;
            return (
              <g key={connection.id}>
                <path
                  data-connection-id={connection.id}
                  d={path}
                  stroke="transparent"
                  strokeWidth="16"
                  fill="none"
                  style={{ cursor: "pointer", pointerEvents: "stroke" }}
                  onClick={(event) => { event.stopPropagation(); if (!spacePressedRef.current) onSelectionChange(new Set(), connection.id); }}
                  onContextMenu={(event) => onConnectionContextMenu(event, connection.id)}
                />
                <path
                  d={path}
                  stroke={active ? "var(--canvas-connection-active)" : "var(--canvas-connection-muted)"}
                  strokeWidth={active ? 2 : 1.5}
                  opacity={active ? 0.85 : !exporting && (activeNodeID || selectedNodeIDs.size) ? 0.12 : 0.6}
                  fill="none"
                  markerEnd={`url(#${connectionArrowID})`}
                  className="pointer-events-none"
                  vectorEffect="non-scaling-stroke"
                />
                {selected ? <CanvasConnectionFlow connectionID={connection.id} path={path} start={start} end={end} zoom={viewport.zoom} /> : null}
              </g>
            );
          })}
          {!exporting && alignmentGuides.vertical !== undefined ? <line data-canvas-alignment="vertical" x1={alignmentGuides.vertical} x2={alignmentGuides.vertical} y1={-viewport.y / viewport.zoom} y2={(canvasSize.height - viewport.y) / viewport.zoom} stroke="var(--primary)" strokeWidth={1 / viewport.zoom} strokeDasharray={`${4 / viewport.zoom},${4 / viewport.zoom}`} /> : null}
          {!exporting && alignmentGuides.horizontal !== undefined ? <line data-canvas-alignment="horizontal" y1={alignmentGuides.horizontal} y2={alignmentGuides.horizontal} x1={-viewport.x / viewport.zoom} x2={(canvasSize.width - viewport.x) / viewport.zoom} stroke="var(--primary)" strokeWidth={1 / viewport.zoom} strokeDasharray={`${4 / viewport.zoom},${4 / viewport.zoom}`} /> : null}
          {preview ? <path d={activeCanvasConnectionPath(preview.start, preview.end)} stroke="var(--canvas-connection-active)" strokeWidth="2" strokeDasharray="5,5" fill="none" /> : null}
        </svg>

        {renderedNodes.flatMap((node) => {
          const batchRoot = animateBatches && node.batch_root_id ? nodeByID.get(node.batch_root_id) : undefined;
          const view = <CanvasDOMNode
            key={node.id}
            node={node}
            batchRoot={batchRoot}
            batchImages={imageSlots.get(node.id)}
            animateBatches={animateBatches}
            onTitleSelect={renderNodeQuickActions ? selectTitle : undefined}
            showToolbar={Boolean(renderNodeQuickActions) && !pickableIDs && actionNode?.id === node.id}
            readOnly={disabledModules.includes(node.type)}
            referenceImage={node.type === "text" && !node.prompt && node.composer_content
              ? canvasInputIndex.configInputsByNodeID.get(node.id)?.find(input => input.type === "image")?.url
              : undefined}
            documentInput={node.type === "document" ? contentInputText(canvasInputIndex.configInputsByNodeID.get(node.id)) : undefined}
            scriptCompletedSteps={scriptCompletedSteps.get(node.id)}
            scriptSummary={scriptProductionSummaries.get(node.id)}
            showImageInfo={showImageInfo}
            exporting={exporting}
            imageDisplay={imageDisplay}
            selected={!exporting && selectedNodeIDs.has(node.id)}
            related={!exporting && related.nodeIDs.has(node.id)}
            focusRelated={!exporting && activeNodeID === node.id}
            showPanel={!exporting && panelNodeID === node.id}
            loading={!exporting && (loadingNodeID === node.id || node.generation_status === "loading")}
            connecting={!exporting && Boolean(connecting)}
            connectionTarget={!exporting && connectionTargetID === node.id}
            configInputSummary={configInputSummaries.get(node.id) || EMPTY_CONFIG_INPUT_SUMMARY}
            groupChildCount={groupChildCounts.get(node.id) || 0}
            groupDropTarget={dropTargetGroupID === node.id}
            {...nodeHandlers}
          />;
          const layer = batchRoot ? <AnimatePresence initial={false} key={node.id}>{view}</AnimatePresence> : view;
          if (!animateBatches || node.type === "image" || node.batch_expanded || !node.batch_child_ids?.length) return layer;
          // Keep only the presence boundaries while folded. Viewport changes and primary swaps skip the transition.
          return [layer, ...node.batch_child_ids.map(id => <AnimatePresence initial={false} key={id} />)];
        })}

        {!exporting && selectionBox ? (
          <div className="pointer-events-none absolute border border-primary bg-muted" style={selectionBoxStyle(selectionBox)} />
        ) : null}
      </div>
      {pickableIDs && !exporting && renderedNodes.map(node => {
        const available = pickableIDs.has(node.id);
        const target = node.id === panelNodeID;
        const picked = pickedSources?.has(node.id);
        return <button key={node.id} type="button" data-pick-reference={node.id}
          aria-label={`${target ? "引用目标" : picked ? "已引用" : "引用"} ${node.title || nodeMeta[node.type].label}`}
          aria-disabled={!available}
          className={cn("absolute grid place-items-center overflow-hidden rounded-xl", node.type === "group" ? "z-10" : "z-20",
            available ? "cursor-pointer hover:ring-2 hover:ring-primary focus-visible:ring-2" : "cursor-not-allowed bg-background/60")}
          style={{ left: node.x * viewport.zoom + viewport.x, top: node.y * viewport.zoom + viewport.y,
            width: node.width * viewport.zoom, height: node.height * viewport.zoom }}
          onClick={event => {
            event.stopPropagation();
            if (available && !spacePressedRef.current) onConnect(node.id, panelNodeID);
          }}>
          {(target || picked) && <Badge className="absolute top-2 right-2" variant="secondary">{target ? "引用目标" : "已引用"}</Badge>}
        </button>;
      })}
      {!pickableIDs && actionNode && renderedNodeIDs.has(actionNode.id) && renderNodeQuickActions ? <CanvasNodeToolbar key={actionNode.id} node={actionNode} viewport={viewport} expanded={editorOpen} editor={
        spec?.editor ? <CanvasNodeEditor
          subtitle={actionNode.document_format && contentFormats[actionNode.document_format]}
          preview={actionNode.type === "document" ? <CanvasDocumentPreview expanded format={actionNode.document_format} source={actionNode.document_source} input={contentInputText(canvasInputIndex.configInputsByNodeID.get(actionNode.id))} /> : null}
          headerActions={renderNodeEditorActions?.(actionNode)} open={editorOpen} title={actionNode.title || nodeMeta[actionNode.type].label} onClose={() => onNodePanelToggle(actionNode.id)}>
          {renderNodePanel(actionNode)}
        </CanvasNodeEditor> : null
      }>
        {renderNodeQuickActions(actionNode)}
      </CanvasNodeToolbar> : null}
    </div>
  );
}

type ResizeCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

const CanvasDOMNode = memo(function CanvasDOMNode(props: NodeViewProps & {
  batchRoot?: CanvasNode;
  batchImages?: CanvasNode[];
  animateBatches: boolean;
  showImageInfo: boolean;
  related: boolean;
  focusRelated: boolean;
  showPanel: boolean;
  loading: boolean;
  connecting: boolean;
  connectionTarget: boolean;
  groupChildCount: number;
  groupDropTarget: boolean;
  showToolbar: boolean;
  onTitleSelect?: (event: ReactMouseEvent, nodeID: string) => void;
  onSelectCapture: (event: ReactPointerEvent, nodeID: string) => void;
  onResize: (event: ReactPointerEvent<HTMLDivElement>, node: CanvasNode, corner: ResizeCorner) => void;
  onConnect: (event: ReactPointerEvent, nodeID: string, handleType: HandleType) => void;
  onTitleChange: (nodeID: string, title: string) => void;
  onToggleBatch: (nodeID: string) => void;
  onSetBatchPrimary: (nodeID: string) => void;
  onDownloadImage: (nodeID: string) => void;
  onCopyBatchImage: (nodeID: string) => void;
  onContextMenu: (event: ReactMouseEvent, nodeID: string) => void;
  onHoverStart: (nodeID: string) => void;
  onHoverEnd: (nodeID: string) => void;
}) {
  const { node, showImageInfo, exporting, selected, related, focusRelated, showPanel, loading, connecting, connectionTarget, groupChildCount, groupDropTarget, onPointerDown, onSelectCapture, onResize, onConnect, onTitleChange, onActivate, onFocusNode, onToggleBatch, onSetBatchPrimary, onContextMenu, onHoverStart, onHoverEnd, readOnly } = props;
  const [hovered, setHovered] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(node.title || "");
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const titleActivationTimerRef = useRef<number | null>(null);
  const active = selected || connectionTarget || focusRelated;
  const batchCount = node.batch_child_ids?.length || 0;
  const isBatchRoot = (node.type === "image" || node.type === "panorama" || node.type === "text") && batchCount > 1;
  const isBatchChild = node.type !== "image" && Boolean(node.batch_root_id);
  const isGroup = node.type === "group";
  const showGeneration = loading && node.type !== "config" && (!isBatchRoot || !node.url);
  const showImagePreview = showGeneration && node.type === "image" && Boolean(node.url);

  useEffect(() => {
    if (!editingTitle) setTitleDraft(node.title || "");
  }, [editingTitle, node.title]);

  const cancelTitleActivation = useCallback(() => {
    if (titleActivationTimerRef.current !== null) window.clearTimeout(titleActivationTimerRef.current);
    titleActivationTimerRef.current = null;
    window.removeEventListener("pointerdown", cancelTitleActivation, true);
    window.removeEventListener("keydown", cancelTitleActivation, true);
  }, []);

  useEffect(() => cancelTitleActivation, [cancelTitleActivation]);

  const finishTitleEditing = useCallback(() => {
    const title = titleDraft.trim() || nodeMeta[node.type].label;
    setTitleDraft(title);
    setEditingTitle(false);
    if (title !== node.title) onTitleChange(node.id, title);
  }, [node.id, node.title, node.type, onTitleChange, titleDraft]);

  useEffect(() => {
    if (!editingTitle) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [editingTitle]);

  useEffect(() => {
    if (!editingTitle) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && titleInputRef.current?.contains(target)) return;
      finishTitleEditing();
    };
    window.addEventListener("pointerdown", handleOutsidePointerDown, true);
    return () => window.removeEventListener("pointerdown", handleOutsidePointerDown, true);
  }, [editingTitle, finishTitleEditing]);

  const mediaNode = canUploadCanvasMedia(node) || node.type === "director" || node.type === "script";
  const compactToolbar = (canUploadCanvasMedia(node) && !node.url) || (node.type === "text" && !node.prompt);
  const NodeSurface = isGroup ? CanvasGroupNode : "div";

  const present = useIsPresent();
  const { batchRoot } = props;
  const Frame = batchRoot ? motion.div : "div";
  const folded = batchRoot && {
    x: batchRoot.x - node.x + (batchRoot.width - node.width) / 2 + 16,
    y: batchRoot.y - node.y + (batchRoot.height - node.height) / 2 + 6,
    scale: 0.88,
    rotate: 4,
    opacity: 0,
  };

  return (
    <Frame
      {...(folded && {
        initial: folded,
        animate: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
        exit: folded,
        transition: { duration: 0.28, ease: [0.22, 0.75, 0.2, 1] as const },
      })}
      inert={!present}
      data-canvas-node={present || undefined}
      data-node-id={present ? node.id : undefined}
      data-canvas-node-type={node.type}
      aria-selected={selected || undefined}
      className="group absolute overflow-visible"
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
        zIndex: isGroup ? 5 : selected || showPanel ? 50 : 10,
      }}
      onMouseEnter={() => { setHovered(true); onHoverStart(node.id); }}
      onMouseLeave={() => { setHovered(false); onHoverEnd(node.id); }}
      onPointerDownCapture={(event) => {
        // Keep the title under the pointer until a double click can start renaming.
        if (props.onTitleSelect && event.target instanceof Element && event.target.closest("[data-canvas-node-title]")) return;
        onSelectCapture(event, node.id);
      }}
      onContextMenu={(event) => onContextMenu(event, node.id)}
    >
      {isBatchRoot && !node.batch_expanded && !exporting ? (
        <div aria-hidden="true" data-canvas-batch-stack className="pointer-events-none absolute inset-0 -z-10 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
          {batchCount > 2 ? <Card className="absolute inset-0 translate-x-[4%] translate-y-[1%] rotate-1 p-0 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out group-hover:translate-x-[10%] group-hover:translate-y-[2%] group-hover:rotate-4" /> : null}
          <Card className="absolute inset-0 translate-x-[2%] translate-y-[0.5%] rotate-[0.5deg] p-0 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out group-hover:translate-x-[5%] group-hover:translate-y-[1%] group-hover:rotate-2" />
        </div>
      ) : null}
      <div
        data-canvas-no-pan
        data-canvas-node-title
        hidden={props.showToolbar && !compactToolbar && node.type !== "config"}
        className={cn("absolute -top-9 inset-x-0 z-30 flex h-7 min-w-0 items-center justify-start gap-2", props.showToolbar && compactToolbar && "max-w-[32%]")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {editingTitle ? (
          <Input
            ref={titleInputRef}
            value={titleDraft}
            maxLength={64}
            aria-label="节点名称"
            className="min-w-0 flex-1 px-2"
            onChange={(event) => setTitleDraft(event.target.value)}
            onBlur={finishTitleEditing}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key === "Enter") finishTitleEditing();
              if (event.key === "Escape") {
                setTitleDraft(node.title || "");
                setEditingTitle(false);
              }
            }}
          />
        ) : (
          <TooltipButton
            type="button"
            size="sm"
            tooltip="双击修改节点名称"
            aria-label={`${node.title || nodeMeta[node.type].label}，双击修改节点名称`}
            className="flex min-w-0 max-w-full items-center overflow-hidden text-left transition"
            onClick={(event) => {
              event.stopPropagation();
              cancelTitleActivation();
              if (event.detail > 1) return;
              window.addEventListener("pointerdown", cancelTitleActivation, true);
              window.addEventListener("keydown", cancelTitleActivation, true);
              titleActivationTimerRef.current = window.setTimeout(() => {
                cancelTitleActivation();
                props.onTitleSelect?.(event, node.id);
                onActivate(node.id);
              }, 220);
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              cancelTitleActivation();
              setEditingTitle(true);
            }}
          >
            <CanvasNodeTypeBadge node={node} />
            <OverflowMarqueeText text={node.title || nodeMeta[node.type].label} />
          </TooltipButton>
        )}
        {isGroup ? <Badge variant="secondary" className="shrink-0 tabular-nums">{groupChildCount} 个节点</Badge> : null}
      </div>
      <NodeSurface
        className={cn("relative size-full overflow-hidden transition-[border-color,box-shadow,transform]", !isGroup && "rounded-xl border-2", !isGroup && (mediaNode && node.url ? "bg-transparent" : "bg-card"), groupDropTarget
    ? "border-primary ring-2 ring-primary/40" : active
    ? "border-primary ring-1 ring-primary/35" : related
    ? "border-[var(--canvas-connection-muted)] shadow-[0_0_0_1px_var(--canvas-connection-shadow)]" : mediaNode && node.url ? "border-transparent" : "border-border")}
        onPointerDown={(event) => onPointerDown(event, node.id)}
        onDoubleClick={(event) => {
          event.stopPropagation();
          onFocusNode(node.id);
        }}
      >
        {!isGroup && (!showGeneration || showImagePreview) && <CanvasNodeView {...props} />}

        {showImageInfo && !showImagePreview && node.type === "image" && node.url ? <div data-canvas-image-info className="pointer-events-none absolute bottom-2 right-2 z-20 flex max-w-[calc(100%-16px)] items-center justify-end gap-1.5 text-[10px] leading-none text-white drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]"><span className="shrink-0 tabular-nums">{node.natural_width && node.natural_height ? `${node.natural_width} × ${node.natural_height}` : `${Math.round(node.width)} × ${Math.round(node.height)}`}</span>{formatImageBytes(node.bytes) ? <span className="shrink-0 tabular-nums">{formatImageBytes(node.bytes)}</span> : null}</div> : null}
        {showGeneration ? <CanvasGenerationLoading node={node} preview={showImagePreview} /> : null}
      </NodeSurface>
      {node.type === "image" && isBatchRoot && <>
        <AnimatePresence initial={false}>
          {/* Animate positions, not output IDs. Swapping the cover must not start an exit. */}
          {props.batchImages?.map((image, slot) => <CanvasBatchImage key={slot} image={image} owner={node} animate={props.animateBatches}
            onDrag={onPointerDown} onPreview={props.onViewImage} onPrimary={onSetBatchPrimary}
            onDownload={props.onDownloadImage} onCopy={props.onCopyBatchImage} readOnly={readOnly || exporting}>
            {image.generation_status === "loading" && !image.url
              ? <CanvasGenerationLoading node={image} preview={false} />
              : <CanvasNodeView {...props} node={image} />}
          </CanvasBatchImage>)}
        </AnimatePresence>
        {node.url && !readOnly && !exporting && <Button type="button" variant="secondary" size="sm" data-canvas-no-pan
          className="absolute left-3 top-3 z-40 sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          onClick={event => { event.stopPropagation(); props.onDownloadImage(node.id); }}><DownloadSimpleIcon />下载</Button>}
      </>}
      {!readOnly && isBatchRoot && !exporting ? (
        <Button
          variant="secondary"
          data-canvas-no-pan
          type="button"
          aria-label={(node.batch_expanded ? "收起" : "展开") + (node.type === "text" ? "文本版本" : "图片组")}
          aria-expanded={Boolean(node.batch_expanded)}
          size={node.type === "text" ? "sm" : "default"}
          className={cn("absolute z-40 tabular-nums", node.type === "text" ? "top-1.5 right-20" : "top-3 right-3")}
          onClick={(event) => { event.stopPropagation(); onToggleBatch(node.id); }}
        >
          {node.type === "text" ? batchCount + " 版" : <><Images /><span>{batchCount} 张</span></>}
          <ChevronRight className={cn("size-3.5 motion-safe:transition-transform", node.batch_expanded && "rotate-90")} />
        </Button>
      ) : null}
      {!readOnly && isBatchChild && !isBatchRoot && (node.type === "text" ? node.prompt && node.generation_status === "success" : node.url) && !exporting ? (
        <Button
          variant="secondary"
          data-canvas-no-pan
          type="button"
          size="sm"
          className={cn("absolute z-40", node.type === "text" ? "top-1.5 right-20" : "top-3 right-3 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100")}
          onClick={(event) => { event.stopPropagation(); onSetBatchPrimary(node.id); }}
        >
          <Star />{node.type === "text" ? "设为主版本" : "设为主图"}
        </Button>
      ) : null}
      {!isGroup && !readOnly ? <ConnectionHandle side="left" visible={hovered || selected || connecting} onPointerDown={(event) => onConnect(event, node.id, "target")} /> : null}
      <ConnectionHandle side="right" visible={node.type !== "config" && (hovered || selected || connecting)} onPointerDown={(event) => onConnect(event, node.id, "source")} />
      {(["top-left", "top-right", "bottom-left", "bottom-right"] as ResizeCorner[]).map((corner) => <ResizeHandle key={corner} corner={corner} visible={selected || hovered} onPointerDown={(event) => onResize(event, node, corner)} />)}
    </Frame>
  );
});

function CanvasBatchImage({ image, owner, animate, readOnly, children, onDrag, onPreview, onPrimary, onDownload, onCopy }: {
  image: CanvasNode;
  owner: CanvasNode;
  animate: boolean;
  readOnly: boolean;
  children: ReactNode;
  onDrag: NodeViewProps["onPointerDown"];
  onPreview: (id: string) => void;
  onPrimary: (id: string) => void;
  onDownload: (id: string) => void;
  onCopy: (id: string) => void;
}) {
  const present = useIsPresent();
  const left = image.x - owner.x, top = image.y - owner.y;
  const folded = { x: -left + 12, y: -top + 4, rotate: 4, scale: 0.9, opacity: 0 };
  const Frame = animate ? motion.div : "div";
  return <Frame data-canvas-batch-image={image.id} inert={!present}
    {...(animate && { initial: folded, exit: folded, animate: { x: 0, y: 0, rotate: 0, scale: 1, opacity: 1 },
      transition: { duration: 0.28, ease: [0.22, 0.75, 0.2, 1] as const } })}
    className="absolute z-20 size-full overflow-hidden rounded-xl bg-card @container"
    style={{ left, top }} onPointerDown={event => onDrag(event, owner.id)}
    onDoubleClick={event => {
      event.stopPropagation();
      if (image.url && !(event.target as Element).closest("button")) onPreview(image.id);
    }}>
    {children}
    {image.url && image.generation_status !== "loading" && !readOnly && <div data-canvas-no-pan
      className="absolute inset-x-2 top-3 flex justify-center gap-1 transition-opacity sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:focus-within:opacity-100">
      {[
        { label: "下载", icon: DownloadSimpleIcon, action: onDownload },
        { label: "创建副本", icon: CopyIcon, action: onCopy },
        { label: "设为主图", icon: Star, action: onPrimary },
      ].map(({ label, icon: Icon, action }) => <TooltipButton key={label} type="button" variant="secondary" size="sm"
        tooltip={label} className="min-w-0 flex-1 px-1" onClick={() => action(image.id)}>
        <Icon /><span className="hidden truncate @[190px]:inline">{label}</span>
      </TooltipButton>)}
    </div>}
  </Frame>;
}

function CanvasGenerationLoading({ node, preview }: { node: CanvasNode; preview: boolean }) {
  const now = useNow();
  const fallbackStartedAt = useRef(Date.now());
  const startedAt = node.generation_started_at || fallbackStartedAt.current;
  const progress = normalizeGenerationProgress(node.generation_progress);
  const showProgress = progress !== undefined && (node.type === "video" || progress > 0);
  const timing = [formatGenerationElapsed(now - startedAt), showProgress && `${progress}%`].filter(Boolean).join(node.width < 104 ? " " : " · ");
  const { icon: Icon, label } = nodeMeta[node.type];
  const compact = node.height < 132 || node.width < 144;

  if (preview) {
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-2 z-30 flex justify-center">
        <Badge variant="secondary" className="h-auto max-w-full flex-wrap gap-y-0 text-center whitespace-normal tabular-nums">
          <span role="status">生成中</span>
          <span>{timing}</span>
        </Badge>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center overflow-hidden rounded-[inherit] bg-card">
      <GenerationDots active />
      <div className={cn("relative flex w-full max-w-48 flex-col items-center px-3", compact ? "gap-1" : "gap-2")}>
        {compact ? null : <Icon className="size-8" aria-hidden="true" />}
        <span role="status" className="text-center text-sm font-medium">{compact ? "生成中" : `正在生成${label}`}</span>
        <span className="text-center text-xs tabular-nums text-muted-foreground">{timing}</span>
        {showProgress ? <Progress value={progress} aria-label="当前创作进度" /> : null}
      </div>
    </div>
  );
}

function CanvasNodeTypeBadge({ node }: { node: CanvasNode }) {
  const meta = nodeMeta[node.type];
  const Icon = meta.icon;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none inline-flex shrink-0 items-center justify-center text-muted-foreground"
    >
      <Icon className="size-3.5" />
    </span>
  );
}

function ConnectionHandle({ side, visible, onPointerDown }: { side: "left" | "right"; visible: boolean; onPointerDown: (event: ReactPointerEvent) => void }) {
  return <div data-connection-handle={side === "left" ? "target" : "source"} className={cn("absolute z-30 flex size-12 -translate-y-1/2 cursor-crosshair items-center transition-opacity duration-150", side === "left" ? "justify-end" : "justify-start", visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0")} style={{ top: "50%", left: side === "left" ? -42 : undefined, right: side === "right" ? -42 : undefined }} onPointerDown={onPointerDown}><div className="size-3 rounded-full border-2 border-[var(--canvas-connection-muted)] bg-card transition-transform hover:scale-125" /></div>;
}

function ResizeHandle({ corner, visible, onPointerDown }: { corner: ResizeCorner; visible: boolean; onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void }) {
  const position = { "top-left": "-top-[14px] -left-[14px] cursor-nwse-resize", "top-right": "-top-[14px] -right-[14px] cursor-nesw-resize", "bottom-left": "-bottom-[14px] -left-[14px] cursor-nesw-resize", "bottom-right": "-right-[14px] -bottom-[14px] cursor-nwse-resize" }[corner];
  return <div data-resize-handle={corner} className={cn("absolute z-40 flex size-7 touch-none items-center justify-center transition-opacity", position, visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0")} onPointerDown={onPointerDown}><span className="size-2.5 rounded-full border-2 border-primary bg-card shadow-sm" /></div>;
}

function connectionPreview(origin: ConnectionOrigin | null, targetID: string, mouse: Point, nodeByID: Map<string, CanvasNode>) {
  if (!origin) return null;
  const node = nodeByID.get(origin.nodeID);
  if (!node) return null;
  const target = targetID ? nodeByID.get(targetID) : null;
  if (origin.handleType === "source") return { start: { x: node.x + node.width, y: node.y + node.height / 2 }, end: target ? { x: target.x, y: target.y + target.height / 2 } : mouse };
  return { start: target ? { x: target.x + target.width, y: target.y + target.height / 2 } : mouse, end: { x: node.x, y: node.y + node.height / 2 } };
}

function selectionBoxStyle(box: SelectionBox) {
  const left = Math.min(box.start.x, box.current.x);
  const top = Math.min(box.start.y, box.current.y);
  return { left, top, width: Math.abs(box.current.x - box.start.x), height: Math.abs(box.current.y - box.start.y) };
}
