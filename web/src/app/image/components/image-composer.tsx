"use client";
import { useImageEstimate } from "@/lib/use-model-prices";
import { LoadingState } from "@/components/ui/loading-state";

import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { PromptInput, PromptInputFooter, PromptInputSubmit } from "@/components/ai-elements/prompt-input";

import { VideoCameraIcon } from "@phosphor-icons/react/dist/csr/VideoCamera";
import { WaveformIcon } from "@phosphor-icons/react/dist/csr/Waveform";



import type { ImageGenerationOptions } from "@/lib/image-generation-options";
import type { ImageOutputFormat } from "@/lib/api";
import { ArrowUpIcon as ArrowUp } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { ImageSquareIcon as ImagePlus } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { LinkIcon as Link2 } from "@phosphor-icons/react/dist/csr/Link";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { SlidersHorizontalIcon as SlidersHorizontal } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { ImageLightbox } from "@/components/image-lightbox";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentGroup, AttachmentMedia, AttachmentTrigger, AttachmentContent, AttachmentTitle } from "@/components/ui/attachment";
import {
  ImageSettingsPanel,
  type ImageSettingsValue,
} from "@/components/generation/image-settings-panel";
import {
  VideoSettingsPanel, VideoSettingsSections, type VideoSettingsSection,
  type VideoSettingsValue,
} from "@/components/generation/video-settings-panel";
import {
  ImageParameterLabel,
} from "@/components/generation/image-parameter-ui";
import { Button } from "@/components/ui/button";
import { ReferenceFileUpload } from "@/components/generation/reference-file-upload";
import { ReferenceMediaCard } from "@/components/generation/reference-media-card";

import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea , InputGroupInput } from "@/components/ui/input-group";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import {
  imageWorkbenchAcceptsReferenceImages,
  type ImageAspectRatio,
  type ImageResolution,
  type ImageSizeMode,
} from "@/lib/image-options";
import {
  type ImageModel,
  type ImageQuality,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { isPublicReferenceURL } from "@/lib/public-reference-url";
import { supportsVideoFrameReferences, videoWorkbenchMaterialSections, videoWorkbenchReferenceLimits } from "@/lib/video-model-capabilities";
import { videoContractUIState, videoModelContract } from "@/lib/video-model-contracts";
import { STUDIO_RESULT_DRAG_TYPE } from "../studio-task-results";
import { CreationModelSelector } from "./creation-model-selector";

type ImageComposerProps = {
  agentModelPicker: ReactNode;
  composerMode: "chat" | "image" | "video";
  prompt: string;
  imageCount: string;
  imageModel: ImageModel;
  imageModels: string[];
  onImageModelsChange: (models: string[]) => void;
  imageModelOptions: ReadonlyArray<{ value: ImageModel; label: string }>;
  imageSizeMode: ImageSizeMode;
  imageAspectRatio: ImageAspectRatio;
  imageResolution: ImageResolution;
  imageCustomRatio: string;
  imageCustomWidth: string;
  imageCustomHeight: string;
  imageSnapToMultiple16: boolean;
  imageQuality: "" | ImageQuality;
  imageOptions?: ImageGenerationOptions;
  imageOutputFormat: ImageOutputFormat;
  onImageOptionsChange: (options: ImageGenerationOptions) => void;
  onImageOutputFormatChange: (format: ImageOutputFormat) => void;
  videoModel: string;
  videoModelOptions: ReadonlyArray<{ value: string; label: string }>;
  videoSize: string;
  videoParameters?: import("@/lib/video-model-contracts").VideoParameterValues;
  onVideoParametersChange?: (parameters: import("@/lib/video-model-contracts").VideoParameterValues) => void;
  videoSeconds: string;
  videoResolution: string;
  videoGenerateAudio: boolean;
  videoDraft?: boolean;
  onVideoDraftChange?: (value: boolean) => void;
  videoWatermark: boolean;
  videoTaskCount: number;
  videoFirstFrameURL: string;
  videoLastFrameURL: string;
  videoReferenceImageURLs: string[];
  videoReferenceVideoURLs: string[];
  videoReferenceAudioURLs: string[];
  referenceImages: Array<{ name: string; dataUrl: string }>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onPromptChange: (value: string) => void;
  onImageCountChange: (value: string) => void;
  onImageModelChange: (value: ImageModel) => void;
  onImageSizeModeChange: (value: ImageSizeMode) => void;
  onImageAspectRatioChange: (value: ImageAspectRatio) => void;
  onImageResolutionChange: (value: ImageResolution) => void;
  onImageCustomRatioChange: (value: string) => void;
  onImageCustomWidthChange: (value: string) => void;
  onImageCustomHeightChange: (value: string) => void;
  onImageSnapToMultiple16Change: (value: boolean) => void;
  onImageQualityChange: (value: "" | ImageQuality) => void;
  onVideoModelChange: (value: string) => void;
  onVideoSizeChange: (value: string) => void;
  onVideoSecondsChange: (value: string) => void;
  onVideoResolutionChange: (value: string) => void;
  onVideoGenerateAudioChange: (value: boolean) => void;
  onVideoWatermarkChange: (value: boolean) => void;
  onVideoTaskCountChange: (value: number) => void;
  onVideoFirstFrameURLChange: (value: string) => void;
  onVideoLastFrameURLChange: (value: string) => void;
  videoFrameUploading: "first" | "last" | null;
  onVideoFrameFileChange: (slot: "first" | "last", file: File) => void | Promise<void>;
  onVideoReferenceImageURLsChange: (value: string[]) => void;
  onVideoReferenceVideoURLsChange: (value: string[]) => void;
  onVideoReferenceAudioURLsChange: (value: string[]) => void;
  videoReferenceUploading: boolean;
  onVideoReferenceFileChange: (file: File) => void | Promise<void>;
  audioReferenceUploading: boolean;
  onAudioReferenceFileChange: (file: File) => void | Promise<void>;
  submitDisabled?: boolean;
  submitDisabledReason?: string;
  onSubmit: () => void | Promise<void>;
  onOpenPromptMarket: (target?: "first" | "last" | "reference") => void;
  onResultDrop: (key: string) => void;
  onReferenceImageChange: (files: File[]) => void | Promise<void>;
  onRemoveReferenceImage: (index: number) => void;
};

type PendingReferenceImage = {
  id: string;
  name: string;
  dataUrl: string;
};

type DisplayReferenceImage = {
  id: string;
  name: string;
  dataUrl: string;
  storedIndex: number | null;
  uploading: boolean;
};

function MediaReferencePicker({ kind, values, max, disabled, uploading, onChange, onRemove, children }: { kind: "video" | "audio"; values: string[]; max: number; disabled: boolean; uploading: boolean; onChange: (file: File) => void | Promise<void>; onRemove: (index: number) => void; children: ReactNode }) {
  const label = kind === "video" ? "参考视频" : "参考音频";
  const Icon = kind === "video" ? VideoCameraIcon : WaveformIcon;
  return <section className="grid min-w-0 content-start gap-2">
    <div className="flex min-h-7 flex-wrap items-center justify-between gap-1">
      <ImageParameterLabel help={kind === "video" ? "参考动作、运镜，或编辑、延长已有片段，具体取决于模型。支持 MP4 / MOV，单个最大 50 MiB。" : "用于声音参考，台词写在提示词中。支持 MP3 / WAV，单个最大 15 MiB。"}>{label}</ImageParameterLabel>
      <span className="text-xs text-muted-foreground tabular-nums">{values.length}/{max}</span>
    </div>
    <AttachmentGroup className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.25rem),1fr))] gap-2 overflow-x-visible py-0">
      {values.map((value, index) => <ReferenceMediaCard thumbnailOnly key={`${value}-${index}`} kind={kind} src={value} label={`${label} ${index + 1}`} removeDisabled={disabled} onRemove={() => onRemove(index)} />)}
      <ReferenceFileUpload
        label={`上传${label}`}
        showLabel={false} showHint={false} icon={<Icon className="size-5" />}
        accept={kind === "video" ? "video/mp4,video/quicktime,.mp4,.mov" : "audio/mpeg,audio/wav,.mp3,.wav"}
        hint={kind === "video" ? "MP4 / MOV · 最大 50 MiB" : "MP3 / WAV · 最大 15 MiB"}
        loading={uploading} disabled={disabled} remaining={max - values.length}
        onFiles={async files => { await Promise.all(files.map(file => onChange(file))); }}
      />
    </AttachmentGroup>
    {children}
  </section>;
}

function PublicReferenceURLList({ label, values, max, disabled = false, showValues = true, onChange }: { label: string; values: string[]; max: number; disabled?: boolean; showValues?: boolean; onChange: (values: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const populated = values.map((value, index) => ({ value: value.trim(), index })).filter((item) => item.value);
  const add = () => {
    const value = draft.trim();
    if (disabled || !isPublicReferenceURL(value) || populated.length >= max) return;
    onChange([...values.filter((item) => item.trim()), value]);
    setDraft("");
  };
  return (
    <div className="space-y-1.5">
      <InputGroup className="min-w-0">
        <InputGroupAddon><Link2 /></InputGroupAddon>
        <InputGroupInput type="url" value={draft} placeholder={`${label}公网 URL`} disabled={disabled || max === 0 || populated.length >= max} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} className="min-w-0 flex-1 px-1.5" aria-label={`${label}公网 URL`} />
        <TooltipButton type="button" variant="ghost" size="icon-xs" tooltip={`添加${label} URL`} aria-label={`添加${label} URL`} disabled={disabled || !isPublicReferenceURL(draft.trim()) || populated.length >= max} onClick={add} className="flex shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-60"><Plus  /></TooltipButton>
      </InputGroup>
      {showValues && populated.length ? <AttachmentGroup className="flex-col gap-1 overflow-x-visible">{populated.map(({ value, index }) => <Attachment key={`${value}-${index}`} size="xs" className="w-full">
        <AttachmentMedia><Link2 /></AttachmentMedia><AttachmentContent><TooltipHint content={value}><AttachmentTitle>{value}</AttachmentTitle></TooltipHint></AttachmentContent>
        <AttachmentActions><AttachmentAction disabled={disabled} onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))} aria-label={`移除${label} URL ${index + 1}`}><X /></AttachmentAction></AttachmentActions>
      </Attachment>)}</AttachmentGroup> : null}
    </div>
  );
}

function VideoFramePicker({ slot, label, value, disabled, uploading, linksOpen, onFileChange, onURLChange, onPick }: {
  onPick: (slot: "first" | "last") => void;
  linksOpen: boolean;
  slot: "first" | "last";
  label: string;
  value: string;
  disabled: boolean;
  uploading: boolean;
  onFileChange: (slot: "first" | "last", file: File) => void | Promise<void>;
  onURLChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-1"><ImageParameterLabel help={slot === "first" ? "指定视频的起始画面，在提示词中描述后续动作；不保证人物全程不变。" : "指定视频的结束画面，在提示词中描述衔接动作；动作跨度需符合时长。"}>{label}</ImageParameterLabel>
        <TooltipButton type="button" tooltip={`从素材库选择${label}`} aria-label={`从素材库选择${label}`} disabled={disabled || uploading} onClick={() => onPick(slot)}><BooksIcon /></TooltipButton>
      </div>
      {value ? <ReferenceMediaCard thumbnailOnly kind="image" src={value} label={label} removeDisabled={disabled} onRemove={() => onURLChange("")} /> : <ReferenceFileUpload showLabel={false} showHint={false} icon={<ImagePlus className="size-5" />} label={`上传${label}`} hint="PNG / JPG / WebP" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" loading={uploading} disabled={disabled} onFiles={async files => { await onFileChange(slot, files[0]); }} />}
      {linksOpen && <PublicReferenceURLList showValues={false} label={label} values={value ? [value] : []} max={1} disabled={disabled || uploading} onChange={(values) => onURLChange(values[0] || "")} />}
    </div>
  );
}

const IMAGE_FILE_EXTENSION_PATTERN = /\.(jpeg|jpg|png|webp)$/i;
const IMAGE_FILE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function isImageFile(file: File) {
  const mimeType = file.type.trim().toLowerCase().split(";", 1)[0];
  return IMAGE_FILE_MIME_TYPES.has(mimeType) ||
    ((mimeType === "" || mimeType === "application/octet-stream") && IMAGE_FILE_EXTENSION_PATTERN.test(file.name));
}

function getImageFiles(files: FileList | File[]) {
  return Array.from(files).filter(isImageFile);
}

function hasDraggedFiles(dataTransfer: DataTransfer) {
  return Array.from(dataTransfer.types).includes("Files");
}

function acceptsReferenceDrag(dataTransfer: DataTransfer, acceptsFiles: boolean) {
  if (dataTransfer.types.includes(STUDIO_RESULT_DRAG_TYPE)) return true;
  if (!acceptsFiles || !hasDraggedFiles(dataTransfer)) {
    return false;
  }

  const items = Array.from(dataTransfer.items);
  if (items.length === 0) {
    return true;
  }

  return items.some((item) => {
    const mimeType = item.type.trim().toLowerCase().split(";", 1)[0];
    return item.kind === "file" && (mimeType === "" || IMAGE_FILE_MIME_TYPES.has(mimeType));
  });
}

export function ImageComposer({
  agentModelPicker,
  composerMode,
  prompt,
  imageCount,
  imageModel,
  imageModelOptions, imageModels, onImageModelsChange,
  imageSizeMode,
  imageAspectRatio,
  imageResolution,
  imageCustomRatio,
  imageCustomWidth,
  imageCustomHeight,
  imageSnapToMultiple16,
  imageQuality,
  imageOptions, imageOutputFormat, onImageOptionsChange, onImageOutputFormatChange,
  videoModel,
  videoModelOptions,
  videoSize,
  videoParameters,
  onVideoParametersChange,
  videoSeconds,
  videoResolution,
  videoGenerateAudio,
  videoDraft,
  onVideoDraftChange,
  videoWatermark,
  videoTaskCount,
  videoFirstFrameURL,
  videoLastFrameURL,
  videoReferenceImageURLs,
  videoReferenceVideoURLs,
  videoReferenceAudioURLs,
  referenceImages,
  textareaRef,
  fileInputRef,
  onPromptChange,
  onImageCountChange,
  onImageModelChange,
  onImageSizeModeChange,
  onImageAspectRatioChange,
  onImageResolutionChange,
  onImageCustomRatioChange,
  onImageCustomWidthChange,
  onImageCustomHeightChange,
  onImageSnapToMultiple16Change,
  onImageQualityChange,
  onVideoModelChange,
  onVideoSizeChange,
  onVideoSecondsChange,
  onVideoResolutionChange,
  onVideoGenerateAudioChange,
  onVideoWatermarkChange,
  onVideoTaskCountChange,
  onVideoFirstFrameURLChange,
  onVideoLastFrameURLChange,
  videoFrameUploading,
  onVideoFrameFileChange,
  onVideoReferenceImageURLsChange,
  onVideoReferenceVideoURLsChange,
  onVideoReferenceAudioURLsChange,
  videoReferenceUploading,
  onVideoReferenceFileChange,
  audioReferenceUploading,
  onAudioReferenceFileChange,
  submitDisabled = false,
  submitDisabledReason,
  onSubmit,
  onOpenPromptMarket,
  onResultDrop,
  onReferenceImageChange,
  onRemoveReferenceImage,
}: ImageComposerProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [isImageSettingsOpen, setIsImageSettingsOpen] = useState(false);
  const [videoSettingsSection, setVideoSettingsSection] = useState<VideoSettingsSection>("parameters");
  const [linksOpen, setLinksOpen] = useState(false);
  const [isReferenceImageDragActive, setIsReferenceImageDragActive] = useState(false);
  const [pendingReferenceImages, setPendingReferenceImages] = useState<PendingReferenceImage[]>([]);
  const referenceImageDragDepthRef = useRef(0);
  const pendingReferenceImageSequenceRef = useRef(0);
  const pendingReferenceImageURLsRef = useRef(new Set<string>());
  const toolbarRef = useRef<HTMLDivElement>(null);
  const smart = Boolean(agentModelPicker);
  const previousModeRef = useRef({ composerMode, smart });

  useLayoutEffect(() => {
    const previous = previousModeRef.current;
    previousModeRef.current = { composerMode, smart };
    const mediaChanged = previous.composerMode !== composerMode;
    if (!mediaChanged && previous.smart === smart) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const textarea = textareaRef.current;
    const toolbar = toolbarRef.current;
    if (!toolbar || !textarea) return;

    // Keep the frame and any user-entered text still while the mode-specific controls change.
    const targets = mediaChanged && !textarea.value ? [toolbar, textarea] : [toolbar];
    const movingRight = mediaChanged ? composerMode === "video" : smart;
    const offset = movingRight ? -14 : 14;
    const animations = targets.map(target => target.animate([
      { opacity: 0.25, transform: `translateX(${offset}px)` },
      { opacity: 1, transform: "translateX(0)" },
    ], { duration: 280, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" }));
    return () => animations.forEach(animation => animation.cancel());
  }, [composerMode, smart, textareaRef]);

  const displayReferenceImages = useMemo<DisplayReferenceImage[]>(
    () => [
      ...referenceImages.map((image, index) => ({
        id: `stored-${image.name}-${index}`,
        name: image.name,
        dataUrl: image.dataUrl,
        storedIndex: index,
        uploading: false,
      })),
      ...pendingReferenceImages.map((image) => ({
        ...image,
        storedIndex: null,
        uploading: true,
      })),
    ],
    [pendingReferenceImages, referenceImages],
  );
  const lightboxImages = useMemo(
    () => displayReferenceImages.map((image) => ({ id: image.id, src: image.dataUrl })),
    [displayReferenceImages],
  );
  const comparing = composerMode === "image" && imageModels.length > 1;
  const perModel = Math.max(1, Number(imageCount) || 1);
  const total = imageModels.length * perModel;
  const estimate = useImageEstimate(comparing ? imageModels : [], perModel);
  const activeModel = composerMode === "video" ? videoModel : imageModel;
  const activeModelOptions = composerMode === "video" ? videoModelOptions : imageModelOptions;
  const activeModelAvailable = activeModelOptions.some((option) => option.value === activeModel);
  const activeVideoContract = videoModelContract(videoModel);
  const videoSource = activeVideoContract ?? videoModel;
  const activeVideoSupportsFrames = supportsVideoFrameReferences(videoSource);
  const activeVideoReferenceLimits = videoWorkbenchReferenceLimits(videoSource);
  const activeVideoMaterialSections = videoWorkbenchMaterialSections(videoSource);
  const activeVideoImageLimit = activeVideoReferenceLimits.image;
  const activeVideoReferenceImageCount = referenceImages.length + pendingReferenceImages.length + videoReferenceImageURLs.filter(Boolean).length;
  const videoRuleValues = {
    first_frame: videoFirstFrameURL.trim(),
    last_frame: videoLastFrameURL.trim(),
    reference_image: activeVideoReferenceImageCount,
    reference_video: videoReferenceVideoURLs.filter(Boolean).length,
    reference_audio: videoReferenceAudioURLs.filter(Boolean).length,
    generate_audio: videoGenerateAudio,
    size: videoSize,
    resolution: videoResolution,
    duration: Number(videoSeconds),
    watermark: videoWatermark,
  };
  const activeVideoContractUI = videoContractUIState(activeVideoContract, videoRuleValues);
  const videoFieldVisible = (field: "first_frame" | "last_frame" | "reference_image" | "reference_video" | "reference_audio") => !activeVideoContractUI.hidden.has(field);
  const showFrames = activeVideoSupportsFrames && (videoFieldVisible("first_frame") || videoFieldVisible("last_frame"));
  const showImage = activeVideoMaterialSections.image && videoFieldVisible("reference_image");
  const showVideo = activeVideoMaterialSections.video && videoFieldVisible("reference_video");
  const showAudio = activeVideoMaterialSections.audio && videoFieldVisible("reference_audio");
  const showMaterials = showFrames || showImage || showVideo || showAudio;
  const materialsVisible = showMaterials && videoSettingsSection === "materials";
  const videoFieldDisabled = (field: "first_frame" | "last_frame" | "reference_image" | "reference_video" | "reference_audio") => activeVideoContractUI.disabled.has(field);
  const videoMaterials = [
    ...displayReferenceImages.map((image, index) => ({ id: image.id, kind: "image" as const, src: image.dataUrl, label: `参考图 ${index + 1}`, uploading: image.uploading, onRemove: () => { if (image.storedIndex !== null) onRemoveReferenceImage(image.storedIndex); } })),
    ...(activeVideoSupportsFrames && videoFieldVisible("first_frame") && videoFirstFrameURL ? [{ id: "first-frame", kind: "image" as const, src: videoFirstFrameURL, label: "首帧", onRemove: () => onVideoFirstFrameURLChange("") }] : []),
    ...(activeVideoSupportsFrames && videoFieldVisible("last_frame") && videoLastFrameURL ? [{ id: "last-frame", kind: "image" as const, src: videoLastFrameURL, label: "尾帧", onRemove: () => onVideoLastFrameURLChange("") }] : []),
    ...(activeVideoMaterialSections.image && videoFieldVisible("reference_image") ? videoReferenceImageURLs.map((src, index) => ({ id: `image-url-${index}`, kind: "image" as const, src, label: `参考图 ${referenceImages.length + index + 1}`, onRemove: () => onVideoReferenceImageURLsChange(videoReferenceImageURLs.filter((_, i) => i !== index)) })) : []),
    ...(activeVideoMaterialSections.video && videoFieldVisible("reference_video") ? videoReferenceVideoURLs.map((src, index) => ({ id: `video-${index}`, kind: "video" as const, src, label: `参考视频 ${index + 1}`, onRemove: () => onVideoReferenceVideoURLsChange(videoReferenceVideoURLs.filter((_, i) => i !== index)) })) : []),
    ...(activeVideoMaterialSections.audio && videoFieldVisible("reference_audio") ? videoReferenceAudioURLs.map((src, index) => ({ id: `audio-${index}`, kind: "audio" as const, src, label: `参考音频 ${index + 1}`, onRemove: () => onVideoReferenceAudioURLsChange(videoReferenceAudioURLs.filter((_, i) => i !== index)) })) : []),
  ];
  const referenceEditingSupported = composerMode === "video"
    ? true
    : imageModels.every(imageWorkbenchAcceptsReferenceImages);
  const hasReferenceImages = displayReferenceImages.length > 0;
  const hasVideoFrame = Boolean(videoFirstFrameURL.trim() || videoLastFrameURL.trim());
  const hasReferenceVideo = videoReferenceVideoURLs.some(Boolean);
  const hasMultimodalReferences = videoReferenceImageURLs.some(Boolean) || hasReferenceVideo || videoReferenceAudioURLs.some(Boolean);
  const submitLabel = composerMode === "video"
    ? hasReferenceVideo ? "视频生视频" : hasVideoFrame || hasReferenceImages || videoReferenceImageURLs.some(Boolean) ? "图片生视频" : hasMultimodalReferences ? "参考生成视频" : "生成视频"
    : hasReferenceImages ? "编辑图片" : "生成图片";
  const imageSettingsValue: ImageSettingsValue = {
    mode: imageSizeMode,
    aspectRatio: imageAspectRatio,
    resolution: imageResolution,
    customRatio: imageCustomRatio,
    customWidth: imageCustomWidth,
    customHeight: imageCustomHeight,
    snapToMultiple16: imageSnapToMultiple16,
    quality: imageQuality,
    imageOptions, outputFormat: imageOutputFormat,
    count: Number(imageCount) || 1,
  };

  function updateImageSettings(patch: Partial<ImageSettingsValue>) {
    if (patch.imageOptions !== undefined) onImageOptionsChange(patch.imageOptions);
    if (patch.outputFormat !== undefined) onImageOutputFormatChange(patch.outputFormat);
    if (patch.mode !== undefined) onImageSizeModeChange(patch.mode);
    if (patch.aspectRatio !== undefined) onImageAspectRatioChange(patch.aspectRatio);
    if (patch.resolution !== undefined) onImageResolutionChange(patch.resolution);
    if (patch.customRatio !== undefined) onImageCustomRatioChange(patch.customRatio);
    if (patch.customWidth !== undefined) onImageCustomWidthChange(patch.customWidth);
    if (patch.customHeight !== undefined) onImageCustomHeightChange(patch.customHeight);
    if (patch.snapToMultiple16 !== undefined) onImageSnapToMultiple16Change(patch.snapToMultiple16);
    if (patch.quality !== undefined) onImageQualityChange(patch.quality);
    if (patch.count !== undefined) onImageCountChange(String(patch.count));
  }

  const videoSettingsValue: VideoSettingsValue = {
    draft: videoDraft,
    parameters: videoParameters,
    size: videoSize,
    seconds: videoSeconds,
    resolution: videoResolution,
    generateAudio: videoGenerateAudio,
    watermark: videoWatermark,
    taskCount: videoTaskCount,
  };

  function updateVideoSettings(patch: Partial<VideoSettingsValue>) {
    if (patch.draft !== undefined) onVideoDraftChange?.(patch.draft);
    if (patch.parameters !== undefined) onVideoParametersChange?.(patch.parameters);
    if (patch.size !== undefined) onVideoSizeChange(patch.size);
    if (patch.seconds !== undefined) onVideoSecondsChange(patch.seconds);
    if (patch.resolution !== undefined) onVideoResolutionChange(patch.resolution);
    if (patch.generateAudio !== undefined) onVideoGenerateAudioChange(patch.generateAudio);
    if (patch.watermark !== undefined) onVideoWatermarkChange(patch.watermark);
    if (patch.taskCount !== undefined) onVideoTaskCountChange(patch.taskCount);
  }

  useEffect(() => {
    const pendingURLs = pendingReferenceImageURLsRef.current;
    return () => {
      pendingURLs.forEach((url) => URL.revokeObjectURL(url));
      pendingURLs.clear();
    };
  }, []);

  const addReferenceImages = async (files: File[]) => {
    if (!referenceEditingSupported) {
      return;
    }
    const imageFiles = getImageFiles(files);
    if (imageFiles.length === 0) {
      return;
    }

    const pendingImages = imageFiles.map((file) => {
      const dataUrl = URL.createObjectURL(file);
      pendingReferenceImageURLsRef.current.add(dataUrl);
      pendingReferenceImageSequenceRef.current += 1;
      return {
        id: `pending-${pendingReferenceImageSequenceRef.current}`,
        name: file.name,
        dataUrl,
      };
    });
    const pendingIDs = new Set(pendingImages.map((image) => image.id));
    setPendingReferenceImages((previous) => [...previous, ...pendingImages]);

    try {
      await onReferenceImageChange(imageFiles);
    } finally {
      setPendingReferenceImages((previous) => previous.filter((image) => !pendingIDs.has(image.id)));
      pendingImages.forEach((image) => {
        pendingReferenceImageURLsRef.current.delete(image.dataUrl);
        URL.revokeObjectURL(image.dataUrl);
      });
    }
  };

  const handleTextareaPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!referenceEditingSupported) {
      return;
    }
    const imageFiles = getImageFiles(event.clipboardData.files);
    if (imageFiles.length === 0) {
      return;
    }

    event.preventDefault();
    void addReferenceImages(imageFiles);
  };

  const resetReferenceImageDragState = () => {
    referenceImageDragDepthRef.current = 0;
    setIsReferenceImageDragActive(false);
  };

  const handleReferenceImageDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!acceptsReferenceDrag(event.dataTransfer, referenceEditingSupported)) {
      return;
    }

    event.preventDefault();
    referenceImageDragDepthRef.current += 1;
    setIsReferenceImageDragActive(true);
    event.dataTransfer.dropEffect = "copy";
  };

  const handleReferenceImageDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!acceptsReferenceDrag(event.dataTransfer, referenceEditingSupported)) {
      return;
    }

    event.preventDefault();
    setIsReferenceImageDragActive(true);
    event.dataTransfer.dropEffect = "copy";
  };

  const handleReferenceImageDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!acceptsReferenceDrag(event.dataTransfer, referenceEditingSupported)) {
      return;
    }

    event.preventDefault();
    referenceImageDragDepthRef.current = Math.max(0, referenceImageDragDepthRef.current - 1);
    if (referenceImageDragDepthRef.current === 0) {
      setIsReferenceImageDragActive(false);
    }
  };

  const handleReferenceImageDrop = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes(STUDIO_RESULT_DRAG_TYPE)) {
      event.preventDefault();
      resetReferenceImageDragState();
      onResultDrop(event.dataTransfer.getData(STUDIO_RESULT_DRAG_TYPE));
      return;
    }
    if (!referenceEditingSupported || !hasDraggedFiles(event.dataTransfer)) {
      return;
    }

    event.preventDefault();
    resetReferenceImageDragState();
    void addReferenceImages(Array.from(event.dataTransfer.files));
  };

  const handlePickReferenceImage = () => {
    if (!referenceEditingSupported) {
      return;
    }
    fileInputRef.current?.click();
  };

  function pickMarketImage(target: "first" | "last" | "reference") {
    setIsImageSettingsOpen(false);
    onOpenPromptMarket(target);
  }

  const handleImageSettingsOpenChange = (open: boolean) => {
    setIsImageSettingsOpen(open);
  };

  return (
    <div className="@container/studio-composer w-full">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          if (files.length === 0) {
            return;
          }
          void addReferenceImages(files);
        }}
      />

      {composerMode !== "video" && displayReferenceImages.length > 0 ? (
        <AttachmentGroup className="mb-2 gap-2 px-1" onWheel={(event) => { event.stopPropagation(); }}>
          {displayReferenceImages.map((image, index) => (
            <Attachment key={image.id} orientation="vertical" size="sm" state={image.uploading ? "uploading" : "done"} aria-busy={image.uploading} className="w-14 sm:w-16 [@media(max-height:540px)]:w-11">
              <AttachmentMedia variant="image">
                <AuthenticatedImage src={image.dataUrl} alt={image.name || `参考图 ${index + 1}`} className="size-full object-cover" placeholderClassName="min-h-0" />
                {image.uploading ? <Spinner className="absolute" aria-label={`正在上传参考图 ${image.name || index + 1}`} /> : null}
              </AttachmentMedia>
              <AttachmentTrigger
                disabled={image.uploading}
                onClick={() => { setLightboxIndex(index); setLightboxOpen(true); }}
                aria-label={`预览参考图 ${image.name || index + 1}`}
              />
              {!image.uploading ? <AttachmentActions className="group-data-[orientation=vertical]/attachment:top-0 group-data-[orientation=vertical]/attachment:right-0">
                <AttachmentAction type="button" onClick={() => { if (image.storedIndex !== null) onRemoveReferenceImage(image.storedIndex); }} aria-label={`移除参考图 ${image.name || index + 1}`}><X /></AttachmentAction>
              </AttachmentActions> : null}
            </Attachment>
          ))}
        </AttachmentGroup>
      ) : null}

      {composerMode === "video" && (videoMaterials.length > 0 || videoReferenceUploading || audioReferenceUploading || videoFrameUploading) ? <div className="mb-3">
        <div className="mb-1 flex items-center gap-2 px-1 text-[11px] text-muted-foreground [@media(max-height:600px)]:hidden"><span>参考资产</span><span className="tabular-nums">{videoMaterials.length}</span>{videoReferenceUploading || audioReferenceUploading || videoFrameUploading ? <LoadingState compact className="ml-auto" label="资产上传中" /> : null}</div>
        <AttachmentGroup className="gap-2 px-1" onWheel={(event) => { event.stopPropagation(); }}>
          {videoMaterials.map(material => <ReferenceMediaCard key={material.id} {...material} compact />)}
        </AttachmentGroup>
      </div> : null}

      <PromptInput
        data-studio-composer
        className="relative h-auto flex-col items-stretch"
        onDragEnter={handleReferenceImageDragEnter}
        onDragOver={handleReferenceImageDragOver}
        onDragLeave={handleReferenceImageDragLeave}
        onDrop={handleReferenceImageDrop}
      >
        {isReferenceImageDragActive ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <Badge variant="secondary" className="inline-flex items-center gap-2">
              <ImagePlus className="size-4" />
              松开加入参考素材
            </Badge>
          </div>
        ) : null}
        <ImageLightbox
          images={lightboxImages}
          currentIndex={lightboxIndex}
          open={lightboxOpen}
          onOpenChange={setLightboxOpen}
          onIndexChange={setLightboxIndex}
        />
        <InputGroupTextarea
          ref={textareaRef}
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          onPaste={handleTextareaPaste}
          aria-label={composerMode === "video" ? "视频提示词" : "图片提示词"}
          placeholder={
            composerMode === "video"
              ? hasReferenceImages || hasVideoFrame ? "描述参考画面如何动起来，补充镜头运动和氛围…" : "描述场景、主体动作、镜头运动和声音…"
              : hasReferenceImages
              ? "描述你希望如何修改参考图"
              : "输入你想要生成的画面，也可直接粘贴图片"
          }
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
              event.preventDefault();
              if (activeModelAvailable && !submitDisabled) void onSubmit();
            }
          }}
          className="min-h-20 max-h-48 w-full flex-none [@media(max-height:540px)]:min-h-14 [@media(max-height:540px)]:max-h-24"
        />

        {comparing ? <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-1 text-xs text-muted-foreground" aria-live="polite">
          <span className="min-w-0 max-w-full truncate" data-tooltip={imageModels.join("、")}>{imageModels.join(" · ")}</span>
          <span className="tabular-nums">{imageModels.length} 个模型 × {perModel} 张，共 {total} 张</span>
          {total > 15 ? <span className="text-destructive">每轮最多 15 张，请减少数量</span> :
            <span>{estimate ? `预计图片费用 ${estimate}` : "图片费用按实际用量结算，暂无完整单价"}{smart ? " · 文本费用另计" : ""}</span>}
        </div> : null}
        <PromptInputFooter
          ref={toolbarRef}
          onClick={(event) => event.stopPropagation()}
        >
          <div className={cn("flex w-full min-w-0 items-center gap-2 @max-xs/studio-composer:gap-1", agentModelPicker && "@max-xl/studio-composer:flex-wrap")}>
            <div className={cn("flex items-center gap-2 @max-xs/studio-composer:gap-1", agentModelPicker && "min-w-0 flex-auto @max-xl/studio-composer:basis-full")}>
              {composerMode !== "video" ? <InputGroupButton size="icon-sm" onClick={handlePickReferenceImage} disabled={!referenceEditingSupported} aria-label="上传参考图"><PaperclipIcon /></InputGroupButton> : null}
              {composerMode !== "chat" ? <TooltipButton type="button" size="icon-sm" tooltip="打开素材库" onClick={() => onOpenPromptMarket()}><BooksIcon /></TooltipButton> : null}
              {agentModelPicker}
            </div>
            <div className={cn("flex min-w-0 items-center justify-end gap-2", agentModelPicker ? "@max-xl/studio-composer:flex-1" : "ml-auto flex-1 @2xl/studio-composer:flex-initial")}>
              <CreationModelSelector comparison={composerMode === "image" ? { models: imageModels, onChange: onImageModelsChange } : undefined} kind={composerMode === "video" ? "video" : "image"} value={activeModel} options={activeModelOptions}
                isDisabled={(model) => composerMode !== "video" && hasReferenceImages && !imageWorkbenchAcceptsReferenceImages(model)}
                onChange={(model) => { if (composerMode === "video") onVideoModelChange(model); else onImageModelChange(model as ImageModel); }}
                onOpen={() => setIsImageSettingsOpen(false)} />
              {composerMode === "image" ? (
                <Popover open={isImageSettingsOpen} onOpenChange={handleImageSettingsOpenChange}>
                  <PopoverTrigger asChild>
                    <InputGroupButton
                      type="button"
                      variant="outline"
                      size="sm"
                      className="@max-sm/studio-composer:size-8 @max-sm/studio-composer:px-0"
                      aria-label={isImageSettingsOpen ? "收起图像设置" : "打开图像设置"}
                      aria-expanded={isImageSettingsOpen}
                    >
                      <SlidersHorizontal />
                      <span className="@max-sm/studio-composer:hidden">参数</span>
                    </InputGroupButton>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    side="top"
                    sideOffset={8}
                    className="max-h-[min(80dvh,40rem,var(--radix-popover-content-available-height))] w-[min(calc(100vw-1rem),26rem)] overflow-hidden"
                  >
                    <PopoverHeader className="shrink-0 flex-row items-center justify-between px-1.5">
                      <PopoverTitle>{comparing ? "图片参数 · 数量按每个模型计算" : "图片参数"}</PopoverTitle>
                      <Button variant="ghost" size="icon-sm" type="button" onClick={() => setIsImageSettingsOpen(false)} aria-label="关闭图像设置"><X /></Button>
                    </PopoverHeader>
                    <ScrollArea className="min-h-0 flex-1" contentClassName="px-1.5 py-1" onWheel={(event) => event.stopPropagation()}>
                      {comparing ? <p className="mb-2 text-xs text-muted-foreground">以 {imageModel} 为准。其他模型按能力适配画幅和画质，专属参数仅用于支持的模型。</p> : null}
                      <ImageSettingsPanel model={imageModel} value={imageSettingsValue} onChange={updateImageSettings} />
                    </ScrollArea>
                  </PopoverContent>
                </Popover>
              ) : null}
              {composerMode === "video" ? (
                <div className="contents">
                  <Popover open={isImageSettingsOpen} onOpenChange={handleImageSettingsOpenChange}>
                    <PopoverTrigger asChild>
                      <InputGroupButton
                        type="button"
                        variant="outline"
                        size="sm"
                        className="@max-sm/studio-composer:size-8 @max-sm/studio-composer:px-0"
                        aria-label="打开视频设置"
                        aria-expanded={isImageSettingsOpen}
                      >
                        <SlidersHorizontal />
                        <span className="@max-sm/studio-composer:hidden">参数</span>
                      </InputGroupButton>
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      side="top"
                      sideOffset={8}
                      className="max-h-[min(80dvh,40rem,var(--radix-popover-content-available-height))] w-[min(calc(100vw-1rem),27rem)] overflow-hidden"
                    >
                      <PopoverHeader className="shrink-0 px-1.5">
                        <div className="flex items-center justify-between gap-3">
                          <PopoverTitle>视频参数</PopoverTitle>
                          <Button variant="ghost" size="icon-sm" type="button" onClick={() => setIsImageSettingsOpen(false)} aria-label="关闭视频设置"><X /></Button>
                        </div>
                        {showMaterials && <div className="mt-2 border-b pb-2">
                          <VideoSettingsSections value={videoSettingsSection} count={videoMaterials.length} onChange={setVideoSettingsSection} />
                        </div>}
                      </PopoverHeader>
                      <ScrollArea key={videoSettingsSection} className="min-h-0 flex-1" contentClassName="px-1.5 py-1" onWheel={(event) => event.stopPropagation()}>
                        <div hidden={!materialsVisible}>
                          <div className="grid min-w-0 gap-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-muted-foreground">上传或粘贴素材链接</span>
                              <Button type="button" variant="ghost" size="xs" className="h-7 px-0" aria-expanded={linksOpen} onClick={() => setLinksOpen(open => !open)}><Link2 />{linksOpen ? "收起链接" : "添加链接"}</Button>
                            </div>
                            {showFrames && (
                              <div className={cn("grid gap-2", !linksOpen && videoFieldVisible("first_frame") && videoFieldVisible("last_frame") ? "grid-cols-2" : "grid-cols-1")}>
                                {videoFieldVisible("first_frame") ? <VideoFramePicker linksOpen={linksOpen} onPick={pickMarketImage} slot="first" label="首帧" value={videoFirstFrameURL} disabled={videoFieldDisabled("first_frame")} uploading={videoFrameUploading === "first"} onFileChange={onVideoFrameFileChange} onURLChange={onVideoFirstFrameURLChange} /> : null}
                                {videoFieldVisible("last_frame") ? <VideoFramePicker linksOpen={linksOpen} onPick={pickMarketImage} slot="last" label="尾帧" value={videoLastFrameURL} disabled={videoFieldDisabled("last_frame")} uploading={videoFrameUploading === "last"} onFileChange={onVideoFrameFileChange} onURLChange={onVideoLastFrameURLChange} /> : null}
                              </div>
                            )}
                            <div className={cn("grid min-w-0 items-start gap-3", linksOpen || activeVideoReferenceImageCount + videoReferenceVideoURLs.length + videoReferenceAudioURLs.length > 0 ? "grid-cols-1" : "grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]")}>
                              {showImage && <section className="grid min-w-0 gap-2">
                                <div className="flex min-h-7 flex-wrap items-center justify-between gap-1">
                                  <ImageParameterLabel help="提供人物、场景或物品的外观依据。支持 PNG / JPG / WebP。">{activeVideoMaterialSections.imageLabel}</ImageParameterLabel>
                                  <div className="flex items-center gap-1"><span className="text-xs text-muted-foreground tabular-nums">{activeVideoReferenceImageCount}/{activeVideoImageLimit}</span>
                                    <TooltipButton type="button" size="icon-xs" tooltip="从素材库选择参考图" aria-label="从素材库选择参考图" disabled={videoFieldDisabled("reference_image") || activeVideoReferenceImageCount >= activeVideoImageLimit} onClick={() => pickMarketImage("reference")}><BooksIcon /></TooltipButton></div>
                                </div>
                                <AttachmentGroup className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.25rem),1fr))] gap-2 overflow-x-visible py-0">
                                  {displayReferenceImages.map((image, index) => <ReferenceMediaCard thumbnailOnly key={image.id} kind="image" src={image.dataUrl} label={`参考图 ${index + 1}`} uploading={image.uploading} onRemove={() => { if (image.storedIndex !== null) onRemoveReferenceImage(image.storedIndex); }} />)}
                                  {videoReferenceImageURLs.map((src, index) => <ReferenceMediaCard thumbnailOnly key={`${src}-${index}`} kind="image" src={src} label={`参考图 ${referenceImages.length + index + 1}`} onRemove={() => onVideoReferenceImageURLsChange(videoReferenceImageURLs.filter((_, i) => i !== index))} />)}
                                  <ReferenceFileUpload showLabel={false} showHint={false} icon={<ImagePlus className="size-5" />} label="上传参考图" hint="PNG / JPG / WebP" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" loading={pendingReferenceImages.length > 0} disabled={videoFieldDisabled("reference_image")} remaining={activeVideoImageLimit - activeVideoReferenceImageCount} onFiles={addReferenceImages} />
                                </AttachmentGroup>
                                {linksOpen && <PublicReferenceURLList showValues={false} label="参考图片" values={videoReferenceImageURLs} max={Math.max(0, activeVideoImageLimit - referenceImages.length - pendingReferenceImages.length)} disabled={videoFieldDisabled("reference_image")} onChange={onVideoReferenceImageURLsChange} />}
                                {activeVideoImageLimit === 0 ? <p className="text-[11px] leading-4 text-muted-foreground">当前模型不支持参考图片</p> : null}
                              </section>}
                              {showVideo ? <MediaReferencePicker kind="video" values={videoReferenceVideoURLs} max={activeVideoReferenceLimits.video} disabled={videoFieldDisabled("reference_video")} uploading={videoReferenceUploading} onChange={onVideoReferenceFileChange} onRemove={(index) => onVideoReferenceVideoURLsChange(videoReferenceVideoURLs.filter((_, i) => i !== index))}>
                                {linksOpen && <PublicReferenceURLList showValues={false} label="参考视频" values={videoReferenceVideoURLs} max={activeVideoReferenceLimits.video} disabled={videoFieldDisabled("reference_video") || videoReferenceUploading} onChange={onVideoReferenceVideoURLsChange} />}
                              </MediaReferencePicker> : null}
                              {showAudio ? <MediaReferencePicker kind="audio" values={videoReferenceAudioURLs} max={activeVideoReferenceLimits.audio} disabled={videoFieldDisabled("reference_audio")} uploading={audioReferenceUploading} onChange={onAudioReferenceFileChange} onRemove={(index) => onVideoReferenceAudioURLsChange(videoReferenceAudioURLs.filter((_, i) => i !== index))}>
                                {linksOpen && <PublicReferenceURLList showValues={false} label="参考音频" values={videoReferenceAudioURLs} max={activeVideoReferenceLimits.audio} disabled={videoFieldDisabled("reference_audio") || audioReferenceUploading} onChange={onVideoReferenceAudioURLsChange} />}
                              </MediaReferencePicker> : null}
                            </div>
                          </div>
                        </div>
                        <div hidden={materialsVisible}>
                          <VideoSettingsPanel
                            model={videoModel}
                            contract={activeVideoContract}
                            value={videoSettingsValue}
                            ruleValues={videoRuleValues}
                            onChange={updateVideoSettings}
                          />
                        </div>
                      </ScrollArea>
                    </PopoverContent>
                  </Popover>
                </div>
              ) : null}
            </div>
            <TooltipHint content={submitDisabledReason}><PromptInputSubmit
              type="button"
              onClick={() => void onSubmit()}
              disabled={(!prompt.trim() && !(imageOptions?.image_task === "upscale" && imageModel.trim().toLowerCase() === "gemini-nano-banana-3" && referenceImages.length > 0) && !(composerMode === "video" && activeVideoContract?.capability.prompt?.required === false)) || !activeModelAvailable || submitDisabled}
              aria-label={submitLabel}
            >
              <ArrowUp  />
            </PromptInputSubmit></TooltipHint>
          </div>
        </PromptInputFooter>
      </PromptInput>
    </div>
  );
}
