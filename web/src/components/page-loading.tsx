import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { MountainsIcon } from "@phosphor-icons/react/dist/csr/Mountains";
import { PlayCircleIcon } from "@phosphor-icons/react/dist/csr/PlayCircle";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";
import { VideoCameraIcon } from "@phosphor-icons/react/dist/csr/VideoCamera";
import { WaveformIcon } from "@phosphor-icons/react/dist/csr/Waveform";

import { GenerationDots } from "@/components/generation/generation-progress";
import { Card } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/loading-state";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const revealDelay = 300;
type LoadingTimeline = { initial: boolean; startedAt: number | null; pending: number };
const LoadingContext = createContext<RefObject<LoadingTimeline> | null>(null);

export function PageLoadingScope({ initial, children }: { initial: boolean; children: ReactNode }) {
  // Only the first route can keep the startup animation across consecutive loading steps.
  const timeline = useRef<LoadingTimeline>({ initial, startedAt: null, pending: 0 });
  useLayoutEffect(() => {
    if (!timeline.current.pending) timeline.current.initial = false;
  }, []);
  return <LoadingContext value={timeline}>{children}</LoadingContext>;
}

const previews = [
  { type: "image", icon: ImageSquareIcon, position: "left-[21%] top-[24%] -rotate-6" },
  { type: "text", icon: TextTIcon, position: "left-[77%] top-[22%] rotate-5" },
  { type: "audio", icon: WaveformIcon, position: "left-[23%] top-[78%] rotate-4 [@container(height<24rem)]:top-[82%]" },
  { type: "video", icon: VideoCameraIcon, position: "left-[79%] top-[76%] -rotate-5 [@container(height<24rem)]:top-[82%]" },
] as const;

function LoadingBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden [container-type:size]">
      <div className="canvas-image-preview-grid absolute inset-0 mask-[radial-gradient(ellipse,transparent_12%,black_58%,transparent_86%)]" />
      <div className="absolute inset-0 m-auto h-[min(64%,26rem)] w-[min(100%,72rem)] mask-x-from-80% mask-y-from-42%">
        <GenerationDots active />
      </div>
      {previews.map(({ type, icon: Icon, position }) => (
        <Card
          key={type}
          size="sm"
          className={cn(
            "absolute w-[clamp(7rem,min(17cqw,36cqh),16rem)] -translate-1/2 gap-3 p-3 opacity-80 [@container(height<28rem)]:scale-75 [@container(height<20rem)]:hidden [&_[data-slot=skeleton]]:animate-none",
            position,
          )}
        >
          <div className="flex items-center gap-2">
            <Icon className="size-4 shrink-0 sm:size-5" />
            <Skeleton className="h-2 w-2/5" />
          </div>
          {type === "text" ? (
            <div className="grid gap-2">
              <Skeleton className="h-2" />
              <Skeleton className="h-2 w-5/6" />
              <Skeleton className="h-2 w-3/5" />
            </div>
          ) : type === "audio" ? (
            <div className="flex h-9 items-center gap-0.5 sm:gap-1">
              {[18, 42, 67, 35, 88, 55, 30, 45, 22, 62, 98, 75, 34, 54, 38, 20].map((height, i) => (
                <Skeleton key={i} className="flex-1" style={{ height: `${height}%` }} />
              ))}
            </div>
          ) : (
            <Skeleton className="grid aspect-video w-full place-items-center">
              {type === "image" ? <MountainsIcon className="size-6 opacity-40 sm:size-9" /> : <PlayCircleIcon className="size-6 opacity-40 sm:size-9" />}
            </Skeleton>
          )}
        </Card>
      ))}
    </div>
  );
}

function useLoadingPhase() {
  const scope = useContext(LoadingContext);
  const [phase, setPhase] = useState<{ initial: boolean; fade: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!scope) throw new Error("PageLoading requires a PageLoadingScope");
    const timeline = scope.current;
    const now = performance.now();
    timeline.startedAt ??= now;
    timeline.pending++;
    const remaining = revealDelay - (now - timeline.startedAt);
    let timer: number | undefined;
    if (remaining > 0) {
      timer = window.setTimeout(() => setPhase({ initial: timeline.initial, fade: true }), remaining);
    } else {
      setPhase({ initial: timeline.initial, fade: false });
    }
    return () => {
      window.clearTimeout(timer);
      timeline.pending--;
      // Suspense and the next loading step can swap in the same React commit.
      queueMicrotask(() => {
        if (!timeline.pending) {
          timeline.startedAt = null;
          timeline.initial = false;
        }
      });
    };
  }, [scope]);

  return phase;
}

const fadeIn = "motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150";
type LoadingProps = { label: string; className?: string };

export function PageLoading({ label, className }: LoadingProps) {
  const phase = useLoadingPhase();
  if (!phase) return <div data-page-loading aria-hidden="true" className={cn("h-full min-h-0 w-full", className)} />;

  return (
    <LoadingState
      data-page-loading
      data-initial-loading={phase.initial || undefined}
      label={label}
      className={cn("relative isolate min-h-0 w-full overflow-hidden py-4", phase.fade && fadeIn, className)}
      indicator={phase.initial ? (
        <>
          <LoadingBackdrop />
          <GenerationDots active line />
        </>
      ) : (
        <Progress aria-hidden="true" value={null} className="w-40 max-w-full" />
      )}
    />
  );
}

export function ContentLoading({ label, className, children, ...props }: LoadingProps & { children?: ReactNode }) {
  const phase = useLoadingPhase();
  const layout = cn("h-full min-h-0 w-full", phase?.fade && fadeIn, className);
  if (!phase) return <div {...props} data-content-loading aria-hidden="true" className={cn(layout, "opacity-0")} />;
  if (!children) return <LoadingState {...props} data-content-loading compact label={label} className={layout} />;

  return (
    <div {...props} data-content-loading role="status" aria-label={label} className={cn(layout, "motion-reduce:[&_[data-slot=skeleton]]:animate-none")}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function FormLoading({ label, className }: LoadingProps) {
  return (
    <ContentLoading label={label} className={cn("mx-auto max-w-4xl overflow-hidden p-1", className)}>
      <Card className="gap-6 p-6">
        <Skeleton className="h-5 w-1/3" />
        {[0, 1, 2].map(i => (
          <div key={i} className="grid gap-2">
            <Skeleton className="h-3 w-1/4" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </Card>
    </ContentLoading>
  );
}
