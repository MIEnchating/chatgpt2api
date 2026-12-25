import { LabeledField } from "@/components/labeled-field";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { googleImageCapabilities } from "@/lib/image-model-capabilities";
import type { ImageGenerationOptions } from "@/lib/image-generation-options";

export function GeminiImageOptions({ model, value = {}, onChange, disabled = false }: {
  model: string;
  value?: ImageGenerationOptions;
  onChange: (options: ImageGenerationOptions) => void;
  disabled?: boolean;
}) {
  const capabilities = googleImageCapabilities(model);
  if (!capabilities.enabled) return null;
  const upscale = value.image_task === "upscale" && capabilities.imageTasks.includes("upscale");
  function updateOptions(options: ImageGenerationOptions) {
    const next = { ...options };
    if (!capabilities.thinkingLevels.includes(next.thinking_level || "")) delete next.thinking_level;
    if (!capabilities.webSearch) delete next.web_search;
    if (!capabilities.imageSearch) delete next.image_search;
    if (!capabilities.transparentBackground) delete next.background;
    if (!capabilities.imageTasks.includes(next.image_task || "")) delete next.image_task;
    onChange(next);
  }
  const thinkingLabels: Record<string, string> = { minimal: "最少", low: "低", medium: "中", high: "高" };
  return <Card size="sm" role="group" aria-label="Google 生图设置">
    <CardHeader><CardTitle>Google 生图设置</CardTitle></CardHeader>
    <CardContent className="grid gap-4">
      {capabilities.thinkingLevels.length > 0 ? <LabeledField label="思考等级">{(id) => <Select disabled={disabled || upscale} value={capabilities.thinkingLevels.includes(value.thinking_level || "") ? value.thinking_level : "auto"} onValueChange={(level) => updateOptions({ ...value, thinking_level: level === "auto" ? undefined : level as ImageGenerationOptions["thinking_level"] })}>
        <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="auto">模型默认</SelectItem>{capabilities.thinkingLevels.map((level) => <SelectItem key={level} value={level}>{thinkingLabels[level] || level}</SelectItem>)}</SelectContent>
      </Select>}</LabeledField> : null}
      {capabilities.webSearch ? <Label className="flex items-center justify-between gap-3"><span>网页搜索</span><Switch disabled={disabled || upscale} checked={value.web_search === true && !upscale} onCheckedChange={(web_search) => updateOptions({ ...value, web_search })} /></Label> : null}
      {capabilities.imageSearch ? <Label className="flex items-center justify-between gap-3"><span>图片搜索</span><Switch disabled={disabled || upscale} checked={value.image_search === true && !upscale} onCheckedChange={(image_search) => updateOptions({ ...value, image_search })} /></Label> : null}
      <LabeledField label="回复内容">{(id) => <Select disabled={disabled} value={value.response_mode || "auto"} onValueChange={(mode) => updateOptions({ ...value, response_mode: mode === "auto" ? undefined : mode as ImageGenerationOptions["response_mode"] })}>
        <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="auto">模型默认</SelectItem><SelectItem value="image">仅图片</SelectItem><SelectItem value="image_text">图片和文字</SelectItem></SelectContent>
      </Select>}</LabeledField>
      {capabilities.transparentBackground ? <LabeledField label="图片背景">{(id) => <Select disabled={disabled || upscale} value={value.background || "auto"} onValueChange={(background) => updateOptions({ ...value, background: background as ImageGenerationOptions["background"] })}>
        <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="auto">自动</SelectItem><SelectItem value="opaque">不透明</SelectItem><SelectItem value="transparent">透明</SelectItem></SelectContent>
      </Select>}</LabeledField> : null}
      {capabilities.imageTasks.length > 0 ? <LabeledField label="图片任务">{(id) => <Select disabled={disabled} value={value.image_task || "auto"} onValueChange={(task) => updateOptions({ ...value, image_task: task === "auto" ? undefined : task as ImageGenerationOptions["image_task"], ...(task === "upscale" ? { thinking_level: undefined, web_search: false, image_search: false, background: undefined } : {}) })}>
        <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="auto">生成或编辑</SelectItem>{capabilities.imageTasks.map((task) => <SelectItem key={task} value={task}>{task === "upscale" ? "放大参考图" : "分层 SVG"}</SelectItem>)}</SelectContent>
      </Select>}</LabeledField> : null}
      {upscale ? <p className="text-xs text-muted-foreground">每张参考图返回一张结果。{model === "gemini-nano-banana-3" ? "放大到 8K 需要至少 2K 档的原图。" : null}</p> : value.image_task === "svg_layering" ? <p className="text-xs text-muted-foreground">返回可编辑的分层 SVG 和图片预览。</p> : null}
    </CardContent>
  </Card>;
}
