import { Label } from "@/components/ui/label";
import { LabeledField } from "@/components/labeled-field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { imageModelRoute, isGPTImage2, isGPTImage26, supportsImageResolution, supportsImageAspectRatio, googleImageCapabilities } from "@/lib/image-model-capabilities";
import { GeminiImageOptions } from "@/components/generation/gemini-image-options";
import type { ImageGenerationOptions } from "@/lib/image-generation-options";
import type { ImageOutputFormat } from "@/lib/api";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState } from "react";

import { ImageParameterLabel, ImageParameterSection } from "@/components/generation/image-parameter-ui";
import {
  imageWorkbenchQualityOptions,
  imageSizeSummary,
  IMAGE_ASPECT_RATIO_OPTIONS,
  REFERENCE_IMAGE_ASPECT_RATIOS,
  isImageResolution,
  supportsNativeImageRatio,
  buildImageSize,
  type ImageSizeSelection,
} from "@/lib/image-options";
import { ImageSizePresetControls } from "@/components/generation/image-size-preset-controls";
import { NumberInput } from "@/components/ui/number-input";
import { Switch } from "@/components/ui/switch";
import { imageOutputCountLimit, type ImageQuality } from "@/lib/api";
import { configuredImageModel } from "@/lib/image-model-definitions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type ImageSettingsValue = ImageSizeSelection & {
  snapToMultiple16: boolean;
  quality: "" | ImageQuality;
  count: number;
  imageOptions?: ImageGenerationOptions;
  outputFormat?: ImageOutputFormat;
};

export function ImageSettingsPanel({
  model,
  value,
  onChange,
  disabled = false,
  showSize = true,
  showCount = true,
  showQuality = true,
  showSnapToMultiple16 = true,
}: {
  model: string;
  value: ImageSettingsValue;
  onChange: (patch: Partial<ImageSettingsValue>) => void;
  disabled?: boolean;
  showSize?: boolean;
  showCount?: boolean;
  showQuality?: boolean;
  showSnapToMultiple16?: boolean;
}) {
  const definition = configuredImageModel(model);
  const google = googleImageCapabilities(model);
  const route = imageModelRoute(model);
  const gpt = route === "openai-image" && isGPTImage2(model);
  const formatControl = definition?.output_controls ?? gpt;
  const advancedFormats = gpt && isGPTImage26(model) && formatControl;
  const nativeSize = Boolean(definition || supportsNativeImageRatio(model));
  const upscale = google.enabled && value.imageOptions?.image_task === "upscale";
  const nativeRatios = definition?.aspect_ratios ?? IMAGE_ASPECT_RATIO_OPTIONS.map((option) => option.value).filter((ratio) => Boolean(ratio) && supportsImageAspectRatio(model, ratio));
  const resolutions = (definition?.resolutions ?? ["512", "1k", "1080p", "2k", "4k", "8k"])
    .filter(isImageResolution)
    .filter(level => level !== "auto" && supportsImageResolution(model, level) && (!upscale || ["2k", "4k", "8k"].includes(level)));
  const selectedRatio = value.aspectRatio === "custom" ? value.customRatio : value.aspectRatio;
  const qualityOptions = imageWorkbenchQualityOptions(model);
  const countLimit = value.outputFormat === "svg" || google.imageTasks.includes(value.imageOptions?.image_task || "") ? 1 : Math.max(1, Math.min(10, imageOutputCountLimit(model)));
  const count = Math.max(1, Math.min(countLimit, Math.floor(Number(value.count) || 1)));
  useEffect(() => {
    if (disabled) return;
    const patch: Partial<ImageSettingsValue> = {};
    if (value.count > countLimit) patch.count = countLimit;
    if (value.quality && !qualityOptions.some(option => option.value === value.quality)) patch.quality = "";
    if (!supportsImageResolution(model, value.resolution)) patch.resolution = "auto";
    if (value.mode === "ratio" && !supportsNativeImageRatio(model) && !selectedRatio && value.resolution !== "auto" && !patch.resolution) patch.aspectRatio = "1:1";
    if (nativeSize && value.mode === "custom" && !definition?.exact_dimensions) patch.mode = "auto";
    if (nativeSize && value.mode === "ratio" && selectedRatio && !nativeRatios.includes(selectedRatio)) patch.aspectRatio = "";
    if (!advancedFormats && (value.outputFormat === "gif" || value.outputFormat === "svg")) patch.outputFormat = "png";
    if (Object.keys(patch).length) onChange(patch);
  }, [disabled, model, definition, nativeSize, nativeRatios, qualityOptions, advancedFormats, countLimit, value, selectedRatio, onChange]);
  const computedSize = buildImageSize(value, { snapToMultiple16: value.snapToMultiple16 });
  const [width, height] = computedSize.split("x");
  const displayedWidth = value.mode === "custom" ? value.customWidth : width;
  const displayedHeight = value.mode === "custom" ? value.customHeight : height || "";

  function editDimension(key: "customWidth" | "customHeight", raw: string) {
    onChange({
      mode: "custom", aspectRatio: "", resolution: "auto",
      customWidth: displayedWidth || value.customWidth || "1024",
      customHeight: displayedHeight || value.customHeight || "1024",
      [key]: raw,
    });
  }

  function alignDimension(key: "customWidth" | "customHeight", raw: string) {
    if (value.mode !== "custom" || !value.snapToMultiple16) return;
    const dimension = Number(raw);
    if (!Number.isFinite(dimension) || dimension <= 0) return;
    const aligned = String(Math.max(16, Math.ceil(dimension / 16) * 16));
    if (aligned !== raw) onChange({ [key]: aligned });
  }

  const outputSettings = (
    <>
          {showCount ? <section className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <ImageParameterLabel help={`当前模型单次请求支持 1-${countLimit} 张图片。`}>生成数量</ImageParameterLabel>
            <NumberInput disabled={disabled} value={count} min={1} max={countLimit} controlsLayout="split" suffix="张" aria-label="生成数量" className="w-36" inputClassName="px-0 text-right text-xs font-semibold" onValueChange={(raw) => { const next = Number(raw); if (Number.isFinite(next)) onChange({ count: Math.max(1, Math.min(countLimit, Math.round(next))) }); }} />
          </section> : null}

          {gpt || formatControl ? <section className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {gpt && isGPTImage26(model) ? <div className="space-y-1.5">
                <ImageParameterLabel help="控制生成前的规划程度；高复杂度适合密集文字和复杂构图，也可能增加耗时。">复杂度</ImageParameterLabel>
                <Select disabled={disabled} value={value.imageOptions?.complexity || "high"} onValueChange={(complexity) => onChange({ imageOptions: { ...value.imageOptions, complexity: complexity as ImageGenerationOptions["complexity"] } })}>
                  <SelectTrigger aria-label="图片复杂度" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="low">低</SelectItem><SelectItem value="medium">中</SelectItem><SelectItem value="high">高（默认）</SelectItem></SelectContent>
                </Select>
              </div> : null}
              {formatControl ? <div className="space-y-1.5">
                <ImageParameterLabel>输出格式</ImageParameterLabel>
                <Select disabled={disabled} value={value.outputFormat || "png"} onValueChange={(format) => onChange({ outputFormat: format as ImageOutputFormat, ...(format === "svg" ? { count: 1 } : {}), ...(format === "gif" ? { mode: "auto" as const, resolution: "auto" as const } : {}), imageOptions: { ...value.imageOptions, background: format === "png" || format === "webp" ? value.imageOptions?.background : "auto", markup: format === "gif" || format === "svg" ? undefined : value.imageOptions?.markup } })}>
                  <SelectTrigger aria-label="图片输出格式" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{["png", "jpeg", "webp", ...(advancedFormats ? ["svg", "gif"] : [])].map((format) => <SelectItem key={format} value={format}>{format.toUpperCase()}</SelectItem>)}</SelectContent>
                </Select>
              </div> : null}
            </div>
            {gpt ? <div className="space-y-1.5">
              <ImageParameterLabel>背景</ImageParameterLabel>
              <Select disabled={disabled || value.outputFormat === "gif" || value.outputFormat === "svg"} value={value.imageOptions?.background || "auto"} onValueChange={(background) => onChange({ imageOptions: { ...value.imageOptions, background: background as ImageGenerationOptions["background"] }, ...(background === "transparent" && value.outputFormat === "jpeg" ? { outputFormat: "png" as const } : {}) })}>
                <SelectTrigger aria-label="图片背景" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="auto">自动</SelectItem><SelectItem value="opaque">不透明</SelectItem><SelectItem value="transparent">透明</SelectItem></SelectContent>
              </Select>
            </div> : null}
            {advancedFormats && value.outputFormat === "gif" ? <div className="grid grid-cols-2 gap-3">
              <LabeledField label="动画帧数">{(fieldId) => <NumberInput id={fieldId} disabled={disabled} value={value.imageOptions?.frame_count ?? 9} min={2} max={16} aria-label="动画帧数" onValueChange={(raw) => onChange({ imageOptions: { ...value.imageOptions, frame_count: Math.max(2, Math.min(16, Math.round(Number(raw) || 9))) } })} />}</LabeledField>
              <LabeledField label="每帧时长（毫秒）">{(fieldId) => <NumberInput id={fieldId} disabled={disabled} value={value.imageOptions?.frame_duration_ms ?? 200} min={20} max={2000} aria-label="每帧时长" onValueChange={(raw) => onChange({ imageOptions: { ...value.imageOptions, frame_duration_ms: Math.max(20, Math.min(2000, Math.round(Number(raw) / 10) * 10 || 200)) } })} />}</LabeledField>
            </div> : null}
            {value.outputFormat === "gif" || value.outputFormat === "svg" ? <p className="text-xs text-muted-foreground">支持参考图，完成后一次返回。不能使用遮罩。{value.outputFormat === "gif" ? "GIF 建议使用自动尺寸。" : ""}</p> : null}
          </section> : null}
    </>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {showSize || (showQuality && qualityOptions.length > 1) ? <div role="group" aria-label="画面设置" className="grid min-w-0 gap-4">
          {showQuality && qualityOptions.length > 1 ? <section className="space-y-1.5">
            <ImageParameterLabel help="选择画面精细程度，更高质量通常需要更长生成时间。">画面质量</ImageParameterLabel>
            <ToggleGroup type="single" size="sm" variant="outline" spacing={0} value={value.quality || "auto"} onValueChange={(quality) => { if (quality) onChange({ quality: quality === "auto" ? "" : quality as ImageQuality }); }} disabled={disabled} aria-label="图片质量" className="grid w-full auto-cols-fr grid-flow-col">
              {qualityOptions.map((option) => (
                <ToggleGroupItem key={option.value || "auto"} value={option.value || "auto"} className="h-8 min-w-0 px-1">
                  {option.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </section> : null}

          {showSize && <ImageSizePresetControls value={value} disabled={disabled} onChange={onChange}
            ratios={nativeSize ? nativeRatios : REFERENCE_IMAGE_ASPECT_RATIOS} resolutions={resolutions}
            nativeRatio={supportsNativeImageRatio(model)} upscale={upscale} summary={imageSizeSummary(model, value, value.snapToMultiple16)} />}

          {showSize && (!nativeSize || definition?.exact_dimensions) ? <section className="grid gap-2" aria-label="自定义尺寸">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <ImageParameterLabel>尺寸（px）</ImageParameterLabel>
              {showSnapToMultiple16 ? <Label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>16 倍数对齐</span>
                <Switch disabled={disabled} checked={value.snapToMultiple16} aria-label="16倍数对齐" onCheckedChange={(checked) => onChange({ snapToMultiple16: checked })} />
              </Label> : null}
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
              <DimensionInput
                disabled={disabled}
                prefix="W"
                value={displayedWidth}
                onChange={(raw) => editDimension("customWidth", raw)}
                onBlur={(raw) => alignDimension("customWidth", raw)}
              />
              <X className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <DimensionInput
                disabled={disabled}
                prefix="H"
                value={displayedHeight}
                onChange={(raw) => editDimension("customHeight", raw)}
                onBlur={(raw) => alignDimension("customHeight", raw)}
              />
            </div>
          </section> : null}
      </div> : null}

      <GeminiImageOptions model={model} value={value.imageOptions} disabled={disabled} onChange={(imageOptions) => onChange({ imageOptions, ...(imageOptions.image_task ? { count: 1 } : {}), ...(imageOptions.image_task === "upscale" && !["2k", "4k", "8k"].includes(value.resolution) ? { resolution: "2k" as const } : {}) })} />
      {showCount || gpt || formatControl ? <div role="group" aria-label="输出设置" className="min-w-0 border-t pt-2">
        {gpt || formatControl ? (
        <ImageParameterSection className="border-t-0 pt-0" title="输出设置" summary={[showCount ? `${count} 张` : "", (value.outputFormat || "png").toUpperCase()].filter(Boolean).join(" · ")}>
          {outputSettings}
        </ImageParameterSection>
        ) : outputSettings}
      </div> : null}
    </div>
  );
}

function DimensionInput({
  disabled,
  prefix,
  value,
  onChange,
  onBlur,
}: {
  disabled: boolean;
  prefix: "W" | "H";
  value: string;
  onChange: (value: string) => void;
  onBlur: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const initialValue = useRef(value);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [editing, value]);

  return (
    <InputGroup className="min-w-0">
      <InputGroupAddon align="inline-start">{prefix}</InputGroupAddon>
      <InputGroupInput
        type="number"
        inputMode="numeric"
        min="1"
        step="1"
        aria-label={prefix === "W" ? "图片宽度" : "图片高度"}
        disabled={disabled}
        value={draft}
        placeholder="自动"
        onFocus={() => { initialValue.current = value; setEditing(true); }}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          onChange(next);
        }}
        onBlur={() => {
          setEditing(false);
          if (draft !== initialValue.current) onBlur(draft);
        }}
        className="px-0 disabled:opacity-100"
      />
    </InputGroup>
  );
}
