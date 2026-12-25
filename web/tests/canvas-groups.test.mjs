import assert from "node:assert/strict";
import test from "node:test";

import {
  CANVAS_GROUP_PADDING,
  canGroupCanvasNodes,
  canvasNodeBounds,
  expandCanvasRemovalNodeIDs,
  expandCanvasGroupNodeIDs,
  findCanvasGroupDropTarget,
  findCanvasGroupDropTargetForNodes,
  findContainingCanvasGroupID,
  snapCanvasNodesIntoGroup,
} from "../src/app/canvas/canvas-groups.ts";
import { canvasSelectionDeliverableIDs, canvasGroupDeliverableIDs } from "../src/app/canvas/canvas-media-download.ts";

function node(id, values = {}) {
  return { id, type: "image", x: 0, y: 0, width: 100, height: 100, scale_x: 1, scale_y: 1, ...values };
}

test("group bounds and padding match the reference project", () => {
  assert.equal(CANVAS_GROUP_PADDING, 24);
  assert.deepEqual(canvasNodeBounds([node("a", { x: 10, y: 20 }), node("b", { x: 180, y: -10, width: 80, height: 140 })]), {
    left: 10,
    top: -10,
    right: 260,
    bottom: 130,
  });
});

test("dragging a group expands the moving set to its direct children", () => {
  const nodes = [node("group", { type: "group" }), node("a", { group_id: "group" }), node("b", { group_id: "group" }), node("outside")];
  assert.deepEqual([...expandCanvasGroupNodeIDs(new Set(["group"]), nodes)], ["group", "a", "b"]);
});

test("group downloads include ready deliverables and skip empty, failed, and non-output nodes", () => {
  const nodes = [
    node("group", { type: "group" }),
    node("image", { group_id: "group", url: "/image.png", generation_status: "success" }),
    node("video", { type: "video", group_id: "group", url: "/video.mp4", generation_status: "loading", task_id: "task" }),
    node("text", { type: "text", group_id: "group", prompt: "shot notes" }),
    node("nested", { type: "group", group_id: "group" }),
    node("outside", { group_id: "other", url: "/outside.png" }),
  ];
  assert.deepEqual(canvasGroupDeliverableIDs("group", nodes), ["image", "text"]);
  assert.deepEqual(canvasGroupDeliverableIDs("missing", nodes), []);
});

test("ordinary nodes use their center to enter and leave the topmost group", () => {
  const bottom = node("bottom", { type: "group", width: 300, height: 300 });
  const top = node("top", { type: "group", x: 20, y: 20, width: 300, height: 300 });
  const moving = node("moving", { x: 50, y: 50 });
  const nodes = [bottom, top, moving];
  assert.equal(findCanvasGroupDropTarget(new Set(["moving"]), nodes)?.id, "top");
  assert.equal(findContainingCanvasGroupID(moving, nodes), "top");
  assert.equal(findCanvasGroupDropTarget(new Set(["top"]), nodes), null);
  assert.equal(findCanvasGroupDropTargetForNodes([moving], [bottom, top])?.id, "top");
  assert.equal(findCanvasGroupDropTargetForNodes([moving], [bottom, top], new Set(["top"])), null);
  assert.equal(findCanvasGroupDropTargetForNodes([moving], [bottom, top], new Set(["moving"]))?.id, "top");
  assert.equal(findCanvasGroupDropTargetForNodes([moving], [bottom, top], new Set(["top", "moving"])), null);
});

test("dropping nodes clamps their bounds inside the group and records membership", () => {
  const group = node("group", { type: "group", x: 100, y: 100, width: 300, height: 260 });
  const moving = node("moving", { x: 20, y: 40, width: 120, height: 100 });
  const next = snapCanvasNodesIntoGroup(new Set(["moving"]), [group, moving], group);
  assert.deepEqual(next[1], { ...moving, x: 124, y: 124, group_id: "group" });
});

test("deleting a group includes its contents and batch descendants without deleting sources", () => {
  const group = node("group", { type: "group" });
  const child = node("child", { group_id: "group", batch_child_ids: ["output"] });
  const nodes = [node("output", { batch_root_id: "child" }), group, child, node("source")];
  assert.deepEqual([...expandCanvasRemovalNodeIDs(new Set(["group"]), nodes)].sort(), ["child", "group", "output"]);
  assert.deepEqual([...expandCanvasRemovalNodeIDs(new Set(["output"]), nodes)], ["output"]);
});

test("ungroup preserves existing links, downstream input order and node geometry without mutating undo state", async () => {
  const { ungroupCanvasNodes } = await import("../src/app/canvas/canvas-groups.ts");
  const { canvasConfigInputs } = await import("../src/app/canvas/canvas-config-inputs.ts");
  const nodes = [
    node("g", { type: "group" }), node("a", { group_id: "g", url: "/a", x: 42 }),
    node("b", { type: "text", group_id: "g", prompt: "description" }), node("empty", { group_id: "g" }),
    node("t", { group_id: "g", url: "/target" }), node("other", { type: "group" }),
  ];
  const edge = (from, to) => ({ id: from + to, from_node_id: from, to_node_id: to });
  const edges = [edge("g", "t"), edge("a", "b"), edge("a", "t"), edge("other", "t")];
  const snapshot = structuredClone({ nodes, edges });
  const result = ungroupCanvasNodes(new Set(["g"]), nodes, edges, () => "new");
  assert.deepEqual(result.connections.map(e => e.id), ["at", "new", "ab", "othert"]);
  assert.deepEqual(result.nodes[0], { ...nodes[1], group_id: undefined });
  assert.deepEqual([...result.selected], ["a", "b", "empty", "t"]);
  assert.deepEqual(canvasConfigInputs("t", result.nodes, result.connections).map(i => i.nodeID), canvasConfigInputs("t", nodes, edges).map(i => i.nodeID));
  assert.deepEqual({ nodes, edges }, snapshot);
  assert.equal(ungroupCanvasNodes(new Set(["a"]), nodes, edges, () => "unused"), null);
});

test("multi-selection skips duplicate batch covers and cannot nest groups", () => {
  const group = node("group", { type: "group" });
  const root = node("root", { group_id: "group", url: "/one", batch_child_ids: ["a", "b"], batch_primary_id: "a" });
  const a = node("a", { batch_root_id: "root", url: "/one" });
  const b = node("b", { batch_root_id: "root", url: "/two" });
  const text = node("text", { type: "text", prompt: "notes" });
  const all = [group, root, a, b, text, node("empty")];
  assert.deepEqual(canvasSelectionDeliverableIDs(new Set(["group", "text", "empty", "b"]), all), ["root", "b", "text"]);
  assert.equal(canGroupCanvasNodes([root, text]), false);
  assert.equal(canGroupCanvasNodes([group, text]), false);
  assert.equal(canGroupCanvasNodes([a, text]), true);
});
