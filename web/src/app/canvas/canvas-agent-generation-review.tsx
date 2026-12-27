import { AUTH_SESSION_CHANGE_EVENT } from "@/lib/auth-session";
import { useEffect, useRef, useState } from "react";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { Confirmation } from "@/components/ai-elements/confirmation";
import { PromptInput } from "@/components/ai-elements/prompt-input";
import { InputGroupTextarea } from "@/components/ui/input-group";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription } from "@/components/ui/alert";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FieldSet } from "@/components/ui/field";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { LabeledField } from "@/components/labeled-field";
import { ModelPicker } from "@/components/model-picker";
import { VideoSettingsPanel } from "@/components/generation/video-settings-panel";
import { CanvasImageParameterPopover } from "./canvas-image-parameters";
import { CanvasParameterPopover } from "./canvas-parameter-popover";
import { CanvasAudioSettingsFields } from "./canvas-audio-node";
import { CanvasAgentAttachments } from "./canvas-agent-attachments";
import { canvasAudioReferences } from "./canvas-audio";
import { buildCanvasGenerationContext, canvasGenerationReferenceImageURLs, canvasVideoGenerationReferences } from "./canvas-generation-context";
import { videoModelContract } from "@/lib/video-model-contracts";
import { canvasVideoParameters, canvasVideoModelPatch, canvasVideoSettingsPatch, canvasVideoSettingsValue } from "./canvas-video-parameters";
import { supportsVideoFrameReferences } from "@/lib/video-model-capabilities";
import { useRelayTokenPreferences } from "@/lib/use-relay-token-preferences";
import type { CanvasConnection, CanvasNode } from "@/services/api/canvas";
import type { CanvasAgentMediaModels } from "./canvas-agent-media-model-picker";
import type { CanvasAgentGenerationConfig } from "./agent/canvas-agent-context";
import type { CanvasAssistantReference } from "./agent/canvas-agent-types";

type Props = {
  active?: boolean;
  nodeIDs: string[];
  nodes: CanvasNode[];
  connections: CanvasConnection[];
  mediaModels: CanvasAgentMediaModels;
  audioModels: string[];
  generation: CanvasAgentGenerationConfig;
  busy: boolean;
  onChange: (nodeID: string, patch: Partial<CanvasNode>) => void;
  onPersist: () => Promise<void>;
  onAnswer: (generate: boolean, reviewedNodes: CanvasNode[]) => boolean | Promise<boolean>;
  onFocusNode?: (nodeID: string) => void;
};

export function CanvasAgentGenerationReview(props: Props) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const mounted = useRef(true);
  const current = useRef(props);
  current.current = props;
  const { tokenNameForModel } = useRelayTokenPreferences();
  useEffect(() => {
    mounted.current = true;
    const cancel = () => { mounted.current = false; };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, cancel);
    return () => { cancel(); window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, cancel); };
  }, []);
  const selected = props.nodeIDs.map(id => props.nodes.find(node => node.id === id));
  const invalid = !selected.length || selected.some(node => !node || !["image", "video", "audio", "panorama"].includes(node.type) || node.generation_status === "loading");
  const disabled = props.busy || saving;
  function snapshot(input: Props) {
    return JSON.stringify({ generation: input.generation, items: input.nodeIDs.map(id => {
      const node = input.nodes.find(item => item.id === id);
      return node ? {
        node: Object.fromEntries(Object.entries(node).filter(([key]) => key.startsWith("generation_") || ["id", "type", "title", "prompt", "url", "exclude_upstream_text"].includes(key)).sort(([a], [b]) => a.localeCompare(b))),
        context: buildCanvasGenerationContext(id, input.nodes, input.connections, node.prompt || ""),
      } : null;
    }) });
  }
  async function answer(generate: boolean) {
    if (submitting.current || props.busy || generate && invalid) return;
    submitting.current = true;
    setSaving(true);
    setError("");
    const reviewedNodes = selected.filter((node): node is CanvasNode => Boolean(node));
    const reviewed = snapshot(props);
    let accepted = false;
    try {
      await props.onPersist();
      if (!mounted.current) return;
      if (generate && reviewed !== snapshot(current.current)) throw new Error("生成内容已变化，请重新核对后确认");
      accepted = await current.current.onAnswer(generate, reviewedNodes);
      if (!accepted) throw new Error("暂时无法继续，请检查模型和连接后重试");
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : "保存失败，请重试");
    } finally {
      if (!accepted) {
        submitting.current = false;
        if (mounted.current) setSaving(false);
      }
    }
  }
  return <Confirmation title="确认生成" description={`共 ${props.nodeIDs.length} 个节点，核对或修改后开始生成。`} confirmation busy={disabled}>
    <div data-agent-generation-review className="flex w-full min-w-0 flex-col gap-3">
      <ScrollArea className="min-h-0 max-h-[32cqh]" contentClassName="grid gap-4 pr-2">
        <FieldSet disabled={disabled} className="grid min-w-0 gap-4">
          {selected.map((node, index) => {
            if (!node) return <p key={props.nodeIDs[index]} role="alert">节点已删除，请重新规划。</p>;
            const mode = node.type === "video" ? "video" : node.type === "audio" ? "audio" : "image";
            const model = mode === "video" ? node.generation_video_model || props.generation.videoModel : mode === "audio" ? node.generation_audio_model || props.generation.audioModel : node.generation_model || props.generation.imageModel;
            const options = mode === "audio" ? props.audioModels : props.mediaModels[mode].options;
            const context = buildCanvasGenerationContext(node.id, props.nodes, props.connections, node.prompt || "");
            const contract = mode === "video" ? videoModelContract(model) : undefined;
            const videoSettings = mode === "video" ? canvasVideoSettingsValue(canvasVideoParameters({ ...node, generation_video_model: model }, contract)) : undefined;
            const videoReferences = canvasVideoGenerationReferences(context, node.generation_video_reference_image_urls || [], supportsVideoFrameReferences(contract ?? model));
            const imageURLs = mode === "image" ? canvasGenerationReferenceImageURLs(node, context.referenceImageURLs, Infinity) : mode === "video" ? [...videoReferences.referenceImageURLs, videoReferences.firstFrameURL, videoReferences.lastFrameURL].filter(Boolean) : [];
            const audioReferences = canvasAudioReferences(node.id, props.nodes, props.connections);
            const attachments: CanvasAssistantReference[] = [
              ...imageURLs.map((url, i) => ({ id: `image:${i}`, type: "image" as const, title: `参考图 ${i + 1}`, url, thumbnailUrl: props.nodes.find(item => item.url === url)?.thumbnail_url })),
              ...(mode === "video" ? [...new Set([...context.referenceVideoURLs, ...(node.generation_video_reference_urls || [])])].map((url, i) => ({ id: `video:${i}`, type: "video" as const, title: `参考视频 ${i + 1}`, url })) : []),
              ...(mode === "video" ? [...new Set([...context.referenceAudioURLs, ...(node.generation_video_reference_audio_urls || [])])] : audioReferences.map(item => item.url)).map((url, i) => ({ id: `audio:${i}`, type: "audio" as const, title: `参考音频 ${i + 1}`, url })),
            ];
            const change = (patch: Partial<CanvasNode>) => props.onChange(node.id, patch);
            return <section key={node.id} className="grid min-w-0 gap-2" aria-label={node.title || `节点 ${index + 1}`}>
              <div className="flex min-w-0 items-center justify-between gap-2"><p className="min-w-0 break-words text-sm font-medium">{index + 1}. {node.title || "未命名节点"}</p>{props.onFocusNode ? <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => props.onFocusNode?.(node.id)}>定位</Button> : null}</div>
              <LabeledField label="提示词">{id => <PromptInput><InputGroupTextarea id={id} value={node.prompt || ""} rows={3} className="min-h-20 max-h-40 overflow-x-hidden [overflow-wrap:anywhere]" onChange={event => change({ prompt: event.target.value })} /></PromptInput>}</LabeledField>
              {context.prompt !== (node.prompt || "") ? <Collapsible className="min-w-0 text-sm"><CollapsibleTrigger asChild><Button type="button" variant="ghost" size="sm">查看完整提示词（含上游文本）</Button></CollapsibleTrigger><CollapsibleContent><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{context.prompt}</p></CollapsibleContent></Collapsible> : null}
              {attachments.length ? <CanvasAgentAttachments active={props.active} attachments={attachments} /> : <p className="text-xs text-muted-foreground">无参考资产</p>}
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <ModelPicker changeSlot={`node:${node.id}`} priceKind={mode} label={`${node.title || "节点"}生成模型`} value={model} options={options} disabled={disabled} onValueChange={value => change(mode === "video" ? canvasVideoModelPatch(value) : mode === "audio" ? { generation_audio_model: value } : { generation_model: value })} />
                {mode === "image" ? <CanvasImageParameterPopover node={node} imageModel={model} imageModels={options} showModel={false} disabled={disabled} onChange={change} /> : <CanvasParameterPopover disabled={disabled} icon={<SlidersHorizontalIcon />} label={mode === "video" ? "视频参数" : "音频参数"} summary={videoSettings ? `${videoSettings.seconds} 秒` : "声音与格式"}>
                  <FieldSet disabled={disabled}>{videoSettings ? <VideoSettingsPanel model={model} contract={contract} value={videoSettings} onChange={patch => change(canvasVideoSettingsPatch(model, patch))} showTaskCount={false} /> : <CanvasAudioSettingsFields node={{ ...node, generation_audio_model: model }} models={options} audioReferences={audioReferences} relayTokenName={tokenNameForModel("audio", model)} showModel={false} onChange={change} />}</FieldSet>
                </CanvasParameterPopover>}
              </div>
            </section>;
          })}
        </FieldSet>
      </ScrollArea>
      {invalid ? <ErrorAlert><AlertDescription>待生成节点状态已变化，请重新核对或暂不生成。</AlertDescription></ErrorAlert> : null}
      {error ? <ErrorAlert><AlertDescription>{error}</AlertDescription></ErrorAlert> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => void answer(false)}>暂不生成</Button>
        <Button type="button" size="sm" disabled={disabled || invalid} aria-busy={saving} onClick={() => void answer(true)}>{saving ? "正在保存…" : "确认并生成"}</Button>
      </div>
    </div>
  </Confirmation>;
}
