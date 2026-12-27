"use client";
import type { ModelChangeDraft } from "@/lib/model-changes";
import { useModelChangeDraft } from "@/components/model-change-context";

import { modelEffortLevels, selectedReasoningEffort, type ModelReasoningEfforts, type ReasoningEffort } from "@/lib/reasoning-effort";
import { ModelChangeTimeline, ModelChangeHistory } from "@/components/model-change-notice";
import type { StudioImageTarget, StudioWorkbench } from "@/lib/image-conversation-types";
import { ReasoningEffortPicker } from "@/components/reasoning-effort-picker";
import { Badge } from "@/components/ui/badge";
import { useNavigate } from "react-router-dom";
import { motionTurnFields } from "@/lib/motion";

import { videoSupportsDraft } from "@/lib/video-model-capabilities";
import { Conversation } from "@/components/ai-elements/conversation";
import { Suggestion } from "@/components/ai-elements/suggestion";
import { ModelPicker } from "@/components/model-picker";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";

import { Spinner } from "@/components/ui/spinner";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { ErrorAlert } from "@/components/error-alert";
import { Alert } from "@/components/ui/alert";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@/components/ui/attachment";
import { Checkbox } from "@/components/ui/checkbox";

import { InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { PromptInput, PromptInputFooter } from "@/components/ai-elements/prompt-input";

import { TooltipHint } from "@/components/ui/tooltip";

import { type ImageGenerationOptions, normalizeImageGenerationOptions, imageOutputSupportsStreaming, imageGenerationRequestOptions } from "@/lib/image-generation-options";
import { isGPTImage2, googleImageCapabilities, supportsImageQualityValue, supportsImageResolution, supportsImageStreaming, supportsImageAspectRatio, supportsImageExactDimensions } from "@/lib/image-model-capabilities";

import { videoContractUIState, videoModelContract } from "@/lib/video-model-contracts";
import { canRecoverVideoTask } from "@/lib/video-task-error";

import "./image-workbench.css";

import { type ReactElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { CaretDownIcon as ChevronDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { WarningCircleIcon as CircleAlert } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { ClockCounterClockwiseIcon as History } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { SidebarSimpleIcon as PanelLeftClose } from "@phosphor-icons/react/dist/csr/SidebarSimple";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { ArrowClockwiseIcon as RefreshCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { VideoCameraIcon as Video } from "@phosphor-icons/react/dist/csr/VideoCamera";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { toast } from "sonner";

import { stopCreationTasks } from "@/lib/stop-creation-tasks";
import { createMaskEditTurn } from "@/lib/image-mask-edit";
import { CanvasMaskDialog as WorkbenchMaskDialog, type CanvasMaskEditPayload } from "@/app/canvas/canvas-mask-dialog";

import { ImageComposer } from "@/app/image/components/image-composer";
import { ImageSettingsPanel } from "@/components/generation/image-settings-panel";
import { Switch } from "@/components/ui/switch";
import { promptPreviewFile } from "./prompt-preview-file";
import { ImagePromptMarket } from "@/app/image/components/image-prompt-market";
import {
  imageConversationHistoryGenerationChanged,
  maxImageConversationHistoryGeneration,
  shouldFallbackToImageConversationHistoryDetail,
  shouldResetImageConversationHistoryCursor,
} from "@/lib/image-conversation-history";
import { ImageResults, type ImageLightboxItem } from "@/app/image/components/image-results";
import type { BananaPrompt } from "@/app/image/banana-prompts";
import { studioRetryRoute, videoTurnFieldsFromNormalizedRequest } from "@/app/image/video-task-state";
import { consumePromptForWorkbench, type PromptApplication } from "@/app/prompt-library/prompt-handoff";
import {
  CUSTOM_IMAGE_ASPECT_RATIO,
  buildImageSize,
  getImageSizeSelectionFromSize,
  getImageSizeRequirementLabel,
  imageWorkbenchAcceptsReferenceImages,
  imageWorkbenchReferenceImageLimit,
  imageWorkbenchSupportsSize,
  isHighResolutionImageSize,
  isImageAspectRatio,
  isImageResolution,
  isImageSizeMode,
  parseImageRatio,
  resolveReferenceImageRequestSize,
  supportsNativeImageRatio,
  type ImageAspectRatio,
  type ImageResolution,
  type ImageSizeMode,
  type ImageSizeSelection,
} from "@/lib/image-options";
import { IMAGE_PROMPT_PRESETS, type ImagePromptPreset } from "@/app/image/image-presets";
import { useStudioSidebar } from "@/app/image/use-studio-sidebar";
import { recoverConversationHistory } from "@/app/image/studio-history-recovery";
import { writeStudioConversation } from "@/app/image/studio-conversation-writes";
import {
  createStudioTaskSubmitter,
  ImageTaskDispatchAbortedError,
  type StudioTaskSubmissionFailure,
} from "@/app/image/studio-task-submission";
import {
  deriveTurnStatus,
  deriveTurnStatusFromTaskMap,
  imageTaskOutputIndices,
  imageMimeTypeForOutputFormat,
  imageSelectionKey,
  imageTaskBatchId,
  imageTaskIdForImage,
  isStoredVideo,
  isTurnInProgress,
  storedImageVisibilityPath,
  studioAgentTaskImages,
  taskDataToStoredImage,
} from "@/app/image/studio-task-results";
import { Input } from "@/components/ui/input";
import { ImageSidebar } from "@/app/image/components/image-sidebar";
import { ImageLightbox } from "@/components/image-lightbox";
import { AuthenticatedImage } from "@/components/authenticated-image";
import {
  RelayTokenRequiredDialog,
} from "@/components/relay-token-required-dialog";
import {
  expandImageTaskOutputSlots,
  canStartImageConversationQueueRunner,
  canDispatchImageTurn,
  effectiveTaskSlotStatus,
  imageConversationDisplaySnapshot,
  imageConversationHasActiveTurn,
  isTaskActive,
  mergeCreationTaskList,
  mergeCreationTaskSnapshot,
  deriveGenerationTaskStatus,
} from "@/lib/image-task-state";
import { isRetryableTaskPollError } from "@/lib/generation-task-contract";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { resolveConfiguredVideoModel, supportsVideoMultimodalReferences, videoDefaultSeconds, videoDefaultSize, videoDefaultResolution, videoAudioControl, videoModelRequiresHTTPSReferences, videoReferenceImageLimit, videoRequiresMultimodalReferenceMode, videoRequiresReferenceAudio, videoRequiresReferenceImage, videoRequiresReferenceVideo, videoWorkbenchDisplaySeconds, videoWorkbenchMaterialSections, videoWorkbenchReferenceLimits } from "@/lib/video-model-capabilities";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";


import {
  cancelCreationTask,
  uploadAudioReference,
  uploadVideoImageReference,
  uploadVideoReference,
  DEFAULT_IMAGE_MODEL,
  fetchCreationTasks,
  recoverVideoTask,
  fetchModelConfig,
  IMAGE_CREATION_MODEL_OPTIONS,
  isImageModel,
  isImageOutputFormat,
  isImageQuality,
  modelOptionsFromNames,
  supportsImageOutputCompression,
  supportsImageOutputControls,
  supportsStructuredImageParameters,
  uploadImageConversationAssets,
  updateCreationWorkbenchPreferences,
  updateManagedImageVisibility,
  type CreationWorkbenchPreferences,
  type ImageModel,
  type ImageModelOption,
  type ImageOutputFormat,
  type ImageQuality,
  type ImageRequestQuality,
  type CreationTask,
  type CreationTaskRequestOptions,
  type ImageVisibility,
} from "@/lib/api";
import { resolveMediaURL } from "@/services/file-storage";
import { fetchAuthenticatedImageBlob } from "@/lib/authenticated-image";
import { inspectAudioReferenceFile } from "@/lib/audio-reference-file";
import { comparisonRetryTurn, reusedImageSettings, reusedVideoSettings } from "./studio-reuse";
import { ReusedWorkbenchSettings, imageWorkbenchSettings, videoWorkbenchSettings, workbenchPreferenceSignature, WorkbenchPreferenceSaver } from "@/lib/workbench-preferences";
import type { ImageWorkbenchSettings, VideoWorkbenchSettings } from "@/lib/api";
import { dispatchImageGenerationPreferencesChanged } from "@/lib/image-generation-preferences-events";
import { imageSourceToFile } from "@/lib/image-source-file";
import { resolveConfiguredModel } from "@/lib/model-config-selection";
import { conversationComposerMode, startStudioAgent, studioAgentTurnResult, waitStudioAgent, type StudioAgentResult } from "@/lib/studio-agent";
import { usesNativeGeminiImageConversation } from "@/lib/gemini-image-conversation";
import { stopAgentExecution } from "@/lib/agent-executions";
import {
  imageConversationReferenceLimitMessage,
  isImageConversationAssetURL,
} from "@/lib/image-conversation-assets";
import {
  imageWorkbenchTaskDispatches,
  normalizedImagePartialImages,
  normalizedImageWorkbenchCount,
} from "@/lib/image-api-contract";
import { resolveImageURL } from "@/services/image-storage";
import { getManagedImageUrlFromPath } from "@/lib/image-path";
import { isPublicHTTPSReferenceURL, isPublicReferenceURL } from "@/lib/public-reference-url";
import { type RelayTokenKind } from "@/lib/relay-token-selection";
import { useRelayTokenPreferences } from "@/lib/use-relay-token-preferences";
import { getCachedAuthSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { useStableCallback } from "@/lib/use-stable-callback";
import { PageLoading } from "@/components/page-loading";
import { useAuthGuard } from "@/lib/use-auth-guard";
import { DEFAULT_CREATION_WORKBENCH_PREFERENCES, useImageGenerationPreferences } from "@/lib/use-image-generation-preferences";
import { persistCreationTaskOutputs, type CreationTaskOutputPersistenceFailure } from "@/services/generation-result-storage";
import { normalizeVideoRequest, videoReferenceCombinationError, videoWorkbenchReferenceLimitError } from "@/lib/video-request-normalizer";
import { audioReferenceMetadataError, type AudioReferenceFileMetadata } from "@/lib/video-reference-validation";
import {
  imageTurnReferenceValidationError,
  imageTurnUsesReferenceImages as usesReferenceImages,
} from "@/lib/image-turn-validation";
import { AUTH_SESSION_CHANGE_EVENT, canAccessPath, type StoredAuthSession } from "@/lib/auth-session";
import {
  activeStudioConversation,
  storeActiveStudioConversation,
  clearImageConversations,
  deleteImageConversation,
  discardFailedImageConversationSave,
  getEffectiveImageTurnStatus,
  getImageConversationStats,
  getImageTurnLoadingCounts,
  getImageConversation,
  isImageConversationHistorySummaryOnly,
  IMAGE_ACTIVE_CONVERSATION_REQUEST_EVENT,
  IMAGE_CONVERSATIONS_CHANGED_EVENT,
  listImageConversationPage,
  loadImageConversationHistoryWindow,
  mergeImageConversationItems,
  saveImageConversation,
  flushImageConversationSaves,
  type ImageConversation,
  type ImageConversationMode,
  type ImageTurn,
  type StoredImageSizeSelection,
  type StoredImage,
  type StoredReferenceImage,
} from "@/store/image-conversations";
import {
  clearImageTurnProgress,
  getImageTurnProgressSnapshot,
  imageTurnStartedAtTimestamp,
  imageTurnProgressKey,
  setImageTurnProgress,
  subscribeImageTurnProgress,
  type ImageTurnProgress,
} from "@/store/image-turn-progress";

type CreationRelayTokenKind = Extract<RelayTokenKind, "image" | "video">;

const DEFAULT_IMAGE_OUTPUT_FORMAT: ImageOutputFormat = "png";
const IMAGE_HISTORY_PAGE_SIZE = 24;
const CREATION_TASK_POLL_MAX_DURATION_MS = 8 * 60 * 1000;
const CREATION_TASK_POLL_MAX_ERROR_RETRIES = 8;
const CREATION_TASK_POLL_MAX_RETRY_DELAY_MS = 10_000;

type ComposerMode = "chat" | "image" | "video";

type VideoReferenceMode = "first-frame" | "reference";

function StudioModeTabsList({ label, className, children }: {
  label: string;
  className: string;
  children: [ReactElement, ReactElement];
}) {
  return (
    <TabsList
      aria-label={label}
      className={cn("relative grid grid-cols-2 grid-rows-1 group-data-horizontal/tabs:h-9 [&>button]:h-full [&>button]:transition-colors", className)}
      onPointerDownCapture={event => { event.currentTarget.dataset.pointer = ""; }}
      onKeyDownCapture={event => { delete event.currentTarget.dataset.pointer; }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) delete event.currentTarget.dataset.pointer;
      }}
    >
      <span
        aria-hidden="true"
        data-slot="tabs-indicator"
        className="pointer-events-none absolute inset-0 col-start-1 col-end-2 row-start-1 row-end-2 rounded-md border shadow-sm motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-in-out"
      />
      {children}
    </TabsList>
  );
}

function cleanReferenceURLs(values: string[]) {
  return values.map((value) => value.trim()).filter(Boolean);
}

function absoluteReferenceURL(value: string) {
  const normalized = value.trim();
  if (!normalized || normalized.startsWith("data:")) return normalized;
  try {
    return new URL(normalized, window.location.origin).toString();
  } catch {
    return normalized;
  }
}

type EditingTurnDraft = {
  conversationId: string;
  turnId: string;
  prompt: string;
  useSmartContext?: boolean;
  model: ImageModel;
  mode: ImageConversationMode;
  count: string;
  sizeMode: ImageSizeMode;
  aspectRatio: ImageAspectRatio;
  resolution: ImageResolution;
  customRatio: string;
  customWidth: string;
  customHeight: string;
  quality: "" | ImageQuality;
  outputFormat: ImageOutputFormat;
  outputCompression: string;
  stream: boolean;
  partialImages: string;
  imageOptions?: ImageGenerationOptions;
  tokenGroup: string;
  tokenName: string;
  visibility: ImageVisibility;
  referenceImages: StoredReferenceImage[];
};

type PublishImageTarget = {
  conversationId: string;
  turnId: string;
  imageId: string;
};

type PublishRecipeOptions = {
  sharePromptParameters: boolean;
  shareReferenceImages: boolean;
};

function normalizeRetryVideoTurnFields(turn: ImageTurn, model: string) {
  if (turn.videoDraftSourceTaskId) return { videoResolution: "1080p", videoSeconds: turn.videoSeconds, videoGenerateAudio: turn.videoGenerateAudio };
  const fields = videoTurnFieldsFromNormalizedRequest(normalizeVideoRequest({
    model,
    size: turn.size,
    seconds: turn.videoSeconds,
    parameters: turn.videoParameters,
    resolution: turn.videoResolution,
    generateAudio: turn.videoGenerateAudio,
    watermark: turn.videoWatermark,
    referenceMode: turn.videoReferenceMode,
    firstFrameURL: turn.videoFirstFrameURL,
    lastFrameURL: turn.videoLastFrameURL,
    referenceImageURLs: [
      ...(turn.videoReferenceImageURLs || []),
      ...turn.referenceImages.map((image) => image.dataUrl),
    ],
    referenceVideoURLs: turn.videoReferenceVideoURLs,
    referenceAudioURLs: turn.videoReferenceAudioURLs,
  }));
  const referenceImages = turn.referenceImages.filter((image) => fields.videoReferenceImageURLs.includes(image.dataUrl.trim()));
  return {
    ...fields,
    referenceImages,
    videoReferenceImageURLs: fields.videoReferenceImageURLs.filter((url) => !referenceImages.some((image) => image.dataUrl.trim() === url)),
  };
}



function buildConversationTitle(prompt: string) {
  const trimmed = prompt.trim();
  if (trimmed.length <= 12) {
    return trimmed;
  }
  return `${trimmed.slice(0, 12)}...`;
}

const conversationTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function formatConversationTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return conversationTimeFormatter.format(date);
}

function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}



async function dataUrlToFile(dataUrl: string, fileName: string, mimeType?: string) {
  return imageSourceToFile(dataUrl, fileName, mimeType, fetchAuthenticatedImageBlob);
}

function imageFileExtensionForOutputFormat(format?: ImageOutputFormat) {
  return format === "jpeg" ? "jpg" : format || "png";
}

async function fetchImageAsFile(url: string, fileName: string) {
  return dataUrlToFile(url, fileName);
}

async function uploadReferenceFiles(
  files: readonly File[],
  source: StoredReferenceImage["source"] = "upload",
): Promise<StoredReferenceImage[]> {
  const assets = await uploadImageConversationAssets(files);
  return assets.map((asset) => ({
    name: asset.name,
    type: asset.type,
    dataUrl: asset.dataUrl || asset.url,
    ...(asset.assetPath ? { assetPath: asset.assetPath } : {}),
    ...(asset.size === undefined ? {} : { size: asset.size }),
    ...(source ? { source } : {}),
  }));
}

async function uploadVideoMultimodalImages(files: readonly File[]): Promise<StoredReferenceImage[]> {
  const items = await Promise.all(files.map((file) => uploadVideoImageReference(file)));
  if (items.some((asset) => !asset.url || asset.url.trim().toLowerCase().startsWith("data:"))) {
    throw new Error("视频参考图上传接口未返回公网 URL，请检查站点公网地址配置后重试");
  }
  return items.map((asset) => ({
    name: asset.name || "video-reference.png",
    type: asset.content_type || "image/png",
    dataUrl: asset.url,
    source: "upload" as const,
    ...(asset.size === undefined ? {} : { size: asset.size }),
  }));
}

function buildReferenceFileName(url: string, index: number, fallbackPrefix: string) {
  const path = url.split(/[?#]/, 1)[0] || "";
  const rawName = path.split("/").filter(Boolean).pop() || "";
  let name = rawName;
  try {
    name = rawName ? decodeURIComponent(rawName) : "";
  } catch {
    name = rawName;
  }
  if (name) {
    return name.includes(".") ? name : `${name}.png`;
  }
  return `${fallbackPrefix}-${index + 1}.png`;
}

async function buildReferenceImagesFromUrls(
  urls: readonly string[],
  fallbackPrefix: string,
  assertCurrent: () => void,
  mode: ComposerMode = "image",
): Promise<StoredReferenceImage[]> {
  assertCurrent();
  const files = await Promise.all(
    urls.map((url, index) => fetchImageAsFile(url, buildReferenceFileName(url, index, fallbackPrefix))),
  );
  assertCurrent();
  return mode === "video" ? uploadVideoMultimodalImages(files) : uploadReferenceFiles(files);
}

async function buildReferenceImageFromStoredImage(image: StoredImage, fileName: string, assertCurrent: () => void, mode: ComposerMode) {
  assertCurrent();
  const mimeType = imageMimeTypeForOutputFormat(image.outputFormat);
  const source = image.b64_json
    ? `data:${mimeType};base64,${image.b64_json}`
    : image.path
      ? getManagedImageUrlFromPath(image.path)
      : image.storageKey ? await resolveImageURL(image.storageKey, image.url) : image.url;
  if (!source) {
    return null;
  }
  const file = await dataUrlToFile(source, fileName, mimeType);
  assertCurrent();
  const uploaded = mode === "video" ? await uploadVideoMultimodalImages([file]) : await uploadReferenceFiles([file], "conversation");
  return uploaded[0] || null;
}

async function ensureReferenceImageAsset(
  image: StoredReferenceImage,
  source: StoredReferenceImage["source"],
  assertCurrent: () => void,
) {
  assertCurrent();
  if (image.assetPath || isImageConversationAssetURL(image.dataUrl)) {
    return { ...image, source };
  }
  const file = await dataUrlToFile(image.dataUrl, image.name, image.type);
  assertCurrent();
  return (await uploadReferenceFiles([file], source))[0] || null;
}

function normalizeRequestedImageCount(value: string | number) {
  return normalizedImageWorkbenchCount(value);
}

function isInvalidCustomRatioSelection(sizeMode: ImageSizeMode, aspectRatio: ImageAspectRatio, customRatio: string) {
  return sizeMode === "ratio" && aspectRatio === CUSTOM_IMAGE_ASPECT_RATIO && !parseImageRatio(customRatio);
}

function effectiveImageSizeSelection(model: ImageModel, selection: ImageSizeSelection): ImageSizeSelection {
  if (!imageWorkbenchSupportsSize(model)) {
    return {
      ...selection,
      mode: "auto",
      aspectRatio: "",
      resolution: "auto",
    };
  }
  return selection;
}

function buildEffectiveImageSizeRequest(model: ImageModel, selection: ImageSizeSelection, snapToMultiple16?: boolean, quality: unknown = "auto") {
  const effectiveSelection = effectiveImageSizeSelection(model, selection);
  const requestedSize = buildImageSize(effectiveSelection, {
    model,
    preserveAspectRatio: true,
    snapToMultiple16: snapToMultiple16 ?? true,
  });
  return {
    selection: effectiveSelection,
    size: requestedSize,
    upstreamSize: requestedSize.includes(":") && supportsNativeImageRatio(model) ? requestedSize : resolveReferenceImageRequestSize(quality, requestedSize),
  };
}

function parseRequestedImageSizeDimensions(size: string) {
  const match = size.match(/^(\d+)x(\d+)$/);
  return match ? { width: match[1], height: match[2] } : null;
}

function applyNormalizedCustomImageSize(selection: ImageSizeSelection, normalizedSize: string): ImageSizeSelection {
  if (selection.mode !== "custom") {
    return selection;
  }
  const dimensions = parseRequestedImageSizeDimensions(normalizedSize);
  if (!dimensions) {
    return selection;
  }
  return {
    ...selection,
    customWidth: dimensions.width,
    customHeight: dimensions.height,
  };
}

function customImageSizeChanged(selection: ImageSizeSelection, normalizedSize: string) {
  if (selection.mode !== "custom") {
    return false;
  }
  const dimensions = parseRequestedImageSizeDimensions(normalizedSize);
  return Boolean(
    dimensions &&
      (String(Number(selection.customWidth)) !== dimensions.width ||
        String(Number(selection.customHeight)) !== dimensions.height),
  );
}

function imageOutputFormatForModel(model: ImageModel, format: ImageOutputFormat) {
  return supportsImageOutputControls(model) ? format : undefined;
}

function imageOutputCompressionForModel(model: ImageModel, format: ImageOutputFormat, value: unknown) {
  if (!supportsImageOutputControls(model)) {
    return undefined;
  }
  return imageOutputCompressionForFormat(format, value);
}

function normalizeOutputCompressionValue(value: unknown): number | undefined {
  if (value === undefined || value === null || String(value).trim() === "") {
    return undefined;
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return undefined;
  }
  return Math.min(100, Math.round(numeric));
}

function imageOutputCompressionForFormat(format: ImageOutputFormat, value: unknown) {
  if (!supportsImageOutputCompression(format)) {
    return undefined;
  }
  return normalizeOutputCompressionValue(value);
}

function imageQualityForRequest(value: "" | ImageQuality): ImageRequestQuality {
  return isImageQuality(value) ? value : "auto";
}

function imageTaskProgressMessage(turn: ImageTurn) {
  const video = turn.mode === "video";
  if (turn.status === "queued") {
    return {
      message: "等待任务开始",
      detail: `${video ? "视频" : "图片"}任务已入队，等待开始处理`,
    };
  }

  if (video) {
    return {
      message: "正在生成视频",
      detail: "后端正在轮询视频任务状态",
    };
  }

  const isHighResolution =
    supportsStructuredImageParameters(turn.model) && isHighResolutionImageSize(turn.size, turn.sizeSelection);
  if (isHighResolution) {
    return {
      message: "大尺寸生成中",
      detail: `${getImageSizeRequirementLabel(turn.size, turn.sizeSelection)}目标已记录，正在等待生成结果`,
    };
  }
  return {
    message: "正在生成图片",
    detail: "后端正在轮询任务状态",
  };
}

function imageTaskLoadingDetail(turn: ImageTurn, fallbackDetail: string) {
  const counts = getImageTurnLoadingCounts(turn);
  if (counts.running > 0) {
    return `${fallbackDetail}；还有 ${counts.running} 张图片处理中`;
  }
  if (counts.queued > 0) {
    return `${fallbackDetail}；还有 ${counts.queued} 张图片排队中`;
  }
  return `${turn.mode === "video" ? "视频" : "图片"}结果已返回，正在确认任务状态`;
}

function isActiveCreationTask(task: CreationTask) {
  return task.status === "queued" || task.status === "running";
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function pickFallbackConversationId(conversations: ImageConversation[]) {
  const activeConversation = conversations.find((conversation) => {
    const stats = getImageConversationStats(conversation);
    return stats.queued > 0 || stats.running > 0;
  });
  return activeConversation?.id ?? conversations[0]?.id ?? null;
}

function serializeImageSizeSelection(selection: ImageSizeSelection): StoredImageSizeSelection {
  return {
    mode: selection.mode,
    aspectRatio: selection.aspectRatio,
    resolution: selection.resolution,
    customRatio: selection.customRatio,
    customWidth: selection.customWidth,
    customHeight: selection.customHeight,
  };
}

function restoreImageSizeSelection(stored: StoredImageSizeSelection | undefined, fallbackSize: string): ImageSizeSelection {
  const fallbackSelection = getImageSizeSelectionFromSize(fallbackSize);
  if (!stored) {
    return fallbackSelection;
  }
  return {
    mode: isImageSizeMode(stored.mode) ? stored.mode : fallbackSelection.mode,
    aspectRatio: isImageAspectRatio(stored.aspectRatio) ? stored.aspectRatio : fallbackSelection.aspectRatio,
    resolution: isImageResolution(stored.resolution) ? stored.resolution : fallbackSelection.resolution,
    customRatio: stored.customRatio || fallbackSelection.customRatio,
    customWidth: stored.customWidth || fallbackSelection.customWidth,
    customHeight: stored.customHeight || fallbackSelection.customHeight,
  };
}

function comparisonImageTarget(turn: ImageTurn, model: string, tokenName: string | undefined, snap: boolean): StudioImageTarget {
  const selection = restoreImageSizeSelection(turn.sizeSelection, turn.size);
  const ratio = selection.aspectRatio === CUSTOM_IMAGE_ASPECT_RATIO ? selection.customRatio : selection.aspectRatio;
  const confirmSize = (selection.mode === "custom" && !supportsImageExactDimensions(model)) ||
    (selection.mode === "ratio" && Boolean(ratio) && supportsNativeImageRatio(model) && !supportsImageAspectRatio(model, ratio));
  if (confirmSize) {
    if (!turn.studioAgent) throw new Error(`${model} 不支持所选尺寸，请选择共同支持的画幅或使用智能生成确认替代方案`);
    selection.mode = "auto";
    selection.aspectRatio = "";
    selection.resolution = "auto";
  }
  if (!supportsImageResolution(model, selection.resolution)) selection.resolution = "auto";
  const quality = turn.quality && supportsImageQualityValue(model, turn.quality) ? turn.quality : undefined;
  const request = buildEffectiveImageSizeRequest(model, selection, snap, quality);
  const outputFormat = imageOutputFormatForModel(model, turn.outputFormat || DEFAULT_IMAGE_OUTPUT_FORMAT);
  const stream = Boolean(turn.stream && supportsImageStreaming(model) && imageOutputSupportsStreaming(outputFormat));
  return {
    model, tokenName, confirmSize: confirmSize || undefined, size: request.size, sizeSelection: serializeImageSizeSelection(request.selection), quality,
    outputFormat, outputCompression: outputFormat ? imageOutputCompressionForModel(model, outputFormat, turn.outputCompression) : undefined,
    imageOptions: imageGenerationRequestOptions(model, outputFormat, turn.imageOptions, turn.referenceImages.length > 0),
    stream, partialImages: stream ? turn.partialImages : 0,
  };
}

function formatCreationTaskError(error: unknown, fallback = "生成图片失败") {
  return error instanceof Error ? error.message : String(error || fallback);
}

function getComposerConversationMode(composerMode: ComposerMode, referenceImages: StoredReferenceImage[]): ImageConversationMode {
  if (composerMode === "video") {
    return "video";
  }
  if (referenceImages.length === 0) {
    return "generate";
  }
  return referenceImages.some((image) => image.source === "conversation") ? "edit" : "image";
}

function ImagePageContent({ session }: { session: StoredAuthSession }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [renamingConversation, setRenamingConversation] = useState<{ id: string } | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState("");
  const pageActiveRef = useRef(true);
  const pageSessionEpochRef = useRef(0);
  const activeConversationQueueIdsRef = useRef(new Set<string>());
  const contextControllersRef = useRef(new Map<string, AbortController>());
  const isSubmitDispatchingRef = useRef(false);
  const retryingImageIdsRef = useRef(new Set<string>());
  const queueingTurnIdsRef = useRef(new Set<string>());
  const cancelledTurnIdsRef = useRef(new Set<string>());
  const deletedConversationIdsRef = useRef(new Set<string>());
  const taskSnapshotsRef = useRef(new Map<string, CreationTask>());
  const conversationsRef = useRef<ImageConversation[]>([]);
  const fullConversationSnapshotsRef = useRef(new Map<string, ImageConversation>());
  const conversationMutationChainsRef = useRef(new Map<string, Promise<void>>());
  const conversationRevisionReservationsRef = useRef(new Map<string, number>());
  const conversationMutationRevisionRef = useRef(0);
  const conversationDestructiveEpochRef = useRef(0);
  const conversationRefreshRequestRef = useRef(0);
  const conversationHistoryReadyRef = useRef(false);
  const conversationPendingWritesRef = useRef(0);
  const conversationRefreshNeededRef = useRef(false);
  const conversationHistoryNextCursorRef = useRef<string | null>(null);
  const conversationHistoryGenerationRef = useRef<string | null>(null);
  const conversationHistoryHasMoreRef = useRef(false);
  const conversationHistoryLoadMoreRef = useRef(false);
  const historySyncErrorShownAtRef = useRef(0);
  const referenceImagesRef = useRef<StoredReferenceImage[]>([]);
  const referenceUploadEpochRef = useRef(0);
  const referenceUploadPendingCountRef = useRef(0);
  const videoFrameUploadsRef = useRef(new Map<symbol, "first" | "last">());
  const videoReferenceUploadPendingCountRef = useRef(0);
  const audioReferenceUploadPendingCountRef = useRef(0);
  const audioReferenceMetadataRef = useRef(new Map<string, AudioReferenceFileMetadata>());
  const pendingAudioReferenceDurationMsRef = useRef(0);
  const editReferenceUploadPendingCountRef = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editFileInputRef = useRef<HTMLInputElement>(null);
  const promptApplyRequestIdRef = useRef(0);
  const creationTaskRequestOptions = useMemo<CreationTaskRequestOptions>(() => ({
    redirectOnUnauthorized: false,
  }), []);

  const [maskEdit, setMaskEdit] = useState<{ conversationId: string; turnId: string; sourceURL: string; model: string } | null>(null);
  const [maskEditBusy, setMaskEditBusy] = useState(false);
  const maskOperationRef = useRef(false);
  const [imagePrompt, setImagePrompt] = useState("");
  const [composerMode, setComposerMode] = useState<ComposerMode>("image");
  const [additionalModels, setAdditionalModels] = useState<string[]>([]);
  const [imageModel, setImageModel] = useState<ImageModel>(DEFAULT_IMAGE_MODEL);
  const [imageModelConfigReady, setImageModelConfigReady] = useState(false);
  const [imageModelConfigError, setImageModelConfigError] = useState("");
  const [imageModelConfigReloadKey, setImageModelConfigReloadKey] = useState(0);
  const [imageCount, setImageCount] = useState(String(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_count));
  const [imageSizeMode, setImageSizeMode] = useState<ImageSizeMode>(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_size_mode);
  const [imageAspectRatio, setImageAspectRatio] = useState<ImageAspectRatio>(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_aspect_ratio as ImageAspectRatio);
  const [imageResolution, setImageResolution] = useState<ImageResolution>(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_resolution as ImageResolution);
  const [imageCustomRatio, setImageCustomRatio] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_custom_ratio);
  const [imageCustomWidth, setImageCustomWidth] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_custom_width);
  const [imageCustomHeight, setImageCustomHeight] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_custom_height);
  const [imageSnapToMultiple16, setImageSnapToMultiple16] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_snap_to_multiple_16);
  const [imageQuality, setImageQuality] = useState<"" | ImageQuality>(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_quality);
  const [imageOptions, setImageOptions] = useState<ImageGenerationOptions>({});
  const [imageOutputFormat, setImageOutputFormat] = useState<ImageOutputFormat>(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_output_format);
  const [imageOutputCompression, setImageOutputCompression] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_output_compression);
  const {
    preferences: imageGenerationPreferences,
    isReady: imageGenerationPreferencesReady,
    loadedSessionKey: imageGenerationPreferencesSessionKey,
  } = useImageGenerationPreferences(session.key);
  const modelConfigPreferencesRef = useRef(imageGenerationPreferences);
  modelConfigPreferencesRef.current = imageGenerationPreferences;
  const imageStreamEnabled = imageGenerationPreferences.stream;
  const imagePartialImages = imageGenerationPreferences.partial_images;
  const imageResponseFormatB64JSON = imageGenerationPreferences.response_format_b64_json;
  const imageCodexCLICompatibility = imageGenerationPreferences.codex_cli_compatibility;
  const currentSessionKeyRef = useRef(session.key);
  currentSessionKeyRef.current = session.key;
  const imageAPIMode = imageGenerationPreferences.api_mode;
  const [videoModel, setVideoModel] = useState("");
  const navigate = useNavigate();
  const [smartContextEnabled, setSmartContextEnabled] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.smart_context_enabled);
  const [defaultTextModel, setDefaultTextModel] = useState("");
  const [agentEfforts, setAgentEfforts] = useState<ModelReasoningEfforts>({});
  const [configuredTextModels, setConfiguredTextModels] = useState<string[]>([]);
  const [selectedContextModel, setSelectedContextModel] = useState("");
  const [videoModelOptions, setVideoModelOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [videoSize, setVideoSize] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.video_size);
  const [videoParameters, setVideoParameters] = useState<import("@/lib/video-model-contracts").VideoParameterValues>({});
  const [videoSeconds, setVideoSeconds] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.video_seconds);
  const [videoDraft, setVideoDraft] = useState(false);
  const [videoResolution, setVideoResolution] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.video_resolution);
  const [videoGenerateAudio, setVideoGenerateAudio] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.video_generate_audio);
  const [videoWatermark, setVideoWatermark] = useState(DEFAULT_CREATION_WORKBENCH_PREFERENCES.video_watermark);
  const [workbenchPreferencesReady, setWorkbenchPreferencesReady] = useState(false);
  const initializedWorkbenchSessionRef = useRef("");
  const currentWorkbenchSignatureRef = useRef("");
  const workbenchBaselinePendingRef = useRef(true);
  const reusedImageRef = useRef<ReusedWorkbenchSettings<ImageWorkbenchSettings> | null>(null);
  const reusedVideoRef = useRef<ReusedWorkbenchSettings<VideoWorkbenchSettings> | null>(null);
  const imageModelSettingsRef = useRef<Record<string, ImageWorkbenchSettings>>({});
  const videoModelSettingsRef = useRef<Record<string, VideoWorkbenchSettings>>({});
  const workbenchSaverRef = useRef<WorkbenchPreferenceSaver | null>(null);
  const [videoTaskCount, setVideoTaskCount] = useState(1);
  const [videoFirstFrameURL, setVideoFirstFrameURL] = useState("");
  const [videoLastFrameURL, setVideoLastFrameURL] = useState("");
  const [videoFrameUploading, setVideoFrameUploading] = useState<"first" | "last" | null>(null);
  const [videoReferenceImageURLs, setVideoReferenceImageURLs] = useState<string[]>([]);
  const [videoReferenceVideoURLs, setVideoReferenceVideoURLs] = useState<string[]>([]);
  const [videoReferenceAudioURLs, setVideoReferenceAudioURLs] = useState<string[]>([]);
  const videoReferenceAudioURLsRef = useRef<string[]>([]);
  const [videoReferenceUploading, setVideoReferenceUploading] = useState(false);
  const [audioReferenceUploading, setAudioReferenceUploading] = useState(false);
  const resetReferenceUploads = useCallback(() => {
    referenceUploadEpochRef.current += 1;
    referenceUploadPendingCountRef.current = 0;
    videoFrameUploadsRef.current.clear();
    videoReferenceUploadPendingCountRef.current = 0;
    audioReferenceUploadPendingCountRef.current = 0;
    pendingAudioReferenceDurationMsRef.current = 0;
    setVideoFrameUploading(null);
    setVideoReferenceUploading(false);
    setAudioReferenceUploading(false);
  }, []);
  const assertPageSessionCurrent = useCallback(() => {
    if (!pageActiveRef.current || getCachedAuthSession()?.key !== session.key) {
      throw new DOMException("The creator session has changed", "AbortError");
    }
  }, [session.key]);
  const handleVideoFrameFileChange = useCallback(async (slot: "first" | "last", file: File) => {
    const uploadEpoch = referenceUploadEpochRef.current;
    const isCurrent = () => pageActiveRef.current && uploadEpoch === referenceUploadEpochRef.current;
    const mime = file.type.toLowerCase().split(";", 1)[0];
    if (!(mime === "image/png" || mime === "image/jpeg" || mime === "image/webp" || /\.(png|jpe?g|webp)$/i.test(file.name))) {
      toast.error("首尾帧仅支持 PNG、JPEG 或 WebP 图片");
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      toast.error("首尾帧图片不能超过 30 MiB");
      return;
    }
    const uploadId = Symbol();
    videoFrameUploadsRef.current.set(uploadId, slot);
    setVideoFrameUploading(slot);
    try {
      const uploaded = await uploadVideoImageReference(file);
      if (!isCurrent()) return;
      if (videoModelRequiresHTTPSReferences(videoModel) && !isPublicHTTPSReferenceURL(uploaded.url)) {
        throw new Error("该 MiniMax 模型的参考资产必须是公网 HTTPS 链接，请将 IMAGE_BASE_URL 配置为 https://... 后重新上传");
      }
      if (slot === "first") setVideoFirstFrameURL(uploaded.url);
      else setVideoLastFrameURL(uploaded.url);
      toast.success(slot === "first" ? "首帧已上传" : "尾帧已上传");
    } catch (error) {
      if (!isCurrent()) return;
      toast.error(error instanceof Error ? error.message : "首尾帧上传失败");
    } finally {
      if (isCurrent()) {
        videoFrameUploadsRef.current.delete(uploadId);
        setVideoFrameUploading(videoFrameUploadsRef.current.values().next().value ?? null);
      }
    }
  }, [videoModel]);
  const handleVideoReferenceFileChange = useCallback(async (source: File | StoredImage) => {
    const limitError = videoWorkbenchReferenceLimitError(
      videoModel,
      referenceImagesRef.current.length + referenceUploadPendingCountRef.current + videoReferenceImageURLs.length,
      videoReferenceVideoURLs.length + videoReferenceUploadPendingCountRef.current + 1,
      videoReferenceAudioURLsRef.current.length + audioReferenceUploadPendingCountRef.current,
    );
    if (limitError) {
      toast.error(limitError);
      return;
    }
    const uploadEpoch = referenceUploadEpochRef.current;
    const isCurrent = () => pageActiveRef.current && uploadEpoch === referenceUploadEpochRef.current;
    videoReferenceUploadPendingCountRef.current += 1;
    setVideoReferenceUploading(true);
    try {
      let file: File | undefined;
      let url = "";
      if ("id" in source) {
        if (source.bytes && source.bytes > 50 * 1024 * 1024) throw new Error("参考视频不能超过 50 MiB");
        const src = await resolveMediaURL(source.storageKey, source.videoUrl || source.url);
        if (!isCurrent()) return;
        if (!src) throw new Error("未找到可用的成品视频");
        if (isPublicReferenceURL(src)) {
          url = src;
        } else {
          const response = await fetch(src);
          if (!response.ok) throw new Error("读取成品视频失败");
          if (Number(response.headers.get("content-length")) > 50 * 1024 * 1024) throw new Error("参考视频不能超过 50 MiB");
          const blob = await response.blob();
          if (!isCurrent()) return;
          const type = source.mimeType || blob.type;
          if (type && !["video/quicktime", "video/mp4", "application/octet-stream"].includes(type)) {
            throw new Error("参考视频仅支持 MP4 或 MOV 格式");
          }
          file = new File([blob], type === "video/quicktime" ? "reference.mov" : "reference.mp4", { type });
        }
      } else {
        file = source;
      }
      if (file) {
        const mime = file.type.toLowerCase().split(";", 1)[0];
        if (!(mime === "video/mp4" || mime === "video/quicktime" || /\.(mp4|mov)$/i.test(file.name))) {
          throw new Error("参考视频仅支持 MP4 或 MOV 格式");
        }
        if (file.size > 50 * 1024 * 1024) throw new Error("参考视频不能超过 50 MiB");
        url = (await uploadVideoReference(file)).url;
        if (!isCurrent()) return;
      }
      if (videoModelRequiresHTTPSReferences(videoModel) && !isPublicHTTPSReferenceURL(url)) {
        throw new Error("该 MiniMax 模型的参考资产必须是公网 HTTPS 链接，请将 IMAGE_BASE_URL 配置为 https://... 后重新上传");
      }
      setVideoReferenceVideoURLs(current => [...current, url]);
      if ("id" in source) textareaRef.current?.focus();
      toast.success("id" in source ? "已加入参考视频" : "参考视频已上传");
    } catch (error) {
      if (!isCurrent()) return;
      toast.error(error instanceof Error ? error.message : "参考视频上传失败");
    } finally {
      if (isCurrent()) {
        videoReferenceUploadPendingCountRef.current -= 1;
        setVideoReferenceUploading(videoReferenceUploadPendingCountRef.current > 0);
      }
    }
  }, [videoModel, videoReferenceImageURLs, videoReferenceVideoURLs]);
  const handleAudioReferenceFileChange = useCallback(async (file: File) => {
    const uploadEpoch = referenceUploadEpochRef.current;
    const isCurrent = () => pageActiveRef.current && uploadEpoch === referenceUploadEpochRef.current;
    const mime = file.type.toLowerCase().split(";", 1)[0];
    if (!(mime === "audio/mpeg" || mime === "audio/wav" || /\.(mp3|wav)$/i.test(file.name))) { toast.error("参考音频仅支持 MP3 或 WAV 格式"); return; }
    if (file.size > 15 * 1024 * 1024) { toast.error("参考音频不能超过 15 MiB"); return; }
    audioReferenceUploadPendingCountRef.current += 1;
    setAudioReferenceUploading(true);
    let reservedDurationMs = 0;
    try {
      const inspectedMetadata = await inspectAudioReferenceFile(file);
      if (!isCurrent()) return;
      const storedDurationMs = videoReferenceAudioURLsRef.current.reduce((total, url) => total + (audioReferenceMetadataRef.current.get(url)?.durationMs || 0), 0);
      const metadataError = audioReferenceMetadataError(inspectedMetadata, storedDurationMs + pendingAudioReferenceDurationMsRef.current);
      if (metadataError) {
        toast.error(metadataError);
        return;
      }
      reservedDurationMs = inspectedMetadata.durationMs;
      pendingAudioReferenceDurationMsRef.current += reservedDurationMs;
      const uploaded = await uploadAudioReference(file);
      if (!isCurrent()) return;
      if (videoModelRequiresHTTPSReferences(videoModel) && !isPublicHTTPSReferenceURL(uploaded.url)) {
        throw new Error("该 MiniMax 模型的参考资产必须是公网 HTTPS 链接，请将 IMAGE_BASE_URL 配置为 https://... 后重新上传");
      }
      audioReferenceMetadataRef.current.set(uploaded.url, inspectedMetadata);
      const nextURLs = [...videoReferenceAudioURLsRef.current, uploaded.url].slice(0, 3);
      videoReferenceAudioURLsRef.current = nextURLs;
      setVideoReferenceAudioURLs(nextURLs);
      toast.success("参考音频已上传");
    } catch (error) { if (!isCurrent()) return; toast.error(error instanceof Error ? error.message : "参考音频上传失败"); }
    finally {
      if (isCurrent()) {
        pendingAudioReferenceDurationMsRef.current = Math.max(0, pendingAudioReferenceDurationMsRef.current - reservedDurationMs);
        audioReferenceUploadPendingCountRef.current -= 1;
        setAudioReferenceUploading(audioReferenceUploadPendingCountRef.current > 0);
      }
    }
  }, [videoModel]);
  const handleVideoModelChange = useStableCallback((model: string) => {
    // Keep the previous model's async upload from racing with the new model.
    // References stay in the draft; each model restores its own settings.
    resetReferenceUploads();
    applyVideoWorkbenchSettings(videoModelSettingsRef.current[model] || defaultVideoWorkbenchSettings(model));
    setVideoModel(model);
  });
  const { refreshTokenModels, routeForModel, nextTokenNameForModel } = useRelayTokenPreferences();
  const contextTextModels = useMemo(() => {
    const supported = configuredTextModels.filter(model => routeForModel("text", model).status === "ready");
    // Keep the configured models for route diagnostics while no text key is ready.
    return supported.length ? supported : configuredTextModels;
  }, [configuredTextModels, routeForModel]);
  const contextTextModel = resolveConfiguredModel(contextTextModels, selectedContextModel, imageGenerationPreferences.default_text_model, defaultTextModel);
  const [reasoning, setReasoning] = useState<StudioWorkbench["reasoning"]>({});
  const [modelChanges, setModelChanges] = useState<StudioWorkbench["modelChanges"]>();
  const [workbenchOwner, setWorkbenchOwner] = useState<string | null>(null);
  const modelDraft = useModelChangeDraft(JSON.stringify([session.key, workbenchOwner]));
  const turnModelDrafts = useRef(new Map<string, ModelChangeDraft>());
  const currentWorkbench = useRef<StudioWorkbench | undefined>(undefined);
  const levels = modelEffortLevels(agentEfforts, contextTextModel);
  const agentChoice = {
    levels,
    value: selectedReasoningEffort(levels, Object.hasOwn(reasoning, contextTextModel) ? reasoning[contextTextModel] : undefined, imageGenerationPreferences.default_text_reasoning_effort),
    onChange: (value: ReasoningEffort) => setReasoning(current => ({ ...current, [contextTextModel]: value })),
  };
  const [relayTokenDialogKind, setRelayTokenDialogKind] = useState<RelayTokenKind | null>(null);
  const [relayImageModelOptions, setRelayImageModelOptions] = useState<ImageModelOption[]>(() =>
    [...IMAGE_CREATION_MODEL_OPTIONS],
  );
  const [defaultImageVisibility, setDefaultImageVisibility] = useState<ImageVisibility>("private");
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [marketTarget, setMarketTarget] = useState<"prompt" | "first" | "last" | "reference" | null>(null);
  const [referenceImages, setReferenceImages] = useState<StoredReferenceImage[]>([]);
  const [conversations, setConversations] = useState<ImageConversation[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const composerSubmissionState = {
    selectedConversationId, composerMode, imagePrompt, imageModel, additionalModels, videoModel, referenceImages,
    imageCount, imageOutputFormat, imageOutputCompression, defaultImageVisibility, imageCustomWidth, imageCustomHeight,
    videoFirstFrameURL, videoLastFrameURL, videoReferenceImageURLs, videoReferenceVideoURLs, videoReferenceAudioURLs,
  };
  const composerSubmissionStateRef = useRef(composerSubmissionState);
  useLayoutEffect(() => {
    composerSubmissionStateRef.current = composerSubmissionState;
  });
  const pendingLibraryPrompt = useRef<PromptApplication | null>(null);
  useEffect(() => {
    pendingLibraryPrompt.current ??= consumePromptForWorkbench(session.key);
  }, [session.key]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [historyLoadAttempt, setHistoryLoadAttempt] = useState(0);
  const retryHistory = useCallback(() => setHistoryLoadAttempt((attempt) => attempt + 1), []);
  const sidebar = useStudioSidebar(session.key, conversations, selectedConversationId, !isLoadingHistory);
  const [conversationDetailId, setConversationDetailId] = useState<string | null>(null);
  const [conversationDetailError, setConversationDetailError] = useState("");
  const [conversationDetailRetryVersion, setConversationDetailRetryVersion] = useState(0);
  const retryConversationDetail = useCallback(() => setConversationDetailRetryVersion((version) => version + 1), []);
  const [isSubmitDispatching, setIsSubmitDispatching] = useState(false);
  const [isLoadingMoreHistory, setIsLoadingMoreHistory] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [lightboxImages, setLightboxImages] = useState<ImageLightboxItem[]>([]);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [deleteConfirm, setDeleteConfirm] = useState<{ type: "one"; id: string } | { type: "all" } | null>(null);
  const [editingTurnDraft, setEditingTurnDraft] = useState<EditingTurnDraft | null>(null);
  const [editReferenceUploadPendingCount, setEditReferenceUploadPendingCount] = useState(0);
  const progressByTurnKey = useSyncExternalStore(
    subscribeImageTurnProgress,
    () => getImageTurnProgressSnapshot(selectedConversationId),
    () => getImageTurnProgressSnapshot(selectedConversationId),
  );
  const [visibilityMutatingImageKey, setVisibilityMutatingImageKey] = useState("");
  const [publishImageTarget, setPublishImageTarget] = useState<PublishImageTarget | null>(null);
  const [publishRecipeOptions, setPublishRecipeOptions] = useState<PublishRecipeOptions>({
    sharePromptParameters: false,
    shareReferenceImages: false,
  });

  const replaceReferenceImages = useCallback((items: StoredReferenceImage[]) => {
    resetReferenceUploads();
    referenceImagesRef.current = items;
    setReferenceImages(items);
  }, [resetReferenceUploads]);

  useEffect(() => {
    pageActiveRef.current = true;
    const activeQueueIds = activeConversationQueueIdsRef.current;
    const sessionKey = session.key;
    const deactivatePage = () => {
      pageSessionEpochRef.current += 1;
      pageActiveRef.current = false;
      for (const controller of contextControllersRef.current.values()) controller.abort();
      contextControllersRef.current.clear();
      promptApplyRequestIdRef.current += 1;
      resetReferenceUploads();
      activeQueueIds.clear();
      conversationRevisionReservationsRef.current.clear();
      conversationMutationRevisionRef.current += 1;
      conversationDestructiveEpochRef.current += 1;
      conversationRefreshRequestRef.current += 1;
      conversationHistoryNextCursorRef.current = null;
      conversationHistoryGenerationRef.current = null;
      conversationHistoryHasMoreRef.current = false;
      conversationHistoryLoadMoreRef.current = false;
      taskSnapshotsRef.current.clear();
      setHasMoreHistory(false);
      setIsLoadingMoreHistory(false);
    };
    const handleAuthSessionChange = () => {
      if (getCachedAuthSession()?.key !== sessionKey) {
        deactivatePage();
      }
    };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, handleAuthSessionChange);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, handleAuthSessionChange);
      deactivatePage();
    };
  }, [resetReferenceUploads, session.key]);

  const imageSize = useMemo(
    () => {
      const request = buildEffectiveImageSizeRequest(imageModel, {
        mode: imageSizeMode,
        aspectRatio: imageAspectRatio,
        resolution: imageResolution,
        customRatio: imageCustomRatio,
        customWidth: imageCustomWidth,
        customHeight: imageCustomHeight,
      }, imageSnapToMultiple16, imageQuality);
      return request.size;
    },
    [imageAspectRatio, imageCustomHeight, imageCustomRatio, imageCustomWidth, imageModel, imageQuality, imageResolution, imageSizeMode, imageSnapToMultiple16],
  );
  const imageCreationModelOptions = useMemo(
    () => relayImageModelOptions,
    [relayImageModelOptions],
  );
  const defaultImageModel = imageCreationModelOptions[0]?.value ?? "";
  const composerModelOptions = imageCreationModelOptions;
  const editingTurnModelOptions = useMemo(() => {
    if (!editingTurnDraft) {
      return [];
    }
    return imageCreationModelOptions;
  }, [editingTurnDraft, imageCreationModelOptions]);
  const isConfiguredCreationModel = useCallback((mode: ImageTurn["mode"], model: string) => (
    mode === "video"
      ? videoModelOptions.some((option) => option.value === model)
      : imageCreationModelOptions.some((option) => option.value === model)
  ), [imageCreationModelOptions, videoModelOptions]);
  const editingDraftModelAvailable = Boolean(
    editingTurnDraft
    && imageCreationModelOptions.some((option) => option.value === editingTurnDraft.model),
  );
  const selectedConversation = useMemo(
    () => conversations.find((item) => item.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );
  const conversationViewportRef = useRef<HTMLDivElement>(null);
  const previousConversationIdRef = useRef(selectedConversationId);
  useLayoutEffect(() => {
    const previousId = previousConversationIdRef.current;
    previousConversationIdRef.current = selectedConversationId;
    const viewport = conversationViewportRef.current;
    if (previousId === selectedConversationId || !selectedConversationId || !viewport
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let animation: Animation | undefined;
    const startAnimation = () => {
      if (viewport.hasAttribute("data-pending-scroll")) return;
      observer.disconnect();
      animation = viewport.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 240,
        easing: "ease-out",
      });
    };
    const observer = new MutationObserver(startAnimation);
    observer.observe(viewport, { attributes: true, attributeFilter: ["data-pending-scroll"] });
    startAnimation();
    return () => {
      observer.disconnect();
      animation?.cancel();
    };
  }, [selectedConversationId]);
  const selectedConversationNeedsDetail = Boolean(
    selectedConversationId && (!selectedConversation || isImageConversationHistorySummaryOnly(selectedConversation)),
  );
  const selectedConversationHasActiveTurn = useMemo(
    () => Boolean(selectedConversation && imageConversationHasActiveTurn(selectedConversation)),
    [selectedConversation],
  );
  const editingResult = composerMode === "image" && referenceImages.some(image => image.source === "conversation");
  const displayedConversation = imageConversationDisplaySnapshot(
    selectedConversation,
    selectedConversationId ? fullConversationSnapshotsRef.current.get(selectedConversationId) ?? null : null,
  );
  useLayoutEffect(() => {
    if (selectedConversation && !isImageConversationHistorySummaryOnly(selectedConversation)) {
      fullConversationSnapshotsRef.current.set(selectedConversation.id, selectedConversation);
    }
  }, [selectedConversation]);
  const activeRelayTokenKind: CreationRelayTokenKind = composerMode === "video" ? "video" : "image";
  const activeModelRoute = routeForModel(activeRelayTokenKind, composerMode === "video" ? videoModel : imageModel);
  const submitDisabledReason = isSubmitDispatching
    ? "正在提交任务，请稍候"
    : historyError
      ? "请先重试读取创作历史"
    : isLoadingHistory
      ? "正在读取历史记录，请稍候"
      : selectedConversationNeedsDetail
        ? "正在读取会话详情"
        : selectedConversationHasActiveTurn && !editingResult
          ? "当前会话正在生成，请等待完成后再发送"
          : activeModelRoute.status === "loading"
            ? "正在读取所选 Key 的模型列表"
            : activeModelRoute.status === "model-list-error"
              ? "所选 Key 的模型列表读取失败，请重试连接"
              : activeModelRoute.status === "model-unavailable"
                ? "所选 Key 的模型列表中未找到当前模型，请刷新列表或切换模型、Key"
                : "";
  const relayTokenNameForKind = useCallback((kind: RelayTokenKind, model: string) => nextTokenNameForModel(kind, model), [nextTokenNameForModel]);
  const requireRelayToken = useCallback((kind: RelayTokenKind, model: string) => {
    const route = routeForModel(kind, model);
    if (route.status === "ready") return true;
    if (route.status === "loading") {
      toast.info("正在读取所选 Key 的模型列表，请稍候再试");
      return false;
    }
    if (route.status === "model-list-error") {
      refreshTokenModels();
      toast.error("已选择 Key，但模型列表读取失败，正在重新连接上游，请稍候再试");
      return false;
    }
    if (route.status === "model-unavailable") {
      refreshTokenModels();
      toast.info(`正在重新检查所选 Key 是否提供模型 ${model}，请稍候再试`);
      return false;
    }
    if (kind === "text") {
      toast.error("未配置文本 Key，请在个人中心配置，或切换到直接生成");
      return false;
    }
    setRelayTokenDialogKind(kind);
    return false;
  }, [refreshTokenModels, routeForModel]);
  const deleteConfirmTitle = deleteConfirm?.type === "all" ? "清空历史记录" : deleteConfirm?.type === "one" ? "删除记录" : "";
  const deleteConfirmDescription =
    deleteConfirm?.type === "all"
      ? "确认删除全部图片历史记录吗？删除后无法恢复。"
      : deleteConfirm?.type === "one"
        ? "确认删除这条图片记录吗？删除后无法恢复。"
        : "";
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    referenceImagesRef.current = referenceImages;
  }, [referenceImages]);

  useEffect(() => {
    let cancelled = false;
    let refreshInFlight: Promise<void> | null = null;

    const refreshConversations = () => {
      if (!pageActiveRef.current || !conversationHistoryReadyRef.current) {
        return Promise.resolve();
      }
      if (conversationPendingWritesRef.current > 0) {
        conversationRefreshNeededRef.current = true;
        return Promise.resolve();
      }
      if (refreshInFlight) {
        conversationRefreshNeededRef.current = true;
        return refreshInFlight;
      }
      const requestId = ++conversationRefreshRequestRef.current;
      const mutationRevision = conversationMutationRevisionRef.current;
      refreshInFlight = (async () => {
        try {
          const {
            firstPage,
            activePage,
            generation: windowGeneration,
          } = await loadImageConversationHistoryWindow(IMAGE_HISTORY_PAGE_SIZE);
          if (
            cancelled ||
            !pageActiveRef.current ||
            requestId !== conversationRefreshRequestRef.current ||
            mutationRevision !== conversationMutationRevisionRef.current ||
            conversationPendingWritesRef.current > 0
          ) {
            if (!cancelled) {
              conversationRefreshNeededRef.current = true;
            }
            return;
          }
          const incomingItems = mergeImageConversationItems(firstPage.items, activePage.items);
          const previousGeneration = conversationHistoryGenerationRef.current;
          const nextGeneration = maxImageConversationHistoryGeneration(
            previousGeneration,
            windowGeneration,
          );
          const generationChanged = imageConversationHistoryGenerationChanged(previousGeneration, nextGeneration);
          if (nextGeneration) {
            conversationHistoryGenerationRef.current = nextGeneration;
          }
          if (generationChanged) {
            conversationHistoryNextCursorRef.current = firstPage.nextCursor;
            conversationHistoryHasMoreRef.current = firstPage.hasMore;
            setHasMoreHistory(firstPage.hasMore);
          }
          const mergedItems = generationChanged
            ? incomingItems
            : mergeImageConversationItems(conversationsRef.current, incomingItems);
          conversationsRef.current = mergedItems;
          setConversations(mergedItems);
        } catch {
          // Background updates should not surface noisy toasts while the user is on another workflow.
        }
      })().finally(() => {
        refreshInFlight = null;
        if (
          !cancelled &&
          pageActiveRef.current &&
          conversationHistoryReadyRef.current &&
          conversationPendingWritesRef.current === 0 &&
          conversationRefreshNeededRef.current
        ) {
          conversationRefreshNeededRef.current = false;
          void refreshConversations();
        }
      });
      return refreshInFlight;
    };

    const handleConversationsChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; requiresRefresh?: boolean }>).detail;
      if (detail?.source === "server-write") {
        if (!detail.requiresRefresh) {
          return;
        }
        if (conversationPendingWritesRef.current > 0) {
          conversationRefreshNeededRef.current = true;
          return;
        }
      }
      void refreshConversations();
    };

    const handleWindowFocus = () => {
      void refreshConversations();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshConversations();
      }
    };

    window.addEventListener(IMAGE_CONVERSATIONS_CHANGED_EVENT, handleConversationsChanged);
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshConversations();
    }, 30_000);
    return () => {
      cancelled = true;
      conversationRefreshRequestRef.current += 1;
      window.removeEventListener(IMAGE_CONVERSATIONS_CHANGED_EVENT, handleConversationsChanged);
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearInterval(refreshTimer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadHistory = async () => {
      setIsLoadingHistory(true);
      setHistoryError("");
      let historyReadFailed = false;
      const mutationRevision = conversationMutationRevisionRef.current;
      const applyLoadedItems = (items: ImageConversation[]) => {
        conversationsRef.current = items;
        setConversations(items);
        if (pendingLibraryPrompt.current) return;
        const storedConversationId = activeStudioConversation(session.key);
        setSelectedConversationId((current) => {
          if (current && items.some((conversation) => conversation.id === current)) {
            return current;
          }
          return (
            (storedConversationId && items.some((conversation) => conversation.id === storedConversationId)
              ? storedConversationId
              : null) ?? pickFallbackConversationId(items)
          );
        });
      };
      const recoverLoadedItems = (items: ImageConversation[]) => {
        const recoveryMutationRevision = conversationMutationRevisionRef.current;
        const recoveryIsCurrent = () => !cancelled && pageActiveRef.current
          && getCachedAuthSession()?.key === session.key
          && recoveryMutationRevision === conversationMutationRevisionRef.current;
        void recoverConversationHistory(items, creationTaskRequestOptions, session.key)
          .then(async ({ items: recoveredItems, saves }) => {
            if (!recoveryIsCurrent()) {
              return;
            }
            if (!recoveredItems.some((conversation, index) => conversation !== items[index])) {
              return;
            }
            try {
              for (const conversation of saves) {
                if (!recoveryIsCurrent()) return;
                await saveImageConversation(conversation);
              }
            } catch (error) {
              if (!recoveryIsCurrent()) return;
              for (const conversation of saves) {
                discardFailedImageConversationSave(conversation.id, error);
              }
              if (!cancelled && pageActiveRef.current) {
                toast.error("历史任务恢复失败，未提交新的生成请求");
              }
              return;
            }
            if (!recoveryIsCurrent()) {
              return;
            }
            conversationMutationRevisionRef.current += 1;
            conversationsRef.current = recoveredItems;
            setConversations(recoveredItems);
          })
          .catch(() => undefined);
      };
      try {
        const storedConversationId = pendingLibraryPrompt.current ? null : activeStudioConversation(session.key);
        let storedSelectionDetailTransientFailure = false;

        const {
          firstPage,
          activePage,
          generation: windowGeneration,
        } = await loadImageConversationHistoryWindow(IMAGE_HISTORY_PAGE_SIZE);
        if (cancelled || !pageActiveRef.current) {
          return;
        }
        if (mutationRevision !== conversationMutationRevisionRef.current) {
          conversationRefreshNeededRef.current = true;
          return;
        }

        conversationHistoryNextCursorRef.current = firstPage.nextCursor;
        conversationHistoryHasMoreRef.current = firstPage.hasMore;
        conversationHistoryGenerationRef.current = windowGeneration;
        setHasMoreHistory(firstPage.hasMore);
        setIsLoadingMoreHistory(false);

        let items = mergeImageConversationItems(firstPage.items, activePage.items);
        if (storedConversationId && !items.some((conversation) => conversation.id === storedConversationId)) {
          try {
            const storedConversation = await getImageConversation(storedConversationId);
            if (storedConversation && !cancelled && pageActiveRef.current) {
              items = mergeImageConversationItems(items, [storedConversation]);
            }
          } catch (error) {
            const status = typeof error === "object" && error !== null && "status" in error
              ? Number((error as { status?: unknown }).status)
              : Number.NaN;
            storedSelectionDetailTransientFailure = !shouldFallbackToImageConversationHistoryDetail(status);
          }
        }
        if (cancelled || !pageActiveRef.current) {
          return;
        }
        applyLoadedItems(items);
        if (storedSelectionDetailTransientFailure && storedConversationId && !items.some((item) => item.id === storedConversationId)) {
          setSelectedConversationId(storedConversationId);
        }
        recoverLoadedItems(items);
      } catch (error) {
        if (cancelled || !pageActiveRef.current || getCachedAuthSession()?.key !== session.key) return;
        if (mutationRevision !== conversationMutationRevisionRef.current) {
          conversationRefreshNeededRef.current = true;
        } else {
          const message = error instanceof Error ? error.message : "读取会话记录失败";
          historyReadFailed = true;
          setHistoryError(message);
        }
      } finally {
        if (!cancelled && pageActiveRef.current) {
          conversationHistoryReadyRef.current = !historyReadFailed;
          setIsLoadingHistory(false);
          if (!historyReadFailed && conversationPendingWritesRef.current === 0 && conversationRefreshNeededRef.current) {
            conversationRefreshNeededRef.current = false;
            window.dispatchEvent(new Event(IMAGE_CONVERSATIONS_CHANGED_EVENT));
          }
        }
      }
    };

    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [creationTaskRequestOptions, historyLoadAttempt, session.key]);



  useEffect(() => {
    if (typeof window === "undefined" || isLoadingHistory || historyError) {
      return;
    }

    storeActiveStudioConversation(session.key, selectedConversationId);
  }, [historyError, isLoadingHistory, selectedConversationId, session.key]);

  useEffect(() => {
    const handleOpenConversation = (event: Event) => {
      const conversationId = (event as CustomEvent<{ conversationId?: string }>).detail?.conversationId;
      if (conversationId) {
        setSelectedConversationId(conversationId);
        if (!conversationsRef.current.some((conversation) => conversation.id === conversationId)) {
          void getImageConversation(conversationId)
            .then((conversation) => {
              if (!conversation || !pageActiveRef.current) {
                return;
              }
              const mergedItems = mergeImageConversationItems(conversationsRef.current, [conversation]);
              conversationsRef.current = mergedItems;
              setConversations(mergedItems);
            })
            .catch(() => {
              if (pageActiveRef.current) toast.error("打开会话失败，请稍后重试");
            });
        }
      }
    };

    window.addEventListener(IMAGE_ACTIVE_CONVERSATION_REQUEST_EVENT, handleOpenConversation);
    return () => {
      window.removeEventListener(IMAGE_ACTIVE_CONVERSATION_REQUEST_EVENT, handleOpenConversation);
    };
  }, []);

  useEffect(() => {
    if (!imageCreationModelOptions.some((option) => option.value === imageModel)) {
      const nextModel = referenceImagesRef.current.length > 0
        ? imageCreationModelOptions.find((option) => imageWorkbenchAcceptsReferenceImages(option.value))?.value || defaultImageModel
        : defaultImageModel;
      setImageModel(nextModel);
    }
  }, [defaultImageModel, imageCreationModelOptions, imageModel]);

  useEffect(() => {
    if (!imageGenerationPreferencesReady) {
      setImageModelConfigReady(false);
      return;
    }
    let ignore = false;
    setImageModelConfigReady(false);
    setImageModelConfigError("");
    void fetchModelConfig()
      .then((result) => {
        if (ignore) {
          return;
        }
        const preferences = modelConfigPreferencesRef.current;
        setAgentEfforts(result.config.agent_reasoning_efforts);
        setConfiguredTextModels(result.config.text_models);
        setDefaultTextModel(result.config.default_text_model);
        const imageOptions = modelOptionsFromNames(result.config.image_models);
        const nextImageDefault = resolveConfiguredModel(
          result.config.image_models,
          preferences.workbench.image_model,
          preferences.default_image_model,
          result.config.default_image_model,
        );
        setRelayImageModelOptions(imageOptions);
        setImageModel(current => initializedWorkbenchSessionRef.current === session.key && result.config.image_models.includes(current) ? current : nextImageDefault);
        const nextVideoModels = result.config.video_models || [];
        const nextVideoDefault = resolveConfiguredVideoModel(
          nextVideoModels,
          preferences.workbench.video_model,
          preferences.default_video_model,
          result.config.default_video_model,
        );
        setVideoModelOptions(nextVideoModels.map((model) => ({ value: model, label: model })));
        setVideoModel(current => initializedWorkbenchSessionRef.current === session.key && nextVideoModels.includes(current) ? current : nextVideoDefault);
        setImageModelConfigReady(true);
      })
      .catch((error) => {
        if (!ignore) {
          setImageModelConfigError(error instanceof Error ? error.message : "模型配置加载失败");
        }
      });

    return () => {
      ignore = true;
    };
  }, [imageGenerationPreferencesReady, imageGenerationPreferencesSessionKey, session.key, imageModelConfigReloadKey]);

  function applyImageWorkbenchSettings(workbench: ImageWorkbenchSettings) {
    setImageSizeMode(isImageSizeMode(workbench.image_size_mode) ? workbench.image_size_mode : DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_size_mode);
    setImageAspectRatio(isImageAspectRatio(workbench.image_aspect_ratio) ? workbench.image_aspect_ratio : DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_aspect_ratio as ImageAspectRatio);
    setImageResolution(isImageResolution(workbench.image_resolution) ? workbench.image_resolution : DEFAULT_CREATION_WORKBENCH_PREFERENCES.image_resolution as ImageResolution);
    setImageCustomRatio(workbench.image_custom_ratio);
    setImageCustomWidth(workbench.image_custom_width);
    setImageCustomHeight(workbench.image_custom_height);
    setImageSnapToMultiple16(workbench.image_snap_to_multiple_16);
    setImageQuality(isImageQuality(workbench.image_quality) ? workbench.image_quality : "");
    setImageCount(String(workbench.image_count));
    setImageOptions(normalizeImageGenerationOptions(workbench.image_options));
    setImageOutputFormat(isImageOutputFormat(workbench.image_output_format) ? workbench.image_output_format : DEFAULT_IMAGE_OUTPUT_FORMAT);
    setImageOutputCompression(workbench.image_output_compression);
  }

  function defaultVideoWorkbenchSettings(model: string): VideoWorkbenchSettings {
    return {
      video_size: videoDefaultSize(model), video_seconds: String(videoDefaultSeconds(model)),
      video_resolution: videoDefaultResolution(model), video_generate_audio: videoAudioControl(model) === "always",
      video_watermark: false, video_task_count: 1, video_parameters: {},
    };
  }

  function applyVideoWorkbenchSettings(workbench: VideoWorkbenchSettings) {
    setVideoSize(workbench.video_size);
    setVideoSeconds(workbench.video_seconds);
    setVideoResolution(workbench.video_resolution);
    setVideoGenerateAudio(workbench.video_generate_audio);
    setVideoWatermark(workbench.video_watermark);
    setVideoTaskCount(workbench.video_task_count);
    setVideoParameters({ ...workbench.video_parameters });
  }

  useEffect(() => {
    if (!imageGenerationPreferencesReady || !imageModelConfigReady || imageGenerationPreferencesSessionKey !== session.key) return;
    if (initializedWorkbenchSessionRef.current === session.key) return;
    initializedWorkbenchSessionRef.current = session.key;
    const workbench = imageGenerationPreferences.workbench;
    reusedImageRef.current = null;
    reusedVideoRef.current = null;
    imageModelSettingsRef.current = { ...imageGenerationPreferences.image_model_settings };
    videoModelSettingsRef.current = { ...imageGenerationPreferences.video_model_settings };
    applyImageWorkbenchSettings(imageModelSettingsRef.current[imageModel] || imageWorkbenchSettings(workbench.image_model === imageModel ? workbench : DEFAULT_CREATION_WORKBENCH_PREFERENCES));
    applyVideoWorkbenchSettings(videoModelSettingsRef.current[videoModel] || (workbench.video_model === videoModel ? videoWorkbenchSettings(workbench) : defaultVideoWorkbenchSettings(videoModel)));
    setComposerMode(pendingLibraryPrompt.current ? "image" : workbench.composer_mode);
    setSmartContextEnabled(workbench.smart_context_enabled);
    setSelectedContextModel(workbench.context_text_model);
    currentWorkbenchSignatureRef.current = "";
    workbenchBaselinePendingRef.current = true;
    setWorkbenchPreferencesReady(true);
  }, [imageGenerationPreferences, imageGenerationPreferencesReady, imageModelConfigReady, imageGenerationPreferencesSessionKey, session.key, imageModel, videoModel]);

  useEffect(() => {
    const persistenceSessionKey = session.key;
    const toastId = `workbench-save-${persistenceSessionKey}`;
    const saver = new WorkbenchPreferenceSaver(async workbench => {
      if (getCachedAuthSession()?.key !== persistenceSessionKey) { saver.stop(); return; }
      const { preferences } = await updateCreationWorkbenchPreferences(workbench);
      if (getCachedAuthSession()?.key !== persistenceSessionKey) return;
      dispatchImageGenerationPreferencesChanged(persistenceSessionKey, preferences);
      toast.dismiss(toastId);
    }, error => {
      if (getCachedAuthSession()?.key !== persistenceSessionKey) return;
      toast.error("创作参数尚未保存", {
        id: toastId, duration: Infinity,
        description: error instanceof Error ? error.message : "请检查网络后重试，当前修改仍保留在页面中。",
        action: { label: "重试", onClick: () => void saver.retry() },
      });
    });
    workbenchSaverRef.current = saver;
    const flush = () => { if (document.visibilityState === "hidden") void saver.flush(); };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!saver.unsaved) return;
      void saver.flush();
      event.preventDefault();
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("beforeunload", beforeUnload);
      if (getCachedAuthSession()?.key === persistenceSessionKey) void saver.flush(); else saver.stop();
    };
  }, [session.key]);

  useEffect(() => {
    setConversationDetailId(selectedConversationId);
    setConversationDetailError("");
    if (!selectedConversationId || isLoadingHistory || !selectedConversationNeedsDetail
      || deletedConversationIdsRef.current.has(selectedConversationId)) {
      return;
    }
    const conversationID = selectedConversationId;
    let cancelled = false;
    void getImageConversation(conversationID)
      .then((conversation) => {
        if (cancelled || !pageActiveRef.current || deletedConversationIdsRef.current.has(conversationID)) {
          return;
        }
        if (!conversation) {
          setSelectedConversationId(pickFallbackConversationId(
            conversationsRef.current.filter((item) => item.id !== conversationID),
          ));
          return;
        }
        const mergedItems = mergeImageConversationItems(conversationsRef.current, [conversation]);
        const merged = mergedItems.find((item) => item.id === conversationID);
        if (!merged || isImageConversationHistorySummaryOnly(merged)) {
          throw new Error("会话详情尚未同步，请重试读取");
        }
        conversationsRef.current = mergedItems;
        setConversations(mergedItems);
      })
      .catch((error) => {
        if (cancelled || !pageActiveRef.current) return;
        const status = typeof error === "object" && error !== null && "status" in error
          ? Number((error as { status?: unknown }).status)
          : Number.NaN;
        if (shouldFallbackToImageConversationHistoryDetail(status)) {
          setSelectedConversationId(pickFallbackConversationId(
            conversationsRef.current.filter((item) => item.id !== conversationID),
          ));
          return;
        }
        setConversationDetailError(error instanceof Error ? error.message : "会话详情读取失败，请重试");
      });
    return () => {
      cancelled = true;
    };
  }, [isLoadingHistory, selectedConversationId, selectedConversationNeedsDetail, conversationDetailRetryVersion]);

  const finishConversationWrite = useCallback(() => {
    conversationPendingWritesRef.current = Math.max(0, conversationPendingWritesRef.current - 1);
    if (
      pageActiveRef.current &&
      conversationPendingWritesRef.current === 0 &&
      conversationHistoryReadyRef.current &&
      conversationRefreshNeededRef.current
    ) {
      conversationRefreshNeededRef.current = false;
      window.dispatchEvent(new Event(IMAGE_CONVERSATIONS_CHANGED_EVENT));
    }
  }, []);

  const reportHistorySyncError = useCallback(() => {
    if (!pageActiveRef.current) {
      return;
    }
    const now = Date.now();
    if (now - historySyncErrorShownAtRef.current < 15_000) {
      return;
    }
    historySyncErrorShownAtRef.current = now;
    toast.error("历史记录同步失败，当前更改尚未写入数据库，请检查网络后重试");
  }, []);

  const handleLoadMoreHistory = useCallback(async () => {
    if (
      !pageActiveRef.current ||
      isLoadingHistory ||
      conversationHistoryLoadMoreRef.current ||
      !conversationHistoryHasMoreRef.current
    ) {
      return;
    }
    const cursor = conversationHistoryNextCursorRef.current;
    if (!cursor) {
      conversationHistoryHasMoreRef.current = false;
      setHasMoreHistory(false);
      return;
    }
    conversationHistoryLoadMoreRef.current = true;
    setIsLoadingMoreHistory(true);
    const mutationRevision = conversationMutationRevisionRef.current;
    const previousCursor = cursor;
    try {
      const page = await listImageConversationPage({
        limit: IMAGE_HISTORY_PAGE_SIZE,
        cursor,
      });
      if (
        !pageActiveRef.current ||
        mutationRevision !== conversationMutationRevisionRef.current
      ) {
        return;
      }
      const expectedGeneration = conversationHistoryGenerationRef.current;
      if (expectedGeneration && page.generation && expectedGeneration !== page.generation) {
        // A cursor from an older generation is no longer safe to append. The
        // next foreground refresh starts from page one and active tasks.
        conversationHistoryNextCursorRef.current = null;
        conversationHistoryHasMoreRef.current = false;
        setHasMoreHistory(false);
        conversationRefreshNeededRef.current = true;
        window.dispatchEvent(new Event(IMAGE_CONVERSATIONS_CHANGED_EVENT));
        return;
      }
      if (page.generation) {
        conversationHistoryGenerationRef.current = page.generation;
      }
      const mergedItems = mergeImageConversationItems(conversationsRef.current, page.items);
      conversationMutationRevisionRef.current += 1;
      conversationsRef.current = mergedItems;
      setConversations(mergedItems);
      const nextCursor = page.nextCursor && page.nextCursor !== previousCursor ? page.nextCursor : null;
      conversationHistoryNextCursorRef.current = nextCursor;
      conversationHistoryHasMoreRef.current = page.hasMore && nextCursor !== null;
      setHasMoreHistory(conversationHistoryHasMoreRef.current);
    } catch (error) {
      if (!pageActiveRef.current) {
        return;
      }
      const status = typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : Number.NaN;
      if (shouldResetImageConversationHistoryCursor(status)) {
        conversationHistoryNextCursorRef.current = null;
        conversationHistoryHasMoreRef.current = false;
        setHasMoreHistory(false);
        conversationRefreshNeededRef.current = true;
        window.dispatchEvent(new Event(IMAGE_CONVERSATIONS_CHANGED_EVENT));
      } else {
        toast.error(error instanceof Error ? error.message : "读取更多历史记录失败");
      }
    } finally {
      conversationHistoryLoadMoreRef.current = false;
      if (pageActiveRef.current) {
        setIsLoadingMoreHistory(false);
      }
    }
  }, [isLoadingHistory]);

  const updateConversation = useCallback(
    (
      conversationId: string,
      updater: (current: ImageConversation | null) => ImageConversation,
      options?: { persist?: boolean | "coalesced" | "durable" },
    ) => writeStudioConversation({
      conversations: conversationsRef,
      active: pageActiveRef,
      pending: conversationPendingWritesRef,
      destructiveEpoch: conversationDestructiveEpochRef,
      deletedIDs: deletedConversationIdsRef,
      chains: conversationMutationChainsRef.current,
      reservations: conversationRevisionReservationsRef.current,
      onCommit: (items) => {
        conversationMutationRevisionRef.current += 1;
        conversationsRef.current = items;
        setConversations(items);
      },
      onFinish: finishConversationWrite,
      onSaveError: reportHistorySyncError,
    }, conversationId, updater, options),
    [finishConversationWrite, reportHistorySyncError],
  );

  useLayoutEffect(() => {
    if (!workbenchPreferencesReady || selectedConversationNeedsDetail || workbenchOwner === selectedConversationId) return;
    const saved = selectedConversation?.workbench;
    const defaults = imageGenerationPreferences.workbench;
    const settings = saved?.settings || defaults;
    const nextImage = resolveConfiguredModel(imageCreationModelOptions.map(item => item.value), settings.image_model, imageGenerationPreferences.default_image_model, defaultImageModel);
    const nextVideo = resolveConfiguredVideoModel(videoModelOptions.map(item => item.value), settings.video_model, imageGenerationPreferences.default_video_model);
    const lastAgent = selectedConversation?.turns.findLast(turn => turn.mode !== "video" && turn.studioAgent)?.studioAgent;
    reusedImageRef.current = null;
    reusedVideoRef.current = null;
    imageModelSettingsRef.current = { ...imageGenerationPreferences.image_model_settings };
    videoModelSettingsRef.current = { ...imageGenerationPreferences.video_model_settings };
    setImageModel(nextImage);
    setAdditionalModels(saved?.additionalModels?.filter(model => model !== nextImage && imageCreationModelOptions.some(item => item.value === model)) ?? []);
    setVideoModel(nextVideo);
    applyImageWorkbenchSettings(settings.image_model === nextImage ? imageWorkbenchSettings(settings)
      : imageModelSettingsRef.current[nextImage] || imageWorkbenchSettings(DEFAULT_CREATION_WORKBENCH_PREFERENCES));
    applyVideoWorkbenchSettings(settings.video_model === nextVideo ? videoWorkbenchSettings(settings)
      : videoModelSettingsRef.current[nextVideo] || defaultVideoWorkbenchSettings(nextVideo));
    setVideoDraft(Boolean(saved?.videoDraft && nextVideo === settings.video_model && videoSupportsDraft(nextVideo)));
    setComposerMode(selectedConversation ? conversationComposerMode(selectedConversation) : defaults.composer_mode);
    setSmartContextEnabled(saved?.settings.smart_context_enabled ?? (selectedConversation ? Boolean(selectedConversation.turns.findLast(turn => turn.mode !== "video")?.studioAgent) : defaults.smart_context_enabled));
    setSelectedContextModel(saved?.settings.context_text_model ?? lastAgent?.model ?? defaults.context_text_model);
    setModelChanges(saved?.modelChanges);
    setReasoning(saved?.reasoning ?? (lastAgent?.reasoningEffort ? { [lastAgent.model]: lastAgent.reasoningEffort } : {}));
    workbenchBaselinePendingRef.current = true;
    setWorkbenchOwner(selectedConversationId);
  }, [workbenchPreferencesReady, selectedConversationNeedsDetail, selectedConversation, selectedConversationId, workbenchOwner, imageGenerationPreferences, imageCreationModelOptions, videoModelOptions, defaultImageModel]);

  useEffect(() => {
    if (
      !workbenchPreferencesReady || workbenchOwner !== selectedConversationId || selectedConversationNeedsDetail
      || !imageModelConfigReady
      || imageGenerationPreferencesSessionKey !== session.key
    ) return;
    const workbench: CreationWorkbenchPreferences = {
      smart_context_enabled: smartContextEnabled,
      context_text_model: contextTextModel,
      composer_mode: composerMode === "video" ? "video" : "image",
      video_task_count: videoTaskCount,
      video_parameters: videoParameters,
      image_model: imageModel,
      image_size: imageSize || "auto",
      image_size_mode: imageSizeMode,
      image_aspect_ratio: imageAspectRatio,
      image_resolution: imageResolution,
      image_custom_ratio: imageCustomRatio,
      image_custom_width: imageCustomWidth,
      image_custom_height: imageCustomHeight,
      image_snap_to_multiple_16: imageSnapToMultiple16,
      image_quality: isImageQuality(imageQuality) ? imageQuality : "",
      image_count: normalizedImageWorkbenchCount(Number(imageCount)),
      image_options: { ...imageOptions, markup: undefined },
      image_output_format: imageOutputFormat,
      image_output_compression: supportsImageOutputCompression(imageOutputFormat)
        ? String(normalizeOutputCompressionValue(imageOutputCompression) ?? "")
        : "",
      video_model: videoModel,
      video_size: videoSize,
      video_seconds: videoSeconds,
      video_resolution: videoResolution,
      video_generate_audio: videoGenerateAudio,
      video_watermark: videoWatermark,
    };
    const snapshot = { settings: { ...workbench }, reasoning, videoDraft, modelChanges, additionalModels: additionalModels.length ? additionalModels : undefined };
    currentWorkbench.current = snapshot;
    if (selectedConversationId) {
      imageModelSettingsRef.current[imageModel] = imageWorkbenchSettings(workbench);
      videoModelSettingsRef.current[videoModel] = videoWorkbenchSettings(workbench);
      const signature = JSON.stringify(snapshot);
      const changed = !workbenchBaselinePendingRef.current && signature !== currentWorkbenchSignatureRef.current;
      workbenchBaselinePendingRef.current = false;
      currentWorkbenchSignatureRef.current = signature;
      if (changed) {
        void updateConversation(selectedConversationId, current => {
          if (!current || current.historySummaryOnly) throw new Error("会话未加载");
          return { ...current, composerMode: workbench.composer_mode, workbench: snapshot };
        }, { persist: "coalesced" }).catch(reportHistorySyncError);
      }
      return;
    }
    if (reusedImageRef.current?.model !== imageModel) reusedImageRef.current = null;
    if (reusedVideoRef.current?.model !== videoModel) reusedVideoRef.current = null;
    if (reusedImageRef.current) Object.assign(workbench, reusedImageRef.current.preferences(imageWorkbenchSettings(workbench), imageModelSettingsRef.current[imageModel]));
    if (reusedVideoRef.current) Object.assign(workbench, reusedVideoRef.current.preferences(videoWorkbenchSettings(workbench), videoModelSettingsRef.current[videoModel]));
    imageModelSettingsRef.current[imageModel] = imageWorkbenchSettings(workbench);
    videoModelSettingsRef.current[videoModel] = videoWorkbenchSettings(workbench);
    const signature = workbenchPreferenceSignature(workbench);
    if (workbenchBaselinePendingRef.current) {
      workbenchBaselinePendingRef.current = false;
      currentWorkbenchSignatureRef.current = signature;
      return;
    }
    if (signature === currentWorkbenchSignatureRef.current) return;
    currentWorkbenchSignatureRef.current = signature;
    workbenchSaverRef.current?.enqueue(workbench);
  }, [workbenchOwner, additionalModels, selectedConversationId, selectedConversationNeedsDetail, reasoning, videoDraft, modelChanges, updateConversation, reportHistorySyncError, smartContextEnabled, contextTextModel, imageOptions, composerMode, imageAspectRatio, imageCount, imageCustomHeight, imageCustomRatio, imageCustomWidth, imageGenerationPreferencesSessionKey, imageModel, imageModelConfigReady, imageOutputCompression, imageOutputFormat, imageQuality, imageResolution, imageSize, imageSizeMode, imageSnapToMultiple16, session.key, videoGenerateAudio, videoModel, videoParameters, videoTaskCount, videoResolution, videoSeconds, videoSize, videoWatermark, workbenchPreferencesReady]);

  const handleAgentImageReady = useCallback((conversationId: string, turnId: string, runId: string, image: StoredImage) => {
    void updateConversation(conversationId, current => {
      if (!current) throw new ImageTaskDispatchAbortedError();
      const turn = current.turns.find(item => item.id === turnId);
      if (turn?.studioAgent?.runId !== runId || (turn.status !== "queued" && turn.status !== "generating")) return current;
      if (turn.images.some(item => item.id === image.id)) return current;
      // Keep the queue's loading slot until the Agent finishes, even if all submitted images are ready.
      const next = { ...turn, images: [...turn.images, image] };
      return { ...current, turns: current.turns.map(item => item === turn ? next : item) };
    }, { persist: false }).catch(error => {
      if (!(error instanceof ImageTaskDispatchAbortedError)) reportHistorySyncError();
    });
  }, [reportHistorySyncError, updateConversation]);

  const handleResumeAgent = useCallback((conversationId: string, turnId: string) => {
    cancelledTurnIdsRef.current.delete(imageTurnProgressKey(conversationId, turnId));
    void updateConversation(conversationId, (current) => {
      if (!current) throw new Error("对话不存在");
      const turns = current.turns.map((turn) => {
        if (turn.id !== turnId || isTurnInProgress(turn)) return turn;
        const images = turn.images.filter((image) => image.status === "success" || image.status === "message");
        images.push({ id: `${turn.id}-agent-observer`, status: "loading", taskStatus: "queued" });
        return { ...turn, status: "queued" as const, error: undefined, images };
      });
      return { ...current, turns };
    });
  }, [updateConversation]);

  function openRenameConversation(id: string) {
    const conversation = conversationsRef.current.find((item) => item.id === id);
    if (!conversation) return;
    setRenameTitle(conversation.title);
    setRenameError("");
    setRenamingConversation({ id });
  }

  async function handleRenameConversation() {
    const title = renameTitle.trim();
    if (!renamingConversation || !title || renameBusy) return;
    const id = renamingConversation.id;
    setRenameBusy(true);
    setRenameError("");
    try {
      const target = conversationsRef.current.find((item) => item.id === id);
      const detail = isImageConversationHistorySummaryOnly(target) ? await getImageConversation(id) : null;
      assertPageSessionCurrent();
      const saved = await updateConversation(id, (current) => {
        if (!current) throw new Error("会话已删除");
        const full = isImageConversationHistorySummaryOnly(current) ? detail : current;
        if (!full || isImageConversationHistorySummaryOnly(full) || Number(current.revision || 0) > Number(full.revision || 0)) {
          throw new Error("会话记录已更新，请重试重命名");
        }
        return { ...full, title };
      }, { persist: "durable" });
      if (pageActiveRef.current) {
        if (saved) setRenamingConversation(null);
        else setRenameError("会话已删除或发生变化，请重新打开后重试");
      }
    } catch (error) {
      if (pageActiveRef.current) setRenameError(error instanceof Error ? error.message : "重命名失败，请重试");
    } finally {
      if (pageActiveRef.current) setRenameBusy(false);
    }
  }

  const updateTurnProgress = useCallback(
    (conversationId: string, turnId: string, updates: Omit<ImageTurnProgress, "startedAt"> & { startedAt?: number }) => {
      setImageTurnProgress(conversationId, turnId, updates);
    },
    [],
  );

  const clearTurnProgress = useCallback((conversationId: string, turnId: string) => {
    clearImageTurnProgress(conversationId, turnId);
  }, []);

  const clearComposerInputs = useCallback(() => {
    promptApplyRequestIdRef.current += 1;
    setImagePrompt("");
    setDefaultImageVisibility("private");
    setVideoReferenceImageURLs([]);
    setVideoReferenceVideoURLs([]);
    videoReferenceAudioURLsRef.current = [];
    setVideoReferenceAudioURLs([]);
    audioReferenceMetadataRef.current.clear();
    pendingAudioReferenceDurationMsRef.current = 0;
    setVideoFirstFrameURL("");
    setVideoLastFrameURL("");
    replaceReferenceImages([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [replaceReferenceImages]);

  const resetComposer = useCallback(() => {
    clearComposerInputs();
  }, [clearComposerInputs]);

  const handleCreateDraft = () => {
    setAdditionalModels([]);
    setModelChanges(undefined);
    setReasoning({});
    setSelectedConversationId(null);
    resetComposer();
    textareaRef.current?.focus();
  };

  const handleApplyPromptPreset = useCallback(async (preset: ImagePromptPreset) => {
    if (!imageWorkbenchAcceptsReferenceImages(imageModel)) {
      toast.error(`模型 ${imageModel} 暂不支持参考图编辑`);
      return;
    }
    const requestId = promptApplyRequestIdRef.current + 1;
    promptApplyRequestIdRef.current = requestId;
    const presetSizeSelection = getImageSizeSelectionFromSize(preset.size);

    const toastId = toast.loading("正在读取参考图");
    try {
      const [referenceImage] = await buildReferenceImagesFromUrls([preset.imageSrc], "preset-reference", assertPageSessionCurrent);
      if (promptApplyRequestIdRef.current !== requestId) {
        toast.dismiss(toastId);
        return;
      }
      if (!referenceImage) {
        throw new Error("参考图上传响应为空");
      }
      setComposerMode("image");
      setImagePrompt(preset.prompt);
      setImageCount(String(preset.count));
      setImageSizeMode(presetSizeSelection.mode);
      setImageAspectRatio(presetSizeSelection.aspectRatio);
      setImageResolution(presetSizeSelection.resolution);
      setImageCustomRatio(presetSizeSelection.customRatio);
      setImageCustomWidth(presetSizeSelection.customWidth);
      setImageCustomHeight(presetSizeSelection.customHeight);
      setImageOutputFormat(DEFAULT_IMAGE_OUTPUT_FORMAT);
      setImageOutputCompression("");
      setDefaultImageVisibility("private");
      replaceReferenceImages([referenceImage]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      textareaRef.current?.focus();
      toast.success("已套用提示词和参考图", { id: toastId });
    } catch {
      if (promptApplyRequestIdRef.current !== requestId) {
        toast.dismiss(toastId);
        return;
      }
      toast.error("参考图读取失败，未修改创作台", { id: toastId });
    }
  }, [assertPageSessionCurrent, imageModel, replaceReferenceImages]);

  const findReferenceModel = useCallback((count: number) => {
    return [imageModel, ...imageCreationModelOptions.map((option) => option.value)]
      .find((model, index, models) => (
        models.indexOf(model) === index &&
        imageCreationModelOptions.some((option) => option.value === model) &&
        imageWorkbenchAcceptsReferenceImages(model) &&
        imageWorkbenchReferenceImageLimit(model) >= count
      ));
  }, [imageCreationModelOptions, imageModel]);

  function marketReferenceError(count: number, model = imageModel) {
    const existing = referenceImagesRef.current.length + referenceUploadPendingCountRef.current;
    if (composerMode !== "video") {
      if (!imageWorkbenchAcceptsReferenceImages(model)) return "当前模型不支持参考图，请切换图片模型";
      return imageConversationReferenceLimitMessage(existing, count, imageWorkbenchReferenceImageLimit(model));
    }
    const contract = videoModelContract(videoModel);
    const imageCount = existing + cleanReferenceURLs(videoReferenceImageURLs).length + count;
    const fields = videoContractUIState(contract, {
      first_frame: videoFirstFrameURL, last_frame: videoLastFrameURL,
      reference_image: imageCount, reference_video: videoReferenceVideoURLs.length, reference_audio: videoReferenceAudioURLs.length,
      size: videoSize, resolution: videoResolution, duration: Number(videoSeconds),
      generate_audio: videoGenerateAudio, watermark: videoWatermark,
    });
    if (!contract || !videoWorkbenchMaterialSections(contract).image || fields.hidden.has("reference_image") || fields.disabled.has("reference_image")) {
      return "当前视频设置不支持参考图，请调整模型或参考素材";
    }
    return videoWorkbenchReferenceLimitError(videoModel, imageCount, videoReferenceVideoURLs.length, videoReferenceAudioURLs.length);
  }

  const handleApplyMarketPrompt = useStableCallback(async ({ prompt, referenceImageUrls }: PromptApplication, newDraft = false) => {
    const request = ++promptApplyRequestIdRef.current;
    const count = referenceImageUrls.length;
    const apply = () => {
      if (prompt) setImagePrompt(prompt);
      setMarketTarget(null);
      textareaRef.current?.focus();
    };
    if (!count) {
      apply();
      toast.success("已填入提示词");
      return;
    }

    const model = newDraft ? findReferenceModel(count) : imageModel;
    const error = newDraft && !model ? `没有支持 ${count} 张参考图的图片模型` : marketReferenceError(count, model);
    if (error) {
      toast.error(error);
      return;
    }

    const epoch = referenceUploadEpochRef.current;
    const isCurrent = () => {
      const draft = composerSubmissionStateRef.current;
      return request === promptApplyRequestIdRef.current && epoch === referenceUploadEpochRef.current
        && draft.selectedConversationId === selectedConversationId && draft.composerMode === composerMode
        && draft.imageModel === imageModel && draft.videoModel === videoModel
        && (!prompt || draft.imagePrompt === imagePrompt);
    };
    referenceUploadPendingCountRef.current += count;
    const toastId = toast.loading(`正在读取 ${count} 张参考图`);
    try {
      const loaded = await buildReferenceImagesFromUrls(referenceImageUrls, "prompt-reference", () => {
        assertPageSessionCurrent();
        if (!isCurrent()) throw new DOMException("Draft changed", "AbortError");
      }, composerMode);
      if (!isCurrent()) return;
      if (loaded.length !== count) throw new Error("未能载入全部参考图");
      if (newDraft && model) { setImageModel(model); setAdditionalModels([]); }
      setReferenceImages(previous => {
        const next = [...previous, ...loaded];
        referenceImagesRef.current = next;
        return next;
      });
      apply();
      toast.success(prompt ? "已填入提示词并添加参考图" : "已添加参考图");
    } catch (error) {
      if (isCurrent()) toast.error(error instanceof Error ? error.message : "参考图读取失败，未修改草稿");
    } finally {
      if (epoch === referenceUploadEpochRef.current) referenceUploadPendingCountRef.current -= count;
      toast.dismiss(toastId);
    }
  });

  useEffect(() => {
    if (!workbenchPreferencesReady || isLoadingHistory || historyError || !pendingLibraryPrompt.current) return;
    const selection = pendingLibraryPrompt.current;
    pendingLibraryPrompt.current = null;
    if (selectedConversationId || composerMode !== "image" || imagePrompt || referenceImages.length) {
      toast.info("草稿已更改，未填入素材");
      return;
    }
    void handleApplyMarketPrompt(selection, true);
  }, [composerMode, handleApplyMarketPrompt, historyError, imagePrompt, isLoadingHistory, referenceImages.length, selectedConversationId, workbenchPreferencesReady]);

  const restoreConversationHistoryWindow = async () => {
    const {
      firstPage,
      activePage,
      generation: windowGeneration,
    } = await loadImageConversationHistoryWindow(IMAGE_HISTORY_PAGE_SIZE);
    if (!pageActiveRef.current) return;
    const items = mergeImageConversationItems(firstPage.items, activePage.items);
    conversationHistoryNextCursorRef.current = firstPage.nextCursor;
    conversationHistoryHasMoreRef.current = firstPage.hasMore;
    conversationHistoryGenerationRef.current = windowGeneration;
    setHasMoreHistory(firstPage.hasMore);
    conversationsRef.current = items;
    setConversations(items);
  };

  const handleDeleteConversation = async (id: string) => {
    const targetConversation = conversationsRef.current.find((item) => item.id === id);
    const nextConversations = conversationsRef.current.filter((item) => item.id !== id);
    try {
      await Promise.all((targetConversation?.turns || []).filter(turn => turn.studioAgent).map(turn => stopAgentExecution(turn.studioAgent!.runId)));
    } catch (error) { toast.error(error instanceof Error ? error.message : "停止智能生成失败"); return; }
    deletedConversationIdsRef.current.add(id);
    for (const turn of targetConversation?.turns || []) {
      if (isTurnInProgress(turn)) {
        cancelledTurnIdsRef.current.add(imageTurnProgressKey(id, turn.id));
        contextControllersRef.current.get(imageTurnProgressKey(id, turn.id))?.abort();
      }
    }
    const taskIds = Array.from(new Set(
      targetConversation?.turns.flatMap((turn) => [
        ...turn.images.flatMap((image) => image.status === "loading" && image.taskId ? [image.taskId] : []),
        ...(isTurnInProgress(turn) && turn.promptContext && !turn.promptContext.preparedPrompt ? [turn.promptContext.taskId] : []),
      ]) || [],
    ));
    if (taskIds.length > 0) {
      void Promise.allSettled(taskIds.map((taskId) => cancelCreationTask(taskId, creationTaskRequestOptions)));
    }
    conversationPendingWritesRef.current += 1;
    conversationMutationRevisionRef.current += 1;
    conversationsRef.current = nextConversations;
    setConversations(nextConversations);
    if (selectedConversationId === id) {
      setSelectedConversationId(pickFallbackConversationId(nextConversations));
      resetComposer();
    }

    try {
      await deleteImageConversation(id);
      conversationRevisionReservationsRef.current.delete(id);
    } catch (error) {
      deletedConversationIdsRef.current.delete(id);
      if (!pageActiveRef.current) {
        return;
      }
      const message = error instanceof Error ? error.message : "删除会话失败";
      toast.error(message);
      try {
        await restoreConversationHistoryWindow();
      } catch {
        conversationRefreshNeededRef.current = true;
      }
    } finally {
      finishConversationWrite();
    }
  };

  const handleClearHistory = async () => {
    const clearingConversations = conversationsRef.current;
    try {
      await Promise.all(clearingConversations.flatMap(conversation => conversation.turns.filter(turn => turn.studioAgent).map(turn => stopAgentExecution(turn.studioAgent!.runId))));
    } catch (error) { toast.error(error instanceof Error ? error.message : "停止智能生成失败"); return; }
    conversationDestructiveEpochRef.current += 1;
    conversationMutationRevisionRef.current += 1;
    for (const conversation of clearingConversations) {
      deletedConversationIdsRef.current.add(conversation.id);
      for (const turn of conversation.turns) {
        if (isTurnInProgress(turn)) {
          cancelledTurnIdsRef.current.add(imageTurnProgressKey(conversation.id, turn.id));
          contextControllersRef.current.get(imageTurnProgressKey(conversation.id, turn.id))?.abort();
        }
      }
    }
    const taskIds = Array.from(new Set(clearingConversations.flatMap((conversation) =>
      conversation.turns.flatMap((turn) => [
        ...turn.images.flatMap((image) => image.status === "loading" && image.taskId ? [image.taskId] : []),
        ...(isTurnInProgress(turn) && turn.promptContext && !turn.promptContext.preparedPrompt ? [turn.promptContext.taskId] : []),
      ]),
    )));
    if (taskIds.length > 0) {
      void Promise.allSettled(taskIds.map((taskId) => cancelCreationTask(taskId, creationTaskRequestOptions)));
    }
    conversationPendingWritesRef.current += 1;
    try {
      await clearImageConversations();
      if (!pageActiveRef.current) {
        return;
      }
      conversationRevisionReservationsRef.current.clear();
      conversationHistoryNextCursorRef.current = null;
      conversationHistoryGenerationRef.current = null;
      conversationHistoryHasMoreRef.current = false;
      setHasMoreHistory(false);
      conversationsRef.current = [];
      setConversations([]);
      setSelectedConversationId(null);
      resetComposer();
      toast.success("已清空历史记录");
    } catch (error) {
      for (const conversation of clearingConversations) {
        deletedConversationIdsRef.current.delete(conversation.id);
      }
      if (!pageActiveRef.current) {
        return;
      }
      const message = error instanceof Error ? error.message : "清空历史记录失败";
      toast.error(message);
      try {
        await restoreConversationHistoryWindow();
      } catch {
        conversationRefreshNeededRef.current = true;
      }
    } finally {
      finishConversationWrite();
    }
  };

  const openDeleteConversationConfirm = (id: string) => {
    setIsHistoryOpen(false);
    setDeleteConfirm({ type: "one", id });
  };

  const openClearHistoryConfirm = () => {
    setIsHistoryOpen(false);
    setDeleteConfirm({ type: "all" });
  };

  const handleConfirmDelete = async () => {
    const target = deleteConfirm;
    setDeleteConfirm(null);
    if (!target) {
      return;
    }
    if (target.type === "all") {
      await handleClearHistory();
      return;
    }
    await handleDeleteConversation(target.id);
  };

  const appendReferenceImages = useCallback(async (files: File[]) => {
    if (files.length === 0) {
      return;
    }
    promptApplyRequestIdRef.current += 1;
    if (composerMode !== "video" && !imageWorkbenchAcceptsReferenceImages(imageModel)) {
      toast.error(`模型 ${imageModel} 暂不支持参考图编辑`);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }
    const limitMessage = imageConversationReferenceLimitMessage(
      referenceImagesRef.current.length + referenceUploadPendingCountRef.current + (composerMode === "video" ? videoReferenceImageURLs.filter(Boolean).length : 0),
      files.length,
      composerMode === "video"
        ? videoWorkbenchReferenceLimits(videoModel).image
        : imageWorkbenchReferenceImageLimit(imageModel),
    );
    if (limitMessage) {
      toast.error(limitMessage);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }
    const uploadEpoch = referenceUploadEpochRef.current;
    referenceUploadPendingCountRef.current += files.length;

    try {
      const uploaded = composerMode === "video"
        ? await uploadVideoMultimodalImages(files)
        : await uploadReferenceFiles(files);
      if (uploadEpoch !== referenceUploadEpochRef.current) {
        return;
      }
      setReferenceImages((previous) => {
        const next = [...previous, ...uploaded];
        referenceImagesRef.current = next;
        return next;
      });
    } catch (error) {
      if (uploadEpoch !== referenceUploadEpochRef.current) return;
      const message = error instanceof Error ? error.message : "上传参考图失败";
      toast.error(message);
    } finally {
      if (uploadEpoch === referenceUploadEpochRef.current) {
        referenceUploadPendingCountRef.current = Math.max(0, referenceUploadPendingCountRef.current - files.length);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    }
  }, [composerMode, imageModel, videoModel, videoReferenceImageURLs]);

  async function pickMarketImage(prompt: BananaPrompt) {
    if (!marketTarget || marketTarget === "prompt") return;
    if (composerMode !== "video" && !(composerMode === "image" && marketTarget === "reference")) return;
    const epoch = referenceUploadEpochRef.current;
    const request = ++promptApplyRequestIdRef.current;
    const toastId = toast.loading("正在读取素材图片");
    try {
      const file = await promptPreviewFile(prompt);
      assertPageSessionCurrent();
      if (request !== promptApplyRequestIdRef.current || epoch !== referenceUploadEpochRef.current) return;
      setMarketTarget(null);
      if (marketTarget === "reference") await appendReferenceImages([file]);
      else await handleVideoFrameFileChange(marketTarget, file);
    } catch (error) {
      if (request === promptApplyRequestIdRef.current && epoch === referenceUploadEpochRef.current) toast.error(error instanceof Error ? error.message : "素材图片读取失败");
    } finally {
      toast.dismiss(toastId);
    }
  }

  const handleReferenceImageChange = useCallback(
    async (files: File[]) => {
      if (files.length === 0) {
        return;
      }
      await appendReferenceImages(files);
    },
    [appendReferenceImages],
  );

  const handleRemoveReferenceImage = useCallback((index: number) => {
    setReferenceImages((prev) => {
      const next = prev.filter((_, currentIndex) => currentIndex !== index);
      referenceImagesRef.current = next;
      if (next.length === 0 && fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return next;
    });
  }, []);

  const handleImageModelsChange = useCallback(([model, ...others]: string[]) => {
    if (referenceUploadPendingCountRef.current > 0) {
      toast.error("参考图正在上传，请稍候再切换模型");
      return;
    }
    if (referenceImagesRef.current.length > 0 && !imageWorkbenchAcceptsReferenceImages(model)) {
      toast.error(`模型 ${model} 暂不支持参考图编辑，请先移除参考图`);
      return;
    }
    if (!model) return;
    setAdditionalModels(others);
    if (model !== imageModel) {
      applyImageWorkbenchSettings(imageModelSettingsRef.current[model] || imageWorkbenchSettings(DEFAULT_CREATION_WORKBENCH_PREFERENCES));
      setImageModel(model);
    }
  }, [imageModel]);

  const handleComposerModeChange = useCallback((mode: "image" | "video") => {
    if (referenceUploadPendingCountRef.current > 0) {
      toast.error("参考图正在上传，请稍候再切换类型");
      return;
    }
    if (mode === "image" && referenceImagesRef.current.length > 0 && !imageWorkbenchAcceptsReferenceImages(imageModel)) {
      toast.error(`模型 ${imageModel} 暂不支持参考图编辑，请先移除参考图`);
      return;
    }
    setComposerMode(mode);
  }, [imageModel]);

  useEffect(() => { setMaskEdit(null); }, [session.key]);

  const handleOpenMaskEdit = useCallback((conversationId: string, turnId: string, sourceURL: string, sourceModel?: string) => {
    if (maskOperationRef.current) return;
    try {
      assertPageSessionCurrent();
      const source = conversationsRef.current.find((item) => item.id === conversationId)?.turns.find((turn) => turn.id === turnId);
      if (!source) throw new Error("原生成记录已不存在");
      const model = imageCreationModelOptions.find((option) => option.value === (sourceModel || source.model) && imageWorkbenchAcceptsReferenceImages(option.value))?.value
        || imageCreationModelOptions.find((option) => imageWorkbenchAcceptsReferenceImages(option.value))?.value;
      if (!model) throw new Error("请先启用支持参考图的图片模型");
      if (!sourceURL) throw new Error("未找到可用的原图地址");
      setMaskEdit({ conversationId, turnId, sourceURL, model });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "打开局部重绘失败");
    }
  }, [assertPageSessionCurrent, imageCreationModelOptions]);

  const handleReusePrompt = useCallback((turn: ImageTurn) => {
    if (referenceUploadPendingCountRef.current || videoFrameUploadsRef.current.size
      || videoReferenceUploadPendingCountRef.current || audioReferenceUploadPendingCountRef.current) {
      toast.error("参考素材正在上传，请稍候再复用");
      return;
    }
    const video = turn.mode === "video";
    if (!workbenchPreferencesReady || !(video ? videoModel : imageModel)) {
      toast.error("请先选择可用的模型");
      return;
    }
    try {
      if (video) {
        const settings = reusedVideoSettings(turn, videoModel);
        reusedVideoRef.current = new ReusedWorkbenchSettings(videoModel);
        applyVideoWorkbenchSettings(settings);
        setVideoDraft(Boolean(turn.videoDraft && videoSupportsDraft(videoModel)));
      } else {
        const size = restoreImageSizeSelection(turn.sizeSelection, turn.size);
        const settings = reusedImageSettings(turn, imageModel, size, imageModelSettingsRef.current[imageModel]);
        reusedImageRef.current = new ReusedWorkbenchSettings(imageModel);
        applyImageWorkbenchSettings(settings);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "当前模型无法复用这组参数");
      return;
    }
    workbenchBaselinePendingRef.current = true;
    promptApplyRequestIdRef.current += 1;
    setComposerMode(video ? "video" : "image");
    setImagePrompt(turn.prompt);
    replaceReferenceImages(turn.referenceImages);
    if (video) {
      setVideoFirstFrameURL(turn.videoFirstFrameURL || "");
      setVideoLastFrameURL(turn.videoLastFrameURL || "");
      setVideoReferenceImageURLs(turn.videoReferenceImageURLs || []);
      setVideoReferenceVideoURLs(turn.videoReferenceVideoURLs || []);
      videoReferenceAudioURLsRef.current = turn.videoReferenceAudioURLs || [];
      setVideoReferenceAudioURLs(videoReferenceAudioURLsRef.current);
    }
    textareaRef.current?.focus();
  }, [imageModel, replaceReferenceImages, videoModel, workbenchPreferencesReady]);

  const handleContinueEdit = useCallback(
    async (image: StoredImage) => {
      if (composerMode !== "video" && !imageWorkbenchAcceptsReferenceImages(imageModel)) {
        toast.error(`模型 ${imageModel} 暂不支持参考图编辑`);
        return;
      }
      const limitMessage = imageConversationReferenceLimitMessage(
        referenceImagesRef.current.length + referenceUploadPendingCountRef.current + (composerMode === "video" ? videoReferenceImageURLs.filter(Boolean).length : 0),
        1,
        composerMode === "video" ? videoWorkbenchReferenceLimits(videoModel).image : imageWorkbenchReferenceImageLimit(imageModel),
      );
      if (limitMessage) {
        toast.error(limitMessage);
        return;
      }
      promptApplyRequestIdRef.current += 1;
      const uploadEpoch = referenceUploadEpochRef.current;
      referenceUploadPendingCountRef.current += 1;
      const toastId = toast.loading("正在引用图片");
      try {
        const nextReference = await buildReferenceImageFromStoredImage(
          image,
          `conversation-${image.id}.${imageFileExtensionForOutputFormat(image.outputFormat)}`,
          assertPageSessionCurrent,
          composerMode,
        );
        if (!nextReference || uploadEpoch !== referenceUploadEpochRef.current) {
          if (!nextReference) {
            toast.error("未找到可用的结果图", { id: toastId });
          } else {
            toast.dismiss(toastId);
          }
          return;
        }

        setReferenceImages((prev) => {
          const next = [...prev, nextReference];
          referenceImagesRef.current = next;
          return next;
        });
        textareaRef.current?.focus();
        toast.success("已加入参考图", { id: toastId });
      } catch (error) {
        if (uploadEpoch !== referenceUploadEpochRef.current) {
          toast.dismiss(toastId);
          return;
        }
        const message = error instanceof Error ? error.message : "读取结果图失败";
        toast.error(message, { id: toastId });
      } finally {
        if (uploadEpoch === referenceUploadEpochRef.current) {
          referenceUploadPendingCountRef.current = Math.max(0, referenceUploadPendingCountRef.current - 1);
        }
      }
    },
    [assertPageSessionCurrent, composerMode, imageModel, videoModel, videoReferenceImageURLs],
  );

  const handleResultDrop = useCallback((key: string) => {
    if (!displayedConversation || !key) return;
    for (const turn of displayedConversation.turns) {
      const image = turn.images.find(item =>
        item.status === "success" && imageSelectionKey(displayedConversation.id, turn.id, item.id) === key,
      );
      if (!image) continue;
      if (turn.mode !== "video" && !isStoredVideo(image)) {
        void handleContinueEdit(image);
        return;
      }
      if (!image.storageKey && !image.videoUrl && !image.url) return;
      if (composerMode !== "video" && referenceUploadPendingCountRef.current > 0) {
        toast.error("参考图正在上传，请稍候再引用视频");
        return;
      }
      const contract = videoModelContract(videoModel);
      const materials = contract?.generation.modes.find(mode => mode.kind === "reference")?.materials;
      if (!materials?.video.max) {
        toast.error("当前模型不支持参考视频，请切换到支持视频参考的模型");
        return;
      }
      const fields = videoContractUIState(contract, {
        first_frame: videoFirstFrameURL, last_frame: videoLastFrameURL,
        reference_image: referenceImagesRef.current.length + videoReferenceImageURLs.length,
        reference_video: videoReferenceVideoURLs.length + 1, reference_audio: videoReferenceAudioURLsRef.current.length,
        size: videoSize, resolution: videoResolution, duration: Number(videoSeconds),
        generate_audio: videoGenerateAudio, watermark: videoWatermark,
      });
      if (fields.hidden.has("reference_video") || fields.disabled.has("reference_video")
        || (videoFirstFrameURL && !materials.first_frame.max) || (videoLastFrameURL && !materials.last_frame.max)) {
        toast.error("当前设置与参考视频冲突，请先调整参考素材或视频参数");
        return;
      }
      promptApplyRequestIdRef.current += 1;
      if (composerMode !== "video") handleComposerModeChange("video");
      void handleVideoReferenceFileChange(image);
      return;
    }
  }, [composerMode, displayedConversation, handleComposerModeChange, handleContinueEdit, handleVideoReferenceFileChange,
    videoFirstFrameURL, videoGenerateAudio, videoLastFrameURL, videoModel, videoReferenceImageURLs, videoReferenceVideoURLs,
    videoResolution, videoSeconds, videoSize, videoWatermark]);

  const openLightbox = useCallback((images: ImageLightboxItem[], index: number) => {
    if (images.length === 0) {
      return;
    }

    setLightboxImages(images);
    setLightboxIndex(Math.max(0, Math.min(index, images.length - 1)));
    setLightboxOpen(true);
  }, []);

  const handleImageVisibilityChange = useCallback(
    async (
      conversationId: string,
      turnId: string,
      imageId: string,
      visibility: ImageVisibility,
      options: PublishRecipeOptions = { sharePromptParameters: false, shareReferenceImages: false },
    ) => {
      const targetConversation = conversationsRef.current.find((conversation) => conversation.id === conversationId);
      const targetTurn = targetConversation?.turns.find((turn) => turn.id === turnId);
      const targetImage = targetTurn?.images.find(image => image.id === imageId);
      if (!targetConversation || !targetTurn || !targetImage) {
        toast.error("未找到对应的图片记录");
        return;
      }
      if (targetImage.status !== "success") {
        toast.error("图片生成成功后才能修改公开状态");
        return;
      }
      const path = storedImageVisibilityPath(targetImage);
      if (!path) {
        toast.error("未找到可同步到图库的图片路径");
        return;
      }
      const currentVisibility = targetImage.visibility || targetTurn.visibility || "private";
      if (visibility === "public" && currentVisibility !== "public" && !publishImageTarget) {
        setPublishRecipeOptions({ sharePromptParameters: false, shareReferenceImages: false });
        setPublishImageTarget({ conversationId, turnId, imageId });
        return;
      }

      const mutatingKey = `${conversationId}:${turnId}:${targetImage.id}`;
      if (visibilityMutatingImageKey === mutatingKey) {
        return;
      }
      if (visibilityMutatingImageKey) {
        return;
      }
      setVisibilityMutatingImageKey(mutatingKey);
      try {
        const data = await updateManagedImageVisibility(path, visibility, options);
        const updatedVisibility = data.item.visibility || visibility;
        const updatedPath = data.item.path || path;
        await updateConversation(conversationId, (current) => {
          const conversation = current ?? targetConversation;
          return {
            ...conversation,
            turns: conversation.turns.map((turn) =>
              turn.id === turnId
                ? {
                    ...turn,
                    images: turn.images.map(image =>
                      image.id === imageId
                        ? {
                            ...image,
                            path: updatedPath,
                            visibility: updatedVisibility,
                          }
                        : image,
                    ),
                  }
                : turn,
            ),
          };
        });
        toast.success(updatedVisibility === "public" ? "已公开到公开图库" : "已取消公开");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "更新公开状态失败");
      } finally {
        setVisibilityMutatingImageKey("");
      }
    },
    [publishImageTarget, updateConversation, visibilityMutatingImageKey],
  );

  const handleConfirmPublishImage = useCallback(async () => {
    if (!publishImageTarget || visibilityMutatingImageKey) {
      return;
    }
    const target = publishImageTarget;
    const options = {
      sharePromptParameters: publishRecipeOptions.sharePromptParameters,
      shareReferenceImages: publishRecipeOptions.sharePromptParameters && publishRecipeOptions.shareReferenceImages,
    };
    try {
      await handleImageVisibilityChange(target.conversationId, target.turnId, target.imageId, "public", options);
    } finally {
      setPublishImageTarget(null);
    }
  }, [handleImageVisibilityChange, publishImageTarget, publishRecipeOptions, visibilityMutatingImageKey]);

  const openEditTurnDialog = useCallback((conversationId: string, turnId: string) => {
    const targetConversation = conversationsRef.current.find((conversation) => conversation.id === conversationId);
    const targetTurn = targetConversation?.turns.find((turn) => turn.id === turnId);
    if (!targetConversation || !targetTurn) {
      toast.error("未找到对应的生成记录");
      return;
    }
    if (targetTurn.mode === "chat") {
      toast.error("当前站点只支持图片生成");
      return;
    }
    if (isTurnInProgress(targetTurn)) {
      toast.error("当前轮次正在处理，稍后再编辑");
      return;
    }
    if (targetTurn.imageTargets?.length) {
      const models = targetTurn.imageTargets.map(item => item.model);
      if (models.some(model => !imageCreationModelOptions.some(option => option.value === model))) {
        toast.error("部分对比模型已不可用，请重新选择");
        return;
      }
      setImageModel(models[0]);
      setAdditionalModels(models.slice(1));
      setComposerMode("image");
      setSmartContextEnabled(Boolean(targetTurn.studioAgent));
      setImagePrompt(targetTurn.prompt);
      replaceReferenceImages(targetTurn.referenceImages);
      const size = restoreImageSizeSelection(targetTurn.sizeSelection, targetTurn.size);
      applyImageWorkbenchSettings(reusedImageSettings(targetTurn, models[0], size, imageModelSettingsRef.current[models[0]]));
      textareaRef.current?.focus();
      return;
    }
    if (targetTurn.mode === "video") {
      if (targetTurn.videoRenderer) {
        if (!canAccessPath(session, "/motion")) return;
        navigate("/motion", { state: { prompt: targetTurn.prompt } });
        return;
      }
      setVideoDraft(targetTurn.videoDraft === true);
      setSelectedConversationId(conversationId);
      setComposerMode("video");
      setImagePrompt(targetTurn.prompt);
      setVideoModel(targetTurn.model);
      setVideoSize(targetTurn.size || videoDefaultSize(targetTurn.model));
      setVideoTaskCount(Math.max(1, Math.min(6, Math.floor(targetTurn.count || 1))));
      setVideoParameters(targetTurn.videoParameters || {});
      setVideoSeconds(String(targetTurn.videoSeconds || videoDefaultSeconds(targetTurn.model)));
      setVideoResolution(targetTurn.videoResolution || videoDefaultResolution(targetTurn.model));
      setVideoGenerateAudio(targetTurn.videoGenerateAudio ?? false);
      setVideoWatermark(targetTurn.videoWatermark ?? false);
      setVideoFirstFrameURL(targetTurn.videoFirstFrameURL || "");
      setVideoLastFrameURL(targetTurn.videoLastFrameURL || "");
      setVideoReferenceImageURLs(targetTurn.videoReferenceImageURLs || []);
      setVideoReferenceVideoURLs(targetTurn.videoReferenceVideoURLs || []);
      videoReferenceAudioURLsRef.current = targetTurn.videoReferenceAudioURLs || [];
      setVideoReferenceAudioURLs(videoReferenceAudioURLsRef.current);
      replaceReferenceImages(targetTurn.referenceImages);
      window.requestAnimationFrame(() => textareaRef.current?.focus());
      toast.message("已载入视频提示词和参数");
      return;
    }
    const sizeSelection = restoreImageSizeSelection(targetTurn.sizeSelection, targetTurn.size);
    setEditingTurnDraft({
      conversationId,
      turnId,
      prompt: targetTurn.prompt,
      useSmartContext: targetTurn.studioAgent || targetTurn.promptContext ? true : undefined,
      model: imageCreationModelOptions.some((option) => option.value === targetTurn.model)
        ? targetTurn.model
        : defaultImageModel,
      mode: targetTurn.mode,
      count: String(normalizeRequestedImageCount(targetTurn.count || targetTurn.images.length || 1)),
      sizeMode: sizeSelection.mode,
      aspectRatio: sizeSelection.aspectRatio,
      resolution: sizeSelection.resolution,
      customRatio: sizeSelection.customRatio,
      customWidth: sizeSelection.customWidth,
      customHeight: sizeSelection.customHeight,
      quality: !isImageQuality(targetTurn.quality) ? "" : targetTurn.quality,
      outputFormat: targetTurn.outputFormat || DEFAULT_IMAGE_OUTPUT_FORMAT,
      outputCompression:
        targetTurn.outputCompression === undefined || targetTurn.outputCompression === null
          ? ""
          : String(targetTurn.outputCompression),
      stream: Boolean(targetTurn.stream),
      partialImages: String(normalizedImagePartialImages(Number(targetTurn.partialImages))),
      imageOptions: targetTurn.imageOptions,
      tokenGroup: targetTurn.tokenGroup || "",
      tokenName: targetTurn.tokenName || "",
      visibility: targetTurn.visibility || "private",
      referenceImages: targetTurn.referenceImages,
    });
  }, [defaultImageModel, imageCreationModelOptions, navigate, replaceReferenceImages, session]);

  const handleEditReferenceImageChange = useCallback(async (files: File[]) => {
    const draft = editingTurnDraft;
    if (!draft || files.length === 0) {
      return;
    }
    if (!imageWorkbenchAcceptsReferenceImages(draft.model)) {
      toast.error(`模型 ${draft.model} 暂不支持参考图编辑`);
      if (editFileInputRef.current) {
        editFileInputRef.current.value = "";
      }
      return;
    }
    const limitMessage = imageConversationReferenceLimitMessage(
      draft.referenceImages.length + editReferenceUploadPendingCountRef.current,
      files.length,
      imageWorkbenchReferenceImageLimit(draft.model),
    );
    if (limitMessage) {
      toast.error(limitMessage);
      if (editFileInputRef.current) {
        editFileInputRef.current.value = "";
      }
      return;
    }
    editReferenceUploadPendingCountRef.current += files.length;
    setEditReferenceUploadPendingCount(editReferenceUploadPendingCountRef.current);
    try {
      const uploaded = await uploadReferenceFiles(files);
      setEditingTurnDraft((current) =>
        current?.conversationId === draft.conversationId && current.turnId === draft.turnId
          ? {
              ...current,
              referenceImages: [...current.referenceImages, ...uploaded],
            }
          : current,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "上传参考图失败";
      toast.error(message);
    } finally {
      editReferenceUploadPendingCountRef.current = Math.max(0, editReferenceUploadPendingCountRef.current - files.length);
      setEditReferenceUploadPendingCount(editReferenceUploadPendingCountRef.current);
      if (editFileInputRef.current) {
        editFileInputRef.current.value = "";
      }
    }
  }, [editingTurnDraft]);

  const handleRemoveEditReferenceImage = useCallback((index: number) => {
    setEditingTurnDraft((current) =>
      current
        ? {
            ...current,
            referenceImages: current.referenceImages.filter((_, currentIndex) => currentIndex !== index),
          }
        : current,
    );
  }, []);

  const closeEditingTurnDialog = useCallback(() => {
    if (editReferenceUploadPendingCountRef.current > 0) {
      toast.message("参考图正在上传，请稍候");
      return;
    }
    setEditingTurnDraft(null);
  }, []);

  const recordSubmittedModels = useStableCallback((conversation: ImageConversation, turn: ImageTurn) => {
    const draft = turnModelDrafts.current.get(turn.id);
    if (!draft) return;
    turnModelDrafts.current.delete(turn.id);
    const index = conversation.turns.findIndex(item => item.id === turn.id);
    const changes = draft.dispatch(turn.mode === "video" ? { video: turn.model } : {
      image: turn.model, text: turn.studioAgent?.model,
    }, conversation.turns[index - 1]?.id ?? "");
    if (!changes.length) return;
    if (workbenchOwner === conversation.id && selectedConversationId === conversation.id) {
      setModelChanges(current => [...current ?? [], ...changes]);
      return;
    }
    void updateConversation(conversation.id, current => {
      if (!current?.workbench) throw new Error("会话未加载");
      return { ...current, workbench: { ...current.workbench, modelChanges: [...current.workbench.modelChanges ?? [], ...changes] } };
    }, { persist: "coalesced" }).catch(reportHistorySyncError);
  });

  const runConversationQueue = useCallback(
    async (conversationId: string) => {
      const runnerSessionEpoch = pageSessionEpochRef.current;
      const expectedSessionKey = session.key;
      if (
        !imageModelConfigReady ||
        !pageActiveRef.current ||
        !canStartImageConversationQueueRunner(activeConversationQueueIdsRef.current, conversationId)
      ) {
        return;
      }

      const snapshot = conversationsRef.current.find((conversation) => conversation.id === conversationId);
      const queuedTurn = snapshot?.turns.find(
        (turn) =>
          turn.source !== "workflow" &&
          (turn.status === "queued" || turn.status === "generating") &&
          turn.images.some((image) => image.status === "loading"),
      );
      if (!snapshot || !queuedTurn) {
        return;
      }
      const activeTurn = queuedTurn;

      activeConversationQueueIdsRef.current.add(conversationId);
      const observedTaskIds = new Set<string>();
      const activeTurnKey = imageTurnProgressKey(conversationId, activeTurn.id);
      const activeTurnStartedAt = imageTurnStartedAtTimestamp(activeTurn.processingStartedAt, activeTurn.createdAt);
      const isSessionCurrent = () => pageActiveRef.current
        && runnerSessionEpoch === pageSessionEpochRef.current
        && getCachedAuthSession()?.key === expectedSessionKey;
      const taskDispatchIsAllowed = (taskIds: string[] = []) => canDispatchImageTurn({
        pageActive: pageActiveRef.current,
        sessionCurrent: isSessionCurrent(),
        conversationDeleted: deletedConversationIdsRef.current.has(conversationId),
        turnCancelled: cancelledTurnIdsRef.current.has(activeTurnKey),
        conversation: conversationsRef.current.find((conversation) => conversation.id === conversationId),
        turnId: activeTurn.id,
        taskIds,
      });
      const assertTaskDispatchAllowed = (taskIds: string[] = []) => {
        if (!taskDispatchIsAllowed(taskIds)) {
          throw new ImageTaskDispatchAbortedError();
        }
      };
      if (activeTurn.mode === "chat") {
        const message = "当前站点只支持图片生成";
        await updateConversation(conversationId, (current) => {
          const conversation = current ?? snapshot;
          return {
            ...conversation,
            turns: conversation.turns.map((turn) =>
              turn.id === activeTurn.id
                ? {
                    ...turn,
                    status: "error" as const,
                    error: message,
                    images: turn.images.map((image) =>
                      image.status === "loading" ? { ...image, status: "error" as const, error: message } : image,
                    ),
                  }
                : turn,
            ),
          };
        });
        clearTurnProgress(conversationId, activeTurn.id);
        activeConversationQueueIdsRef.current.delete(conversationId);
        return;
      }
      updateTurnProgress(conversationId, activeTurn.id, {
        message: "正在准备生成任务",
        detail: activeTurn.mode === "video"
          ? "正在准备视频生成参数"
          : `准备处理 ${activeTurn.images.filter((image) => image.status === "loading").length || activeTurn.count} 张图片`,
        startedAt: activeTurnStartedAt,
      });
      const applyTaskSnapshots = async (tasks: CreationTask[], persistSnapshot: boolean) => {
        if (
          !pageActiveRef.current ||
          runnerSessionEpoch !== pageSessionEpochRef.current ||
          getCachedAuthSession()?.key !== expectedSessionKey ||
          deletedConversationIdsRef.current.has(conversationId) ||
          cancelledTurnIdsRef.current.has(activeTurnKey)
        ) {
          return;
        }
        const taskMap = new Map<string, CreationTask>();
        for (const task of mergeCreationTaskList(tasks)) {
          observedTaskIds.add(task.id);
          const previous = taskSnapshotsRef.current.get(task.id);
          const merged = mergeCreationTaskSnapshot(previous, task);
          taskSnapshotsRef.current.set(task.id, merged);
          taskMap.set(task.id, merged);
        }
        const currentTurn = conversationsRef.current
          .find((conversation) => conversation.id === conversationId)
          ?.turns.find((turn) => turn.id === activeTurn.id);
        const runningIDs = new Set(tasks.filter(task => task.status === "running").map(task => task.id));
        const currentIndices = currentTurn && imageTaskOutputIndices(currentTurn.images);
        const shouldPersistTaskSnapshot = tasks.some(task => !isTaskActive(task.status)) || Boolean(currentTurn && currentIndices && currentTurn.images.some((image, imageIndex) => {
          if (image.status !== "loading") return false;
          if (image.taskStatus !== "running" && runningIDs.has(image.taskId || image.id)) return true;
          const task = taskMap.get(image.taskId || image.id);
          if (!task || !isTaskActive(task.status)) {
            return false;
          }
          const dataIndex = currentIndices[imageIndex];
          const slotStatus = effectiveTaskSlotStatus(
            task.status,
            task.output_statuses?.[dataIndex],
            task.data?.[dataIndex],
          );
          return slotStatus === "success" || slotStatus === "error" || slotStatus === "cancelled";
        }));
        await updateConversation(conversationId, (current) => {
          const conversation = current ?? snapshot;
          let conversationChanged = false;
          const turns = conversation.turns.map((turn) => {
            if (turn.id !== activeTurn.id) {
              return turn;
            }
            const outputSlots = expandImageTaskOutputSlots(turn.images, taskMap);
            const outputIndices = currentIndices && outputSlots === currentTurn?.images ? currentIndices : imageTaskOutputIndices(outputSlots);
            let turnChanged = outputSlots !== turn.images;
            const images = outputSlots.map((image, imageIndex) => {
              const taskId = image.taskId || image.id;
              const task = taskMap.get(taskId);
              if (!task) {
                return image;
              }
              const taskImage = image.taskId === taskId ? image : { ...image, taskId };
              const nextImage = taskDataToStoredImage(taskImage, task, outputIndices[imageIndex], turn.visibility);
              if (nextImage !== image) {
                turnChanged = true;
              }
              return nextImage;
            });
            const derived = deriveTurnStatusFromTaskMap(turn, images);
            const currentCounts = getImageTurnLoadingCounts(turn);
            const nextCounts = getImageTurnLoadingCounts({ images });
            const nextProcessingStartedAt =
              nextCounts.running > 0 && currentCounts.running === 0
                ? new Date().toISOString()
                : turn.processingStartedAt;
            if (
              !turnChanged &&
              derived.status === turn.status &&
              derived.error === turn.error &&
              nextProcessingStartedAt === turn.processingStartedAt
            ) {
              return turn;
            }
            const plan = turn.videoRenderer === "hyperframes" && images[0]?.taskId
              ? taskMap.get(images[0].taskId)?.data?.[0]?.motion_plan
              : undefined;
            conversationChanged = true;
            return {
              ...turn,
              ...(plan && motionTurnFields(plan)),
              ...derived,
              processingStartedAt: nextProcessingStartedAt,
              images,
            };
          });
          // A displayed video may already match the final result when asset storage fails.
          if (!conversationChanged && !(persistSnapshot && shouldPersistTaskSnapshot)) {
            return conversation;
          }
          return { ...conversation, turns };
        }, { persist: persistSnapshot && shouldPersistTaskSnapshot ? "coalesced" : false });
      };
      const applyTasks = async (tasks: CreationTask[]) => {
        const readyVideos = tasks.filter((task) => task.mode === "video" && task.status === "success" &&
          task.data?.some((item) => Boolean(item.video_url || item.url)));
        if (readyVideos.length > 0) {
          // Display playable results before downloading and uploading the asset-library copy.
          await applyTaskSnapshots(readyVideos, false);
        }
        const persistenceFailures: CreationTaskOutputPersistenceFailure[] = [];
        const persistedTasks = await Promise.all(tasks.map((task) => persistCreationTaskOutputs(task, {
          assetContext: {
            prompt: activeTurn.prompt,
            source: activeTurn.source === "workflow" ? "工作流" : "生成视频",
            ...(activeTurn.source === "workflow" ? {
              metadata: { workflowId: activeTurn.workflowId, workflowName: activeTurn.workflowName },
            } : {}),
          },
          expectedSessionKey,
          onError: (failure) => persistenceFailures.push(failure),
        })));
        if (persistenceFailures.length > 0) {
          const first = persistenceFailures[0];
          const kind = { image: "图片", video: "视频", audio: "音频" }[first.kind];
          const detail = first.error instanceof Error ? first.error.message : String(first.error || "未知错误");
          const reason = detail === "Failed to fetch"
            ? "浏览器无法下载结果，请检查结果地址的跨域访问策略"
            : detail;
          toast.warning(`${kind}已生成，但保存到资产库失败：${reason}`);
        }
        await applyTaskSnapshots(persistedTasks, true);
      };

      let pollingUnavailable = false;
      try {
        if (activeTurn.images.some((image) => image.status === "loading" && !image.taskId)) {
          const persisted = await updateConversation(conversationId, (current) => {
            const conversation = current ?? snapshot;
            return {
              ...conversation,
              turns: conversation.turns.map((turn) =>
                turn.id === activeTurn.id
                  ? {
                      ...turn,
                      error: undefined,
                      images: turn.images.map((image, imageIndex) =>
                        image.status === "loading" && !image.taskId
                          ? {
                              ...image,
                              taskId: imageTaskIdForImage(turn.id, turn.images, imageIndex),
                            }
                          : image,
                      ),
                    }
                  : turn,
              ),
            };
          }, { persist: "durable" });
          if (!persisted) throw new ImageTaskDispatchAbortedError();
        }

        if (activeTurn.studioAgent && !usesNativeGeminiImageConversation(activeTurn.model, activeTurn.mode)) {
          const controller = new AbortController();
          contextControllersRef.current.set(activeTurnKey, controller);
          let latestResult: StudioAgentResult | undefined;
          try {
            // Only observe existing video runs. Resubmitting them as direct tasks could charge twice.
            if (activeTurn.mode !== "video") {
              assertTaskDispatchAllowed();
              const submission = startStudioAgent(conversationId, activeTurn, controller.signal);
              recordSubmittedModels(snapshot, activeTurn);
              latestResult = (await submission).result;
            }

            const result = await waitStudioAgent(activeTurn.studioAgent.runId, controller.signal, run => {
              latestResult = run.result;
              assertTaskDispatchAllowed();
              updateTurnProgress(conversationId, activeTurn.id, {
                agentRun: run,
                message: run.status === "waiting" ? "等待你回答" : "智能生成执行中",
                detail: typeof run.events.at(-1)?.message === "string" ? String(run.events.at(-1)?.message) : undefined,
              });
            });
            assertTaskDispatchAllowed();
            const ids = result.tasks.filter(task => !task.error).map(task => task.id);
            const tasks = ids.length ? (await fetchCreationTasks(ids, creationTaskRequestOptions)).items : [];
            await updateConversation(conversationId, current => {
              if (!current) throw new ImageTaskDispatchAbortedError();
              return { ...current, turns: current.turns.map(turn => turn.id === activeTurn.id
                ? studioAgentTurnResult(turn, result, studioAgentTaskImages(turn, result.tasks, tasks)) : turn) };
            }, { persist: "durable" });
          } catch (error) {
            if (latestResult?.tasks.length && taskDispatchIsAllowed() && !controller.signal.aborted) {
              try {
                const submitted = latestResult.tasks;
                const tasks = (await fetchCreationTasks(submitted.map(task => task.id), creationTaskRequestOptions)).items;
                assertTaskDispatchAllowed();
                if (tasks.length) await updateConversation(conversationId, current => {
                  if (!current) throw new ImageTaskDispatchAbortedError();
                  return { ...current, turns: current.turns.map(turn => turn.id === activeTurn.id
                    ? { ...turn, images: studioAgentTaskImages(turn, submitted, tasks) } : turn) };
                }, { persist: "durable" });
              } catch (recoveryError) {
                if (recoveryError instanceof ImageTaskDispatchAbortedError) throw recoveryError;
              }
            }
            throw error;
          } finally {
            if (contextControllersRef.current.get(activeTurnKey) === controller) contextControllersRef.current.delete(activeTurnKey);
          }
          return;
        }

        updateTurnProgress(conversationId, activeTurn.id, {
          message: usesReferenceImages(activeTurn.mode) ? "正在整理参考图" : "正在准备生成请求",
          detail: usesReferenceImages(activeTurn.mode)
            ? "正在读取参考图并准备上传"
            : activeTurn.mode === "video" ? "正在创建视频生成任务" : "正在创建图片生成任务",
        });
        if (activeTurn.mode !== "video" && usesReferenceImages(activeTurn.mode) && !imageWorkbenchAcceptsReferenceImages(activeTurn.model)) {
          throw new Error(`模型 ${activeTurn.model} 暂不支持参考图编辑`);
        }
        if (activeTurn.mode !== "video") {
          const referenceLimitMessage = imageConversationReferenceLimitMessage(
            0,
            activeTurn.referenceImages.length,
            imageWorkbenchReferenceImageLimit(activeTurn.model),
          );
          if (referenceLimitMessage) {
            throw new Error(referenceLimitMessage);
          }
        }
        if (activeTurn.mode === "video" && !activeTurn.videoDraftSourceTaskId && !activeTurn.videoRenderer) {
          const referenceError = videoReferenceCombinationError({
            model: activeTurn.model,
            size: activeTurn.size,
            seconds: activeTurn.videoSeconds,
            parameters: activeTurn.videoParameters,
            resolution: activeTurn.videoResolution,
            generateAudio: activeTurn.videoGenerateAudio,
            watermark: activeTurn.videoWatermark,
            referenceMode: activeTurn.videoReferenceMode,
            firstFrameURL: activeTurn.videoFirstFrameURL,
            lastFrameURL: activeTurn.videoLastFrameURL,
            referenceImageURLs: activeTurn.videoReferenceImageURLs,
            referenceVideoURLs: activeTurn.videoReferenceVideoURLs,
            referenceAudioURLs: activeTurn.videoReferenceAudioURLs,
            ordinaryReferenceImageCount: activeTurn.referenceImages.length + (activeTurn.videoReferenceImageURLs?.length || 0),
          });
          if (referenceError) throw new Error(referenceError);
        }
        assertTaskDispatchAllowed();
        const referenceFiles = activeTurn.mode === "video" ? [] : await Promise.all(
          activeTurn.referenceImages.map((image, index) =>
            dataUrlToFile(image.dataUrl, image.name || `${activeTurn.id}-${index + 1}.png`, image.type),
          ),
        );
        assertTaskDispatchAllowed();
        if (usesReferenceImages(activeTurn.mode) && referenceFiles.length === 0) {
          throw new Error("未找到可用的参考图");
        }
        const uploadedVideoReferenceURLs = activeTurn.mode === "video"
          ? await Promise.all(activeTurn.referenceImages.map(async (image, index) => {
              const existingURL = absoluteReferenceURL(image.dataUrl);
              if (isPublicReferenceURL(existingURL)) {
                return existingURL;
              }
              const file = await dataUrlToFile(image.dataUrl, image.name || `${activeTurn.id}-${index + 1}.png`, image.type);
              assertTaskDispatchAllowed();
              const [uploaded] = await uploadVideoMultimodalImages([file]);
              return uploaded.dataUrl;
            }))
          : [];
        assertTaskDispatchAllowed();
        if (activeTurn.mode === "video" && videoModelRequiresHTTPSReferences(activeTurn.model)) {
          const referenceURLs = [
            activeTurn.videoFirstFrameURL,
            activeTurn.videoLastFrameURL,
            ...(activeTurn.videoReferenceImageURLs || []),
            ...(activeTurn.videoReferenceVideoURLs || []),
            ...(activeTurn.videoReferenceAudioURLs || []),
            ...uploadedVideoReferenceURLs,
          ].filter((url): url is string => Boolean(url));
          if (referenceURLs.some((url) => !isPublicHTTPSReferenceURL(url))) {
            throw new Error("该 MiniMax 模型的参考资产必须是公网 HTTPS 链接，请将 IMAGE_BASE_URL 配置为 https://... 后重新上传");
          }
        }
        const videoReferenceUrls = activeTurn.mode === "video" && activeTurn.videoReferenceMode !== "reference" && !activeTurn.videoFirstFrameURL && !activeTurn.videoLastFrameURL
          ? [
              ...(activeTurn.videoReferenceImageURLs || []),
              ...uploadedVideoReferenceURLs,
            ].slice(0, videoReferenceImageLimit(activeTurn.model))
          : activeTurn.mode === "video"
            ? Array.from(new Set([...(activeTurn.videoReferenceImageURLs || []), ...uploadedVideoReferenceURLs]))
            : [];
        const requestForTarget = (target: StudioImageTarget) => {
          // Persisted custom dimensions already include the submit-time alignment choice.
          const activeTurnSizeRequest = buildEffectiveImageSizeRequest(
            target.model,
            restoreImageSizeSelection(target.sizeSelection, target.size),
            false,
            target.quality,
          );
          const taskOutputFormat = imageOutputFormatForModel(
            target.model,
            target.outputFormat || DEFAULT_IMAGE_OUTPUT_FORMAT,
          );
          const taskOutputCompression =
            taskOutputFormat === undefined
              ? undefined
              : imageOutputCompressionForModel(target.model, taskOutputFormat, target.outputCompression);
          const taskImageResolution =
            supportsStructuredImageParameters(target.model) && activeTurnSizeRequest.selection?.resolution !== "auto"
              ? activeTurnSizeRequest.selection?.resolution
              : undefined;
          const taskQuality = imageQualityForRequest(target.quality || "");
          const taskStream = Boolean(target.stream && imageOutputSupportsStreaming(taskOutputFormat));
          const taskPartialImages = taskStream ? normalizedImagePartialImages(Number(target.partialImages)) : 0;
          return {
            referenceFiles,
            size: activeTurnSizeRequest.upstreamSize,
            requestedSize: activeTurnSizeRequest.size,
            quality: taskQuality,
            imageResolution: taskImageResolution,
            outputFormat: taskOutputFormat,
            outputCompression: taskOutputCompression,
            stream: taskStream,
            partialImages: taskPartialImages,
            responseFormatB64JSON: imageResponseFormatB64JSON,
            codexCLICompatibility: imageCodexCLICompatibility,
            systemPrompt: imageGenerationPreferences.system_prompt,
          };
        };
        const primaryRequest = requestForTarget(activeTurn);
        const pendingTaskGroups = imageWorkbenchTaskDispatches(
          activeTurn.images.flatMap((image, imageIndex) =>
            image.status === "loading"
              ? [imageTaskIdForImage(activeTurn.id, activeTurn.images, imageIndex)]
              : [],
          ),
        );
        const submitTaskGroups = createStudioTaskSubmitter({
          conversationId,
          turn: activeTurn,
          image: primaryRequest,
          comparison: activeTurn.imageTargets?.map(target => ({ target, image: requestForTarget(target) })),
          videoReferenceURLs: videoReferenceUrls,
          requestOptions: { ...creationTaskRequestOptions, onDispatch: () => recordSubmittedModels(snapshot, activeTurn) },
          assertDispatchAllowed: assertTaskDispatchAllowed,
          isSessionCurrent,
        });
        const applyTaskSubmissionFailures = async (
          failures: StudioTaskSubmissionFailure[],
        ) => {
          if (failures.length === 0 || !isSessionCurrent()) {
            return;
          }
          const mediaType = activeTurn.mode === "video" ? "视频" : "图片";
          const errorsByTaskId = new Map(
            failures.map(({ group, error }) => [group.taskId, formatCreationTaskError(error, `提交${mediaType}任务失败`)]),
          );
          await updateConversation(conversationId, (current) => {
            const conversation = current ?? snapshot;
            return {
              ...conversation,
              turns: conversation.turns.map((turn) => {
                if (turn.id !== activeTurn.id) {
                  return turn;
                }
                const images = turn.images.map((image) => {
                  const message = image.taskId ? errorsByTaskId.get(image.taskId) : undefined;
                  return image.status === "loading" && message
                    ? {
                        ...image,
                        taskStatus: "error" as const,
                        status: "error" as const,
                        error: message,
                      }
                    : image;
                });
                const state = deriveTurnStatus({ ...turn, images });
                return { ...turn, ...state, images, completedAt: state.status === "error" ? new Date().toISOString() : undefined };
              }),
            };
          }, { persist: "coalesced" });
          if (isSessionCurrent()) toast.error(`${failures.length} 个${mediaType}任务提交失败`);
        };
        updateTurnProgress(conversationId, activeTurn.id, {
          message: "正在提交生成请求",
          detail: `${pendingTaskGroups.length} 个${activeTurn.mode === "video" ? "视频" : "图片"}任务正在入队`,
        });
        const initialSubmission = await submitTaskGroups(pendingTaskGroups);
        const submitted = initialSubmission.submitted;
        let activeTaskIds = new Set(submitted.filter(isActiveCreationTask).map((task) => task.id));
        if (submitted.length > 0) {
          await applyTasks(submitted);
        }
        await applyTaskSubmissionFailures(initialSubmission.failed);
        if (submitted.length > 0) {
          const submittedStatus = submitted.every((task) => task.status === "queued") ? "queued" : "generating";
          updateTurnProgress(conversationId, activeTurn.id, imageTaskProgressMessage({ ...activeTurn, status: submittedStatus }));
        }

        let pollDelayMs = 1000;
        let pollErrorCount = 0;
        const pollDeadline = Date.now() + CREATION_TASK_POLL_MAX_DURATION_MS;
        while (true) {
          if (!pageActiveRef.current || runnerSessionEpoch !== pageSessionEpochRef.current) {
            break;
          }
          if (Date.now() >= pollDeadline) {
            pollingUnavailable = true;
            updateTurnProgress(conversationId, activeTurn.id, {
              message: "任务仍在处理中",
              detail: "暂时无法同步任务状态，稍后会自动重试",
            });
            break;
          }
          const latestConversation = conversationsRef.current.find((conversation) => conversation.id === conversationId);
          const latestTurn = latestConversation?.turns.find((turn) => turn.id === activeTurn.id);
          const loadingTaskIds = Array.from(
            new Set(
              latestTurn?.images.flatMap((image) =>
                image.status === "loading" && image.taskId ? [image.taskId] : [],
              ) || [],
            ),
          );
          const pollingTaskIds = Array.from(new Set([...loadingTaskIds, ...activeTaskIds]));
          if (pollingTaskIds.length === 0) {
            break;
          }

          const progressTurn = latestTurn ?? activeTurn;
          const progressCopy = imageTaskProgressMessage(progressTurn);
          updateTurnProgress(conversationId, activeTurn.id, {
            message: progressCopy.message,
            detail: imageTaskLoadingDetail(progressTurn, progressCopy.detail),
          });
          await sleep(pollDelayMs);
          if (!pageActiveRef.current || runnerSessionEpoch !== pageSessionEpochRef.current) {
            break;
          }
          let taskList: Awaited<ReturnType<typeof fetchCreationTasks>>;
          try {
            taskList = await fetchCreationTasks(pollingTaskIds, creationTaskRequestOptions);
            pollErrorCount = 0;
          } catch (error) {
            if (!isRetryableTaskPollError(error)) {
              throw error;
            }
            if (pollErrorCount >= CREATION_TASK_POLL_MAX_ERROR_RETRIES || Date.now() >= pollDeadline) {
              pollingUnavailable = true;
              updateTurnProgress(conversationId, activeTurn.id, {
                message: "任务仍在处理中",
                detail: "暂时无法同步任务状态，稍后会自动重试",
              });
              break;
            }
            pollErrorCount += 1;
            const retryDelay = Math.min(
              CREATION_TASK_POLL_MAX_RETRY_DELAY_MS,
              1000 * 2 ** (pollErrorCount - 1),
            );
            updateTurnProgress(conversationId, activeTurn.id, {
              message: "正在等待生成任务",
              detail: `任务状态读取失败，${Math.ceil(retryDelay / 1000)} 秒后重试（第 ${pollErrorCount} 次）`,
            });
            await sleep(retryDelay);
            continue;
          }
          pollDelayMs = Math.min(2500, Math.round(pollDelayMs * 1.5));
          if (taskList.items.length > 0) {
            const mergedTasks = mergeCreationTaskList(taskList.items).map((task) => {
              const previous = taskSnapshotsRef.current.get(task.id);
              const merged = mergeCreationTaskSnapshot(previous, task);
              taskSnapshotsRef.current.set(task.id, merged);
              observedTaskIds.add(task.id);
              return merged;
            });
            activeTaskIds = new Set(mergedTasks.filter(isActiveCreationTask).map((task) => task.id));
            await applyTasks(mergedTasks);
          }
          for (const missingTaskId of taskList.missing_ids) {
            activeTaskIds.delete(missingTaskId);
          }
          const latestAfterApply = conversationsRef.current.find((conversation) => conversation.id === conversationId);
          const latestTurnAfterApply = latestAfterApply?.turns.find((turn) => turn.id === activeTurn.id);
          if (taskList.missing_ids.length > 0 && (latestTurnAfterApply?.mode === "video" || latestTurnAfterApply?.imageTargets)) {
            pollingUnavailable = true;
            updateTurnProgress(conversationId, activeTurn.id, { message: "原任务暂时不可用", detail: "保留原任务，稍后同步结果" });
            break;
          }
          if (taskList.missing_ids.length > 0 && latestTurnAfterApply) {
            updateTurnProgress(conversationId, activeTurn.id, {
              message: "正在恢复生成任务",
              detail: `${taskList.missing_ids.length} 个任务状态丢失，正在重新提交`,
            });
            const missingTaskGroups = taskList.missing_ids.flatMap((taskId) => {
              const count = latestTurnAfterApply.images.filter((image) => image.status === "loading" && image.taskId === taskId).length;
              return count > 0
                ? [{ previousTaskId: taskId, taskId: `${taskId}-recovery-${createId()}`, count }]
                : [];
            });
            if (missingTaskGroups.length > 0) {
              const recoveryTaskIds = new Map(
                missingTaskGroups.map((group) => [group.previousTaskId, group.taskId]),
              );
              for (const group of missingTaskGroups) {
                taskSnapshotsRef.current.delete(group.previousTaskId);
                taskSnapshotsRef.current.delete(group.taskId);
              }
              const recoveryPersisted = await updateConversation(conversationId, (current) => {
                const conversation = current ?? latestAfterApply ?? snapshot;
                return {
                  ...conversation,
                  turns: conversation.turns.map((turn) =>
                    turn.id === activeTurn.id
                      ? {
                          ...turn,
                          status: "queued" as const,
                          images: turn.images.map((image) => {
                            const recoveryTaskId = image.taskId ? recoveryTaskIds.get(image.taskId) : undefined;
                            return image.status === "loading" && recoveryTaskId
                              ? {
                                  ...image,
                                  taskId: recoveryTaskId,
                                  taskRevision: undefined,
                                  videoContract: undefined,
                                  taskStatus: "queued" as const,
                                  taskProgress: undefined,
                                  b64_json: undefined,
                                  url: undefined,
                                  path: undefined,
                                  width: undefined,
                                  height: undefined,
                                  resolution: undefined,
                                  qualityCheck: undefined,
                                  taskStartedAt: undefined, taskCreatedAt: undefined,
                                  taskUpdatedAt: undefined,
                                  generationDurationMs: undefined,
                                }
                              : image;
                          }),
                        }
                      : turn,
                  ),
                };
              }, { persist: "durable" });
              if (!recoveryPersisted) {
                throw new ImageTaskDispatchAbortedError();
              }
            }
            const recoverySubmission = await submitTaskGroups(missingTaskGroups);
            if (recoverySubmission.submitted.length > 0) {
              await applyTasks(recoverySubmission.submitted);
              for (const task of recoverySubmission.submitted) {
                if (isActiveCreationTask(task)) {
                  activeTaskIds.add(task.id);
                }
              }
            }
            await applyTaskSubmissionFailures(recoverySubmission.failed);
          }
        }

        await flushImageConversationSaves().catch(reportHistorySyncError);
        const completedConversation = conversationsRef.current.find((conversation) => conversation.id === conversationId);
        const completedTurn = completedConversation?.turns.find((turn) => turn.id === activeTurn.id);
        const completedStatus = completedTurn ? getEffectiveImageTurnStatus(completedTurn) : undefined;
        if (!pollingUnavailable && (completedStatus === "success" || completedStatus === "message")) {
          updateTurnProgress(conversationId, activeTurn.id, {
            message: "生成完成",
            detail: "正在刷新会话",
          });
        }
      } catch (error) {
        if (error instanceof ImageTaskDispatchAbortedError || error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (!isSessionCurrent()) {
          return;
        }
        if (cancelledTurnIdsRef.current.has(activeTurnKey)) {
          return;
        }
        const message = formatCreationTaskError(error, activeTurn.mode === "video" ? "生成视频失败" : "生成图片失败");
        await updateConversation(conversationId, (current) => {
          const conversation = current ?? snapshot;
          return {
            ...conversation,
            turns: conversation.turns.map((turn) =>
              turn.id === activeTurn.id
                ? {
                    ...turn,
                    status: "error", completedAt: new Date().toISOString(),
                    error: message,
                    images: turn.images.map((image) =>
                      image.status === "loading" ? {
                        ...image, status: "error", error: message,
                        ...(turn.promptContext && !turn.promptContext.preparedPrompt ? { taskStatus: "error" as const } : {}),
                      } : image,
                    ),
                  }
                : turn,
            ),
          };
        });
        toast.error(message);
      } finally {
        if (
          pageActiveRef.current &&
          runnerSessionEpoch === pageSessionEpochRef.current &&
          getCachedAuthSession()?.key === expectedSessionKey
        ) {
          await flushImageConversationSaves().catch(reportHistorySyncError);
          const turnWasCancelled = cancelledTurnIdsRef.current.has(activeTurnKey);
          clearTurnProgress(conversationId, activeTurn.id);
          cancelledTurnIdsRef.current.delete(activeTurnKey);
          turnModelDrafts.current.delete(activeTurn.id);
          activeConversationQueueIdsRef.current.delete(conversationId);
          if (
            pollingUnavailable &&
            !turnWasCancelled &&
            !deletedConversationIdsRef.current.has(conversationId)
          ) {
            window.setTimeout(() => {
              if (
                pageActiveRef.current &&
                runnerSessionEpoch === pageSessionEpochRef.current &&
                !cancelledTurnIdsRef.current.has(activeTurnKey) &&
                !deletedConversationIdsRef.current.has(conversationId)
              ) {
                void runConversationQueue(conversationId);
              }
            }, 5000);
          }
          for (const taskId of observedTaskIds) {
            taskSnapshotsRef.current.delete(taskId);
          }
          for (const conversation of conversationsRef.current) {
            if (pollingUnavailable && conversation.id === conversationId) {
              continue;
            }
            if (
              !activeConversationQueueIdsRef.current.has(conversation.id) &&
              conversation.turns.some(
                (turn) =>
                  turn.source !== "workflow" &&
                  (turn.status === "queued" || turn.status === "generating") &&
                  turn.images.some((image) => image.status === "loading"),
              )
            ) {
              void runConversationQueue(conversation.id);
            }
          }
        }
      }
    },
    [
      clearTurnProgress,
      creationTaskRequestOptions,
      imageCodexCLICompatibility,
      imageGenerationPreferences.system_prompt,
      imageModelConfigReady,
      imageResponseFormatB64JSON,
      recordSubmittedModels,
      reportHistorySyncError,
      session.key,
      updateConversation,
      updateTurnProgress,
    ],
  );
  useEffect(() => {
    for (const conversation of conversations) {
      if (
        !activeConversationQueueIdsRef.current.has(conversation.id) &&
        conversation.turns.some(
          (turn) =>
            turn.source !== "workflow" &&
            (turn.status === "queued" || turn.status === "generating") &&
            turn.images.some((image) => image.status === "loading"),
        )
      ) {
        void runConversationQueue(conversation.id);
      }
    }
  }, [conversations, runConversationQueue]);

  const handleCancelTurn = useCallback(
    async (conversationId: string, turnId: string) => {
      const targetConversation = conversationsRef.current.find((conversation) => conversation.id === conversationId);
      const targetTurn = targetConversation?.turns.find((turn) => turn.id === turnId);
      if (!targetConversation || !targetTurn) {
        toast.error("未找到对应的生成记录");
        return;
      }
      const turnKey = imageTurnProgressKey(conversationId, turnId);
      if (targetTurn.studioAgent) {
        try { await stopAgentExecution(targetTurn.studioAgent.runId); }
        catch (error) { toast.error(error instanceof Error ? error.message : "停止智能生成失败"); return; }
        cancelledTurnIdsRef.current.add(turnKey);
        contextControllersRef.current.get(turnKey)?.abort();
        clearTurnProgress(conversationId, turnId);
        await updateConversation(conversationId, current => { if (!current) throw new Error("对话不存在"); return { ...current, turns: current.turns.map(turn => turn.id === turnId ? { ...turn, status: "cancelled", completedAt: new Date().toISOString(), images: turn.images.map(image => image.status === "loading" ? { ...image, status: "cancelled", taskStatus: "cancelled", error: "请求已终止" } : image) } : turn) }; });
        return;
      }
      cancelledTurnIdsRef.current.add(turnKey);
      contextControllersRef.current.get(turnKey)?.abort();
      clearTurnProgress(conversationId, turnId);
      if (targetTurn.mode === "chat") {
        await updateConversation(conversationId, (current) => {
          const conversation = current ?? targetConversation;
          return {
            ...conversation,
            turns: conversation.turns.map((turn) => {
              if (turn.id !== turnId) {
                return turn;
              }
              const images = turn.images.map((image) =>
                image.status === "loading"
                  ? {
                      ...image,
                      status: "cancelled" as const,
                      error: "请求已终止",
                    }
                  : image,
              );
              return {
                ...turn,
                ...deriveTurnStatus({ ...turn, images }),
                images,
              };
            }),
          };
        });
        toast.success("已终止生成请求");
        return;
      }
      const taskIds = Array.from(
        new Set(targetTurn.promptContext && !targetTurn.promptContext.preparedPrompt
          ? [targetTurn.promptContext.taskId]
          : targetTurn.images.flatMap((image) => (image.status === "loading" && image.taskId ? [image.taskId] : []))),
      );
      if (taskIds.length === 0) {
        await updateConversation(conversationId, (current) => {
          const conversation = current ?? targetConversation;
          return {
            ...conversation,
            turns: conversation.turns.map((turn) => {
              if (turn.id !== turnId) {
                return turn;
              }
              const images = turn.images.map((image) =>
                image.status === "loading"
                  ? { ...image, status: "cancelled" as const, error: "请求已终止" }
                  : image,
              );
              return { ...turn, ...deriveTurnStatus({ ...turn, images }), images };
            }),
          };
        });
        toast.success("已终止生成请求");
        return;
      }

      let results: Awaited<ReturnType<typeof stopCreationTasks>>;
      try {
        results = await stopCreationTasks(taskIds, creationTaskRequestOptions, session.key);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          toast.error(error instanceof Error ? error.message : "停止生成失败");
        }
        return;
      }
      if (!pageActiveRef.current) {
        return;
      }
      const taskMap = new Map(
        results.flatMap((result) => (result.status === "fulfilled" ? [[result.value.id, result.value] as const] : [])),
      );
      const failedRequests = results.filter((result) => result.status === "rejected").length;

      await updateConversation(conversationId, (current) => {
        const conversation = current ?? targetConversation;
        return {
          ...conversation,
          turns: conversation.turns.map((turn) => {
            if (turn.id !== turnId) {
              return turn;
            }
            const outputIndices = imageTaskOutputIndices(turn.images);
            const images = turn.images.map((image, imageIndex) => {
              if (image.status !== "loading") {
                return image;
              }
              const taskId = image.taskId || image.id;
              const task = taskMap.get(taskId);
              if (task) {
                return taskDataToStoredImage({ ...image, taskId }, task, outputIndices[imageIndex], turn.visibility);
              }
              return {
                ...image,
                taskId,
                status: "cancelled" as const,
                error: failedRequests > 0 ? "终止请求失败，已在本地停止等待" : "任务已终止",
              };
            });
            const derived = deriveTurnStatus({ ...turn, images });
            return {
              ...turn,
              ...derived,
              images,
            };
          }),
        };
      });

    },
    [clearTurnProgress, creationTaskRequestOptions, session.key, updateConversation],
  );

  const handleRetryImage = useCallback(
    async (conversationId: string, turnId: string, imageIndex: number) => {
      const retryKey = `${conversationId}:${turnId}:${imageIndex}`;
      if (retryingImageIdsRef.current.has(retryKey)) {
        return;
      }

      const targetConversation = conversationsRef.current.find((conversation) => conversation.id === conversationId);
      const targetTurn = targetConversation?.turns.find((turn) => turn.id === turnId);
      const targetImage = targetTurn?.images[imageIndex];
      if (!targetConversation || !targetTurn || !targetImage) {
        toast.error("未找到对应的图片记录");
        return;
      }
      let originalVideoTask: CreationTask | undefined;
      if (targetTurn.mode === "video" && targetImage.taskId && !canRecoverVideoTask(targetImage)) {
        const lookupSessionKey = currentSessionKeyRef.current;
        try {
          const response = await fetchCreationTasks([targetImage.taskId], creationTaskRequestOptions);
          if (!pageActiveRef.current || currentSessionKeyRef.current !== lookupSessionKey) return;
          originalVideoTask = response.items.find((task) => task.id === targetImage.taskId);
          if (!originalVideoTask) { toast.error("原任务暂时不可用，请稍后同步，未重新生成"); return; }
        } catch (error) {
          if (pageActiveRef.current && currentSessionKeyRef.current === lookupSessionKey) toast.error(formatCreationTaskError(error, "原任务查询失败，未重新生成"));
          return;
        }
      }
      if (targetTurn.mode === "video" && (canRecoverVideoTask(targetImage) || originalVideoTask?.can_recover_video || originalVideoTask && originalVideoTask.status !== "error" && originalVideoTask.status !== "cancelled")) {
        const recoverySessionKey = currentSessionKeyRef.current;
        retryingImageIdsRef.current.add(retryKey);
        const notice = toast.loading("正在恢复原视频任务");
        try {
          let task = await recoverVideoTask(targetImage.taskId || targetImage.id, creationTaskRequestOptions);
          const deadline = Date.now() + CREATION_TASK_POLL_MAX_DURATION_MS;
          while (true) {
            if (!pageActiveRef.current || currentSessionKeyRef.current !== recoverySessionKey) return;
            const recoveredConversation = await updateConversation(conversationId, (conversation) => {
              if (!pageActiveRef.current || currentSessionKeyRef.current !== recoverySessionKey) {
                throw new DOMException("Session changed", "AbortError");
              }
              if (!conversation) throw new DOMException("Conversation removed", "AbortError");
              const current = conversation;
              return {
                ...current,
                turns: current.turns.map((turn) => {
                  if (turn.id !== turnId) return turn;
                  const images = turn.images.map((image, index) => index === imageIndex && (image.taskId || image.id) === task.id ? taskDataToStoredImage({ ...image, canRecoverVideo: true }, task) : image);
                  return { ...turn, images, ...deriveGenerationTaskStatus(images) };
                }),
              };
            });
            if (!recoveredConversation || !pageActiveRef.current || currentSessionKeyRef.current !== recoverySessionKey) return;
            if (!isTaskActive(task.status)) {
              if (task.status === "success") toast.success("视频任务已恢复");
              else toast.error(task.error || "原任务尚未恢复，可稍后再次尝试");
              break;
            }
            if (Date.now() >= deadline) {
              toast.info("原任务仍在处理中，可稍后查看结果");
              break;
            }
            await sleep(1500);
            if (!pageActiveRef.current || currentSessionKeyRef.current !== recoverySessionKey) return;
            const tasks = await fetchCreationTasks([task.id], creationTaskRequestOptions);
            const next = tasks.items.find((item) => item.id === task.id);
            if (!next) throw new Error("原任务暂时不可用，请稍后同步");
            task = next;
          }
        } catch (error) {
          if (pageActiveRef.current && currentSessionKeyRef.current === recoverySessionKey) {
            toast.error(formatCreationTaskError(error, "原任务同步失败，未重新生成"));
          }
        } finally {
          toast.dismiss(notice);
          retryingImageIdsRef.current.delete(retryKey);
        }
        return;
      }
      if (targetTurn.mode === "chat") {
        toast.error("当前站点只支持图片生成");
        return;
      }
      if (imageConversationHasActiveTurn(targetConversation)) {
        toast.error("当前会话正在生成，请等待完成后再重试");
        return;
      }
      const target = targetImage.generationTarget ?? targetTurn.imageTargets?.find(item => item.model === targetImage.model);
      if (targetTurn.imageTargets && !target) {
        toast.error("找不到这张图的模型参数，请重新选择模型");
        return;
      }
      const { kind: retryKind, model: retryModel } = target ? { kind: "image" as const, model: target.model } : studioRetryRoute(targetTurn, imageModel, videoModel);
      if (!targetTurn.prompt.trim() && !(retryKind === "video" && videoModelContract(retryModel)?.capability.prompt?.required === false)) {
        toast.error("请输入提示词");
        return;
      }
      if (targetImage.status !== "error" && targetImage.status !== "message" && !(target && targetImage.status === "success")) {
        toast.error("只有失败或仅返回文本的结果可以单独重试");
        return;
      }
      if (retryKind !== "text" && !isConfiguredCreationModel(targetTurn.mode, retryModel)) {
        toast.error(targetTurn.mode === "video" ? "当前没有可用的视频模型" : "当前没有可用的图片模型");
        return;
      }
      const referenceValidationError = imageTurnReferenceValidationError(targetTurn);
      if (referenceValidationError) {
        toast.error(referenceValidationError);
        return;
      }
      let retryVideoFields: ReturnType<typeof normalizeRetryVideoTurnFields> | undefined;
      if (retryKind === "video") {
        try {
          retryVideoFields = normalizeRetryVideoTurnFields(targetTurn, retryModel);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "当前模型不支持原任务参数");
          return;
        }
      }
      if (!requireRelayToken(retryKind, retryModel)) {
        return;
      }

      const turnQueueKey = imageTurnProgressKey(conversationId, turnId);
      if (queueingTurnIdsRef.current.has(turnQueueKey)) {
        return;
      }
      queueingTurnIdsRef.current.add(turnQueueKey);
      retryingImageIdsRef.current.add(retryKey);
      const retryTaskId = imageTaskBatchId(`${targetTurn.id}-${createId()}`, imageIndex);
      try {
        if (target) {
          const id = createId();
          const next = comparisonRetryTurn(targetConversation, targetTurn, targetImage, target, id, relayTokenNameForKind("image", target.model));
          const saved = await updateConversation(conversationId, current => {
            if (!current || imageConversationHasActiveTurn(current) || !current.turns.some(turn => turn.id === turnId && turn.images[imageIndex]?.id === targetImage.id)) {
              throw new Error("会话已变化，请刷新后重试");
            }
            return { ...current, updatedAt: next.createdAt, turns: [...current.turns, next] };
          }, { persist: "durable" });
          if (saved) void runConversationQueue(conversationId);
          return;
        }
        const retryPersisted = await updateConversation(conversationId, (current) => {
          const conversation = current ?? targetConversation;
          if (isImageConversationHistorySummaryOnly(conversation) || imageConversationHasActiveTurn(conversation)) {
            throw new Error("会话正在同步或生成，请稍后再试");
          }
          return {
            ...conversation,
            turns: conversation.turns.map((turn) => {
              if (turn.id !== turnId) {
                return turn;
              }
              const images: StoredImage[] = turn.images.map((image, index) =>
                index === imageIndex
                  ? {
                      ...image,
                      taskId: retryTaskId,
                      storageKey: undefined,
                      taskRevision: undefined,
                      videoContract: undefined,
                      taskStatus: "queued" as const,
                      taskProgress: undefined,
                      status: "loading" as const,
                      b64_json: undefined,
                      url: undefined,
                      videoUrl: undefined,
                      mimeType: turn.mode === "video" ? "video/mp4" : undefined,
                      mediaType: turn.mode === "video" ? "video" as const : "image" as const,
                      path: undefined,
                      width: undefined,
                      height: undefined,
                      resolution: undefined,
                      qualityCheck: undefined,
                      taskStartedAt: undefined, taskCreatedAt: undefined,
                      taskUpdatedAt: undefined,
                      generationDurationMs: undefined,
                      visibility: targetTurn.visibility || "private",
                      revised_prompt: undefined,
                      text_response: undefined,
                      error: undefined,
                    }
                  : image,
              );
              const derived = deriveTurnStatus({ ...turn, status: "queued", images });
              return {
                ...turn,
                ...derived,
                completedAt: undefined,
                model: retryModel,
                studioAgent: undefined,
                promptContext: turn.promptContext && !turn.promptContext.preparedPrompt
                  ? { ...turn.promptContext, taskId: `${retryTaskId}-context` } : turn.promptContext,
                ...retryVideoFields,
                processingStartedAt: undefined,
                tokenGroup: undefined,
                tokenName: relayTokenNameForKind(retryKind, retryModel) || undefined,
                images,
              };
            }),
          };
        }, { persist: "durable" });
        if (!retryPersisted) {
          return;
        }
        void runConversationQueue(conversationId);
      } catch (error) {
        if (pageActiveRef.current) {
          toast.error(formatCreationTaskError(error, "提交重试失败"));
        }
      } finally {
        retryingImageIdsRef.current.delete(retryKey);
        queueingTurnIdsRef.current.delete(turnQueueKey);
      }
    },
    [
      relayTokenNameForKind,
      requireRelayToken,
      runConversationQueue,
      isConfiguredCreationModel,
      updateConversation,
      imageModel,
      videoModel,
      creationTaskRequestOptions,
    ],
  );

  const handleConvertVideoDraft = useCallback(async (conversationId: string, turnId: string, imageIndex: number) => {
    const conversation = conversationsRef.current.find(item => item.id === conversationId);
    const source = conversation?.turns.find(turn => turn.id === turnId);
    const image = source?.images[imageIndex];
    if (!conversation || !source?.videoDraft || image?.status !== "success" || !image.taskId) return;
    if (imageConversationHasActiveTurn(conversation)) { toast.error("当前会话正在生成，请等待完成"); return; }
    const id = createId();
    const now = new Date().toISOString();
    const turn: ImageTurn = { ...source, id, count: 1, completedAt: undefined, videoDraft: false, videoDraftSourceTaskId: image.taskId, videoResolution: "1080p", referenceImages: [], videoFirstFrameURL: undefined, videoLastFrameURL: undefined, videoReferenceImageURLs: [], videoReferenceVideoURLs: [], videoReferenceAudioURLs: [], videoParameters: undefined, studioAgent: undefined, promptContext: undefined, createdAt: now, status: "queued", images: [{ id: `${id}-0`, taskId: `${id}-video-0`, taskStatus: "queued", status: "loading", mediaType: "video", visibility: source.visibility || "private" }] };
    try {
      await updateConversation(conversationId, current => {
        if (!current || isImageConversationHistorySummaryOnly(current) || imageConversationHasActiveTurn(current)) throw new Error("会话正在同步或生成，请稍后重试");
        return { ...current, updatedAt: now, turns: [...current.turns, turn] };
      });
      void runConversationQueue(conversationId);
    } catch (error) { toast.error(error instanceof Error ? error.message : "正片生成未提交"); }
  }, [updateConversation, runConversationQueue]);

  const handleSaveEditingTurn = useCallback(
    async (regenerate: boolean) => {
      const draft = editingTurnDraft;
      if (!draft) {
        return;
      }
      if (editReferenceUploadPendingCountRef.current > 0) {
        toast.error("参考图正在上传，请稍候");
        return;
      }
      const prompt = draft.prompt.trim();
      if (!prompt) {
        toast.error("请输入提示词");
        return;
      }

      const targetConversation = conversationsRef.current.find((conversation) => conversation.id === draft.conversationId);
      const targetTurn = targetConversation?.turns.find((turn) => turn.id === draft.turnId);
      if (!targetConversation || !targetTurn) {
        toast.error("未找到对应的生成记录");
        return;
      }
      if (draft.mode === "chat" || targetTurn.mode === "chat") {
        toast.error("当前站点只支持图片生成");
        return;
      }
      if (isTurnInProgress(targetTurn) || (regenerate && imageConversationHasActiveTurn(targetConversation))) {
        toast.error("当前会话正在生成，请等待完成后再编辑");
        return;
      }
      if (regenerate && !isConfiguredCreationModel(draft.mode, draft.model)) {
        toast.error("当前没有可用的图片模型");
        return;
      }
      if (regenerate && !requireRelayToken("image", draft.model)) {
        return;
      }
      const mode = getComposerConversationMode("image", draft.referenceImages);
      if (usesReferenceImages(mode) && !imageWorkbenchAcceptsReferenceImages(draft.model)) {
        toast.error(`模型 ${draft.model} 暂不支持参考图编辑`);
        return;
      }
      const referenceLimitMessage = imageConversationReferenceLimitMessage(
        0,
        draft.referenceImages.length,
        imageWorkbenchReferenceImageLimit(draft.model),
      );
      if (referenceLimitMessage) {
        toast.error(referenceLimitMessage);
        return;
      }

      const imageCount = normalizeRequestedImageCount(draft.count);
      const referenceImages = usesReferenceImages(mode) ? draft.referenceImages : [];
      const rawDraftSizeSelection = {
        mode: draft.sizeMode,
        aspectRatio: draft.aspectRatio,
        resolution: draft.resolution,
        customRatio: draft.customRatio,
        customWidth: draft.customWidth,
        customHeight: draft.customHeight,
      };
      const draftSizeRequest =
        buildEffectiveImageSizeRequest(draft.model, rawDraftSizeSelection, imageSnapToMultiple16, draft.quality);
      if (
        draftSizeRequest &&
        isInvalidCustomRatioSelection(
          draftSizeRequest.selection.mode,
          draftSizeRequest.selection.aspectRatio,
          draftSizeRequest.selection.customRatio,
        )
      ) {
        toast.error("当前尺寸无效，请重新选择宽高比或填写宽高");
        return;
      }
      const draftImageSize = draftSizeRequest?.size ?? "";
      const draftSelection = draftSizeRequest
        ? applyNormalizedCustomImageSize(draftSizeRequest.selection, draftImageSize)
        : undefined;
      const draftStoredSizeSelection = draftSelection ? serializeImageSizeSelection(draftSelection) : undefined;
      if (
        draftSizeRequest?.selection.mode === "custom" &&
        !draftImageSize
      ) {
        toast.error("请填写有效的宽度和高度");
        return;
      }
      const draftOutputFormat =
        imageOutputFormatForModel(draft.model, draft.outputFormat);
      const draftOutputCompression =
        draftOutputFormat === undefined
          ? undefined
          : imageOutputCompressionForModel(draft.model, draftOutputFormat, draft.outputCompression);
      const draftQuality = imageQualityForRequest(draft.quality);
      const draftStream = draft.stream;
      const turnQueueKey = imageTurnProgressKey(draft.conversationId, draft.turnId);
      if (queueingTurnIdsRef.current.has(turnQueueKey)) {
        return;
      }
      queueingTurnIdsRef.current.add(turnQueueKey);
      const regenerationId = createId();
      try {
        const editPersisted = await updateConversation(draft.conversationId, (current) => {
          const conversation = current ?? targetConversation;
          if (isImageConversationHistorySummaryOnly(conversation) || (regenerate && imageConversationHasActiveTurn(conversation))) {
            throw new Error("会话正在同步或生成，请稍后再试");
          }
          const isFirstTurn = conversation.turns[0]?.id === draft.turnId;
          return {
            ...conversation,
            title: isFirstTurn ? buildConversationTitle(prompt) : conversation.title,
            turns: conversation.turns.map((turn) => {
              if (turn.id !== draft.turnId) {
                return turn;
              }

              const baseTurn = {
                ...turn,
                prompt,
                imageTargets: undefined,
                completedAt: undefined,
                studioAgent: regenerate && draft.useSmartContext !== false && turn.studioAgent && !usesNativeGeminiImageConversation(draft.model, draft.mode) ? { ...turn.studioAgent, runId: `${turn.id}-${regenerationId}-agent` } : undefined,
                promptContext: draft.useSmartContext !== false && turn.promptContext ? {
                  model: turn.promptContext.model, tokenName: turn.promptContext.tokenName,
                  taskId: `${turn.id}-${regenerationId}-context`,
                } : undefined,
                model: draft.model,
                mode,
                referenceImages,
                count: imageCount,
                size: draftImageSize,
                sizeSelection: draftStoredSizeSelection,
                imageOptions: draft.imageOptions,
                quality: draftQuality === "auto" ? undefined : draftQuality,
                outputFormat: draftOutputFormat,
                outputCompression: draftOutputCompression,
                stream: draftStream,
                partialImages: draftStream ? normalizedImagePartialImages(Number(draft.partialImages)) : 0,
                tokenGroup: regenerate ? undefined : draft.tokenGroup || undefined,
                tokenName: regenerate
                  ? relayTokenNameForKind("image", draft.model) || undefined
                  : draft.tokenName || undefined,
                visibility: draft.visibility,
              };
              if (!regenerate) {
                return baseTurn;
              }
              return {
                ...baseTurn,
                status: "queued" as const,
                error: undefined,
                processingStartedAt: undefined,
                images: Array.from({ length: imageCount }, (_, index): StoredImage => {
                  const imageId = `${turn.id}-${regenerationId}-${index}`;
                  return {
                    id: imageId,
                    taskId: targetTurn.mode === "video"
                      ? `${turn.id}-${regenerationId}-video-${index}`
                      : imageTaskBatchId(`${turn.id}-${regenerationId}`, index),
                    taskStatus: "queued" as const,
                    taskProgress: undefined,
                    status: "loading" as const,
                    visibility: baseTurn.visibility,
                  };
                }),
              };
            }),
          };
        }, { persist: regenerate ? "durable" : true });
        if (!editPersisted) {
          return;
        }
      } catch (error) {
        if (pageActiveRef.current) toast.error(formatCreationTaskError(error, "保存编辑失败"));
        return;
      } finally {
        queueingTurnIdsRef.current.delete(turnQueueKey);
      }

      setEditingTurnDraft(null);
      if (editFileInputRef.current) {
        editFileInputRef.current.value = "";
      }
      if (regenerate) {
        void runConversationQueue(draft.conversationId);
      } else {
        toast.success("已保存编辑设置");
      }
    },
    [
      editingTurnDraft,
      imageSnapToMultiple16,
      isConfiguredCreationModel,
      relayTokenNameForKind,
      requireRelayToken,
      runConversationQueue,
      updateConversation,
    ],
  );

  const handleMaskEdit = async (payload: CanvasMaskEditPayload) => {
    if (!maskEdit || maskOperationRef.current) return;
    assertPageSessionCurrent();
    if (!imageCreationModelOptions.some((option) => option.value === payload.model) || !imageWorkbenchAcceptsReferenceImages(payload.model)) {
      throw new Error("请选择已启用且支持参考图的模型");
    }
    if (!requireRelayToken("image", payload.model)) throw new Error("请先配置图片渠道");
    const { conversationId, turnId } = maskEdit;
    maskOperationRef.current = true;
    setMaskEditBusy(true);
    try {
      const reference = await ensureReferenceImageAsset({
        name: "mask-reference.png", type: "image/png", dataUrl: payload.markedDataURL, source: "conversation",
      }, "conversation", assertPageSessionCurrent);
      assertPageSessionCurrent();
      if (!reference) throw new Error("标记参考图上传失败");
      const now = new Date().toISOString();
      const id = createId();
      const saved = await updateConversation(conversationId, (current) => {
        if (!current || isImageConversationHistorySummaryOnly(current)) throw new Error("请先加载原会话详情");
        if (imageConversationHasActiveTurn({ ...current, turns: current.turns.filter(turn => turn.id !== turnId) })) throw new Error("当前会话正在生成，请稍后再试");
        const source = current.turns.find((turn) => turn.id === turnId);
        if (!source) throw new Error("原生成记录已不存在");
        const target = source.imageTargets?.find(item => item.model === payload.model);
        const next = createMaskEditTurn(target ? { ...source, ...target } : source, id, payload.prompt, payload.model, reference, now);
        if (!target && source.model !== payload.model) {
          next.tokenGroup = undefined;
          next.tokenName = nextTokenNameForModel("image", payload.model) || undefined;
          next.outputFormat = imageOutputFormatForModel(payload.model, source.outputFormat || "png");
          next.outputCompression = next.outputFormat === undefined ? undefined : imageOutputCompressionForModel(payload.model, next.outputFormat, source.outputCompression ?? "");
        }
        return { ...current, updatedAt: now, turns: [...current.turns, next] };
      }, { persist: "durable" });
      assertPageSessionCurrent();
      if (!saved) throw new Error("保存局部重绘任务失败");
      setMaskEdit(null);
      setSelectedConversationId(conversationId);
      void runConversationQueue(conversationId);
    } finally {
      maskOperationRef.current = false;
      if (pageActiveRef.current) setMaskEditBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (isSubmitDispatchingRef.current) {
      return;
    }
    if (historyError) {
      toast.error("请先重试读取创作历史");
      return;
    }
    const targetConversation = selectedConversationId
      ? conversationsRef.current.find((conversation) => conversation.id === selectedConversationId) ?? null
      : null;
    if (isLoadingHistory || (selectedConversationId && (!targetConversation || isImageConversationHistorySummaryOnly(targetConversation)))) {
      toast.error("请等待会话详情读取完成后再发送");
      return;
    }
    if (targetConversation && imageConversationHasActiveTurn(targetConversation) && !editingResult) {
      toast.error("当前会话正在生成，请等待完成后再发送");
      return;
    }
    if (referenceUploadPendingCountRef.current > 0 || videoFrameUploadsRef.current.size > 0
      || videoReferenceUploadPendingCountRef.current > 0 || audioReferenceUploadPendingCountRef.current > 0) {
      toast.error("参考图正在上传，请稍候");
      return;
    }

    const videoMode = composerMode === "video";
    const prompt = imagePrompt.trim() || (!videoMode && imageOptions.image_task === "upscale" && referenceImages.length > 0 ? "放大参考图片" : "");
    const normalizedFirstFrameURL = absoluteReferenceURL(videoFirstFrameURL);
    const normalizedLastFrameURL = absoluteReferenceURL(videoLastFrameURL);
    const hasVideoFrame = Boolean(normalizedFirstFrameURL || normalizedLastFrameURL);
    const hasVideoReferenceImage = hasVideoFrame || referenceImages.length > 0 || cleanReferenceURLs(videoReferenceImageURLs).length > 0;
    const effectiveModel = videoMode
      ? (videoModelOptions.some((option) => option.value === videoModel) ? videoModel : videoModelOptions[0]?.value || "")
      : imageCreationModelOptions.some((option) => option.value === imageModel) ? imageModel : defaultImageModel;
    if (!prompt && !(videoMode && videoModelContract(effectiveModel)?.capability.prompt?.required === false)) {
      toast.error("请输入提示词");
      return;
    }
    if (videoMode && !effectiveModel) {
      toast.error("管理员尚未配置可用的视频模型");
      return;
    }
    if (!videoMode && !effectiveModel) {
      toast.error("管理员尚未配置可用的图片模型");
      return;
    }
    if (!requireRelayToken(videoMode ? "video" : "image", effectiveModel)) {
      return;
    }
    const models = videoMode ? [effectiveModel] : [effectiveModel, ...additionalModels];
    for (const model of models.slice(1)) {
      if (!imageCreationModelOptions.some(option => option.value === model) || model === effectiveModel) {
        toast.error(`请重新选择图片模型：${model}`);
        return;
      }
      if (!requireRelayToken("image", model)) return;
      if (referenceImages.length > imageWorkbenchReferenceImageLimit(model)) {
        toast.error(`${model} 最多支持 ${imageWorkbenchReferenceImageLimit(model)} 张参考图`);
        return;
      }
    }
    const useSmartContext = !videoMode && smartContextEnabled && !models.some(model => usesNativeGeminiImageConversation(model, composerMode));
    if (useSmartContext) {
      if (!contextTextModels.includes(contextTextModel)) {
        toast.error("智能生成需要支持工具调用和图片理解的文本模型，请先配置或切换为直接生成");
        return;
      }
      if (!requireRelayToken("text", contextTextModel)) return;
    }
    const selectedVideoSeconds = videoMode ? Number(videoWorkbenchDisplaySeconds(effectiveModel, videoSeconds)) : undefined;
    if (videoMode && videoRequiresReferenceImage(effectiveModel) && !hasVideoReferenceImage) {
      toast.error(`模型 ${effectiveModel} 仅支持参考图生成，请上传一张参考图`);
      return;
    }
    const normalizedVideoReferenceVideos = cleanReferenceURLs(videoReferenceVideoURLs).map(absoluteReferenceURL);
    const normalizedVideoReferenceAudios = cleanReferenceURLs(videoReferenceAudioURLs).map(absoluteReferenceURL);
    if (videoMode && videoRequiresReferenceVideo(effectiveModel) && normalizedVideoReferenceVideos.length === 0) {
      toast.error(`模型 ${effectiveModel} 必须提供参考视频`);
      return;
    }
    if (videoMode && videoRequiresReferenceAudio(effectiveModel) && normalizedVideoReferenceAudios.length === 0) {
      toast.error(`模型 ${effectiveModel} 必须提供参考音频`);
      return;
    }
    const hasOrdinaryVideoImages = referenceImages.length > 0 || cleanReferenceURLs(videoReferenceImageURLs).length > 0;
    const hasOrdinaryVideoMedia = normalizedVideoReferenceVideos.length > 0 || normalizedVideoReferenceAudios.length > 0;
    const effectiveVideoReferenceMode: VideoReferenceMode = (
      videoRequiresMultimodalReferenceMode(effectiveModel)
      || hasOrdinaryVideoMedia
      || (hasOrdinaryVideoImages && supportsVideoMultimodalReferences(effectiveModel))
    ) ? "reference" : "first-frame";
    // Local images are persisted separately and uploaded by the queue before
    // dispatch. Only explicit URL inputs belong in the URL list here.
    const normalizedVideoReferenceImages = cleanReferenceURLs(videoReferenceImageURLs).map(absoluteReferenceURL);
    if (videoMode && videoModelRequiresHTTPSReferences(effectiveModel)) {
      const referenceURLs = [
        normalizedFirstFrameURL,
        normalizedLastFrameURL,
        ...normalizedVideoReferenceImages,
        ...normalizedVideoReferenceVideos,
        ...normalizedVideoReferenceAudios,
      ].filter((url): url is string => Boolean(url));
      if (referenceURLs.some((url) => !isPublicHTTPSReferenceURL(url))) {
        toast.error("该 MiniMax 模型的参考资产必须是公网 HTTPS 链接，请将 IMAGE_BASE_URL 配置为 https://... 后重新上传");
        return;
      }
    }
    const ordinaryVideoReferenceCount = referenceImages.length + normalizedVideoReferenceImages.length;
    const referenceLimitError = videoMode ? videoWorkbenchReferenceLimitError(
      effectiveModel,
      ordinaryVideoReferenceCount,
      normalizedVideoReferenceVideos.length,
      normalizedVideoReferenceAudios.length,
    ) : "";
    if (referenceLimitError) {
      toast.error(referenceLimitError);
      return;
    }
    let normalizedVideoParameters: ReturnType<typeof normalizeVideoRequest> | undefined;
    try {
      if (videoMode) {
        const videoInput = {
          model: effectiveModel,
          size: videoSize,
          seconds: selectedVideoSeconds,
          parameters: videoParameters,
          resolution: videoResolution,
          generateAudio: videoGenerateAudio,
          watermark: videoWatermark,
          referenceMode: effectiveVideoReferenceMode,
          firstFrameURL: normalizedFirstFrameURL,
          lastFrameURL: normalizedLastFrameURL,
          referenceImageURLs: normalizedVideoReferenceImages,
          referenceVideoURLs: normalizedVideoReferenceVideos,
          referenceAudioURLs: normalizedVideoReferenceAudios,
          ordinaryReferenceImageCount: ordinaryVideoReferenceCount,
        };
        const videoReferenceError = videoReferenceCombinationError(videoInput);
        if (videoReferenceError) {
          toast.error(videoReferenceError);
          return;
        }
        normalizedVideoParameters = normalizeVideoRequest(videoInput);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "视频参数无效");
      return;
    }
    if (videoMode && effectiveVideoReferenceMode === "reference") {
      const referenceImageCount = referenceImages.length + normalizedVideoReferenceImages.length;
      if (referenceImageCount + normalizedVideoReferenceVideos.length + normalizedVideoReferenceAudios.length === 0) {
        toast.error("请至少上传一个参考图、参考视频或参考音频");
        return;
      }
      const transport = videoModelContract(effectiveModel)?.transport;
      if (transport?.local_material === "url" && !transport.material_upload && ![...normalizedVideoReferenceImages, ...normalizedVideoReferenceVideos, ...normalizedVideoReferenceAudios].every(isPublicReferenceURL)) {
        toast.error("多模态参考必须使用公网可访问的 http:// 或 https:// URL");
        return;
      }
    }
    if (!videoMode && referenceImages.length > 0 && !imageWorkbenchAcceptsReferenceImages(effectiveModel)) {
      toast.error(`模型 ${effectiveModel} 暂不支持参考图编辑`);
      return;
    }
    const referenceLimitMessage = imageConversationReferenceLimitMessage(
      0,
      videoMode && effectiveVideoReferenceMode === "reference" ? 0 : referenceImages.length + normalizedVideoReferenceImages.length,
      videoMode ? videoReferenceImageLimit(effectiveModel) : imageWorkbenchReferenceImageLimit(effectiveModel),
    );
    if (referenceLimitMessage) {
      toast.error(referenceLimitMessage);
      return;
    }
    const normalizedVideoTurnFields = normalizedVideoParameters ? videoTurnFieldsFromNormalizedRequest(normalizedVideoParameters) : undefined;
    isSubmitDispatchingRef.current = true;
    setIsSubmitDispatching(true);
    const submittedComposerState = composerSubmissionStateRef.current;
    let draftProgressTarget: { conversationId: string; turnId: string } | null = null;

    try {
      const effectiveImageMode = getComposerConversationMode(composerMode, referenceImages);
      const requestedCount = videoMode
        ? Math.max(1, Math.min(6, Math.floor(Number(videoTaskCount) || 1)))
        : normalizeRequestedImageCount(imageCount) * models.length;
      if (requestedCount > 15) {
        toast.error("本轮最多生成 15 张图片，请减少模型或每个模型的张数");
        return;
      }
      const rawImageSizeSelection = {
        mode: imageSizeMode,
        aspectRatio: imageAspectRatio,
        resolution: imageResolution,
        customRatio: imageCustomRatio,
        customWidth: imageCustomWidth,
        customHeight: imageCustomHeight,
      };
      const currentImageSizeRequest = videoMode ? null : buildEffectiveImageSizeRequest(effectiveModel, rawImageSizeSelection, imageSnapToMultiple16, imageQuality);
      if (
        currentImageSizeRequest?.selection.mode === "custom" &&
        !currentImageSizeRequest.size
      ) {
        toast.error("请填写有效的宽度和高度");
        return;
      }
      if (
        currentImageSizeRequest &&
        isInvalidCustomRatioSelection(
          currentImageSizeRequest.selection.mode,
          currentImageSizeRequest.selection.aspectRatio,
          currentImageSizeRequest.selection.customRatio,
        )
      ) {
        toast.error("当前尺寸无效，请重新选择宽高比或填写宽高");
        return;
      }
      const currentImageSize = videoMode ? videoSize : currentImageSizeRequest?.size ?? "";
      const currentSelectionChanged = currentImageSizeRequest
        ? customImageSizeChanged(rawImageSizeSelection, currentImageSize)
        : false;
      const currentSelection = currentImageSizeRequest
        ? applyNormalizedCustomImageSize(currentImageSizeRequest.selection, currentImageSize)
        : undefined;
      const currentImageSizeSelection = currentSelection
        ? serializeImageSizeSelection(currentSelection)
        : undefined;
      const effectiveOutputFormat = videoMode ? undefined : imageOutputFormatForModel(effectiveModel, imageOutputFormat);
      const effectiveOutputCompression =
        effectiveOutputFormat === undefined
          ? undefined
          : imageOutputCompressionForModel(effectiveModel, effectiveOutputFormat, imageOutputCompression);
      const effectiveImageQuality = videoMode ? undefined : imageQualityForRequest(imageQuality);
      const effectiveImageStream = !videoMode && imageStreamEnabled;
      const now = new Date().toISOString();
      const conversationId = targetConversation?.id ?? createId();
      const turnId = createId();
      const draftTurn: ImageTurn = {
        id: turnId,
        prompt,
        studioAgent: useSmartContext ? {
          model: contextTextModel,
          reasoningEffort: agentChoice.value,
          tokenName: nextTokenNameForModel("text", contextTextModel),
          runId: `${turnId}-agent`,
        } : undefined,
        model: effectiveModel,
        mode: effectiveImageMode,
        referenceImages: videoMode || usesReferenceImages(effectiveImageMode) ? referenceImages : [],
        count: requestedCount,
        size: videoMode ? normalizedVideoTurnFields?.size || currentImageSize : currentImageSize,
        sizeSelection: currentImageSizeSelection,
        imageOptions: isGPTImage2(effectiveModel) || googleImageCapabilities(effectiveModel).enabled ? imageOptions : undefined,
        quality: effectiveImageQuality === "auto" ? undefined : effectiveImageQuality,
        outputFormat: effectiveOutputFormat,
        outputCompression: effectiveOutputCompression,
        apiMode: videoMode ? undefined : imageAPIMode,
        imageSystemPrompt: videoMode ? undefined : (imageGenerationPreferences.system_prompt || undefined),
        stream: effectiveImageStream,
        partialImages: effectiveImageStream ? normalizedImagePartialImages(Number(imagePartialImages)) : 0,
        responseFormatB64JSON: videoMode ? undefined : imageResponseFormatB64JSON,
        codexCLICompatibility: videoMode ? undefined : imageCodexCLICompatibility,
        videoDraft: videoMode && videoDraft && videoSupportsDraft(effectiveModel) || undefined,
        videoParameters: videoMode ? normalizedVideoTurnFields?.videoParameters : undefined,
        videoSeconds: videoMode ? normalizedVideoTurnFields?.videoSeconds ?? selectedVideoSeconds : undefined,
        videoResolution: videoMode ? normalizedVideoTurnFields?.videoResolution : undefined,
        videoGenerateAudio: videoMode ? normalizedVideoTurnFields?.videoGenerateAudio : undefined,
        videoWatermark: videoMode ? normalizedVideoTurnFields?.videoWatermark : undefined,
        videoReferenceMode: videoMode ? normalizedVideoTurnFields?.videoReferenceMode : undefined,
        videoFirstFrameURL: videoMode ? normalizedVideoTurnFields?.videoFirstFrameURL : undefined,
        videoLastFrameURL: videoMode ? normalizedVideoTurnFields?.videoLastFrameURL : undefined,
        videoReferenceImageURLs: videoMode ? normalizedVideoTurnFields?.videoReferenceImageURLs : undefined,
        videoReferenceVideoURLs: videoMode ? normalizedVideoTurnFields?.videoReferenceVideoURLs : undefined,
        videoReferenceAudioURLs: videoMode ? normalizedVideoTurnFields?.videoReferenceAudioURLs : undefined,
        videoSystemPrompt: videoMode ? (imageGenerationPreferences.video_system_prompt || undefined) : undefined,
        tokenGroup: undefined,
        tokenName: nextTokenNameForModel(activeRelayTokenKind, effectiveModel) || undefined,
        visibility: defaultImageVisibility,
        images: Array.from({ length: requestedCount }, (_, index): StoredImage => {
          const imageId = `${turnId}-${index}`;
          return {
            id: imageId,
            taskId: videoMode ? `${turnId}-video-${index}` : imageTaskBatchId(turnId, index),
            taskStatus: "queued" as const,
            taskProgress: undefined,
            status: "loading" as const,
            mediaType: videoMode ? "video" as const : "image" as const,
            visibility: defaultImageVisibility,
          };
        }),
        createdAt: now,
        status: "queued",
      };

      if (models.length > 1) {
        draftTurn.imageTargets = models.map((model, index) => {
          const tokenName = index ? nextTokenNameForModel("image", model) : draftTurn.tokenName;
          return comparisonImageTarget(draftTurn, model, tokenName, imageSnapToMultiple16);
        });
        draftTurn.images.forEach((image, index) => { image.model = models[index % models.length]; });
      }
      const submittedWorkbench = currentWorkbench.current;
      const baseConversation: ImageConversation = targetConversation
        ? {
            ...targetConversation,
            updatedAt: now,
            turns: [...targetConversation.turns, draftTurn],
          }
        : {
            id: conversationId,
            title: buildConversationTitle(prompt),
            createdAt: now,
            updatedAt: now,
            turns: [draftTurn],
            workbench: submittedWorkbench,
            composerMode: videoMode ? "video" : "image",
          };

      draftProgressTarget = { conversationId, turnId };
      updateTurnProgress(conversationId, turnId, {
        message: "正在创建本地记录",
        detail: "正在保存提示词和生成参数",
        startedAt: Date.parse(now),
      });
      turnModelDrafts.current.set(turnId, modelDraft);
      const draftPersisted = await updateConversation(conversationId, (current) => {
        if (current && (isImageConversationHistorySummaryOnly(current) || (imageConversationHasActiveTurn(current) && !editingResult))) {
          throw new Error("会话正在同步或生成，请稍后再发送");
        }
        return current
          ? { ...current, workbench: submittedWorkbench, composerMode: videoMode ? "video" : "image", updatedAt: now, turns: [...current.turns, draftTurn] }
          : baseConversation;
      }, { persist: "durable" });
      if (!draftPersisted) {
        turnModelDrafts.current.delete(turnId);
        clearTurnProgress(conversationId, turnId);
        return;
      }
      const composerUnchanged = (Object.keys(submittedComposerState) as (keyof typeof submittedComposerState)[])
        .every((key) => composerSubmissionStateRef.current[key] === submittedComposerState[key]);
      if (composerUnchanged) {
        setSelectedConversationId(conversationId);
        if (currentSelectionChanged && currentSelection) {
          setImageCustomWidth(currentSelection.customWidth);
          setImageCustomHeight(currentSelection.customHeight);
        }
        if (videoMode) {
          setImagePrompt("");
        } else {
          clearComposerInputs();
        }
      }
      void runConversationQueue(conversationId);
    } catch (error) {
      if (draftProgressTarget) {
        turnModelDrafts.current.delete(draftProgressTarget.turnId);
        clearTurnProgress(draftProgressTarget.conversationId, draftProgressTarget.turnId);
      }
      if (pageActiveRef.current) {
        toast.error(formatCreationTaskError(error, "提交任务失败"));
      }
    } finally {
      isSubmitDispatchingRef.current = false;
      if (pageActiveRef.current) setIsSubmitDispatching(false);
    }
  };

  const selectedImageModels = [imageModel, ...additionalModels];
  const nativeConversation = selectedImageModels.some(model => usesNativeGeminiImageConversation(model, composerMode));
  const isEmptyWorkspace = !displayedConversation && !isLoadingHistory && !historyError && !selectedConversationNeedsDetail;

  return (
    <>
      <div data-image-workbench-layout aria-label="创作台" className={cn("relative grid h-full min-h-0 w-full grid-cols-1 overflow-hidden [--studio-sidebar-width:14.5rem] transition-[grid-template-columns] duration-200 ease-out motion-reduce:transition-none lg:grid-cols-[0px_minmax(0,1fr)] xl:[--studio-sidebar-width:15.5rem]", sidebarOpen && "lg:grid-cols-[var(--studio-sidebar-width)_minmax(0,1fr)]")}>
        <div id="studio-conversation-sidebar" data-studio-sidebar aria-hidden={!sidebarOpen} inert={!sidebarOpen} className="hidden h-full min-h-0 overflow-hidden lg:block">
          <div className={cn("h-full w-(--studio-sidebar-width) border-r px-3 pt-2 pb-3 transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none", !sidebarOpen && "-translate-x-3 opacity-0")}>

          <ImageSidebar
            conversations={conversations}
            isLoadingHistory={isLoadingHistory}
            historyError={historyError}
            onRetryHistory={retryHistory}
            isLoadingMoreHistory={isLoadingMoreHistory}
            hasMoreHistory={hasMoreHistory}
            selectedConversationId={selectedConversationId}
            onCreateDraft={handleCreateDraft}
            onClearHistory={openClearHistoryConfirm}
            onSelectConversation={setSelectedConversationId}
            onDeleteConversation={openDeleteConversationConfirm}
            onLoadMore={handleLoadMoreHistory}
            pinnedIds={sidebar.pinnedIds}
            unreadIds={sidebar.unreadIds}
            onTogglePin={sidebar.togglePin}
            onRenameConversation={openRenameConversation}
          />
          </div>
        </div>

        <Dialog open={renamingConversation !== null} onOpenChange={(open) => { if (!open && !renameBusy) setRenamingConversation(null); }}>
          <DialogContent showCloseButton={!renameBusy}>
            <form onSubmit={(event) => { event.preventDefault(); void handleRenameConversation(); }}>
              <DialogHeader>
                <DialogTitle>重命名会话</DialogTitle>
                <DialogDescription>为这段创作起一个容易找到的名字。</DialogDescription>
              </DialogHeader>
              <Field className="my-5">
                <FieldLabel htmlFor="conversation-title">会话标题</FieldLabel>
                <Input id="conversation-title" value={renameTitle} disabled={renameBusy} onChange={(event) => setRenameTitle(event.target.value)} aria-invalid={Boolean(renameError)} aria-describedby={renameError ? "conversation-title-error" : undefined} />
                {renameError ? <FieldError id="conversation-title-error">{renameError}</FieldError> : null}
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={renameBusy} onClick={() => setRenamingConversation(null)}>取消</Button>
                <Button type="submit" disabled={renameBusy || !renameTitle.trim()}>{renameBusy ? <Spinner /> : null}保存</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={isHistoryOpen} onOpenChange={setIsHistoryOpen}>
          <DialogContent className="flex h-[min(82dvh,760px)] w-[92vw] max-w-[460px] flex-col overflow-hidden sm:max-w-[460px]">
            <DialogHeader>
              <DialogTitle>历史记录</DialogTitle>
              <DialogDescription className="sr-only">查找和管理创作会话。</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 px-4 pb-4 sm:px-6">
              <ImageSidebar
                conversations={conversations}
                isLoadingHistory={isLoadingHistory}
                historyError={historyError}
                onRetryHistory={retryHistory}
                isLoadingMoreHistory={isLoadingMoreHistory}
                hasMoreHistory={hasMoreHistory}
                selectedConversationId={selectedConversationId}
                onCreateDraft={() => {
                  handleCreateDraft();
                  setIsHistoryOpen(false);
                }}
                onClearHistory={openClearHistoryConfirm}
                onSelectConversation={(id) => {
                  setSelectedConversationId(id);
                  setIsHistoryOpen(false);
                }}
                onDeleteConversation={openDeleteConversationConfirm}
                onLoadMore={handleLoadMoreHistory}
                pinnedIds={sidebar.pinnedIds}
                unreadIds={sidebar.unreadIds}
                onTogglePin={sidebar.togglePin}
                onRenameConversation={openRenameConversation}
                hideActionButtons
              />
            </div>
          </DialogContent>
        </Dialog>

        {editingTurnDraft ? (
          <Dialog open onOpenChange={(open) => (!open ? closeEditingTurnDialog() : null)}>
            <DialogContent
              showCloseButton={editReferenceUploadPendingCount === 0}
              aria-busy={editReferenceUploadPendingCount > 0}
              onEscapeKeyDown={(event) => {
                if (editReferenceUploadPendingCount > 0) {
                  event.preventDefault();
                }
              }}
              onPointerDownOutside={(event) => {
                if (editReferenceUploadPendingCount > 0) {
                  event.preventDefault();
                }
              }}
              className="flex max-h-[88dvh] w-[min(92vw,560px)] flex-col overflow-hidden sm:max-w-none"
            >
              <DialogHeader>
                <DialogTitle>编辑消息</DialogTitle>
                <DialogDescription>
                  修改后保存，或重新生成这一轮。
                </DialogDescription>
              </DialogHeader>
              <ScrollArea data-slot="dialog-body" className="min-h-0 flex-1" contentClassName="grid gap-4 px-1 py-1">
                <Field>
                  <FieldLabel className="sr-only" htmlFor="edit-generation-prompt">提示词</FieldLabel>
                  <PromptInput>
                    <InputGroupTextarea
                      id="edit-generation-prompt"
                      rows={4}
                      value={editingTurnDraft.prompt}
                      onChange={(event) => setEditingTurnDraft((current) => current ? { ...current, prompt: event.target.value } : current)}
                      className="min-h-28 max-h-56 resize-y"
                    />
                    <PromptInputFooter className="flex-col items-stretch gap-2">
                      {editingTurnDraft.mode !== "chat" && editingTurnDraft.referenceImages.length > 0 ? (
                        <ScrollArea className="max-h-28 w-full" contentClassName="flex flex-wrap gap-2 p-1" aria-label="本轮参考图">
                          {editingTurnDraft.referenceImages.map((image, index) => (
                            <Attachment key={`${image.name}-${index}`} size="xs" className="min-w-0 max-w-48 flex-nowrap">
                              <AttachmentMedia variant="image">
                                <AuthenticatedImage src={image.dataUrl} alt={image.name || `参考图 ${index + 1}`} className="size-full object-cover" placeholderClassName="min-h-0" />
                              </AttachmentMedia>
                              <AttachmentContent>
                                <AttachmentTitle>{image.name || `参考图 ${index + 1}`}</AttachmentTitle>
                              </AttachmentContent>
                              <AttachmentTrigger
                                data-tooltip={image.name || `参考图 ${index + 1}`}
                                aria-label={`预览参考图 ${image.name || index + 1}`}
                                onClick={() => openLightbox(editingTurnDraft.referenceImages.map((item, itemIndex) => ({ id: `${item.name}-${itemIndex}`, src: item.dataUrl })), index)}
                              />
                              <AttachmentActions>
                                <AttachmentAction aria-label={`移除参考图 ${image.name || index + 1}`} disabled={editReferenceUploadPendingCount > 0} onClick={() => handleRemoveEditReferenceImage(index)}>
                                  <X />
                                </AttachmentAction>
                              </AttachmentActions>
                            </Attachment>
                          ))}
                        </ScrollArea>
                      ) : null}
                      <div className="flex min-w-0 items-center gap-2">
                        {editingTurnDraft.mode !== "chat" ? <>
                          <input
                            ref={editFileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            multiple
                            disabled={editReferenceUploadPendingCount > 0}
                            className="hidden"
                            onChange={(event) => { void handleEditReferenceImageChange(Array.from(event.target.files || [])); }}
                          />
                          <InputGroupButton
                            type="button"
                            size="sm"
                            disabled={editReferenceUploadPendingCount > 0}
                            aria-label={editReferenceUploadPendingCount > 0 ? "上传中" : "上传图片"}
                            onClick={() => editFileInputRef.current?.click()}
                          >
                            {editReferenceUploadPendingCount > 0 ? <Spinner /> : <PaperclipIcon />}
                            <span className="hidden sm:inline">{editReferenceUploadPendingCount > 0 ? "上传中" : "参考图"}</span>
                          </InputGroupButton>
                        </> : null}
                        <div className="ml-auto min-w-0 flex-1 max-w-64">
                          <FieldLabel className="sr-only" htmlFor="edit-generation-model">模型</FieldLabel>
                          <ModelPicker priceKind="image" id="edit-generation-model" label="编辑图片模型"
                            value={editingTurnDraft.model} options={editingTurnModelOptions}
                            disabled={editReferenceUploadPendingCount > 0}
                            isModelDisabled={(value) => editingTurnDraft.referenceImages.length > 0 && !imageWorkbenchAcceptsReferenceImages(value)}
                            onValueChange={(value) => setEditingTurnDraft((current) => current && isImageModel(value) ? { ...current, model: value } : current)} />
                        </div>
                      </div>
                    </PromptInputFooter>
                  </PromptInput>
                </Field>

                <Collapsible data-edit-generation-parameters>
                  <div className="flex flex-wrap items-center justify-end gap-3">
                    {editingTurnDraft.useSmartContext !== undefined && !usesNativeGeminiImageConversation(editingTurnDraft.model, editingTurnDraft.mode) ? (
                      <Field orientation="horizontal" className="min-w-0 flex-1">
                        <FieldContent>
                          <FieldLabel htmlFor="edit-smart-context">使用智能生成</FieldLabel>
                          <FieldDescription>Agent 读取历史、调整参数并执行创作</FieldDescription>
                        </FieldContent>
                        <Switch id="edit-smart-context" className="self-center" checked={editingTurnDraft.useSmartContext} onCheckedChange={checked => setEditingTurnDraft(current => current ? { ...current, useSmartContext: checked } : current)} />
                      </Field>
                    ) : null}
                    {editingTurnDraft.mode !== "chat" ? (
                      <CollapsibleTrigger asChild>
                        <Button type="button" variant="outline" size="sm" aria-label="编辑生成参数">生成参数<ChevronDown /></Button>
                      </CollapsibleTrigger>
                    ) : null}
                  </div>
                  <CollapsibleContent className="pt-4">
                    {editingTurnDraft.mode !== "chat" ? (
                      <ImageSettingsPanel
                        model={editingTurnDraft.model}
                        showSize={imageWorkbenchSupportsSize(editingTurnDraft.model)}
                        value={{
                          mode: editingTurnDraft.sizeMode,
                          aspectRatio: editingTurnDraft.aspectRatio,
                          resolution: editingTurnDraft.resolution,
                          customRatio: editingTurnDraft.customRatio,
                          customWidth: editingTurnDraft.customWidth,
                          customHeight: editingTurnDraft.customHeight,
                          snapToMultiple16: imageSnapToMultiple16,
                          quality: editingTurnDraft.quality,
                          count: normalizeRequestedImageCount(editingTurnDraft.count),
                          imageOptions: editingTurnDraft.imageOptions,
                          outputFormat: editingTurnDraft.outputFormat,
                        }}
                        onChange={({ mode, count, snapToMultiple16, ...patch }) => {
                          if (snapToMultiple16 !== undefined) setImageSnapToMultiple16(snapToMultiple16);
                          setEditingTurnDraft(current => current ? {
                            ...current,
                            ...patch,
                            sizeMode: mode ?? current.sizeMode,
                            count: count === undefined ? current.count : String(count),
                          } : current);
                        }}
                      />
                    ) : null}
                  </CollapsibleContent>
                </Collapsible>
              </ScrollArea>
              <DialogFooter className="shrink-0 flex-row flex-wrap justify-end">
                <Button
                  variant="ghost"
                  disabled={editReferenceUploadPendingCount > 0}
                  onClick={closeEditingTurnDialog}
                >
                  取消
                </Button>
                <Button
                  variant="outline"
                  disabled={editReferenceUploadPendingCount > 0}
                  onClick={() => void handleSaveEditingTurn(false)}
                >
                  保存
                </Button>
                <Button
                  disabled={editReferenceUploadPendingCount > 0 || !editingDraftModelAvailable}
                  onClick={() => void handleSaveEditingTurn(true)}
                >
                  保存并重新生成
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : null}

        <section data-studio-main aria-label="创作工作区" className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
          {imageModelConfigError ? (
            <ErrorAlert className="mx-page flex w-auto items-center gap-2">
              <span className="min-w-0 flex-1 break-words">模型配置加载失败：{imageModelConfigError}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => setImageModelConfigReloadKey((value) => value + 1)}>
                <RefreshCw  />重试
              </Button>
            </ErrorAlert>
          ) : null}
          <header className="grid min-h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 border-b px-page py-1 sm:min-h-14 sm:gap-x-4 @3xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]" aria-label="当前会话">
            <div className="flex min-w-0 items-center gap-1 sm:gap-2">
              <TooltipHint content={sidebarOpen ? "收起会话侧栏" : "展开会话侧栏"}><Button variant="ghost" size="icon" className="hidden lg:inline-flex" aria-label={sidebarOpen ? "收起会话侧栏" : "展开会话侧栏"} aria-expanded={sidebarOpen} aria-controls="studio-conversation-sidebar" onClick={() => setSidebarOpen((open) => !open)}><PanelLeftClose className="size-5" /></Button></TooltipHint>
              <TooltipHint content="历史记录"><Button variant="ghost" size="icon" className="lg:hidden" aria-label={`历史记录 (${conversations.length})`} onClick={() => setIsHistoryOpen(true)}><History /></Button></TooltipHint>
              <TooltipHint content="新建对话"><Button variant="ghost" size="icon" className="lg:hidden" aria-label="新建对话" onClick={handleCreateDraft}><Plus /></Button></TooltipHint>
              {isEmptyWorkspace ? <span className="truncate text-sm font-semibold">创作台</span> : (
                <h1 className="truncate text-sm font-semibold" data-tooltip={displayedConversation?.title}>{displayedConversation?.title || "创作台"}</h1>
              )}
            </div>
            {composerMode === "image" && (
              <div className="col-span-2 row-start-2 flex min-w-0 items-center justify-center gap-2 @3xl:col-span-1 @3xl:col-start-2 @3xl:row-start-1">
                {nativeConversation ? <Badge variant="secondary">{additionalModels.length ? "含原生多轮模型 · 直接生成" : "多轮对话"}</Badge> : (
                  <Tabs
                    className="min-w-38 flex-1 @3xl:flex-none"
                    value={smartContextEnabled ? "smart" : "direct"}
                    onValueChange={value => setSmartContextEnabled(value === "smart")}
                  >
                    <StudioModeTabsList label="生成方式" className="w-full @3xl:w-48">
                      <TabsTrigger value="direct" disabled={!workbenchPreferencesReady} data-tooltip="直接使用本轮提示词和参考素材">直接生成</TabsTrigger>
                      <TabsTrigger value="smart" disabled={!workbenchPreferencesReady} data-tooltip="使用文本 Key 理解对话和参考素材，整理提示词并调整生成参数">智能生成</TabsTrigger>
                    </StudioModeTabsList>
                  </Tabs>
                )}
              </div>
            )}
            <Tabs value={composerMode} className="col-start-2 row-start-1 justify-self-end @3xl:col-start-3" onValueChange={(mode) => { if (mode === "image" || mode === "video") handleComposerModeChange(mode); }}>
              <StudioModeTabsList label="创作类型" className="w-28 min-[380px]:w-36 sm:w-46">
                <TabsTrigger value="image">
                  <ImageSquareIcon aria-hidden="true" className="hidden min-[380px]:block" />图片
                </TabsTrigger>
                <TabsTrigger value="video">
                  <Video aria-hidden="true" className="hidden min-[380px]:block" />视频
                </TabsTrigger>
              </StudioModeTabsList>
            </Tabs>
          </header>

          <ModelChangeTimeline draft={modelDraft} changes={modelChanges} onRecord={change => {
            const afterId = displayedConversation?.turns.at(-1)?.id ?? "";
            setModelChanges(current => [...(current ?? []), { ...change, afterId }]);
          }}>
          <div data-studio-workspace data-empty={isEmptyWorkspace} className={cn("flex min-h-0 flex-1 flex-col", isEmptyWorkspace && "justify-center-safe overflow-y-auto py-page [scrollbar-gutter:stable_both-edges]")}>
          {isEmptyWorkspace ? <div className="studio-column mb-4 shrink-0 sm:mb-5">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{composerMode === "video" ? "让想象，动起来" : "把想法，变成画面"}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{composerMode === "video" ? "描述一个场景，开启你的下一段故事。" : "从一句描述、一张参考图，开始新的创作。"}</p>
          </div> : null}

          {isEmptyWorkspace && modelChanges?.length ? <div className="studio-column mb-4 grid gap-3"><ModelChangeHistory /></div> : null}
          <div
            data-creation-results
            className={cn("studio-results relative min-h-0 min-w-0 flex-1", isEmptyWorkspace && "hidden")}
          >
            <Conversation key={`${session.key}:${selectedConversationId ?? "draft"}:${Boolean(displayedConversation && !displayedConversation.historySummaryOnly)}`} ref={conversationViewportRef} aria-label="创作对话" className="size-full" contentClassName="studio-column gap-5 px-0 py-4 sm:gap-6 sm:py-5">
                {!isEmptyWorkspace && <ModelChangeHistory />}
                <ImageResults
                  motionEnabled={canAccessPath(session, "/motion")}
                  conversationId={selectedConversationId}
                  selectedConversation={displayedConversation}
                  isLoadingHistory={isLoadingHistory}
                  historyError={historyError}
                  onRetryHistory={retryHistory}
                  conversationDetailError={conversationDetailId === selectedConversationId ? conversationDetailError : ""}
                  onRetryConversationDetail={retryConversationDetail}
                  progressByTurnKey={progressByTurnKey}
                  onOpenLightbox={openLightbox}
                  onReusePrompt={handleReusePrompt}
                  onContinueEdit={handleContinueEdit}
                  onReferenceVideo={handleResultDrop}
                  onMaskEdit={handleOpenMaskEdit}
                  onEditTurn={openEditTurnDialog}
                  onCancelTurn={handleCancelTurn}
                  onResumeAgent={handleResumeAgent}
                  onAgentImageReady={handleAgentImageReady}
                  onConvertVideoDraft={handleConvertVideoDraft}
                  onRetryImage={handleRetryImage}
                  onImageVisibilityChange={handleImageVisibilityChange}
                  visibilityMutatingImageKey={visibilityMutatingImageKey}
                  formatConversationTime={formatConversationTime}
                />
            </Conversation>

          </div>

          <div
            data-creation-composer
            className={cn("studio-column relative z-30 shrink-0", !isEmptyWorkspace && "pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4 [@media(max-height:540px)]:pt-1 [@media(max-height:540px)]:pb-[max(0.5rem,env(safe-area-inset-bottom))]")}
          >
            <div className="relative space-y-2">
              {submitDisabledReason && !historyError && !isLoadingHistory && !selectedConversationNeedsDetail && !selectedConversationHasActiveTurn ? (
                <Alert role="status" className="flex flex-wrap items-center gap-2">
                  {isSubmitDispatching || isLoadingHistory ? <Spinner className="size-3.5 shrink-0 animate-spin text-primary" /> : <CircleAlert className="size-3.5 shrink-0" />}
                  <span className="min-w-0 flex-1 leading-5">{submitDisabledReason}</span>
                  {activeModelRoute.status === "model-list-error" || activeModelRoute.status === "model-unavailable" ? (
                    <Button type="button" size="sm" variant="outline" onClick={refreshTokenModels}>
                      {activeModelRoute.status === "model-list-error" ? "重试连接" : "刷新模型列表"}
                    </Button>
                  ) : null}
                </Alert>
              ) : null}
              <ImageComposer
                agentModelPicker={composerMode === "image" && smartContextEnabled && !nativeConversation ? (
                  <ReasoningEffortPicker
                    label="智能生成文本模型"
                    className="ml-auto"
                    model={contextTextModel}
                    selection={{ models: contextTextModels, onModelChange: setSelectedContextModel }}
                    choice={agentChoice}
                    disabled={!workbenchPreferencesReady}
                  />
                ) : null}
                submitDisabled={Boolean(submitDisabledReason)}
                submitDisabledReason={submitDisabledReason}
                composerMode={composerMode}
                prompt={imagePrompt}
                imageCount={imageCount}
                imageModel={imageModel}
                imageModelOptions={composerModelOptions}
                imageSizeMode={imageSizeMode}
                imageAspectRatio={imageAspectRatio}
                imageResolution={imageResolution}
                imageCustomRatio={imageCustomRatio}
                imageCustomWidth={imageCustomWidth}
                imageCustomHeight={imageCustomHeight}
                imageSnapToMultiple16={imageSnapToMultiple16}
                imageOptions={imageOptions}
                imageOutputFormat={imageOutputFormat}
                onImageOptionsChange={setImageOptions}
                onImageOutputFormatChange={setImageOutputFormat}
                imageQuality={imageQuality}
                videoModel={videoModel}
                videoModelOptions={videoModelOptions}
                videoSize={videoSize}
                videoParameters={videoParameters}
                onVideoParametersChange={setVideoParameters}
                videoSeconds={videoSeconds}
                videoDraft={videoDraft}
                onVideoDraftChange={setVideoDraft}
                videoResolution={videoResolution}
                videoGenerateAudio={videoGenerateAudio}
                videoWatermark={videoWatermark}
                videoTaskCount={videoTaskCount}
                videoFirstFrameURL={videoFirstFrameURL}
                videoLastFrameURL={videoLastFrameURL}
                videoReferenceImageURLs={videoReferenceImageURLs}
                videoReferenceVideoURLs={videoReferenceVideoURLs}
                videoReferenceAudioURLs={videoReferenceAudioURLs}
                referenceImages={referenceImages}
                textareaRef={textareaRef}
                fileInputRef={fileInputRef}
                onPromptChange={setImagePrompt}
                onImageCountChange={setImageCount}
                imageModels={selectedImageModels}
                onImageModelsChange={handleImageModelsChange}
                onImageModelChange={model => handleImageModelsChange([model])}
                onImageSizeModeChange={setImageSizeMode}
                onImageAspectRatioChange={setImageAspectRatio}
                onImageResolutionChange={setImageResolution}
                onImageCustomRatioChange={setImageCustomRatio}
                onImageCustomWidthChange={setImageCustomWidth}
                onImageCustomHeightChange={setImageCustomHeight}
                onImageSnapToMultiple16Change={setImageSnapToMultiple16}
                onImageQualityChange={setImageQuality}
                onVideoModelChange={handleVideoModelChange}
                onVideoSizeChange={(value) => {
                  setVideoSize(value);
                }}
                onVideoSecondsChange={setVideoSeconds}
                onVideoResolutionChange={(value) => {
                  setVideoResolution(value);
                }}
                onVideoGenerateAudioChange={setVideoGenerateAudio}
                onVideoWatermarkChange={setVideoWatermark}
                onVideoTaskCountChange={setVideoTaskCount}
                onVideoFirstFrameURLChange={setVideoFirstFrameURL}
                onVideoLastFrameURLChange={setVideoLastFrameURL}
                videoFrameUploading={videoFrameUploading}
                onVideoFrameFileChange={handleVideoFrameFileChange}
                onVideoReferenceImageURLsChange={(value) => {
                  setVideoReferenceImageURLs(value);
                }}
                onVideoReferenceVideoURLsChange={(value) => {
                  setVideoReferenceVideoURLs(value);
                }}
                onVideoReferenceAudioURLsChange={(value) => {
                  videoReferenceAudioURLsRef.current = value;
                  setVideoReferenceAudioURLs(value);
                }}
                videoReferenceUploading={videoReferenceUploading}
                onVideoReferenceFileChange={handleVideoReferenceFileChange}
                audioReferenceUploading={audioReferenceUploading}
                onAudioReferenceFileChange={handleAudioReferenceFileChange}
                onSubmit={handleSubmit}
                onOpenPromptMarket={target => setMarketTarget(target ?? "prompt")}
                onResultDrop={handleResultDrop}
                onReferenceImageChange={handleReferenceImageChange}
                onRemoveReferenceImage={handleRemoveReferenceImage}
              />
            </div>
          </div>
          {isEmptyWorkspace ? <section data-studio-suggestions aria-label={composerMode === "video" ? "视频灵感" : "图片灵感"} className="studio-column mt-6 shrink-0 sm:mt-8">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold">{composerMode === "video" ? "试试这些场景" : "从灵感开始"}</h2>
              <Button variant="ghost" size="sm" onClick={() => setMarketTarget("prompt")}><span>素材库</span><BooksIcon /></Button>
            </div>
            {composerMode === "video" ? <div className="grid grid-cols-1 gap-section sm:grid-cols-3">
              {[
                { title: "电影感运镜", prompt: "黄昏的海边，一位旅人缓缓走向海岸，镜头从背后平稳推进，暖色逆光，海风轻轻吹动衣角，电影质感。" },
                { title: "产品展示", prompt: "一瓶香水置于石质台面上，镜头缓慢环绕，柔和的自然光透过玻璃瓶身，水面反光轻轻流动，简洁高级的产品短片。" },
                { title: "自然风景", prompt: "山谷中的晨雾缓缓散去，阳光穿过树林，镜头平稳升高，展现远处的群山与河流，安静自然的氛围。" },
              ].map((idea) => <Suggestion size="default" key={idea.title} suggestion={idea.prompt} className="h-auto min-h-20 items-start justify-start gap-3 whitespace-normal p-4 text-left sm:min-h-32 sm:flex-col" onClick={() => { setImagePrompt(idea.prompt); textareaRef.current?.focus(); }} aria-label={`使用视频灵感：${idea.title}`}>
                <Video className="shrink-0" />
                <span className="flex min-w-0 flex-col gap-2"><span className="text-sm font-medium">{idea.title}</span><span className="line-clamp-2 text-xs leading-5 text-muted-foreground">{idea.prompt}</span></span>
              </Suggestion>)}
            </div> : <div className="grid grid-cols-1 gap-section sm:grid-cols-3">
              {IMAGE_PROMPT_PRESETS.map((preset) => <Suggestion size="default" key={preset.id} suggestion={preset.prompt} className="h-auto w-full items-stretch justify-start gap-0 overflow-hidden whitespace-normal p-0 text-left sm:flex-col" onClick={() => void handleApplyPromptPreset(preset)} aria-label={`套用预设：${preset.title}`}>
                <img src={preset.previewSrc} alt="" loading="lazy" className="h-24 w-20 shrink-0 self-center object-cover sm:h-32 sm:w-full" />
                <span className="flex min-w-0 flex-col justify-center gap-1 p-3 sm:p-4"><span className="text-sm font-semibold">{preset.title}</span><span className="line-clamp-2 text-xs leading-5 text-muted-foreground">{preset.hint}</span></span>
              </Suggestion>)}
            </div>}
          </section> : null}
          </div>
          </ModelChangeTimeline>
        </section>
      </div>

      <ImagePromptMarket
        open={marketTarget !== null}
        destination={selectedConversationId ? `当前对话 · ${selectedConversation?.title || "未命名对话"}` : "当前草稿"}
        imagePicker={marketTarget && marketTarget !== "prompt" ? {
          target: ({ first: "首帧", last: "尾帧", reference: "参考图" } as const)[marketTarget],
          onPick: pickMarketImage,
        } : undefined}
        onOpenChange={open => { if (!open) { promptApplyRequestIdRef.current++; setMarketTarget(null); } }}
        referenceError={marketReferenceError}
        onApplyPrompt={handleApplyMarketPrompt}
      />

      {maskEdit ?
        <WorkbenchMaskDialog
          sourceURL={maskEdit.sourceURL}
          open
          busy={maskEditBusy}
          model={maskEdit.model}
          models={imageCreationModelOptions.filter((option) => imageWorkbenchAcceptsReferenceImages(option.value)).map((option) => option.value)}
          onModelChange={(model) => setMaskEdit((current) => current ? { ...current, model } : null)}
          onClose={() => { if (!maskOperationRef.current) setMaskEdit(null); }}
          onConfirm={handleMaskEdit}
        />
      : null}
      <ImageLightbox
        images={lightboxImages}
        currentIndex={lightboxIndex}
        open={lightboxOpen}
        onOpenChange={setLightboxOpen}
        onIndexChange={setLightboxIndex}
      />

      <RelayTokenRequiredDialog
        kind={relayTokenDialogKind || "image"}
        open={relayTokenDialogKind !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRelayTokenDialogKind(null);
          }
        }}
      />

      {publishImageTarget ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setPublishImageTarget(null); }}
          title="公开图片"
          description="图片将加入公开图库，默认只公开成品图。"
          confirmLabel="确认公开"
          busy={visibilityMutatingImageKey !== ""}
          onConfirm={() => void handleConfirmPublishImage()}
        >
          <FieldGroup className="gap-2">
            <FieldLabel htmlFor="publish-prompt">
              <Field orientation="horizontal" className="gap-3">
                <Checkbox
                  id="publish-prompt"
                  aria-labelledby="publish-prompt-title"
                  aria-describedby="publish-prompt-description"
                  checked={publishRecipeOptions.sharePromptParameters}
                  disabled={Boolean(visibilityMutatingImageKey)}
                  onCheckedChange={(checked) =>
                    setPublishRecipeOptions({
                      sharePromptParameters: checked === true,
                      shareReferenceImages: checked === true && publishRecipeOptions.shareReferenceImages,
                    })
                  }
                />
                <FieldContent>
                  <FieldTitle id="publish-prompt-title">公开提示词和生成参数</FieldTitle>
                  <FieldDescription id="publish-prompt-description" className="text-xs">
                    他人可复用原始提示词、模型、尺寸和输出设置。
                  </FieldDescription>
                </FieldContent>
              </Field>
            </FieldLabel>
            <FieldLabel htmlFor="publish-references">
              <Field orientation="horizontal" className="gap-3" data-disabled={!publishRecipeOptions.sharePromptParameters || undefined}>
                <Checkbox
                  id="publish-references"
                  aria-labelledby="publish-references-title"
                  aria-describedby="publish-references-description"
                  checked={publishRecipeOptions.shareReferenceImages}
                  disabled={!publishRecipeOptions.sharePromptParameters || Boolean(visibilityMutatingImageKey)}
                  onCheckedChange={(checked) =>
                    setPublishRecipeOptions((current) => ({ ...current, shareReferenceImages: checked === true }))
                  }
                />
                <FieldContent>
                  <FieldTitle id="publish-references-title">公开原始参考图</FieldTitle>
                  <FieldDescription id="publish-references-description" className="text-xs">
                    {publishRecipeOptions.sharePromptParameters
                      ? "他人可查看并复用参考图，未勾选则使用成品图。"
                      : "请先勾选「公开提示词和生成参数」。"}
                  </FieldDescription>
                </FieldContent>
              </Field>
            </FieldLabel>
          </FieldGroup>
        </ConfirmDialog>
      ) : null}

      {deleteConfirm ? (
        <ConfirmDialog
        open
        onOpenChange={(open) => (!open ? setDeleteConfirm(null) : null)}
        title={deleteConfirmTitle}
        description={<>{deleteConfirmDescription}</>}
        confirmLabel="确认删除"
        destructive
        onConfirm={() => void handleConfirmDelete()}
      />
      ) : null}
    </>
  );
}

export default function ImagePage() {
  const { isCheckingAuth, session } = useAuthGuard(undefined, "/studio");

  if (isCheckingAuth || !session) {
    return (
      <PageLoading label="正在加载创作台" />
    );
  }

  return <ImagePageContent key={session.key} session={session} />;
}
