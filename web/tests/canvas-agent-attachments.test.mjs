import assert from "node:assert/strict";
import { test } from "bun:test";
import { canvasAgentAttachment, canvasAgentSessionAttachments, hydrateCanvasAgentAttachment, uploadCanvasAgentAttachment, canvasAgentImageURL } from "../src/app/canvas/agent/canvas-agent-attachments.ts";
import { canvasAgentAttachmentURLs } from "../src/app/canvas/agent/canvas-agent-reference.ts";
import { normalizeCanvasAgentAction } from "../src/app/canvas/agent/canvas-agent-tools.ts";
import { canvasGenerationReferenceImageURLs } from "../src/app/canvas/canvas-generation-context.ts";

test("asset selection produces a message attachment with durable storage, not a canvas node", () => {
  const attachment = canvasAgentAttachment({ kind: "image", title: "product.png", dataUrl: "/api/files/product/content", storageKey: "server:product", mimeType: "image/png" });
  assert.equal(attachment.source, "attachment");
  assert.equal(attachment.url, "/api/files/product/content");
  assert.equal(attachment.storageKey, "server:product");
  assert.equal(attachment.dataUrl, undefined);
  assert.equal(attachment.x, undefined);
  assert.notEqual(canvasAgentAttachment({ kind: "text", title: "brief", content: "hello" }).id, attachment.id);
});

test("public reference images keep their URLs without downloading and re-encoding", async () => {
  const url = "https://cdn.example.test/product.png";
  assert.equal(await canvasAgentImageURL({ id: "photo", type: "image", title: "Product", url }, new AbortController().signal), url);
});

test("unsupported and cancelled uploads do not reach storage", async () => {
  await assert.rejects(uploadCanvasAgentAttachment(new File(["text"], "file.txt", { type: "text/plain" }), new AbortController().signal), /请选择/);
  const controller = new AbortController();controller.abort();
  await assert.rejects(uploadCanvasAgentAttachment(new File([], "image.png", { type: "image/png" }), controller.signal), { name: "AbortError" });
  await assert.rejects(hydrateCanvasAgentAttachment({ id: "a", source: "attachment", type: "image", title: "image", url: "/image.png" }, controller.signal), { name: "AbortError" });
});

test("generation uses attachment URLs without adding source nodes and keeps references for manual generation", () => {
  const attachment = canvasAgentAttachment({ kind: "image", title: "image", dataUrl: "/uploaded.png" });
  const urls = canvasAgentAttachmentURLs([attachment, attachment, { id: "node", type: "image", title: "node", url: "/node.png" }], "image");
  assert.deepEqual(urls, ["/uploaded.png"]);
  assert.deepEqual(canvasGenerationReferenceImageURLs({ generation_reference_urls: urls }, ["/upstream.png"], 4), ["/upstream.png", "/uploaded.png"]);
  assert.deepEqual(canvasGenerationReferenceImageURLs({ url: "/result.png", generation_reference_urls: urls }, [], 4), ["/result.png"]);
});

test("image editing can reference attachments explicitly without fake source nodes", () => {
  const action = normalizeCanvasAgentAction("edit_image", { size: "1:1", count: 1, prompt: "Make it blue", sourceNodeIds: [], attachmentIds: ["attachment-product"] });
  assert.deepEqual(action.arguments.sourceNodeIds, []);
  assert.deepEqual(action.arguments.attachmentIds, ["attachment-product"]);
  assert.throws(() => normalizeCanvasAgentAction("edit_image", { size: "1:1", count: 1, prompt: "Make it blue", sourceNodeIds: [], attachmentIds: [] }), /缺少图片来源/);
  assert.throws(() => normalizeCanvasAgentAction("edit_image", { size: "1:1", count: 1, prompt: "Make it blue", sourceNodeIds: [], attachmentIds: "attachment-product" }), /attachmentIds/);
});

test("later turns can explicitly reuse earlier attachments with current metadata", () => {
  const first = canvasAgentAttachment({ kind: "image", title: "product", dataUrl: "/old-url", storageKey: "server:product" });
  const latest = { ...first, url: "/current-url" };
  const messages = [{ role: "user", references: [first, { id: "node", type: "image" }] }, { role: "assistant", references: [{ ...first, id: "invented" }] }];
  assert.deepEqual(canvasAgentSessionAttachments(messages, [latest]), [latest]);
  assert.deepEqual(canvasAgentAttachmentURLs(canvasAgentSessionAttachments(messages), "image"), ["/old-url"]);
  assert.deepEqual(canvasAgentSessionAttachments([]), []);
});

test("attachment thumbnails are presentation metadata and never replace original generation inputs", () => {
  const attachment = canvasAgentAttachment({ kind: "image", title: "product.png", dataUrl: "/images/product.png", thumbnailUrl: "/image-thumbnails/product.jpg", storageKey: "server:product" });
  assert.equal(attachment.thumbnailUrl, "/image-thumbnails/product.jpg");
  assert.equal(attachment.url, "/images/product.png");
  assert.deepEqual(canvasAgentAttachmentURLs([attachment], "image"), ["/images/product.png"]);
});

test("thumbnail references survive reload, refresh with bound nodes and remain frozen for attachments", async () => {
  const { syncCanvasAgentSessions, clearCanvasAgentSessionReferences, parseCanvasAgentSessions } = await import("../src/app/canvas/agent/canvas-agent-sessions.ts");
  const { createCanvasAgentState } = await import("../src/app/canvas/agent/canvas-agent-runtime.ts");
  const { canvasAgentResultReference } = await import("../src/app/canvas/agent/canvas-agent-generation-review.ts");
  const { buildAllCanvasResourceReferences } = await import("../src/app/canvas/canvas-resources.ts");
  const node = { id: "image", type: "image", title: "结果", url: "/images/original.png", thumbnail_url: "/image-thumbnails/small.jpg", generation_status: "success" };
  const attachment = canvasAgentResultReference(node);
  assert.equal(attachment.thumbnailUrl, node.thumbnail_url);
  assert.equal(buildAllCanvasResourceReferences([node])[0].previewURL, node.url);
  assert.equal(buildAllCanvasResourceReferences([node])[0].thumbnailURL, node.thumbnail_url);
  const session = { id: "session", title: "测试", createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z", agentState: createCanvasAgentState(), protocolMessages: [], messages: [{ id: "user", role: "user", text: "原始引用", references: [{ ...attachment, id: "image", source: undefined }, attachment] }] };
  const parsed = parseCanvasAgentSessions(JSON.parse(JSON.stringify([session])))[0];
  assert.equal(parsed.messages[0].references[0].thumbnailUrl, node.thumbnail_url);
  const changed = syncCanvasAgentSessions([parsed], [{ ...node, thumbnail_url: "/image-thumbnails/new.jpg" }])[0];
  assert.equal(changed.messages[0].references[0].thumbnailUrl, "/image-thumbnails/new.jpg");
  assert.equal(changed.messages[0].references[1].thumbnailUrl, node.thumbnail_url);
  const cleared = clearCanvasAgentSessionReferences([changed], new Set([node.id]))[0];
  assert.equal(cleared.messages[0].references[0].thumbnailUrl, undefined);
  assert.equal(cleared.messages[0].references[1].thumbnailUrl, node.thumbnail_url);
  assert.throws(() => parseCanvasAgentSessions([{ ...session, messages: [{ ...session.messages[0], references: [{ ...attachment, thumbnailUrl: 42 }] }] }]), /对话记录数据无效/);
});
