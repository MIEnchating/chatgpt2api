import { useState } from "react";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { WaveformIcon } from "@phosphor-icons/react/dist/csr/Waveform";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { MediaVideoPlayer } from "@/components/media-video-player";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentGroup, AttachmentMedia, AttachmentTrigger } from "@/components/ui/attachment";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { assetLabel } from "./project-media";
import type { TurnAsset } from "./project";

export function ProjectAttachments({ assets, onRemove, disabled, library }: {
  assets: TurnAsset[]; onRemove?: (id: string) => void; disabled?: boolean; library?: boolean;
}) {
  const [preview, setPreview] = useState<TurnAsset>();
  const url = preview ? `/api/files/${encodeURIComponent(preview.id)}/content` : "";
  return <>
    <AttachmentGroup aria-label={library ? "项目素材" : onRemove ? "待发送素材" : "消息素材"}
      className={library ? "flex-col gap-2" : onRemove ? "w-full gap-2 px-2 pt-2" : "w-fit max-w-[90%] gap-2"}>
      {assets.map(asset => {
        const { id, name, number, kind } = asset;
        const label = assetLabel(asset, number);
        const src = `/api/files/${encodeURIComponent(kind === "video" ? asset.previewId : id)}/content`;
        return <Attachment key={id} size="xs" className={library ? "w-full min-w-0 flex-nowrap" : "min-w-0 flex-nowrap"}>
          <AttachmentMedia variant={kind === "audio" ? "icon" : "image"}>
            {kind === "audio" ? <WaveformIcon />
              : <AuthenticatedImage loading="lazy" alt={name} src={src} className="size-full object-cover" />}
          </AttachmentMedia>
          <span className="shrink-0">{label}</span>
          {library && <span className="min-w-0 flex-1 truncate text-muted-foreground">{name}</span>}
          {"durationMs" in asset && <span className="tabular-nums text-muted-foreground">{(asset.durationMs / 1000).toFixed(1)}s</span>}
          <AttachmentTrigger data-tooltip={name} aria-label={`预览${label}`} onClick={() => setPreview(asset)} />
          {onRemove && <AttachmentActions>
            <AttachmentAction type="button" aria-label={`移除${label}`} disabled={disabled}
              onClick={() => onRemove(id)}><XIcon /></AttachmentAction>
          </AttachmentActions>}
        </Attachment>;
      })}
    </AttachmentGroup>
    {preview && <Dialog open onOpenChange={open => { if (!open) setPreview(undefined); }}>
      <DialogContent className="sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader><DialogTitle className="truncate">{assetLabel(preview, preview.number)} · {preview.name}</DialogTitle></DialogHeader>
        {preview.kind === "audio" ? <audio src={url} controls className="w-full" />
          : preview.kind === "video" && preview.mimeType !== "image/gif"
            ? <div className="mx-auto" style={{ width: `min(100%, ${65 * preview.width / preview.height}dvh)` }}>
              <MediaVideoPlayer src={url} title={preview.name} aspectRatio={String(preview.width / preview.height)} />
            </div>
            : <AuthenticatedImage src={url} alt={preview.name} className="max-h-[65dvh] w-full object-contain" />}
      </DialogContent>
    </Dialog>}
  </>;
}
