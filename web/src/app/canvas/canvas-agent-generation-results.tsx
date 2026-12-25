import { GenerationErrorCopy } from "@/components/generation/generation-error-copy";
import { nodeMeta } from "./canvas-node-icons";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { ColumnsIcon } from "@phosphor-icons/react/dist/csr/Columns";
import { canvasGenerationNeedsRecovery } from "./canvas-generation-context";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ImageLightbox } from "@/components/image-lightbox";
import { Empty } from "@/components/ui/empty";
import { EmptyState } from "@/components/ui/empty-state";
import { GenerationDots } from "@/components/generation/generation-progress";
import { LoadingState } from "@/components/ui/loading-state";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { QuotesIcon } from "@phosphor-icons/react/dist/csr/Quotes";
import { toast } from "sonner";
import { downloadCanvasDeliverables, downloadCanvasNodeMedia } from "./canvas-media-download";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { ErrorAlert } from "@/components/error-alert";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { Attachment, AttachmentMedia, AttachmentTrigger } from "@/components/ui/attachment";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { FolderPlusIcon } from "@phosphor-icons/react/dist/csr/FolderPlus";
import type { CanvasAgentReviewItem } from "./agent/canvas-agent-generation-review";
import { CanvasAgentAttachments } from "./canvas-agent-attachments";
import { canvasAgentReviewedResult, canvasAgentReviewedStatus, canvasAgentReviewedOutputs, canvasAgentReviewedSlots, canvasAgentMediaInfo, canvasAgentGenerationSummary, canvasAgentGenerationTime, canvasAgentResultNeedsVerification, canvasAgentGenerationChanges } from "./agent/canvas-agent-generation-review";
import type { CanvasAgentGenerationReviewRecord } from "./agent/canvas-agent-types";
import type { CanvasNode } from "@/services/api/canvas";

const generationTimeFormat = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Shanghai" });

const MediaVideoPlayer = lazy(() => import("@/components/media-video-player").then(module => ({ default: module.MediaVideoPlayer })));

export function CanvasAgentGenerationResults({ review, sourceItem, nodes, onFocusNode, onAddReference, onReusePrompt, onSaveResult, onRetryResult, onQueryResult, retryDisabled, active = true, disabled = false }: {
  review: CanvasAgentGenerationReviewRecord;
  sourceItem?: CanvasAgentReviewItem;
  nodes: CanvasNode[];
  onFocusNode?: (id: string) => void;
  onAddReference?: (node: CanvasNode) => void;
  onReusePrompt?: (prompt: string) => void;
  onSaveResult?: (node: CanvasNode) => Promise<void>;
  onRetryResult?: (reviewID: string, item: CanvasAgentReviewItem) => void;
  onQueryResult?: (reviewID: string, item: CanvasAgentReviewItem) => Promise<void>;
  retryDisabled?: boolean;
  active?: boolean;
  disabled?: boolean;
}) {
  const [querying, setQuerying] = useState<string>();
  const queryPending = useRef(false);
  const downloadPending = useRef(false);
  const [downloading, setDownloading] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [queryError, setQueryError] = useState<{ id: string; text: string }>();
  async function query(item: CanvasAgentReviewItem) {
    if (!onQueryResult || queryPending.current) return;
    queryPending.current = true;
    setQuerying(item.node.id);
    setQueryError(undefined);
    try { await onQueryResult(review.id, item); }
    catch (error) { setQueryError({ id: item.node.id, text: error instanceof Error ? error.message : "查询失败，请重试" }); }
    finally { queryPending.current = false; setQuerying(undefined); }
  }
  const status = canvasAgentReviewedStatus(review, nodes);
  const kinds = new Set(review.items.map(item => item.node.type === "video" ? "video" : item.node.type === "audio" ? "audio" : "image"));
  const kind = kinds.size === 1 ? nodeMeta[[...kinds][0]] : undefined;
  const HeadingIcon = kind?.icon || StackIcon;
  const returnFocus = useRef<HTMLElement | null>(null);
  const [previewID, setPreviewID] = useState<string | null>(null);
  useEffect(() => { if (!active) { setPreviewID(null); setComparing(false); } }, [active]);
  const outputs = review.choice === "generate" ? review.items.flatMap(item => canvasAgentReviewedOutputs(item, nodes)) : [];
  const images = outputs.filter(node => node.type === "image" || node.type === "panorama").map(node => ({ id: node.id, src: node.url!, outputFormat: node.generation_output_format }));
  const previewIndex = images.findIndex(image => image.id === previewID);
  useEffect(() => { if (previewIndex < 0) setPreviewID(null); }, [previewIndex]);
  async function downloadBatch() {
    if (downloadPending.current || !outputs.length) return;
    downloadPending.current = true;
    setDownloading(true);
    const snapshots = structuredClone(outputs);
    try { await downloadCanvasDeliverables(snapshots.map(node => node.id), snapshots, "本批成品.zip"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "下载失败，请重试"); }
    finally { downloadPending.current = false; setDownloading(false); }
  }
  return <Card size="sm" data-agent-generation-result={review.id}>
    <CardHeader>
      <CardTitle className="flex flex-wrap items-center justify-between gap-2"><span data-agent-generation-title className="flex min-w-0 items-center gap-2"><HeadingIcon /><span>{kind ? `生成${kind.label}` : "生成结果"}</span></span><Badge variant="outline">{status}</Badge></CardTitle>
      <CardDescription>{review.items.length} 个节点 · {review.choice === "generate" ? "已确认的提示词与参数" : "内容已保留，可继续修改"}</CardDescription>
    </CardHeader>
    <CardContent className="grid min-w-0 gap-4">
      {outputs.length || sourceItem ? <div className="flex flex-wrap items-center gap-2">
        {outputs.length ? <Button type="button" size="sm" variant="outline" disabled={downloading} aria-busy={downloading} onClick={() => void downloadBatch()}><DownloadSimpleIcon />{downloading ? "准备下载…" : `下载本批成品（${outputs.length}）`}</Button> : null}
        {sourceItem ? <Button type="button" size="sm" variant="outline" onClick={() => setComparing(true)}><ColumnsIcon />对比原结果</Button> : null}
        {outputs.length && status !== "已完成" ? <p className="w-full text-xs text-muted-foreground">下载仅包含本批已完成的成品。</p> : null}
      </div> : null}
      {review.items.map((item, index) => {
        const node = item.node;
        const result = canvasAgentReviewedResult(item, nodes);
        const kind = node.type === "video" ? "video" : node.type === "audio" ? "audio" : "image";
        const unverified = canvasAgentResultNeedsVerification(item, nodes);
        const KindIcon = nodeMeta[kind].icon;
        const slots = canvasAgentReviewedSlots(item, nodes);
        const submittedAt = canvasAgentGenerationTime(item);
        const taskError = item.taskError || result?.generation_error;
        const outputs = canvasAgentReviewedOutputs(item, nodes);
        const images = kind === "video" ? node.generation_video_reference_image_urls : node.generation_reference_urls;
        return <section key={node.id} className="grid min-w-0 gap-2" aria-label={node.title || `生成节点 ${index + 1}`}>
          <div className="flex min-w-0 items-center justify-between gap-2"><div className="flex min-w-0 flex-wrap items-center gap-2">{kinds.size > 1 ? <Badge variant="outline" aria-label={`媒体类型：${nodeMeta[kind].label}`}><KindIcon />{nodeMeta[kind].label}</Badge> : null}<p className="min-w-0 break-words font-medium">{index + 1}. {node.title || "未命名节点"}</p></div>{onFocusNode ? <Button type="button" size="sm" variant="ghost" disabled={!nodes.some(live => live.id === node.id)} onClick={() => onFocusNode(node.id)}>定位</Button> : null}</div>
          {submittedAt ? <time data-agent-generation-time dateTime={submittedAt} data-tooltip="生成任务开始时间（北京时间）" className="text-xs text-muted-foreground">生成于 {generationTimeFormat.format(new Date(submittedAt))}</time> : null}
          <p data-agent-generation-summary className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{canvasAgentGenerationSummary(node)}</p>
          <Collapsible><div className="flex flex-wrap items-center gap-2">
            <CollapsibleTrigger asChild><Button type="button" size="sm" variant="outline">查看确认内容</Button></CollapsibleTrigger>
            {onReusePrompt && node.prompt?.trim() ? <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onReusePrompt(node.prompt!)}><QuotesIcon />复用提示词</Button> : null}
          </div><CollapsibleContent className="grid min-w-0 gap-2 pt-2">
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{node.prompt || "无本地提示词"}</p>

            {images?.length ? <CanvasAgentAttachments active={active} attachments={images.map((url, i) => ({ id: `${node.id}:${i}`, type: "image", title: `参考图 ${i + 1}`, url }))} /> : null}
          </CollapsibleContent></Collapsible>
          {review.choice === "generate" && result ? <>
            {unverified ? <Alert data-agent-result-unverified><AlertTitle>结果待核实</AlertTitle><AlertDescription><p>原任务的结果尚未确认，请先查询原任务。</p>{item.taskError && item.taskError !== result.generation_error ? <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.taskError}</p> : null}</AlertDescription></Alert> : null}
            {!unverified && result.generation_status === "loading" ? <Progress value={result.generation_progress || 0} aria-label={`${node.title || "媒体"}生成进度`} /> : null}
            {!unverified && (slots.length > 1 && taskError || result.generation_status === "error" && !slots.length) ? <ErrorAlert data-agent-task-error><AlertTitle>{slots.length > 1 ? "本批任务错误" : "生成失败"}</AlertTitle><AlertDescription className="whitespace-pre-wrap [overflow-wrap:anywhere]">{taskError || "生成失败，请核对节点后重试。"}<GenerationErrorCopy node={result} time={submittedAt} error={taskError} /></AlertDescription></ErrorAlert> : null}
            {!unverified && kind !== "image" && result.generation_status === "loading" && !outputs.length ? <Empty data-agent-pending-media={kind} className={kind === "video" ? "aspect-video min-h-0 p-0" : "h-24 min-h-0 p-0"}><LoadingState className="relative min-h-0 w-full flex-1 p-0" label={kind === "video" ? "视频生成中…" : "音频生成中…"} indicator={<GenerationDots active />} /></Empty> : null}
            {slots.length ? <div data-agent-result-grid className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] items-start gap-3">
              {slots.map(slot => {
                const SlotAlert = slot.status === "error" ? ErrorAlert : Alert;
                return <div key={slot.index} data-agent-result-slot={slot.index} data-status={slot.status} className="grid min-w-0 gap-2">
                  <p className="text-xs text-muted-foreground">图片 {slot.index + 1}</p>
                  {unverified && (!slot.node && (!item.slots || slot.status === "running" || slot.status === "queued") || slot.node && canvasGenerationNeedsRecovery(slot.node)) ? <EmptyState compact className="aspect-square min-h-0" title="结果待核实" /> : slot.node ? <CanvasAgentResultMedia node={slot.node} label={slot.index ? `${node.title || "生成结果"} ${slot.index + 1}` : node.title || "生成结果"} active={active} disabled={disabled} onAddReference={onAddReference} onSaveResult={onSaveResult} onPreview={trigger => { returnFocus.current = trigger; setPreviewID(slot.node!.id); }} />
                  : slot.status === "error" || slot.status === "cancelled" ? <SlotAlert className="aspect-square min-h-0 overflow-y-auto"><AlertDescription className="whitespace-pre-wrap [overflow-wrap:anywhere]">{(slots.length === 1 ? taskError : undefined) || slot.error || (slot.status === "cancelled" ? "已停止生成" : "生成失败")}{slot.status === "error" ? <GenerationErrorCopy node={result} time={submittedAt} slot={slot.index} error={slot.error || taskError} /> : null}</AlertDescription></SlotAlert>
                  : slot.status === "queued" ? <EmptyState compact className="aspect-square min-h-0 overflow-y-auto" title="等待生成" />
                  : <LoadingState className="relative aspect-square h-auto min-h-0 w-full p-0" label="生成中" indicator={<GenerationDots active />} />}
                </div>;
              })}
            </div> : outputs.map((output, i) => <CanvasAgentResultMedia key={`${output.id}:${output.task_id}:${output.url}`} node={output} label={i ? `${node.title || "生成结果"} ${i + 1}` : node.title || "生成结果"} active={active} disabled={disabled} onAddReference={onAddReference} onSaveResult={onSaveResult} onPreview={trigger => { returnFocus.current = trigger; setPreviewID(output.id); }} />)}
          </> : null}
          {onQueryResult && review.choice === "generate" && result?.task_id && (unverified || result.generation_status !== "success" || slots.some(slot => slot.status === "error" || slot.status === "cancelled")) ? <div className="grid gap-2"><div><Button type="button" size="sm" variant={unverified ? "default" : "outline"} disabled={disabled || retryDisabled || Boolean(querying)} aria-busy={querying === node.id} onClick={() => void query(item)}>{querying === node.id ? "查询中…" : "查询原任务"}</Button></div><p className="text-xs text-muted-foreground">{unverified ? "核实后再决定是否重新生成" : "查询原任务进度与结果"}</p></div> : null}
          {queryError?.id === node.id ? <ErrorAlert><AlertDescription>{queryError.text}</AlertDescription></ErrorAlert> : null}
          {!unverified && onRetryResult && review.choice === "generate" && !slots.some(slot => slot.status === "running" || slot.status === "queued") && (result?.generation_status === "error" || slots.some(slot => slot.status === "error" || slot.status === "cancelled")) ? <div><Button type="button" size="sm" variant="outline" disabled={disabled || retryDisabled || result?.generation_status === "loading"} onClick={() => onRetryResult(review.id, item)}><ArrowClockwiseIcon />重新生成</Button></div> : null}
        </section>;
      })}
    </CardContent>
    {active && previewIndex >= 0 ? <ImageLightbox returnFocus={returnFocus.current} images={images} currentIndex={previewIndex} open onOpenChange={open => { if (!open) setPreviewID(null); }} onIndexChange={index => setPreviewID(images[index].id)} /> : null}
    {active && comparing && sourceItem && review.items[0] ? <CanvasAgentResultComparison before={sourceItem} after={review.items[0]} nodes={nodes} onClose={() => setComparing(false)} /> : null}
  </Card>;
}

function CanvasAgentResultComparison({ before, after, nodes, onClose }: { before: CanvasAgentReviewItem; after: CanvasAgentReviewItem; nodes: CanvasNode[]; onClose: () => void }) {
  const returnFocus = useRef<HTMLElement | null>(null);
  const [previewID, setPreviewID] = useState<string | null>(null);
  const versions = [
    { label: "原结果", item: before, outputs: canvasAgentReviewedOutputs(before, []) },
    { label: "本次结果", item: after, outputs: canvasAgentReviewedOutputs(after, nodes) },
  ];
  const images = versions.flatMap((version, index) => version.outputs.filter(node => node.type === "image" || node.type === "panorama").map(node => ({ id: `${index}:${node.id}`, src: node.url!, outputFormat: node.generation_output_format })));
  const previewIndex = images.findIndex(image => image.id === previewID);
  useEffect(() => { if (previewIndex < 0) setPreviewID(null); }, [previewIndex]);
  const changes = canvasAgentGenerationChanges(before, after);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="sm:max-w-4xl">
    <DialogHeader><DialogTitle>生成前后对比</DialogTitle><DialogDescription>对比原结果与本次结果，查看提示词和参数变化。</DialogDescription></DialogHeader>
    <ScrollArea className="min-h-0 max-h-[70dvh]" contentClassName="grid gap-4 pr-3">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        {versions.map((version, index) => {
          const node = { ...version.item.node, ...version.item.result };
          return <Card key={version.label} size="sm" data-agent-comparison-version={index}><CardHeader><CardTitle>{version.label}</CardTitle><CardDescription className="[overflow-wrap:anywhere]">{canvasAgentGenerationSummary(node)}</CardDescription></CardHeader><CardContent className="grid min-w-0 gap-3">
            {version.outputs.length ? version.outputs.map(output => <CanvasAgentResultMedia key={output.id} node={output} label={`${version.label} ${output.title || "生成结果"}`} active disabled={false} onPreview={trigger => { returnFocus.current = trigger; setPreviewID(`${index}:${output.id}`); }} />) : <EmptyState compact title="暂无已完成成品" />}
            <Collapsible><CollapsibleTrigger asChild><Button type="button" size="sm" variant="outline">查看提示词</Button></CollapsibleTrigger><CollapsibleContent className="pt-2"><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{node.type === "panorama" ? node.panorama_source_prompt || node.prompt : node.prompt || "无本地提示词"}</p></CollapsibleContent></Collapsible>
          </CardContent></Card>;
        })}
      </div>
      <section className="grid min-w-0 gap-3" aria-label="提示词与参数变化">
        <p className="text-sm font-medium">提示词与参数变化</p>
        {changes.length ? changes.map(change => <Card key={change.label} size="sm"><CardHeader><CardTitle>{change.label}</CardTitle></CardHeader><CardContent className="grid min-w-0 gap-3 sm:grid-cols-2">{[["原结果", change.before], ["本次结果", change.after]].map(([label, value]) => <div key={label} className="grid min-w-0 gap-1"><p className="text-xs text-muted-foreground">{label}</p><p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{value}</p></div>)}</CardContent></Card>) : <p className="text-sm text-muted-foreground">提示词与展示参数相同。</p>}
      </section>
    </ScrollArea>
    {previewIndex >= 0 ? <ImageLightbox returnFocus={returnFocus.current} images={images} currentIndex={previewIndex} open onOpenChange={open => { if (!open) setPreviewID(null); }} onIndexChange={index => setPreviewID(images[index].id)} /> : null}
  </DialogContent></Dialog>;
}

function CanvasAgentResultMedia({ node, label, active, disabled, onAddReference, onSaveResult, onPreview }: {
  node: CanvasNode;
  label: string;
  active: boolean;
  disabled: boolean;
  onAddReference?: (node: CanvasNode) => void;
  onSaveResult?: (node: CanvasNode) => Promise<void>;
  onPreview: (trigger: HTMLButtonElement) => void;
}) {
  const [saving, setSaving] = useState(false);
  const savePending = useRef(false);
  const [downloading, setDownloading] = useState(false);
  const [measured, setMeasured] = useState<{ width?: number; height?: number; duration?: number }>();
  const mediaInfo = canvasAgentMediaInfo(node, measured);
  const mediaContainer = useRef<HTMLDivElement>(null);
  const downloadPending = useRef(false);
  const playingMedia = useRef(new Set<HTMLMediaElement>());
  useEffect(() => {
    const container = mediaContainer.current;
    if (!container) return;
    const measure = (event?: Event) => {
      const element = event?.target ?? container.querySelector("img, video, audio");
      let next: typeof measured;
      if (element instanceof HTMLImageElement && !node.thumbnail_url && element.naturalWidth > 0) next = { width: element.naturalWidth, height: element.naturalHeight };
      if (element instanceof HTMLMediaElement && element.readyState >= HTMLMediaElement.HAVE_METADATA) next = { duration: element.duration, ...(element instanceof HTMLVideoElement ? { width: element.videoWidth, height: element.videoHeight } : {}) };
      if (next) setMeasured(current => current?.width === next.width && current?.height === next.height && current?.duration === next.duration ? current : next);
    };
    setMeasured(undefined);
    container.addEventListener("load", measure, true);
    container.addEventListener("loadedmetadata", measure, true);
    container.addEventListener("durationchange", measure, true);
    const observer = new MutationObserver(() => measure());
    observer.observe(container, { childList: true, subtree: true });
    measure();
    return () => {
      observer.disconnect();
      container.removeEventListener("load", measure, true);
      container.removeEventListener("loadedmetadata", measure, true);
      container.removeEventListener("durationchange", measure, true);
    };
  }, [active, node.url, node.thumbnail_url]);
  useEffect(() => {
    const media = playingMedia.current;
    return () => { media.forEach(element => element.pause()); media.clear(); };
  }, [active, node.url]);
  async function download() {
    if (downloadPending.current) return;
    downloadPending.current = true;
    setDownloading(true);
    try { await downloadCanvasNodeMedia(node); }
    catch (error) { toast.error(error instanceof Error ? error.message : "下载失败，请重试"); }
    finally { downloadPending.current = false; setDownloading(false); }
  }
  async function saveAsset() {
    if (!onSaveResult || savePending.current) return;
    savePending.current = true;
    setSaving(true);
    try { await onSaveResult(node); }
    catch (error) { toast.error(error instanceof Error ? error.message : "保存资产失败，请重试"); }
    finally { savePending.current = false; setSaving(false); }
  }
  const image = node.type === "image" || node.type === "panorama";
  return <div ref={mediaContainer} className="grid min-w-0 gap-2" data-agent-result-media={node.id} onPlayCapture={event => { if (event.target instanceof HTMLMediaElement) playingMedia.current.add(event.target); }}>
    {image ? <Attachment orientation="vertical" className="w-full"><AttachmentMedia variant="image" className="aspect-square h-auto w-full [&>img]:h-full [&>img]:object-contain"><AuthenticatedImage src={node.thumbnail_url || node.url!} alt={label} loading="lazy" retryable className="size-full object-contain" /></AttachmentMedia><AttachmentTrigger aria-label={`预览${label}`} onClick={event => onPreview(event.currentTarget)} /></Attachment> : active ? node.type === "video" ? <Suspense fallback={<LoadingState compact className="aspect-video w-full" label="正在加载播放器" />}><MediaVideoPlayer src={node.url!} title={label} embedded /></Suspense> : <div className="flex h-24 items-center"><audio src={node.url} controls preload="metadata" aria-label={label} className="w-full min-w-0" /></div> : null}
    {mediaInfo ? <p data-agent-media-info className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{mediaInfo}</p> : null}
    <div className="flex flex-wrap items-center gap-2">
      {onSaveResult ? <Button type="button" size="sm" variant="outline" disabled={saving || disabled} aria-busy={saving} onClick={() => void saveAsset()}><FolderPlusIcon />{saving ? "保存中…" : "存入资产"}</Button> : null}
      <Button type="button" size="sm" variant="outline" disabled={downloading} aria-busy={downloading} onClick={() => void download()}><DownloadSimpleIcon />{downloading ? "下载中…" : "下载"}</Button>
      {onAddReference ? <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onAddReference(node)}><PaperclipIcon />加入参考</Button> : null}
    </div>
  </div>;
}
