import assert from "node:assert/strict";
import test from "node:test";

import {
  clearAuthenticatedImageCache,
  fetchAuthenticatedImageBlob,
  fetchCachedAuthenticatedImage,
  getCachedAuthenticatedImageByteSize,
  releaseCachedAuthenticatedImage,
  resolveImageRequestURL,
} from "../src/lib/authenticated-image.ts";

test("managed image URLs use the current API origin when no separate API URL is configured", () => {
  const originalWindow = globalThis.window;
  globalThis.window = { location: { href: "http://127.0.0.1:8002/canvas/example" } };
  try {
    assert.equal(resolveImageRequestURL("http://public.example:8002/images/example.png?size=original"), "http://127.0.0.1:8002/images/example.png?size=original");
    assert.equal(resolveImageRequestURL("/image-thumbnails/example.webp"), "http://127.0.0.1:8002/image-thumbnails/example.webp");
    assert.equal(resolveImageRequestURL("https://external.example/photo.png"), "https://external.example/photo.png");
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test("image downloads and editors reuse the cached original Blob without another request", async () => {
  const originalFetch = globalThis.fetch;
  const blob = new Blob(["original pixels"], { type: "image/png" });
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return { ok: true, blob: async () => blob };
  };
  clearAuthenticatedImageCache();
  let displayed;
  try {
    displayed = await fetchCachedAuthenticatedImage("/images/reused-original.png");
    assert.equal(await fetchAuthenticatedImageBlob("/images/reused-original.png"), blob);
    assert.equal(await fetchAuthenticatedImageBlob("/images/reused-original.png"), blob);
    assert.equal(requests, 1);
  } finally {
    if (displayed) releaseCachedAuthenticatedImage(displayed.key);
    clearAuthenticatedImageCache();
    globalThis.fetch = originalFetch;
  }
});

test("cancelled image operations reject even when the original is already cached", async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return { ok: true, blob: async () => new Blob(["cached image"]) };
  };
  clearAuthenticatedImageCache();
  let displayed;
  try {
    displayed = await fetchCachedAuthenticatedImage("/images/cancelled-original.png");
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(fetchAuthenticatedImageBlob("/images/cancelled-original.png", controller.signal), { name: "AbortError" });
    assert.equal(requests, 1);
  } finally {
    if (displayed) releaseCachedAuthenticatedImage(displayed.key);
    clearAuthenticatedImageCache();
    globalThis.fetch = originalFetch;
  }
});

test("clearing the image cache prevents downloads from reusing a previous session Blob", async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => ({ ok: true, blob: async () => new Blob([`session ${++requests}`]) });
  clearAuthenticatedImageCache();
  try {
    const oldImage = await fetchCachedAuthenticatedImage("/images/session-original.png");
    clearAuthenticatedImageCache();
    releaseCachedAuthenticatedImage(oldImage.key);
    assert.equal(await (await fetchAuthenticatedImageBlob("/images/session-original.png")).text(), "session 2");
    assert.equal(requests, 2);
  } finally {
    clearAuthenticatedImageCache();
    globalThis.fetch = originalFetch;
  }
});

test("a newly fetched image is retained before cache capacity trimming", async () => {
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let nextObjectURL = 0;

  globalThis.fetch = async () => ({
    ok: true,
    blob: async () => new Blob(["x"], { type: "image/png" }),
  });
  URL.createObjectURL = () => `blob:cached-image-${nextObjectURL++}`;
  URL.revokeObjectURL = () => {};
  clearAuthenticatedImageCache();

  const retained = [];
  try {
    for (let index = 0; index <= 320; index += 1) {
      retained.push(await fetchCachedAuthenticatedImage(`/images/cache-${index}.png`));
    }

    assert.equal(retained.length, 321);
    assert.equal(retained[320].objectURL, "blob:cached-image-320");
  } finally {
    for (const image of retained) {
      releaseCachedAuthenticatedImage(image.key);
    }
    clearAuthenticatedImageCache();
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test("releasing an image from a cleared cache does not release a new session image", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, blob: async () => new Blob(["image"]) });
  clearAuthenticatedImageCache();
  const retained = [];
  try {
    const oldImage = await fetchCachedAuthenticatedImage("/images/shared.png");
    clearAuthenticatedImageCache();
    retained.push(await fetchCachedAuthenticatedImage("/images/shared.png"));
    releaseCachedAuthenticatedImage(oldImage.key);
    for (let index = 0; index < 320; index += 1) {
      retained.push(await fetchCachedAuthenticatedImage(`/images/new-${index}.png`));
    }
    assert.equal(getCachedAuthenticatedImageByteSize("/images/shared.png"), 5);
  } finally {
    for (const entry of retained) releaseCachedAuthenticatedImage(entry.key);
    clearAuthenticatedImageCache();
    globalThis.fetch = originalFetch;
  }
});

test("concurrent new URLs stay reserved until both cache waiters retain them", async () => {
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const revokedURLs = [];
  let nextObjectURL = 0;

  globalThis.fetch = async () => ({
    ok: true,
    blob: async () => new Blob(["x"], { type: "image/png" }),
  });
  URL.createObjectURL = () => `blob:concurrent-image-${nextObjectURL++}`;
  URL.revokeObjectURL = (url) => revokedURLs.push(url);
  clearAuthenticatedImageCache();

  const retained = [];
  try {
    for (let index = 0; index < 320; index += 1) {
      retained.push(await fetchCachedAuthenticatedImage(`/images/retained-${index}.png`));
    }

    const firstPending = fetchCachedAuthenticatedImage("/images/concurrent-a.png");
    const secondPending = fetchCachedAuthenticatedImage("/images/concurrent-b.png");
    const [first, second] = await Promise.all([firstPending, secondPending]);
    retained.push(first, second);

    assert.equal(first.objectURL, "blob:concurrent-image-320");
    assert.equal(second.objectURL, "blob:concurrent-image-321");
  } finally {
    for (const image of retained) {
      releaseCachedAuthenticatedImage(image.key);
    }
    clearAuthenticatedImageCache();
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }

  assert.equal(revokedURLs.length, 322);
  assert.equal(new Set(revokedURLs).size, 322);
});

test("explicit image reload bypasses cached pixels while preserving URL, authentication and cancellation", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, blob: async () => new Blob([`pixels-${requests.length}`]) };
  };
  clearAuthenticatedImageCache();
  let retained;
  try {
    const src = "/images/reload.png?signature=fixture";
    retained = await fetchCachedAuthenticatedImage(src);
    const controller = new AbortController();
    const fresh = await fetchAuthenticatedImageBlob(src, controller.signal, true);
    assert.equal(await fresh.text(), "pixels-2");
    assert.equal(requests.length, 2);
    assert.equal(requests[1].url, requests[0].url);
    assert.equal(requests[1].options.credentials, "include");
    assert.equal(requests[1].options.cache, "reload");
    assert.equal(requests[1].options.signal, controller.signal);
    controller.abort();
    await assert.rejects(fetchAuthenticatedImageBlob(src, controller.signal, true), { name: "AbortError" });
    assert.equal(requests.length, 2);
  } finally {
    if (retained) releaseCachedAuthenticatedImage(retained.key);
    clearAuthenticatedImageCache();
    globalThis.fetch = originalFetch;
  }
});
