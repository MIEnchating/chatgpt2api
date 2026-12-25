import { useEffect, useRef, useState } from "react";
import { PlayCircleIcon } from "@phosphor-icons/react/dist/csr/PlayCircle";
import { PauseCircleIcon } from "@phosphor-icons/react/dist/csr/PauseCircle";
import { Input } from "@/components/ui/input";
import { TooltipButton } from "@/components/ui/tooltip";
import { formatElapsedClock } from "@/lib/utils";
import { canvasAudioPeaks, canvasMediaBlob } from "./canvas-media-editing";

const waveforms = new Map<string, string>();
const decoding = new Map<string, { controller: AbortController; task: Promise<string>; readers: number }>();

function acquireWaveform(url: string, storageKey: string | undefined, duration: number) {
  const key = storageKey || url;
  const cached = waveforms.get(key);
  if (cached) return { task: Promise.resolve(cached), release: () => {} };
  let job = decoding.get(key);
  if (!job) {
    const controller = new AbortController();
    const task = canvasMediaBlob({ url, storage_key: storageKey }, controller.signal)
      .then(blob => canvasAudioPeaks(blob, duration, 96, controller.signal))
      .then(peaks => {
        const max = Math.max(.01, ...peaks);
        const path = Array.from(peaks, (peak, i) => {
          const h = Math.max(1, Math.round(28 * peak / max));
          return `M${4 * i + 2} ${30 - h}v${2 * h}`;
        }).join("");
        if (key.length < 4096) {
          if (waveforms.size >= 128) waveforms.delete(waveforms.keys().next().value!);
          waveforms.set(key, path);
        }
        return path;
      }).finally(() => {
        if (decoding.get(key)?.controller === controller) decoding.delete(key);
      });
    job = { controller, task, readers: 0 };
    decoding.set(key, job);
  }
  job.readers++;
  return { task: job.task, release: () => {
    if (--job.readers === 0 && decoding.get(key) === job) {
      decoding.delete(key);
      job.controller.abort();
    }
  } };
}

export function CanvasAudioPlayer({ url, storageKey, title }: { url: string; storageKey?: string; title: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [path, setPath] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!duration) return;
    let active = true;
    const waveform = acquireWaveform(url, storageKey, duration);
    waveform.task.then(value => { if (active) setPath(value); }, () => { if (active) setError("波形读取失败"); });
    return () => { active = false; waveform.release(); };
  }, [duration, url, storageKey]);

  const progress = duration ? Math.min(time / duration, 1) * 100 : 0;
  const elapsed = formatElapsedClock(Math.floor(time));
  const total = formatElapsedClock(Math.floor(duration));
  return <div className="flex size-full flex-col justify-center gap-1 px-4 py-2">
    <audio ref={audio} aria-label={title} src={url} preload="metadata"
      onDurationChange={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
      onTimeUpdate={event => setTime(event.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onError={() => setError("音频加载失败")} />
    <div data-canvas-no-pan data-canvas-no-zoom className="relative min-h-5 max-h-20 flex-1 focus-within:ring-2 focus-within:ring-ring">
      {path ? <svg viewBox="0 0 384 60" preserveAspectRatio="none" aria-hidden="true" className="size-full" strokeWidth={2.75} stroke="currentColor">
        <path d={path} opacity={0.32} />
        <path d={path} className="text-primary" style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }} />
      </svg> : <div className="absolute inset-x-0 top-1/2 border-t" />}
      <span className="absolute inset-y-0 w-0.5 bg-primary" style={{ left: `${progress}%` }} />
      <Input type="range" aria-label="音频播放位置" aria-valuetext={elapsed} min={0} max={duration} step="0.01" value={time} disabled={!duration}
        className="absolute inset-0 size-full cursor-pointer border-0 p-0 opacity-0" onChange={event => {
          const next = event.currentTarget.valueAsNumber;
          if (audio.current) audio.current.currentTime = next;
          setTime(next);
        }} />
    </div>
    <div className="flex items-center gap-2 text-xs tabular-nums">
      <TooltipButton data-canvas-no-pan tooltip={playing ? "暂停音频" : "播放音频"} aria-label={playing ? "暂停音频" : "播放音频"} onClick={() => {
        const player = audio.current;
        if (!player) return;
        if (!player.paused) player.pause();
        else void player.play().catch(() => setError("音频播放失败"));
      }}>{playing ? <PauseCircleIcon /> : <PlayCircleIcon />}</TooltipButton>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{error}</span>
      <span>{elapsed} / {total}</span>
    </div>
  </div>;
}
