import type { PointerEvent, ReactNode } from "react";
import type { ImageGenerationPreferences } from "@/lib/api";
import type { CanvasNode } from "@/services/api/canvas";
import type { scriptProductionSummary } from "./canvas-script";
import { CanvasAudioNode } from "./canvas-audio-node";
import { CanvasConfigNode, type ConfigInputSummary } from "./canvas-config-node";
import { CanvasDirectorNodePanel } from "./canvas-director-node-panel";
import { CanvasDocumentPreview } from "./canvas-document-node";
import { CanvasImageNode } from "./canvas-image-node";
import { CanvasPanoramaNode } from "./canvas-panorama-node";
import { CanvasScriptNode } from "./canvas-script-node";
import { CanvasTextNode } from "./canvas-text-node";
import { CanvasVideoNode } from "./canvas-video-node";

export type NodeViewProps = {
  node: CanvasNode;
  readOnly: boolean;
  documentInput?: string | null;
  referenceImage?: string;
  scriptCompletedSteps?: readonly boolean[];
  scriptSummary?: ReturnType<typeof scriptProductionSummary>;
  exporting: boolean;
  imageDisplay: ImageGenerationPreferences["canvas_image_display"];
  selected: boolean;
  configInputSummary: ConfigInputSummary;
  onPointerDown: (event: PointerEvent, nodeID: string) => void;
  onActivate: (nodeID: string) => void;
  onViewImage: (nodeID: string) => void;
  onFocusNode: (nodeID: string) => void;
  onDirectorOpen: (nodeID: string) => void;
  onScriptOpen: (nodeID: string) => void;
  onRetry: (nodeID: string) => void;
  onMediaLoad: (nodeID: string, width: number, height: number, bytes?: number, sourceURL?: string, durationMS?: number) => void;
};

const renderers = {
  config: ({ node, configInputSummary }) => <CanvasConfigNode node={node} inputs={configInputSummary} />,
  document: ({ node, documentInput }) => <CanvasDocumentPreview format={node.document_format} source={node.document_source} input={documentInput ?? null} />,
  script: ({ node, scriptCompletedSteps, scriptSummary, onScriptOpen, onFocusNode, onPointerDown }) =>
    <CanvasScriptNode node={node} completedSteps={scriptCompletedSteps} summary={scriptSummary} onOpen={() => onScriptOpen(node.id)} onFocusMovie={onFocusNode} onDrag={(event) => onPointerDown(event, node.id)} />,
  director: ({ node, readOnly, onDirectorOpen }) => <CanvasDirectorNodePanel onOpen={readOnly ? undefined : () => onDirectorOpen(node.id)} />,
  audio: ({ node }) => <CanvasAudioNode node={node} />,
  panorama: ({ node, onViewImage, onPointerDown }) =>
    <CanvasPanoramaNode node={node} onOpen={node.url ? () => onViewImage(node.id) : undefined} onMoveStart={event => onPointerDown(event, node.id)} />,
  image: ({ node, exporting, imageDisplay, onRetry, onMediaLoad }) =>
    <CanvasImageNode node={node} exporting={exporting} imageDisplay={imageDisplay} onRetry={() => onRetry(node.id)} onMediaLoad={(width, height, bytes) => onMediaLoad(node.id, width, height, bytes, node.url)} />,
  video: ({ node, selected, onViewImage, onRetry, onMediaLoad }) =>
    <CanvasVideoNode node={node} selected={selected} onOpen={() => onViewImage(node.id)} onRetry={() => onRetry(node.id)} onMediaLoad={(width, height, durationMS) => onMediaLoad(node.id, width, height, undefined, node.url, durationMS)} />,
  text: ({ node, referenceImage, onActivate, onRetry }) => <CanvasTextNode node={node} referenceImage={referenceImage} onActivate={() => onActivate(node.id)} onRetry={() => onRetry(node.id)} />,
  group: () => null,
} satisfies Record<CanvasNode["type"], (props: NodeViewProps) => ReactNode>;

export function CanvasNodeView(props: NodeViewProps) {
  const Renderer = renderers[props.node.type];
  return <Renderer {...props} />;
}
