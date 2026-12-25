import { CanvasCameraControl } from "@/app/canvas/canvas-camera-control";
import { CanvasGenerationFooter, type CanvasPromptOptimizationAction } from "@/app/canvas/canvas-generation-footer";
import { CanvasImageParameterPopover } from "@/app/canvas/canvas-image-parameters";
import { CanvasInlineModelSelect } from "@/app/canvas/canvas-inline-model-select";
import { CanvasPromptLibrary } from "@/app/canvas/canvas-prompt-library";
import { CanvasResourceMentionTextarea } from "@/app/canvas/canvas-resource-mention-textarea";
import type { CanvasResourceReference } from "@/app/canvas/canvas-resources";
import { PromptTextareaFrame } from "@/components/generation/prompt-textarea-frame";
import { CanvasNodeInputContent } from "./canvas-node-input";
import { CanvasNodeInputToolbar } from "@/app/canvas/canvas-node-input-toolbar";
import { ImageSquareIcon as ImagePlus } from "@phosphor-icons/react/dist/csr/ImageSquare";
import type { CanvasNode } from "@/services/api/canvas";
import type { ImageGenerationPreferences } from "@/lib/api";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { ImagePreview } from "@/components/image-preview";
import { ItemMedia } from "@/components/ui/item";
import { CanvasNodeGenerationError } from "./canvas-node-generation-error";

export function CanvasImageNode({ node, exporting, imageDisplay = "original", onRetry, onMediaLoad }: {
  node: CanvasNode;
  exporting: boolean;
  imageDisplay?: ImageGenerationPreferences["canvas_image_display"];
  onRetry: () => void;
  onMediaLoad: (width: number, height: number, bytes?: number) => void;
}) {
  if (node.generation_status === "error") return <CanvasNodeGenerationError node={node} onRetry={onRetry} />;
  if (node.url) return exporting || imageDisplay === "original"
    ? <AuthenticatedImage key={node.url} src={node.url} alt={node.title || node.prompt || "画布图片"} draggable={false} className="pointer-events-none size-full rounded-[inherit] object-contain" onLoad={exporting ? undefined : (event) => onMediaLoad(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
    : <ImagePreview key={node.url} src={node.url} alt={node.title || node.prompt || "画布图片"} draggable={false} className="pointer-events-none size-full rounded-[inherit] object-contain" onMetadata={onMediaLoad} />;
  return <div className="flex size-full flex-col items-center justify-center gap-3 bg-muted/35 px-4 text-center text-muted-foreground">
    <ItemMedia variant="icon" className="flex size-12 items-center justify-center"><ImagePlus className="size-5" /></ItemMedia>
    <span className="text-[11px] tracking-[0.16em] text-muted-foreground">空图片节点</span>
    <span className="text-[11px] text-muted-foreground/70">可拖入资产，或在节点上方上传</span>
  </div>;
}

export function CanvasImagePromptPanel({ node, prompt, onDraftChange, mentionReferences, onReferenceSelect, running, generationBusy, optimization, imageModel, imageModels, imageModelReady, cancelling, canStop, connectedPromptAvailable, onPromptChange, onParametersChange, onGenerate, onStop }: {
  node: CanvasNode;
  prompt: string;
  onDraftChange: (value: string) => void;
  mentionReferences: readonly CanvasResourceReference[];
  onReferenceSelect: (reference: CanvasResourceReference) => void;
  running: boolean;
  generationBusy: boolean;
  optimization: CanvasPromptOptimizationAction;
  imageModel: string;
  imageModels: string[];
  imageModelReady: boolean;
  cancelling: boolean;
  canStop: boolean;
  connectedPromptAvailable: boolean;
  onPromptChange: (value: string, commit?: boolean) => void;
  onParametersChange: (patch: Partial<CanvasNode>) => void;
  onGenerate: (prompt: string) => void;
  onStop: () => void;
}) {
  const editingExistingImage = Boolean(node.url);
  function updatePrompt(value: string) {
    onDraftChange(value);
    if (!editingExistingImage) onPromptChange(value);
  }

  function submit() {
    const value = prompt.trim();
    if ((!value && !connectedPromptAvailable) || running || generationBusy || !imageModelReady) return;
    onGenerate(value);
    onDraftChange("");
  }

  return (
    <CanvasNodeInputContent toolbar={<CanvasNodeInputToolbar action={<CanvasGenerationFooter
          running={running}
          stopping={cancelling}
          disabled={running ? !canStop || cancelling : !imageModelReady || (!prompt.trim() && !connectedPromptAvailable) || generationBusy}
          optimization={optimization}
          onGenerate={submit}
          onStop={onStop}
        />}>
        <CanvasInlineModelSelect priceKind="image" value={node.generation_model?.trim() || imageModel} models={imageModels} label="图片模型" onChange={(generation_model) => onParametersChange({ generation_model })} />
        <CanvasImageParameterPopover node={node} imageModel={imageModel} imageModels={imageModels} onChange={onParametersChange} showModel={false} />
        <CanvasCameraControl value={node.camera_control} onChange={(camera_control) => onParametersChange({ camera_control })} className="h-8 shrink-0" />
        <CanvasPromptLibrary onSelect={updatePrompt} />
      </CanvasNodeInputToolbar>}>
      <PromptTextareaFrame value={prompt} className="min-h-0 flex-1">
        <CanvasResourceMentionTextarea
          value={prompt}
          references={mentionReferences}
          onReferenceSelect={onReferenceSelect}
          onChange={updatePrompt}
          onSubmit={submit}
          onBlur={(event) => { if (!editingExistingImage) onPromptChange(event.target.value, true); }}
          aria-label="图片生成要求"
          placeholder={editingExistingImage ? "描述你想如何修改这张图" : "描述要生成的图片"}
          containerClassName="min-h-full"
          className="min-h-full resize-none overflow-hidden py-0"
        />
      </PromptTextareaFrame>
    </CanvasNodeInputContent>
  );
}
