import { nodeSpecs } from "./canvas-node-specs";
import { validContentFields } from "./canvas-content";
import { canCreateCanvasConnection } from "./canvas-connections";
import { detachScriptNodes, isCanvasScriptProject } from "./canvas-script.ts";
import type { CanvasConnection, CanvasNode } from "@/services/api/canvas";
import { CANVAS_CONFIG_REFERENCE_PATTERN } from "./canvas-config-inputs";

export type CanvasClipboard = {
  nodes: CanvasNode[];
  connections: CanvasConnection[];
};

const CANVAS_CLIPBOARD_NODE_FIELDS = new Set<keyof CanvasNode>([
  "id", "type", "x", "y", "width", "height", "font_size", "natural_width", "natural_height", "bytes", "media_metadata", "media_silent_clips", "media_probe_error",
  "free_resize", "scale_x", "scale_y", "angle", "url", "storage_key", "thumbnail_url", "title", "prompt",
  "document_format", "document_source", "composer_content", "exclude_upstream_text", "group_id", "task_id", "generation_model", "generation_size",
  "generation_resolution", "generation_quality", "generation_count", "generation_output_format",
  "generation_image_options", "generation_output_compression", "generation_stream", "generation_partial_images", "generation_snap_to_multiple_16",
  "generation_response_format_b64_json", "generation_codex_cli_compatibility", "generation_status",
	  "generation_started_at", "generation_progress", "generation_error", "generation_type", "generation_reference_urls",
	  "generation_video_draft", "generation_video_draft_source_task_id", "generation_video_parameters", "generation_video_model", "generation_video_size", "generation_video_seconds", "generation_video_resolution",
	  "generation_video_audio", "generation_video_watermark", "generation_video_reference_mode",
	  "generation_video_reference_image_urls", "generation_video_reference_urls", "generation_video_reference_audio_urls",
	  "generation_video_first_frame_node_id", "generation_video_last_frame_node_id", "generation_video_last_frame_url", "generation_mode", "generation_text_model",
  "generation_audio_model", "generation_audio_voice", "generation_audio_format", "generation_audio_speed",
  "generation_audio_instructions", "generation_audio_grok_voice", "generation_audio_grok_language",
  "generation_audio_grok_format", "generation_audio_grok_speed", "generation_audio_glm_voice",
  "generation_audio_glm_format", "generation_audio_glm_speed", "generation_audio_mimo_voice",
  "generation_audio_mimo_format", "generation_audio_mimo_voice_design_prompt", "generation_audio_mimo_voice_clone_node_id",
  "generation_audio_gemini_voice", "audio_task_id", "audio_task_result_id", "duration_ms", "mime_type",
  "panorama_source_prompt", "panorama_final_prompt", "panorama_projection", "director_project", "script_project", "script_operation", "camera_control",
  "batch_child_ids", "batch_root_id", "batch_primary_id", "batch_expanded", "created_at",
]);

const CANVAS_CLIPBOARD_CONNECTION_FIELDS = new Set<keyof CanvasConnection>([
  "id", "from_node_id", "to_node_id",
]);

const generationSettings = [
  "generation_model", "generation_size", "generation_resolution", "generation_quality", "generation_count",
  "generation_image_options", "generation_output_format", "generation_output_compression", "generation_stream",
  "generation_partial_images", "generation_snap_to_multiple_16", "generation_response_format_b64_json",
  "generation_codex_cli_compatibility", "generation_video_draft", "generation_video_parameters",
  "generation_video_model", "generation_video_size", "generation_video_seconds", "generation_video_resolution",
  "generation_video_audio", "generation_video_watermark", "generation_video_reference_mode", "generation_text_model",
  "generation_audio_model", "generation_audio_voice", "generation_audio_format", "generation_audio_speed",
  "generation_audio_instructions", "generation_audio_grok_voice", "generation_audio_grok_language",
  "generation_audio_grok_format", "generation_audio_grok_speed", "generation_audio_glm_voice",
  "generation_audio_glm_format", "generation_audio_glm_speed", "generation_audio_mimo_voice",
  "generation_audio_mimo_format", "generation_audio_mimo_voice_design_prompt", "generation_audio_gemini_voice",
  "camera_control", "generation_workflow_inputs",
] satisfies (keyof CanvasNode)[];

export function canCopyCanvasSettings(type: CanvasNode["type"]): type is "text" | "image" | "video" | "panorama" | "audio" {
  return type === "text" || type === "image" || type === "video" || type === "panorama" || type === "audio";
}

export function copyCanvasSettings(source: CanvasNode, imageDraft?: string): Partial<CanvasNode> {
  const settings: Partial<CanvasNode> = {};
  for (const key of generationSettings) {
    if (source[key] !== undefined) Object.assign(settings, { [key]: structuredClone(source[key]) });
  }
  const input = source.type === "text" ? source.composer_content
    : source.type === "panorama" ? source.panorama_source_prompt ?? source.prompt
    : source.type === "image" ? imageDraft?.trim() || source.prompt : source.prompt;
  const prompt = (input || "").replace(CANVAS_CONFIG_REFERENCE_PATTERN, "").trim();
  if (source.type === "text") return { ...settings, composer_content: prompt };
  if (source.type === "panorama") return { ...settings, panorama_source_prompt: prompt };
  return { ...settings, prompt };
}

export function copyCanvasInputs(connections: readonly CanvasConnection[], originalID: string, copyID: string, newID: () => string) {
  return connections.filter(edge => edge.to_node_id === originalID)
    .map(edge => ({ ...edge, id: newID(), to_node_id: copyID }));
}

export function remapCanvasNodeReferences(node: CanvasNode, idMap: ReadonlyMap<string, string>): CanvasNode {
  const childIDs = node.batch_child_ids?.flatMap((id) => idMap.has(id) ? [idMap.get(id)!] : []);
  const project = node.script_project ? detachScriptNodes(node.script_project, new Set(
    node.script_project.assets.map((asset) => asset.image_node_id).filter((id) => id && !idMap.has(id)),
  )) : undefined;
  return {
    ...node,
    // Pasting reuses the content, not the originating project's generation task.
    task_id: undefined,
    audio_task_id: undefined,
    audio_task_result_id: undefined,
    generation_started_at: undefined,
    generation_progress: undefined,
    generation_status: node.generation_status === "loading" ? "idle" : node.generation_status,
    script_project: project ? { ...project,
      merged_video_node_id: idMap.get(project.merged_video_node_id || ""),
      merged_video_fingerprint: undefined,
      assets: project.assets.map((asset) => ({ ...asset, image_node_id: idMap.get(asset.image_node_id) || "" })),
      shots: project.shots.map((shot) => ({ ...shot,
        source_node_id: idMap.get(shot.source_node_id || ""),
        image_node_id: idMap.get(shot.image_node_id || ""),
        video_node_id: idMap.get(shot.video_node_id || ""),
        image_outdated: idMap.has(shot.image_node_id || "") && shot.image_outdated,
        video_outdated: idMap.has(shot.video_node_id || "") && shot.video_outdated,
      })),
    } : undefined,
    group_id: node.group_id ? idMap.get(node.group_id) : undefined,
    batch_root_id: node.batch_root_id ? idMap.get(node.batch_root_id) : undefined,
    batch_child_ids: childIDs?.length ? childIDs : undefined,
    batch_primary_id: node.batch_primary_id && childIDs?.includes(idMap.get(node.batch_primary_id) || "") ? idMap.get(node.batch_primary_id) : undefined,
    batch_expanded: childIDs?.length ? node.batch_expanded : undefined,
    composer_content: node.composer_content?.replace(CANVAS_CONFIG_REFERENCE_PATTERN, (token, id: string) => (
      idMap.has(id) ? `@[node:${idMap.get(id)}]` : token
    )),
    generation_video_first_frame_node_id: idMap.get(node.generation_video_first_frame_node_id || "") || node.generation_video_first_frame_node_id,
    generation_video_last_frame_node_id: idMap.get(node.generation_video_last_frame_node_id || "") || node.generation_video_last_frame_node_id,
    generation_audio_mimo_voice_clone_node_id: idMap.get(node.generation_audio_mimo_voice_clone_node_id || "") || node.generation_audio_mimo_voice_clone_node_id,
  };
}

export function normalizeCanvasClipboard(value: unknown): CanvasClipboard | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as { type?: unknown; nodes?: unknown; connections?: unknown };
  if (Object.keys(candidate).some((key) => key !== "type" && key !== "nodes" && key !== "connections")) return null;
  if (candidate.type !== undefined && candidate.type !== "yunmian-canvas-nodes") return null;
  if (!Array.isArray(candidate.nodes) || candidate.nodes.length === 0 || candidate.nodes.length > 500) return null;

  const ids = new Set<string>();
  const nodes: CanvasNode[] = [];
  for (const raw of candidate.nodes) {
    if (!raw || typeof raw !== "object") return null;
    const source = raw as Partial<CanvasNode>;
    if (Object.keys(source).some((key) => !CANVAS_CLIPBOARD_NODE_FIELDS.has(key as keyof CanvasNode))) return null;
    if (!validContentFields(source)) return null;
    if (source.script_project !== undefined && (source.type !== "script" || !isCanvasScriptProject(source.script_project))) return null;
    if (source.media_metadata !== undefined) {
      const metadata=source.media_metadata;
      if (!metadata || !Number.isInteger(metadata.width) || metadata.width<1 || metadata.width>32768 || !Number.isInteger(metadata.height) || metadata.height<1 || metadata.height>32768 || !Number.isInteger(metadata.duration_ms) || metadata.duration_ms<1 || metadata.duration_ms>86400000 || metadata.has_audio!==undefined && typeof metadata.has_audio!=="boolean") return null;
    }
    if (source.media_silent_clips!==undefined && (!Number.isInteger(source.media_silent_clips) || source.media_silent_clips<0 || source.media_silent_clips>200)) return null;
    const id = String(source.id || "").trim();
    const type = source.type;
    if (!id || id.length > 128 || ids.has(id) || typeof type !== "string" || !Object.hasOwn(nodeSpecs, type)) return null;
    if (!isFiniteNumber(source.x) || !isFiniteNumber(source.y) || Math.abs(source.x) > 1e7 || Math.abs(source.y) > 1e7) return null;
    if (!isFiniteNumber(source.width) || !isFiniteNumber(source.height) || source.width <= 0 || source.height <= 0 || source.width > 20000 || source.height > 20000) return null;
    if (source.font_size !== undefined && (!isFiniteNumber(source.font_size) || source.font_size < 10 || source.font_size > 32)) return null;
    if (!isFiniteNumber(source.scale_x) || !isFiniteNumber(source.scale_y) || source.scale_x <= 0 || source.scale_y <= 0) return null;
    if (source.composer_content !== undefined && (typeof source.composer_content !== "string" || source.composer_content.length > 12000)) return null;
    if (source.group_id !== undefined && (typeof source.group_id !== "string" || source.group_id.length > 128 || source.group_id === id || type === "group")) return null;
    if (source.generation_model !== undefined && (typeof source.generation_model !== "string" || source.generation_model.trim().length > 256)) return null;
    if (source.generation_video_model !== undefined && (typeof source.generation_video_model !== "string" || source.generation_video_model.trim().length > 256)) return null;
    if (source.generation_video_size !== undefined && (typeof source.generation_video_size !== "string" || source.generation_video_size.length > 64)) return null;
    if (source.generation_video_seconds !== undefined && (!isFiniteNumber(source.generation_video_seconds) || source.generation_video_seconds !== -1 && source.generation_video_seconds < 1 || source.generation_video_seconds > Number.MAX_SAFE_INTEGER || !Number.isInteger(source.generation_video_seconds))) return null;
    if (source.generation_video_resolution !== undefined && (typeof source.generation_video_resolution !== "string" || source.generation_video_resolution.length > 64)) return null;
    if (source.batch_child_ids !== undefined && (!Array.isArray(source.batch_child_ids) || source.batch_child_ids.some((childID) => typeof childID !== "string"))) return null;
    if (source.generation_reference_urls !== undefined && (!Array.isArray(source.generation_reference_urls) || source.generation_reference_urls.some((url) => typeof url !== "string"))) return null;
    if (source.generation_video_reference_urls !== undefined && (!Array.isArray(source.generation_video_reference_urls) || source.generation_video_reference_urls.some((url) => typeof url !== "string"))) return null;
    if (source.generation_video_reference_mode !== undefined && source.generation_video_reference_mode !== "first-frame" && source.generation_video_reference_mode !== "reference") return null;
    if (source.generation_video_reference_image_urls !== undefined && (!Array.isArray(source.generation_video_reference_image_urls) || source.generation_video_reference_image_urls.some((url) => typeof url !== "string"))) return null;
    if (source.generation_video_reference_audio_urls !== undefined && (!Array.isArray(source.generation_video_reference_audio_urls) || source.generation_video_reference_audio_urls.some((url) => typeof url !== "string"))) return null;
    if (source.generation_video_first_frame_node_id !== undefined && typeof source.generation_video_first_frame_node_id !== "string") return null;
    if (source.generation_video_last_frame_url !== undefined && typeof source.generation_video_last_frame_url !== "string") return null;
    if (source.generation_video_last_frame_node_id !== undefined && typeof source.generation_video_last_frame_node_id !== "string") return null;
	    ids.add(id);
    nodes.push({ ...source, id, type, x: source.x, y: source.y, width: source.width, height: source.height, scale_x: source.scale_x, scale_y: source.scale_y } as CanvasNode);
  }
  const nodeByID = new Map(nodes.map((node) => [node.id, node]));
  if (nodes.some((node) => node.group_id && nodeByID.get(node.group_id)?.type !== "group")) return null;

  if (candidate.connections !== undefined && !Array.isArray(candidate.connections)) return null;
  const connections = (candidate.connections || []) as unknown[];
  if (connections.length > 2000) return null;
  const connectionIDs = new Set<string>();
  const connectionPairs = new Set<string>();
  const normalizedConnections: CanvasConnection[] = [];
  for (const raw of connections) {
    if (!raw || typeof raw !== "object") return null;
    const source = raw as Partial<CanvasConnection>;
    if (Object.keys(source).some((key) => !CANVAS_CLIPBOARD_CONNECTION_FIELDS.has(key as keyof CanvasConnection))) return null;
    const id = String(source.id || "").trim();
    const fromNodeID = String(source.from_node_id || "").trim();
    const toNodeID = String(source.to_node_id || "").trim();
    const pair = `${fromNodeID}\u0000${toNodeID}`;
    if (!id || id.length > 128 || connectionIDs.has(id) || !ids.has(fromNodeID) || !ids.has(toNodeID) || fromNodeID === toNodeID || connectionPairs.has(pair)) return null;
    if (!canCreateCanvasConnection(fromNodeID, toNodeID, [], nodes)) return null;
    connectionIDs.add(id);
    connectionPairs.add(pair);
    normalizedConnections.push({ ...source, id, from_node_id: fromNodeID, to_node_id: toNodeID } as CanvasConnection);
  }

  return { nodes, connections: normalizedConnections };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
