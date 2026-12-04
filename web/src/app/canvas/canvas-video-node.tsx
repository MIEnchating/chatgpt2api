import { canvasVideoSettingsValue, canvasVideoSettingsPatch, canvasVideoParameters, canvasVideoModelPatch } from "./canvas-video-parameters";
import { Toggle } from "@/components/ui/toggle";
import { PaperclipIcon as Paperclip } from "@phosphor-icons/react/dist/csr/Paperclip";
import { SlidersHorizontalIcon as SlidersHorizontal } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { useState } from "react";
import { toast } from "sonner";
import { CanvasGenerationFooter, type CanvasPromptOptimizationAction } from "@/app/canvas/canvas-generation-footer";
import type { CanvasConfigInput } from "@/app/canvas/canvas-config-inputs";
import { CanvasInlineModelSelect } from "@/app/canvas/canvas-inline-model-select";
import { CanvasPromptLibrary } from "@/app/canvas/canvas-prompt-library";
import { CanvasVideoReferences, type VideoReferenceSlot } from "@/app/canvas/canvas-video-references";
import { CanvasParameterPopover } from "@/app/canvas/canvas-parameter-popover";
import { CanvasResourceMentionTextarea } from "@/app/canvas/canvas-resource-mention-textarea";
import type { CanvasResourceReference } from "@/app/canvas/canvas-resources";
import { PromptTextareaFrame } from "@/components/generation/prompt-textarea-frame";
import { VideoSettingsPanel, type VideoSettingsValue } from "@/components/generation/video-settings-panel";
import { CanvasNodeInputContent } from "./canvas-node-input";
import { CanvasNodeInputToolbar } from "@/app/canvas/canvas-node-input-toolbar";
import { uploadAudioReference, uploadVideoReference } from "@/lib/api";
import { AutoDLWorkflowFields } from "@/components/autodl-workflow-fields";
import { videoSecondsIsValid, supportsVideoFrameReferences, supportsVideoMultimodalReferences, videoMultimodalReferenceLimits, videoSizeLabel } from "@/lib/video-model-capabilities";
import { videoContractUIState, videoModelContract } from "@/lib/video-model-contracts";
import { uploadImage } from "@/services/image-storage";
import { VideoCameraIcon as Video } from "@phosphor-icons/react/dist/csr/VideoCamera";
import type { CanvasNode } from "@/services/api/canvas";
import { ItemMedia } from "@/components/ui/item";
import { CanvasVideoNodePlayer } from "./canvas-video-player";
import { CanvasNodeGenerationError } from "./canvas-node-generation-error";

export function CanvasVideoNode({ node, selected, onOpen, onRetry, onMediaLoad }: {
  node: CanvasNode;
  selected: boolean;
  onOpen: () => void;
  onRetry: () => void;
  onMediaLoad: (width: number, height: number, durationMS: number) => void;
}) {
  if (node.generation_status === "error") return <CanvasNodeGenerationError node={node} onRetry={onRetry} />;
  if (node.url) return <CanvasVideoNodePlayer key={node.url} src={node.url} title={node.title || node.prompt || "画布视频"} selected={selected} onOpen={onOpen} onMediaLoad={onMediaLoad} />;
  return <div className="flex size-full flex-col items-center justify-center gap-3 bg-muted/35 px-4 text-center text-muted-foreground">
    <ItemMedia variant="icon" className="flex size-12 items-center justify-center"><Video className="size-5" /></ItemMedia>
    <span className="text-[11px] tracking-[0.16em] text-muted-foreground">空视频节点</span>
    <span className="text-[11px] text-muted-foreground/70">可拖入资产，或在节点上方上传</span>
  </div>;
}

export function CanvasVideoPromptPanel({ node, mentionReferences = [], onReferenceSelect, relayTokenName, inputs, running, generationBusy, optimization, showPromptEditor = true, showGenerateFooter = true, videoModels, onPromptChange, onParametersChange, onGenerate, onStop }: { node: CanvasNode; mentionReferences?: readonly CanvasResourceReference[]; onReferenceSelect?: (reference: CanvasResourceReference) => void; relayTokenName: string; inputs: readonly CanvasConfigInput[]; running: boolean; generationBusy: boolean; optimization?: CanvasPromptOptimizationAction; uploading?: boolean; showPromptEditor?: boolean; showGenerateFooter?: boolean; videoModels: string[]; onPromptChange: (value: string, commit?: boolean) => void; onParametersChange: (patch: Partial<CanvasNode>) => void; onGenerate: (prompt: string) => void; onStop: () => void; onUpload?: () => void }) {
  const prompt = node.prompt || "";
  const [parameterSection, setParameterSection] = useState<"output" | "references">("output");
  const connectedPromptAvailable = inputs.some((input) => input.type === "text" && Boolean(input.text?.trim()));
  const params = canvasVideoParameters(node);
  const modelOptions = videoModels;
  const modelAvailable = modelOptions.includes(params.generation_video_model);
  const videoReferenceSupported = supportsVideoMultimodalReferences(params.generation_video_model);
  const audioReferenceSupported = videoMultimodalReferenceLimits(params.generation_video_model).audio > 0;
  const referenceImageURL = params.generation_video_reference_image_urls[0] || "";
  const referenceVideoURL = params.generation_video_reference_urls[0] || "";
  const referenceAudioURL = params.generation_video_reference_audio_urls[0] || "";
  const videoRuleValues = {
    first_frame: params.generation_video_reference_mode === "first-frame" ? referenceImageURL || params.generation_video_first_frame_node_id || "" : "",
    last_frame: params.generation_video_reference_mode === "first-frame" ? params.generation_video_last_frame_url || params.generation_video_last_frame_node_id || "" : "",
    reference_image: params.generation_video_reference_mode === "reference" ? params.generation_video_reference_image_urls.length : 0,
    reference_video: params.generation_video_reference_mode === "reference" ? params.generation_video_reference_urls.length : 0,
    reference_audio: params.generation_video_reference_mode === "reference" ? params.generation_video_reference_audio_urls.length : 0,
    generate_audio: params.generation_video_audio,
    size: params.generation_video_size,
    resolution: params.generation_video_resolution,
    duration: params.generation_video_seconds,
    watermark: params.generation_video_watermark,
  };
  const videoContractUI = videoContractUIState(videoModelContract(params.generation_video_model), videoRuleValues);
  const videoFieldVisible = (field: "first_frame" | "last_frame" | "reference_image" | "reference_video" | "reference_audio") => !videoContractUI.hidden.has(field);
  const videoFieldDisabled = (field: "first_frame" | "last_frame" | "reference_image" | "reference_video" | "reference_audio") => videoContractUI.disabled.has(field);
  const imageRuleField = params.generation_video_reference_mode === "reference" ? "reference_image" : "first_frame";
  const visibleReferenceMaterials = videoFieldVisible(imageRuleField) || videoFieldVisible("reference_video") || videoFieldVisible("reference_audio");
  const [referenceUploading, setReferenceUploading] = useState<VideoReferenceSlot | "" >("");
  const videoSettingsValue = canvasVideoSettingsValue(node);
  function updateVideoSettings(patch: Partial<VideoSettingsValue>) {
    onParametersChange(canvasVideoSettingsPatch(params.generation_video_model, patch));
  }
  async function uploadReferenceImage(file: File, slot: "image" | "last-frame" = "image") {
    if (!file.type.startsWith("image/")) return toast.error("参考图片仅支持 PNG、JPG 或 WebP 格式");
    if (file.size > 20 * 1024 * 1024) return toast.error("参考图片不能超过 20 MiB");
    setReferenceUploading(slot);
    try {
      const uploaded = await uploadImage(file);
      onParametersChange(slot === "last-frame" ? { generation_video_last_frame_url: uploaded.url, generation_video_last_frame_node_id: undefined } : { generation_video_reference_image_urls: [uploaded.url], ...(params.generation_video_reference_mode === "first-frame" ? { generation_video_first_frame_node_id: undefined } : {}) });
      toast.success("参考图片已上传");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "参考图片上传失败");
    } finally {
      setReferenceUploading("");
    }
  }
  async function uploadReferenceVideo(file: File) {
    if (!videoReferenceSupported) return toast.error(`模型 ${params.generation_video_model} 不支持视频生视频`);
    const mime = file.type.toLowerCase().split(";", 1)[0];
    if (!(mime === "video/mp4" || mime === "video/quicktime" || /\.(mp4|mov)$/i.test(file.name))) return toast.error("参考视频仅支持 MP4 或 MOV 格式");
    if (file.size > 50 * 1024 * 1024) return toast.error("参考视频不能超过 50 MiB");
    setReferenceUploading("video");
    try {
      const uploaded = await uploadVideoReference(file);
      onParametersChange({ generation_video_reference_urls: [uploaded.url] });
      toast.success("参考视频已上传");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "参考视频上传失败");
    } finally {
      setReferenceUploading("");
    }
  }

  async function uploadReferenceAudio(file: File) {
    if (!audioReferenceSupported) return toast.error(`模型 ${params.generation_video_model} 不支持参考音频`);
    const mime = file.type.toLowerCase().split(";", 1)[0];
    if (!(mime === "audio/mpeg" || mime === "audio/wav" || /\.(mp3|wav)$/i.test(file.name))) return toast.error("参考音频仅支持 MP3 或 WAV 格式");
    if (file.size > 15 * 1024 * 1024) return toast.error("参考音频不能超过 15 MiB");
    setReferenceUploading("audio");
    try {
      const uploaded = await uploadAudioReference(file);
      onParametersChange({ generation_video_reference_audio_urls: [uploaded.url] });
      toast.success("参考音频已上传");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "参考音频上传失败");
    } finally {
      setReferenceUploading("");
    }
  }
  const referenceFrameVisible = supportsVideoFrameReferences(params.generation_video_model) && (videoFieldVisible("first_frame") || videoFieldVisible("last_frame"));
  const referencePanelVisible = visibleReferenceMaterials || referenceFrameVisible;
  const durationLabel = params.generation_video_seconds < 0 ? "智能时长" : `${params.generation_video_seconds} 秒`;
  const parameterSummary = params.generation_video_size ? `${durationLabel} · ${videoSizeLabel(params.generation_video_size)}` : durationLabel;
  const workflowFields = <AutoDLWorkflowFields tokenName={relayTokenName} model={params.generation_video_model} value={node.generation_workflow_inputs || {}} onChange={(generation_workflow_inputs) => onParametersChange({ generation_workflow_inputs })} disabled={running} />;
  return <CanvasNodeInputContent toolbar={<CanvasNodeInputToolbar action={showGenerateFooter ? <CanvasGenerationFooter
      running={running}
      optimization={optimization}
      disabled={!running && (generationBusy || !modelAvailable || (!prompt.trim() && !connectedPromptAvailable && videoModelContract(params.generation_video_model)?.capability.prompt?.required !== false) || !videoSecondsIsValid(params.generation_video_model, params.generation_video_seconds))}
      onGenerate={() => onGenerate(prompt.trim())}
      onStop={onStop}
    /> : undefined}>
      {showPromptEditor ? <CanvasInlineModelSelect value={params.generation_video_model} models={modelOptions} label="视频模型" onChange={(model) => onParametersChange(canvasVideoModelPatch(model))} /> : null}
      <CanvasParameterPopover icon={<SlidersHorizontal />} label="视频参数" summary={parameterSummary} width={440}>
        {referencePanelVisible ? <div role="group" aria-label="视频设置分类" className="mb-4 grid grid-cols-2 gap-1 p-1">
          <Toggle  type="button" pressed={parameterSection === "output"} className="flex items-center justify-center" onClick={() => setParameterSection("output")}><Video  />视频参数</Toggle>
          <Toggle  type="button" pressed={parameterSection === "references"} className="flex items-center justify-center" onClick={() => setParameterSection("references")}><Paperclip  />参考资产</Toggle>
        </div> : null}
        <div hidden={referencePanelVisible && parameterSection !== "output"} className="space-y-4 text-xs">
          {workflowFields}
          <VideoSettingsPanel model={params.generation_video_model} value={videoSettingsValue} ruleValues={videoRuleValues} onChange={updateVideoSettings} showTaskCount={false} />
        </div>
        {referencePanelVisible ? <div hidden={parameterSection !== "references"}>
          <CanvasVideoReferences node={node} inputs={inputs} mode={params.generation_video_reference_mode} supportsFrames={supportsVideoFrameReferences(params.generation_video_model)} supportsMultimodal={videoReferenceSupported}
            supportsLastFrame={Boolean(videoModelContract(params.generation_video_model)?.generation.modes.some(mode => mode.materials.last_frame.max > 0))}
            supportsText={Boolean(videoModelContract(params.generation_video_model)?.generation.modes.some(mode => mode.kind === "text"))}
            uploading={referenceUploading} onChange={onParametersChange}
            onUpload={async (slot, file) => { if (slot === "video") await uploadReferenceVideo(file); else if (slot === "audio") await uploadReferenceAudio(file); else await uploadReferenceImage(file, slot); }}
            materials={[
              { slot: "image", label: params.generation_video_reference_mode === "reference" ? "参考图" : "首帧", hint: "PNG / JPG / WebP", help: "首帧确定开场画面，参考图用于提供主体和风格依据。", accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp", url: referenceImageURL, nodeID: params.generation_video_reference_mode === "first-frame" ? params.generation_video_first_frame_node_id : undefined, visible: videoFieldVisible(imageRuleField), disabled: videoFieldDisabled(imageRuleField) },
              { slot: "last-frame", label: "尾帧", hint: "PNG / JPG / WebP", help: "确定视频结束时的画面；需要成对提供首尾帧时，请同时添加两张图片。", accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp", url: params.generation_video_last_frame_url, nodeID: params.generation_video_last_frame_node_id, visible: params.generation_video_reference_mode === "first-frame" && videoFieldVisible("last_frame") && Boolean(videoModelContract(params.generation_video_model)?.generation.modes.some(mode => mode.materials.last_frame.max > 0)), disabled: videoFieldDisabled("last_frame") },
              { slot: "video", label: "参考视频", hint: "MP4 / MOV", help: "提供动作或镜头参考，具体能力由模型决定。", accept: "video/mp4,video/quicktime,.mp4,.mov", url: referenceVideoURL, visible: params.generation_video_reference_mode === "reference" && videoFieldVisible("reference_video") && videoMultimodalReferenceLimits(params.generation_video_model).video > 0, disabled: videoFieldDisabled("reference_video") },
              { slot: "audio", label: "参考音频", hint: "MP3 / WAV", help: "提供声音参考，能否驱动口型由模型决定。", accept: "audio/mpeg,audio/wav,.mp3,.wav", url: referenceAudioURL, visible: params.generation_video_reference_mode === "reference" && videoFieldVisible("reference_audio") && audioReferenceSupported, disabled: videoFieldDisabled("reference_audio") },
            ]} />
        </div> : null}
      </CanvasParameterPopover>
      {showPromptEditor ? <CanvasPromptLibrary onSelect={(value) => onPromptChange(value, true)} /> : null}
    </CanvasNodeInputToolbar>}>
    {showPromptEditor ? <PromptTextareaFrame value={prompt} className="min-h-0 flex-1">
      <CanvasResourceMentionTextarea references={mentionReferences} onReferenceSelect={onReferenceSelect} value={prompt} onChange={onPromptChange} onBlur={(event) => onPromptChange(event.target.value, true)} placeholder="描述你想生成的视频" containerClassName="min-h-full" className="min-h-full w-full resize-none overflow-hidden py-0" />
    </PromptTextareaFrame> : null}
  </CanvasNodeInputContent>;
}
