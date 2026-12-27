import { SelectionSlashIcon } from "@phosphor-icons/react/dist/csr/SelectionSlash";
import { CanvasNodeActionBar } from "./canvas-node-toolbar";
import { Button } from "@/components/ui/button";
import { PaintBrushIcon as Brush } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { CameraIcon as Camera } from "@phosphor-icons/react/dist/csr/Camera";
import { DotsThreeIcon as MoreHorizontal } from "@phosphor-icons/react/dist/csr/DotsThree";
import { FilmStripIcon as Film } from "@phosphor-icons/react/dist/csr/FilmStrip";
import { DownloadSimpleIcon as Download } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { EyeIcon as Eye } from "@phosphor-icons/react/dist/csr/Eye";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { FolderPlusIcon as FolderPlus } from "@phosphor-icons/react/dist/csr/FolderPlus";
import { SquaresFourIcon as Grid2X2 } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { ImageSquareIcon as ImagePlus } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { LockKeyIcon as Lock } from "@phosphor-icons/react/dist/csr/LockKey";
import { LockKeyOpenIcon as LockOpen } from "@phosphor-icons/react/dist/csr/LockKeyOpen";
import { WaveformIcon } from "@phosphor-icons/react/dist/csr/Waveform";
import { CropIcon } from "@phosphor-icons/react/dist/csr/Crop";
import { ScissorsIcon as Scissors } from "@phosphor-icons/react/dist/csr/Scissors";
import { UploadSimpleIcon as Upload } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { MagnifyingGlassPlusIcon as ZoomIn } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { TrashSimpleIcon } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { canUploadCanvasMedia, hasCanvasImageToolbar, isCanvasMergedVideo, nodeSpecs } from "./canvas-node-specs";
import { CanvasImageToolbar, type ImageTool as QuickAction } from "./canvas-image-toolbar";
import { useRef } from "react";

import { cn } from "@/lib/utils";
import type { CanvasNode } from "@/services/api/canvas";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipButton, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type CanvasImageOperation = "mask" | "crop" | "split" | "upscale" | "angle";
export type CanvasMediaOperation = "frame-first" | "frame-last" | "frame-current" | "extract-audio" | "trim-audio" | "trim-video";

export function CanvasNodeQuickActions({
  node,
  busy,
  uploading,
  onUpload,
  imageEditingSupported,
  onImageOperation,
  onUngroup,
  onDownload,
  onPreview,
  onInfo,
  onDelete,
  onCopyPrompt,
  onReversePrompt,
  onSaveAsset,
  onToggleFreeResize,
  onTextToImage,
  onOpenDirector,
  onMediaOperation,
  onVideoEdit,
  onConvertDraft,
  convertingDraft,
}: {
  node: CanvasNode;
  busy: boolean;
  uploading: boolean;
  onUpload: () => void;
  imageEditingSupported: boolean;
  onImageOperation: (operation: CanvasImageOperation) => void;
  onUngroup: () => void;
  onDownload: () => void;
  onPreview: () => void;
  onInfo: () => void;
  onDelete: () => void;
  onCopyPrompt: () => void;
  onReversePrompt: () => void;
  onSaveAsset: () => void;
  onToggleFreeResize: () => void;
  onTextToImage: () => void;
  onOpenDirector: () => void;
  onMediaOperation: (operation: CanvasMediaOperation) => void;
  onVideoEdit?: () => void;
  onConvertDraft?: () => void;
  convertingDraft?: boolean;
}) {
  const actionClosedRef = useRef(false);
  const hasMedia = Boolean(node.url);
  const hasPrompt = Boolean((node.type === "panorama" ? node.panorama_source_prompt || node.prompt : node.prompt)?.trim());
  const groups: QuickAction[][] = [];
  const moreActions: QuickAction[] = [];

  if (!hasMedia && canUploadCanvasMedia(node)) {
    return <CanvasNodeActionBar>
      <TooltipButton tooltip="节点详情" onClick={onInfo}><InfoIcon /></TooltipButton>
      <TooltipButton tooltip={uploading ? "上传中" : `上传${nodeSpecs[node.type].label}`} disabled={busy || uploading} onClick={onUpload}><Upload /></TooltipButton>
    </CanvasNodeActionBar>;
  }
  if (hasCanvasImageToolbar(node)) {
    const tools: QuickAction[] = [
      { key: "info", label: "信息", icon: InfoIcon, onClick: onInfo },
      { key: "delete", label: "删除", icon: TrashSimpleIcon, onClick: onDelete },
      { key: "save-asset", label: "存资产", icon: FolderPlus, onClick: onSaveAsset },
      { key: "download", label: "下载", icon: Download, onClick: onDownload },
      { key: "copy", label: "复制提示词", icon: CopyIcon, disabled: !hasPrompt, onClick: onCopyPrompt },
      { key: "reverse-prompt", label: "反推提示词", icon: FileText, onClick: onReversePrompt },
    ];
    if (node.type === "image") tools.push({ key: "upload", label: "替换图片", icon: Upload, disabled: busy || uploading, onClick: onUpload });
    tools.push(
      { key: "resize", label: node.free_resize ? "锁定比例" : "自由缩放", icon: node.free_resize ? Lock : LockOpen, onClick: onToggleFreeResize },
      { key: "mask", label: "局部编辑", icon: Brush, disabled: busy || !imageEditingSupported, onClick: () => onImageOperation("mask") },
      { key: "crop", label: "裁剪", icon: CropIcon, disabled: busy, onClick: () => onImageOperation("crop") },
      { key: "split", label: "切图", icon: Grid2X2, disabled: busy, onClick: () => onImageOperation("split") },
      { key: "upscale", label: "放大", icon: ZoomIn, disabled: busy, onClick: () => onImageOperation("upscale") },
      { key: "angle", label: "多角度", icon: Camera, disabled: busy || !imageEditingSupported, onClick: () => onImageOperation("angle") },
      { key: "preview", label: "查看大图", icon: Eye, onClick: onPreview },
    );
    return <CanvasImageToolbar tools={tools} src={node.url} />;
  }
  if (node.type === "video" && hasMedia) {
    const videoTools: QuickAction[][] = [];
    if (onVideoEdit) videoTools.push([{ key: "edit-video", label: "分段编辑", icon: Brush, disabled: busy, onClick: onVideoEdit }]);
    if (onConvertDraft) videoTools.push([{ key: "convert-draft", label: "生成正片（1080p）", icon: Film, disabled: busy || convertingDraft, onClick: onConvertDraft }]);
    moreActions.push({ key: "first-frame", label: "截取首帧", icon: Camera, disabled: busy, onClick: () => onMediaOperation("frame-first") });
    moreActions.push({ key: "last-frame", label: "截取尾帧", icon: Camera, disabled: busy, onClick: () => onMediaOperation("frame-last") });
    videoTools.push([
      { key: "current-frame", label: "截取当前帧", icon: Camera, disabled: busy, onClick: () => onMediaOperation("frame-current") },
      { key: "extract-audio", label: "分离音频", icon: WaveformIcon, disabled: busy, onClick: () => onMediaOperation("extract-audio") },
      { key: "trim-video", label: "截取视频", icon: Scissors, disabled: busy, onClick: () => onMediaOperation("trim-video") },
    ]);
    if (isCanvasMergedVideo(node)) {
      moreActions.unshift(...videoTools.flat());
    } else {
      groups.push(...videoTools);
      moreActions.push({ key: "upload", label: uploading ? "上传中" : "替换视频", icon: Upload, disabled: busy || uploading, onClick: onUpload });
    }
    groups.push([
      { key: "save-asset", label: "存入我的资产", icon: FolderPlus, onClick: onSaveAsset },
    ]);
  } else if (node.type === "audio" && hasMedia) {
    groups.push([
      { key: "trim-audio", label: "截取音频", icon: Scissors, disabled: busy, onClick: () => onMediaOperation("trim-audio") },
      { key: "save-asset", label: "存入我的资产", icon: FolderPlus, onClick: onSaveAsset },
    ]);
  } else if (node.type === "text" && hasPrompt) {
    groups.push([
      { key: "text-to-image", label: "生成图片", icon: ImagePlus, onClick: onTextToImage },
      { key: "save-asset", label: "存入我的资产", icon: FolderPlus, onClick: onSaveAsset },
    ]);
  } else if (node.type === "director") {
    groups.push([
      { key: "open-director", label: "打开导演台", icon: Camera, onClick: onOpenDirector },
    ]);
  } else if (node.type === "group") {
    groups.push([{ key: "ungroup", label: "解散分组", icon: SelectionSlashIcon, onClick: onUngroup }, { key: "download-group", label: "打包下载组内成品", icon: Download, disabled: busy, onClick: onDownload }]);
  }

  if (!groups.length) return null;
  return (
    <CanvasNodeActionBar
      leading={canUploadCanvasMedia(node) && <TooltipButton tooltip="节点详情" onClick={onInfo}><InfoIcon /></TooltipButton>}
      trailing={<>
        {moreActions.length ? <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" type="button" aria-label="更多节点操作" className="grid shrink-0 place-items-center"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent data-canvas-no-pan side="bottom" align="end" aria-label="节点操作" collisionPadding={8} className="w-48" onCloseAutoFocus={(event) => {
            if (!actionClosedRef.current) return;
            event.preventDefault();
            actionClosedRef.current = false;
          }}>
            {moreActions.map(({ key, label, icon: Icon, disabled, onClick }) => <DropdownMenuItem key={key} disabled={disabled} onSelect={() => {
              actionClosedRef.current = true;
              onClick();
            }}><Icon />{label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu> : null}
        {(node.type === "video" || node.type === "audio" ? hasMedia : node.type === "text") ? <div className="flex shrink-0 items-center gap-0.5 border-l border-border/70 pl-1.5">
          {node.type === "video" && hasMedia ? <Tooltip>
            <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" type="button" aria-label="预览" onClick={onPreview} className="grid place-items-center"><Eye  /></Button></TooltipTrigger>
            <TooltipContent side="bottom">预览</TooltipContent>
          </Tooltip> : null}
          <Tooltip>
            <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" type="button" aria-label="下载" onClick={onDownload} className="grid place-items-center disabled:cursor-not-allowed disabled:opacity-35"><Download  /></Button></TooltipTrigger>
            <TooltipContent side="bottom">{node.type === "text" ? "下载文字" : "下载"}</TooltipContent>
          </Tooltip>
        </div> : null}
      </>}
    >
      {groups.map((actions, index) => <div key={actions[0].key} className={cn("flex shrink-0 items-center gap-0.5", index > 0 && "border-l border-border/70 pl-1")}>
        {actions.map(({ key, label, icon: Icon, disabled, onClick }) => <Tooltip key={key}>
          <TooltipTrigger asChild><Button variant="ghost" type="button" aria-label={label} disabled={disabled} className="flex shrink-0 items-center justify-center whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-35" onClick={onClick}><Icon  />{key !== "save-asset" && label}</Button></TooltipTrigger>
          <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>)}
      </div>)}
    </CanvasNodeActionBar>
  );
}
