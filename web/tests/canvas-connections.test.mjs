import assert from "node:assert/strict";
import test from "node:test";

import {
  activeCanvasConnectionPath,
  canCreateCanvasConnection,
  canvasConnectionPath,
  canvasConnectionRelations,
  canvasScriptReferenceConnectionIDs,
  findCanvasConnectionDropTarget,
  resolveCanvasConnection,
} from "../src/app/canvas/canvas-connections.ts";

function node(id, x, y, width = 100, height = 100) {
  return { id, type: "image", x, y, width, height };
}

test("script overview identifies only declared reference edges already represented through the script", () => {
  const edge = (id, from_node_id, to_node_id) => ({ id, from_node_id, to_node_id });
  const connections = [edge("input", "hero", "script"), edge("frame-output", "script", "frame"), edge("video-output", "script", "video"),
    edge("hero-frame", "hero", "frame"), edge("hero-video", "hero", "video"), edge("frame-video", "frame", "video"),
    edge("manual-reference", "extra", "video"), edge("unrelated", "hero", "other"), edge("unrepresented", "hero", "orphan")];
  const nodes = [node("hero", 0, 0), node("extra", 0, 0), {
    ...node("script", 0, 0), type: "script", script_project: { assets: [{ id: "character", image_node_id: "hero" }], shots: [
      { asset_ids: [], dialogue: [{ asset_id: "character" }], image_node_id: "frame", video_node_id: "video" },
      { asset_ids: ["character"], dialogue: [], image_node_id: "orphan" },
    ] },
  }];
  const snapshot = structuredClone(connections);
  assert.deepEqual([...canvasScriptReferenceConnectionIDs(nodes, connections)].sort(), ["hero-frame", "hero-video"]);
  assert.deepEqual(connections, snapshot);
  assert.equal(canvasScriptReferenceConnectionIDs(nodes, connections.filter(edge => edge.id !== "input")).size, 0);
  assert.equal(canvasScriptReferenceConnectionIDs(nodes.filter(node => node.type !== "script"), connections).size, 0);
});

test("saved and active connection paths match the reference project formulas", () => {
  assert.equal(canvasConnectionPath({ x: 100, y: 50 }, { x: 140, y: 80 }), "M 100 50 C 150 50, 90 80, 140 80");
  assert.equal(activeCanvasConnectionPath({ x: 100, y: 50 }, { x: 140, y: 80 }), "M 100 50 C 120 50, 120 80, 140 80");
  assert.equal(canvasConnectionPath({ x: 100, y: 50 }, { x: 300, y: 80 }), "M 100 50 C 200 50, 200 80, 300 80");
});

test("ordinary nodes keep the drag origin as the upstream node from either handle", () => {
  const nodes = [node("a", 0, 0), { ...node("b", 200, 0), type: "text" }];
  assert.deepEqual(resolveCanvasConnection({ nodeID: "a", handleType: "source" }, "b", nodes), { sourceID: "a", targetID: "b" });
  assert.deepEqual(resolveCanvasConnection({ nodeID: "a", handleType: "target" }, "b", nodes), { sourceID: "a", targetID: "b" });
  assert.equal(resolveCanvasConnection({ nodeID: "a", handleType: "source" }, "a", nodes), null);
  assert.equal(resolveCanvasConnection({ nodeID: "missing", handleType: "source" }, "b", nodes), null);
});

test("configuration node direction matches the reference project", () => {
  const nodes = [
    node("image", 0, 0),
    { ...node("config-a", 200, 0), type: "config" },
    { ...node("config-b", 400, 0), type: "config" },
  ];
  assert.deepEqual(resolveCanvasConnection({ nodeID: "image", handleType: "target" }, "config-a", nodes), { sourceID: "image", targetID: "config-a" });
  assert.deepEqual(resolveCanvasConnection({ nodeID: "config-a", handleType: "target" }, "image", nodes), { sourceID: "image", targetID: "config-a" });
  assert.deepEqual(resolveCanvasConnection({ nodeID: "config-a", handleType: "source" }, "image", nodes), { sourceID: "config-a", targetID: "image" });
  assert.equal(resolveCanvasConnection({ nodeID: "config-a", handleType: "source" }, "config-b", nodes), null);
});

test("connection validation rejects only self and same-direction duplicates", () => {
  const connections = [{ id: "ab", from_node_id: "a", to_node_id: "b" }];
  assert.equal(canCreateCanvasConnection("a", "a", connections), false);
  assert.equal(canCreateCanvasConnection("a", "b", connections), false);
  assert.equal(canCreateCanvasConnection("b", "a", connections), true);
  assert.equal(canCreateCanvasConnection("b", "c", connections), true);
});

test("a batch cannot feed its own output, while other nodes can still reference that output", () => {
  const nodes = [
    { ...node("root", 0, 0), batch_child_ids: ["a", "b"] },
    { ...node("a", 160, 0), batch_root_id: "root" },
    node("outside", 320, 0),
  ];
  assert.equal(canCreateCanvasConnection("root", "a", [], nodes), false);
  assert.equal(canCreateCanvasConnection("a", "outside", [], nodes), true);
  assert.equal(canCreateCanvasConnection("outside", "a", [], nodes), true);
});

test("generation configuration nodes accept inputs but cannot connect to each other", () => {
  const nodes = [{ ...node("text", 0, 0), type: "text" }, { ...node("config-a", 200, 0), type: "config" }, { ...node("config-b", 400, 0), type: "config" }];
  const connections = [];
  assert.equal(canCreateCanvasConnection("text", "config-a", connections, nodes), true);
  assert.equal(canCreateCanvasConnection("config-a", "config-b", connections, nodes), false);
});

test("groups are sources only and directors only connect to image-like nodes", () => {
  const nodes = [
    { ...node("group", 0, 0), type: "group" },
    { ...node("director", 200, 0), type: "director" },
    { ...node("text", 400, 0), type: "text" },
    { ...node("image", 600, 0), type: "image" },
    { ...node("panorama", 800, 0), type: "panorama" },
  ];
  assert.deepEqual(resolveCanvasConnection({ nodeID: "group", handleType: "source" }, "image", nodes), { sourceID: "group", targetID: "image" });
  assert.equal(resolveCanvasConnection({ nodeID: "director", handleType: "source" }, "text", nodes), null);
  assert.deepEqual(resolveCanvasConnection({ nodeID: "image", handleType: "source" }, "director", nodes), { sourceID: "image", targetID: "director" });
  assert.deepEqual(resolveCanvasConnection({ nodeID: "panorama", handleType: "target" }, "director", nodes), { sourceID: "director", targetID: "panorama" });
  assert.equal(canCreateCanvasConnection("group", "image", [], nodes), true);
  assert.equal(canCreateCanvasConnection("group", "director", [], nodes), false);
  assert.equal(canCreateCanvasConnection("image", "group", [], nodes), false);
  assert.equal(canCreateCanvasConnection("text", "director", [], nodes), false);
  assert.equal(canCreateCanvasConnection("panorama", "director", [], nodes), true);
});

test("hover relations include only directly connected nodes and edges", () => {
  const connections = [
    { id: "ab", from_node_id: "a", to_node_id: "b" },
    { id: "ca", from_node_id: "c", to_node_id: "a" },
    { id: "bd", from_node_id: "b", to_node_id: "d" },
  ];
  const related = canvasConnectionRelations("a", connections);
  assert.deepEqual([...related.nodeIDs], ["a", "b", "c"]);
  assert.deepEqual([...related.connectionIDs], ["ab", "ca"]);
});

test("connection drop uses the reference hit padding and reports invalid nearby nodes", () => {
  const nodes = [node("source", 0, 0), node("target", 200, 0)];
  const origin = { nodeID: "source", handleType: "source" };
  const canConnect = (_current, otherNodeID) => otherNodeID === "target";

  assert.deepEqual(findCanvasConnectionDropTarget({ nodes, point: { x: 175, y: 50 }, zoom: 1, origin, canConnect }), {
    nodeID: "target",
    isNearNode: true,
  });
  assert.deepEqual(findCanvasConnectionDropTarget({ nodes, point: { x: 20, y: 20 }, zoom: 1, origin, canConnect }), {
    nodeID: "",
    isNearNode: true,
  });
  assert.deepEqual(findCanvasConnectionDropTarget({ nodes, point: { x: 500, y: 500 }, zoom: 1, origin, canConnect }), {
    nodeID: "",
    isNearNode: false,
  });
});

test("connection drop prefers an inside hit and the topmost node at equal priority", () => {
  const nodes = [node("bottom", 200, 0), node("top", 200, 0)];
  const origin = { nodeID: "source", handleType: "source" };
  const result = findCanvasConnectionDropTarget({
    nodes,
    point: { x: 250, y: 50 },
    zoom: 1,
    origin,
    canConnect: () => true,
  });
  assert.deepEqual(result, { nodeID: "top", isNearNode: true });
});

test("connection hit regions scale with canvas zoom", () => {
  const nodes = [node("source", 0, 0), node("target", 200, 0)];
  const origin = { nodeID: "source", handleType: "source" };
  const canConnect = (_current, otherNodeID) => otherNodeID === "target";
  assert.equal(findCanvasConnectionDropTarget({ nodes, point: { x: 180, y: 50 }, zoom: 2, origin, canConnect }).nodeID, "target");
  assert.equal(findCanvasConnectionDropTarget({ nodes, point: { x: 170, y: 50 }, zoom: 2, origin, canConnect }).isNearNode, false);
});

test("inserting media uses the dragged port and rejects missing or invalid endpoints", async () => {
  const { canvasInsertedAssetConnection } = await import("../src/app/canvas/canvas-connections.ts");
  const asset = { id: "photo", type: "image" };
  const edge = (handleType, nodes = [{ id: "a", type: "image" }]) => canvasInsertedAssetConnection({ nodeID: "a", handleType }, asset, nodes, []);
  assert.deepEqual(edge("source"), { sourceID: "a", targetID: "photo" });
  assert.deepEqual(edge("target"), { sourceID: "photo", targetID: "a" });
  assert.equal(edge("target", []), null);
  assert.equal(edge("target", [{ id: "a", type: "document" }]), null);
});
