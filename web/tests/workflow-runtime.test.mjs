import assert from "node:assert/strict";
import test from "node:test";

import {
  buildSeriesPromptDraftRequest,
  createBlankWorkflow,
  createDefaultInputValues,
  createProductDetailWorkflow,
  composeWorkflowReferencePrompt,
  isWorkflowModelConfigured,
  mergeWorkflowRunMetadata,
  normalizeWorkflow,
  parseVariableOptions,
  parseWorkflowSeriesDrafts,
  renderWorkflowPrompt,
  resolveWorkflowRuntime,
  resolveWorkflowTextModel,
  workflowGenerationDefaultsFromPreferences,
  workflowSeriesTargetCount,
} from "../src/app/workflows/workflow-runtime.ts";
import {
  mergeWorkflowTaskProgress,
  restoreWorkflowTasks,
} from "../src/app/workflows/workflow-task-runtime.ts";

const models = {
  image_models: ["gpt-image-1.5", "gemini-3-pro-image-preview"],
  default_image_model: "gpt-image-1.5",
  video_models: [],
  default_video_model: "",
  text_models: ["gpt-5.2"],
  default_text_model: "gpt-5.2",
  audio_models: [],
  default_audio_model: "",
  relay_base_url: "",
};

const preferences = {
  stream: true,
  partial_images: 2,
  response_format_b64_json: true,
  codex_cli_compatibility: false,
  system_prompt: "保持视觉一致",
  video_system_prompt: "",
  audio_instructions: "",
  default_text_model: "gpt-5.2",
  default_image_model: "gpt-image-1.5",
  default_video_model: "",
  default_audio_model: "",
  workbench: {
    image_size: "2048x1152",
    image_size_mode: "ratio",
    image_aspect_ratio: "16:9",
    image_resolution: "2k",
    image_custom_ratio: "16:9",
    image_custom_width: "2048",
    image_custom_height: "1152",
    image_snap_to_multiple_16: true,
    image_quality: "high",
    image_count: 3,
    image_output_format: "png",
    image_output_compression: "",
    video_size: "1280x720",
    video_seconds: "6",
    video_resolution: "720p",
    video_generate_audio: false,
    video_watermark: false,
  },
};

const workflowExecution = {
  stream: true,
  partial_images: 2,
  response_format_b64_json: true,
  codex_cli_compatibility: false,
  token_name: "image-key",
};

const workflowConfig = {
  model: "gpt-image-1.5",
  image_model: "gpt-image-1.5",
  quality: "auto",
  size: "auto",
  count: "1",
  api_mode: "images",
  timeout: "600",
  system_prompt: "",
  prompt_template: "",
  negative_prompt: "",
};

test("workflow defaults come from account workbench preferences", () => {
  assert.deepEqual(workflowGenerationDefaultsFromPreferences(preferences), {
    image_model: "gpt-image-1.5",
    model: "gpt-image-1.5",
    quality: "high",
    size: "2048x1152",
    image_resolution: "2k",
    output_format: "png",
    count: "3",
  });
});

test("run metadata merge preserves newer workflow content and monotonic timestamps", () => {
  const current = createBlankWorkflow(models, preferences);
  current.id = "workflow-1";
  current.revision = 4;
  current.name = "刚保存的新名称";
  current.updated_at = "2026-08-26T10:00:00Z";
  current.last_run_at = "2026-08-26T08:00:00Z";

  const merged = mergeWorkflowRunMetadata(current, {
    updated_at: "2026-08-26T09:00:00Z",
    last_run_at: "2026-08-26T09:00:00Z",
  });
  assert.equal(merged.name, current.name);
  assert.equal(merged.revision, 4);
  assert.equal(merged.updated_at, current.updated_at);
  assert.equal(merged.last_run_at, "2026-08-26T09:00:00Z");
});

test("blank workflow uses the complete reference generation contract", () => {
  const workflow = createBlankWorkflow(models, preferences);
  assert.equal(workflow.mode, "single_image");
  assert.deepEqual(Object.keys(workflow.config).sort(), [
    "api_mode",
    "count",
    "image_model",
    "model",
    "negative_prompt",
    "prompt_template",
    "quality",
    "size",
    "system_prompt",
    "timeout",
  ]);
  assert.equal(workflow.config.system_prompt, "保持视觉一致");
  assert.equal(workflow.config.quality, "auto");
});

test("new workflow inherits image settings but keeps the personal API mode", () => {
  const workflow = createBlankWorkflow(models, { ...preferences, api_mode: "images" }, "single_image", {
    image_model: "gemini-3-pro-image-preview",
    text_model: "gpt-5.2",
    text_channel_id: "current-text-token",
    api_mode: "responses",
    quality: "high",
    size: "2048x1152",
    image_resolution: "2k",
    output_format: "png",
    count: "3",
  });
  assert.equal(workflow.config.image_model, "gemini-3-pro-image-preview");
  assert.equal(workflow.config.model, "gemini-3-pro-image-preview");
  assert.equal(workflow.config.api_mode, "images");
  assert.equal(workflow.config.quality, "high");
  assert.equal(workflow.config.size, "2048x1152");
  assert.equal(workflow.config.count, "3");
  assert.equal(workflow.series_config.prompt_model, "gpt-5.2");
  assert.equal(workflow.series_config.prompt_channel_id, "current-text-token");
});

test("multi-image workflow contains reference planning parameters", () => {
  const workflow = createBlankWorkflow(models, preferences, "multi_image_series");
  assert.equal(workflow.series_config.target_count, "4");
  assert.equal(workflow.series_config.prompt_model, "gpt-5.2");
  assert.equal(workflow.series_config.review_required, true);
  assert.equal(workflow.series_config.concurrency, "3");
  assert.match(workflow.series_config.prompt_instruction, /封面图/);
});

test("series action and prompt planning use the same bounded image count", () => {
  const workflow = createBlankWorkflow(models, preferences, "multi_image_series");
  for (const [input, expected] of [["3", 3], ["31", 20], ["-1", 1], ["2.8", 3]]) {
    workflow.series_config.target_count = input;
    assert.equal(workflowSeriesTargetCount(workflow), expected);
  }
});

test("product detail workflow is ready for template-driven generation", () => {
  const workflow = createProductDetailWorkflow(models, preferences);
  assert.equal(workflow.mode, "multi_image_series");
  assert.equal(workflow.category, "电商详情");
  assert.deepEqual(workflow.variables.slice(0, 2).map((item) => item.key), ["product_name", "selling_points"]);
  assert.match(workflow.config.prompt_template, /新产品卖点/);
  assert.match(workflow.series_config.prompt_instruction, /模板图顺序一一规划/);
});

test("prompt rendering formats all variable types and appends negative prompt", () => {
  const workflow = createBlankWorkflow(models, preferences);
  workflow.variables = [
    { id: "name", key: "name", label: "名称", type: "text", required: true, default_value: "默认产品", options: [] },
    { id: "enabled", key: "enabled", label: "启用", type: "boolean", required: false, default_value: "false", options: [] },
  ];
  workflow.config.prompt_template = "为 {{ name }} 生成海报，功能：{{enabled}}";
  workflow.config.negative_prompt = "模糊，水印";
  assert.deepEqual(createDefaultInputValues(workflow), { name: "默认产品", enabled: "false" });
  assert.equal(
    renderWorkflowPrompt(workflow, { name: "旅行背包", enabled: "true" }),
    "为 旅行背包 生成海报，功能：开启\n\n避免：模糊，水印",
  );
});

test("prompt rendering tolerates omitted empty fields from persisted workflows", () => {
  const workflow = createBlankWorkflow(models, preferences);
  workflow.variables = [
    { id: "subject", key: "subject", label: "主题", type: "text", required: true, default_value: "", options: [] },
  ];
  workflow.config.prompt_template = "为 {{subject}} 生成海报";
  delete workflow.config.negative_prompt;
  assert.equal(renderWorkflowPrompt(workflow, { subject: "咖啡" }), "为 咖啡 生成海报");

  delete workflow.config.prompt_template;
  assert.equal(renderWorkflowPrompt(workflow, { subject: "咖啡" }), "");
});

test("normalization ignores removed DAG fields", () => {
  const workflow = normalizeWorkflow({
    id: "current",
    scope: "private",
    mode: "dag",
    name: "当前工作流",
    category: "",
    description: "",
    variables: [{ key: "subject", label: "主题", type: "text", required: true, default: "海岛" }],
    steps: [{ id: "poster", name: "海报", type: "image", prompt: "{{subject}} 海报", model: "gpt-image-1.5", config: { size: "1536x1024", quality: "high", count: 3 } }],
  }, models, preferences);
  assert.equal(workflow.mode, "single_image");
  assert.equal(workflow.config.prompt_template, "");
  assert.equal(workflow.config.size, "auto");
  assert.equal(workflow.config.count, "1");
  assert.equal(workflow.variables[0].default_value, "");
});

test("series request carries workflow metadata, variables, rules, and base prompt", () => {
  const workflow = createBlankWorkflow(models, preferences, "multi_image_series");
  workflow.name = "文章配图";
  workflow.category = "内容创作";
  workflow.template_references = [
    { id: "cover", name: "首屏模板", url: "/cover.png", visibility: "private" },
    { id: "detail", name: "细节模板", url: "/detail.png", visibility: "private" },
  ];
  const request = buildSeriesPromptDraftRequest(
    workflow,
    "为咖啡教程生成配图",
    6,
    { topic: "手冲咖啡", style: "极简" },
  );
  assert.match(request, /目标张数：6/);
  assert.match(request, /工作流名称：文章配图/);
  assert.match(request, /系列拆分规则/);
  assert.match(request, /- topic: 手冲咖啡/);
  assert.match(request, /第 1 张：首屏模板/);
  assert.match(request, /第 2 张：细节模板/);
  assert.match(request, /为咖啡教程生成配图/);
});

test("template references add strict style and product identity roles", () => {
  const prompt = composeWorkflowReferencePrompt(
    "生成商品详情页",
    [{ id: "template", name: "首屏", url: "/template.png" }],
    2,
  );
  assert.match(prompt, /第 1-1 张是风格模板图/);
  assert.match(prompt, /模板顺序：1=首屏/);
  assert.match(prompt, /后续 2 张是当前新产品实拍图/);
  assert.match(prompt, /不要复制其中的旧商品、品牌、Logo、文案、价格或参数/);
  assert.match(prompt, /新商品的外观、颜色、材质、结构、包装和品牌信息/);
});

test("series parser accepts fenced JSON and follows reference fallbacks", () => {
  const drafts = parseWorkflowSeriesDrafts(
    '```json\n{"items":[{"title":"封面","prompt":"主视觉"},{"prompt":"细节"},{"prompt":"忽略"}]}\n```',
    2,
    "基础提示词",
  );
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].title, "封面");
  assert.equal(drafts[1].title, "第 2 张");
  assert.equal(drafts[1].status, "draft");

  const fallback = parseWorkflowSeriesDrafts("", 3, "基础提示词");
  assert.equal(fallback.length, 3);
  assert.match(fallback[2].prompt, /第 3 张/);
});

test("series parser preserves top-level arrays and skips malformed entries", () => {
  const drafts = parseWorkflowSeriesDrafts(
    '[{"title":"封面","prompt":"主视觉"},null,{"prompt":"细节"},{"prompt":42}]',
    4,
    "基础提示词",
  );

  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].title, "封面");
  assert.equal(drafts[0].prompt, "主视觉");
  assert.equal(drafts[1].title, "第 3 张");
  assert.equal(drafts[1].prompt, "细节");
});

test("series parser skips unrelated bracketed prefixes before valid JSON", () => {
  const drafts = parseWorkflowSeriesDrafts(
    '[note]\n{"items":[{"title":"封面","prompt":"有效提示词"}]}',
    2,
    "基础提示词",
  );

  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].title, "封面");
  assert.equal(drafts[0].prompt, "有效提示词");
});

test("select variable options match the reference separators", () => {
  assert.deepEqual(parseVariableOptions("自动 / 极简\n商业,清冷，温暖"), [
    "自动",
    "极简",
    "商业,清冷，温暖",
  ]);
});

test("workflow creation tasks restore as one ordered image batch", () => {
  const context = {
    workflow_id: "workflow-1",
    workflow_name: "商品海报",
    prompt: "生成两张商品海报",
    inputs: { product: "旅行背包" },
    references: [{ id: "ref-1", name: "参考图", url: "/api/files/ref/content", storageKey: "server:ref", temporary: true, role: "product" }],
    config: {
      ...workflowConfig,
      quality: "high",
      size: "1024x1024",
      api_mode: "responses",
      prompt_template: "{{product}}",
    },
    execution: workflowExecution,
    count: 1,
    batch_task_id: "workflow-batch-1",
    batch_count: 2,
  };
  const restored = restoreWorkflowTasks([
    {
      id: "child-2",
      status: "running",
      mode: "generation",
      created_at: "2026-08-26T08:00:01Z",
      updated_at: "2026-08-26T08:00:02Z",
      model: "gpt-image-1.5",
      data: [],
      workflow_context: { ...context, batch_index: 2 },
    },
    {
      id: "child-1",
      status: "success",
      mode: "generation",
      created_at: "2026-08-26T08:00:00Z",
      updated_at: "2026-08-26T08:00:03Z",
      model: "gpt-image-1.5",
      data: [{ url: "/images/result.png", width: 1024, height: 1024, bytes: 2048 }],
      workflow_context: { ...context, batch_index: 1 },
    },
  ]);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].id, "workflow-batch-1");
  assert.equal(restored[0].status, "running");
  assert.equal(restored[0].count, 2);
  assert.deepEqual(restored[0].backend_task_ids, ["child-1", "child-2"]);
  assert.deepEqual(restored[0].inputs, { product: "旅行背包" });
  assert.deepEqual(restored[0].references, [{
    id: "ref-1",
    name: "参考图",
    url: "/api/files/ref/content",
    storageKey: "server:ref",
    temporary: true,
    role: "product",
  }]);
  assert.deepEqual(restored[0].images[0], {
    url: "/images/result.png",
    index: 0,
    prompt: "生成两张商品海报",
    width: 1024,
    height: 1024,
    bytes: 2048,
  });
});

test("workflow batch reports failure after all child tasks finish", () => {
  const base = {
    mode: "generation",
    created_at: "2026-08-26T08:00:00Z",
    updated_at: "2026-08-26T08:01:00Z",
    workflow_context: {
      workflow_id: "workflow-1",
      workflow_name: "商品海报",
      prompt: "生成海报",
      inputs: {},
      references: [],
      config: { ...workflowConfig, prompt_template: "生成海报" },
      execution: workflowExecution,
      count: 1,
      batch_task_id: "batch",
      batch_count: 3,
    },
  };
  const restored = restoreWorkflowTasks([
    { ...base, id: "success", status: "success", data: [{ b64_json: "AAAA", output_format: "webp" }], workflow_context: { ...base.workflow_context, batch_index: 1 } },
    { ...base, id: "failed", status: "error", error: "额度不足", data: [], workflow_context: { ...base.workflow_context, batch_index: 2 } },
    { ...base, id: "empty", status: "success", data: [], workflow_context: { ...base.workflow_context, batch_index: 3 } },
  ]);
  assert.equal(restored[0].status, "failed");
  assert.equal(restored[0].error, "额度不足\n接口没有返回图片");
  assert.equal(restored[0].image_urls[0], "data:image/webp;base64,AAAA");
  assert.equal(restored[0].images[0].index, 0);
  assert.deepEqual(restored[0].completed_units, [1, 2, 3]);
  assert.deepEqual(restored[0].unit_errors, { 2: "额度不足", 3: "接口没有返回图片" });
});

test("workflow batch stays running until every expected child is persisted", () => {
  const restored = restoreWorkflowTasks([{
    id: "child-1",
    status: "success",
    mode: "generation",
    created_at: "2026-08-26T08:00:00Z",
    updated_at: "2026-08-26T08:01:00Z",
    data: [{ url: "/images/first.png" }],
    workflow_context: {
      workflow_id: "workflow-1",
      workflow_name: "三图工作流",
      prompt: "第一张",
      inputs: {},
      references: [],
      config: { ...workflowConfig, prompt_template: "生成" },
      execution: workflowExecution,
      count: 3,
      batch_task_id: "series-run",
      batch_index: 1,
      batch_count: 3,
    },
  }], Date.parse("2026-08-26T08:01:01Z"));

  assert.equal(restored.length, 1);
  assert.equal(restored[0].id, "series-run");
  assert.equal(restored[0].count, 3);
  assert.equal(restored[0].status, "running");
  assert.deepEqual(restored[0].completed_units, [1]);
});

test("duplicate indexes do not satisfy missing workflow units or disable recovery deadlines", () => {
  const now = Date.parse("2026-08-26T08:00:00Z");
  const child = {
    id: "first", status: "success", mode: "generation", created_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString(),
    data: [{ url: "  ", video_url: "/images/first.png" }],
    workflow_context: {
      workflow_id: "workflow", workflow_name: "Batch", prompt: "first", inputs: {}, references: [],
      config: { ...workflowConfig, timeout: "10" }, execution: workflowExecution, count: 2,
      batch_task_id: "batch", batch_index: 1, batch_count: 2,
    },
  };
  const tasks = [{ ...child, id: "duplicate" }, child];
  const pending = restoreWorkflowTasks(tasks, now + 140000)[0];
  assert.equal(pending.status, "running");
  assert.equal(pending.recovery_deadline, now + 140000);
  assert.deepEqual(pending.completed_units, [1]);
  assert.deepEqual(pending.backend_task_ids, ["duplicate", "first"]);
  assert.deepEqual(pending.image_urls, ["/images/first.png", "/images/first.png"]);
  const expired = restoreWorkflowTasks(tasks, now + 140001)[0];
  assert.equal(expired.status, "failed");
  assert.equal(expired.recovery_deadline, undefined);
  assert.match(expired.recovery_error, /缺少 1 个子任务/);
  const newChild = { ...child, id: "second", workflow_context: { ...child.workflow_context, batch_index: 2 } };
  const [restored] = restoreWorkflowTasks([child, newChild], now);
  assert.equal(restored.status, "success");
  assert.deepEqual(restored.backend_task_ids, ["first", "second"]);
});

test("workflow progress keeps local images and errors when the next snapshot contains another child", () => {
  const local = {
    id: "batch", count: 3, status: "running", completed_units: [1], unit_errors: {},
    images: [{ index: 0, url: "/images/local.png" }], backend_task_ids: ["local"],
  };
  const remote = {
    id: local.id, count: 3, status: "failed", completed_units: [2], unit_errors: { 2: "quota reached" },
    images: [], backend_task_ids: ["remote"], ended_at: 10, recovery_error: "The batch is missing a child",
  };

  const inFlight = mergeWorkflowTaskProgress(local, remote, true);
  assert.equal(inFlight.status, "running");
  assert.equal(inFlight.ended_at, undefined);
  assert.equal(inFlight.error, "quota reached");
  assert.deepEqual(inFlight.image_urls, ["/images/local.png"]);
  assert.deepEqual(inFlight.backend_task_ids, ["local", "remote"]);

  const finished = mergeWorkflowTaskProgress(inFlight, remote, false);
  assert.equal(finished.status, "failed");
  assert.equal(finished.ended_at, 10);
  assert.equal(finished.error, "quota reached\nThe batch is missing a child");
  assert.deepEqual(finished.completed_units, [1, 2]);
});

test("workflow normalization projects only current configuration fields", () => {
  const source = createBlankWorkflow(models, preferences);
  const workflow = normalizeWorkflow({
    ...source,
    id: "flags",
    name: "Flags",
    config: {
      ...source.config,
      prompt_template: "test",
      stream_images: "false",
      response_format_b64_json: "true",
      codex_cli: "0",
      unknown_setting: "ignored",
    },
  }, models, preferences);

  assert.equal("stream_images" in workflow.config, false);
  assert.equal("response_format_b64_json" in workflow.config, false);
  assert.equal("codex_cli" in workflow.config, false);
  assert.equal("unknown_setting" in workflow.config, false);
});

test("workflow restoration rejects task contexts without a current execution snapshot", () => {
  const restored = restoreWorkflowTasks([{
    id: "obsolete-task",
    status: "success",
    mode: "generation",
    created_at: "2026-08-26T08:00:00Z",
    updated_at: "2026-08-26T08:01:00Z",
    data: [],
    workflow_context: {
      workflow_id: "workflow-1",
      workflow_name: "旧任务",
      prompt: "旧提示词",
      inputs: {},
      references: [],
      config: { ...workflowConfig, prompt_template: "生成" },
      count: 1,
    },
  }]);

  assert.deepEqual(restored, []);
});

test("workflow runtime uses the selected template's saved generation settings", () => {
  const source = createBlankWorkflow(models, { ...preferences, api_mode: "responses" });
  const configured = {
    ...source,
    config: {
      ...source.config,
      model: "gemini-3-pro-image-preview",
      image_model: "gemini-3-pro-image-preview",
      api_mode: "images",
      system_prompt: "",
      quality: "high",
      size: "2048x1152",
      count: "3",
      timeout: "900",
    },
  };
  assert.deepEqual(
    resolveWorkflowRuntime(
      configured,
      models,
      { ...preferences, api_mode: "responses" },
    ),
    {
      model: "gemini-3-pro-image-preview",
      api_mode: "images",
      system_prompt: "保持视觉一致",
      quality: "high",
      size: "2048x1152",
      count: 3,
      timeout: 900,
    },
  );
});

test("workflow normalization replaces stale saved models with authoritative configured models", () => {
  const configuredModels = {
    ...models,
    image_models: ["current-image-model"],
    default_image_model: "stale-image-default",
    text_models: ["current-text-model"],
    default_text_model: "stale-text-default",
  };
  const workflow = createBlankWorkflow(models, preferences, "multi_image_series");
  workflow.config.model = "removed-image-model";
  workflow.config.image_model = "removed-image-model";
  workflow.series_config.prompt_model = "removed-text-model";

  const normalized = normalizeWorkflow(workflow, configuredModels, {
    ...preferences,
    default_image_model: "removed-image-preference",
    default_text_model: "removed-text-preference",
  });

  assert.equal(normalized.config.model, "current-image-model");
  assert.equal(normalized.config.image_model, "current-image-model");
  assert.equal(normalized.series_config.prompt_model, "current-text-model");
});

test("workflow runtime preserves valid saved models from authoritative lists", () => {
  const workflow = createBlankWorkflow(models, preferences, "multi_image_series");
  workflow.config.model = "gemini-3-pro-image-preview";
  workflow.config.image_model = "gemini-3-pro-image-preview";
  workflow.series_config.prompt_model = "gpt-5.2";

  const normalized = normalizeWorkflow(workflow, models, preferences);

  assert.equal(resolveWorkflowRuntime(normalized, models, preferences).model, "gemini-3-pro-image-preview");
  assert.equal(resolveWorkflowTextModel(normalized, models, preferences), "gpt-5.2");
});

test("successful empty workflow model lists stay empty and reject stale selections", () => {
  const emptyModels = {
    ...models,
    image_models: [],
    default_image_model: "stale-image-default",
    text_models: [],
    default_text_model: "stale-text-default",
  };
  const workflow = createBlankWorkflow(models, preferences, "multi_image_series");
  workflow.config.model = "removed-image-model";
  workflow.config.image_model = "removed-image-model";
  workflow.series_config.prompt_model = "removed-text-model";

  const normalized = normalizeWorkflow(workflow, emptyModels, preferences);

  assert.equal(normalized.config.model, "");
  assert.equal(normalized.config.image_model, "");
  assert.equal(normalized.series_config.prompt_model, "");
  assert.equal(resolveWorkflowRuntime(workflow, emptyModels, preferences).model, "");
  assert.equal(resolveWorkflowTextModel(workflow, emptyModels, preferences), "");
  assert.equal(isWorkflowModelConfigured("removed-image-model", emptyModels.image_models), false);
  assert.equal(isWorkflowModelConfigured("", emptyModels.image_models), false);
});

test("editing one workflow does not change another workflow's generation settings", () => {
  const first = createBlankWorkflow(models, preferences);
  const second = createBlankWorkflow(models, preferences);
  first.config = { ...first.config, quality: "high", size: "2048x1152", count: "3" };
  assert.equal(second.config.quality, "auto");
  assert.equal(second.config.size, "auto");
  assert.equal(second.config.count, "1");
});

for (const status of ["success", "running"]) {
  test(`restored missing workflow children expire only when known children are terminal (${status})`, () => {
    const created = Date.parse("2026-08-26T08:00:00Z");
    const child = {
      id: "first", status, mode: "generation", created_at: new Date(created).toISOString(), updated_at: new Date(created + 60000).toISOString(),
      data: [{ url: "/images/first.png" }],
      workflow_context: {
        workflow_id: "workflow", workflow_name: "Batch", prompt: "first", inputs: {}, references: [],
        config: { ...workflowConfig, timeout: "600" }, execution: workflowExecution, count: 2,
        batch_task_id: "batch", batch_index: 1, batch_count: 2,
      },
    };
    assert.equal(restoreWorkflowTasks([child], created + 61000)[0].status, "running");
    const expired = restoreWorkflowTasks([child], created + 3600000)[0];
    assert.equal(expired.status, status === "running" ? "running" : "failed");
    assert.deepEqual(expired.completed_units, status === "running" ? [] : [1]);
    if (status === "success") assert.match(expired.error, /缺少.*1/);
    const second = { ...child, id: "second", status: "success", workflow_context: { ...child.workflow_context, batch_index: 2 } };
    const complete = restoreWorkflowTasks([{ ...child, status: "success" }, second], created + 3600000)[0];
    assert.equal(complete.status, "success");
    assert.equal(complete.error, undefined);
  });
}

test("workflow normalization and execution retain image quality, format and frame settings", () => {
  const workflow = createBlankWorkflow(models, preferences);
  Object.assign(workflow.config, { quality: "max", output_format: "gif", image_options: { frame_count: 12, frame_duration_ms: 100 } });
  const runtime = resolveWorkflowRuntime(normalizeWorkflow(workflow, models, preferences), models, preferences);
  assert.equal(runtime.quality, "max");
  assert.equal(runtime.output_format, "gif");
  assert.deepEqual(runtime.image_options, workflow.config.image_options);
});

test("workflow keeps model-specific image controls through save and execution", () => {
  const settings = { ...preferences.workbench, image_output_format: "webp", image_output_compression: "0",
    image_options: { background: "opaque", markup: "data:image/png;base64,abc", image_task: "upscale" } };
  const prefs = { ...preferences, image_model_settings: { [preferences.default_image_model]: settings } };
  const workflow = createBlankWorkflow(models, prefs, "single_image", workflowGenerationDefaultsFromPreferences(prefs));
  const saved = normalizeWorkflow(JSON.parse(JSON.stringify(workflow)), models, prefs);
  const runtime = resolveWorkflowRuntime(saved, models, prefs);
  assert.equal(runtime.output_compression, 0);
  assert.equal(runtime.output_format, "webp");
  assert.equal(runtime.image_resolution, "2k");
  assert.deepEqual(runtime.image_options, { background: "opaque" });
  saved.config.output_format = "png";
  assert.equal(normalizeWorkflow(saved, models, prefs).config.output_compression, undefined);
});
