import assert from "node:assert/strict";
import test from "node:test";
import { contentInputText, prepareContent } from "../src/app/canvas/canvas-content.ts";
import { buildCanvasInputIndex } from "../src/app/canvas/canvas-config-inputs.ts";
import { buildAllCanvasResourceReferences } from "../src/app/canvas/canvas-resources.ts";
import { normalizeCanvasClipboard, remapCanvasNodeReferences } from "../src/app/canvas/canvas-clipboard.ts";
import { canCreateCanvasConnection, resolveCanvasConnection } from "../src/app/canvas/canvas-connections.ts";
import { createCanvasHistorySnapshot, restoreCanvasHistoryDocument } from "../src/app/canvas/canvas-history.ts";
import { normalizeCanvasAgentAction } from "../src/app/canvas/agent/canvas-agent-tools.ts";

const node = { id: "content", type: "document", x: 1, y: 2, width: 420, height: 300, scale_x: 1, scale_y: 1, document_format: "html", document_source: "  <p>{{input}}</p>\n" };
test("content templates insert connected text in order and keep the original downstream source", () => {
  const nodes = [node, { id: "second", type: "text", prompt: "next" }, { id: "first", type: "text", prompt: "<b>first & second</b>" }, { id: "image", type: "image" }];
  const edges = [["first", node.id], ["second", node.id], [node.id, "image"]].map(([from_node_id, to_node_id]) => ({ from_node_id, to_node_id }));
  const { configInputsByNodeID } = buildCanvasInputIndex(nodes, edges);
  const input = contentInputText(configInputsByNodeID.get(node.id));
  const html = prepareContent("html", node.document_source, input).markup;
  assert.match(html, /&lt;b&gt;first &amp; second&lt;\/b&gt;\n\nnext/);
  assert.match(html, /default-src 'none'/);
  assert.match(prepareContent("svg", "<svg><text>{{input}}</text></svg>", input).markup, /&lt;b&gt;/);
  assert.equal(prepareContent("html", '<div title="{{input}}">{{input}}</div>', "$&").markup.includes('title="{{input}}">$&amp;'), true);
  assert.equal(configInputsByNodeID.get("image")[0].text, node.document_source);
  assert.equal(buildAllCanvasResourceReferences(nodes)[0].kind, "text");
  assert.equal(canCreateCanvasConnection("image", node.id, [], nodes), false);
  assert.deepEqual(resolveCanvasConnection({ nodeID: node.id, handleType: "target" }, "first", nodes), { sourceID: "first", targetID: node.id });
});

test("unsafe static content is rejected before preview, import and paste", () => {
  for (const source of ["<script>example</script>", "<div onclick='example'>", "<a href='/'>link</a>", "<form></form>", "<svg><foreignObject/></svg>", "<style>@import 'theme.css'</style>", "<svg><path fill='url(https://example.invalid)'/></svg>"]) {
    assert.ok(prepareContent("html", source).error);
    assert.ok(prepareContent("svg", source).error);
    assert.equal(normalizeCanvasClipboard({ nodes: [{ ...node, document_source: source }] }), null);
  }
  assert.equal(prepareContent("markdown", "画".repeat(87381) + "x").error, undefined);
  assert.ok(prepareContent("markdown", "画".repeat(87382)).error);
  assert.ok(prepareContent("html", "{{input}}{{input}}", "x".repeat(140000)).error);
  assert.ok(prepareContent("other", "test").error);
});

test("clipboard, history and Agent tools preserve formatting and whitespace", () => {
  const copy = normalizeCanvasClipboard({ nodes: [node] });
  const pasted = remapCanvasNodeReferences(copy.nodes[0], new Map([[node.id, "new"]]));
  const snapshot = createCanvasHistorySnapshot({ nodes: [pasted], connections: [] });
  pasted.document_source = "changed";
  const restored = restoreCanvasHistoryDocument({ nodes: [] }, snapshot);
  assert.equal(restored.nodes[0].document_source, node.document_source);
  assert.equal(restored.nodes[0].document_format, node.document_format);
  const action = normalizeCanvasAgentAction("create_text_node", { documentFormat: "html", title: "html", content: node.document_source });
  assert.equal(action.arguments.content, node.document_source);
  assert.throws(() => normalizeCanvasAgentAction("create_text_node", { documentFormat: "js", title: "html", content: "text" }));
  const edit = normalizeCanvasAgentAction("update_node", { nodeId: "content", documentFormat: "markdown", documentSource: "  # Header" });
  assert.equal(edit.arguments.documentSource, "  # Header");
});
