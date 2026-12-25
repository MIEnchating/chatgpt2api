import type { CanvasConnection, CanvasNode } from "@/services/api/canvas";

export type CanvasConnectionHandleType = "source" | "target";
export type CanvasConnectionOrigin = { nodeID: string; handleType: CanvasConnectionHandleType };
export type CanvasPoint = { x: number; y: number };
export type CanvasConnectionDropTarget = { nodeID: string; isNearNode: boolean };

const CONNECTION_HANDLE_HIT_RADIUS = 40;
const CONNECTION_NODE_HIT_PADDING = 32;

export function canvasConnectionPath(start: CanvasPoint, end: CanvasPoint) {
  const curvature = Math.max(Math.abs(end.x - start.x) * 0.5, 50);
  return `M ${start.x} ${start.y} C ${start.x + curvature} ${start.y}, ${end.x - curvature} ${end.y}, ${end.x} ${end.y}`;
}

export function activeCanvasConnectionPath(start: CanvasPoint, end: CanvasPoint) {
  const curvature = Math.abs(end.x - start.x) * 0.5;
  return `M ${start.x} ${start.y} C ${start.x + curvature} ${start.y}, ${end.x - curvature} ${end.y}, ${end.x} ${end.y}`;
}

export function resolveCanvasConnection(
  origin: CanvasConnectionOrigin,
  otherNodeID: string,
  nodes: readonly CanvasNode[],
) {
  const first = nodes.find((node) => node.id === origin.nodeID);
  const second = nodes.find((node) => node.id === otherNodeID);
  if (!first || !second || first.id === second.id) return null;
  if (first.type === "group" || second.type === "group") {
    const [source, target] = origin.handleType === "source" ? [first, second] : [second, first];
    if (source.type !== "group" || ["group", "director", "document"].includes(target.type)) return null;
    return { sourceID: source.id, targetID: target.id };
  }
  if ((first.type === "document" || second.type === "document") && origin.handleType === "target") {
    return { sourceID: second.id, targetID: first.id };
  }
  if (second.type === "director") {
    if (first.type !== "image" && first.type !== "panorama") return null;
    return origin.handleType === "target" ? { sourceID: second.id, targetID: first.id } : { sourceID: first.id, targetID: second.id };
  }
  if (first.type === "director") {
    if (second.type !== "image" && second.type !== "panorama") return null;
    return origin.handleType === "target" ? { sourceID: second.id, targetID: first.id } : { sourceID: first.id, targetID: second.id };
  }
  if (first.type === "config" && second.type === "config") return null;
  if (second.type === "config") return { sourceID: first.id, targetID: second.id };
  if (first.type === "config" && origin.handleType === "target") return { sourceID: second.id, targetID: first.id };
  return { sourceID: first.id, targetID: second.id };
}

export function canvasInsertedAssetConnection(origin: CanvasConnectionOrigin, asset: CanvasNode, nodes: readonly CanvasNode[], edges: readonly CanvasConnection[]) {
  if (!nodes.some(node => node.id === origin.nodeID)) return null;
  const [sourceID, targetID] = origin.handleType === "target" ? [asset.id, origin.nodeID] : [origin.nodeID, asset.id];
  return canCreateCanvasConnection(sourceID, targetID, edges, [...nodes, asset]) ? { sourceID, targetID } : null;
}

export function canCreateCanvasConnection(
  sourceID: string,
  targetID: string,
  connections: readonly CanvasConnection[],
  nodes: readonly CanvasNode[] = [],
) {
  if (!sourceID || !targetID || sourceID === targetID) return false;
  const source = nodes.find((node) => node.id === sourceID);
  const target = nodes.find((node) => node.id === targetID);
  if (!canvasConnectionSourceAllowed(sourceID, source?.type, target)) return false;
  return !connections.some((connection) => connection.from_node_id === sourceID && connection.to_node_id === targetID);
}

export function canvasConnectionSourceAllowed(sourceID: string, sourceType: CanvasNode["type"] | undefined, target: CanvasNode | undefined) {
  if (!sourceID || sourceID === target?.id) return false;
  if (target?.batch_root_id === sourceID) return false;
  if (target?.type === "document" && sourceType !== "text" && sourceType !== "script" && sourceType !== "document") return false;
  if (target?.type === "group") return false;
  if (sourceType === "director" || target?.type === "director") {
    const other = sourceType === "director" ? target?.type : sourceType;
    if (other !== "image" && other !== "panorama") return false;
  }
  if (sourceType === "config" && target?.type === "config") return false;
  return true;
}

export function canvasConnectionRelations(activeNodeID: string, connections: readonly CanvasConnection[]) {
  const nodeIDs = new Set<string>();
  const connectionIDs = new Set<string>();
  if (!activeNodeID) return { nodeIDs, connectionIDs };

  nodeIDs.add(activeNodeID);
  connections.forEach((connection) => {
    if (connection.from_node_id !== activeNodeID && connection.to_node_id !== activeNodeID) return;
    connectionIDs.add(connection.id);
    nodeIDs.add(connection.from_node_id);
    nodeIDs.add(connection.to_node_id);
  });
  return { nodeIDs, connectionIDs };
}

// Reference details are revealed on focus; the overview keeps the script path.
export function canvasScriptReferenceConnectionIDs(nodes: readonly CanvasNode[], connections: readonly CanvasConnection[]) {
  const incoming = new Map<string, CanvasConnection[]>();
  const outgoing = new Map<string, Set<string>>();
  for (const edge of connections) {
    const inputs = incoming.get(edge.to_node_id) || [];
    inputs.push(edge);
    incoming.set(edge.to_node_id, inputs);
    const outputs = outgoing.get(edge.from_node_id) || new Set<string>();
    outputs.add(edge.to_node_id);
    outgoing.set(edge.from_node_id, outputs);
  }
  const details = new Set<string>();
  for (const node of nodes) {
    if (node.type !== "script" || !node.script_project) continue;
    const inputs = new Set(incoming.get(node.id)?.map(edge => edge.from_node_id));
    const outputs = outgoing.get(node.id);
    const assets = new Map(node.script_project.assets.map(asset => [asset.id, asset.image_node_id]));
    for (const shot of node.script_project.shots) {
      const references = new Set([...shot.asset_ids, ...shot.dialogue.map(line => line.asset_id)].map(id => assets.get(id)).filter(Boolean));
      for (const id of [shot.image_node_id, shot.video_node_id]) {
        if (!id || !outputs?.has(id)) continue;
        for (const edge of incoming.get(id) || []) {
          if (inputs.has(edge.from_node_id) && references.has(edge.from_node_id)) details.add(edge.id);
        }
      }
    }
  }
  return details;
}

export function findCanvasConnectionDropTarget({
  nodes,
  point,
  zoom,
  origin,
  canConnect,
}: {
  nodes: readonly CanvasNode[];
  point: CanvasPoint;
  zoom: number;
  origin: CanvasConnectionOrigin;
  canConnect: (origin: CanvasConnectionOrigin, otherNodeID: string) => boolean;
}): CanvasConnectionDropTarget {
  const scale = Math.max(zoom, 0.05);
  const radius = CONNECTION_HANDLE_HIT_RADIUS / scale;
  const padding = CONNECTION_NODE_HIT_PADDING / scale;
  let isNearNode = false;
  let bestNodeID = "";
  let bestPriority = Number.POSITIVE_INFINITY;

  [...nodes].reverse().forEach((node) => {
    const anchor = origin.handleType === "source"
      ? { x: node.x, y: node.y + node.height / 2 }
      : { x: node.x + node.width, y: node.y + node.height / 2 };
    const dx = point.x - anchor.x;
    const dy = point.y - anchor.y;
    const hitsHandle = dx * dx + dy * dy <= radius * radius;
    const hitsInside = point.x >= node.x
      && point.x <= node.x + node.width
      && point.y >= node.y
      && point.y <= node.y + node.height;
    const hitsExpanded = point.x >= node.x - padding
      && point.x <= node.x + node.width + padding
      && point.y >= node.y - padding
      && point.y <= node.y + node.height + padding;
    if (!hitsHandle && !hitsInside && !hitsExpanded) return;

    isNearNode = true;
    if (node.id === origin.nodeID || !canConnect(origin, node.id)) return;

    const priority = node.type === "group" && !hitsHandle ? 3 : hitsInside ? 0 : hitsHandle ? 1 : 2;
    if (priority < bestPriority) {
      bestNodeID = node.id;
      bestPriority = priority;
    }
  });

  return { nodeID: bestNodeID, isNearNode };
}
