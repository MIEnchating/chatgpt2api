import { expect, test } from "bun:test";
import { prepareImageEditReferences } from "../src/lib/image-edit-references.ts";

test("Chat and Responses reuse remote references in mixed input order", async () => {
  for (const mode of ["chat", "responses"]) {
    const fetched = [];
    const refs = await prepareImageEditReferences([
      "https://cdn.example.com/a.png", "/api/files/private/content", "https://cdn.example.com/c.png",
    ], mode, undefined, async (url) => { fetched.push(url); return new Blob(["png"], { type: "image/png" }); });
    expect(fetched).toEqual(["/api/files/private/content"]);
    expect(refs[0]).toBe("https://cdn.example.com/a.png");
    expect(refs[1]).toBeInstanceOf(File);
    expect(refs[2]).toBe("https://cdn.example.com/c.png");
  }
});

test("Images mode uploads every reference; private and authenticated URLs are never forwarded", async () => {
  for (const [mode, urls] of [
    ["images", ["https://cdn.example.com/a.png"]],
    ["responses", ["http://127.0.0.1/a.png", "https://app.example.com/api/files/private/content"]],
  ]) {
    const fetched = [];
    const refs = await prepareImageEditReferences(urls, mode, undefined, async (url) => { fetched.push(url); return new Blob(["png"], { type: "image/png" }); });
    expect(fetched).toEqual(urls);
    expect(refs.every((ref) => ref instanceof File)).toBe(true);
  }
});

test("cancelled preparation cannot submit references", async () => {
  const controller = new AbortController();
  await expect(prepareImageEditReferences(["/api/files/a/content"], "chat", controller.signal, async () => {
    controller.abort();
    return new Blob(["png"], { type: "image/png" });
  })).rejects.toThrow();
});

test("inline edit references are persisted before use and repeated inputs share one upload", async () => {
  const { persistImageEditReferences } = await import('../src/lib/image-edit-references.ts');
  const calls = [];
  const signal = new AbortController().signal;
  const inline = 'data:image/png;base64,' + 'A'.repeat(6000);
  const result = await persistImageEditReferences([inline, '/api/files/original/content', inline, 'blob:mask'], signal, async (input, currentSignal) => {
    calls.push(input);
    expect(currentSignal).toBe(signal);
    return { url: `/api/files/reference-${calls.length}/content` };
  });
  expect(calls).toEqual([inline, 'blob:mask']);
  expect(result).toEqual(['/api/files/reference-1/content','/api/files/original/content','/api/files/reference-1/content','/api/files/reference-2/content']);
});

test("failed or cancelled reference uploads do not return temporary references", async () => {
  const { persistImageEditReferences } = await import('../src/lib/image-edit-references.ts');
  const controller = new AbortController();
  await expect(persistImageEditReferences(['data:image/png;base64,AA=='], controller.signal, async () => { throw new Error('upload failed'); })).rejects.toThrow('upload failed');
  await expect(persistImageEditReferences(['blob:mask'], controller.signal, async () => ({ url:'blob:unpersisted' }))).rejects.toThrow('参考图未保存');
  await expect(persistImageEditReferences(['blob:mask'], controller.signal, async () => { controller.abort(); return { url:'/api/files/late/content' }; })).rejects.toThrow();
});
