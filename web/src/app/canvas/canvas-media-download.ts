import type { CanvasNode } from "@/services/api/canvas";
import { fetchAuthenticatedImageBlob } from "@/lib/authenticated-image";
import { resolveStorageObjectURL } from "@/services/api/storage";
import { createZip, MAX_ZIP_BYTES, MAX_ZIP_ENTRIES } from "@/lib/zip";
import { canvasBatchShowsChild, expandCanvasBatchNodeIDs } from "./canvas-batches";
import { expandCanvasGroupNodeIDs } from "./canvas-groups";

export async function downloadCanvasNodeMedia(node: CanvasNode) {
  if (node.type === "document" ? !node.document_source : node.type === "text" ? !node.prompt?.trim() : !node.url) return;
  const file = await canvasNodeFile(node);
  saveCanvasFile(file.data, file.name);
}

export function downloadCanvasScript(node: CanvasNode) {
  const file = canvasScriptFile(node);
  saveCanvasFile(file.data, file.name);
}

export async function downloadCanvasDeliverables(ids: readonly string[], nodes: readonly CanvasNode[], archiveName = "本轮成品.zip", forceArchive = false) {
  const byID = new Map(nodes.map(node => [node.id, node]));
  const selected = [...new Set(ids)].map(id => {
    const node = byID.get(id);
    if (!node || !canDownloadCanvasNode(node)) {
      throw new Error("部分成品已移除或尚未就绪，请核对画布");
    }
    return node;
  });
  if (selected.length > MAX_ZIP_ENTRIES) throw new Error("所选文件数量超过压缩包限制，请分批下载");
  const files = [];
  let bytes = 0;
  for (const node of selected) {
    const file = node.type === "script" ? canvasScriptFile(node) : await canvasNodeFile(node);
    bytes += file.data.size;
    if (selected.length > 1 && bytes > MAX_ZIP_BYTES) throw new Error("所选媒体超过 1 GiB，请分批下载");
    files.push(file);
  }
  if (files.length === 1 && !forceArchive) {
    saveCanvasFile(files[0].data, files[0].name);
  } else if (files.length > 0) {
    const archive = await createZip(files.map((file, index) => ({ ...file, name: `${index + 1}-${file.name}` })));
    saveCanvasFile(archive, archiveName);
  }
}

export function canDownloadCanvasNode(node: CanvasNode) {
  if (["loading", "error", "cancelled"].includes(node.generation_status || "")) return false;
  if (node.type === "document") return Boolean(node.document_source);
  if (node.type === "script") return Boolean(node.script_project?.shots.length);
  if (node.type === "text") return Boolean(node.prompt?.trim());
  return ["image", "panorama", "video", "audio"].includes(node.type) && Boolean(node.url) && (!node.task_id || node.generation_status === "success");
}

export function canvasGroupDeliverableIDs(groupID: string, nodes: readonly CanvasNode[]) {
  if (!nodes.some(node => node.id === groupID && node.type === "group")) return [];
  return canvasSelectionDeliverableIDs(new Set([groupID]), nodes);
}

export function canvasSelectionDeliverableIDs(ids: ReadonlySet<string>, nodes: readonly CanvasNode[]) {
  const memberIDs = expandCanvasBatchNodeIDs(expandCanvasGroupNodeIDs(ids, nodes), nodes);
  const byID = new Map(nodes.map(node => [node.id, node]));
  return nodes.filter(node => {
    if (!memberIDs.has(node.id) || !canDownloadCanvasNode(node)) return false;
    const root = node.batch_root_id && byID.get(node.batch_root_id);
    return !root || !memberIDs.has(root.id) || !canvasBatchShowsChild(root, node);
  }).map(node => node.id);
}

export async function downloadCanvasGroup(groupID: string, nodes: readonly CanvasNode[]) {
  const group = nodes.find((node) => node.id === groupID && node.type === "group");
  const ids = canvasGroupDeliverableIDs(groupID, nodes);
  if (!ids.length) throw new Error("组内暂无可下载的成品");
  const title = (group?.title || "画布分组").replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 80) || "画布分组";
  await downloadCanvasDeliverables(ids, nodes, `${title}.zip`, true);
}

async function canvasNodeFile(node: CanvasNode) {
  if (node.type === "document" && node.document_format) {
    const extension = node.document_format === "markdown" ? "md" : node.document_format;
    return { name: canvasFileName(node, extension), data: new Blob([node.document_source || ""], { type: "text/plain;charset=utf-8" }) };
  }
  if (node.type === "text") return { name: canvasFileName(node, "txt"), data: new Blob([node.prompt || ""], { type: "text/plain;charset=utf-8" }) };
  const url = await resolveStorageObjectURL(node.storage_key, node.url || "");
  const data = await fetchAuthenticatedImageBlob(url);
  const subtype = data.type.split(";", 1)[0].trim().split("/")[1];
  const extension = ({ jpeg: "jpg", "svg+xml": "svg", "x-wav": "wav", mpeg: node.type === "audio" ? "mp3" : "mpeg", quicktime: "mov" } as Record<string, string>)[subtype]
    || (/^[a-z0-9]{2,10}$/i.test(subtype) && subtype !== "octet-stream" ? subtype : "")
    || node.generation_output_format || (node.type === "video" ? "mp4" : node.type === "audio" ? "mp3" : "png");
  return { name: canvasFileName(node, extension), data };
}

function canvasScriptFile(node: CanvasNode) {
  return { name: canvasFileName(node, "json"), data: new Blob([JSON.stringify({ title: node.title, story: node.prompt, ...node.script_project }, null, 2)], { type: "application/json;charset=utf-8" }) };
}

function canvasFileName(node: CanvasNode, extension: string) {
  const safe = Array.from(node.title || node.type, char => char.charCodeAt(0) < 32 ? "-" : char).join("");
  const title = Array.from(safe.replace(/[\\/:*?"<>|]/g, "-").trim().replace(/^\.+|[. ]+$/g, "")).slice(0, 96).join("") || node.type;
  const stem = title.replace(/\.[a-z0-9]{2,5}$/i, "");
  return `${stem}.${extension}`;
}

function saveCanvasFile(blob: Blob, fileName: string) {
  const objectURL = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectURL;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectURL), 1000);
}
