import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentGroup, AttachmentMedia } from "@/components/ui/attachment";
import type { TurnImage } from "./project";

export function ImageAttachments({ images, onRemove, disabled }: {
  images: TurnImage[]; onRemove?: (id: string) => void; disabled?: boolean;
}) {
  return <AttachmentGroup aria-label={onRemove ? "待发送素材" : "消息素材"} className={onRemove ? "w-full gap-2 px-2 pt-2" : "w-fit max-w-[90%] gap-2"}>
    {images.map(({ id, name, number }) => <Attachment key={id} size="xs" data-tooltip={name} className="min-w-0 flex-nowrap">
      <AttachmentMedia variant="image">
        <AuthenticatedImage loading="lazy" alt={name} src={`/api/files/${encodeURIComponent(id)}/content`} />
      </AttachmentMedia>
      <span>图{number}</span>
      {onRemove && <AttachmentActions>
        <AttachmentAction type="button" aria-label={`移除图${number}`} disabled={disabled}
          onClick={() => onRemove(id)}><XIcon /></AttachmentAction>
      </AttachmentActions>}
    </Attachment>)}
  </AttachmentGroup>;
}
