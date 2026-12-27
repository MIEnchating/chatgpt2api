import assert from "node:assert/strict";
import { afterEach, test } from "bun:test";
import { getPreferredColorTheme, saveColorTheme } from "../src/lib/theme.ts";
import { migrateBrowserPreferences, readBrowserPreference, writeBrowserPreference } from "../src/lib/browser-preferences.ts";
import { purgeDeprecatedBrowserPersistence } from "../src/lib/deprecated-browser-persistence.ts";
import { activeStudioConversation, storeActiveStudioConversation } from "../src/store/image-conversations.ts";

const previous = globalThis.window;
afterEach(() => { globalThis.window = previous; });

function browser(entries = []) {
  const values = new Map(entries);
  globalThis.window = { localStorage: {
    get length() { return values.size; },
    key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  } };
  return values;
}

test("merge UI preferences once, preserving pins, accounts and unrelated keys", () => {
  const values = browser([
    ["chatgpt2api:studio-sidebar:a", '{"pinnedIds":["one"],"unreadIds":[]}'],
    ["chatgpt2api:studio-sidebar:b", '{"pinnedIds":[],"unreadIds":[]}'],
    ["chatgpt2api:navigation-pins:b", '["/logs"]'],
    ["chatgpt2api:image_active_conversation_id", "previous"],
    ["chatgpt2api:video_last_seconds", "20"],
    ["yunmian-canvas-side-panel", '{"open":true}'],
    ["chatgpt2api:color-theme", "dark"], ["canvas-agent-draft:project", "draft"], ["baseConfig", "other"],
  ]);
  for (let i = 0; i < 2; ++i) { migrateBrowserPreferences(); purgeDeprecatedBrowserPersistence(); }
  assert.equal(activeStudioConversation("a"), "previous");
  assert.equal(activeStudioConversation("b"), null);
  storeActiveStudioConversation("b", "two");
  storeActiveStudioConversation("a", null);
  assert.equal(activeStudioConversation("a"), null);
  assert.equal(activeStudioConversation("b"), "two");
  assert.deepEqual([...values.keys()].sort(), ["baseConfig", "chatgpt2api:ui"]);
  assert.equal(getPreferredColorTheme(), "dark");
  saveColorTheme("light");
  assert.equal(readBrowserPreference("colorTheme"), "light");
  values.set("chatgpt2api:color-theme", "dark");
  migrateBrowserPreferences();
  assert.equal(getPreferredColorTheme(), "light");
  assert.equal(values.has("chatgpt2api:color-theme"), false);
  assert.deepEqual(readBrowserPreference("studio-sidebar:a").pinnedIds, ["one"]);
  assert.equal(readBrowserPreference("studio-sidebar:b"), undefined);
  assert.deepEqual(readBrowserPreference("navigation-pins:b"), ["/logs"]);
  assert.deepEqual(readBrowserPreference("canvasPanel"), {open: true});
});

test("blocked storage and quota exhaustion preserve original UI data", () => {
  const values = browser([["chatgpt2api:navigation-pins:b", '["/logs"]'], ["chatgpt2api:color-theme", "dark"]]);
  window.localStorage.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
  migrateBrowserPreferences();
  assert.equal(values.get("chatgpt2api:navigation-pins:b"), '["/logs"]');
  assert.equal(values.get("chatgpt2api:color-theme"), "dark");
  assert.equal(writeBrowserPreference("canvasPanel", {open: true}), false);
  Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError"); } });
  assert.equal(activeStudioConversation("a"), null);
  assert.doesNotThrow(() => storeActiveStudioConversation("a", null));
  assert.equal(writeBrowserPreference("canvasPanel", {}), false);
});
