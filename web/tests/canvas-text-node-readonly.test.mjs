import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const engineSource = readFileSync(new URL("../src/app/canvas/canvas-engine.tsx", import.meta.url), "utf8");
const renderersSource = readFileSync(new URL("../src/app/canvas/canvas-node-renderers.tsx", import.meta.url), "utf8");
const textNodeSource = readFileSync(new URL("../src/app/canvas/canvas-text-node.tsx", import.meta.url), "utf8");
const pageSource = readFileSync(new URL("../src/app/canvas/page.tsx", import.meta.url), "utf8");

test("text nodes render content without an inline editor", () => {
  assert.match(renderersSource, /<CanvasTextNode/);
  assert.match(textNodeSource, /text \|\| <span[^>]*>等待生成结果/);
  assert.doesNotMatch(engineSource, /CanvasResourceMentionTextarea/);
  assert.doesNotMatch(engineSource, /contentEditable/);
});

test("text generation input stays separate from the read-only result", () => {
  const panelSource = textNodeSource.slice(textNodeSource.indexOf("export function CanvasTextPromptPanel"));
  assert.match(panelSource, /aria-label="文本生成要求"/);
  assert.match(panelSource, /const content = node\.composer_content \|\| ""/);
  assert.match(panelSource, /value=\{content\}/);
  assert.match(pageSource, /<CanvasTextPromptPanel/);
  assert.match(pageSource, /onPromptChange=\{\(value, commit\) => updateNodeComposerContent\(node\.id, value, commit\)\}/);
  assert.doesNotMatch(panelSource, /onPromptChange.*node\.prompt/);
});
