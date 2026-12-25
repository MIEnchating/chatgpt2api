import type { ImageGenerationOptions } from "@/lib/image-generation-options";
import { nanoid } from "nanoid";
import { fetchAgentExecution, observeAgentExecution } from "@/lib/agent-executions";
import type { CreationTask, ImageOutputFormat } from "@/lib/api";
import { httpRequest } from "@/lib/request";

export type WorkflowVariable = {
  id: string;
  key: string;
  label: string;
  type: "text" | "textarea" | "select" | "number" | "boolean";
  required: boolean;
  default_value: string;
  placeholder?: string;
  options: string[];
};

export type WorkflowGenerationConfig = {
  image_options?: ImageGenerationOptions;
  image_resolution?: string;
  output_format?: ImageOutputFormat;
  model: string;
  image_model: string;
  quality: string;
  size: string;
  count: string;
  api_mode: "images" | "responses" | "chat";
  timeout: string;
  system_prompt: string;
  prompt_template: string;
  negative_prompt: string;
};

export type WorkflowExecutionSnapshot = {
  stream: boolean;
  partial_images: number;
  response_format_b64_json: boolean;
  codex_cli_compatibility: boolean;
  token_name?: string;
};

export type WorkflowSeriesConfig = {
  target_count: string;
  prompt_model: string;
  prompt_channel_id: string;
  prompt_instruction: string;
  review_required: boolean;
  concurrency: string;
};

export type WorkflowTemplateReference = {
  id: string;
  name: string;
  url: string;
  storageKey?: string;
  visibility?: "private" | "public";
};

export type CreativeWorkflow = {
  id: string;
  revision?: number;
  owner_id?: string;
  scope: "private" | "public";
  name: string;
  category: string;
  description: string;
  mode: "single_image" | "multi_image_series";
  variables: WorkflowVariable[];
  template_references: WorkflowTemplateReference[];
  config: WorkflowGenerationConfig;
  series_config: WorkflowSeriesConfig;
  created_at?: string;
  updated_at?: string;
  last_run_at?: string;
  editable?: boolean;
};

export type WorkflowTaskContext = {
  workflow_id: string;
  workflow_name: string;
  prompt: string;
  inputs: Record<string, string>;
  references: Array<{
    id: string;
    name: string;
    url: string;
    storageKey?: string;
    temporary?: boolean;
    role: "template" | "product";
  }>;
  config: WorkflowGenerationConfig;
  execution: WorkflowExecutionSnapshot;
  count: number;
  series_title?: string;
  series_index?: number;
  batch_task_id?: string;
  batch_index?: number;
  batch_count?: number;
};

export type WorkflowAgentDraftResponse = {
  draft: Partial<CreativeWorkflow>;
  warnings: string[];
  model: string;
};

export type WorkflowTaskHistoryFilter = "all" | "running" | "success" | "failed";
export type WorkflowTaskHistoryQuery = { page: number; pageSize: number; status: WorkflowTaskHistoryFilter };

export type WorkflowTaskHistoryPage = {
  items: CreationTask[];
  counts: Record<WorkflowTaskHistoryFilter, number>;
  total: number;
  page: number;
  latest_run_at?: Record<string, number>;
};

export function fetchWorkflowTaskHistory(signal: AbortSignal, query?: WorkflowTaskHistoryQuery) {
  const params = new URLSearchParams({ scope: "workflow", view: query ? "history" : "active" });
  if (query) {
    params.set("page", String(query.page));
    params.set("page_size", String(query.pageSize));
    params.set("status", query.status);
  }
  return httpRequest<WorkflowTaskHistoryPage>(`/api/creation-tasks?${params}`, { signal, timeout: 15_000 });
}

export function clearWorkflowTaskHistory(excludedBatchIDs: string[], includeAssets: boolean, signal: AbortSignal) {
  return httpRequest<{
    deleted_batch_ids: string[];
    references?: { url: string; storageKey: string; temporary: boolean }[];
    result_urls?: string[];
  }>("/api/creation-tasks?scope=workflow", {
    method: "DELETE",
    body: { confirm: true, exclude_batch_ids: excludedBatchIDs, include_assets: includeAssets },
    signal,
    timeout: 20_000,
  });
}

export async function fetchWorkflows(signal?: AbortSignal) {
  const response = await httpRequest<{ items?: CreativeWorkflow[] }>("/api/workflows", { signal });
  return Array.isArray(response.items) ? response.items : [];
}

export async function initializeWorkflows(items: CreativeWorkflow[]) {
  const response = await httpRequest<{ items?: CreativeWorkflow[] }>("/api/workflows/initialize", {
    method: "POST",
    body: { items },
  });
  return Array.isArray(response.items) ? response.items : [];
}

export async function saveWorkflow(workflow: CreativeWorkflow) {
  const response = await httpRequest<{ item: CreativeWorkflow }>("/api/workflows", {
    method: workflow.id ? "PUT" : "POST",
    body: workflow,
  });
  return response.item;
}

export async function touchWorkflowLastRun(id: string, lastRunAt: string) {
  const response = await httpRequest<{ item: CreativeWorkflow }>(
    `/api/workflows/${encodeURIComponent(id)}/last-run`,
    {
      method: "PUT",
      body: { last_run_at: lastRunAt },
    },
  );
  if (response.item?.id !== id) throw new Error("工作流运行记录响应无效");
  return response.item;
}

export async function deleteWorkflow(id: string) {
  await httpRequest<void>(`/api/workflows/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function draftWorkflowWithAgent(input: {
  reasoningEffort?: import("@/lib/reasoning-effort").ReasoningEffort;
  prompt: string;
  scope: "private" | "public";
  model?: string;
  channelID?: string;
  references?: string[];
}, options: { signal: AbortSignal; onStarted?: (id: string) => void }) {
  const runID = nanoid();
  options.onStarted?.(runID);
  try { return await httpRequest<WorkflowAgentDraftResponse>("/api/workflows/agent-draft", {
    headers: { "X-Agent-Run-ID": runID },
    method: "POST",
    signal: options.signal,
    timeout: 610_000,
    body: {
      prompt: input.prompt,
      scope: input.scope,
      ...(input.model ? { model: input.model } : {}),
      ...(input.reasoningEffort && input.reasoningEffort !== "auto" ? { reasoning_effort: input.reasoningEffort } : {}),
      ...(input.channelID ? { channel_id: input.channelID } : {}),
      ...(input.references?.length ? { references: input.references } : {}),
    },
  }); } catch (error) {
    if (options.signal.aborted) throw error;
    const run = await fetchAgentExecution<WorkflowAgentDraftResponse>({ id: runID }, options.signal);
    if (!run) throw error;
    return observeAgentExecution<WorkflowAgentDraftResponse>(runID, options.signal);
  }
}
