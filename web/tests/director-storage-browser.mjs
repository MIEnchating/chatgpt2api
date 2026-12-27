import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.CANVAS_BENCHMARK_URL || "http://127.0.0.1:8002";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/__director-cache", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.route("**/api/canvas?*", route => {
    const { project_id, revision } = route.request().postDataJSON();
    return revision === 0 ? route.fulfill({ status: 409, json: { message: "revision conflict" } })
      : route.fulfill({ json: { projects: [], deleted_director_ids: project_id === "11" ? ["node"] : [] } });
  });
  await page.goto(baseURL + "/__director-cache");
  await page.evaluate(async () => {
    const cache = await import("/src/lib/director-cache.ts");
    localStorage.setItem("storyai-3d-director:node", JSON.stringify({ project: { version: 1, marker: 1 } }));
    localStorage.setItem("storyai-3d-director:bad", "{");
    const descriptor = Object.getOwnPropertyDescriptor(window, "indexedDB");
    Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
    await cache.migrateDirectorScenes();
    if (!localStorage.getItem("storyai-3d-director:node")) throw new Error("lost scene when IndexedDB unavailable");
    Object.defineProperty(window, "indexedDB", descriptor);
    await cache.migrateDirectorScenes();
    window.db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("storyai-3d-director");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    window.read = key => new Promise((resolve, reject) => {
      const request = db.transaction("local_media").objectStore("local_media").get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const store = db.transaction("local_media", "readwrite").objectStore("local_media");
    store.put({ shot: true }, "v1:camera-captures:node");
    store.put(new Blob(["mesh"]), "v1:local-model:node:file");
    window.first = await cache.prepareDirectorCache("1", "node");
    window.second = await cache.prepareDirectorCache("11", "node");
    window.check = async id => [
      (await read("storyai-3d-director:" + id))?.project.marker,
      (await read("v1:camera-captures:" + id))?.shot,
      await (await read("v1:local-model:" + id + ":file"))?.text(),
    ];
    window.api = await import("/src/services/api/canvas.ts");
  });
  const data = [1, true, "mesh"];
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ["storyai-3d-director:bad"]);
  assert.deepEqual(await page.evaluate(() => check(first)), data);
  assert.deepEqual(await page.evaluate(() => check(second)), data);
  await assert.rejects(page.evaluate(() => api.updateCanvasProject({ action: "delete", project_id: "1", revision: 0 })));
  assert.deepEqual(await page.evaluate(() => check(first)), data);
  await page.evaluate(() => api.updateCanvasProject({ action: "delete", project_id: "1", revision: 1 }));
  const missing = [undefined, undefined, undefined];
  assert.deepEqual(await page.evaluate(() => check(first)), missing);
  assert.deepEqual(await page.evaluate(() => check(second)), data);
  assert.deepEqual(await page.evaluate(() => check("node")), data);
  await page.evaluate(() => api.mutateCanvasProjectList({ action: "delete", project_id: "11", revision: 1 }));
  assert.deepEqual(await page.evaluate(() => check(second)), missing);
  assert.deepEqual(await page.evaluate(() => check("node")), missing);
  await page.evaluate(async () => {
    const cache = await import("/src/lib/director-cache.ts");
    const instanceId = await cache.prepareDirectorCache("live", "node");
    window.sceneKey = "storyai-3d-director:" + instanceId;
    const iframe = document.createElement("iframe");
    window.projects = [];
    window.addEventListener("message", event => {
      if (event.source !== iframe.contentWindow) return;
      if (event.data.type === "storyai:director-project-changed") projects.push(event.data.payload.project);
      if (event.data.type === "storyai:director-ready") {
        iframe.contentWindow.postMessage({ type: "storyai:director-session", payload: { instanceId, theme: "light" } }, location.origin);
      }
    });
    iframe.src = "/director/index.html?instanceId=" + encodeURIComponent(instanceId);
    document.body.appendChild(iframe);
  });
  await page.waitForFunction(() => projects.length > 0);
  await page.evaluate(async () => {
    const frame = document.querySelector("iframe");
    const snapshot = await read(sceneKey);
    frame.remove();
    snapshot.project.scene.backgroundColor = "#123456";
    const store = db.transaction("local_media", "readwrite").objectStore("local_media");
    store.put(snapshot, sceneKey);
    document.body.appendChild(frame);
  });
  await page.waitForFunction(() => projects.length > 1);
  assert.equal(await page.evaluate(() => projects.at(-1).scene.backgroundColor), "#123456");
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ["storyai-3d-director:bad"]);
  assert.deepEqual(errors, []);
  console.log("PASS director migration, scoped media, failed deletion, both project deletion routes and embedded scene persistence");
} finally {
  await browser.close();
}
