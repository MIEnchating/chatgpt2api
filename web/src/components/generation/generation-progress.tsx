import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { normalizeGenerationProgress } from "@/lib/generation-task-contract";
import { cn } from "@/lib/utils";

const lineSize = 14;

export function GenerationDots({ active, line = false }: { active: boolean; line?: boolean }) {
  if (line) {
    return (
      <div aria-hidden="true" data-active={active} className="generation-line relative flex h-9 items-center gap-1.5">
        {Array.from({ length: lineSize }, (_, index) => (
          <Skeleton
            key={index}
            className="size-2 animate-none"
            style={{
              backgroundSize: `${lineSize * 100}% 100%`,
              backgroundPosition: `${(index / (lineSize - 1)) * 100}% center`,
              animationDelay: `calc((${(index + 0.5) / lineSize} - 1 - var(--sweep-start)) * var(--sweep-duration))`,
            }}
          />
        ))}
      </div>
    );
  }

  return (
    <Skeleton
      aria-hidden="true"
      data-active={active}
      className="generation-dots pointer-events-none absolute inset-0 animate-none overflow-hidden"
    />
  );
}

export function GenerationProgress({ progress, label = "生成进度", className }: {
  progress?: number;
  label?: string;
  className?: string;
}) {
  const value = normalizeGenerationProgress(progress);
  return (
    <div className={cn("min-w-0 w-full space-y-2", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="min-w-0 break-words">{label}</span>
        <span className="shrink-0 tabular-nums">{value === undefined ? "等待进度更新" : `${value}%`}</span>
      </div>
      <Progress
        value={value ?? null}
        aria-label={label}
        aria-valuetext={value === undefined ? "等待进度更新" : `${value}%`}
      />
    </div>
  );
}
