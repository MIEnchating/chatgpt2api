import { detachScriptNodes } from "./canvas-script.ts";
import { canvasEmptyImageFrameFromSize } from "./canvas-node-geometry.ts";
import type { CanvasConnection, CanvasNode } from "@/services/api/canvas";

export type CanvasBatchRootReplacement = {
  nodes: CanvasNode[];
  connections: CanvasConnection[];
  removedNodeIDs: Set<string>;
};

function canvasBatchChildIDs(node: CanvasNode) {
  return Array.from(new Set((node.batch_child_ids || []).filter(Boolean)));
}

// The root displays one output, but every task slot keeps its own ID and media.
export function canvasBatchShowsChild(root: CanvasNode, child: CanvasNode) {
  if (root.type === "image" && root.batch_child_ids && root.batch_child_ids.length > 1) {
    return child.id === (root.batch_primary_id || root.batch_child_ids[0]);
  }
  if (root.batch_primary_id !== child.id || child.batch_child_ids?.length || child.generation_status === "error") return false;
  if (root.type === "text" && child.type === "text") return true;
  if (root.generation_status === "loading" && child.generation_status === "loading" && !child.url) return true;
  return Boolean(root.url) && root.url === child.url;
}

// Each text version owns a task. The cover only exposes the selected result to downstream nodes.
export function syncCanvasTextBatches(nodes: CanvasNode[]) {
  if (!nodes.some(node => node.type === "text" && node.batch_child_ids?.length)) return nodes;
  const byID = new Map(nodes.map(node => [node.id, node]));
  return nodes.map((root): CanvasNode => {
    if (root.type !== "text" || !root.batch_child_ids?.length) return root;
    const versions = root.batch_child_ids.map(id => byID.get(id)).filter((v): v is CanvasNode => v?.type === "text");
    const selected = versions.find(v => v.id === root.batch_primary_id);
    const ready = (v: CanvasNode) => v.generation_status === "success" && Boolean(v.prompt);
    const primary = selected && ready(selected) ? selected : versions.find(ready);
    const pending = versions.find(v => v.generation_status === "loading");
    const status = primary ? "success" : pending ? "loading" : versions.every(v => v.generation_status === "error") ? "error" : "idle";
    const primaryID = primary?.id || pending?.id;
    const prompt = primary?.prompt ?? root.prompt;
    const error = status === "error" ? "全部版本生成失败，请展开后重试" : "";
    if (root.batch_primary_id === primaryID && root.prompt === prompt && root.generation_status === status && root.generation_error === error) return root;
    return { ...root, batch_primary_id: primaryID, prompt, generation_status: status, generation_error: error };
  });
}

// Image task slots are persisted individually for retries and history, but share one canvas identity.
export function canvasImageBatchOwners(nodes: readonly CanvasNode[]) {
  const owners = new Map<string, string>();
  for (const node of nodes) {
    if (node.type !== "image" || !node.batch_child_ids || node.batch_child_ids.length < 2) continue;
    for (const id of node.batch_child_ids) owners.set(id, node.id);
  }
  return owners;
}

export function canvasLogicalNodes(nodes: CanvasNode[]) {
  const owners = canvasImageBatchOwners(nodes);
  return owners.size ? nodes.filter(node => !owners.has(node.id)) : nodes;
}

export function visibleCanvasNodes(nodes: readonly CanvasNode[]) {
  if (!nodes.some(node => node.batch_root_id)) return nodes;
  const nodeByID = new Map(nodes.map((node) => [node.id, node]));
  const visibility = new Map<CanvasNode, boolean>();
  function isVisible(node: CanvasNode): boolean {
    if (!node.batch_root_id) return true;
    const cached = visibility.get(node);
    if (cached !== undefined) return cached;
    const root = nodeByID.get(node.batch_root_id);
    if (!root) return true;
    visibility.set(node, false);
    const visible = Boolean(root.batch_expanded) && !canvasBatchShowsChild(root, node) && isVisible(root);
    visibility.set(node, visible);
    return visible;
  }
  const visible = nodes.filter(isVisible);
  const slots = new Map<string, CanvasNode>();
  for (const root of visible) {
    if (root.type !== "image" || !root.batch_expanded || !root.batch_child_ids || root.batch_child_ids.length < 2) continue;
    const images = root.batch_child_ids.map(id => nodeByID.get(id)).filter((image): image is CanvasNode =>
      image?.batch_root_id === root.id && isVisible(image));
    const columns = Math.min(4, images.length + 1);
    const coverIndex = Math.floor(images.length / columns) * columns;
    images.forEach((image, index) => {
      const slot = index < coverIndex ? index : index + 1;
      slots.set(image.id, {
        ...image, width: root.width, height: root.height,
        x: root.x + (slot % columns) * (root.width + 18),
        y: root.y + (Math.floor(slot / columns) - coverIndex / columns) * (root.height + 18),
      });
    });
  }
  return slots.size ? visible.map(node => slots.get(node.id) || node) : visible;
}

export function canvasReferenceConnections(nodes: readonly CanvasNode[], connections: readonly CanvasConnection[]) {
  const parents = new Map<string, string>();
  for (const node of nodes) {
    if (node.batch_root_id) parents.set(node.id, node.batch_root_id);
  }
  return connections.filter(edge => parents.get(edge.to_node_id) !== edge.from_node_id);
}

// Route references to the displayed cover without changing the referenced output.
export function canvasBatchDisplayConnections(nodes: readonly CanvasNode[], connections: CanvasConnection[]) {
  const covers = canvasImageBatchOwners(nodes);
  const byID = new Map(nodes.map(node => [node.id, node]));
  for (const root of nodes) {
    const primary = root.batch_primary_id && byID.get(root.batch_primary_id);
    if (root.batch_expanded && primary && canvasBatchShowsChild(root, primary)) covers.set(primary.id, root.id);
  }
  if (!covers.size) return connections;
  return connections.flatMap(edge => {
    const from = covers.get(edge.from_node_id) || edge.from_node_id;
    const to = covers.get(edge.to_node_id) || edge.to_node_id;
    if (from === to) return [];
    if (from === edge.from_node_id && to === edge.to_node_id) return [edge];
    return [{ ...edge, from_node_id: from, to_node_id: to }];
  });
}

function canvasBatchGrid(root: CanvasNode, byID: ReadonlyMap<string, CanvasNode>) {
  const cards = [root];
  let primary: CanvasNode | undefined;
  for (const id of canvasBatchChildIDs(root)) {
    const child = byID.get(id);
    if (!child) continue;
    if (canvasBatchShowsChild(root, child)) primary = child;
    else cards.push(child);
  }
  const columns = cards.length <= 3 ? cards.length : Math.ceil(Math.sqrt(cards.length));
  const widths = Array<number>(columns).fill(0);
  cards.forEach((card, i) => { widths[i % columns] = Math.max(widths[i % columns], card.width); });
  let x = root.x;
  let y = root.y;
  let bottom = y;
  const grid = cards.map((card, i) => {
    if (i > 0 && i % columns === 0) {
      x = root.x;
      y = bottom + 80;
    }
    const slot = { card, x, y };
    x += widths[i % columns] + 48;
    bottom = Math.max(bottom, y + card.height);
    return slot;
  });
  if (primary) grid.push({ card: primary, x: root.x, y: root.y });
  return grid;
}

export function setCanvasBatchExpanded(nodes: readonly CanvasNode[], root: CanvasNode, expanded: boolean) {
  const changes = new Map<string, CanvasNode>();
  changes.set(root.id, { ...root, batch_expanded: expanded });
  if (root.type !== "image" && expanded && (root.batch_child_ids?.length || 0) > 1) {
    const slots = canvasBatchGrid(root, new Map(nodes.map(node => [node.id, node]))).slice(1);
    // Only the primary belongs under the cover. Keep manually positioned siblings.
    const needsLayout = slots.some(({ card }) => {
      const overlaps = card.x < root.x + root.width && card.x + card.width > root.x
        && card.y < root.y + root.height && card.y + card.height > root.y;
      return overlaps !== canvasBatchShowsChild(root, card);
    });
    if (needsLayout) {
      for (const { card, x, y } of slots) changes.set(card.id, { ...card, x, y });
    }
  }
  return nodes.map(node => changes.get(node.id) || node);
}

// A partial result can change the cover or aspect ratio after the user opens the group.
export function reflowCanvasBatchMedia(nodes: CanvasNode[], previous: readonly CanvasNode[]) {
  const roots = nodes.filter(node => node.type !== "image" && node.batch_expanded && node.batch_child_ids?.length);
  if (!roots.length) return nodes;
  const before = new Map(previous.map(node => [node.id, node]));
  const after = new Map(nodes.map(node => [node.id, node]));
  const changes = new Map<string, CanvasNode>();
  for (const root of roots) {
    const oldRoot = before.get(root.id);
    if (!oldRoot?.batch_expanded) continue;
    const changed = root.batch_primary_id !== oldRoot.batch_primary_id || [root.id, ...canvasBatchChildIDs(root)].some(id => {
      const old = before.get(id), next = after.get(id);
      return old?.width !== next?.width || old?.height !== next?.height || old?.url !== next?.url;
    });
    if (!changed) continue;
    const aligned = canvasBatchGrid(oldRoot, before).every(({ card, x, y }) =>
      canvasBatchShowsChild(oldRoot, card) || Math.abs(card.x - x) < 0.01 && Math.abs(card.y - y) < 0.01);
    if (!aligned) continue;
    for (const { card, x, y } of canvasBatchGrid(root, after)) {
      if (card.x !== x || card.y !== y) changes.set(card.id, { ...card, x, y });
    }
  }
  return changes.size ? nodes.map(node => changes.get(node.id) || node) : nodes;
}

export function expandCanvasBatchNodeIDs(ids: ReadonlySet<string>, nodes: readonly CanvasNode[]) {
  const expanded = new Set(ids);
  nodes.forEach((node) => {
    if (!ids.has(node.id)) return;
    canvasBatchChildIDs(node).forEach((childID) => expanded.add(childID));
  });
  return expanded;
}

export function reconcileCanvasBatchesAfterRemoval(nodes: readonly CanvasNode[], removedIDs: ReadonlySet<string>) {
  const remaining = nodes.filter((node) => !removedIDs.has(node.id));
  const nodeByID = new Map(remaining.map((node) => [node.id, node]));
  return remaining.map((original): CanvasNode => {
    const node = original.script_project ? { ...original, script_project: detachScriptNodes(original.script_project, removedIDs) } : original;
    if (node.batch_root_id) {
      const root = nodeByID.get(node.batch_root_id);
      const remainingSiblingIDs = root ? canvasBatchChildIDs(root).filter((childID) => nodeByID.has(childID)) : [];
      if (remainingSiblingIDs.length <= 1) {
        const { batch_root_id: _root, ...standalone } = node;
        return standalone;
      }
    }
    const childIDs = canvasBatchChildIDs(node).filter((childID) => nodeByID.has(childID));
    if (!node.batch_child_ids || childIDs.length === node.batch_child_ids.length) return node;
    if (childIDs.length <= 1) {
      const { batch_child_ids: _children, batch_primary_id: _primary, batch_expanded: _expanded, ...standalone } = node;
      const primary = childIDs[0] ? nodeByID.get(childIDs[0]) : null;
      return primary?.url ? { ...standalone, ...canvasBatchPreview(primary) } : standalone;
    }
    const primaryID = childIDs.includes(node.batch_primary_id || "") ? node.batch_primary_id : childIDs[0];
    const primary = primaryID ? nodeByID.get(primaryID) : null;
    return {
      ...node,
      batch_child_ids: childIDs,
      batch_primary_id: primaryID,
      ...(primary?.url ? canvasBatchPreview(primary) : {}),
    };
  });
}

function canvasBatchPreview(node: CanvasNode) {
  return {
    url: node.url,
    storage_key: node.storage_key,
    bytes: node.bytes,
    mime_type: node.mime_type,
    thumbnail_url: node.thumbnail_url || "",
    ...(node.natural_width && node.natural_height ? { natural_width: node.natural_width, natural_height: node.natural_height } : {}),
    ...(node.free_resize !== undefined ? { free_resize: node.free_resize } : {}),
  };
}

export function setCanvasBatchPrimary(nodes: readonly CanvasNode[], childID: string) {
  const child = nodes.find((node) => node.id === childID && node.batch_root_id && (node.type === "text" ? node.prompt && node.generation_status === "success" : node.url));
  if (!child?.batch_root_id) return [...nodes];
  const root = nodes.find(node => node.id === child.batch_root_id);
  if (!root) return [...nodes];
  return nodes.map((node): CanvasNode => {
    if (root.type !== "image") {
      if (node === child) return { ...node, x: root.x, y: root.y };
      if (canvasBatchShowsChild(root, node)) return { ...node, x: child.x, y: child.y };
    }
    if (node !== root) return node;
    if (root.type === "image" && root.url) {
      const frame = !root.free_resize && child.natural_width && child.natural_height
        ? canvasEmptyImageFrameFromSize(root, `${child.natural_width}:${child.natural_height}`)
        : null;
      return { ...root, ...canvasBatchPreview(child), ...frame, free_resize: root.free_resize, batch_primary_id: child.id };
    }
    return {
      ...node,
      ...(child.type === "text" ? { prompt: child.prompt } : canvasBatchPreview(child)),
      width: child.width,
      height: child.height,
      batch_primary_id: child.id,
    };
  });
}

export function syncCanvasBatchRootAfterRetry(nodes: readonly CanvasNode[], childID: string) {
  const child = nodes.find((node) => node.id === childID && node.batch_root_id && node.url);
  if (!child?.batch_root_id) return [...nodes];
  const root = nodes.find((node) => node.id === child.batch_root_id);
  if (!root) return [...nodes];
  const currentPrimary = root.batch_primary_id ? nodes.find((node) => node.id === root.batch_primary_id) : null;
  if (root.batch_primary_id !== childID && currentPrimary?.url) return [...nodes];
  return setCanvasBatchPrimary(nodes, childID).map((node): CanvasNode => node.id === root.id ? {
    ...node,
    generation_status: "success",
    generation_error: "",
  } : node);
}

export function detachCanvasBatchRootForReplacement(
  nodes: readonly CanvasNode[],
  connections: readonly CanvasConnection[],
  rootID: string,
): CanvasBatchRootReplacement {
  const root = nodes.find((node) => node.id === rootID && node.batch_child_ids?.length);
  if (!root) return { nodes: [...nodes], connections: [...connections], removedNodeIDs: new Set() };
  const removedNodeIDs = new Set(canvasBatchChildIDs(root));
  return {
    nodes: nodes.filter((node) => !removedNodeIDs.has(node.id)),
    connections: connections.filter((connection) => !removedNodeIDs.has(connection.from_node_id) && !removedNodeIDs.has(connection.to_node_id)),
    removedNodeIDs,
  };
}
