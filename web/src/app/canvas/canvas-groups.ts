import { buildCanvasInputIndex } from "./canvas-config-inputs.ts";
import type { CanvasConnection, CanvasNode } from "@/services/api/canvas";

export const CANVAS_GROUP_PADDING = 24;

export function canGroupCanvasNodes(nodes: readonly CanvasNode[]) {
  return nodes.length >= 2 && nodes.every(node => node.type !== "group" && !node.group_id);
}

export function canvasNodeBounds(nodes: readonly CanvasNode[]) {
  return nodes.reduce(
    (bounds, node) => ({
      left: Math.min(bounds.left, node.x),
      top: Math.min(bounds.top, node.y),
      right: Math.max(bounds.right, node.x + node.width),
      bottom: Math.max(bounds.bottom, node.y + node.height),
    }),
    { left: Number.POSITIVE_INFINITY, top: Number.POSITIVE_INFINITY, right: Number.NEGATIVE_INFINITY, bottom: Number.NEGATIVE_INFINITY },
  );
}

export function expandCanvasGroupNodeIDs(ids: ReadonlySet<string>, nodes: readonly CanvasNode[]) {
  const expanded = new Set(ids);
  nodes.forEach((node) => {
    if (node.group_id && ids.has(node.group_id)) expanded.add(node.id);
  });
  return expanded;
}

export function findCanvasGroupDropTarget(movedIDs: ReadonlySet<string>, nodes: readonly CanvasNode[]) {
  if (nodes.some((node) => movedIDs.has(node.id) && node.type === "group")) return null;
  const movingNodes = nodes.filter((node) => movedIDs.has(node.id) && node.type !== "group");
  return findCanvasGroupDropTargetForNodes(movingNodes, nodes, movedIDs);
}

export function findCanvasGroupDropTargetForNodes(movingNodes: readonly CanvasNode[], groups: readonly CanvasNode[], movedIDs: ReadonlySet<string> = new Set()) {
  if (groups.some((group) => group.type === "group" && movedIDs.has(group.id))) return null;
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const group = groups[index];
    if (group.type !== "group" || movedIDs.has(group.id)) continue;
    if (movingNodes.some((node) => {
      const centerX = node.x + node.width / 2;
      const centerY = node.y + node.height / 2;
      return centerX >= group.x && centerX <= group.x + group.width && centerY >= group.y && centerY <= group.y + group.height;
    })) return group;
  }
  return null;
}

export function snapCanvasNodesIntoGroup(movedIDs: ReadonlySet<string>, nodes: readonly CanvasNode[], group: CanvasNode) {
  const movingNodes = nodes.filter((node) => movedIDs.has(node.id) && node.type !== "group");
  if (!movingNodes.length) return [...nodes];

  const bounds = canvasNodeBounds(movingNodes);
  const left = group.x + CANVAS_GROUP_PADDING;
  const top = group.y + CANVAS_GROUP_PADDING;
  const right = group.x + group.width - CANVAS_GROUP_PADDING;
  const bottom = group.y + group.height - CANVAS_GROUP_PADDING;
  const dx = bounds.left < left ? left - bounds.left : bounds.right > right ? right - bounds.right : 0;
  const dy = bounds.top < top ? top - bounds.top : bounds.bottom > bottom ? bottom - bounds.bottom : 0;

  return nodes.map((node) => movedIDs.has(node.id) && node.type !== "group"
    ? { ...node, x: node.x + dx, y: node.y + dy, group_id: group.id }
    : node);
}

export function findContainingCanvasGroupID(node: CanvasNode, nodes: readonly CanvasNode[]) {
  const centerX = node.x + node.width / 2;
  const centerY = node.y + node.height / 2;
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const group = nodes[index];
    if (group.type === "group" && centerX >= group.x && centerX <= group.x + group.width && centerY >= group.y && centerY <= group.y + group.height) return group.id;
  }
  return undefined;
}

export function expandCanvasRemovalNodeIDs(ids: ReadonlySet<string>, nodes: readonly CanvasNode[]) {
  const removed = new Set(ids);
  let changed = true;
  while (changed) {
    const before = removed.size;
    for (const node of nodes) {
      if (node.group_id && removed.has(node.group_id) || node.batch_root_id && removed.has(node.batch_root_id)) removed.add(node.id);
      if (node.type === "text" && (node.batch_child_ids?.length || 0) > 1 && node.batch_primary_id &&
        node.batch_child_ids?.every(id => id === node.batch_primary_id || removed.has(id))) removed.add(node.batch_primary_id);
      if (removed.has(node.id)) node.batch_child_ids?.forEach((id) => removed.add(id));
    }
    changed = before !== removed.size;
  }
  return removed;
}

export function ungroupCanvasNodes(ids: ReadonlySet<string>, nodes: readonly CanvasNode[], connections: readonly CanvasConnection[], nextConnectionID: () => string) {
  const groups = new Set(nodes.filter(node => node.type === "group" && ids.has(node.id)).map(node => node.id));
  if (!groups.size) return null;
  const selected = new Set<string>();
  const remaining = nodes.filter(node => !groups.has(node.id)).map(node => {
    if (!node.group_id || !groups.has(node.group_id)) return node;
    selected.add(node.id);
    return { ...node, group_id: undefined };
  });

  // Preserve input order and reuse any explicit edge that follows its group.
  const { configInputsByNodeID } = buildCanvasInputIndex(nodes, connections);
  const direct = new Map(connections.map(edge => [JSON.stringify([edge.from_node_id, edge.to_node_id]), edge]));
  const seen = new Set<string>();
  const edges: CanvasConnection[] = [];
  for (const edge of connections) {
    if (groups.has(edge.to_node_id)) continue;
    const sources = groups.has(edge.from_node_id)
      ? (configInputsByNodeID.get(edge.to_node_id) || []).filter(input => input.groupID === edge.from_node_id).map(input => input.nodeID)
      : [edge.from_node_id];
    for (const source of sources) {
      const key = JSON.stringify([source, edge.to_node_id]);
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(direct.get(key) ?? { id: nextConnectionID(), from_node_id: source, to_node_id: edge.to_node_id });
    }
  }
  return { nodes: remaining, connections: edges, selected };
}
