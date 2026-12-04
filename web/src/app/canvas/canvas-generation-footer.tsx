import { Spinner } from "@/components/ui/spinner";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import { ArrowUpIcon as ArrowUp } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { SparkleIcon as Sparkles } from "@phosphor-icons/react/dist/csr/Sparkle";
import { SquareIcon as Square } from "@phosphor-icons/react/dist/csr/Square";

import { InputGroupButton } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

export type CanvasPromptOptimizationAction = {
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
};

export function CanvasGenerationFooter({
  running,
  disabled = false,
  stopping = false,
  optimization,
  className,
  onGenerate,
  onStop,
}: {
  running: boolean;
  disabled?: boolean;
  stopping?: boolean;
  optimization?: CanvasPromptOptimizationAction;
  className?: string;
  onGenerate: () => void;
  onStop: () => void;
}) {
  const actionLabel = optimization?.loading ? "停止优化" : running ? "停止生成" : "开始生成";
  return (
    <div className={cn("shrink-0", className)}>
      <div className="flex items-center justify-end gap-2">
        <TooltipHint content={actionLabel}><InputGroupButton
          key={running ? "stop" : "generate"}
          type="button"
          size="icon-sm"
          variant={running ? "destructive" : "default"}
          className="min-w-0"
          disabled={disabled || stopping}
          aria-busy={stopping}
          aria-label={actionLabel}
          onClick={running ? onStop : onGenerate}
        >
          {stopping ? <Spinner /> : running ? <Square weight="fill" /> : <ArrowUp  />}
        </InputGroupButton></TooltipHint>
      </div>
    </div>
  );
}

export function CanvasPromptOptimizationButton({ action }: { action: CanvasPromptOptimizationAction }) {
  return <TooltipButton tooltip={action.loading ? "正在优化提示词" : "优化提示词"} aria-label={action.loading ? "正在优化提示词" : "优化提示词"} disabled={action.disabled || action.loading} aria-busy={action.loading} onClick={action.onClick}>
    {action.loading ? <Spinner /> : <Sparkles />}
  </TooltipButton>;
}
