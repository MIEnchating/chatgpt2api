import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const baseURL = process.env.CANVAS_BENCHMARK_URL || "http://127.0.0.1:8002";

async function verifySeries(reviewRequired) {
  const page = await browser.newPage();
  const title = reviewRequired ? "人工审核系列" : "自动生成系列";
  const model = "gpt-image-1.5";
  const textModel = "gpt-5.2";
  const config = { text_models: [textModel], image_models: [model], video_models: [], audio_models: [] };
  const workflow = {
    id: "series-fixture", name: title, scope: "private", mode: "multi_image_series",
    variables: [], template_references: [],
    series_config: { target_count: "2", review_required: reviewRequired, concurrency: "2", prompt_model: textModel },
    config: { model, image_model: model, text_model: textModel, api_mode: "images", prompt_template: "为台灯制作一组产品图" },
  };
  const imageRequests = [];
  let plans = 0;
  let releasePlan;
  const secondPlan = new Promise((resolve) => { releasePlan = resolve; });
  const tasks = new Map();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(url => /^\/(api|auth)\//.test(url.pathname), async route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    let json = { items: [] };
    if (pathname === "/auth/session") json = { credential_id: "series-fixture", role: "admin", subject_id: "series", menu_paths: ["/workflows"] };
    if (pathname === "/api/model-config") json = { config };
    if (pathname === "/api/workflows") json = { items: [workflow] };
    if (pathname === "/api/profile/image-generation-preferences") json = { preferences: {} };
    if (pathname === "/api/creation-tasks/chat-completions" && request.method() === "POST") {
      const body = request.postDataJSON();
      const plan = ++plans;
      if (plan === 2) await secondPlan;
      json = { id: body.client_task_id, status: "success", data: [{ text_response: JSON.stringify({ items: [
        { title: "正面", prompt: `第 ${plan} 版正面` }, { title: "侧面", prompt: `第 ${plan} 版侧面` },
      ] }) }] };
      tasks.set(json.id, json);
    }
    if (pathname === "/api/creation-tasks/image-generations" && request.method() === "POST") {
      const body = request.postDataJSON();
      imageRequests.push(body.prompt);
      // Keep the first automatic batch retryable so the old draft controls are present.
      json = { id: body.client_task_id, status: "error", error: "隔离测试图像失败" };
      tasks.set(json.id, json);
    }
    if (pathname === "/api/creation-tasks/events") {
      const items = request.postDataJSON().task_ids.flatMap((id) => tasks.has(id) ? [tasks.get(id)] : []);
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "snapshot", items, deleted_ids: [] })}\n\n` });
    }
    await route.fulfill({ json });
  });
  try {
    await page.goto(`${baseURL}/workflows`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: `运行工作流：${title}` }).click();
    const runner = page.getByRole("dialog");
    const cards = runner.locator("[data-series-draft-card]");
    const steps = runner.locator("[data-workflow-series-steps]");
    await steps.waitFor();
    assert.equal((await steps.innerText()).includes("审核提示词"), reviewRequired);
    await runner.getByRole("button", { name: reviewRequired ? "生成提示词" : "生成 2 张图片", exact: true }).last().click();
    await cards.nth(1).waitFor();
    if (reviewRequired) {
      assert.equal(imageRequests.length, 0);
      assert.equal(await runner.getByRole("button", { name: "生成剩余 2 张", exact: true }).isEnabled(), true);
      return;
    }
    await runner.locator('[data-series-draft-card][data-status="failed"]').nth(1).waitFor();
    assert.equal(imageRequests.length, 2);
    await runner.getByRole("button", { name: "重新规划并生成 2 张图片", exact: true }).click();
    await runner.getByText("正在拆分提示词，完成后将自动生成图片。", { exact: true }).first().waitFor();
    assert.equal(await runner.getByRole("button", { name: "生成剩余 2 张", exact: true }).isDisabled(), true, "Old batch must be disabled during replanning");
    for (const button of await runner.getByRole("button", { name: "生成此图", exact: true }).all()) {
      assert.equal(await button.isDisabled(), true, "Old drafts must be disabled during replanning");
    }
    releasePlan();
    await runner.getByText("第 2 版正面", { exact: true }).first().waitFor();
    await runner.locator('[data-series-draft-card][data-status="failed"]').nth(1).waitFor();
    assert.deepEqual(imageRequests.sort(), ["第 1 版侧面", "第 1 版正面", "第 2 版侧面", "第 2 版正面"].sort());
    assert.deepEqual(errors, []);
  } finally {
    releasePlan();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.close();
  }
}

try {
  await verifySeries(true);
  await verifySeries(false);
  console.log("PASS: manual review waits, automatic generation submits the confirmed count, and replanning blocks old draft submissions");
} finally {
  await browser.close();
}
