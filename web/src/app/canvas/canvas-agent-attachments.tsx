import { nodeMeta } from "./canvas-node-icons";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { CanvasResourceReference } from "./canvas-resources";
import { useEffect, useRef, useState } from "react";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { Attachment, AttachmentGroup, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentTrigger, AttachmentActions, AttachmentAction } from "@/components/ui/attachment";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { ImageLightbox } from "@/components/image-lightbox";
import type { CanvasAssistantReference } from "./agent/canvas-agent-types";

export function CanvasAgentAttachmentChip({ attachment, onPreview, onRemove }: {
  attachment: CanvasAssistantReference;
  onPreview: (url: string, trigger: HTMLButtonElement) => void;
  onRemove?: () => void;
}) {
  const url = attachment.url || attachment.dataUrl;
  const canPreview = attachment.type === "image" && url;
  const Icon = nodeMeta[attachment.type].icon;
  return <Attachment size="xs" data-tooltip={canPreview ? undefined : attachment.title} className="min-w-0 max-w-full flex-nowrap" onKeyDown={event => event.stopPropagation()}>
    <AttachmentMedia variant={canPreview ? "image" : "icon"}>
      {canPreview ? <AuthenticatedImage src={attachment.thumbnailUrl || url} alt="" loading="lazy" /> : <Icon />}
    </AttachmentMedia>
    <AttachmentContent><AttachmentTitle>{attachment.title}</AttachmentTitle></AttachmentContent>
    {canPreview ? <AttachmentTrigger data-tooltip={attachment.title} aria-label={`预览附件 ${attachment.title}`} onMouseDown={(event) => event.preventDefault()} onClick={(event) => { event.stopPropagation(); onPreview(url, event.currentTarget); }} /> : null}
    {onRemove ? <AttachmentActions><AttachmentAction aria-label={`移除附件 ${attachment.title}`} onMouseDown={(event) => event.preventDefault()} onClick={(event) => { event.stopPropagation(); onRemove(); }}><X /></AttachmentAction></AttachmentActions> : null}
  </Attachment>;
}
export function CanvasAgentAttachments({ attachments, onRemove, active = true }: { active?: boolean; attachments: CanvasAssistantReference[]; onRemove?: (id: string) => void }) {
  const returnFocus = useRef<HTMLElement | null>(null);
  const [previewID, setPreviewID] = useState<string | null>(null);
  const images = attachments.filter(item => item.type === "image" && (item.url || item.dataUrl)).map(item => ({ id: item.id, src: item.url || item.dataUrl! }));
  const previewIndex = images.findIndex(item => item.id === previewID);
  useEffect(() => { if (!active || previewIndex < 0) setPreviewID(null); }, [active, previewIndex]);
  if (!attachments.length) return null;
  return <div className="mb-2 min-w-0" aria-label="消息附件">
    <AttachmentGroup aria-label="附件列表" className="flex-wrap overflow-visible">{attachments.map((item) => <CanvasAgentAttachmentChip key={item.id} attachment={item} onPreview={(_, trigger) => { returnFocus.current = trigger; setPreviewID(item.id); }} onRemove={onRemove ? () => onRemove(item.id) : undefined} />)}</AttachmentGroup>
    {active && previewIndex >= 0 ? <ImageLightbox returnFocus={returnFocus.current} images={images} currentIndex={previewIndex} open onOpenChange={(open) => { if (!open) setPreviewID(null); }} onIndexChange={index => setPreviewID(images[index].id)} /> : null}
  </div>;
}

export function CanvasAgentUpstream({ references, onRemove }: { references: CanvasResourceReference[]; onRemove: (id: string) => void }) {
  return <Popover>
    <PopoverTrigger asChild><Button type="button" variant="outline" size="sm" className="ml-2 mt-2">上游素材 {references.length}<CaretDownIcon /></Button></PopoverTrigger>
    <PopoverContent side="top" align="start" aria-label="上游素材">
      <ScrollArea className="max-h-[min(42dvh,20rem)]" contentClassName="grid gap-2">
        <CanvasAgentAttachments attachments={references.map(item => ({
          id: item.nodeID, type: item.kind, title: item.title || item.label, url: item.previewURL, thumbnailUrl: item.thumbnailURL,
        }))} onRemove={onRemove} />
        {references.map(item => item.kind === "image" ? null : <div key={item.nodeID} className="grid min-w-0 gap-1">
          <span className="truncate text-xs">{item.title}</span>
          {item.kind === "video" ? <video controls preload="metadata" src={item.previewURL} className="max-h-36 w-full" />
            : item.kind === "audio" ? <audio controls preload="metadata" src={item.previewURL} className="w-full" />
            : <p className="whitespace-pre-wrap break-words">{item.text}</p>}
        </div>)}
      </ScrollArea>
    </PopoverContent>
  </Popover>;
}
