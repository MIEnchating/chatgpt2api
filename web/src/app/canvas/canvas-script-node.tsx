import type { ReasoningChoice } from "@/components/reasoning-effort-picker";
import type { PointerEvent } from "react";

import type { scriptProductionSummary } from "./canvas-script";
import { FieldError } from "@/components/ui/field";
import { useRef } from "react";
import { CanvasNodeActionBar } from "./canvas-node-toolbar";
import { TextAlignLeftIcon as AlignLeft } from "@phosphor-icons/react/dist/csr/TextAlignLeft";
import { ArrowRightIcon as ArrowRight } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon as Check } from "@phosphor-icons/react/dist/csr/Check";
import { DownloadSimpleIcon as Download } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { FilmStripIcon as Film } from "@phosphor-icons/react/dist/csr/FilmStrip";
import { ArrowClockwiseIcon as RotateCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { DotsSixVerticalIcon as GripVertical } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import type { CanvasNode } from "@/services/api/canvas";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { CanvasInlineModelSelect } from "./canvas-inline-model-select";
import { CanvasResourceMentionTextarea } from "./canvas-resource-mention-textarea";
import { CanvasGenerationFooter } from "./canvas-generation-footer";
import { CanvasNodeInputContent } from "./canvas-node-input";
import { CanvasNodeInputToolbar } from "./canvas-node-input-toolbar";
import { PromptTextareaFrame } from "@/components/generation/prompt-textarea-frame";
import type { CanvasResourceReference } from "./canvas-resources";

export function CanvasScriptNode({ node, completedSteps = [false, false, false], summary, onOpen, onFocusMovie, onDrag }: { node: CanvasNode; completedSteps?: readonly boolean[]; summary?: ReturnType<typeof scriptProductionSummary>; onOpen: () => void; onFocusMovie: (id: string) => void; onDrag: (event: PointerEvent) => void }) {
  const currentStep = completedSteps.findIndex((complete) => !complete);
  const shotCount = node.script_project?.shots.length ?? 0;
  const assetCount = node.script_project?.assets.length ?? 0;
  return (
    <div className="flex size-full flex-col gap-3 bg-card p-3 text-left">
      <div className="flex min-w-0 items-center gap-2">
        <Button type="button" variant="ghost" size="icon-sm" data-canvas-no-pan data-canvas-node-drag aria-label={`拖动节点：${node.title || "脚本"}`} className="size-6 shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing" onPointerDown={onDrag} onClick={(event) => event.stopPropagation()}>
          <GripVertical aria-hidden="true" />
        </Button>
        <AlignLeft className="size-4 shrink-0 text-muted-foreground" />
        <span className="text-sm font-medium">脚本制作</span>
        <span className="ml-auto text-xs text-muted-foreground">{shotCount} 镜头 · {assetCount} 资产</span>
      </div>
      {node.prompt ? (
        <p className="line-clamp-2 min-h-0 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
          {node.prompt}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">添加故事描述，开始创作分镜</p>
      )}
      <Separator />
      <ol aria-label="脚本制作进度" className="grid w-full grid-cols-3 gap-1">
        {["确认镜头", "准备资产", "合成提示词"].map((label, index) => {
          const complete = completedSteps[index];
          const current = index === currentStep;
          return <li key={label} aria-current={current ? "step" : undefined} aria-label={`${label}：${complete ? "已完成" : current ? "进行中" : "未完成"}`} className={cn("flex min-w-0 items-center gap-1.5 text-muted-foreground", (complete || current) && "text-foreground")}>
            <Badge variant={complete ? "default" : current ? "secondary" : "outline"} className="size-5 shrink-0 p-0">
              {complete ? <Check aria-hidden="true" /> : index + 1}
            </Badge>
            <span className="truncate text-[10px]">{label}</span>
          </li>;
        })}
      </ol>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
        {summary ? <>
          <span className="text-muted-foreground">计划时长</span><span className="text-right">{summary.plannedSeconds} 秒</span>
          <span className="text-muted-foreground">视频</span><span className="text-right">{summary.delivered}/{summary.total}</span>
        </> : null}
        {summary && summary.total > 0 ? <>
          <span className="text-muted-foreground">时长检测</span>
          <span className="text-right">{summary.measured === summary.total ? `${summary.actualSeconds.toFixed(1)} 秒` : `${summary.measured}/${summary.total}`}</span>
        </> : null}
      </div>
      <div className="mt-auto flex flex-col gap-2">
        {node.script_project?.merged_video_node_id ? <Button variant="outline" size="sm" className="w-full" data-canvas-no-pan onMouseDown={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();onFocusMovie(node.script_project!.merged_video_node_id!);}}>定位成片{node.script_project.merged_video_outdated ? " · 待更新" : ""}</Button> : null}
        <Button
          size="sm"
          className="w-full"
          data-canvas-no-pan
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
        >
          打开脚本
          <ArrowRight />
        </Button>
      </div>
    </div>
  );
}

export function CanvasScriptPromptPanel({
  node,
  models,
  defaultModel,
  reasoning,
  references,
  running,
  onChange,
  onReferenceSelect,
  onGenerate,
  onStop,
  onUploadReference,
}: {
  node: CanvasNode;
  models: string[];
  defaultModel: string;
  reasoning: ReasoningChoice;
  references: readonly CanvasResourceReference[];
  running: boolean;
  onChange: (patch: Partial<CanvasNode>) => void;
  onReferenceSelect: (reference: CanvasResourceReference) => void;
  onGenerate: () => void;
  onStop: () => void;
  onUploadReference: (file: File) => void;
}) {
  const uploadRef = useRef<HTMLInputElement>(null);
  return (
    <CanvasNodeInputContent
      feedback={node.generation_error ? <FieldError>{node.generation_error}</FieldError> : null}
      toolbar={<CanvasNodeInputToolbar
        upload={<>
          <Button type="button" variant="ghost" size="sm" disabled={running} aria-label="上传脚本参考图" onClick={() => uploadRef.current?.click()}>
            <PaperclipIcon />
            参考图
          </Button>
          <input
            ref={uploadRef}
            type="file"
            accept="image/*"
            aria-label="上传脚本参考图"
            disabled={running}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onUploadReference(file);
            }}
          />
        </>}
        action={
          <CanvasGenerationFooter
            running={running}
            disabled={!running && !models.includes(node.generation_text_model || defaultModel)}
            onGenerate={onGenerate}
            onStop={onStop}
          />
        }
      >
        <CanvasInlineModelSelect
          reasoning={reasoning}
          label="脚本文本模型"
          value={node.generation_text_model || defaultModel}
          models={models}
          onChange={(generation_text_model) => onChange({ generation_text_model })}
        />
      </CanvasNodeInputToolbar>}>
      <PromptTextareaFrame value={node.prompt || ""} className="min-h-0 flex-1">
        <CanvasResourceMentionTextarea
          aria-label="故事描述"
          value={node.prompt || ""}
          references={references}
          onReferenceSelect={onReferenceSelect}
          onChange={(prompt) => onChange({ prompt })}
          disabled={running}
          maxLength={12000}
          placeholder="描述故事和分镜要求，输入 @ 引用画布资产"
          containerClassName="min-h-full"
          className="min-h-full w-full resize-none overflow-hidden py-0"
        />
      </PromptTextareaFrame>
    </CanvasNodeInputContent>
  );
}

export function CanvasScriptActions({
  editing,
  onToggleStory,
  running,
  ready,
  onGenerate,
  onImages,
  onVideos,
  onDownload,
}: {
  editing: boolean;
  onToggleStory: () => void;
  running: boolean;
  ready: { image: boolean; video: boolean };
  onGenerate: () => void;
  onImages: () => void;
  onVideos: () => void;
  onDownload: () => void;
}) {
  return (
    <CanvasNodeActionBar>
      <Button type="button" variant="ghost" size="sm" aria-expanded={editing} onClick={onToggleStory}>
        <PencilSimpleIcon />
        {editing ? "收起故事" : "编辑故事"}
      </Button>
      <Button variant="ghost" size="sm" disabled={running} onClick={onGenerate}>
        <RotateCw  />
        重新生成
      </Button>
      <Button variant="ghost" size="sm" disabled={running || !ready.image} onClick={onImages}>
        <Film  />
        批量生成分镜
      </Button>
      <Button variant="ghost" size="sm" disabled={running || !ready.video} onClick={onVideos}>
        <Film  />
        批量生成视频
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="下载脚本" onClick={onDownload}>
        <Download  />
      </Button>
    </CanvasNodeActionBar>
  );
}
