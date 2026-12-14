import { reasoningEffortLabels } from "@/lib/reasoning-effort";
import { nanoid } from "nanoid";

import { CANVAS_NODE_DEFAULT_SIZE } from "@/app/canvas/canvas-node-specs";
import { DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS } from "./canvas-agent-memory";
import type {
  CanvasAgentConfig,
  CanvasAgentModelSettings,
  CanvasInsertAssetPayload,
  CanvasPendingAgentAsset,
} from "@/app/canvas/agent/canvas-agent-types";
import type { MyAsset } from "@/lib/my-assets";
import type { CanvasNode } from "@/services/api/canvas";

const STARTER_NODE_GAP = 360;

export function defaultCanvasAgentStarterConfig(): CanvasAgentConfig {
  return normalizeCanvasAgentConfig(null);
}

export function normalizeCanvasAgentConfig(value: Partial<CanvasAgentConfig> | null | undefined, selectedModel = value?.textModel): CanvasAgentConfig {
  const legacy = value as (Partial<CanvasAgentConfig> & { contextWindowTokens?: number; textReasoningEffort?: CanvasAgentModelSettings["reasoningEffort"]; textReasoningEnabled?: boolean }) | null | undefined;
  const entries: [string, CanvasAgentModelSettings][] = Object.entries(value?.modelSettings || {}).filter(([, item]) => item && typeof item === "object").map(([model, item]): [string, CanvasAgentModelSettings] => [model, {
    contextWindowTokens: Number.isSafeInteger(item.contextWindowTokens) && item.contextWindowTokens! > 1 ? item.contextWindowTokens : DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS,
    reasoningEffort: Object.hasOwn(reasoningEffortLabels, item.reasoningEffort || "") ? item.reasoningEffort : "auto",
    autoCompact: item.autoCompact !== false,
  }]);
  // Migrate the previous canvas-wide settings once to their selected model.
  if (!value?.modelSettings && selectedModel && (legacy?.contextWindowTokens !== undefined || legacy?.textReasoningEffort !== undefined || legacy?.textReasoningEnabled !== undefined)) {
    entries.push([selectedModel, {
      contextWindowTokens: Number.isSafeInteger(legacy.contextWindowTokens) && legacy.contextWindowTokens! > 1 ? legacy.contextWindowTokens : DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS,
      reasoningEffort: ["auto", "low", "medium", "high"].includes(legacy.textReasoningEffort || "") ? legacy.textReasoningEffort : legacy.textReasoningEnabled === true ? "medium" : "auto",
      autoCompact: true,
    }]);
  }
  return {
    modelSettings: Object.fromEntries(entries),
    ...(typeof value?.textModel === "string" && value.textModel.trim() ? { textModel: value.textModel } : {}),
    ...(typeof value?.imageModel === "string" && value.imageModel.trim() ? { imageModel: value.imageModel } : {}),
    ...(typeof value?.videoModel === "string" && value.videoModel.trim() ? { videoModel: value.videoModel } : {}),
    ...(typeof value?.codexModel === "string" && value.codexModel.trim() ? { codexModel: value.codexModel } : {}),
    ...(typeof value?.codexEffort === "string" && value.codexEffort.trim() ? { codexEffort: value.codexEffort } : {}),
    modelRequestLimit: value?.modelRequestLimit && Number.isInteger(value.modelRequestLimit) && value.modelRequestLimit > 0 && value.modelRequestLimit <= 1000 ? value.modelRequestLimit : 0,
    readOnly: value?.readOnly === true,
    autoGenerateMedia: value?.autoGenerateMedia === true,
    textStreaming: true,
    activeSkillIds: Array.isArray(value?.activeSkillIds) ? [...new Set(value.activeSkillIds.filter((id) => typeof id === "string" && id.trim()))] : [],
  };
}

export function canvasAgentStarterLabel(
  kind: CanvasInsertAssetPayload["kind"],
  assets: readonly CanvasPendingAgentAsset[],
) {
  const count = assets.filter((asset) => asset.payload.kind === kind).length + 1;
  return `${{ text: "文本", image: "图片", video: "视频", audio: "音频" }[kind]}${count}`;
}

export function createCanvasPendingAgentAsset(
  payload: CanvasInsertAssetPayload,
  label: string,
): CanvasPendingAgentAsset {
  const nodeId = nanoid();
  return {
    nodeId,
    payload,
    reference: {
      id: nodeId,
      type: payload.kind,
      title: payload.title,
      label,
      ...(payload.kind === "text" ? { text: payload.content } : {}),
      ...(payload.kind === "image" ? { dataUrl: payload.dataUrl, thumbnailUrl: payload.thumbnailUrl } : {}),
      ...(payload.kind === "video" || payload.kind === "audio" ? { url: payload.url } : {}),
      ...(payload.kind !== "text" ? { storageKey: payload.storageKey, mimeType: payload.mimeType } : {}),
    },
  };
}

export function canvasInsertPayloadFromMyAsset(asset: MyAsset): CanvasInsertAssetPayload {
  if (asset.kind === "text") {
    return { kind: "text", content: asset.content || "", title: asset.title, assetId: asset.id, source: "asset" };
  }
  const common = {
    title: asset.title,
    storageKey: asset.storageKey,
    assetId: asset.id,
    bytes: asset.bytes,
    mimeType: asset.mimeType,
    source: "asset" as const,
  };
  if (asset.kind === "image") {
    return { kind: "image", dataUrl: asset.url || asset.coverUrl || "", thumbnailUrl: asset.coverUrl, width: asset.width, height: asset.height, ...common };
  }
  if (asset.kind === "video") {
    return { kind: "video", url: asset.url || "", width: asset.width, height: asset.height, durationMs: asset.durationMs, ...common };
  }
  return { kind: "audio", url: asset.url || "", durationMs: asset.durationMs, ...common };
}

export function canvasPendingAgentAssetNode(
  asset: CanvasPendingAgentAsset,
  index: number,
  total: number,
  center: { x: number; y: number },
  createdAt = new Date().toISOString(),
): CanvasNode {
  const payload = asset.payload;
  const fallback = CANVAS_NODE_DEFAULT_SIZE[payload.kind];
  const sourceWidth = payload.kind === "image" || payload.kind === "video" ? payload.width : undefined;
  const sourceHeight = payload.kind === "image" || payload.kind === "video" ? payload.height : undefined;
  const fitted = fitStarterMediaSize(payload.kind, sourceWidth, sourceHeight, fallback);
  const nodeCenter = {
    x: center.x + (index - (total - 1) / 2) * STARTER_NODE_GAP,
    y: center.y,
  };
  const url = payload.kind === "image"
    ? payload.dataUrl
    : payload.kind === "video" || payload.kind === "audio"
      ? payload.url
      : undefined;
  const title = payload.kind === "text"
    ? payload.content.slice(0, 32) || "Assistant Text"
    : payload.kind === "image"
      ? payload.title.slice(0, 32) || "Generated Image"
      : payload.title;

  return {
    id: asset.nodeId,
    type: payload.kind,
    x: nodeCenter.x - fitted.width / 2,
    y: nodeCenter.y - fitted.height / 2,
    width: fitted.width,
    height: fitted.height,
    ...(payload.kind === "text" ? { font_size: 14 } : {}),
    scale_x: 1,
    scale_y: 1,
    title,
    prompt: payload.kind === "text" ? payload.content : payload.kind === "image" ? payload.title : "",
    url,
    ...(payload.kind === "image" && payload.thumbnailUrl ? { thumbnail_url: payload.thumbnailUrl } : {}),
    ...(payload.kind !== "text" ? {
      storage_key: payload.storageKey,
      bytes: payload.bytes,
      mime_type: payload.mimeType,
      generation_status: "success" as const,
    } : {}),
    ...(payload.kind === "image" || payload.kind === "video" ? {
      natural_width: payload.width,
      natural_height: payload.height,
    } : {}),
    ...(payload.kind === "audio" || payload.kind === "video" ? { duration_ms: payload.durationMs } : {}),
    created_at: createdAt,
  };
}

function fitStarterMediaSize(
  kind: CanvasInsertAssetPayload["kind"],
  width: number | undefined,
  height: number | undefined,
  fallback: { width: number; height: number },
) {
  if (kind !== "image" && kind !== "video") return fallback;
  const sourceWidth = Math.max(1, Number(width) || fallback.width);
  const sourceHeight = Math.max(1, Number(height) || fallback.height);
  const maximum = kind === "video" ? 420 : 640;
  const scale = Math.min(1, maximum / sourceWidth, maximum / sourceHeight);
  return { width: sourceWidth * scale, height: sourceHeight * scale };
}
