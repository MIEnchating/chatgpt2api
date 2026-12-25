import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMediaFile } from "../src/lib/media-file.ts";
import { prepareCanvasMediaFiles } from "../src/app/canvas/canvas-media-import.ts";

test("missing media MIME types are inferred without changing file content or metadata", async () => {
  for (const [name, type] of [["照片.JPG", "image/jpeg"], ["cover.png", "image/png"], ["shot.mp4", "video/mp4"], ["voice.wav", "audio/wav"], ["voice.m4a", "audio/mp4"]]) {
    for (const missingType of ["", "application/octet-stream"]) {
      const source = new File(["fixture-media"], name, { type: missingType, lastModified: 12345 });
      const result = normalizeMediaFile(source);
      assert.equal(result.type, type);
      assert.equal(result.name, name);
      assert.equal(result.lastModified, source.lastModified);
      assert.equal(result.size, source.size);
      assert.equal(await result.text(), await source.text());
    }
  }
});

test("explicit types and unknown extensions are preserved", () => {
  for (const file of [new File(["png"], "cover.jpg", { type: "image/png" }), new File(["document"], "notes.png", { type: "text/plain" }), new File(["unknown"], "notes.txt"), new File(["unknown"], "png")]) {
    assert.equal(normalizeMediaFile(file), file);
  }
});

test("mixed imports preserve supported ordering and report every skipped filename", () => {
  const { files, skipped } = prepareCanvasMediaFiles([
    new File(["image"], "cover.png"), new File(["text"], "notes.txt"),
    new File(["video"], "shot.MOV", { type: "application/octet-stream" }),
    new File(["image"], "wrong.png", { type: "text/plain" }),
    new File(["audio"], "voice.mp3"), new File(["video"], "unsupported.webm"),
  ]);
  assert.deepEqual(files.map((file) => [file.name, file.type]), [["cover.png", "image/png"], ["shot.MOV", "video/quicktime"], ["voice.mp3", "audio/mpeg"]]);
  assert.deepEqual(skipped, ["notes.txt", "wrong.png", "unsupported.webm"]);
  assert.deepEqual(prepareCanvasMediaFiles([new File(["text"], "notes.txt")]).files, []);
});
