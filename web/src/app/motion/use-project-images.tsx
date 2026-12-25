import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { toast } from "sonner";
import { AuthenticatedImage } from "@/components/authenticated-image";
import { ImageAttachments } from "./image-attachments";
import { Spinner } from "@/components/ui/spinner";
import { TooltipButton } from "@/components/ui/tooltip";
import { uploadImage } from "@/services/image-storage";
import { ImagesIcon } from "@phosphor-icons/react/dist/csr/Images";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Item, ItemContent } from "@/components/ui/item";
import { ScrollArea } from "@/components/ui/scroll-area";
import { addedImages, type ProjectImage } from "./project";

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
    <TooltipButton size="icon" type="button" tooltip="上传图片 · 可多选、粘贴或拖入" aria-label="上传图片"
      disabled={disabled || uploading} onClick={() => input.current?.click()}>
      {uploading ? <Spinner aria-label="正在上传图片" /> : <PaperclipIcon />}
    </TooltipButton>
  </div>;
  const additions = addedImages(saved, images);
  const removed = saved.length + additions.length - images.length;
  const remove = (id: string) => setDraft(images.filter(image => image.id !== id));
  const thumbnails = <>
    {additions.length > 0 && <ImageAttachments images={additions} disabled={disabled || uploading} onRemove={remove} />}
    {removed > 0 && <div className="flex w-full items-center gap-2 px-2 pt-2 text-xs text-muted-foreground">
      发送后将移除 {removed} 张素材
      <Button size="xs" variant="outline" disabled={disabled || uploading}
        onClick={() => setDraft([...saved, ...additions.map(({ id, name }) => ({ id, name }))])}>撤销移除</Button>
    </div>}
  </>;
  const library = saved.length > 0 && <Popover>
    <PopoverTrigger asChild>
      <Button variant="outline" aria-label={`项目素材，${images.length} 张`}>
        <ImagesIcon /><span className="hidden sm:inline">素材</span>{images.length}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end">
      <h3 className="text-sm font-medium">项目素材 · {images.length} 张</h3>
      <p className="text-xs text-muted-foreground">后续对话会沿用这些图片，增删在发送后生效。</p>
      <ScrollArea className="max-h-[45dvh]" contentClassName="grid grid-cols-1 gap-1">
        {images.map(({ id, name }, index) => <Item key={id} size="xs" className="min-w-0 flex-nowrap">
          <AuthenticatedImage loading="lazy" alt={name} className="size-12 shrink-0 object-contain" src={`/api/files/${encodeURIComponent(id)}/content`} />
          <ItemContent className="min-w-0">
            <span>图{index + 1}</span>
            <span className="truncate text-xs text-muted-foreground" data-tooltip={name}>{name}</span>
          </ItemContent>
          <TooltipButton tooltip={`移除图${index+1}`} disabled={disabled || uploading} onClick={() => remove(id)}><XIcon /></TooltipButton>
        </Item>)}
      </ScrollArea>
    </PopoverContent>
  </Popover>;
  return { images, changed, uploading, handlers, picker, thumbnails, library };
}
