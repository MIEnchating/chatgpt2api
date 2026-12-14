import { ManagementPanel } from "@/components/management-page";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const previewRatios = [
  [4 / 5, 1, 3 / 4],
  [1, 3 / 4, 4 / 5],
  [3 / 4, 4 / 5, 1],
  [4 / 5, 3 / 4, 1],
  [1, 4 / 5, 3 / 4],
  [3 / 4, 1, 4 / 5],
];

export function PromptMarketSkeleton({ label = "正在加载素材" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="@container/market">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="grid w-full min-w-0 grid-cols-1 gap-2.5 sm:gap-section @[320px]/market:grid-cols-2 @[768px]/market:grid-cols-3 @[1024px]/market:grid-cols-4 @[1280px]/market:grid-cols-5 @[1536px]/market:grid-cols-6">
        {previewRatios.map((ratios, column) => (
          <div key={column} className="flex min-w-0 flex-col gap-2.5 sm:gap-section">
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
        <div className="shrink-0 space-y-3 border-b border-border px-page pt-page pb-3 [@media(max-height:540px)]:space-y-2 [@media(max-height:540px)]:py-2">
          <div className="grid grid-cols-[1fr_auto] items-center gap-2 md:flex md:justify-between">
            <h1 className="text-xl font-bold md:text-2xl">素材库</h1>
            <Skeleton className="h-8 w-28 motion-reduce:animate-none md:w-full md:max-w-3xl" />
            <Skeleton className="col-span-2 h-8 motion-reduce:animate-none md:hidden" />
          </div>
          <Skeleton className="h-7 motion-reduce:animate-none" />
        </div>
        <div className="min-h-0 flex-1 overflow-hidden px-page pt-section">
          <PromptMarketSkeleton />
        </div>
      </ManagementPanel>
    </section>
  );
}
