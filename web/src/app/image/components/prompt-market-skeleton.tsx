import { ManagementHeader, ManagementPanel } from "@/components/management-page";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const previewRatios = [
  [4 / 5, 1, 3 / 4],
  [1, 3 / 4, 4 / 5],
  [3 / 4, 4 / 5, 1],
  [4 / 5, 3 / 4, 1],
];

export function PromptMarketSkeleton({ label = "正在加载素材" }: { label?: string }) {
  return (
    <div role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="grid w-full min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {previewRatios.map((ratios, column) => (
          <div key={column} className="flex min-w-0 flex-col gap-3">
            {ratios.map((ratio, row) => (
              <Card key={row} className="gap-0 p-0">
                <Skeleton className="w-full motion-reduce:animate-none" style={{ aspectRatio: ratio }} />
              </Card>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PromptLibrarySkeleton() {
  return (
    <section aria-label="素材库" className="flex h-full min-h-0 min-w-0 flex-col">
      <ManagementPanel className="flex-1">
        <ManagementHeader title="素材库" description="搜索、筛选并收藏提示词，保存为资产或直接套用。" />
        <div aria-hidden="true" className="grid shrink-0 gap-2 border-b border-border px-4 py-2.5 md:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_auto] sm:px-6 sm:py-3">
          <Skeleton className="h-9 motion-reduce:animate-none" />
          <Skeleton className="h-9 motion-reduce:animate-none" />
          <Skeleton className="h-10 w-56 max-w-full motion-reduce:animate-none" />
        </div>
        <div className="min-h-0 flex-1 overflow-hidden px-4 py-3 sm:px-6 sm:py-4">
          <PromptMarketSkeleton />
        </div>
      </ManagementPanel>
    </section>
  );
}
