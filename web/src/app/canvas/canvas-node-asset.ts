import { createMyAsset, fetchMyAssets, upsertMyAsset } from "@/lib/my-assets";
import type { CanvasNode } from "@/services/api/canvas";
import { canvasNodeFallbackTitle } from "./canvas-node-info";

export async function saveCanvasNodeAsset(node: CanvasNode, scope: string, projectID: string) {
  const kind = node.type === "panorama" ? "image" : node.type;
  if (kind !== "text" && kind !== "image" && kind !== "video" && kind !== "audio") throw new Error("该节点不能保存为资产");
  const content = node.prompt?.trim() || "";
  const url = node.url?.trim() || "";
  if (kind === "text" ? !content : !url) throw new Error("当前节点没有可保存的内容");
  const assets = await fetchMyAssets(scope);
  if (assets.some(asset => asset.kind === kind && (kind === "text" ? asset.content === content : asset.url === url))) return false;
  await upsertMyAsset(createMyAsset({
    kind,
    title: node.title?.trim() || canvasNodeFallbackTitle(node.type),
    ...(kind === "text" ? { content } : { url }),
    ...(kind === "image" ? { coverUrl: url } : {}),
    width: node.media_metadata?.width || node.natural_width,
    height: node.media_metadata?.height || node.natural_height,
    storageKey: node.storage_key,
    mimeType: node.mime_type,
    bytes: node.bytes,
    durationMs: node.media_metadata?.duration_ms,
    tags: [], visibility: "private", source: "无限画布",
    metadata: { projectId: projectID, nodeId: node.id, nodeType: node.type, prompt: node.prompt || "" },
  }));
  return true;
}
