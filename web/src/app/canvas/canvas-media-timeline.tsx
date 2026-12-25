import { useEffect, useRef, useState, type PointerEvent } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { adjustCanvasClip, canvasClipTime, drawCanvasMediaTrack, type CanvasClip, type TimelineDrag } from "./canvas-media-editing";

export function CanvasMediaTimeline({ blob, url, video, duration, cursor, clips, active, disabled, onChange, onSeek }: {
  blob: Blob; url: string; video: boolean; duration: number; cursor: number;
  clips: CanvasClip[]; active: number; disabled: boolean;
  onChange: (index: number, clip: CanvasClip, time: number) => void;
  onSeek: (time: number) => void;
}) {
  const track = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ pointer: number; x: number; index: number; clip: CanvasClip; mode: TimelineDrag | "seek" } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void drawCanvasMediaTrack(track.current!, blob, url, video, duration, controller.signal).catch(() => {
      if (!controller.signal.aborted) setError(video ? "视频缩略图读取失败" : "波形读取失败");
    });
    return () => controller.abort();
  }, [blob, url, video, duration]);

  const at = (x: number) => {
    const rect = track.current!.getBoundingClientRect();
    return Math.min(duration, Math.max(0, (x - rect.left) / rect.width * duration));
  };
  function change(index: number, clip: CanvasClip, mode: TimelineDrag, delta: number) {
    const next = adjustCanvasClip(clip, mode, delta, clips[index - 1]?.end ?? 0, clips[index + 1]?.start ?? duration);
    onChange(index, next, mode === "end" ? next.end : next.start);
  }
  function start(event: PointerEvent, mode: TimelineDrag | "seek", index = active) {
    event.stopPropagation();
    if (disabled || event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, x: event.clientX, index, mode, clip: clips[index] };
    if (mode === "seek") onSeek(at(event.clientX));
    else onChange(index, clips[index], mode === "end" ? clips[index].end : clips[index].start);
  }
  const pct = (seconds: number) => (seconds / duration * 100) + "%";
  return <div className="grid gap-1.5 px-2" data-canvas-media-timeline>
    <div className="flex justify-between text-xs tabular-nums"><span>00:00</span><span>{canvasClipTime(cursor)}</span><span>{canvasClipTime(duration)}</span></div>
    <div className="relative h-20 touch-none select-none" onPointerDown={event => start(event, "seek")}
      onLostPointerCapture={() => { drag.current = null; }}
      onPointerMove={event => {
        const current = drag.current;
        if (!current || disabled || current.pointer !== event.pointerId) return;
        if (current.mode === "seek") onSeek(at(event.clientX));
        else change(current.index, current.clip, current.mode, (event.clientX - current.x) * duration / track.current!.clientWidth);
      }}>
      <canvas aria-label={video ? "视频帧预览" : "音频波形"} ref={track} width={1200} height={128} className="absolute inset-x-0 top-3 h-14 w-full bg-muted text-foreground" />
      {[...clips, { start: duration }].map((clip, index) => {
        const left = clips[index - 1]?.end || 0;
        return clip.start > left && <div key={index} className="pointer-events-none absolute top-3 h-14 bg-black/45" style={{ left: pct(left), width: pct(clip.start - left) }} />;
      })}
      {clips.map((clip, index) => <div key={index} className={cn("absolute top-3 h-14 cursor-grab border-y-2 border-primary bg-primary/10 active:cursor-grabbing", index === active && "z-10")}
        style={{ left: pct(clip.start), width: pct(clip.end - clip.start) }}
        onPointerDown={event => start(event, "move", index)}>
        {clips.length > 1 && (clip.end - clip.start) / duration > .09 && <span className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 rounded bg-background px-1.5 text-xs tabular-nums">{index + 1}</span>}
        {index === active && (["start", "end"] as const).map(edge => <Button key={edge} type="button" role="slider" size="icon-sm" disabled={disabled}
          aria-label={edge === "start" ? "截取开始时间" : "截取结束时间"}
          aria-valuemin={edge === "start" ? clips[index - 1]?.end ?? 0 : clip.start + .5}
          aria-valuemax={edge === "start" ? clip.end - .5 : clips[index + 1]?.start ?? duration}
          aria-valuenow={clip[edge]} aria-valuetext={canvasClipTime(clip[edge])}
          className={cn("absolute -top-1 h-15 w-3.5 cursor-ew-resize touch-none p-0", edge === "start" ? "left-0 -translate-x-1/2" : "right-0 translate-x-1/2")}
          onPointerDown={event => start(event, edge, index)} onKeyDown={event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            change(index, clip, edge, (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? .1 : .01));
          }}><span className="h-4 border-l-2" /></Button>)}
      </div>)}
      <div className="absolute inset-y-0 z-20 w-px bg-destructive pointer-events-none" style={{ left: pct(cursor) }}>
        <div className="pointer-events-auto absolute -top-1 h-4 w-4 -translate-x-1/2 cursor-ew-resize rounded-full bg-destructive" onPointerDown={event => start(event, "seek")} />
      </div>
    </div>
    {error && <span role="alert" className="text-xs">{error}</span>}
  </div>;
}
