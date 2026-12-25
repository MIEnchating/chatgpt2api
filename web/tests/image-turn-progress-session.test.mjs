import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";

const originalWindow = globalThis.window;
globalThis.window = new EventTarget();

const imageTurnProgress = await import("../src/store/image-turn-progress.ts?auth-session-reset");
const { AUTH_SESSION_CHANGE_EVENT } = await import("../src/lib/auth-session.ts");

afterAll(() => {
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

test("auth session changes clear image turn progress and notify subscribers", () => {
  imageTurnProgress.setImageTurnProgress("conversation-1", "turn-1", {
    message: "Generating",
    startedAt: 123,
  });

  let notifications = 0;
  const unsubscribe = imageTurnProgress.subscribeImageTurnProgress(() => {
    notifications += 1;
  });

  globalThis.window.dispatchEvent(new Event(AUTH_SESSION_CHANGE_EVENT));

  assert.deepEqual(imageTurnProgress.getImageTurnProgressSnapshot("conversation-1"), {});
  assert.equal(notifications, 1);
  unsubscribe();
});

test("unrelated turns do not invalidate another conversation's progress snapshot", () => {
  const { setImageTurnProgress, getImageTurnProgressSnapshot, clearImageTurnProgress } = imageTurnProgress;
  const empty = getImageTurnProgressSnapshot("one");
  setImageTurnProgress("one", "turn", { message: "First" });
  const first = getImageTurnProgressSnapshot("one");
  assert.notEqual(first, empty);
  setImageTurnProgress("two", "turn", { message: "Second" });
  assert.equal(getImageTurnProgressSnapshot("one"), first);
  clearImageTurnProgress("two", "turn");
  assert.equal(getImageTurnProgressSnapshot("one"), first);
  clearImageTurnProgress("one", "turn");
  assert.equal(getImageTurnProgressSnapshot("one"), empty);
});
