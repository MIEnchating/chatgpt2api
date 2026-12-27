import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { toast } from "sonner";
import { ProjectAttachments } from "./project-attachments";
import { Spinner } from "@/components/ui/spinner";
import { TooltipButton } from "@/components/ui/tooltip";
import { assetFormats, normalizeAssetFile, uploadProjectAsset } from "./project-media";
import { ImagesIcon } from "@phosphor-icons/react/dist/csr/Images";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { addedAssets, type ProjectAsset } from "./project";


export function useProjectAssets(saved: ProjectAsset[], disabled: boolean) {
  const [draft, setDraft] = useState<ProjectAsset[]>();
  const assets = draft ?? saved;
  const additions = addedAssets(saved, assets);
  const changed = assets.length !== saved.length || additions.length > 0;
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [uploading, setUploading] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);

  async function add(files: File[]) {
    if (disabled || pending.current || !files.length) return;
    files = files.map(normalizeAssetFile);
    if (files.some(file => !assetFormats.includes(file.type))) {
      toast.error("请选择 PNG、JPEG、WebP、GIF、MP4、MOV、WebM、MP3 或 WAV");
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setUploading(true);
    const next = [...assets];
    try {
      for (const file of files) {
        const uploaded = await uploadProjectAsset(file, controller.signal);
        controller.signal.throwIfAborted();
        next.push(uploaded);
        setDraft([...next]);
      }
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : "素材上传失败");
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
    <input hidden multiple ref={input} type="file" accept={[...assetFormats, ".mp3", ".wav", ".mov", ".webm", ".mp4", ".gif"].join(",")} onChange={event => {
      void add(Array.from(event.target.files ?? []));
      event.target.value = "";
    }} />
    <TooltipButton size="icon" type="button" tooltip="上传图片、视频或音频 · 支持多选、粘贴和拖入" aria-label="上传素材"
      disabled={disabled || uploading} onClick={() => input.current?.click()}>
      {uploading ? <Spinner aria-label="正在上传素材" /> : <PaperclipIcon />}
    </TooltipButton>
  </div>;
  const removed = saved.length + additions.length - assets.length;
  const remove = (id: string) => setDraft(assets.filter(image => image.id !== id));
  const thumbnails = <>
    {additions.length > 0 && <ProjectAttachments assets={additions} disabled={disabled || uploading} onRemove={remove} />}
    {removed > 0 && <div className="flex w-full items-center gap-2 px-2 pt-2 text-xs text-muted-foreground">
      发送后将移除 {removed} 份素材
      <Button size="xs" variant="outline" disabled={disabled || uploading}
        onClick={() => setDraft([...saved, ...assets.filter(asset => !saved.some(item => item.id === asset.id))])}>撤销移除</Button>
    </div>}
  </>;
  const library = saved.length > 0 && <Popover>
    <PopoverTrigger asChild>
      <Button variant="outline" aria-label={`项目素材，${assets.length} 份`}>
        <ImagesIcon /><span className="hidden sm:inline">素材</span>{assets.length}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end">
      <h3 className="text-sm font-medium">项目素材 · {assets.length} 份</h3>
      <p className="text-xs text-muted-foreground">增删在发送后生效，后续对话会沿用这些素材。</p>
      <ScrollArea className="max-h-[45dvh]" contentClassName="grid grid-cols-1 gap-1">
        <ProjectAttachments assets={addedAssets([], assets)} library disabled={disabled || uploading} onRemove={remove} />
      </ScrollArea>
    </PopoverContent>
  </Popover>;
  return { assets, changed, uploading, handlers, picker, thumbnails, library };
}
