import assert from "node:assert/strict";
import test from "node:test";

import { consumePromptForWorkbench, stagePromptForWorkbench } from "../src/app/prompt-library/prompt-handoff.ts";

function memorySessionStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

test("library handoff preserves only the chosen text and images, once", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { sessionStorage: memorySessionStorage() };
  try {
    const images = ["https://example.test/one.png", "https://example.test/two.png"];
    for (const selection of [
      { prompt: "studio product photo", referenceImageUrls: [] },
      { prompt: "", referenceImageUrls: images },
      { prompt: "studio product photo", referenceImageUrls: images },
    ]) {
      assert.equal(stagePromptForWorkbench(selection, "session-a"), true);
      assert.deepEqual(consumePromptForWorkbench("session-a"), selection);
      assert.equal(consumePromptForWorkbench("session-a"), null);
    }
  } finally {
    globalThis.window = previousWindow;
  }
});

test("invalid or incomplete image selections do not partially replace draft content", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { sessionStorage: memorySessionStorage() };
  try {
    for (const selection of [
      { prompt: " ", referenceImageUrls: [] },
      { prompt: "example", referenceImageUrls: [null] },
      { prompt: "example", referenceImageUrls: ["image.png", " "] },
    ]) {
      stagePromptForWorkbench(selection, "session-a");
      assert.equal(consumePromptForWorkbench("session-a"), null);
    }
  } finally {
    globalThis.window = previousWindow;
  }
});

test("prompt library handoff cannot cross authenticated sessions", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { sessionStorage: memorySessionStorage() };
  try {
    stagePromptForWorkbench({ prompt: "private prompt", referenceImageUrls: [] }, "session-a");
    assert.equal(consumePromptForWorkbench("session-b"), null);
    assert.equal(consumePromptForWorkbench("session-a"), null);
  } finally {
    globalThis.window = previousWindow;
  }
});

test("prompt handoff reports blocked storage and quota exhaustion to its caller", () => {
  const previousWindow = globalThis.window;
  try {
    for (const browser of [
      { get sessionStorage() { throw new DOMException("Storage access denied", "SecurityError"); } },
      { sessionStorage: { setItem() { throw new DOMException("Storage is full", "QuotaExceededError"); } } },
    ]) {
      globalThis.window = browser;
      assert.equal(stagePromptForWorkbench({ prompt: "Draw a product", referenceImageUrls: [] }, "session-a"), false);
    }
  } finally {
    globalThis.window = previousWindow;
  }
});

test("unreadable handoffs do not interrupt workbench initialization", () => {
  const previousWindow = globalThis.window;
  try {
    for (const browser of [
      { get sessionStorage() { throw new DOMException("Storage access denied", "SecurityError"); } },
      { sessionStorage: { getItem() { throw new DOMException("Storage access denied", "SecurityError"); } } },
      { sessionStorage: { getItem: () => "{}", removeItem() { throw new DOMException("Storage access denied", "SecurityError"); } } },
    ]) {
      globalThis.window = browser;
      assert.equal(consumePromptForWorkbench("session-a"), null);
    }
  } finally {
    globalThis.window = previousWindow;
  }
});
