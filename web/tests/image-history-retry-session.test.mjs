import assert from "node:assert/strict";
import { test, spyOn } from "bun:test";
import * as historyAPI from "../src/services/api/image-conversations.ts";
import { clearVerifiedAuthSession, setVerifiedAuthSession } from "../src/lib/session.ts";
import * as api from "../src/lib/api.ts";
import { motionTurnFields } from "../src/lib/motion.ts";
import { videoGenerationTaskRequestBody } from "../src/lib/video-request-normalizer.ts";
import { createStudioTaskSubmitter } from "../src/app/image/studio-task-submission.ts";

test("saving and reloading a motion turn submits HyperFrames with a text model", async () => {
  const originalWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const history = await import("../src/store/image-conversations.ts?motion-roundtrip");
  let item;
  const merge = spyOn(historyAPI, "mergeImageConversationHistory").mockImplementation(async ([snapshot]) => {
    item = JSON.parse(JSON.stringify(snapshot));
    return { accepted: true, id: item.id, revision: item.revision };
  });
  const fetch = spyOn(historyAPI, "fetchImageConversationHistoryItem").mockImplementation(async () => ({ item }));
  const send = spyOn(api, "createVideoGenerationTask").mockResolvedValue({ id: "render", status: "queued" });
  try {
    await setVerifiedAuthSession({ key: "motion", role: "user", subjectId: "motion", name: "Test", menuPaths: ["/studio"], apiPermissions: [], menus: [] });
    const motion = { count: 1, fps: 60, volume: 0, bpm: 120, style: "studio", transition: "cut", font: "sans-serif", music: "pulse",
      scenes: [{ shape: "silk", title: "", caption: "", color: "#ffaa22", note: 0,
        camera: [-8, 14, 1.04], weave: [8, 0, 0], cues: [0, 0.45, 0.8] }] };
    const turn = {
      id: "turn", mode: "video", videoRenderer: "hyperframes", model: "gpt-6.3-astra",
      prompt: "动效", ...motionTurnFields({ size: "16:9", seconds: 30, resolution: "1080p", audio: false, options: motion }),
      images: [{ id: "out", taskId: "render", status: "loading", mediaType: "video" }],
    };
    await history.saveImageConversation({ id: "demo", revision: 1, title: "Demo", turns: [turn] });
    const saved = await history.getImageConversation("demo");
    const submit = createStudioTaskSubmitter({
      conversationId: "demo", turn: saved.turns[0], image: {}, videoReferenceURLs: [],
      assertDispatchAllowed() {}, isSessionCurrent: () => true,
    });
    const result = await submit([{ taskId: "render", count: 1 }]);
    assert.deepEqual(result.failed, []);
    assert.equal(send.mock.calls.length, 1);
    const body = videoGenerationTaskRequestBody(send.mock.calls[0][0]);
    assert.equal(body.client_task_id, "render");
    assert.equal(body.renderer, "hyperframes");
    assert.equal(body.model, turn.model);
    assert.equal(body.seconds, 30);
    assert.equal(body.resolution, "1080p");
    assert.equal(body.generate_audio, false);
    assert.deepEqual(JSON.parse(JSON.stringify(body.motion)), motion);
  } finally {
    await clearVerifiedAuthSession();
    send.mockRestore();
    fetch.mockRestore();
    merge.mockRestore();
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test("a history retry after account switch must not send the previous account snapshot", async () => {
  const originalWindow = globalThis.window;
  const originalTimeout = globalThis.setTimeout;
  globalThis.window = new EventTarget();
  const history = await import("../src/store/image-conversations.ts?retry-session-review");
  let resumeRetry;
  let retryStarted;
  const waiting = new Promise((resolve) => { retryStarted = resolve; });
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay !== 500) return originalTimeout(callback, delay, ...args);
    resumeRetry = () => callback(...args);
    retryStarted();
    return 0;
  };
  const requests = [];
  const merge = spyOn(historyAPI, "mergeImageConversationHistory").mockImplementation(async (items) => {
    requests.push(items);
    if (requests.length === 1) throw Object.assign(new Error("temporarily unavailable"), { status: 503 });
    return { accepted: true, id: items[0].id, revision: items[0].revision };
  });
  const session = (key) => ({
    key, role: "user", subjectId: key, name: key, provider: "local",
    creationConcurrentLimit: 1, creationRpmLimit: 1, menuPaths: [], apiPermissions: [], menus: [],
  });
  try {
    await setVerifiedAuthSession(session("previous-account"));
    const save = history.saveImageConversationCoalesced({
      id: "previous-private-conversation", revision: 1, title: "Private draft",
      createdAt: "2026-09-07T00:00:00Z", updatedAt: "2026-09-07T00:00:00Z", turns: [],
    });
    const rejected = assert.rejects(save, (error) => error.code === "IMAGE_CONVERSATION_SCOPE_CHANGED");
    await waiting;
    await setVerifiedAuthSession(session("current-account"));
    resumeRetry();
    await rejected;
    assert.equal(requests.length, 1, "old account data was retried using the new session");
  } finally {
    await clearVerifiedAuthSession();
    merge.mockRestore();
    globalThis.setTimeout = originalTimeout;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});
