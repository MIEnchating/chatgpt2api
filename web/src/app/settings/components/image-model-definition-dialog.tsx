"use client";

import { FieldSet, FieldLegend, FieldError } from "@/components/ui/field";

import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";

import { Item } from "@/components/ui/item";

import { useState } from "react";
import { ArrowCounterClockwiseIcon as RotateCcw } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { FloppyDiskIcon as Save } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { imageProtocolLabels, type ImageAdapterProtocol, type ImageModelDefinition } from "@/lib/image-model-definitions";
import { imageModelDefaults, defaultImageModelRoute, googleImageCapabilities } from "@/lib/image-model-capabilities";

export function ImageModelDefinitionDialog({ model, definition, onClose, onChange }: {
  model: string;
  definition?: ImageModelDefinition;
  onClose: () => void;
  onChange: (definition?: ImageModelDefinition) => void;
}) {
  const [draft, setDraft] = useState(() => {
    const route = defaultImageModelRoute(model);
    return definition || imageModelDefaults(model, route === "google-gemini-image" || route === "xai-image" ? route : "openai-image");
  });
  const [ratios, setRatios] = useState(draft.aspect_ratios.join(", "));
  const [error, setError] = useState("");
  const google = googleImageCapabilities(model, draft);
  function selectProtocol(protocol: ImageAdapterProtocol) {
    const next = imageModelDefaults(model, protocol);
    setDraft(next);
    setRatios(next.aspect_ratios.join(", "));
    setError("");
  }
  function apply() {
    const aspectRatios = [...new Set(ratios.split(/[,，\s]+/).filter(Boolean))];
    if (aspectRatios.some((value) => !/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(value) || value.split(":").some((part) => !(Number(part) > 0 && Number(part) <= 100)))) {
      setError("画幅比例格式应为 1:1、16:9，数值须大于 0 且不超过 100");
      return;
    }
    if (!Number.isInteger(draft.max_reference_images) || draft.max_reference_images < 0 || draft.max_reference_images > 100 || !Number.isInteger(draft.max_output_count) || draft.max_output_count < 1 || draft.max_output_count > 15) {
      setError("参考图数量应为 0-100，单次生成数量应为 1-15");
      return;
    }
    onChange({ ...draft, aspect_ratios: aspectRatios, mask: draft.mask && draft.max_reference_images > 0 });
    onClose();
  }
  function toggleValue(key: "resolutions" | "quality_values", value: string, checked: boolean) {
    setDraft((current) => ({ ...current, [key]: checked ? [...current[key], value] : current[key].filter((item) => item !== value) }));
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] sm:max-w-xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>图片模型协议与能力</DialogTitle>
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{model}</p>
        </DialogHeader><ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
        <div className="grid min-w-0 gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="image-adapter-protocol" className="text-sm font-medium">调用协议</Label>
            <Select value={draft.protocol} onValueChange={(value) => selectProtocol(value as ImageAdapterProtocol)}>
              <SelectTrigger id="image-adapter-protocol" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(imageProtocolLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="image-adapter-ratios" className="text-sm font-medium">画幅比例</Label>
            <Input id="image-adapter-ratios" value={ratios} onChange={(event) => setRatios(event.target.value)} placeholder="1:1, 16:9, 9:16" />
          </div>
          <FieldSet className="grid gap-2">
            <FieldLegend variant="label">分辨率</FieldLegend>
            <div className="flex flex-wrap gap-x-5 gap-y-3">{["512", "1k", "2k", "4k", ...(draft.protocol === "google-gemini-image" ? ["8k"] : []), ...(draft.protocol === "openai-image" ? ["1080p"] : [])].map((value) => (
              <Item key={value} variant="outline" asChild><Label className="flex min-h-9 cursor-pointer items-center gap-2 px-3"><Checkbox checked={draft.resolutions.includes(value)} onCheckedChange={(checked) => toggleValue("resolutions", value, checked === true)} />{value.toUpperCase()}</Label></Item>
            ))}</div>
          </FieldSet>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2"><Label htmlFor="image-adapter-references" className="text-sm font-medium">最多参考图</Label><Input id="image-adapter-references" type="number" min={0} max={100} value={draft.max_reference_images} onChange={(event) => setDraft({ ...draft, max_reference_images: event.target.valueAsNumber })} /></div>
            <div className="grid gap-2"><Label htmlFor="image-adapter-count" className="text-sm font-medium">单次最多生成</Label><Input id="image-adapter-count" type="number" min={1} max={15} value={draft.max_output_count} onChange={(event) => setDraft({ ...draft, max_output_count: event.target.valueAsNumber })} /></div>
          </div>
          {draft.protocol !== "google-gemini-image" ? <FieldSet className="grid gap-2">
            <FieldLegend variant="label">质量档位</FieldLegend>
            <div className="flex flex-wrap gap-4">{[["low", "低"], ["medium", "中"], ["high", "高"], ...(draft.protocol === "openai-image" ? [["xhigh", "超高"], ["max", "最高"]] : [])].map(([value, label]) => (
              <Label key={value} className="flex items-center gap-2 text-sm"><Checkbox checked={draft.quality_values.includes(value)} onCheckedChange={(checked) => toggleValue("quality_values", value, checked === true)} />{label}</Label>
            ))}</div>
          </FieldSet> : null}
          {draft.protocol === "google-gemini-image" ? <FieldSet className="grid gap-3">
            <FieldLegend variant="label">Google 图片能力</FieldLegend>
            <div className="flex flex-wrap gap-4">{["minimal", "low", "medium", "high"].map((level) => <Label key={level} className="flex items-center gap-2"><Checkbox checked={google.thinkingLevels.includes(level)} onCheckedChange={(checked) => setDraft({ ...draft, thinking_levels: checked === true ? [...google.thinkingLevels, level] : google.thinkingLevels.filter((item) => item !== level) })} />{level}</Label>)}</div>
            <div className="grid gap-3 sm:grid-cols-2">{([["web_search", "网页搜索", google.webSearch], ["image_search", "图片搜索", google.imageSearch], ["transparent_background", "透明背景", google.transparentBackground]] as const).map(([key, label, checked]) => <Label key={key} className="flex items-center gap-2"><Checkbox checked={checked} onCheckedChange={(value) => setDraft({ ...draft, [key]: value === true })} />{label}</Label>)}</div>
            <div className="flex flex-wrap gap-4">{([["upscale", "图片放大"], ["svg_layering", "分层 SVG"]] as const).map(([task, label]) => <Label key={task} className="flex items-center gap-2"><Checkbox checked={google.imageTasks.includes(task)} onCheckedChange={(checked) => setDraft({ ...draft, image_tasks: checked === true ? [...google.imageTasks, task] : google.imageTasks.filter((item) => item !== task) })} />{label}</Label>)}</div>
          </FieldSet> : null}
          <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
            {([
              ["streaming", "流式输出", draft.protocol !== "google-gemini-image"],
              ["mask", "遮罩编辑", draft.protocol === "openai-image" && draft.max_reference_images > 0],
              ["output_controls", "输出格式与压缩", draft.protocol === "openai-image"],
              ["exact_dimensions", "精确像素尺寸", draft.protocol === "openai-image"],
            ] as const).filter(([, , enabled]) => enabled).map(([key, label]) => (
              <Item key={key} variant="outline" asChild><Label className="flex min-h-10 cursor-pointer items-center gap-2 px-3"><Checkbox checked={draft[key]} onCheckedChange={(checked) => setDraft({ ...draft, [key]: checked === true })} />{label}</Label></Item>
            ))}
          </div>
          {error ? <FieldError>{error}</FieldError> : null}
        </div>
        </ScrollArea><DialogFooter className="sm:justify-between">
          <Button variant="ghost" onClick={() => { onChange(undefined); onClose(); }}><RotateCcw  />恢复内置配置</Button>
          <Button onClick={apply}><Save  />应用配置</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
