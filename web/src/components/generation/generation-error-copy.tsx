import { CodeBlockCopyButton } from "@/components/ui/code-block";
import { generationErrorReport, type GenerationErrorDetails } from "./generation-error-report";

export function GenerationErrorCopy(report: GenerationErrorDetails) {
  return <CodeBlockCopyButton value={generationErrorReport(report)} aria-label="复制脱敏报错信息" data-tooltip="复制脱敏报错信息"
    data-canvas-no-pan onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} />;
}
