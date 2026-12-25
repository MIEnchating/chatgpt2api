import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty";
import { CursorIcon as MousePointer2 } from "@phosphor-icons/react/dist/csr/Cursor";
import { nodeMeta } from "./canvas-node-icons";
import type { CanvasCreatableNodeType } from "./canvas-node-specs";

export function CanvasEmptyState({ types, onCreate }: { types: CanvasCreatableNodeType[]; onCreate: (type: CanvasCreatableNodeType) => void }) {
  return <Empty data-canvas-empty-state className="pointer-events-none absolute inset-x-5 top-16 bottom-[calc(var(--canvas-dock-clearance)+1rem)] w-auto gap-5 p-0 @container/canvas-empty sm:inset-x-8">
      <EmptyHeader>
        <EmptyTitle role="heading" aria-level={2}>从一个节点开始</EmptyTitle>
        <EmptyDescription>添加内容、连接节点，构建你的创作画布</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="max-w-[720px] gap-5">
      <div className="flex flex-wrap justify-center gap-2">
        {types.map(id => {
          const { label, icon: Icon } = nodeMeta[id];
          return <Button variant="outline" key={id} type="button" onClick={() => onCreate(id)} className="pointer-events-auto inline-flex items-center">
            <Icon className="shrink-0 text-muted-foreground" />{label}
          </Button>;
        })}
      </div>
      <EmptyDescription className="flex items-center justify-center gap-1.5"><MousePointer2 className="size-3.5 shrink-0" /><span>也可以双击空白处添加，或直接拖入资产</span></EmptyDescription>
      </EmptyContent>
  </Empty>;
}
