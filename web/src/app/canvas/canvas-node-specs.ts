import type { CanvasNode, CanvasScriptProject } from "@/services/api/canvas";
import { canvasCenteredNodePosition, canvasEmptyMediaNodeFrame } from "./canvas-node-geometry";

type NodeType = CanvasNode["type"];
export type CanvasCreatableNodeType = Exclude<NodeType, "group" | "config">;

type NodeDefaults = {
  image: () => Partial<CanvasNode>;
  audio: () => Partial<CanvasNode>;
  video: () => Partial<CanvasNode>;
  textModel: string;
  script: () => CanvasScriptProject;
};

type NodeSpec = {
  label: string;
  description: string;
  size: { width: number; height: number };
  editor: Exclude<NodeType, "group"> | null;
  toolbar: "standard" | "document" | "script";
  defaults: (context: NodeDefaults) => Partial<CanvasNode>;
};

export const nodeSpecs = {
  text: {
    label: "文字", description: "记录想法与提示词", size: { width: 340, height: 240 },
    editor: "text", toolbar: "standard", defaults: () => ({ font_size: 14 }),
  },
  document: {
    label: "内容", description: "预览 Markdown、HTML 或 SVG", size: { width: 420, height: 300 },
    editor: "document", toolbar: "document", defaults: () => ({ document_format: "markdown" }),
  },
  image: {
    label: "图片", description: "生成或导入图片", size: { width: 340, height: 240 },
    editor: "image", toolbar: "standard", defaults: (context) => context.image(),
  },
  video: {
    label: "视频", description: "从文字或资产生成视频", size: { width: 420, height: 236 },
    editor: "video", toolbar: "standard", defaults: (context) => context.video(),
  },
  audio: {
    label: "音频", description: "创作配音与声音", size: { width: 340, height: 160 },
    editor: "audio", toolbar: "standard", defaults: (context) => context.audio(),
  },
  panorama: {
    label: "全景图", description: "创建沉浸式全景场景", size: { width: 340, height: 170 },
    editor: "panorama", toolbar: "standard",
    defaults: (context) => ({ ...context.image(), panorama_source_prompt: "", generation_size: "2:1" }),
  },
  script: {
    label: "脚本", description: "从故事创作分镜、资产与视频", size: { width: 300, height: 260 },
    editor: "script", toolbar: "script",
    defaults: (context) => ({ generation_text_model: context.textModel, script_project: context.script() }),
  },
  director: {
    label: "导演台", description: "编排镜头与场景", size: { width: 360, height: 320 },
    editor: null, toolbar: "standard", defaults: () => ({}),
  },
  config: {
    label: "生成配置", description: "连接资产并设置生成参数", size: { width: 360, height: 196 },
    editor: "config", toolbar: "standard",
    defaults: () => ({}),
  },
  group: {
    label: "组", description: "", size: { width: 760, height: 480 },
    editor: null, toolbar: "standard", defaults: () => ({}),
  },
} satisfies Record<NodeType, NodeSpec>;

export const canvasNodeTypes = Object.keys(nodeSpecs) as NodeType[];
export const CANVAS_NODE_DEFAULT_SIZE = Object.fromEntries(canvasNodeTypes.map(type => [type, nodeSpecs[type].size])) as Record<NodeType, NodeSpec["size"]>;

export function isCanvasMergedVideo(node: CanvasNode) {
  return node.type === "video" && node.generation_video_model === "local-video-merge";
}

export function canUploadCanvasMedia(node: CanvasNode) {
  return node.type === "image" || node.type === "video" || node.type === "audio" || node.type === "panorama";
}

export function hasCanvasImageToolbar(node: CanvasNode): node is CanvasNode & { type: "image" | "panorama"; url: string } {
  return (node.type === "image" || node.type === "panorama") && Boolean(node.url);
}

export function availableNodeTypes(disabled: readonly string[]) {
  return canvasNodeTypes.filter((type): type is CanvasCreatableNodeType => type !== "group" && type !== "config" && !disabled.includes(type));
}

export function createBlankNode(type: CanvasCreatableNodeType, id: string, createdAt: string, defaults: NodeDefaults,
  position: { center: { x: number; y: number } } | { origin: { x: number; y: number } }): CanvasNode {
  const spec = nodeSpecs[type];
  const node = canvasEmptyMediaNodeFrame<CanvasNode>({
    ...spec.defaults(defaults), id, type, title: spec.label, prompt: "", created_at: createdAt,
    ...spec.size, x: 0, y: 0, scale_x: 1, scale_y: 1,
  });
  const point = "center" in position ? canvasCenteredNodePosition(position.center, node.width, node.height) : position.origin;
  return { ...node, ...point };
}
