import { canvasImageBatchOwners } from "./canvas-batches";
import type { CanvasConnection, CanvasNode } from "@/services/api/canvas";
import { canvasConnectionSourceAllowed } from "./canvas-connections.ts";
import { buildCanvasInputIndex, canvasConfigInputLabels, canvasGenerationInputsFromIndex, type CanvasConfigInput } from "./canvas-config-inputs.ts";

export type CanvasResourceReference = {
  id: string;
  nodeID: string;
  kind: "image" | "video" | "audio" | "text";
  label: string;
  title: string;
  previewURL?: string;
  thumbnailURL?: string;
  text?: string;
  active: boolean;
};

export function buildAllCanvasResourceReferences(nodes: readonly CanvasNode[]) {
  const counts: Record<CanvasResourceReference["kind"], number> = { image: 0, video: 0, audio: 0, text: 0 };
  return nodes.flatMap((node): CanvasResourceReference[] => {
    const kind = canvasResourceKind(node);
    if (!kind) return [];
    counts[kind] += 1;
    const label = `${{ image: "图片", video: "视频", audio: "音频", text: "文本" }[kind]}${counts[kind]}`;
    return [{
      id: node.id,
      nodeID: node.id,
      kind,
      label,
      title: node.title || label,
      previewURL: node.url,
      thumbnailURL: node.thumbnail_url,
      text: node.type === "document" ? node.document_source : kind === "text" ? node.prompt : undefined,
      active: true,
    }];
  });
}

function canvasInputReference(input: CanvasConfigInput, label: string): CanvasResourceReference {
  return {
    id: input.nodeID,
    nodeID: input.nodeID,
    kind: input.type,
    label,
    title: input.title,
    previewURL: input.url,
    text: input.text,
    active: true,
  };
}

function canvasNodeInput(node: CanvasNode): CanvasConfigInput | null {
  const url = String(node.url || "").trim();
  if ((node.type === "image" || node.type === "panorama") && url) {
    return { nodeID: node.id, type: "image", title: node.title || (node.type === "panorama" ? "全景图" : "图片"), url };
  }
  if ((node.type === "video" || node.type === "audio") && url) {
    return { nodeID: node.id, type: node.type, title: node.title || (node.type === "video" ? "视频" : "音频"), url };
  }
  if (node.type === "document" && node.document_source?.trim()) return { nodeID: node.id, type: "text", title: node.title || "内容", text: node.document_source };
  const text = String(node.prompt || "").trim();
  if ((node.type === "text" || node.type === "script") && text) {
    return { nodeID: node.id, type: "text", title: node.title || "文字", text };
  }
  return null;
}

function canvasResourceKind(node: CanvasNode): CanvasResourceReference["kind"] | null {
  return canvasNodeInput(node)?.type || null;
}

// Existing inputs keep their numbering; a newly chosen resource takes the next slot.
export function canvasNodeReferenceCandidates(nodeID: string, nodes: readonly CanvasNode[], connections: readonly CanvasConnection[]) {
  if (!nodeID) return [];
  const index = buildCanvasInputIndex(nodes, connections);
  const target = index.nodeByID.get(nodeID);
  const connected = canvasGenerationInputsFromIndex(nodeID, index).filter(input => input.nodeID !== nodeID);
  const { byID, labelFor } = canvasConfigInputLabels(connected);
  const outgoing = new Map<string, string[]>();
  const incoming = new Set<string>();
  for (const { from_node_id: from, to_node_id: to } of connections) {
    if (to === nodeID) incoming.add(from);
    const children = outgoing.get(from);
    if (children) children.push(to);
    else outgoing.set(from, [to]);
  }
  const descendants = new Set([nodeID]);
  for (const current of descendants) {
    for (const child of outgoing.get(current) || []) descendants.add(child);
  }

  const owners = canvasImageBatchOwners(nodes);
  const references = connected.map(input => canvasInputReference(input, labelFor(input)));
  for (const node of nodes) {
    if (owners.has(node.id) || byID.has(node.id) || descendants.has(node.id) || incoming.has(node.id)) continue;
    if (!canvasConnectionSourceAllowed(node.id, node.type, target)) continue;
    const input = canvasNodeInput(node);
    if (input) references.push(canvasInputReference(input, labelFor(input)));
  }
  return references;
}

// Keep the same ordering and cycle exclusions as the mention menu.
export function canvasPickableReferenceIDs(targetID: string, nodes: readonly CanvasNode[], edges: readonly CanvasConnection[]) {
  const inputs = canvasGenerationInputsFromIndex(targetID, buildCanvasInputIndex(nodes, edges));
  const used = new Set(inputs.flatMap(input => [input.nodeID, input.groupID]));
  const available = new Set(canvasNodeReferenceCandidates(targetID, nodes, edges)
    .filter(item => !used.has(item.nodeID)).map(item => item.nodeID));
  const groups = new Map<string, boolean>();
  for (const node of nodes) {
    if (!node.group_id || node.type === "image" && node.batch_root_id || !canvasNodeInput(node)) continue;
    groups.set(node.group_id, groups.get(node.group_id) !== false && available.has(node.id));
  }
  const target = nodes.find(node => node.id === targetID);
  for (const [id, allowed] of groups) {
    if (allowed && !used.has(id) && canvasConnectionSourceAllowed(id, "group", target)) available.add(id);
  }
  return available;
}
