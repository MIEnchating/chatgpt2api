import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";

import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function PromptMarketSourceAlert({ sources, loading, onRetry }: { sources: string[]; loading: boolean; onRetry: () => void }) {
  if (!sources.length) return null;
  return (
    <ErrorAlert className="mb-3 flex flex-wrap items-center gap-2">
      <AlertDescription className="min-w-0 flex-[1_1_16rem] [overflow-wrap:anywhere]">资产来源读取失败：{sources.join("、")}</AlertDescription>
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={onRetry}>
        <ArrowClockwiseIcon />重试失败来源
      </Button>
    </ErrorAlert>
  );
}
