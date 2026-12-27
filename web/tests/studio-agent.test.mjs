import { test, expect } from "bun:test";
import { conversationComposerMode, normalizeStudioAgent, studioAgentTurnResult } from "../src/lib/studio-agent.ts";
import { studioAgentTaskImages, taskDataToStoredImage } from "../src/app/image/studio-task-results.ts";

test("final Agent snapshots keep early image identities, actions and submission order", () => {
  const first = { id: "first", status: "success", data: [{ url: "/images/first.png" }] };
  const second = { id: "second", status: "success", visibility: "private", data: [{ url: "/images/second.png" }] };
  const ready = taskDataToStoredImage({ id: "second-0" }, second);
  const turn = { images: [{ id: "observer", status: "loading" }, { ...ready, visibility: "public", path: "published.png" }] };
  const submitted = [{ id: "first" }, { id: "second" }];
  const results = studioAgentTaskImages(turn, submitted, [second, first]);
  expect(results.map(image => image.id)).toEqual(["first-0", "second-0"]);
  expect(results[1].visibility).toBe("public");
  expect(results[1].path).toBe("published.png");
  expect(studioAgentTaskImages(turn, submitted, [first])).toEqual(results);
  expect(studioAgentTaskImages(turn, submitted, [first, { id: "second", status: "error" }])).toEqual(results);
});

test("each conversation restores its own media choice including empty conversations", () => {
  expect(conversationComposerMode({ composerMode: "video", turns: [{ mode: "generate" }] })).toBe("video");
  expect(conversationComposerMode({ composerMode: "image", turns: [{ mode: "video" }] })).toBe("image");
  expect(conversationComposerMode({ composerMode: "video", turns: [] })).toBe("video");
  expect(conversationComposerMode({ turns: [{ mode: "video" }] })).toBe("video");
  expect(conversationComposerMode(null)).toBe("image");
});

test("Agent execution identity survives persistence without introducing credential fields", () => {
  expect(normalizeStudioAgent({ runId: "run", model: "text", tokenName: "key", apiKey: "private" })).toEqual({ runId: "run", model: "text", tokenName: "key" });
  expect(normalizeStudioAgent({ model: "text" })).toBeUndefined();
  const agent = { runId: "run", model: "text", tokenName: "key" };
  expect(normalizeStudioAgent({ ...agent, reasoningEffort: "xhigh" }).reasoningEffort).toBe("xhigh");
  expect(normalizeStudioAgent({ ...agent, reasoningEffort: "auto" }).reasoningEffort).toBeUndefined();
  for (const reasoningEffort of ["invalid", "constructor", true]) {
    expect(normalizeStudioAgent({ ...agent, reasoningEffort })).toEqual(agent);
  }
});

test("Agent video parameters preserve explicit false and task outputs retain their IDs", () => {
  const turn = { id: "turn", mode: "video", videoGenerateAudio: true, videoWatermark: true, size: "9:16", count: 1 };
  const image = { id: "image", taskId: "paid-task", status: "success", videoUrl: "https://example.test/result.mp4" };
  const next = studioAgentTurnResult(turn, { settings: { size: "16:9", seconds: 8, generate_audio: false, watermark: false }, tasks: [], text: "完成" }, [image]);
  expect(next.size).toBe("16:9"); expect(next.videoSeconds).toBe(8);
  expect(next.videoGenerateAudio).toBe(false); expect(next.videoWatermark).toBe(false);
  expect(next.images[0]).toEqual(image); expect(next.images[1].text_response).toBe("完成");
  expect(next.status).toBe("success");
});

test("a conversational answer can complete without submitting paid media", () => {
  const next = studioAgentTurnResult({ id: "turn", mode: "generate" }, { settings: {}, tasks: [], text: "建议用横版" }, []);
  expect(next.status).toBe("message"); expect(next.images).toHaveLength(1);
});


test("result parameters come from the actual submission rather than later unused edits", () => {
  const turn = { id: "turn", mode: "generate", size: "1024x1024", sizeSelection: { mode: "auto" }, quality: "low", outputFormat: "png" };
  const result = { settings: { size: "1024x1024", quality: "low" }, tasks: [{ id: "paid", settings: { size: "1536x1024", quality: "high", output_format: "jpeg", output_compression: 0 } }], text: "完成" };
  const next = studioAgentTurnResult(turn, result, [{ id: "image", taskId: "paid", status: "success" }]);
  expect(next.size).toBe("1536x1024"); expect(next.sizeSelection).toBeUndefined();
  expect(next.quality).toBe("high"); expect(next.outputFormat).toBe("jpeg"); expect(next.outputCompression).toBe(0);
});

test("Agent changes to Grok framing and resolution survive reuse without updating the original selection", () => {
  const turn = { id: "grok", mode: "generate", model: "grok-imagine-image-2.0", quality: "medium", size: "1:1", sizeSelection: { mode: "ratio", aspectRatio: "1:1", resolution: "1k" } };
  for (const size of ["9:16", "1:1"]) {
    const result = { tasks: [{ id: "submitted", settings: { size, image_resolution: "2K", quality: "auto" } }], settings: { size: "16:9" } };
    const next = studioAgentTurnResult(turn, result, [{ id: "image", status: "success" }]);
    expect(next.sizeSelection?.aspectRatio).toBe(size);
    expect(next.sizeSelection?.resolution).toBe("2k");
    expect(next.quality).toBeUndefined();
  }
  expect(turn.sizeSelection.resolution).toBe("1k");
});

test("smart task records explicit zero and false, discarding obsolete format controls", () => {
  const turn = { mode: "generate", outputFormat: "webp", outputCompression: 80, stream: true, partialImages: 2 };
  const next = studioAgentTurnResult(turn, { settings: { stream: false, partial_images: 0, output_format: "png" }, tasks: [] }, []);
  expect(next.stream).toBe(false);
  expect(next.partialImages).toBe(0);
  expect(next.outputCompression).toBe(undefined);
  const video = studioAgentTurnResult({ mode: "video", videoReferenceMode: "first-frame" }, { settings: { reference_mode: "reference" }, tasks: [] }, []);
  expect(video.videoReferenceMode).toBe("reference");
});

test("comparison task timing uses terminal timestamps and retains failed model settings", () => {
  const turn = { id: "t", model: "one", images: [], imageTargets: [{ model: "one" }, { model: "two" }] };
  const paid = { id: "paid", settings: { model: "one", prompt: "shared prompt", size: "1024x1024" } };
  const failed = { id: "failed", settings: { model: "two", prompt: "shared prompt", size: "9:16" }, error: "failed" };
  const snapshot = { id: paid.id, status: "success", created_at: "2026-01-01T00:00:00Z", started_at: "2026-01-01T00:00:07Z", completed_at: "2026-01-01T00:00:37Z", updated_at: "2026-01-01T00:03:20Z", data: [{ url: "/images/one" }] };
  const images = studioAgentTaskImages(turn, [paid, failed], [snapshot]);
  expect(images[0].generationDurationMs).toBe(37000);
  expect(images[0].taskStartedAt).toBe(snapshot.started_at);
  expect(images[1]).toMatchObject({ status: "error", model: "two", generationPrompt: "shared prompt" });
  const result = studioAgentTurnResult(turn, { tasks: [paid, failed], targets: [paid.settings, failed.settings], settings: paid.settings }, images);
  expect(result.imageTargets.map(target => target.size)).toEqual(["1024x1024", "9:16"]);
  expect(result.status).toBe("error");
});
