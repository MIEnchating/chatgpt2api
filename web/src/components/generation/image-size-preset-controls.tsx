import { AspectRatioGlyph, AspectRatioOptionButton } from "@/components/generation/aspect-ratio-option";
import { ImageParameterLabel } from "@/components/generation/image-parameter-ui";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { isImageAspectRatio, type ImageResolution, type ImageSizeSelection } from "@/lib/image-options";

export function ImageSizePresetControls({ value, ratios, resolutions, nativeRatio, summary, upscale, disabled, onChange }: {
  value: ImageSizeSelection;
  ratios: readonly string[];
  resolutions: readonly ImageResolution[];
  nativeRatio: boolean;
  summary: string;
  upscale: boolean;
  disabled: boolean;
  onChange: (patch: Partial<ImageSizeSelection>) => void;
}) {
  const ratio = value.mode === "ratio" ? value.aspectRatio === "custom" ? value.customRatio : value.aspectRatio : "";
  const resolution = value.mode === "ratio" || upscale ? value.resolution : "auto";
  const fixedRatio = !nativeRatio && resolution !== "auto";
  const selectRatio = (next: string) => {
    if (next === "auto") {
      if (fixedRatio) return;
      onChange({ mode: resolution === "auto" ? "auto" : "ratio", aspectRatio: "", resolution });
      return;
    }
    onChange({ mode: "ratio", aspectRatio: isImageAspectRatio(next) ? next : "custom", customRatio: next, resolution });
  };
  const selectResolution = (next: string) => {
    if (!next) return;
    const aspectRatio = ratio || (nativeRatio || next === "auto" ? "" : "1:1");
    onChange({
      mode: !aspectRatio && next === "auto" ? "auto" : "ratio",
      aspectRatio: isImageAspectRatio(aspectRatio) ? aspectRatio : "custom",
      resolution: next as ImageResolution,
    });
  };

  return <>
    {resolutions.length > 0 && <section className="grid min-w-0 gap-2">
      <div className="flex items-center justify-between gap-2">
        <ImageParameterLabel>分辨率</ImageParameterLabel>
        <output aria-label="生效尺寸" className="text-xs text-muted-foreground tabular-nums">{summary}</output>
      </div>
      <ToggleGroup type="single" size="sm" variant="outline" spacing={0} value={value.mode === "custom" ? "" : resolution}
        disabled={disabled} aria-label="图片分辨率" className="grid w-full auto-cols-fr grid-flow-col" onValueChange={selectResolution}>
        {!upscale && <ToggleGroupItem className="h-8 min-w-0 px-1" value="auto">自动</ToggleGroupItem>}
        {resolutions.map(level => <ToggleGroupItem key={level} className="h-8 min-w-0 px-1" value={level}>{level.toUpperCase()}</ToggleGroupItem>)}
      </ToggleGroup>
    </section>}
    {ratios.length > 0 && <section className="grid min-w-0 gap-2">
      <div className="flex items-center justify-between gap-2">
        <ImageParameterLabel>宽高比</ImageParameterLabel>
        {ratios.length <= 8 && <Toggle size="sm" pressed={!ratio && value.mode !== "custom"} disabled={disabled || upscale || fixedRatio}
          aria-label="图片自动尺寸" onClick={() => selectRatio("auto")}>自动</Toggle>}
      </div>
      {ratios.length > 8 ? <Select disabled={disabled || upscale} value={value.mode === "custom" ? "" : ratio || "auto"} onValueChange={selectRatio}>
        <SelectTrigger className="w-full" aria-label="图片画幅比例"><SelectValue placeholder="自定义尺寸" /></SelectTrigger>
        <SelectContent><SelectItem value="auto" disabled={fixedRatio}>自动</SelectItem>{ratios.map(item => <SelectItem key={item} value={item} aria-label={item} textValue={item}><AspectRatioGlyph ratio={item} />{item}</SelectItem>)}</SelectContent>
      </Select> : <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="图片常用比例">
        {ratios.map(item => <AspectRatioOptionButton key={item} active={ratio === item} disabled={disabled || upscale}
          aria-label={`图片 ${item}`} label={item} ratio={item} layout="preview" onClick={() => selectRatio(item)} />)}
      </div>}
    </section>}
  </>;
}
