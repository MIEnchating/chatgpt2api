import { SlidersHorizontalIcon as Settings2 } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { Badge } from "@/components/ui/badge";
import { ItemMedia } from "@/components/ui/item";

export function CanvasConfigNode({ inputs }: { inputs: { text: number; image: number; video: number; audio: number } }) {
  return <div className="flex size-full flex-col gap-3 bg-card p-3">
    <div className="flex items-center gap-2.5">
      <ItemMedia variant="icon" className="flex size-8 shrink-0 items-center justify-center"><Settings2 className="size-4" /></ItemMedia>
      <span className="text-sm font-semibold">生成配置</span>
    </div>
    <div className="grid grid-cols-2 gap-1.5 text-[11px] text-muted-foreground">
      <Badge variant="secondary" className="flex items-center justify-between gap-1"><span>提示词</span><span className="font-medium tabular-nums text-foreground">{inputs.text} 个</span></Badge>
      <Badge variant="secondary" className="flex items-center justify-between gap-1"><span>参考图</span><span className="font-medium tabular-nums text-foreground">{inputs.image} 张</span></Badge>
      <Badge variant="secondary" className="flex items-center justify-between gap-1"><span>视频</span><span className="font-medium tabular-nums text-foreground">{inputs.video} 个</span></Badge>
      <Badge variant="secondary" className="flex items-center justify-between gap-1"><span>音频</span><span className="font-medium tabular-nums text-foreground">{inputs.audio} 个</span></Badge>
    </div>
  </div>;
}
