import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const groups = [
    { id: "brand", name: "品牌短片", assetKeys: ["self:a"] },
    { id: "scene", name: "场景", parentId: "brand", assetKeys: ["self:a", "self:b"] },
    { id: "night", name: "夜景", parentId: "scene", assetKeys: ["self:c"] },
    { id: "backup", name: "备选", assetKeys: ["self:d"] },
  ];
  const assets = ["清晨的站台", "海边公路", "城市夜景", "片尾字幕"].map((title, index) => ({
    id: "abcd"[index], title, kind: "text", content: title, tags: [], visibility: "private", owned: true,
    createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  }));
  const writes = [];
  await page.route(url => /^\/(api|auth)\//.test(url.pathname), async route => {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    let json = { items: [], config: {}, preferences: {} };
    if (pathname === "/auth/session") json = { credential_id: "mock-folder", role: "admin", subject_id: "asset-review", name: "资产目录验证", menus: [] };
    if (pathname === "/api/profile/assets" && !search) json = { items: assets };
    if (pathname === "/api/profile/asset-groups") {
      if (request.method() !== "GET") {
        const body = request.postDataJSON();
        writes.push(body);
        if (request.method() === "POST") groups.push({ ...body, assetKeys: body.add });
        if (request.method() === "PATCH") Object.assign(groups.find(group => group.id === body.id), body);
      }
      json = { items: groups };
    }
    await route.fulfill({ json });
  });
  await page.goto((process.env.CANVAS_REVIEW_URL || "http://127.0.0.1:8002") + "/assets");
  const button = name => page.getByRole("button", { name, exact: true });
  const menu = name => page.getByRole("menuitem", { name, exact: true });
  const dialog = page.getByRole("dialog");
  await button("品牌短片").click();
  await button("查看资产 城市夜景").waitFor();
  assert.equal(await page.locator("[data-asset-card]").count(), 3);
  await button("收起子标签“品牌短片”").click();
  assert.equal(await button("场景").count(), 0);
  await button("展开子标签“品牌短片”").click();
  await button("场景").click();
  await page.getByRole("heading", { name: "品牌短片 / 场景" }).waitFor();
  assert.equal(await page.locator("[data-asset-card]").count(), 3);
  await page.mouse.move(800, 800);
  await page.screenshot({ path: "../assets/asset-group-tree.png" });
  await button("标签“场景”的操作").click();
  await menu("编辑标签").click();
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: "备选" }).waitFor();
  assert.deepEqual(await page.getByRole("option").allTextContents(), ["顶层", "品牌短片", "备选"]);
  await page.getByRole("option", { name: "备选" }).click();
  await dialog.getByRole("button", { name: "保存" }).click();
  await page.getByRole("heading", { name: "备选 / 场景" }).waitFor();
  assert.equal(writes[0].parentId, "backup");
  await button("标签“场景”的操作").click();
  await menu("新建子标签").click();
  await dialog.getByRole("textbox").fill("雨天");
  assert.equal(await dialog.getByRole("combobox").textContent(), "备选 / 场景");
  await dialog.getByRole("button", { name: "保存" }).click();
  await page.getByRole("heading", { name: "备选 / 场景 / 雨天" }).waitFor();
  assert.equal(writes[1].parentId, "scene");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("展开资料分类").click();
  await button("雨天").waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("Asset tree filtering, collapse, move, creation and mobile layout passed");
} finally {
  await browser.close();
}
