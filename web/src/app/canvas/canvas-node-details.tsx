import { GenerationErrorCopy } from "@/components/generation/generation-error-copy";
import type { ReactNode } from "react";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";

import { ImagePreview } from "@/components/image-preview";
import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton, CodeBlockHeader, CodeBlockTitle } from "@/components/ui/code-block";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipHint } from "@/components/ui/tooltip";
import { formatImageSizeDisplay, IMAGE_QUALITY_OPTIONS } from "@/lib/image-options";
import type { CanvasNode } from "@/services/api/canvas";
import { canvasConfigPromptDisplay, type CanvasConfigInput } from "./canvas-config-inputs";
import { contentFormats } from "./canvas-content";
import { nodeMeta } from "./canvas-node-icons";
import { canvasGenerationStatusLabel, canvasNodeInfoJSON } from "./canvas-node-info";

export function CanvasNodeInfoContent({ node, configInputs }: { node: CanvasNode; configInputs: CanvasConfigInput[] }) {
  const { icon: NodeIcon, label: typeLabel } = nodeMeta[node.type];
  const preview = (node.type === "image" || node.type === "panorama") && node.url;
  const dimensions = node.natural_width && node.natural_height ? `${node.natural_width} × ${node.natural_height} px` : "";
  const fileSize = node.bytes ? formatCanvasFileBytes(node.bytes) : "";
  const quality = IMAGE_QUALITY_OPTIONS.find(option => option.value === node.generation_quality)?.label;
  const title = node.title && node.title !== node.prompt ? node.title : typeLabel;
  return <>
    <DialogHeader className="min-w-0 flex-row items-center gap-2 py-3 pr-12 pl-4 sm:gap-3 sm:pl-5">
      <DialogTitle className="flex shrink-0 items-center gap-2 leading-6"><NodeIcon className="size-5" /><span>节点详情</span></DialogTitle>
      <Separator orientation="vertical" className="my-1" />
      <DialogDescription className="min-w-0 flex-1 truncate" data-tooltip={title}>{title}</DialogDescription>
      {node.generation_status && <Badge variant={node.generation_status === "error" ? "destructive" : "secondary"}>
        {node.generation_status === "success" && <CheckCircleIcon />}
        {canvasGenerationStatusLabel(node.generation_status)}
      </Badge>}
    </DialogHeader>
    <Separator />
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      {preview && <figure className="canvas-grid canvas-image-preview-grid flex h-[min(30dvh,260px)] shrink-0 flex-col gap-3 p-3 md:h-auto md:w-[52%] md:gap-5 md:p-6">
        <ImagePreview src={preview} alt={node.title || typeLabel} className="min-h-0 w-full flex-1 object-contain" />
        {(dimensions || fileSize) && <figcaption className="text-center text-xs text-muted-foreground tabular-nums">
          {[dimensions, fileSize].filter(Boolean).join(" · ")}
        </figcaption>}
      </figure>}
      <Tabs defaultValue="info" className="min-h-0 min-w-0 flex-1 gap-0">
        <TabsList variant="line" aria-label="节点数据" className="mx-3 mt-2 mb-1 shrink-0 gap-3 sm:mx-5">
          <TabsTrigger value="info">概览</TabsTrigger>
          <TabsTrigger value="resources">资源与 ID</TabsTrigger>
          <TabsTrigger value="json">JSON</TabsTrigger>
        </TabsList>
        <Separator />
        <TabsContent value="info" className="min-h-0 data-active:flex data-active:flex-col">
          <ScrollArea contentClassName="grid gap-5 p-4 sm:p-6">
            {node.generation_error && <ErrorAlert>
              <AlertTitle>失败原因</AlertTitle>
              <AlertDescription className="whitespace-pre-wrap [overflow-wrap:anywhere]">{node.generation_error}<GenerationErrorCopy node={node} /></AlertDescription>
            </ErrorAlert>}
            {node.prompt && <PromptSection label="提示词" value={node.prompt} />}
            {node.composer_content && <PromptSection label="组装提示词" value={canvasConfigPromptDisplay(node.composer_content, configInputs)} />}
            {(node.generation_model || node.generation_type || node.generation_size || quality || node.generation_resolution) && <InfoSection title="生成信息">
              {node.generation_model && <InfoRow label="模型" value={node.generation_model} />}
              {node.generation_type && <InfoRow label="请求类型" value={node.generation_type === "edit" ? "图片编辑" : "图片生成"} />}
              {node.generation_size && <InfoRow label={node.generation_size.includes(":") ? "画面比例" : "请求尺寸"} value={formatImageSizeDisplay(node.generation_size)} />}
              {node.generation_resolution && <InfoRow label="分辨率" value={node.generation_resolution} />}
              {quality && <InfoRow label="画质" value={quality} />}
            </InfoSection>}
            <InfoSection title="基础信息">
              {!preview && dimensions && <InfoRow label="原始尺寸" value={dimensions} />}
              {!preview && fileSize && <InfoRow label="文件大小" value={fileSize} />}
              <InfoRow label="画布尺寸" value={`${Math.round(node.width)} × ${Math.round(node.height)}`} />
              <InfoRow label="位置" value={`${Math.round(node.x)}, ${Math.round(node.y)}`} />
              {node.document_format && <InfoRow label="内容格式" value={contentFormats[node.document_format]} />}
              {node.type === "text" && <InfoRow label="字号" value={`${node.font_size || 14}px`} />}
              {node.batch_child_ids && node.batch_child_ids.length > 1 && <InfoRow label={node.type === "text" ? "文本版本" : "图片组"} value={`${node.batch_child_ids.length} ${node.type === "text" ? "版" : "张"}`} />}
              {node.created_at && <InfoRow label="创建时间" value={new Date(node.created_at).toLocaleString("zh-CN")} />}
            </InfoSection>
          </ScrollArea>
        </TabsContent>
        <TabsContent value="resources" className="min-h-0 data-active:flex data-active:flex-col">
          <ScrollArea contentClassName="grid gap-5 p-4 sm:p-6">
            <ResourceField label="节点 ID" value={node.id} />
            {node.task_id && <ResourceField label="任务 ID" value={node.task_id} />}
            {node.url && <ResourceField label={`${typeLabel}地址`} value={node.url} />}
          </ScrollArea>
        </TabsContent>
        <TabsContent value="json" className="min-h-0 p-3 data-active:flex sm:p-4">
          <NodeJSON node={node} />
        </TabsContent>
      </Tabs>
    </div>
  </>;
}

function PromptSection({ label, value }: { label: string; value: string }) {
  return <section className="min-w-0 space-y-2">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-medium">{label}</h3>
      <TooltipHint content={`复制${label}`}><CodeBlockCopyButton size="icon-sm" aria-label={`复制${label}`} value={value} /></TooltipHint>
    </div>
    <p className="leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</p>
  </section>;
}

function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="min-w-0 space-y-3 not-first:border-t not-first:pt-5">
    <h3 className="font-medium">{title}</h3>
    <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-4 gap-y-2.5">{children}</dl>
  </section>;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <>
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="tabular-nums [overflow-wrap:anywhere]">{value}</dd>
  </>;
}

function ResourceField({ label, value }: { label: string; value: string }) {
  return <CodeBlock size="sm">
    <CodeBlockHeader>
      <CodeBlockTitle>{label}</CodeBlockTitle>
      <TooltipHint content={`复制${label}`}><CodeBlockCopyButton className="ml-auto" aria-label={`复制${label}`} value={value} /></TooltipHint>
    </CodeBlockHeader>
    <CodeBlockContent wrap className="[&>code]:wrap-anywhere">{value.startsWith("data:") ? "内嵌资源" : value}</CodeBlockContent>
  </CodeBlock>;
}

function NodeJSON({ node }: { node: CanvasNode }) {
  const json = canvasNodeInfoJSON(node);
  return <CodeBlock size="sm">
    <CodeBlockHeader>
      <CodeBlockTitle>原始数据</CodeBlockTitle>
      <CodeBlockCopyButton size="sm" className="ml-auto" aria-label="复制 JSON" value={json}>复制 JSON</CodeBlockCopyButton>
    </CodeBlockHeader>
    <CodeBlockContent wrap className="[&>code]:wrap-anywhere">{json}</CodeBlockContent>
  </CodeBlock>;
}

function formatCanvasFileBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "-";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
