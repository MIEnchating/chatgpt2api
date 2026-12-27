import type { CanvasConnection, CanvasNode } from "@/services/api/canvas";

export const CANVAS_CONFIG_REFERENCE_PATTERN = /@\[node:([^\]]+)\]/g;

export type CanvasConfigInput = {
  nodeID: string;
  groupID?: string;
  groupTitle?: string;
  type: "image" | "video" | "audio" | "text";
  title: string;
  text?: string;
  url?: string;
};

export type CanvasInputIndex = {
  nodeByID: Map<string, CanvasNode>;
  configInputsByNodeID: Map<string, CanvasConfigInput[]>;
  configTargetBySourceID: Map<string, string>;
};

const inputIndexes = new WeakMap<readonly CanvasNode[], WeakMap<readonly CanvasConnection[], CanvasInputIndex>>();

// Rendered document snapshots replace arrays on edits; mutable draft builders use buildCanvasInputIndex.
export function canvasSnapshotInputIndex(nodes: readonly CanvasNode[], connections: readonly CanvasConnection[]): CanvasInputIndex {
  let byConnections = inputIndexes.get(nodes);
  const cached = byConnections?.get(connections);
  if (cached) return cached;
  const index = buildCanvasInputIndex(nodes, connections);
  if (!byConnections) {
    byConnections = new WeakMap();
    inputIndexes.set(nodes, byConnections);
  }
  byConnections.set(connections, index);
  return index;
}

export function buildCanvasInputIndex(
  nodes: readonly CanvasNode[],
  connections: readonly CanvasConnection[],
): CanvasInputIndex {
  const nodeByID = new Map(nodes.map((node) => [node.id, node]));
  const configInputsByNodeID = new Map<string, CanvasConfigInput[]>();
  const configTargetBySourceID = new Map<string, string>();
  const members = new Map<string, CanvasNode[]>();
  for (const node of nodes) {
    if (!node.group_id || node.type === "image" && node.batch_root_id) continue;
    const group = members.get(node.group_id);
    if (group) group.push(node);
    else members.set(node.group_id, [node]);
  }
  const seen = new Map<string, Set<string>>();
  function addInput(source: CanvasNode, targetID: string, groupID?: string) {
    if (source.id === targetID || seen.get(targetID)?.has(source.id)) return;
    // A script's own shots use the individual shot prompt, not the entire screenplay.
    if (source.script_project?.shots.some(shot => shot.image_node_id === targetID || shot.video_node_id === targetID)) return;
    let input: CanvasConfigInput | null = null;
    if (source?.type === "image" && String(source.url || "").trim()) {
      input = { nodeID: source.id, type: "image", title: source.title || "图片", url: String(source.url).trim() };
    } else if (source?.type === "panorama" && String(source.url || "").trim()) {
      input = { nodeID: source.id, type: "image", title: source.title || "全景图", url: String(source.url).trim() };
    } else if ((source?.type === "video" || source?.type === "audio") && String(source.url || "").trim()) {
      input = { nodeID: source.id, type: source.type, title: source.title || (source.type === "video" ? "视频" : "音频"), url: String(source.url).trim() };
    } else if ((source?.type === "text" || source?.type === "script") && String(source.prompt || "").trim()) {
      input = { nodeID: source.id, type: "text", title: source.title || "文字", text: String(source.prompt).trim() };
    } else if (source?.type === "document" && String(source.document_source || "").trim()) {
      input = { nodeID: source.id, type: "text", title: source.title || "内容", text: source.document_source };
    }
    if (!input) return;
    if (groupID) {
      input.groupID = groupID;
      input.groupTitle = nodeByID.get(groupID)?.title || "分组";
    }
    const inputs = configInputsByNodeID.get(targetID);
    if (inputs) {
      inputs.push(input);
      seen.get(targetID)!.add(source.id);
    } else {
      configInputsByNodeID.set(targetID, [input]);
      seen.set(targetID, new Set([source.id]));
    }
  }
  connections.forEach((connection) => {
    const source = nodeByID.get(connection.from_node_id);
    const target = nodeByID.get(connection.to_node_id);
    if (!configTargetBySourceID.has(connection.from_node_id) && target?.type === "config") {
      configTargetBySourceID.set(connection.from_node_id, connection.to_node_id);
    }
    if (source?.type === "group") {
      for (const member of members.get(source.id) || []) addInput(member, connection.to_node_id, source.id);
    } else if (source) addInput(source, connection.to_node_id);
  });
  return { nodeByID, configInputsByNodeID, configTargetBySourceID };
}

export function canvasGenerationInputsFromIndex(nodeID: string, index: CanvasInputIndex) {
  const directInputs = index.configInputsByNodeID.get(nodeID) || [];
  const configNodeID = index.configTargetBySourceID.get(nodeID);
  if (!configNodeID) return directInputs;
  const inputs = (index.configInputsByNodeID.get(configNodeID) || []).filter((input) => input.nodeID !== nodeID);
  const existingIDs = new Set(inputs.map((input) => input.nodeID));
  return [...inputs, ...directInputs.filter((input) => !existingIDs.has(input.nodeID))];
}

export function canvasConfigInputs(
  configNodeID: string,
  nodes: readonly CanvasNode[],
  connections: readonly CanvasConnection[],
) {
  return buildCanvasInputIndex(nodes, connections).configInputsByNodeID.get(configNodeID) || [];
}

export function canvasGenerationInputs(
  nodeID: string,
  nodes: readonly CanvasNode[],
  connections: readonly CanvasConnection[],
) {
  return canvasGenerationInputsFromIndex(nodeID, buildCanvasInputIndex(nodes, connections));
}

export function canvasConfigInputLabels(inputs: readonly CanvasConfigInput[]) {
  const names = { image: "图片", video: "视频", audio: "音频", text: "文本" };
  const counts = { image: 0, video: 0, audio: 0, text: 0 };
  const byID = new Map<string, string>();
  for (const { nodeID, type } of inputs) {
    byID.set(nodeID, names[type] + ++counts[type]);
  }
  // All unconnected candidates of a given type would occupy the same next slot.
  const labelFor = (input: CanvasConfigInput) => byID.get(input.nodeID) ?? names[input.type] + (counts[input.type] + 1);
  return { byID, labelFor };
}

export function canvasConfigUsesConnectedText(inputs: readonly CanvasConfigInput[]) {
  return inputs.some((input) => input.type === "text" && Boolean(input.text?.trim()));
}

export function canGenerateCanvasConfig(node: CanvasNode, inputs: readonly CanvasConfigInput[]) {
  const hasComposerContent = Boolean(String(node.composer_content ?? node.prompt ?? "").trim());
  if (node.generation_mode === "audio") {
    return hasComposerContent || inputs.some((input) => input.type === "text" && Boolean(input.text));
  }
  return hasComposerContent || inputs.some((input) => Boolean(input.text || input.url));
}

export function canvasConfigPromptDisplay(value: string, inputs: readonly CanvasConfigInput[]) {
  if (!value.includes("@[node:")) return value;
  const { byID } = canvasConfigInputLabels(inputs);
  return value.replace(CANVAS_CONFIG_REFERENCE_PATTERN, (token, nodeID: string) => byID.get(nodeID) ?? token);
}
