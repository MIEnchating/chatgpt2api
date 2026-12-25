import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";
import { UploadSimpleIcon as Upload } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { LoadingState } from "@/components/ui/loading-state";
import { CanvasImageParameterPopover } from "@/app/canvas/canvas-image-parameters";
import { CanvasInlineModelSelect } from "@/app/canvas/canvas-inline-model-select";
import { CanvasPromptLibrary } from "@/app/canvas/canvas-prompt-library";
import { CanvasResourceMentionTextarea } from "@/app/canvas/canvas-resource-mention-textarea";
import type { CanvasResourceReference } from "@/app/canvas/canvas-resources";
import { CanvasGenerationFooter, type CanvasPromptOptimizationAction } from "@/app/canvas/canvas-generation-footer";
import { CanvasNodeInputContent } from "./canvas-node-input";
import { CanvasNodeInputToolbar } from "@/app/canvas/canvas-node-input-toolbar";
import { PromptTextareaFrame } from "@/components/generation/prompt-textarea-frame";
import { ImageSquareIcon as ImageIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import type { PointerEvent } from "react";
import type { CanvasNode } from "@/services/api/canvas";
import { EmptyState } from "@/components/ui/empty-state";
import { canvasGenerationNeedsRecovery } from "./canvas-generation-context";

const LazyCanvasPanoramaViewer = lazy(() => import("./canvas-panorama-viewer").then(module => ({ default: module.CanvasPanoramaViewer })));

export function CanvasPanoramaNode({ node, onOpen, onMoveStart }: { node: CanvasNode; onOpen?: () => void; onMoveStart?: (event: PointerEvent<HTMLButtonElement>) => void }) {
  if (node.generation_status !== "loading" && canvasGenerationNeedsRecovery(node)) return <EmptyState compact title="待同步" description={node.generation_error || "正在恢复原任务结果"} className="size-full min-h-0 px-4" />;
  return node.url ? <CanvasPanoramaViewer src={node.url} alt={node.title || "全景图"} proxyGeneratedPanorama={Boolean(node.task_id && !node.storage_key)} onMoveStart={onMoveStart} onOpen={onOpen} /> : <EmptyState compact icon={ImageIcon} title="空全景图节点" description="描述场景，生成可沉浸浏览的 360° 全景图" className="size-full min-h-0 px-4" />;
}

export function CanvasPanoramaViewer(props: ComponentProps<typeof LazyCanvasPanoramaViewer>) {
  return (
    <Suspense fallback={<LoadingState label="正在加载全景图" className="min-h-0" />}>
      <LazyCanvasPanoramaViewer {...props} />
    </Suspense>
  );
}

export function CanvasPanoramaPromptPanel({ node, mentionReferences, onReferenceSelect, imageModel, imageModels, running, optimization, busy, uploading, canGenerate, onChange, onPromptChange, onUpload, onGenerate, onStop }: { node: CanvasNode; mentionReferences: readonly CanvasResourceReference[]; onReferenceSelect: (reference: CanvasResourceReference) => void; imageModel: string; imageModels: string[]; running: boolean; optimization: CanvasPromptOptimizationAction; busy: boolean; uploading: boolean; canGenerate: boolean; onChange: (patch: Partial<CanvasNode>) => void; onPromptChange: (value: string, commit?: boolean) => void; onUpload: () => void; onGenerate: () => void; onStop: () => void }) {
  const prompt = node.panorama_source_prompt ?? node.prompt ?? "";
  const selectedModel = node.generation_model?.trim() || imageModel;
  return (
    <CanvasNodeInputContent toolbar={<CanvasNodeInputToolbar
        upload={node.url && <Button variant="ghost" size="icon-sm" type="button" aria-label="替换图片" data-tooltip="替换图片" disabled={uploading || running} onClick={onUpload} className="grid shrink-0 place-items-center disabled:opacity-50">{uploading ? <Spinner /> : <Upload />}</Button>}
        action={<CanvasGenerationFooter running={running} optimization={optimization} disabled={!running && (busy || !canGenerate || !imageModels.includes(selectedModel))} onGenerate={onGenerate} onStop={onStop} />}>
        <CanvasInlineModelSelect priceKind="image" value={selectedModel} models={imageModels} label="全景图模型" onChange={(value) => onChange({ generation_model: value, generation_size: "2:1" })} />
        <CanvasImageParameterPopover node={{ ...node, generation_size: "2:1" }} imageModel={imageModel} imageModels={imageModels} onChange={(patch) => onChange({ ...patch, generation_size: "2:1" })} showModel={false} showSize={false} />
        <CanvasPromptLibrary onSelect={(value) => onPromptChange(value, true)} />
      </CanvasNodeInputToolbar>}>
      <PromptTextareaFrame value={prompt} className="min-h-0 flex-1">
        <CanvasResourceMentionTextarea references={mentionReferences} onReferenceSelect={onReferenceSelect} value={prompt} onChange={onPromptChange} onBlur={(event) => onPromptChange(event.target.value, true)} placeholder="描述一个完整的 360 度环境，包括前后左右、地面与天空" containerClassName="min-h-full" className="min-h-full resize-none overflow-hidden py-0" />
      </PromptTextareaFrame>
    </CanvasNodeInputContent>
  );
}
