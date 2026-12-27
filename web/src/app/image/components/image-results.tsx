"use client";
import { GenerationErrorCopy } from "@/components/generation/generation-error-copy";

import { PageErrorContent, PageErrorRetry } from "@/components/page-error";
import { EmptyState } from "@/components/ui/empty-state";

import { Spinner } from "@/components/ui/spinner";

import { Bubble, BubbleContent } from "@/components/ui/bubble";

import { Badge } from "@/components/ui/badge";
import { Attachment, AttachmentDescription, AttachmentGroup, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@/components/ui/attachment";
import { Checkbox } from "@/components/ui/checkbox";
import { ModelChangeHistory } from "@/components/model-change-notice";
import { MessageScrollerItem, useMessageScroller } from "@/components/ui/message-scroller";
import { Message, MessageContent, MessageFooter, MessageHeader } from "@/components/ai-elements/message";
import { RunStatus } from "@/components/ai-elements/run-status";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ContentLoading } from "@/components/page-loading";
import { LoadingState } from "@/components/ui/loading-state";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";



import { memo, useEffect, useRef, useState } from "react";
import { WarningCircleIcon as AlertCircle } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { PaintBrushIcon as Brush } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { CaretDownIcon as ChevronDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { VideoCameraIcon } from "@phosphor-icons/react/dist/csr/VideoCamera";
import { SquareIcon } from "@phosphor-icons/react/dist/csr/Square";
import { ImageSquareIcon as ImageSquare } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { ClockIcon as Clock3 } from "@phosphor-icons/react/dist/csr/Clock";
import { DownloadSimpleIcon as Download } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { EyeIcon as Eye } from "@phosphor-icons/react/dist/csr/Eye";
import { GlobeIcon as Globe2 } from "@phosphor-icons/react/dist/csr/Globe";
import { InfoIcon as Info } from "@phosphor-icons/react/dist/csr/Info";
import { LockKeyIcon as Lock } from "@phosphor-icons/react/dist/csr/LockKey";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { QuotesIcon } from "@phosphor-icons/react/dist/csr/Quotes";
import { SparkleIcon as Sparkles } from "@phosphor-icons/react/dist/csr/Sparkle";
import { AgentIcon } from "@/components/agent/agent-icon";

import { AuthenticatedImage } from "@/components/authenticated-image";
import { ImagePreview } from "@/components/image-preview";
import { MediaVideoPlayer } from "@/components/media-video-player";
import { ReferenceMediaCard } from "@/components/generation/reference-media-card";
import { GenerationDots, GenerationProgress } from "@/components/generation/generation-progress";
import { normalizeGenerationProgress } from "@/lib/generation-task-contract";
import { canRecoverVideoTask, videoTaskErrorMessage } from "@/lib/video-task-error";
import { ChatMarkdown } from "@/app/image/components/chat-markdown";
import { waitForCreationTask } from "@/lib/creation-task-events";
import { imageSelectionKey, isStoredVideo, parseCreationTaskTime, STUDIO_RESULT_DRAG_TYPE, taskDataToStoredImage } from "../studio-task-results";
import { Task } from "@/components/ai-elements/task";
import { StudioAgentProcess, StudioTaskTiming } from "./studio-agent-process";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import { formatImageAspectRatio, formatImageSizeDisplay, IMAGE_QUALITY_OPTIONS, IMAGE_WORKBENCH_QUALITY_OPTIONS } from "@/lib/image-options";
import type { ImageVisibility } from "@/lib/api";
import {
  fetchAuthenticatedImageBlob,
  getCachedAuthenticatedImageByteSize,
  shouldUseAuthenticatedImageFallback,
} from "@/lib/authenticated-image";
import { getManagedImageUrlFromPath } from "@/lib/image-path";
import { formatBase64ImageFileSize, formatImageFileSize } from "@/lib/image-size";
import { generationFrameAspectRatio, mediaAspectRatio, videoFrameMaxWidth } from "@/lib/generation-frame-aspect";
import { cn, formatElapsedClock } from "@/lib/utils";
import { useNow } from "@/lib/use-now";
import { useStableCallback } from "@/lib/use-stable-callback";
import {
  getEffectiveImageTurnStatus,
  getStoredImageLoadingPhase,
  type ImageConversation,
  type ImageTurn,
  type ImageTurnStatus,
  type StoredImage,
} from "@/store/image-conversations";
import { imageTurnProgressKey, type ImageTurnProgress } from "@/store/image-turn-progress";
import { resolveStorageObjectURL } from "@/services/api/storage";

export type ImageLightboxItem = {
  id: string;
  src: string;
  fileName?: string;
  outputFormat?: string;
  sizeLabel?: string;
  dimensions?: string;
};

function TurnPrompt({ prompt }: { prompt: string }) {
  const previewRef = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    const preview = previewRef.current;
    if (open || !preview) return;
    const measure = () => setTruncated(preview.scrollHeight > preview.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(preview);
    return () => observer.disconnect();
  }, [open, prompt]);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleContent forceMount>
        <p ref={previewRef} className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]", !open && "line-clamp-4 sm:line-clamp-6")}>{prompt}</p>
      </CollapsibleContent>
      {truncated ? (
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="mt-1 -ml-2">
            {open ? "收起提示词" : "展开提示词"}
            <ChevronDown className={open ? "rotate-180" : undefined} />
          </Button>
        </CollapsibleTrigger>
      ) : null}
    </Collapsible>
  );
}

type DownloadableImage = {
  id: string;
  selectionKey: string;
  src: string;
  fileName: string;
  imageIndex: number;
};

type ImageResultsProps = {
  conversationId: string | null;
  selectedConversation: ImageConversation | null;
  isLoadingHistory: boolean;
  historyError: string;
  onRetryHistory: () => void;
  conversationDetailError: string;
  onRetryConversationDetail: () => void;
  progressByTurnKey: Record<string, ImageTurnProgress>;
  onOpenLightbox: (images: ImageLightboxItem[], index: number) => void;
  onReusePrompt: (turn: ImageTurn) => void;
  onReferenceVideo: (key: string) => void;
  onContinueEdit: (image: StoredImage) => void;
  onMaskEdit: (conversationId: string, turnId: string, sourceURL: string, sourceModel?: string) => void;
  motionEnabled: boolean;
  onEditTurn: (conversationId: string, turnId: string) => void;
  onCancelTurn: (conversationId: string, turnId: string) => void | Promise<void>;
  onResumeAgent: (conversationId: string, turnId: string) => void;
  onAgentImageReady: (conversationId: string, turnId: string, runId: string, image: StoredImage) => void;
  onConvertVideoDraft?: (conversationId: string, turnId: string, imageIndex: number) => void | Promise<void>;
  onRetryImage: (conversationId: string, turnId: string, imageIndex: number) => void | Promise<void>;
  onImageVisibilityChange: (
    conversationId: string,
    turnId: string,
    imageId: string,
    visibility: ImageVisibility,
  ) => void | Promise<void>;
  visibilityMutatingImageKey: string;
  formatConversationTime: (value: string) => string;
};

function getStoredImageSrc(image: StoredImage, resolvedStorageURLs: Readonly<Record<string, string>> = {}) {
  if (image.storageKey && resolvedStorageURLs[image.storageKey]) return resolvedStorageURLs[image.storageKey];
  if (image.mediaType === "video" || image.videoUrl) {
    return image.videoUrl || image.url || "";
  }
  if (image.b64_json) {
    return `data:${image.outputFormat === "svg" ? "image/svg+xml" : `image/${image.outputFormat || "png"}`};base64,${image.b64_json}`;
  }
  if (image.path) {
    const managedURL = getManagedImageUrlFromPath(image.path);
    if (managedURL) {
      return managedURL;
    }
  }
  return image.url || "";
}

function generationCaption(text: string, mediaLinks: ReadonlySet<string>) {
  // Remove only links to media already shown in this turn, leaving other Markdown intact.
  return text.replace(
    /(?:(?:图片|视频|原图|原文件)(?:链接|地址)?[ \t]*[：:]\s*)?(?:!?\[[^\]\n]*\]\(([^)\s]+)\)|<([^<>\s]+)>|((?:https?:\/\/|\/)[^\s<>，。！？；、]+))/g,
    (match, markdown, autoLink, plain) => mediaLinks.has(markdown || autoLink || plain) ? "" : match,
  ).trim();
}

function imageResolutionLabel(image: StoredImage, dimensions?: string) {
  if (isStoredVideo(image) && dimensions) return dimensions;
  if (image.resolution && (!isStoredVideo(image) || !image.width || !image.height)) {
    return image.resolution.replace(/x/g, " x ");
  }
  if (image.width && image.height) {
    return formatImageDimensions(image.width, image.height);
  }
  return dimensions || "";
}

function formatRequestedSize(size: string) {
  if (!size || size === "auto") return "自动";
  return formatImageSizeDisplay(size).replace(/\s*×\s*/, " × ");
}

function formatGenerationDuration(ms?: number) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) {
    return "";
  }
  return formatElapsedClock(Math.max(0, Math.round(ms / 1000)));
}

function imageQualityCheckLabel(image: StoredImage) {
  const check = image.qualityCheck;
  if (!check) {
    return "";
  }
  const sizeFailed = check.size_matched === false;
  const formatFailed = check.output_format_matched === false;
  if (sizeFailed && formatFailed) {
    return "尺寸/格式不一致";
  }
  if (sizeFailed) {
    return "尺寸不一致";
  }
  if (formatFailed) {
    return "格式不一致";
  }
  if (check.size_matched === true || check.output_format_matched === true) {
    return "检测通过";
  }
  return check.actual_size || check.actual_output_format ? "已检测" : "";
}

function imageQualityCheckTitle(image: StoredImage) {
  const check = image.qualityCheck;
  if (!check) {
    return "";
  }
  const parts = [
    check.requested_size || check.actual_size
      ? `尺寸：请求 ${check.requested_size || "-"}，实际 ${check.actual_size || "-"}`
      : "",
    check.requested_output_format || check.actual_output_format
      ? `格式：请求 ${check.requested_output_format || "-"}，实际 ${check.actual_output_format || "-"}`
      : "",
    ...(check.warnings || []),
  ].filter(Boolean);
  return parts.join("\n");
}

function imageVisibilityLabel(visibility?: ImageVisibility) {
  return visibility === "public" ? "已公开" : "私有";
}

function blurFocusedElementInContainer(container: HTMLElement) {
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement && container.contains(activeElement)) {
    activeElement.blur();
  }
}

function imageExtensionFromSrc(src?: string) {
  const dataUrlFormat = src?.match(/^data:image\/([^;,]+)/i)?.[1];
  const urlFormat = src?.split(/[?#]/, 1)[0]?.match(/\.([a-z0-9]+)$/i)?.[1];
  const format = String(dataUrlFormat || urlFormat || "").toLowerCase();
  if (format === "jpg" || format === "jpeg") {
    return "jpg";
  }
  if (format === "png" || format === "webp") {
    return format;
  }
  return "";
}

function imageExtension(outputFormat?: string, src?: string) {
  if (outputFormat === "jpeg") {
    return "jpg";
  }
  return outputFormat || imageExtensionFromSrc(src) || "png";
}

function buildDownloadName(createdAt: string, turnId: string, index: number, outputFormat?: string, src?: string) {
  const date = new Date(createdAt);
  const safeIndex = String(index + 1).padStart(2, "0");
  const extension = imageExtension(outputFormat, src);
  if (Number.isNaN(date.getTime())) {
    return `chatgpt-image-${turnId.slice(0, 8)}-${safeIndex}.${extension}`;
  }

  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const sec = String(date.getSeconds()).padStart(2, "0");
  return `chatgpt-image-${yyyy}${mm}${dd}-${hh}${min}${sec}-${safeIndex}.${extension}`;
}

async function downloadImage(image: DownloadableImage) {
  let href = image.src;
  let objectUrl = "";

  if (!image.src.startsWith("data:")) {
    try {
      const blob = shouldUseAuthenticatedImageFallback(image.src)
        ? await fetchAuthenticatedImageBlob(image.src)
        : await fetch(image.src).then((response) => (response.ok ? response.blob() : null));
      if (blob) {
        objectUrl = URL.createObjectURL(blob);
        href = objectUrl;
      }
    } catch {
      href = image.src;
    }
  }

  const link = document.createElement("a");
  link.href = href;
  link.download = image.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();

  if (objectUrl) {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchImageSizeLabel(src: string) {
  if (!src || src.startsWith("data:")) {
    return "";
  }
  const cachedByteSize = getCachedAuthenticatedImageByteSize(src);
  if (cachedByteSize > 0) {
    return formatImageFileSize(cachedByteSize);
  }

  try {
    const blob = shouldUseAuthenticatedImageFallback(src)
      ? await fetchAuthenticatedImageBlob(src)
      : await fetch(src).then((response) => (response.ok ? response.blob() : null));
    if (!blob) return "";
    return formatImageFileSize(blob.size);
  } catch {
    return "";
  }
}

function studioVideoMaxWidth(ratio: string) {
  const [width, height] = ratio.split(" / ").map(Number);
  return `min(${videoFrameMaxWidth(ratio)}, max(14rem, ${(22 * width / height).toFixed(3)}rem))`;
}

function GeneratedVideoPlayer({ src, aspectRatio, title, onMetadata }: {
  src: string;
  aspectRatio: string;
  title: string;
  onMetadata: (width: number, height: number) => void;
}) {
  const placeholder = useRef<HTMLDivElement>(null);
  const [playbackSrc, setPlaybackSrc] = useState(() => typeof IntersectionObserver === "undefined" ? src : "");
  useEffect(() => {
    if (playbackSrc || !placeholder.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setPlaybackSrc(src);
      observer.disconnect();
    }, { rootMargin: "200px" });
    observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [playbackSrc, src]);
  // Saving a durable copy must not reset playback once it starts loading.
  if (playbackSrc) return <MediaVideoPlayer src={playbackSrc} aspectRatio={aspectRatio} title={title} embedded
    onLoadedMetadata={({ currentTarget }) => {
      if (currentTarget.videoWidth && currentTarget.videoHeight) onMetadata(currentTarget.videoWidth, currentTarget.videoHeight);
    }}
  />;
  return <Skeleton ref={placeholder} className="w-full" style={{ aspectRatio }} />;
}

function ImageGenerationPlaceholder({ agentTaskId, visibility, onReady, taskCreatedAt, phase, message, progress, previewSrc, size, ratio, position }: {
  visibility?: ImageVisibility;
  onReady?: (image: StoredImage) => void;
  taskCreatedAt?: string;
  message?: string;
  previewSrc?: string;
  agentTaskId?: string;
  phase?: "queued" | "running" | "idle";
  progress?: number;
  size: string;
  ratio: string;
  position?: string;
}) {
  const [snapshot, setSnapshot] = useState<StoredImage>();
  const [syncError, setSyncError] = useState(false);
  const deliver = useStableCallback((image: StoredImage) => onReady?.(image));
  useEffect(() => {
    if (!agentTaskId) return;
    const controller = new AbortController();
    let image: StoredImage = { id: `${agentTaskId}-0`, taskId: agentTaskId };
    void waitForCreationTask(agentTaskId, {
      signal: controller.signal,
      timeoutMs: null,
      onProgress: task => {
        image = taskDataToStoredImage(image, task, 0, visibility);
        if (image.status === "success") deliver(image);
        else setSnapshot(image);
      },
    }).catch(() => {
      if (!controller.signal.aborted) setSyncError(true);
    });
    return () => controller.abort();
  }, [agentTaskId, deliver, visibility]);

  const status = snapshot?.status === "error" ? "error" : snapshot?.taskStatus ?? phase;
  const percent = normalizeGenerationProgress(snapshot?.taskProgress ?? progress);
  const preview = snapshot ? getStoredImageSrc(snapshot) : previewSrc;
  const running = !syncError && status === "running";
  const createdAt = snapshot?.taskCreatedAt ?? taskCreatedAt;
  const timer = running && createdAt ? <GenerationElapsedTime createdAt={createdAt} /> : null;
  let label = "等待图片结果";
  if (syncError) label = "暂时无法同步图片进度";
  else if (status === "queued") label = "图片排队中";
  else if (status === "running") label = percent === 100 ? "正在获取图片" : message || "正在生成图片";
  else if (status === "error") label = "图片生成失败";
  else if (status === "cancelled") label = "图片生成已停止";
  const Icon = status === "queued" ? Clock3 : status === "error" ? AlertCircle : ImageSquare;
  return (
    <Attachment orientation="vertical" state={running ? "processing" : "done"}
      className="w-full min-w-0 overflow-hidden gap-0"
      style={{ maxWidth: `max(14rem, calc(var(--studio-preview-height) * (${ratio})))` }}>
      <div className="relative flex max-h-(--studio-preview-height) min-h-36 w-full flex-col items-center justify-center gap-3 px-4" style={{ aspectRatio: ratio }}>
        {preview ? <ImagePreview src={preview} alt="生成预览" className="absolute inset-0 size-full object-contain" /> : <>
          <GenerationDots active={running} />
          <Icon className="relative size-8" aria-hidden="true" />
        </>}
        <div className={cn("relative flex max-w-full flex-col items-center gap-1", preview && "absolute bottom-3")}>
          {preview ? <Badge variant="secondary" className="h-auto max-w-full flex-wrap">
            <span role="status">{label}{running && percent !== undefined && percent < 100 ? ` · ${percent}%` : null}</span>
            {timer}
          </Badge> : <>
            <AttachmentTitle role="status">{label}</AttachmentTitle>
            <AttachmentDescription className="flex flex-wrap items-center justify-center gap-x-2 whitespace-normal">
              <span>{[position, size].filter(Boolean).join(" · ")}</span>
              {timer}
            </AttachmentDescription>
          </>}
        </div>
        {!preview && running && percent !== undefined && percent < 100 ?
          <GenerationProgress progress={percent} label="图片生成进度" className="relative max-w-48" /> : null}
      </div>
    </Attachment>
  );
}

function GenerationElapsedTime({ createdAt }: { createdAt: string }) {
  const startedAt = parseCreationTaskTime(createdAt);
  const now = useNow(Number.isFinite(startedAt));
  if (!Number.isFinite(startedAt)) return null;
  return <span role="timer" className="whitespace-nowrap tabular-nums">耗时 {formatElapsedClock(Math.floor((now - startedAt) / 1000))}</span>;
}

function ConversationSkeleton() {
  return (
    <div className="grid gap-5 py-4">
      <Skeleton className="h-10 w-2/5 justify-self-end" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="aspect-video w-3/5 max-w-sm" />
    </div>
  );
}

export const ImageResults = memo(function ImageResults({
  conversationId,
  selectedConversation,
  isLoadingHistory,
  historyError,
  onRetryHistory,
  conversationDetailError,
  onRetryConversationDetail,
  progressByTurnKey,
  onOpenLightbox,
  onReusePrompt,
  onReferenceVideo,
  onContinueEdit,
  onMaskEdit,
  motionEnabled,
  onEditTurn,
  onCancelTurn,
  onResumeAgent,
  onAgentImageReady,
  onConvertVideoDraft,
  onRetryImage,
  onImageVisibilityChange,
  visibilityMutatingImageKey,
  formatConversationTime,
}: ImageResultsProps) {
  const { scrollToMessage } = useMessageScroller();
  const [imageDimensions, setImageDimensions] = useState<Record<string, string>>({});
  const [imageSizeLabels, setImageSizeLabels] = useState<Record<string, string>>({});
  const [selectedImageIds, setSelectedImageIds] = useState<Record<string, boolean>>({});
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [resolvedStorageURLs, setResolvedStorageURLs] = useState<Record<string, string>>({});
  const pendingImageSizeIdsRef = useRef<Set<string>>(new Set());
  const hasConversationDetail = Boolean(selectedConversation && !selectedConversation.historySummaryOnly);

  useEffect(() => {
    setSelectedImageIds({});
  }, [conversationId]);

  // The parent conversation is keyed by account and conversation ID.
  const requestedStorageKeys = useRef(new Set<string>());
  useEffect(() => {
    const requested = requestedStorageKeys.current;
    const missing: string[] = [];
    for (const turn of selectedConversation?.turns || []) {
      for (const { storageKey } of turn.images) {
        if (!storageKey?.startsWith("server:") || requested.has(storageKey)) continue;
        requested.add(storageKey);
        missing.push(storageKey);
      }
    }
    if (!missing.length) return;
    void Promise.all(missing.map(async key => {
      const url = await resolveStorageObjectURL(key);
      if (!url) requested.delete(key);
      return [key, url] as const;
    })).then(entries => {
      const resolved = entries.filter(([, url]) => url);
      if (resolved.length) setResolvedStorageURLs(current => ({ ...current, ...Object.fromEntries(resolved) }));
    });
  }, [selectedConversation]);

  const updateImageDimensions = (id: string, width: number, height: number) => {
    const dimensions = formatImageDimensions(width, height);
    setImageDimensions((current) => {
      if (current[id] === dimensions) {
        return current;
      }
      return { ...current, [id]: dimensions };
    });
  };

  const toggleImageSelection = (selectionKey: string) => {
    setSelectedImageIds((current) => ({
      ...current,
      [selectionKey]: !current[selectionKey],
    }));
  };

  const updateImageSizeLabel = (id: string, sizeLabel: string) => {
    if (!sizeLabel) {
      return;
    }
    setImageSizeLabels((current) => {
      if (current[id] === sizeLabel) {
        return current;
      }
      return { ...current, [id]: sizeLabel };
    });
  };

  const ensureImageSizeLabel = (id: string, src: string) => {
    if (imageSizeLabels[id] || pendingImageSizeIdsRef.current.has(id)) {
      return;
    }

    pendingImageSizeIdsRef.current.add(id);
    void fetchImageSizeLabel(src)
      .then((sizeLabel) => updateImageSizeLabel(id, sizeLabel))
      .finally(() => {
        pendingImageSizeIdsRef.current.delete(id);
      });
  };

  const downloadItems = async (key: string, items: DownloadableImage[]) => {
    if (items.length === 0 || downloadingKey) {
      return;
    }

    setDownloadingKey(key);
    try {
      for (let index = 0; index < items.length; index += 1) {
        await downloadImage(items[index]);
        if (index < items.length - 1) {
          await sleep(120);
        }
      }
    } finally {
      setDownloadingKey(null);
    }
  };

  if (isLoadingHistory) {
    return (
      <ContentLoading className="min-h-24 flex-1" label="正在读取历史记录">
        <ConversationSkeleton />
      </ContentLoading>
    );
  }

  if (historyError && !selectedConversation && !conversationId) {
    return (
      <PageErrorContent title="无法读取创作历史" description={historyError}>
        <PageErrorRetry onClick={onRetryHistory}>重试读取</PageErrorRetry>
      </PageErrorContent>
    );
  }

  if (conversationDetailError && !hasConversationDetail) {
    return (
      <PageErrorContent title="暂时无法读取会话" description={conversationDetailError}>
        <PageErrorRetry onClick={onRetryConversationDetail}>重试读取</PageErrorRetry>
      </PageErrorContent>
    );
  }

  if (conversationId && !hasConversationDetail) {
    return (
      <ContentLoading data-image-conversation-detail-loading className="min-h-24 flex-1" label="正在读取会话详情">
        <ConversationSkeleton />
      </ContentLoading>
    );
  }

  if (!selectedConversation) return null;

  return (
    <>
      {conversationDetailError ? (
        <ErrorAlert className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">会话更新失败：{conversationDetailError}</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetryConversationDetail}>重试读取</Button>
        </ErrorAlert>
      ) : null}
      {selectedConversation.turns.map((turn) => {
        const progress = progressByTurnKey[imageTurnProgressKey(selectedConversation.id, turn.id)];
        const effectiveStatus = getEffectiveImageTurnStatus(turn);
        const turnBusy = effectiveStatus === "queued" || effectiveStatus === "generating";
        const isVideoTurn = turn.mode === "video";
        const agentRun = turn.studioAgent && progress?.agentRun?.id === turn.studioAgent.runId ? progress.agentRun : undefined;
        const agentImages = Boolean(turn.studioAgent && turnBusy && !isVideoTurn);
        const agentTasks = agentImages ? agentRun?.result?.tasks ?? [] : [];
        const taskByID = agentRun?.result ? new Map(agentRun.result.tasks.map(task => [task.id, task])) : undefined;
        let images = turn.images;
        if (agentTasks.length) {
          // Keep the first completed output in submission order even when tasks finish out of order.
          const ready = new Map<string, StoredImage>();
          for (const image of turn.images) {
            if (image.status === "success" && image.taskId && !ready.has(image.taskId)) ready.set(image.taskId, image);
          }
          images = agentTasks.map(task => ({
            id: `${task.id}-0`, taskId: task.id, status: task.error ? "error" : "loading", error: task.error,
            ...ready.get(task.id), model: typeof task.settings.model === "string" ? task.settings.model : turn.model,
          }));
        }
        const displayedReferenceImages = [
          ...(turn.videoFirstFrameURL ? [{ name: "首帧", dataUrl: turn.videoFirstFrameURL }] : []),
          ...(turn.videoLastFrameURL ? [{ name: "尾帧", dataUrl: turn.videoLastFrameURL }] : []),
          ...turn.referenceImages,
          ...(turn.videoReferenceImageURLs || []).map((dataUrl, index) => ({ name: `参考图 ${turn.referenceImages.length + index + 1}`, dataUrl })),
        ];
        const referenceLightboxImages = displayedReferenceImages.map((image, index) => ({
          id: `${turn.id}-reference-${index}`,
          src: image.dataUrl,
          fileName: image.name,
        }));
        let lightboxIndex = 0;
        const downloadsByIndex = images.map((image, index) => {
          const src = image.status === "success" ? getStoredImageSrc(image, resolvedStorageURLs) : "";
          if (!src) return undefined;
          const video = isVideoTurn || isStoredVideo(image);
          const outputFormat = video ? (image.mimeType === "video/quicktime" ? "mov" : "mp4") : image.outputFormat || turn.outputFormat;
          return {
            lightboxIndex: video ? -1 : lightboxIndex++,
            id: image.id,
            selectionKey: imageSelectionKey(selectedConversation.id, turn.id, image.id),
            src,
            fileName: video
              ? `yunmian-video-${turn.id.slice(0, 8)}-${String(index + 1).padStart(2, "0")}.${outputFormat}`
              : buildDownloadName(turn.createdAt, turn.id, index, outputFormat, src),
            imageIndex: index,
            video,
            outputFormat,
            sizeLabel: image.bytes ? formatImageFileSize(image.bytes)
              : image.b64_json ? formatBase64ImageFileSize(image.b64_json) : imageSizeLabels[image.id],
            dimensions: imageDimensions[image.id],
            resolutionLabel: formatImageSizeDisplay(imageResolutionLabel(image, imageDimensions[image.id])),
            durationLabel: formatGenerationDuration(image.generationDurationMs),
          };
        });
        const downloadableImages = downloadsByIndex.filter(item => item !== undefined);
        const selectedDownloadableImages = downloadableImages.filter((image) => selectedImageIds[image.selectionKey]);
        const successfulTurnImages = downloadableImages.filter(item => !item.video);
        const textReplyImages: { image: StoredImage; index: number }[] = [];
        const visualImages: { image: StoredImage; index: number }[] = [];
        images.forEach((image, index) => {
          if (image.status === "message" && image.text_response) textReplyImages.push({ image, index });
          else if (!(agentImages && !agentTasks.length && image.status === "loading")) visualImages.push({ image, index });
        });
        const visualCount = visualImages.length;
        const successfulVisualImages = downloadableImages.map(item => images[item.imageIndex]);
        const mismatchedImages = successfulTurnImages.map(item => images[item.imageIndex]).filter(
          (image) => image.qualityCheck?.size_matched === false || image.qualityCheck?.output_format_matched === false,
        );
        const resultQualityCheckLabel = mismatchedImages.length > 1
          ? `${mismatchedImages.length} 张检测异常`
          : mismatchedImages.length ? imageQualityCheckLabel(mismatchedImages[0]) : "";
        const durationLabel = "本轮总耗时";
        const resultGenerationDuration = turnBusy ? "" : formatGenerationDuration(parseCreationTaskTime(turn.completedAt) - parseCreationTaskTime(turn.createdAt));
        const hasStages = images.some(image => image.taskStartedAt && image.taskUpdatedAt && image.status !== "loading");
        const comparison = Boolean(turn.imageTargets?.length);
        const resultDimensions = [...new Set(downloadableImages
          .filter(item => !item.video || mediaAspectRatio(item.resolutionLabel, ""))
          .map(item => item.resolutionLabel).filter(Boolean))];
        const resultDimensionsLabel =
          resultDimensions.length === 1 ? resultDimensions[0] : resultDimensions.length > 1 ? "多尺寸" : "";
        const turnFrameAspectRatio = generationFrameAspectRatio(turn);
        const turnVideoFrameMaxWidth = studioVideoMaxWidth(turnFrameAspectRatio);
        const videoResolutionLabel = turn.videoResolution || "默认清晰度";
        const videoDurationLabel = turn.videoSeconds === -1 ? "智能时长" : turn.videoSeconds ? `${turn.videoSeconds} 秒` : "默认时长";
        const videoAudioLabel = turn.videoGenerateAudio === false ? "静音" : turn.videoGenerateAudio === true ? "含声音" : "默认音频";
        const canEditTurn = !turn.videoRenderer || motionEnabled;
        const autoMotion = turn.videoRenderer === "hyperframes" && !turn.motion?.scenes;
        const videoSummary = autoMotion ? "AI 自动规划" : `${videoResolutionLabel} · ${videoDurationLabel}`;
        const resultCount = successfulVisualImages.length;
        const showResultSummary = turn.mode !== "chat" && visualCount > 0;
        const pendingSizes = new Set(agentTasks.map(task => task.settings.size).filter((size): size is string => typeof size === "string"));
        const requestedSize = [...pendingSizes][0] || turn.size;
        const requestedSizeLabel = pendingSizes.size > 1 ? "多尺寸" : formatRequestedSize(requestedSize);
        const mediaUnit = isVideoTurn ? "个视频" : "张";
        const modelLabel = isVideoTurn ? "视频模型" : "图片模型";
        const ReplyIcon = turn.studioAgent ? AgentIcon : Sparkles;
        const submitted = agentTasks.at(-1)?.settings;
        const qualityLabel = IMAGE_QUALITY_OPTIONS.find(option => option.value === (submitted?.quality ?? turn.quality))?.label ?? IMAGE_WORKBENCH_QUALITY_OPTIONS[0].label;
        const selection = !isVideoTurn && !turn.studioAgent ? turn.sizeSelection : undefined;
        const multipleSizes = pendingSizes.size > 1 || (turn.studioAgent && resultDimensions.length > 1);
        let frameLabel = formatImageAspectRatio(requestedSize) || "自动画幅";
        if (multipleSizes) frameLabel = "多尺寸";
        else if (selection?.mode === "custom") frameLabel = formatImageSizeDisplay(requestedSize);
        else if (selection?.mode === "ratio" && selection.aspectRatio) frameLabel = turnFrameAspectRatio.replace(" / ", ":");
        const tier = submitted ? submitted.image_resolution : turn.sizeSelection?.resolution;
        const resolution = !isVideoTurn && !multipleSizes && typeof tier === "string" && tier !== "auto"
          && (turn.studioAgent || selection?.mode === "ratio") ? tier.toUpperCase() : "";
        const completed = showResultSummary && !turnBusy && resultCount > 0;
        const singleResult = completed && visualCount === 1;
        const singleImage = singleResult && successfulTurnImages.length === 1;
        const imageBatch = visualCount > 1 && !isVideoTurn && successfulTurnImages.length === visualCount;
        const previewRatioFor = (image: StoredImage) => {
          if (image.width && image.height) return image.width / image.height;
          const ratio = mediaAspectRatio(image.resolution || imageDimensions[image.id] || "", turnFrameAspectRatio);
          const [width, height] = ratio.split(" / ").map(Number);
          return width / height;
        };
        const headerMaxWidth = singleImage
          ? `max(14rem, calc(var(--studio-preview-height) * ${previewRatioFor(successfulVisualImages[0])}))`
          : undefined;
        const delivered = Boolean(turn.studioAgent && !turnBusy && resultCount > 0);
        const mediaLinks = new Set<string>();
        for (const image of successfulVisualImages) {
          if (image.url) mediaLinks.add(image.url);
          if (image.videoUrl) mediaLinks.add(image.videoUrl);
          if (image.path) mediaLinks.add(getManagedImageUrlFromPath(image.path));
        }
        const generationNotes = new Set<string>();
        for (const image of images) {
          if (!image.text_response || !(image.status === "success" || (delivered && image.status === "message"))) continue;
          const note = generationCaption(image.text_response, mediaLinks);
          if (note) generationNotes.add(note);
        }
        const countLabel = turnBusy || turn.count !== resultCount ? `${resultCount} / ${turn.count}` : resultCount;
        const showBatchDownload = downloadableImages.length > 1;
        const showSelectedDownload = showBatchDownload && selectedDownloadableImages.length > 0;
        const showTurnDetails = showResultSummary && !resultCount;
        const showTurnStatus = !completed && (!turn.studioAgent || showResultSummary) && !delivered;
        const showResultHeader = resultGenerationDuration || showTurnStatus || turnBusy || showTurnDetails || showBatchDownload || mismatchedImages.length > 0;
        const renderDownload = (items: DownloadableImage[], key: string, label: string, primary = true) => (
          <Button
            type="button"
            variant={primary ? "default" : "outline"}
            size="sm"
            disabled={downloadingKey !== null}
            onClick={() => void downloadItems(key, items)}
          >
            {downloadingKey === key ? <Spinner /> : <Download />}
            {label}
          </Button>
        );
        const renderDetails = (item?: typeof downloadableImages[number]) => {
          const image = item && images[item.imageIndex];
          const task = image?.taskId ? taskByID?.get(image.taskId) : undefined;
          const target = image?.generationTarget ?? turn.imageTargets?.find(entry => entry.model === image?.model);
          const requested = image?.qualityCheck?.requested_size || target?.size || (typeof task?.settings.size === "string" ? task.settings.size : "");
          // An Agent turn stores the last task's size, which may differ from this image.
          const sharedSize = image && turn.studioAgent && visualCount > 1 ? "" : requestedSizeLabel;
          const requestedLabel = requested ? formatRequestedSize(requested) : sharedSize;
          const selectedQuality = task?.settings.quality ?? target?.quality ?? (visualCount === 1 ? turn.quality : undefined);
          const requestedQuality = IMAGE_QUALITY_OPTIONS.find(option => option.value === selectedQuality)?.label;
          const dimensions = item ? item.resolutionLabel : resultDimensionsLabel;
          const format = item ? item.fileName.split(".").at(-1)?.toUpperCase() : "";
          const fileInfo = [format, item?.sizeLabel].filter(Boolean).join(" · ");
          const duration = item ? item.durationLabel : resultGenerationDuration;
          const updatedAt = image ? image.taskUpdatedAt : successfulVisualImages.map(output => output.taskUpdatedAt || "").sort().at(-1);
          return (
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="@max-[17rem]:w-8 @max-[17rem]:px-0" aria-label="查看生成详情">
                  <Info />
                  <span className="@max-[17rem]:sr-only">详情</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent
                aria-label="生成详情"
                align="end"
                side={image ? "top" : "bottom"}
                sideOffset={image && (dimensions || duration) ? 32 : 8}
                collisionPadding={12}
                className="max-h-(--radix-popover-content-available-height) w-[min(calc(100vw-2rem),21rem)] gap-3 py-3.5"
              >
                <PopoverHeader className="flex-row items-center justify-between gap-2 px-1">
                  <PopoverTitle>生成详情</PopoverTitle>
                  {image && !item?.video ? (
                    <TooltipHint content={imageQualityCheckTitle(image) || "当前结果没有检测信息"}>
                      <Badge variant={mismatchedImages.includes(image) ? "destructive" : "secondary"}>
                        {imageQualityCheckLabel(image) || "未检测"}
                      </Badge>
                    </TooltipHint>
                  ) : null}
                </PopoverHeader>
                <ScrollArea contentClassName="space-y-3 px-1 tabular-nums">
                  {dimensions || fileInfo || duration || updatedAt ? (
                    <>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-3 [&_dt]:text-xs [&_dt]:text-muted-foreground [&_dd]:mt-0.5 [&_dd]:font-medium [&_dd]:[overflow-wrap:anywhere]">
                        {dimensions ? <div><dt>实际尺寸</dt><dd>{dimensions}</dd></div> : null}
                        {fileInfo ? <div><dt>文件信息</dt><dd>{fileInfo}</dd></div> : null}
                        {duration ? <div><dt>{image ? "任务耗时" : durationLabel}</dt><dd>{duration}</dd></div> : null}
                        {updatedAt ? <div><dt>完成时间</dt><dd>{formatConversationTime(updatedAt)}</dd></div> : null}
                      </dl>
                      <Separator />
                    </>
                  ) : null}
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 [&>dt]:text-xs [&>dt]:text-muted-foreground [&>dd]:text-right [&>dd]:[overflow-wrap:anywhere]">
                    <dt>{modelLabel}</dt><dd>{image?.model || turn.model}</dd>
                    {isVideoTurn ? <>
                      <dt>视频参数</dt><dd>{videoSummary}{!autoMotion && ` · ${videoAudioLabel}`}</dd>
                    </> : null}
                    {requestedLabel ? <><dt>{isVideoTurn ? "画幅" : "请求尺寸"}</dt><dd>{requestedLabel}</dd></> : null}
                    {(turn.studioAgent || comparison) && !isVideoTurn && requestedQuality ? <><dt>请求画质</dt><dd>{requestedQuality}</dd></> : null}
                  </dl>
                  {turn.promptContext ? (
                    <Collapsible>
                      <CollapsibleTrigger asChild>
                        <Button type="button" variant="ghost" size="sm">{isVideoTurn ? "视频提示词" : "生图提示词"}<ChevronDown /></Button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="text-sm">
                        <p className="text-muted-foreground">文本模型：{turn.promptContext.model}</p>
                        <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{turn.promptContext.preparedPrompt || "结合历史要求和相关图片整理后生成。"}</p>
                      </CollapsibleContent>
                    </Collapsible>
                  ) : null}
                </ScrollArea>
              </PopoverContent>
            </Popover>
          );
        };

        const resultHeader = showResultHeader ? (
          <div data-video-result-summary={isVideoTurn || undefined} className={cn(
            "@container min-w-0",
            turn.studioAgent && "flex-1 basis-24",
            turn.studioAgent && showSelectedDownload && "basis-56",
          )} style={{ maxWidth: headerMaxWidth }}>
            <MessageHeader data-result-header className="flex-wrap justify-between gap-x-3 gap-y-2 px-0">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 empty:hidden">
                {agentImages && showResultSummary ? (
                  <span role="status" className="whitespace-nowrap tabular-nums">已返回 {resultCount} / {visualCount} 张</span>
                ) : completed ? <>
                  {!singleResult && !multipleSizes && resultDimensionsLabel ? <span className={cn("hidden tabular-nums", showBatchDownload ? "@md:inline" : "@xs:inline")}>{resultDimensionsLabel}</span> : null}
                </> : showTurnStatus ? <>
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground"><ReplyIcon className="size-4" aria-hidden="true" /><span>{turn.studioAgent ? modelLabel : "模型回复"}</span></span>
                  <TooltipHint content={turn.model}><span className="min-w-0 max-w-[min(100%,16rem)] truncate">{turn.model}</span></TooltipHint>
                  {!turnBusy ? <Badge variant={effectiveStatus === "error" ? "destructive" : "secondary"}>
                    {getTurnStatusLabel(effectiveStatus)}
                  </Badge> : null}
                  {showResultSummary ? <span>{countLabel} {mediaUnit}</span> : null}
                </> : null}
                {resultGenerationDuration ? <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
                  <Clock3 className="size-3.5" aria-hidden="true" />
                  <span>{durationLabel} {resultGenerationDuration}</span>
                </span> : null}
                {mismatchedImages.length > 0 ? <Badge variant="destructive">{resultQualityCheckLabel}</Badge> : null}
              </div>
              {turnBusy || showTurnDetails || showBatchDownload ? (
                <div role="group" aria-label="生成结果操作" className="ml-auto flex flex-wrap items-center justify-end gap-1">
                  {turnBusy ? (
                    <TooltipButton type="button" tooltip="终止生成" aria-label="终止生成任务" onClick={() => void onCancelTurn(selectedConversation.id, turn.id)}>
                      <SquareIcon weight="fill" />
                    </TooltipButton>
                  ) : null}
                  {showTurnDetails ? renderDetails() : null}
                  {showBatchDownload ? renderDownload(
                    downloadableImages,
                    `all:${selectedConversation.id}:${turn.id}`,
                    "下载全部",
                    false,
                  ) : null}
                  {showSelectedDownload ? renderDownload(
                    selectedDownloadableImages,
                    `selected:${selectedConversation.id}:${turn.id}`,
                    `下载已选 (${selectedDownloadableImages.length})`,
                  ) : null}
                </div>
              ) : null}
            </MessageHeader>
          </div>
        ) : null;

        const renderResultFooter = (download: typeof downloadableImages[number] | undefined, position: number, actions: React.ReactNode) => (
          <>
            {download && (comparison || download.resolutionLabel || download.durationLabel) ? (
              <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-2 pt-2 text-xs whitespace-nowrap text-muted-foreground tabular-nums @[22rem]:px-3">
                {comparison ? <span className="max-w-full truncate font-medium text-foreground" data-tooltip={images[download.imageIndex].model}>{images[download.imageIndex].model}</span> : null}
                {!comparison && (imageBatch || (download.video && visualCount > 1)) ? (
                  <span className="@max-[17rem]:sr-only">第 {position + 1} {download.video ? "个" : "张"}</span>
                ) : null}
                {download.resolutionLabel ? <span>{download.resolutionLabel}</span> : null}
                {download.durationLabel ? (
                  <span className="ml-auto inline-flex items-center gap-1">
                    <Clock3 className="size-3.5" aria-hidden="true" />
                    <span>任务耗时 {download.durationLabel}</span>
                  </span>
                ) : null}
              </div>
            ) : null}
            <div data-image-result-visibility={download?.video ? undefined : true} className="mt-auto flex w-full flex-wrap items-center gap-1 px-2 py-2 @[22rem]:gap-2 @[22rem]:px-3">
              {actions}
              {download ? (
                <div role="group" aria-label={`第 ${position + 1} ${download.video ? "个视频" : "张图片"}操作`} className="ml-auto flex items-center gap-1">
                  {comparison ? <TooltipButton type="button" tooltip="用此模型再生成一张" aria-label="用此模型再生成一张" disabled={turnBusy}
                    onClick={() => void onRetryImage(selectedConversation.id, turn.id, download.imageIndex)}><ArrowClockwiseIcon /></TooltipButton> : null}
                  {showResultSummary ? renderDetails(download) : null}
                  {renderDownload([download], download.selectionKey, "下载")}
                </div>
              ) : null}
            </div>
          </>
        );

        return (
          <MessageScrollerItem key={turn.id} messageId={turn.id} scrollAnchor data-conversation-turn className="flex w-full flex-col gap-3 not-first:border-t not-first:pt-5 [content-visibility:visible] sm:gap-4 sm:not-first:pt-6">
            <section data-message-role="user" aria-label="提示词" className="min-w-0">
              <Message from="user">
                <MessageContent className="@container max-w-2xl gap-1.5">
                  {turn.prompt ? (
                    <Bubble align="end" variant="secondary" className="max-w-full">
                      <BubbleContent><TurnPrompt prompt={turn.prompt} /></BubbleContent>
                    </Bubble>
                  ) : null}
                  <MessageFooter className="flex-wrap gap-x-2 gap-y-1 px-0">
                    {displayedReferenceImages.length || turn.videoReferenceVideoURLs?.length || turn.videoReferenceAudioURLs?.length ? (
                      <AttachmentGroup aria-label={isVideoTurn ? "参考素材" : "参考图"} className="gap-1.5">
                        {displayedReferenceImages.map((image, index) => (
                          <Attachment key={`${turn.id}-${image.name}-${index}`} orientation="vertical" size="xs" className="w-10">
                            <AttachmentMedia variant="image">
                              <AuthenticatedImage src={image.dataUrl} alt={image.name || `参考图 ${index + 1}`} className="size-full object-cover" placeholderClassName="min-h-0" loading="lazy" decoding="async" />
                            </AttachmentMedia>
                            <AttachmentTrigger onClick={() => onOpenLightbox(referenceLightboxImages, index)} aria-label={`预览参考图 ${image.name || index + 1}`} />
                          </Attachment>
                        ))}
                        {turn.videoReferenceVideoURLs?.map((src, index) => (
                          <ReferenceMediaCard key={`video-${index}`} inline kind="video" src={src} label={`参考视频 ${index + 1}`} />
                        ))}
                        {turn.videoReferenceAudioURLs?.map((src, index) => (
                          <ReferenceMediaCard key={`audio-${index}`} inline kind="audio" src={src} label={`参考音频 ${index + 1}`} />
                        ))}
                      </AttachmentGroup>
                    ) : null}
                    {turn.mode !== "chat" && (!turn.studioAgent || visualCount > 0) ? (
                      <div role="group" aria-label="生成参数" className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 tabular-nums @max-[29rem]:contents">
                        <span className="flex min-w-0 items-center justify-end gap-2 @max-[29rem]:basis-full">
                          {turn.studioAgent ? <Badge variant="secondary"><AgentIcon />智能生成</Badge> : null}
                          <TooltipHint content={turn.imageTargets?.map(item => item.model).join("、") || turn.model}>
                            <span className="max-w-64 truncate">{comparison ? `${turn.imageTargets?.length} 个图片模型` : turn.model}</span>
                          </TooltipHint>
                        </span>
                        <span className="flex flex-wrap items-center justify-end gap-x-2 tabular-nums">
                          <span>{isVideoTurn ? videoSummary : qualityLabel}</span>
                          <span>{frameLabel}</span>
                          {resolution ? <span>{resolution}</span> : null}
                          <span className="whitespace-nowrap">{turn.studioAgent ? visualCount : turn.count} {mediaUnit}</span>
                        </span>
                      </div>
                    ) : null}
                    <Button type="button" variant="ghost" size="xs" className="h-7 px-0" onClick={() => onReusePrompt(turn)}>
                      <QuotesIcon />复用提示词
                    </Button>
                  </MessageFooter>
                </MessageContent>
              </Message>
            </section>

            <section data-message-role="assistant" aria-label="模型回复" className="w-full min-w-0">
              <Message from="assistant">
                <MessageContent className={cn(singleImage && "max-w-xl")}>
                {turn.studioAgent ? <StudioAgentProcess key={turn.studioAgent.runId}
                  runId={turn.studioAgent.runId} model={turn.studioAgent.model} active={turnBusy} liveRun={agentRun}
                  needsResult={!turnBusy && !resultCount && !turn.completedAt && turn.status !== "success" && turn.status !== "message"}
                  images={images} video={isVideoTurn} actions={resultHeader}
                  onExpand={() => scrollToMessage(turn.id)}
                  onResume={() => onResumeAgent(selectedConversation.id, turn.id)} /> : !turnBusy && hasStages ?
                  <Task status={effectiveStatus === "error" ? "error" : effectiveStatus === "cancelled" ? "cancelled" : "success"}
                    title="生成过程" defaultOpen={false} actions={resultHeader}>
                    <StudioTaskTiming images={images} />
                  </Task> : resultHeader}


                {!delivered && textReplyImages.length > 0 ? (
                  <div className="mb-3 flex flex-col gap-2">
                    {textReplyImages.map(({ image, index }) => (
                      <Bubble variant="outline"
                        key={image.id}
                        className="w-full max-w-[min(94%,760px)]"
                      ><BubbleContent className="w-full">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <Badge variant="secondary" className="max-w-full [overflow-wrap:anywhere]">
                              {turn.studioAgent ? "Agent 回复" : "模型文本回复"}
                            </Badge>
                          </div>
                          {turn.mode !== "chat" && !turn.studioAgent ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"

                              disabled={turnBusy || !turn.prompt.trim()}
                              onClick={() => void onRetryImage(selectedConversation.id, turn.id, index)}
                            >
                              <ArrowClockwiseIcon  />
                              重试生成
                            </Button>
                          ) : null}
                        </div>
                        <ChatMarkdown>{image.text_response || ""}</ChatMarkdown>
                      </BubbleContent></Bubble>
                    ))}
                  </div>
                ) : null}

                {visualCount > 0 ? (
                  <div className={cn(
                    "min-w-0 gap-3 sm:gap-4",
                    !isVideoTurn && visualCount === 1 && "max-w-xl",
                    imageBatch ? "flex flex-wrap" : "grid items-start",
                    !imageBatch && visualCount === 1 && "grid-cols-1",
                    !imageBatch && !isVideoTurn && visualCount > 1 && "grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]",
                    isVideoTurn && visualCount > 1 && (visualCount === 4
                      ? "grid-cols-[repeat(auto-fit,minmax(min(100%,max(17rem,40%)),1fr))]"
                      : "grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]"),
                  )}>
                    {visualImages.map(({ image, index }, position) => {
                    const imageSrc = getStoredImageSrc(image, resolvedStorageURLs);
                    const video = isStoredVideo(image) || turn.mode === "video";
                    const isPreview = (image.status === "error" || image.status === "cancelled") && Boolean(imageSrc);
                    const download = downloadsByIndex[index];
                    const selectionKey = imageSelectionKey(selectedConversation.id, turn.id, image.id);
                    const startDrag = (event: React.DragEvent) => {
                      if (!download) return;
                      event.dataTransfer.effectAllowed = "copy";
                      event.dataTransfer.setData(STUDIO_RESULT_DRAG_TYPE, selectionKey);
                    };
                    if (download?.video) {
                      const selected = Boolean(selectedImageIds[selectionKey]);
                      const ratio = mediaAspectRatio(download.resolutionLabel, turnFrameAspectRatio);
                      return (
                        <Card
                          key={image.id}
                          data-video-result-card
                          data-selected={selected}
                          size="sm"
                          className="@container group relative w-full min-w-0 overflow-hidden gap-0 p-0"
                          style={{ maxWidth: studioVideoMaxWidth(ratio) }}
                        >
                          <div draggable onDragStart={startDrag}>
                            <GeneratedVideoPlayer
                              key={`${image.id}:${image.taskId || ""}`}
                              aspectRatio={ratio}
                              src={download.src}
                              title={`生成视频 ${index + 1}`}
                              onMetadata={(width, height) => updateImageDimensions(image.id, width, height)}
                            />
                          </div>
                          {visualCount > 1 ? <Checkbox
                            checked={selected}
                            onCheckedChange={() => toggleImageSelection(selectionKey)}
                            className={cn("absolute top-2 left-2 z-10", !selected && "sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100")}
                            aria-label={selected ? `取消选择视频 ${index + 1}` : `选择视频 ${index + 1}`}
                          /> : null}
                          {renderResultFooter(download, position, (
                            <Button type="button" variant="ghost" size="sm" draggable onDragStart={startDrag}
                              aria-description="拖到输入框或点击加入参考视频" onClick={() => onReferenceVideo(selectionKey)}>
                              <Plus />引用视频
                            </Button>
                          ))}
                          {turn.videoDraft && image.taskId && onConvertVideoDraft ? (
                            <div className="px-2 pb-2 @[22rem]:px-3">
                              <Button type="button" variant="outline" size="sm" className="w-full" disabled={turnBusy}
                                onClick={() => void onConvertVideoDraft(selectedConversation.id, turn.id, index)}>生成正片（1080p）</Button>
                            </div>
                          ) : null}
                        </Card>
                      );
                    }
                    if (video && image.status === "success") {
                      return <Skeleton key={image.id} role="status" aria-label="正在加载视频" style={{ aspectRatio: turnFrameAspectRatio, maxWidth: turnVideoFrameMaxWidth }} />;
                    }
                    if (video) {
                      const failed = image.status === "error";
                      const recoverable = canRecoverVideoTask(image);
                      const cancelled = image.status === "cancelled";
                      const phase = getStoredImageLoadingPhase(image, turn);
                      const running = phase === "running";
                      const taskProgress = normalizeGenerationProgress(image.taskProgress);
                      const waitingForVideoResult = running && taskProgress === 100;
                      const errorMessage = videoTaskErrorMessage(image.error);
                      if (!failed && !cancelled) {
                        return (
                          <Card
                            key={image.id}
                            data-video-task-state={image.status}
                            aria-label={`视频 ${index + 1}`}
                            className="relative w-full min-w-0 gap-0 p-0"
                            style={{ aspectRatio: turnFrameAspectRatio, maxWidth: turnVideoFrameMaxWidth }}
                          >
                            <GenerationDots active={running} />
                            {turn.count > 1 ? <span className="absolute top-3 left-3 text-xs text-muted-foreground">视频 {index + 1} / {turn.count}</span> : null}
                            <CardContent className="absolute inset-0 flex min-w-0 flex-col items-center justify-center gap-3 px-4 pt-2 pb-12">
                              {running ? (
                                <LoadingState
                                  indicator={<VideoCameraIcon aria-hidden="true" className="size-8" />}
                                  label={waitingForVideoResult ? "正在保存视频" : autoMotion && (taskProgress ?? 0) < 15 ? "正在设计画面和分镜" : "正在生成视频"}
                                  description={waitingForVideoResult ? "正在获取生成结果" : undefined}
                                  className="h-auto min-h-0 p-0"
                                />
                              ) : <EmptyState compact icon={Clock3} title="视频排队中" role="status" className="min-h-0 flex-none p-0" />}
                              {running && !waitingForVideoResult && taskProgress !== undefined ? <GenerationProgress progress={taskProgress} label="视频生成进度" className="max-w-48" /> : null}
                            </CardContent>
                            <div className="absolute inset-x-3 bottom-3 flex min-w-0 items-center justify-between gap-2">
                              <span className="flex min-w-0 flex-wrap gap-x-2 text-xs text-muted-foreground">
                                <span>{videoSummary}</span>
                                {running && image.taskCreatedAt ? <GenerationElapsedTime createdAt={image.taskCreatedAt} /> : null}
                              </span>
                              <TooltipButton type="button" variant="ghost" size="icon-sm" tooltip="终止生成" aria-label="终止生成" onClick={() => void onCancelTurn(selectedConversation.id, turn.id)}><SquareIcon weight="fill" /></TooltipButton>
                            </div>
                          </Card>
                        );
                      }
                      return (
                        <Card key={image.id} data-video-task-state={image.status} className="min-w-0">
                          <CardContent>
                            <RunStatus
                              status={failed ? "error" : "cancelled"}
                              title={recoverable ? "原视频任务待恢复" : failed ? (turn.videoRenderer ? "代码动画生成失败" : "视频生成失败") : "视频生成已终止"}
                              description={`视频 ${index + 1} · ${turn.model}`}
                            />
                          </CardContent>
                          <CardContent className="space-y-3">
                            <p className="text-sm leading-6 text-muted-foreground">{recoverable ? "原任务已被上游接收，状态查询或成品保存未完成。可恢复原任务继续获取结果。" : failed ? "本次未能生成视频。可重试当前任务，或修改生成设置后重新生成。" : "此视频任务已停止。你可以修改设置，开始新的生成。"}</p>
                            {failed ? errorMessage.length > 280 ? (
                              <Collapsible className="group">
                                <CollapsibleTrigger asChild><Button type="button" variant="ghost" className="w-full justify-start whitespace-normal cursor-pointer h-auto min-h-8">查看完整错误信息</Button></CollapsibleTrigger><CollapsibleContent forceMount className="data-[state=closed]:hidden">
                                <ErrorAlert><AlertDescription><ScrollArea className="max-h-48" contentClassName="whitespace-pre-wrap [overflow-wrap:anywhere]">{errorMessage}</ScrollArea></AlertDescription></ErrorAlert>
                              </CollapsibleContent></Collapsible>
                            ) : <ErrorAlert><AlertDescription className="whitespace-pre-wrap [overflow-wrap:anywhere]">{errorMessage}</AlertDescription></ErrorAlert> : image.error ? <ScrollArea className="max-h-36" contentClassName="whitespace-pre-wrap [overflow-wrap:anywhere]">{image.error}</ScrollArea> : null}
                          </CardContent>
                          <CardFooter className="flex-wrap justify-between gap-3">
                            <div className="flex items-center gap-1"><span className="text-xs text-muted-foreground">{videoSummary}</span>{failed && <GenerationErrorCopy turn={turn} image={image} />}</div>
                            {canEditTurn && <div className="flex items-center gap-2">
                              <Button type="button" variant="outline" size="sm"  disabled={turnBusy} onClick={() => onEditTurn(selectedConversation.id, turn.id)}><SlidersHorizontalIcon  />调整设置</Button>
                              {failed || recoverable ? <Button type="button" size="sm"  disabled={turnBusy || (!recoverable && !turn.prompt.trim())} onClick={() => void onRetryImage(selectedConversation.id, turn.id, index)}><ArrowClockwiseIcon  />{recoverable ? "恢复原任务" : turn.videoRenderer ? "重试动效生成" : "重试视频生成"}</Button> : null}
                            </div>}
                          </CardFooter>
                        </Card>
                      );
                    }
                    if (image.status === "success" || isPreview) {
                      const previewRatio = previewRatioFor(image);
                      // Limit how much a portrait can increase the height of a shared row.
                      const frameRatio = imageBatch ? Math.max(1, previewRatio) : previewRatio;
                      const currentIndex = download?.lightboxIndex ?? -1;
                      const openOriginal = currentIndex >= 0 ? () => onOpenLightbox(successfulTurnImages, currentIndex) : undefined;
                      const selected = !isPreview && Boolean(selectedImageIds[selectionKey]);
                      const visibility = image.visibility || turn.visibility || "private";
                      const nextVisibility = visibility === "public" ? "private" : "public";
                      const visibilityMutatingKey = `${selectedConversation.id}:${turn.id}:${image.id}`;
                      const isVisibilityMutating = visibilityMutatingImageKey === visibilityMutatingKey;
                      const canUpdateVisibility = image.status === "success" && Boolean(image.path || image.url || image.b64_json);

                      return (
                        <Attachment
                          orientation="vertical"
                          key={image.id}
                          data-image-result-card
                          data-selected={selected}
                          className={cn(
                            "@container relative w-full min-w-0 overflow-hidden gap-0",
                            imageBatch && "basis-0 min-w-[min(100%,16rem)]",
                            imageBatch && visualCount === 4 && "min-w-[min(100%,max(15rem,40%))]",
                          )}
                          style={imageBatch
                            ? { flexGrow: frameRatio }
                            : { maxWidth: `max(14rem, calc(var(--studio-preview-height) * ${previewRatio}))` }}
                          onMouseLeave={(event) => blurFocusedElementInContainer(event.currentTarget)}
                        >
                          <div className="group relative w-full grow max-h-(--studio-preview-height) overflow-hidden" style={{ aspectRatio: frameRatio }}>
                            {imageSrc ? <ImagePreview
                              src={imageSrc}
                              alt={`Generated result ${index + 1}`}
                              width={image.width || undefined}
                              height={image.height || undefined}
                              loading="lazy"
                              decoding="async"
                              className="absolute inset-0 size-full min-h-0 object-contain"
                              onMetadata={(width, height, bytes) => {
                                updateImageDimensions(image.id, width, height);
                                if (bytes > 0) {
                                  updateImageSizeLabel(image.id, formatImageFileSize(bytes));
                                } else if (!image.b64_json && !image.bytes) {
                                  ensureImageSizeLabel(image.id, imageSrc);
                                }
                              }}
                            /> : <Skeleton role="status" aria-label="正在加载图片" className="absolute inset-0 size-full" />}
                            <AttachmentTrigger
                              draggable={Boolean(download)}
                              onDragStart={(event) => {
                                startDrag(event);
                                const preview = event.currentTarget.parentElement;
                                if (preview) event.dataTransfer.setDragImage(preview, event.nativeEvent.offsetX, event.nativeEvent.offsetY);
                              }}
                              onClick={(event) => {
                                toggleImageSelection(selectionKey);
                                event.currentTarget.blur();
                              }}
                              onDoubleClick={openOriginal}
                              aria-description={openOriginal ? "双击查看原图，拖到输入框作为参考图" : undefined}
                              disabled={isPreview || !imageSrc}
                              aria-label={selected ? "取消选择图片" : "选择图片"}
                            />
                            {isPreview ? (
                              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/45">
                                <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden pointer-events-auto max-h-[80%] max-w-[min(88%,32rem)]" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-x-contain"><div className="min-w-0 flex flex-col items-center gap-2 text-center text-xs font-medium px-3 py-2">
                                  <span className="whitespace-pre-wrap break-words">{image.error || (image.status === "cancelled" ? "任务已终止" : "生成失败")}</span>
                                  {image.status === "error" && <GenerationErrorCopy turn={turn} image={image} />}
                                  {image.status === "error" ? (
                                    <Button variant="ghost"
                                      type="button"
                                      className="inline-flex shrink-0 items-center transition"
                                      disabled={turnBusy || !turn.prompt.trim()}
                                      onClick={() => void onRetryImage(selectedConversation.id, turn.id, index)}
                                    >
                                      <ArrowClockwiseIcon  />
                                      重试
                                    </Button>
                                  ) : null}
                                </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
                              </div>
                            ) : null}
                            <Checkbox
                              checked={selected}
                              onCheckedChange={() => toggleImageSelection(selectionKey)}
                              className={cn("absolute top-2 left-2 z-10", !selected && "sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100")}
                              disabled={isPreview || !imageSrc}
                              aria-label={selected ? "取消选择图片" : "选择图片"}
                            />
                            {!isPreview && imageSrc ? <div data-image-result-actions className="absolute top-2 right-2 z-10 flex items-center gap-1 sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100">
                              <TooltipButton
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  event.currentTarget.blur();
                                  openOriginal?.();
                                }}
                                className="inline-flex items-center transition"
                                variant="secondary"
                                aria-label="查看原图"
                                tooltip="查看原图"
                              >
                                <Eye  />
                              </TooltipButton>
                              <TooltipButton
                                type="button"
                                onClick={() => onMaskEdit(selectedConversation.id, turn.id, imageSrc, image.model)}
                                className="inline-flex items-center justify-center transition disabled:opacity-50"
                                variant="secondary"
                                aria-label="局部重绘"
                                tooltip="局部重绘"
                              >
                                <Brush  />
                              </TooltipButton>
                              <TooltipButton
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  event.currentTarget.blur();
                                  onContinueEdit(image);
                                }}
                                className="inline-flex items-center justify-center transition"
                                variant="secondary"
                                aria-label="加入编辑"
                                tooltip="加入编辑"
                              >
                                <Plus  />
                              </TooltipButton>
                            </div> : null}
                          </div>
                          {renderResultFooter(download, position, <>
                            <TooltipHint content={visibility === "public" ? "所有用户可见" : "仅自己可见"}>
                              <Badge variant="secondary" aria-live="polite">
                                {visibility === "public" ? <Globe2 /> : <Lock />}
                                {imageVisibilityLabel(visibility)}
                              </Badge>
                            </TooltipHint>
                            {canUpdateVisibility ? (
                              <TooltipButton
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  event.currentTarget.blur();
                                  void onImageVisibilityChange(
                                    selectedConversation.id,
                                    turn.id,
                                    image.id,
                                    nextVisibility,
                                  );
                                }}
                                disabled={isVisibilityMutating}
                                variant="ghost"
                                size="sm"
                                className="@max-[22rem]:w-8 @max-[22rem]:px-0"
                                aria-label={visibility === "public" ? "取消公开图片" : "公开图片"}
                                tooltip={visibility === "public" ? "改为私有后仅自己可见" : "公开后所有用户可见"}
                              >
                                {isVisibilityMutating ? (
                                  <Spinner />
                                ) : visibility === "public" ? (
                                  <Lock  />
                                ) : (
                                  <Globe2  />
                                )}
                                <span className="@max-[22rem]:sr-only">
                                  {visibility === "public" ? "设为私有" : "公开图片"}
                                </span>
                              </TooltipButton>
                            ) : null}
                          </>)}
                        </Attachment>
                      );
                    }

                    if (image.status === "cancelled") {
                      return (
                        <Card
                          key={image.id}
                          className="h-[160px] w-full min-w-0 max-w-xs overflow-hidden gap-0 p-0"
                        >
                          <div className="flex h-full min-h-16 items-center justify-center px-4 py-4 text-center text-sm leading-6 text-amber-700 dark:text-amber-300">
                            {image.error || "任务已终止"}
                          </div>
                        </Card>
                      );
                    }

                    if (image.status === "error") {
                      return (
                        <ErrorAlert key={image.id} className="max-w-xs self-start">
                          <AlertTitle className="flex items-center justify-between gap-1">{comparison && image.model ? `${image.model} · ` : ""}{video ? "视频生成失败" : "生成失败"}<GenerationErrorCopy turn={turn} image={image} /></AlertTitle>
                          <AlertDescription>
                            <ScrollArea className="max-h-48" contentClassName="whitespace-pre-wrap">
                              {video ? videoTaskErrorMessage(image.error) : image.error || "请稍后重试"}
                            </ScrollArea>
                          </AlertDescription>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={turnBusy || !turn.prompt.trim()}
                            onClick={() => void onRetryImage(selectedConversation.id, turn.id, index)}
                          >
                            <ArrowClockwiseIcon />
                            重试
                          </Button>
                        </ErrorAlert>
                      );
                    }

                    const task = agentTasks[index];
                    if (task && agentRun) {
                      const size = typeof task.settings.size === "string" ? task.settings.size : turn.size;
                      return <ImageGenerationPlaceholder key={image.id} agentTaskId={task.id} visibility={turn.visibility}
                        onReady={output => onAgentImageReady(selectedConversation.id, turn.id, agentRun.id, output)}
                        size={size && size !== "auto" ? formatImageSizeDisplay(size) : "自动"} ratio={generationFrameAspectRatio({ size })}
                        position={comparison ? image.model : visualCount > 1 ? `第 ${index + 1} 张` : undefined} />;
                    }
                    return <ImageGenerationPlaceholder key={image.id} taskCreatedAt={image.taskCreatedAt} phase={getStoredImageLoadingPhase(image, turn)}
                      progress={image.taskProgress} message={progress?.message} previewSrc={imageSrc} size={requestedSizeLabel}
                      ratio={image.width && image.height ? `${image.width} / ${image.height}` : turnFrameAspectRatio}
                      position={comparison ? image.model : visualCount > 1 ? `第 ${index + 1} 张` : undefined} />;
                    })}
                  </div>
                ) : null}

                {Array.from(generationNotes, text => (
                  <ChatMarkdown key={text} className="max-w-[760px] [overflow-wrap:anywhere]">{text}</ChatMarkdown>
                ))}
                </MessageContent>
              </Message>
            </section>
            <ModelChangeHistory afterId={turn.id} />
          </MessageScrollerItem>
        );
      })}
    </>
  );
});

function getTurnStatusLabel(status: ImageTurnStatus) {
  if (status === "queued") {
    return "排队中";
  }
  if (status === "generating") {
    return "处理中";
  }
  if (status === "success") {
    return "已完成";
  }
  if (status === "message") {
    return "文本回复";
  }
  if (status === "cancelled") {
    return "已终止";
  }
  return "失败";
}

function formatImageDimensions(width: number, height: number) {
  return `${width} x ${height}`;
}
