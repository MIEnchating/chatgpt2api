import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const base = process.env.CANVAS_BROWSER_URL || "http://127.0.0.1:8002";
const page = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"], viewport: { width: 1400, height: 870 } });
const errors = [], network = [];
const node = (id, title, x, format, source) => ({ id, title, type: "document", document_format: format, document_source: source, x, y: 210, width: 400, height: 270, scale_x: 1, scale_y: 1 });
const html = '<section style="background:#16263b;color:white;padding:24px;border-radius:14px"><small style="color:#8cd5d4">FIELD NOTES　/　01</small><h1 style="font-size:30px;margin:20px 0">海岸线观察计划</h1><p>{{input}}</p></section>';
let doc = {
  id: "canvas-content-fixture", version: 1, revision: 1, title: "海岸线观察计划", background: "dots",
  nodes: [
    node("markdown", "拍摄清单", 55, "markdown", "## 清晨的海岸\n\n- **06:20**　雾中的远山\n- **06:45**　潮水与礁石\n- **07:10**　渔船归港\n\n> 使用自然光，保留水面的反光。"),
    node("html", "封面排版", 500, "html", html),
    node("svg", "配色与构图", 945, "svg", '<svg viewBox="0 0 400 270"><rect width="400" height="270" fill="#f9e7c9"/><circle cx="267" cy="90" r="54" fill="#ef8860"/><path fill="#6eb5b0" d="M0 162L90 100L212 175L340 125L400 160V270H0Z"/><path fill="#24586a" d="M0 180Q90 150 200 198T400 186V270H0Z"/><path stroke="#fff" fill="none" d="M15 222Q100 198 184 224T385 222"/></svg>'),
    { id: "input", title: "上游文案", type: "text", prompt: "沿着潮水退去的方向，记录清晨第一束光。", x: 55, y: 580, width: 320, height: 100, scale_x: 1, scale_y: 1 },
  ],
  connections: [{ id: "edge", from_node_id: "input", to_node_id: "html" }], viewport: { x: 0, y: 0, zoom: 1 }, agent_sessions: [], agent_panel: { open: false, width: 400, mode: "docked" }
};
page.setDefaultTimeout(16000);
page.on("pageerror", error => errors.push(error.message));
await page.route("**/*", async route => {
  const req = route.request(), url = new URL(req.url());
  if (url.origin !== new URL(base).origin) { network.push(url.host); return route.abort(); }
  if (!/^\/(api|auth)\//.test(url.pathname)) return route.continue();
  let json = { items: [], config: {}, preferences: {}, data: [] };
  if (url.pathname === "/auth/session") json = { credential_id: "fixture", role: "admin", subject_id: "content-test", name: "内容验证", menus: [] };
  if (url.pathname === "/api/model-config") json = { config: { text_models: [], image_models: [], video_models: [], audio_models: [], video_model_contracts: [], image_model_definitions: [] } };
  if (url.pathname === "/api/canvas") {
    if (req.method() === "PUT") doc = { ...req.postDataJSON(), revision: doc.revision + 1 };
    json = { document: doc, projects: [{ id: doc.id, title: doc.title, revision: doc.revision }], active_project_id: doc.id };
  }
  return route.fulfill({ json });
});
try {
  await page.goto(base + "/canvas/content-fixture");
  const frame = page.frameLocator('iframe[title="HTML 静态预览"]');
  await frame.getByText(doc.nodes[3].prompt).waitFor();
  assert.equal(await page.locator("iframe[title]").first().getAttribute("sandbox"), "");
  await page.waitForFunction(() => document.querySelector('img[alt="SVG 预览"]')?.naturalWidth > 0);
  await page.locator('[data-node-id="markdown"] h2').waitFor();
  await page.locator('[data-node-id="html"]').click();
  const editor = page.getByLabel("内容源码");
  if (!(await editor.isVisible())) await page.getByRole("button", { name: "源码", exact: true }).click();
  await editor.waitFor();
  await page.screenshot({ path: "../assets/canvas-content-nodes.png" });
  await editor.fill('<img src="https://test.invalid/a">');
  await page.getByText(/未保存，/).waitFor();
  await editor.fill("<p>{{input}}</p>");
  await frame.locator("p").waitFor();
  await page.getByRole("button", { name: "预览", exact: true }).click();
  await page.getByRole("button", { name: "复制源码", exact: true }).click();
  await page.waitForFunction(() => navigator.clipboard.readText().then(value => value === "<p>{{input}}</p>"));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载源码" }).click();
  const file = await download;
  assert.equal(file.suggestedFilename(), "封面排版.html");
  assert.equal(await readFile(await file.path(), "utf8"), "<p>{{input}}</p>");
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await frame.getByRole("heading", { name: "海岸线观察计划" }).waitFor();
  await page.getByRole("button", { name: "重做", exact: true }).click();
  await frame.getByRole("heading").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "添加节点" }).click();
  await page.getByRole("button", { name: /内容.*Markdown/ }).click();
  await editor.fill("## 新内容\n\n<mark>正文</mark>\n\n![图片](https://test.invalid/a)");
  await page.locator('[data-node-id^="document-"] h2').waitFor();
  assert.equal(await page.locator('[data-node-id^="document-"] img').count(), 0);
  assert.equal(await page.locator('[data-node-id^="document-"] mark').count(), 0);
  await page.getByRole("combobox", { name: "内容格式" }).click();
  await page.getByRole("option", { name: "SVG" }).click();
  await editor.fill('<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>');
  await page.waitForFunction(() => document.querySelector('[data-node-id^="document-"] img')?.naturalWidth > 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-node-id="markdown"]').click();
  if (!(await editor.isVisible())) await page.getByRole("button", { name: "源码", exact: true }).click();
  await page.getByRole("button", { name: "放大输入框" }).click();
  await page.getByRole("dialog").getByLabel("内容源码").waitFor();
  const box = await editor.boundingBox();
  assert.ok(box.width >= 250 && box.x + box.width <= 390);
  await page.screenshot({ path: "../assets/canvas-content-mobile.png" });
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "预览" }).click();
  await dialog.getByRole("heading", { name: "清晨的海岸" }).waitFor();
  await dialog.getByRole("button", { name: "源码" }).click();
  await page.getByRole("button", { name: "还原输入框" }).click();
  await page.waitForTimeout(1400);
  assert.equal(doc.nodes.at(-1).document_format, "svg");
  assert.match(doc.nodes.at(-1).document_source, /circle/);
  await page.setViewportSize({ width: 1400, height: 870 });
  doc.nodes.find(item => item.id === "input").prompt = "<b>仅作文字</b>";
  await page.reload();
  await frame.getByText("<b>仅作文字</b>", { exact: true }).waitFor();
  assert.equal(await frame.locator("b").count(), 0);
  assert.equal(await page.locator('[data-node-id^="document-"] img').count(), 1);
  assert.deepEqual(errors, []);
  assert.ok(!network.includes("test.invalid"));
  console.log("Content node creation, three previews, editing, download, mobile, save and isolation passed.");
} catch (error) {
  console.log(errors, network, (await page.locator("body").innerText()).slice(-450));
  await page.screenshot({ path: "/tmp/content-error.png" });
  throw error;
} finally {
  await browser.close();
}
