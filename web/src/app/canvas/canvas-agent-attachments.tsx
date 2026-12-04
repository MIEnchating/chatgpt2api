import { useEffect, useRef, useState } from "react";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { ImageSquareIcon as ImageIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { MusicNotesIcon as Music } from "@phosphor-icons/react/dist/csr/MusicNotes";
import { VideoCameraIcon as Video } from "@phosphor-icons/react/dist/csr/VideoCamera";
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
  const Icon = attachment.type === "audio" ? Music : attachment.type === "video" ? Video : attachment.type === "text" ? FileText : ImageIcon;
  return <Attachment size="xs" className="min-w-0 max-w-full flex-nowrap" onKeyDown={event => event.stopPropagation()}>
    <AttachmentMedia variant={attachment.type === "image" && url ? "image" : "icon"}>
      {attachment.type === "image" && url ? <AuthenticatedImage src={attachment.thumbnailUrl || url} alt="" loading="lazy" /> : <Icon />}
    </AttachmentMedia>
    <AttachmentContent><AttachmentTitle title={attachment.title}>{attachment.title}</AttachmentTitle></AttachmentContent>
    {attachment.type === "image" && url ? <AttachmentTrigger aria-label={`预览附件 ${attachment.title}`} onMouseDown={(event) => event.preventDefault()} onClick={(event) => { event.stopPropagation(); onPreview(url, event.currentTarget); }} /> : null}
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
