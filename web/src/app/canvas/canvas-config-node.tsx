import { Badge } from "@/components/ui/badge";
import type { CanvasNode } from "@/services/api/canvas";
import { nodeMeta } from "./canvas-node-icons";

const inputUnits = { text: "条文本", image: "张图片", video: "段视频", audio: "段音频" };
const inputTypes = ["text", "image", "video", "audio"] as const;
export type ConfigInputSummary = Record<typeof inputTypes[number], number> & { prompt: string };

export function CanvasConfigNode({ node, inputs }: { node: CanvasNode; inputs: ConfigInputSummary }) {
  const mode = node.generation_mode || "image";
  const model = {
    text: node.generation_text_model, image: node.generation_model,
    audio: node.generation_audio_model, video: node.generation_video_model,
  }[mode];
  const { icon: Icon } = nodeMeta[mode];
  const connected = inputTypes.filter(type => inputs[type] > 0);
  return <div className="flex size-full min-w-0 flex-col gap-3 bg-card p-4">
    <div className="flex shrink-0 items-center gap-2">
      <Icon className="size-4 shrink-0" />
      <span className="shrink-0 font-medium">{mode === "text" ? "文本" : nodeMeta[mode].label}生成</span>
      <span className="ml-auto truncate text-xs text-muted-foreground" data-tooltip={model}>{model || "默认模型"}</span>
    </div>
    <div className="min-h-0 flex-1 overflow-hidden border-t pt-3 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
      {inputs.prompt.trim() || <span className="text-muted-foreground">{connected.length ? "使用已连接的内容生成" : "连接参考节点，或在下方输入提示词"}</span>}
    </div>
    {connected.length > 0 && <div className="flex shrink-0 flex-wrap gap-1.5">
      {connected.map(type => {
        const InputIcon = nodeMeta[type].icon;
        return <Badge key={type} variant="secondary"><InputIcon />{inputs[type]} {inputUnits[type]}</Badge>;
      })}
    </div>}
  </div>;
}
