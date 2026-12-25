import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { availableNodeTypes, createBlankNode, nodeSpecs } from "../src/app/canvas/canvas-node-specs.ts";
import { CanvasEmptyState } from "../src/app/canvas/canvas-empty-state.tsx";
import { CanvasNodeCreatePalette } from "../src/app/canvas/canvas-workspace-controls.tsx";
import { creationModules } from "../src/lib/creation-modules.ts";
import { canAccessPath } from "../src/lib/auth-session.ts";

test("all canvas creation surfaces share defaults, respecting module and menu restrictions", () => {
  const all = availableNodeTypes([]);
  assert.equal(all.length, 8);
  assert.ok(!all.includes("config"));
  assert.ok(!all.includes("group"));
  const restricted = availableNodeTypes(Object.keys(creationModules));
  assert.deepEqual(restricted, ["text", "image", "video", "audio", "script"]);
  for (const types of [all, restricted]) {
    for (const [Component, connecting] of [[CanvasEmptyState], [CanvasNodeCreatePalette, false], [CanvasNodeCreatePalette, true]]) {
      const markup = renderToStaticMarkup(createElement(Component, {
        types, connecting, point: { x: 0, y: 0 }, viewport: { width: 800, height: 600 }, onCreate() {},
      }));
      assert.ok(!markup.includes("生成配置"));
      for (const type of all) assert.equal(markup.includes(">" + nodeSpecs[type].label + "<"), types.includes(type), type);
    }
  }
  const user = { role: "user", menuPaths: ["/studio"], disabledModules: ["motion"] };
  assert.ok(canAccessPath(user, "/studio"));
  assert.ok(!canAccessPath(user, "/motion"));
  assert.ok(canAccessPath({ ...user, role: "admin" }, "/motion"));
  assert.ok(!canAccessPath({ ...user, menuPaths: [], disabledModules: [] }, "/motion"));
});

test("blank node factories apply only the selected defaults and allocate separate projects", () => {
  const defaults = {
    image: () => ({ generation_size: "1:1", generation_model: "image" }),
    video: () => ({ generation_video_size: "9:16" }),
    audio: () => ({ generation_audio_voice: "voice" }),
    textModel: "text", script: () => ({ shots: [] }),
  };
  const create = type => createBlankNode(type, type + "-1", "now", defaults, { center: { x: 75, y: 85 } });
  for (const type of availableNodeTypes([])) {
    const node = create(type);
    assert.equal(node.type, type);
    assert.equal(node.x + node.width / 2, 75);
    assert.equal(node.y + node.height / 2, 85);
    assert.equal(node.title, nodeSpecs[type].label);
  }
  assert.equal(create("document").document_format, "markdown");
  assert.equal(create("text").font_size, 14);
  assert.equal(create("image").height, 340);
  assert.equal(create("panorama").generation_size, "2:1");
  assert.equal(create("audio").generation_audio_voice, "voice");
  assert.equal(create("script").generation_text_model, "text");
  assert.notEqual(create("script").script_project, create("script").script_project);
});
