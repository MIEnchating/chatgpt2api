import assert from "node:assert/strict";
import test from "node:test";

import {
  canvasBatchDisplayConnections,
  canvasLogicalNodes,
  canvasReferenceConnections,
  setCanvasBatchExpanded,
  detachCanvasBatchRootForReplacement,
  expandCanvasBatchNodeIDs,
  reconcileCanvasBatchesAfterRemoval,
  reflowCanvasBatchMedia,
  setCanvasBatchPrimary,
  syncCanvasTextBatches,
  syncCanvasBatchRootAfterRetry,
  visibleCanvasNodes,
} from "../src/app/canvas/canvas-batches.ts";

function node(id, values = {}) {
  return { id, type: "image", x: 0, y: 0, width: 100, height: 100, scale_x: 1, scale_y: 1, storage_key: undefined, bytes: undefined, mime_type: undefined, ...values };
}

test("collapsed batch children are hidden while expanded children remain visible", () => {
  const collapsed = node("root", { batch_child_ids: ["a", "b"], batch_expanded: false });
  const childA = node("a", { batch_root_id: "root" });
  const childB = node("b", { batch_root_id: "root" });
  const nodes = [collapsed, childA, childB, node("standalone")];
  assert.deepEqual(visibleCanvasNodes(nodes).map((item) => item.id), ["root", "standalone"]);
  const opened = setCanvasBatchExpanded(nodes, collapsed, true);
  assert.deepEqual(visibleCanvasNodes(opened).map(item => item.id), ["root", "b", "standalone"]);
  assert.deepEqual(canvasLogicalNodes(opened).map(item => item.id), ["root", "standalone"]);
  const closed = setCanvasBatchExpanded(opened, opened[0], false);
  assert.deepEqual(visibleCanvasNodes(closed).map(item => item.id), ["root", "standalone"]);
});

test("a batch without an explicit expansion flag starts collapsed like the reference project", () => {
  const root = node("root", { batch_child_ids: ["a", "b"] });
  const childA = node("a", { batch_root_id: "root" });
  const childB = node("b", { batch_root_id: "root" });
  assert.deepEqual(visibleCanvasNodes([root, childA, childB]).map((item) => item.id), ["root"]);
});

test("batch visibility keeps orphan children and resolves roots appearing after their children", () => {
  const orphan = node("orphan", { batch_root_id: "missing" });
  const child = node("child", { batch_root_id: "root" });
  const root = node("root", { batch_child_ids: ["child"] });
  assert.deepEqual(visibleCanvasNodes([orphan, child, root]), [orphan, root]);
  assert.deepEqual(visibleCanvasNodes([orphan, child, { ...root, batch_expanded: true }]).map((item) => item.id), ["orphan", "child", "root"]);
});

test("batch visibility performs bounded work for a full 500-node canvas", () => {
  let idReads = 0;
  const nodes = Array.from({ length: 500 }, (_, index) => ({
    ...node(`node-${index}`, index % 10 ? { batch_root_id: `node-${index - index % 10}` } : {}),
    get id() { idReads += 1; return `node-${index}`; },
  }));
  assert.equal(visibleCanvasNodes(nodes).length, 50);
  assert.ok(idReads <= nodes.length * 3, `visibility read node IDs ${idReads} times`);
});

test("an expanded batch fills one row with three distinct outputs and swaps the primary without losing a slot", () => {
  const root = node("root", { x: 100, y: 80, url: "a", batch_primary_id: "a", batch_child_ids: ["a", "b", "c"] });
  const children = root.batch_child_ids.map(id => node(id, { url: id, batch_root_id: root.id }));
  const opened = setCanvasBatchExpanded([root, ...children], root, true);
  const visible = visibleCanvasNodes(opened);
  assert.deepEqual(visible.map(n => n.url), ["a", "b", "c"]);
  assert.ok(visible.every(n => n.y === root.y));
  assert.ok(visible[1].x > root.x + root.width && visible[2].x > visible[1].x + visible[1].width);
  const changed = setCanvasBatchPrimary(opened, "c");
  assert.deepEqual(changed.slice(1), children, "Changing the cover does not move or overwrite task slots");
  assert.deepEqual(visibleCanvasNodes(changed).map(n => n.url), ["c", "a", "b"]);
  assert.deepEqual(changed[0].batch_child_ids, ["a", "b", "c"]);
  assert.deepEqual(visibleCanvasNodes(setCanvasBatchExpanded(changed, changed[0], false)).map(n => n.url), ["c"]);
});

test("image slots follow the cover through drag, resize and reopen even with stale saved positions", () => {
  const root = node("root", { url: "a", batch_primary_id: "a", batch_child_ids: ["a", "b", "c", "d", "e", "f"] });
  const children = root.batch_child_ids.map((id, index) => node(id, { url: id, batch_root_id: root.id, x: 250 + index * 160 }));
  const opened = setCanvasBatchExpanded([root, ...children], root, true);
  const moved = [{ ...opened[0], x: 20, y: 300, width: 230, height: 160 }, ...opened.slice(1)];
  const expected = [[20,300], [20,122], [268,122], [516,122], [764,122], [268,300]];
  const positions = nodes => visibleCanvasNodes(nodes).map(n => [n.x, n.y]);
  assert.deepEqual(positions(moved), expected);
  assert.ok(visibleCanvasNodes(moved).every(n => n.width === 230 && n.height === 160));
  const resized = [{ ...moved[0], free_resize: true }, ...moved.slice(1)];
  assert.deepEqual(positions(setCanvasBatchPrimary(resized, "c")), expected, "Changing the cover keeps a manually resized group in place");
  const closed = setCanvasBatchExpanded(moved, moved[0], false);
  assert.deepEqual(positions(setCanvasBatchExpanded(closed, closed[0], true)), expected);
  assert.deepEqual(moved.slice(1), children);
});

test("switching image orientation preserves the group's center and resized long edge", () => {
  const root = node("root", { url: "a", width: 480, height: 320, batch_child_ids: ["a", "b"], batch_primary_id: "a" });
  const children = ["a", "b"].map(id => node(id, { url: id, batch_root_id: root.id, natural_width: 800, natural_height: 1200 }));
  const [cover] = setCanvasBatchPrimary([root, ...children], "b");
  assert.deepEqual([cover.x, cover.y, cover.width, cover.height], [80, -80, 320, 480]);
});

test("an all-failed image group does not add an extra cover card", () => {
  const root = node("root", { generation_status: "error", batch_expanded: true, batch_child_ids: ["a", "b"] });
  const children = root.batch_child_ids.map(id => node(id, { generation_status: "error", batch_root_id: root.id }));
  assert.deepEqual(visibleCanvasNodes([root, ...children]).map(n => n.id), ["root", "b"]);
});

test("in-flight slots reflow when a different result finishes first and dimensions change", () => {
  const root = node("root", { batch_primary_id: "a", generation_status: "loading", batch_child_ids: ["a", "b", "c", "d"] });
  const children = root.batch_child_ids.map(id => node(id, { generation_status: "loading", batch_root_id: root.id }));
  const opened = setCanvasBatchExpanded([root, ...children], root, true);
  assert.equal(visibleCanvasNodes(opened).length, 4);
  const completed = opened.map(card => card.id === "b" || card === opened[0]
    ? { ...card, url: "b", width: 300, generation_status: "success", batch_primary_id: card === opened[0] ? "b" : undefined }
    : card);
  const next = reflowCanvasBatchMedia(completed, opened);
  const visible = visibleCanvasNodes(next);
  assert.deepEqual(visible.map(card => card.id), ["root", "a", "c", "d"]);
  assert.ok(visible[1].x > visible[0].x + visible[0].width);
  assert.deepEqual(visible.map(n => n.x), [0, 318, 636, 954]);
  assert.ok(visible.every(n => n.y === 0));
});

test("only reference edges survive and the cover represents its output without changing the stored target", () => {
  const root = node("root", { batch_expanded: true, url: "a", batch_primary_id: "a", batch_child_ids: ["a", "b"] });
  const nodes = [root, node("a", { url: "a", batch_root_id: "root" }), node("b", { url: "b", batch_root_id: "root" })];
  const edges = [["root", "a"], ["root", "b"], ["source", "root"], ["a", "next"], ["external", "b"]]
    .map(([from_node_id, to_node_id], id) => ({ id: String(id), from_node_id, to_node_id }));
  const references = canvasReferenceConnections(nodes, edges);
  assert.deepEqual(references, edges.slice(2));
  const displayed = canvasBatchDisplayConnections(nodes, references);
  assert.deepEqual(displayed, [edges[2], { ...edges[3], from_node_id: "root" }, { ...edges[4], to_node_id: "root" }]);
  assert.equal(references[1].from_node_id, "a");
  assert.deepEqual(canvasBatchDisplayConnections(setCanvasBatchPrimary(nodes, "b"), references), displayed);
  assert.deepEqual(canvasBatchDisplayConnections(setCanvasBatchExpanded(nodes, root, false), references), displayed);
});

test("collapsed ancestors hide the whole batch, including nested results", () => {
  const nodes = [node("root", { batch_child_ids: ["sub", "second"] }),
    node("sub", { batch_root_id: "root", batch_expanded: true, batch_child_ids: ["one", "two"] }),
    node("one", { batch_root_id: "sub" }), node("two", { batch_root_id: "sub" }), node("second", { batch_root_id: "root" })];
  assert.deepEqual(visibleCanvasNodes(nodes), [nodes[0]]);
});

test("moving or deleting a batch root includes all batch children", () => {
  const nodes = [node("root", { batch_child_ids: ["a", "b"] }), node("a", { batch_root_id: "root" }), node("b", { batch_root_id: "root" })];
  assert.deepEqual([...expandCanvasBatchNodeIDs(new Set(["root"]), nodes)], ["root", "a", "b"]);
  assert.deepEqual(reconcileCanvasBatchesAfterRemoval(nodes, new Set(["root", "a", "b"])), []);
});

test("removing a child dissolves a batch that only has one result left", () => {
  const root = node("root", { url: "old", batch_child_ids: ["a", "b"], batch_primary_id: "a", batch_expanded: true });
  const childA = node("a", { url: "a.png", batch_root_id: "root" });
  const childB = node("b", { url: "b.png", thumbnail_url: "b-thumb.png", natural_width: 2048, natural_height: 1024, free_resize: true, batch_root_id: "root" });
  const next = reconcileCanvasBatchesAfterRemoval([root, childA, childB], new Set(["a"]));
  assert.deepEqual(next[0], node("root", { url: "b.png", thumbnail_url: "b-thumb.png", natural_width: 2048, natural_height: 1024, free_resize: true }));
  assert.equal(next[1].batch_root_id, undefined);
});

test("removing the primary child selects a complete replacement preview", () => {
  const root = node("root", { url: "a.png", natural_width: 1024, natural_height: 1024, batch_child_ids: ["a", "b", "c"], batch_primary_id: "a", batch_expanded: true });
  const childA = node("a", { url: "a.png", batch_root_id: "root" });
  const childB = node("b", { url: "b.png", thumbnail_url: "b-thumb.png", natural_width: 1536, natural_height: 1024, free_resize: false, batch_root_id: "root" });
  const childC = node("c", { url: "c.png", batch_root_id: "root" });
  const next = reconcileCanvasBatchesAfterRemoval([root, childA, childB, childC], new Set(["a"]));
  assert.deepEqual(next[0], {
    ...root,
    url: "b.png",
    thumbnail_url: "b-thumb.png",
    natural_width: 1536,
    natural_height: 1024,
    free_resize: false,
    batch_child_ids: ["b", "c"],
    batch_primary_id: "b",
  });
  assert.equal(next[1].batch_root_id, "root");
  assert.equal(next[2].batch_root_id, "root");
});

test("a batch child can become the root preview", () => {
  const root = node("root", { batch_child_ids: ["a", "b"], batch_primary_id: "a" });
  const childA = node("a", { url: "a.png", batch_root_id: "root" });
  const childB = node("b", { url: "b.png", thumbnail_url: "b-thumb.png", width: 320, height: 180, batch_root_id: "root" });
  const next = setCanvasBatchPrimary([root, childA, childB], "b");
  assert.deepEqual(next[0], { ...root, url: "b.png", thumbnail_url: "b-thumb.png", width: 320, height: 180, batch_primary_id: "b" });
});

test("selecting or removing a batch primary keeps its durable media metadata synchronized", () => {
  const root = node("root", { url: "a.png", storage_key: "server:a", bytes: 10, mime_type: "image/png", batch_child_ids: ["a", "b", "c"], batch_primary_id: "a" });
  const children = [
    node("a", { url: "a.png", batch_root_id: "root" }),
    node("b", { url: "b.webp", storage_key: "server:b", bytes: 20, mime_type: "image/webp", batch_root_id: "root" }),
    node("c", { url: "c.png", batch_root_id: "root" }),
  ];
  for (const nodes of [setCanvasBatchPrimary([root, ...children], "b"), reconcileCanvasBatchesAfterRemoval([root, ...children], new Set(["a"]))]) {
    assert.equal(nodes[0].storage_key, "server:b");
    assert.equal(nodes[0].bytes, 20);
    assert.equal(nodes[0].mime_type, "image/webp");
  }
  const cleared = setCanvasBatchPrimary([root, ...children], "c")[0];
  assert.equal(cleared.storage_key, undefined);
  assert.equal(cleared.bytes, undefined);
  assert.equal(cleared.mime_type, undefined);
});

test("retrying the current or first usable batch child refreshes the root", () => {
  const failedRoot = node("root", { generation_status: "error", generation_error: "全部失败", batch_child_ids: ["a", "b"] });
  const retriedA = node("a", { url: "a.png", width: 320, height: 180, generation_status: "success", batch_root_id: "root" });
  const failedB = node("b", { generation_status: "error", batch_root_id: "root" });
  const recovered = syncCanvasBatchRootAfterRetry([failedRoot, retriedA, failedB], "a");
  assert.deepEqual(recovered[0], {
    ...failedRoot,
    url: "a.png",
    thumbnail_url: "",
    width: 320,
    height: 180,
    batch_primary_id: "a",
    generation_status: "success",
    generation_error: "",
  });

  const retriedPrimary = node("a", { url: "a-v2.png", batch_root_id: "root" });
  const refreshed = syncCanvasBatchRootAfterRetry([{ ...recovered[0], batch_primary_id: "a" }, retriedPrimary, failedB], "a");
  assert.equal(refreshed[0].url, "a-v2.png");
});

test("retrying a non-primary batch child preserves an existing usable preview", () => {
  const root = node("root", { url: "a.png", batch_child_ids: ["a", "b"], batch_primary_id: "a", generation_status: "success" });
  const childA = node("a", { url: "a.png", batch_root_id: "root" });
  const childB = node("b", { url: "b-v2.png", batch_root_id: "root" });
  const next = syncCanvasBatchRootAfterRetry([root, childA, childB], "b");
  assert.deepEqual(next[0], root);
});

test("replacing a batch root removes stale children and their internal edges", () => {
  const root = node("root", { batch_child_ids: ["a", "b"], batch_primary_id: "a" });
  const childA = node("a", { batch_root_id: "root" });
  const childB = node("b", { batch_root_id: "root" });
  const source = node("source", { type: "text" });
  const result = detachCanvasBatchRootForReplacement(
    [source, root, childA, childB],
    [
      { id: "source-root", from_node_id: "source", to_node_id: "root" },
      { id: "root-a", from_node_id: "root", to_node_id: "a" },
      { id: "root-b", from_node_id: "root", to_node_id: "b" },
    ],
    "root",
  );
  assert.deepEqual(result.nodes.map((item) => item.id), ["source", "root"]);
  assert.deepEqual(result.connections.map((item) => item.id), ["source-root"]);
  assert.deepEqual([...result.removedNodeIDs], ["a", "b"]);
});

test("a canvas without batch children needs no visibility copy on drag", () => {
  const nodes = [{ id: "one", type: "text" }, { id: "two", type: "image" }];
  assert.equal(visibleCanvasNodes(nodes), nodes);
});

test("text batch recovery, retry and primary changes keep a single downstream preview", () => {
  const root = node("root", { type: "text", batch_child_ids: ["a", "b"], batch_primary_id: "a", composer_content: "写标题" });
  const a = node("a", { type: "text", batch_root_id: "root", generation_status: "error" });
  const b = node("b", { type: "text", batch_root_id: "root", generation_status: "success", prompt: "标题二" });
  const recovered = syncCanvasTextBatches([root, a, b]);
  assert.equal(recovered[0].prompt, "标题二");
  assert.deepEqual(visibleCanvasNodes(recovered).map(v => v.id), ["root"]);
  const open = setCanvasBatchExpanded(recovered, recovered[0], true);
  assert.deepEqual(visibleCanvasNodes(open).map(v => v.id), ["root", "a"]);
  const retried = syncCanvasTextBatches([open[0], { ...open[1], prompt: "标题一", generation_status: "success" }, open[2]]);
  assert.equal(retried[0].prompt, "标题二");
  const changed = setCanvasBatchPrimary(retried, "a");
  assert.equal(changed[0].prompt, "标题一");
  assert.equal(changed[0].composer_content, "写标题");
  assert.deepEqual(visibleCanvasNodes(changed).map(v => v.id), ["root", "b"]);
});
