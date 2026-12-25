"use client";

import { copyClipboardText } from "@/lib/clipboard-text";

import { Item } from "@/components/ui/item";
import { Badge } from "@/components/ui/badge";
import { Card, CardFooter } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TableCell, TableRow } from "@/components/ui/table";

import { TooltipHint } from "@/components/ui/tooltip";

import { useEffect, useRef, useState } from "react";
import { WaveformIcon as AudioLines } from "@phosphor-icons/react/dist/csr/Waveform";
import { ClockIcon as Clock3 } from "@phosphor-icons/react/dist/csr/Clock";
import { CopyIcon as Copy } from "@phosphor-icons/react/dist/csr/Copy";
import { CpuIcon as Cpu } from "@phosphor-icons/react/dist/csr/Cpu";
import { DownloadSimpleIcon as Download } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { EyeIcon as Eye } from "@phosphor-icons/react/dist/csr/Eye";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { DotsThreeIcon as MoreHorizontal } from "@phosphor-icons/react/dist/csr/DotsThree";
import { GlobeIcon as Globe2 } from "@phosphor-icons/react/dist/csr/Globe";
import { ImageSquareIcon as ImageIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { LockKeyIcon as LockKeyhole } from "@phosphor-icons/react/dist/csr/LockKey";
import { PencilSimpleIcon as Pencil } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { VideoCameraIcon as Video } from "@phosphor-icons/react/dist/csr/VideoCamera";
import { toast } from "sonner";

import { assetModel, assetPrompt, formatAssetCreatedTime } from "@/app/assets/asset-library";
import { assetMediaSummary } from "@/app/assets/asset-media";
import { ImageLightbox } from "@/components/image-lightbox";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { LabeledField } from "@/components/labeled-field";
import { MediaVideoPlayer } from "@/components/media-video-player";
import { OverflowMarqueeText } from "@/components/overflow-marquee-text";
import { Button } from "@/components/ui/button";
import { CodeBlockCopyButton } from "@/components/ui/code-block";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import type { MyAsset, MyAssetKind } from "@/lib/my-assets";
import { resolveMediaURL } from "@/services/file-storage";
import { resolveImageURL } from "@/services/image-storage";

export function AssetCard({ asset, selected = false, eager = false, onSelectedChange, onOpen, onEdit, onDelete, onDownload }: { asset: MyAsset; selected?: boolean; eager?: boolean; onSelectedChange?: (selected: boolean) => void; onOpen: () => void; onEdit?: () => void; onDelete?: () => void; onDownload: () => void }) {
  const Icon = asset.kind === "text" ? FileText : asset.kind === "image" ? ImageIcon : asset.kind === "video" ? Video : AudioLines;
  const { coverURL, mediaURL } = useResolvedAssetURLs(asset);
  const previewCoverURL = asset.kind === "video" && (coverURL === mediaURL || coverURL === asset.url) ? "" : coverURL;
  const model = assetModel(asset);
  const source = asset.ownerName && !asset.owned ? asset.ownerName : asset.source;
  const title = asset.title || "未命名资产";
  return (
    <Card
      data-asset-card
      data-item-surface
      data-selected={selected}
      className="group min-w-0 gap-0 py-0"
    >
      <Button
        data-item-action
        variant="ghost"
        type="button"
        className="block h-auto w-full overflow-hidden p-0 text-left whitespace-normal"
        onClick={onOpen}
        aria-label={`查看资产 ${title}`}
      >
        <div className="flex aspect-video items-center justify-center overflow-hidden bg-muted/35">
          {previewCoverURL ? (
            <AuthenticatedImage src={previewCoverURL} alt={asset.title} loading={eager ? "eager" : "lazy"} className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.025]" />
          ) : asset.kind === "image" && mediaURL ? (
            <AuthenticatedImage src={mediaURL} alt={asset.title} loading={eager ? "eager" : "lazy"} className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.025]" />
          ) : asset.kind === "video" && mediaURL ? (
            <AssetVideoThumbnail key={mediaURL} src={mediaURL} eager={eager} />
          ) : asset.kind === "audio" ? (
            <div className="flex flex-col items-center gap-2 text-primary">
              <AudioLines className="size-8" />
              <span className="text-xs font-medium">音频资产</span>
            </div>
          ) : (
            <div className="flex min-w-0 flex-col gap-2 px-5 text-left">
              <Icon className="size-5" />
              <p className="line-clamp-4 text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]">{asset.content || "文本资产"}</p>
            </div>
          )}
        </div>
      </Button>
      <div data-asset-card-content className="grid min-w-0 gap-2 p-3">
        <div className="flex min-w-0 items-start gap-2">
          <h2 className="min-w-0 flex-1 line-clamp-2 min-h-10 break-words text-sm font-semibold leading-5" data-tooltip={title}>
            {title}
          </h2>
          {onSelectedChange ? (
            <Label className="flex h-5 shrink-0 cursor-pointer items-center justify-center">
              <Checkbox
                checked={selected}
                onCheckedChange={(checked) => onSelectedChange(checked === true)}
                aria-label={`选择资产 ${title}`}
              />
            </Label>
          ) : null}
        </div>
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary">
            <Icon />
            {assetKindLabel(asset.kind)}
          </Badge>
          {model ? (
            <p data-asset-model className="flex min-w-0 items-center gap-1" data-tooltip={model}>
              <Cpu className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{model}</span>
            </p>
          ) : null}
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {asset.visibility === "public" ? <Globe2 className="size-3.5" /> : <LockKeyhole className="size-3.5" />}
            <span>{asset.visibility === "public" ? "公开" : "个人"}</span>
          </span>
        </div>
        <div data-asset-card-metadata className="flex min-w-0 items-center justify-between gap-2 text-xs leading-5 text-muted-foreground">
          <span className="truncate" data-tooltip={source}>{source}</span>
          <time className="flex shrink-0 items-center gap-1 tabular-nums" dateTime={asset.createdAt}>
            <Clock3 className="size-3.5" />
            <span>{formatAssetCreatedTime(asset.createdAt)}</span>
          </time>
        </div>
      </div>
      <CardFooter data-asset-card-actions className="justify-between gap-1 px-3 py-2">
        <Button type="button" variant="ghost" size="sm" onClick={onOpen}><Eye />查看</Button>
        <div className="flex shrink-0 items-center gap-1">
          {onEdit ? <TooltipHint content="编辑资产"><Button type="button" variant="ghost" size="icon-sm" onClick={onEdit} aria-label="编辑资产"><Pencil /></Button></TooltipHint> : null}
          {asset.kind === "text" ? (
            <CodeBlockCopyButton size="sm" value={asset.content || ""} aria-label="复制文本">复制</CodeBlockCopyButton>
          ) : (
            <TooltipHint content="下载资产"><Button type="button" variant="ghost" size="icon-sm" onClick={onDownload} aria-label="下载资产"><Download /></Button></TooltipHint>
          )}
          {onDelete ? <TooltipHint content="删除资产"><Button type="button" variant="ghost" size="icon-sm" onClick={onDelete} aria-label="删除资产"><Trash2 /></Button></TooltipHint> : null}
        </div>
      </CardFooter>
    </Card>
  );
}

export function AssetListRow({
  asset,
  selected = false,
  onSelectedChange,
  onOpen,
  onEdit,
  onDelete,
  onCopy,
  onDownload,
}: Parameters<typeof AssetCard>[0] & { onCopy: () => void }) {
  const Icon =
    asset.kind === "text" ? FileText : asset.kind === "image" ? ImageIcon : asset.kind === "video" ? Video : AudioLines;
  return (
    <TableRow data-item-surface data-state={selected ? "selected" : undefined}>
      <TableCell className="w-10">
        {onSelectedChange ? (
          <Checkbox
            aria-label={`选择资产 ${asset.title}`}
            checked={selected}
            onCheckedChange={(checked) => onSelectedChange(checked === true)}
          />
        ) : null}
      </TableCell>
      <TableCell className="max-w-0 py-3">
        <Button
          data-item-action
          variant="ghost"
          className="h-auto w-full justify-start gap-3 px-0 py-2 text-left font-normal"
          onClick={onOpen}
          aria-label={`查看资产 ${asset.title}`}
        >
          <Icon className="size-5 shrink-0" />
          <span className="min-w-0 truncate">{asset.title}</span>
        </Button>
      </TableCell>
      <TableCell className="hidden truncate text-muted-foreground md:table-cell">
        {asset.ownerName && !asset.owned ? asset.ownerName : asset.source === "提示词库" ? "素材库" : asset.source || "我的资产"}
      </TableCell>
      <TableCell className="hidden text-xs text-muted-foreground xl:table-cell">
        {formatAssetCreatedTime(asset.updatedAt || asset.createdAt)}
      </TableCell>
      <TableCell className="w-12 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`更多操作：${asset.title}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem onSelect={onOpen}>
              <Eye />
              查看
            </DropdownMenuItem>
            {asset.kind === "text" ? (
              <DropdownMenuItem onSelect={onCopy}>
                <Copy />
                复制文本
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={onDownload}>
                <Download />
                下载
              </DropdownMenuItem>
            )}
            {onEdit ? (
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil />
                编辑
              </DropdownMenuItem>
            ) : null}
            {onDelete ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 />
                  删除
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}

export function AssetPreview({ asset, onClose, onDownload }: { asset: MyAsset | null; onClose: () => void; onDownload: () => void }) {
  const { coverURL, mediaURL } = useResolvedAssetURLs(asset);
  const prompt = assetPrompt(asset);
  const model = assetModel(asset);
  const title = asset?.title.trim();
  const showTitle = title && (asset?.kind === "text" || title !== prompt);
  const [zoomTrigger, setZoomTrigger] = useState<HTMLButtonElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const videoAspectRatio = asset?.width && asset.height ? asset.width / asset.height : 16 / 9;

  const copyPrompt = async () => {
    const field = promptRef.current;
    if (!field || !prompt) return;
    try {
      await copyClipboardText(prompt);
      toast.success("提示词已复制");
    } catch {
      if (!field.isConnected || field !== promptRef.current || field.value !== prompt) return;
      field.focus({ preventScroll: true });
      field.select();
      field.scrollIntoView({ block: "nearest" });
      toast.error(window.isSecureContext ? "浏览器未允许自动复制" : "当前 HTTP 连接不支持自动复制", {
        description: window.isSecureContext ? "提示词已选中，可手动复制或检查浏览器剪贴板权限。" : "提示词已选中，可手动复制；使用 HTTPS 访问可启用自动复制。",
      });
    }
  };

  return (
    <Dialog open={Boolean(asset)} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="h-[min(90dvh,720px)] w-[min(96vw,1240px)] max-w-none gap-0 sm:max-w-none">
        <DialogHeader className="min-w-0 pb-3">
          <DialogTitle className="flex min-w-0 items-center gap-2 leading-5">
            {asset ? <Badge variant="secondary">
              {asset.kind === "image" ? <ImageIcon /> : asset.kind === "video" ? <Video /> : asset.kind === "audio" ? <AudioLines /> : <FileText />}
              {assetKindLabel(asset.kind)}
            </Badge> : null}
            {showTitle ? <OverflowMarqueeText text={title} play="always" delayMs={1500} /> : "资产详情"}
          </DialogTitle>
          <DialogDescription className="sr-only">资产预览与详细信息</DialogDescription>
        </DialogHeader>
        <div
          data-asset-preview-layout
          className="-mx-4 grid min-h-0 min-w-0 flex-1 grid-rows-[min(32dvh,16rem)_minmax(0,1fr)] border-t md:grid-cols-[minmax(0,1fr)_clamp(20rem,34vw,26rem)] md:grid-rows-1"
        >
          <div data-asset-preview-media className="flex min-h-0 min-w-0 items-center justify-center overflow-hidden border-b md:border-r md:border-b-0">
            {asset?.kind === "image" ? (
              <Button
                variant="ghost"
                className="size-full cursor-zoom-in p-0"
                aria-label="放大查看图片"
                onClick={(event) => setZoomTrigger(event.currentTarget)}
              >
                <AuthenticatedImage data-asset-preview-image src={mediaURL} alt={asset.title} className="size-full object-contain" />
              </Button>
            ) : asset?.kind === "video" ? (
              <div className="flex size-full items-center justify-center [container-type:size]">
                <div style={{ width: `min(100cqw, calc(100cqh * ${videoAspectRatio}))` }}>
                  <MediaVideoPlayer src={mediaURL} title={asset.title || "资产视频"} aspectRatio={String(videoAspectRatio)} />
                </div>
              </div>
            ) : asset?.kind === "audio" ? (
              <div className="flex size-full min-h-0 flex-col items-center justify-center gap-2 px-4 py-2">
                {coverURL ? <AuthenticatedImage src={coverURL} alt={asset.title} className="min-h-0 max-w-full flex-1 object-contain" /> : <AudioLines className="min-h-0 size-16" aria-hidden="true" />}
                <audio src={mediaURL} controls aria-label={asset.title || "资产音频"} className="w-full shrink-0" />
              </div>
            ) : asset?.kind === "text" ? (
              <ScrollArea className="h-full w-full" contentClassName="space-y-4 py-4 pr-1 pl-4" onWheel={(event) => event.stopPropagation()}>
                {coverURL ? <AuthenticatedImage src={coverURL} alt={asset.title} className="max-h-60 w-full object-contain" /> : null}
                <Item variant="muted" className="whitespace-pre-wrap p-4 [overflow-wrap:anywhere]">{asset.content}</Item>
              </ScrollArea>
            ) : null}
          </div>
          <ScrollAreaRoot data-asset-preview-scroll data-slot="scroll-area" className="relative min-h-0 min-w-0 overflow-hidden" onWheel={(event) => event.stopPropagation()}>
            <ScrollAreaViewport
              data-slot="scroll-area-viewport"
              className="size-full overscroll-contain [&>div]:block!"
              tabIndex={0}
              aria-label="资产详情内容"
            >
              <div className="min-w-0 space-y-4 py-4 pr-1 pl-4">
                {asset && asset.kind !== "text" && prompt ? (
                  <LabeledField
                    label="提示词"
                    meta={
                      <Button type="button" variant="ghost" size="sm" onClick={() => void copyPrompt()}>
                        <Copy />复制提示词
                      </Button>
                    }
                  >
                    {(id) => (
                      <Textarea
                        id={id}
                        key={asset.id}
                        ref={promptRef}
                        value={prompt}
                        readOnly
                        rows={6}
                        className="max-h-[min(32dvh,17rem)] resize-none text-sm leading-6"
                      />
                    )}
                  </LabeledField>
                ) : null}
                {asset ? (
                  <section className="space-y-3 not-first:border-t not-first:pt-4">
                    <h3 className="text-sm font-medium">基本信息</h3>
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm leading-5">
                      {model ? <Info label="生成模型" value={model} /> : null}
                      <Info label="来源" value={asset.source || "未标注"} />
                      <Info label="创建时间" value={formatAssetCreatedTime(asset.createdAt)} />
                      <Info label="可见范围" value={asset.visibility === "public" ? "公开" : "个人"} />
                      <Info label="所有者" value={asset.ownerName || (asset.owned !== false ? "我" : "未知")} />
                      {asset.tags.length ? <Info label="标签" value={asset.tags.join("、")} /> : null}
                      {asset.note ? <Info label="备注" value={asset.note} /> : null}
                    </dl>
                  </section>
                ) : null}
              </div>
            </ScrollAreaViewport>
            <ScrollBar />
          </ScrollAreaRoot>
        </div>
        <DialogFooter className="flex-row flex-wrap items-center justify-end py-3">
          {asset && asset.kind !== "text" ? (
            <span className="mr-auto min-w-0 basis-full text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere] sm:flex-1">
              {assetMediaSummary(asset)}
            </span>
          ) : null}
          {asset?.kind === "text" ? (
            <CodeBlockCopyButton variant="outline" size="default" value={asset.content || ""}>复制文本</CodeBlockCopyButton>
          ) : null}
          {asset && asset.kind !== "text" ? (
            <Button type="button" onClick={onDownload}><Download />下载{assetKindLabel(asset.kind)}</Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose}>关闭</Button>
        </DialogFooter>
        {zoomTrigger && asset?.kind === "image" ? (
          <ImageLightbox
            open
            returnFocus={zoomTrigger}
            images={[{ id: asset.id, src: mediaURL, outputFormat: asset.mimeType }]}
            currentIndex={0}
            onIndexChange={() => undefined}
            onOpenChange={(open) => { if (!open) setZoomTrigger(null); }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function AssetVideoThumbnail({ src, eager }: { src: string; eager: boolean }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isVisible, setIsVisible] = useState(eager);
  const shouldLoad = eager || isVisible;

  useEffect(() => {
    if (eager) {
      setIsVisible(true);
      return;
    }
    if (isVisible) return;
    const video = videoRef.current;
    if (!video) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, [eager, isVisible]);

  return <video ref={videoRef} data-asset-video-thumbnail src={shouldLoad ? `${src}#t=0.1` : undefined} muted playsInline disablePictureInPicture preload={shouldLoad ? "metadata" : "none"} className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.025]" />;
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{value || "无"}</dd>
    </>
  );
}

function assetKindLabel(kind: MyAssetKind) {
  return kind === "text" ? "文本" : kind === "image" ? "图片" : kind === "video" ? "视频" : "音频";
}

function useResolvedAssetURLs(asset: MyAsset | null) {
  const [mediaURL, setMediaURL] = useState(asset?.url || "");
  const [coverURL, setCoverURL] = useState(asset?.coverUrl || "");

  useEffect(() => {
    let active = true;
    const fallbackMediaURL = asset?.url || "";
    const fallbackCoverURL = asset?.coverUrl || "";
    setMediaURL(fallbackMediaURL);
    setCoverURL(fallbackCoverURL);
    if (!asset?.storageKey || asset.kind === "text") return () => { active = false; };

    const resolve = asset.kind === "image" ? resolveImageURL : resolveMediaURL;
    void resolve(asset.storageKey, fallbackMediaURL)
      .then((resolvedURL) => {
        if (!active) return;
        setMediaURL(resolvedURL);
        if (asset.kind === "image" && (!fallbackCoverURL || fallbackCoverURL.startsWith("blob:"))) setCoverURL(resolvedURL);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [asset?.coverUrl, asset?.kind, asset?.storageKey, asset?.url]);

  return { coverURL, mediaURL };
}
