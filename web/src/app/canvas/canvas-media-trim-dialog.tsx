import { useEffect, useRef, useState } from "react";
import { PauseCircleIcon } from "@phosphor-icons/react/dist/csr/PauseCircle";
import { PlayCircleIcon } from "@phosphor-icons/react/dist/csr/PlayCircle";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { ModelPicker } from "@/components/model-picker";
import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LoadingState } from "@/components/ui/loading-state";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { CanvasNode } from "@/services/api/canvas";
import { parseCanvasVideoClips, canvasClipLabel, canvasMediaBlob, canvasVideoEditPrompt, nextCanvasClip, type CanvasClip, type CanvasVideoTrim } from "./canvas-media-editing";
import { CanvasMediaTimeline } from "./canvas-media-timeline";

type EditOptions = { models: string[]; model: string; onCreate: (model: string, prompt: string) => void };

export function CanvasMediaTrimDialog({ node, busy, onClose, onTrim, edit }: {
  node: CanvasNode; busy: boolean; onClose: () => void;
  onTrim: (trim: CanvasVideoTrim) => void;
  edit?: EditOptions;
}) {
  const media = useRef<HTMLMediaElement | null>(null);
  const [source, setSource] = useState<{ url: string; blob: Blob }>();
  const [error, setError] = useState("");
  const [duration, setDuration] = useState(0);
  const [clips, setClips] = useState<CanvasClip[]>([]);
  const [timestamps, setTimestamps] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [draftError, setDraftError] = useState("");
  const [active, setActive] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [model, setModel] = useState(edit?.model || "");
  const video = node.type === "video";
  const name = video ? "视频" : "音频";
  const selection = clips[active];
  const next = edit ? nextCanvasClip(clips, duration, cursor) : null;
  const ready = !busy && !draftError && !error && !!selection && (!edit || edit.models.includes(model) && clips.every(clip => clip.prompt.trim()));

  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    void canvasMediaBlob({ url: node.url, storage_key: node.storage_key }, controller.signal).then(blob => {
      controller.signal.throwIfAborted();
      url = URL.createObjectURL(blob);
      setSource({ blob, url });
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "读取媒体失败");
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [node.url, node.storage_key]);

  useEffect(() => {
    const player = media.current;
    if (!player || !playing || !selection) return;
    let frame = 0;
    const tick = () => {
      setCursor(player.currentTime);
      if (player.currentTime >= selection.end) player.pause();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, selection]);

  function seek(time: number) {
    const player = media.current;
    if (!player) return;
    player.pause();
    player.currentTime = time;
    setCursor(time);
  }

  function play() {
    const player = media.current;
    if (!player || !selection) return;
    if (!player.paused) return player.pause();
    if (player.currentTime < selection.start || player.currentTime >= selection.end) player.currentTime = selection.start;
    void player.play().catch((cause) => {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError("无法播放选区");
    });
  }

  const mediaProps = {
    ref: (element: HTMLMediaElement | null) => { media.current = element; },
    src: source?.url, preload: "metadata",
    onLoadedMetadata: () => {
      const length = media.current!.duration;
      if (!Number.isFinite(length) || length <= 0) return setError("无法读取媒体时长");
      if (length < .5) return setError("素材不足 0.5 秒，无法选择片段");
      setDuration(length);
      setClips([edit ? nextCanvasClip([], length, 0)!.clip : { start: 0, end: length, prompt: "" }]);
    },
    onPlay: () => setPlaying(true),
    onPause: () => { setPlaying(false); setCursor(media.current?.currentTime || 0); },
    onError: () => setError("当前浏览器无法播放该" + name),
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="sm:max-w-2xl" showCloseButton={!busy}>
      <DialogHeader>
        <DialogTitle>{edit ? "视频分段编辑" : "截取" + name}</DialogTitle>
        <DialogDescription>{edit ? "按片段填写修改要求，创建节点后确认生成。具体效果取决于模型。" : "拖动选区或两端调整范围，至少保留 0.5 秒。"}</DialogDescription>
      </DialogHeader>
      <ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-3 py-1">
        {source && (video ? <video {...mediaProps} playsInline className="max-h-[38vh] w-full object-contain" /> : <audio {...mediaProps} />)}
        {error ? <ErrorAlert><AlertDescription>{error}</AlertDescription></ErrorAlert> :
          source && selection ? <>
            <CanvasMediaTimeline {...source} video={video} clips={clips} active={active} duration={duration} cursor={cursor} disabled={busy || !!draftError}
              onSeek={seek} onChange={(index, clip, time) => {
                setDraft(undefined);
                setActive(index);
                setClips(items => items.map((item, i) => index === i ? clip : item));
                seek(time);
              }} />
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={busy} onClick={play}>
                {playing ? <PauseCircleIcon /> : <PlayCircleIcon />}{playing ? "暂停" : "播放选区"}
              </Button>
              <span className="text-xs tabular-nums">{!edit && canvasClipLabel(selection) + " · "}选中 {(selection.end - selection.start).toFixed(2)} 秒</span>
              {edit && <Button className="ml-auto" variant="outline" size="sm" disabled={busy || !!draftError} onClick={() => {
                setDraft(undefined);
                setTimestamps(!timestamps);
              }}>{timestamps ? "逐段填写" : "编辑时间戳"}</Button>}
              {edit && <Button variant="outline" size="sm" disabled={busy || !!draftError || !next} onClick={() => {
                if (!next) return;
                setDraft(undefined);
                setClips(clips.toSpliced(next.index, 0, next.clip));
                setActive(next.index);
                seek(next.clip.start);
              }}>添加片段 ({clips.length}/5)</Button>}
            </div>
            {edit && <>
              {timestamps ? <>
                <Textarea aria-label="片段时间戳和修改要求" aria-invalid={!!draftError} disabled={busy}
                  className="min-h-24 tabular-nums" value={draft ?? canvasVideoEditPrompt(clips)}
                  placeholder="0.00-2.50 镜头缓慢推进" onChange={event => {
                    const value = event.target.value;
                    setDraft(value);
                    try {
                      const items = parseCanvasVideoClips(value, duration);
                      const line = value.slice(0, event.target.selectionStart).split("\n").length - 1;
                      const index = Math.min(line, items.length - 1);
                      setClips(items);
                      setActive(index);
                      setDraftError("");
                      if (active !== index || selection.start !== items[index].start) seek(items[index].start);
                    } catch (cause) {
                      setDraftError(cause instanceof Error ? cause.message : "请检查时间戳");
                    }
                  }} />
                {draftError && <ErrorAlert><AlertDescription>{draftError}</AlertDescription>
                  <Button variant="outline" size="sm" onClick={() => { setDraft(undefined); setDraftError(""); }}>恢复有效片段</Button>
                </ErrorAlert>}
              </> : clips.map((clip, index) => <InputGroup key={index}>
                <InputGroupAddon>
                  <InputGroupButton aria-pressed={active === index} onClick={() => { setActive(index); seek(clip.start); }} className="tabular-nums">{canvasClipLabel(clip)}</InputGroupButton>
                </InputGroupAddon>
                <InputGroupInput aria-label={`片段 ${index + 1} 修改要求`} placeholder="描述这段画面的修改" value={clip.prompt}
                  onFocus={() => { setActive(index); seek(clip.start); }}
                  onChange={event => setClips(clips.toSpliced(index, 1, { ...clip, prompt: event.target.value }))} />
                {clips.length > 1 && <InputGroupAddon align="inline-end">
                  <InputGroupButton aria-label={`移除片段 ${index + 1}`} onClick={() => {
                    const remaining = clips.toSpliced(index, 1);
                    const selected = Math.min(index, remaining.length - 1);
                    setClips(remaining);
                    setActive(selected);
                    seek(remaining[selected].start);
                  }}><XIcon /></InputGroupButton>
                </InputGroupAddon>}
              </InputGroup>)}
              <ModelPicker priceKind="video" label="视频编辑模型" options={edit.models} value={model} onValueChange={setModel} />
            </>}
          </> : <LoadingState compact label={"正在读取" + name} />}
      </ScrollArea>
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onClose}>取消</Button>
        <Button disabled={!ready} onClick={() => {
          media.current?.pause();
          if (edit) edit.onCreate(model, canvasVideoEditPrompt(clips));
          else onTrim({ start: selection.start, end: selection.end });
        }}>{edit ? "创建编辑节点" : busy ? "截取中…" : "生成" + name + "节点"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
