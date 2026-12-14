import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { toast } from "sonner";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentGroup, AttachmentMedia } from "@/components/ui/attachment";
import { Spinner } from "@/components/ui/spinner";
import { TooltipButton } from "@/components/ui/tooltip";
import { uploadImage } from "@/services/image-storage";
import type { ProjectImage } from "./project";

const formats = ["image/jpeg", "image/png", "image/webp"];

export function useProjectImages(saved: ProjectImage[] = [], disabled: boolean) {
  const [draft, setDraft] = useState<ProjectImage[]>();
  const images = draft ?? saved;
  const changed = images.length !== saved.length || images.some((image, i) => image.id !== saved[i]?.id);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [uploading, setUploading] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);

  async function add(files: File[]) {
    if (disabled || pending.current || !files.length) return;
    if (files.some(file => !formats.includes(file.type))) {
      toast.error("请选择 PNG、JPEG 或 WebP 图片");
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setUploading(true);
    const next = [...images];
    try {
      for (const file of files) {
        const uploaded = await uploadImage(file, controller.signal);
        if (!uploaded.id) throw new Error("未收到图片编号");
        next.push({ id: uploaded.id, name: file.name });
        setDraft([...next]);
      }
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : "图片上传失败");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setUploading(false);
    }
  }

  const handlers = {
    onPaste(event: ClipboardEvent) {
      if (!event.clipboardData.files.length) return;
      event.preventDefault();
      void add(Array.from(event.clipboardData.files));
    },
    onDragOver(event: DragEvent) {
      if (event.dataTransfer.types.includes("Files")) event.preventDefault();
    },
    onDrop(event: DragEvent) {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      void add(Array.from(event.dataTransfer.files));
    },
  };
  const picker = <div className="mr-auto shrink-0">
    <input hidden multiple ref={input} type="file" accept={formats.join(",")} onChange={event => {
      void add(Array.from(event.target.files ?? []));
      event.target.value = "";
    }} />
    <TooltipButton type="button" tooltip="上传图片 · 可多选、粘贴或拖入" aria-label="上传图片"
      disabled={disabled || uploading} onClick={() => input.current?.click()}>
      {uploading ? <Spinner aria-label="正在上传图片" /> : <PaperclipIcon />}
    </TooltipButton>
  </div>;
  const thumbnails = images.length > 0 && <AttachmentGroup aria-label="项目素材" className="w-full gap-2 px-2 pt-2">
    {images.map(({ id, name }, index) => <Attachment key={id} size="xs" title={name} className="min-w-0 flex-nowrap">
      <AttachmentMedia variant="image">
        <AuthenticatedImage loading="lazy" alt={name} src={`/api/files/${encodeURIComponent(id)}/content`} />
      </AttachmentMedia>
      <span>图{index + 1}</span>
      <AttachmentActions>
        <AttachmentAction type="button" aria-label={`移除图${index + 1}`} disabled={disabled || uploading}
          onClick={() => setDraft(images.filter(image => image.id !== id))}><XIcon /></AttachmentAction>
      </AttachmentActions>
    </Attachment>)}
  </AttachmentGroup>;
  return { images, changed, uploading, handlers, picker, thumbnails };
}
