import { canvasDocumentValuesEqual } from "./canvas-document-equality";
import { canvasGenerationRecoveryTaskID, canvasURLIsStaleBlob } from "./canvas-generation-context";
import type { CanvasDocument, CanvasNode } from "@/services/api/canvas";

export type CanvasHistorySnapshot = Pick<CanvasDocument, "id" | "title" | "background" | "show_image_info" | "nodes" | "connections">;

export type CanvasGenerationResult = { id: string; node: CanvasNode; generatedAt: number };

function collectGenerationResults(projectID: string, items: readonly CanvasNode[], results: Map<string, CanvasGenerationResult>) {
  for (const node of items) {
    if (node.generation_status !== "success" || node.batch_child_ids?.length) continue;
    const taskID = canvasGenerationRecoveryTaskID(node);
    if (!taskID) continue;
    if (node.type === "text") {
      if (!node.prompt?.trim()) continue;
    } else if (!node.url || canvasURLIsStaleBlob(node.url) || !["image", "video", "audio", "panorama"].includes(node.type)) continue;

    // A task may have several outputs. Copies and repeated undo snapshots share the same output.
    const key = JSON.stringify([taskID, node.storage_key || node.url]);
    if (results.has(key)) continue;
    const generatedAt = node.generation_started_at || Date.parse(node.created_at || "") || 0;
    results.set(key, { id: JSON.stringify([projectID, taskID, node.id]), node, generatedAt });
  }
}

export function canvasGenerationHistoryIndex(projectID: string, snapshots: readonly CanvasHistorySnapshot[]) {
  const results = new Map<string, CanvasGenerationResult>();
  for (const snapshot of snapshots) {
    if (snapshot.id === projectID) collectGenerationResults(projectID, snapshot.nodes, results);
  }
  return results;
}

export function canvasGenerationResults(projectID: string, nodes: readonly CanvasNode[], history: ReadonlyMap<string, CanvasGenerationResult>) {
  const results = new Map(history);
  collectGenerationResults(projectID, nodes, results);
  return [...results.values()].sort((a, b) => b.generatedAt - a.generatedAt);
}

export function createCanvasHistorySnapshot(document: CanvasHistorySnapshot): CanvasHistorySnapshot {
  const snapshot = {
    id: document.id,
    title: document.title,
    background: document.background,
    show_image_info: document.show_image_info,
    nodes: document.nodes,
    connections: document.connections,
  };
  return JSON.parse(JSON.stringify(snapshot)) as CanvasHistorySnapshot;
}

export function sameCanvasHistory(left: CanvasHistorySnapshot, right: CanvasHistorySnapshot) {
  return left.title === right.title
    && left.background === right.background
    && left.show_image_info === right.show_image_info
    && canvasDocumentValuesEqual(left.nodes, right.nodes)
    && canvasDocumentValuesEqual(left.connections, right.connections);
}

export function restoreCanvasHistoryDocument(current: CanvasDocument, snapshot: CanvasHistorySnapshot): CanvasDocument {
  // Canvas undo restores only fields compared by sameCanvasHistory.
  const restored = {
    ...current,
    id: current.id || snapshot.id,
    title: snapshot.title,
    background: snapshot.background,
    show_image_info: snapshot.show_image_info,
    nodes: snapshot.nodes,
    connections: snapshot.connections,
  };
  if (restored.show_image_info === undefined) delete restored.show_image_info;
  return restored;
}

export function appendCanvasHistorySnapshot(
  history: readonly CanvasHistorySnapshot[],
  snapshot: CanvasHistorySnapshot,
  maximum = 50,
) {
  const limit = Math.max(2, maximum);
  if (!history.length) return [snapshot];
  if (sameCanvasHistory(history.at(-1)!, snapshot)) return history.slice(-limit);
  return [...history.slice(-(limit - 1)), snapshot];
}

export function commitCanvasGenerationHistory(
  baseHistory: readonly CanvasHistorySnapshot[],
  snapshot: CanvasHistorySnapshot,
  maximum = 50,
) {
  return appendCanvasHistorySnapshot(baseHistory, snapshot, maximum);
}

// History snapshots retain file references only while their browser lease lives.
export function canvasHistoryStorageReferences(...histories: readonly (readonly CanvasHistorySnapshot[])[]) {
  const ids = new Set<string>();
  const urls = new Set<string>();
  const scanned = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value === "string") {
      // Consecutive undo snapshots often contain the same media and prompts.
      if (!/[:/\\]/.test(value) || scanned.has(value)) return;
      scanned.add(value);
      for (const match of value.matchAll(/\/api\/files\/([a-zA-Z0-9._~%-]+)\/content(?:[?#\s"'<>)]|$)/g)) {
        try { ids.add(decodeURIComponent(match[1])); } catch { /* Ignore malformed encoded IDs. */ }
      }
      for (const match of value.matchAll(/(?:^|[\s"'(:,])server:([a-zA-Z0-9._~-]+)(?:[\s"',})]|$)/g)) ids.add(match[1]);
      try {
        const parsed = new URL(value, "https://canvas.local");
        const match = /^\/api\/files\/([^/]+)\/content$/.exec(parsed.pathname);
        if (match) ids.add(decodeURIComponent(match[1]));
      } catch { /* Invalid URLs cannot reference a stored file. */ }
      for (const match of value.matchAll(/https?:\/\/[^\s"'<>\\]+/g)) {
        for (let candidate = match[0]; candidate; candidate = candidate.slice(0, -1)) {
          urls.add(candidate);
          if (!/[),.;\]}]$/.test(candidate)) break;
        }
      }
    } else if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (!key.startsWith("retained_storage_object")) visit(item);
      }
    }
  };
  // A pending generation can share snapshots with the undo stack.
  new Set(histories.flat()).forEach(visit);
  return {
    retained_storage_object_ids: [...ids].sort(),
    retained_storage_object_urls: [...urls].sort(),
  };
}

export function canvasHistoryLeaseExpired(document: CanvasDocument, now = Date.now()) {
  if (!document.retained_storage_objects_until) return false;
  const expiry = Date.parse(document.retained_storage_objects_until);
  return !Number.isFinite(expiry) || expiry <= now;
}
