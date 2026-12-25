import { nodeMeta } from "./canvas-node-icons";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentTitle, AttachmentMedia, AttachmentTrigger } from "@/components/ui/attachment";
import { SortableHandle, SortableItem, SortableList } from "@/components/sortable-list";
import { useEffect, useState } from "react";
import type { WheelEvent } from "react";
import { ArrowLeftIcon as ArrowLeft } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { DotsSixVerticalIcon as Grip } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { ImageLightbox } from "@/components/image-lightbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ImagePreview } from "@/components/image-preview";
import { canvasConfigInputLabels, type CanvasConfigInput } from "./canvas-config-inputs";

export function CanvasNodeReferences({ inputs, allInputs, onFocus, onRemove, onReorder }: {
  inputs: readonly CanvasConfigInput[];
  allInputs: readonly CanvasConfigInput[];
  onFocus: (nodeID: string) => void;
  onRemove: (nodeID: string) => void;
  onReorder: (nodeIDs: string[]) => void;
}) {
  const [activeReferenceID, setActiveReferenceID] = useState("");
  const [previewID, setPreviewID] = useState("");
  if (!inputs.length) return null;
  const { labelFor } = canvasConfigInputLabels(allInputs);
  const bySource = new Map<string, CanvasConfigInput[]>();
  for (const input of inputs) {
    const id = input.groupID || input.nodeID;
    const members = bySource.get(id);
    if (members) members.push(input);
    else bySource.set(id, [input]);
  }
  const images = previewID ? inputs.flatMap(item => item.type === "image" && item.url
    ? [{ id: item.nodeID, src: item.url, fileName: item.title }] : []) : [];
  function preview(id: string) {
    setActiveReferenceID("");
    setPreviewID(id);
  }
  return <>
  <SortableList axis="x" values={[...bySource.keys()]} onReorder={onReorder} data-canvas-reference-cards aria-label="引用的画布节点" className="mr-28 flex shrink-0 items-center gap-2 overflow-x-auto overscroll-x-contain px-2.5 scrollbar-none" onWheel={(event: WheelEvent) => { event.stopPropagation(); }}>
    {(orderedIDs) => orderedIDs.map((nodeID) => {
      const members = bySource.get(nodeID) || [];
      const input = members[0];
      if (!input) return null;
      const title = input.groupTitle || input.title;
      const label = input.groupID ? "分组" : labelFor(input);
      const Icon = nodeMeta[input.type].icon;
      return <SortableItem key={nodeID} value={nodeID} label={`${label}：${title}`} className="shrink-0">
        <Attachment data-reference-node-id={nodeID} size="xs" className="min-w-0 flex-nowrap">
          <AttachmentMedia variant={!input.groupID && (input.type === "image" || input.type === "video") ? "image" : "icon"}>
            {input.groupID ? <nodeMeta.group.icon /> : input.type === "image" && input.url ? <ImagePreview src={input.url} alt={input.title} className="size-full object-contain" /> : input.type === "video" && input.url ? <video src={input.url} muted preload="metadata" className="size-full object-contain" /> : <Icon />}
          </AttachmentMedia>
          <AttachmentTitle className="max-w-28">{input.groupID ? `${title} · ${members.length}` : label}</AttachmentTitle>
          <HoverCard openDelay={160} closeDelay={120} open={activeReferenceID === nodeID} onOpenChange={(open) => setActiveReferenceID((current) => open ? nodeID : current === nodeID ? "" : current)}>
            <HoverCardTrigger asChild>
              <AttachmentTrigger onPointerDown={() => setActiveReferenceID("")} aria-label={`${label}：${title}，双击定位节点`} onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation(); onFocus(nodeID); }} onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                onFocus(nodeID);
              }} />
            </HoverCardTrigger>
            <HoverCardContent side="top" align="start" data-canvas-no-pan data-canvas-no-zoom
              className="w-72 max-w-[calc(100vw-1rem)]" onWheel={event => event.stopPropagation()}>
              {input.groupID ? <>
                <div className="mb-2 truncate font-medium">{title} · {members.length} 项</div>
                <ScrollArea className="max-h-64" contentClassName="grid grid-cols-3 gap-2">
                  {members.map(member => {
                    const MemberIcon = nodeMeta[member.type].icon;
                    return <Button key={member.nodeID} variant="ghost" type="button"
                      className="h-auto min-w-0 flex-col gap-1 p-1" data-tooltip={member.title}
                      onClick={() => member.type === "image" ? preview(member.nodeID) : onFocus(member.nodeID)}>
                      {member.type === "image" && member.url
                        ? <ImagePreview src={member.url} alt={member.title} loading="lazy" className="h-14 min-h-0 w-full object-contain" />
                        : member.type === "video" ? <video src={member.url} muted playsInline preload="metadata" className="h-14 w-full object-contain" />
                        : <span className="grid h-14 place-items-center"><MemberIcon /></span>}
                      <span className="w-full truncate text-xs">{labelFor(member)} · {member.title}</span>
                    </Button>;
                  })}
                </ScrollArea>
              </> : <CanvasReferenceDetails input={input} onPreview={() => preview(input.nodeID)} />}
            </HoverCardContent>
          </HoverCard>
          <AttachmentActions>
            {bySource.size > 1 && <SortableHandle aria-label={`拖动${label}排序`} data-tooltip="拖动排序"><Grip /></SortableHandle>}
            <AttachmentAction type="button" aria-label={input.groupID ? "移除整组引用" : `移除${label}引用`} data-tooltip={input.groupID ? "移除整组引用" : "移除引用"} onDoubleClick={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setActiveReferenceID(""); onRemove(nodeID); }}><X /></AttachmentAction>
          </AttachmentActions>
        </Attachment>
      </SortableItem>;
    })}
  </SortableList>
  {images.length > 0 && <ImageLightbox images={images} currentIndex={Math.max(0, images.findIndex(image => image.id === previewID))}
    open onIndexChange={index => setPreviewID(images[index].id)} onOpenChange={open => { if (!open) setPreviewID(""); }} />}
  </>;
}

function CanvasReferenceDetails({ input, onPreview }: { input: CanvasConfigInput; onPreview: () => void }) {
  return <div data-canvas-reference-details>
    {input.type === "image" && input.url ? <>
      <ImagePreview src={input.url} alt={input.title} className="mx-auto block h-auto max-h-64 w-auto max-w-full object-contain" />
      <Button variant="ghost" size="sm" type="button" className="mt-1 w-full" onClick={onPreview}>查看原图</Button>
    </> : null}
    {input.type === "video" && input.url ? <video src={input.url} autoPlay muted playsInline controls preload="metadata" className="mx-auto block h-auto max-h-64 w-auto max-w-60 rounded-md object-contain" /> : null}
    {input.type === "audio" && input.url ? <audio src={input.url} controls preload="metadata" className="w-60 max-w-full" /> : null}
    {input.type === "text" && input.text ? <ScrollArea className="max-h-52" contentClassName="whitespace-pre-wrap break-words">{input.text}</ScrollArea> : null}
  </div>;
}

export function CanvasReferenceReturn({ expiresAt, onReturn, onDismiss }: {
  expiresAt: number;
  onReturn: () => void;
  onDismiss: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number | undefined;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      const remaining = expiresAt - current;
      if (remaining <= 0) return;
      // Wake exactly when the displayed whole second changes, and stop once expired.
      timer = window.setTimeout(tick, remaining % 1000 || 1000);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  const seconds = Math.max(0, Math.min(10, Math.ceil((expiresAt - now) / 1000)));
  if (!seconds) return null;
  return <Card data-canvas-reference-return className="absolute left-1/2 top-16 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-1 p-1 sm:top-4 flex-row">
    <Button variant="ghost" type="button" aria-label="返回原节点" className="flex items-center whitespace-nowrap" onClick={onReturn}><ArrowLeft  />返回原节点<span className="w-6 text-right tabular-nums text-muted-foreground">{seconds}s</span></Button>
    <Button variant="ghost" size="icon" type="button" aria-label="关闭返回入口" className="grid place-items-center" onClick={onDismiss}><X  /></Button>
  </Card>;
}
