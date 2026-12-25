import type { CanvasConnection, CanvasNode } from "@/services/api/canvas";
import { canvasSnapshotInputIndex } from "../canvas-config-inputs.ts";
import type { CanvasAssistantReference } from "./canvas-agent-types";
import type { CanvasResourceReference } from "@/app/canvas/canvas-resources";

export function pendingCanvasAgentReferences(references: readonly CanvasResourceReference[], selectedNodeIDs: readonly string[], clickedNodeID: string | null, composerReferenceNodeIDs: readonly string[], removedReferenceNodeIDs: ReadonlySet<string>) {
  if (clickedNodeID) {
    const clicked = references.find((reference) => reference.nodeID === clickedNodeID);
    return clicked && !composerReferenceNodeIDs.includes(clickedNodeID) ? [clicked] : [];
  }
  if (selectedNodeIDs.length !== 1) return [];
  const selectedNodeID = selectedNodeIDs[0];
  if (composerReferenceNodeIDs.includes(selectedNodeID) || removedReferenceNodeIDs.has(selectedNodeID)) return [];
  return references.filter((reference) => reference.nodeID === selectedNodeID);
}

export function describeCanvasAgentReference(reference: CanvasAssistantReference) {
  return reference.source === "attachment"
    ? `${reference.label || reference.title} → 附件 ${reference.id}（消息附件，尚未添加到画布，不是节点；生成图片或视频时通过 attachmentIds 引用）${reference.type === "text" ? "；正文按 ID 用 get_reference 读取" : ""}`
    : `${reference.label || reference.title} → 节点 ${reference.id}（${reference.title}）`;
}

export function canvasAgentAttachmentURLs(references: readonly CanvasAssistantReference[], type: CanvasAssistantReference["type"]) {
  return [...new Set(references.filter((item) => item.source === "attachment" && item.type === type).map((item) => item.url || "").filter(Boolean))];
}

export function canvasAgentUpstreamReferences(nodes: readonly CanvasNode[], connections: readonly CanvasConnection[], roots: readonly string[], explicit: readonly string[], excluded: ReadonlySet<string>, references: ReadonlyMap<string, CanvasResourceReference>) {
  if (!roots.length) return [];
  const { configInputsByNodeID } = canvasSnapshotInputIndex(nodes, connections);
  const seen = new Set([...explicit, ...excluded, ...roots]);
  const upstream: CanvasResourceReference[] = [];
  for (const id of roots) {
    for (const input of configInputsByNodeID.get(id) || []) {
      const resource = references.get(input.nodeID);
      if (!resource || seen.has(input.nodeID)) continue;
      seen.add(input.nodeID);
      upstream.push(resource);
    }
  }
  return upstream;
}
