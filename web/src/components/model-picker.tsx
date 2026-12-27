import { ModelDraftContext } from "@/components/model-change-context";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { CaretDownIcon as ChevronDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { ModelSelector, ModelSelectorContent, ModelSelectorEmpty, ModelSelectorGroup, ModelSelectorInput, ModelSelectorItem, ModelSelectorList, ModelSelectorName, ModelSelectorTrigger } from "@/components/ai-elements/model-selector";
import { ModelProviderIcon } from "@/components/model-provider-icon";
import { modelGroupProvider } from "@/lib/model-providers";
import { configuredModelGroups } from "@/lib/model-call-methods";
import { useModelPrices } from "@/lib/use-model-prices";
import type { RelayTokenKind } from "@/lib/relay-token-selection";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { groupModelsByFamily, resolveModelGroupConfig } from "@/lib/model-groups";
import { cn } from "@/lib/utils";
import { fetchModelConfig } from "@/lib/api";
import type { ModelGroups } from "@/lib/model-groups";

type LabeledModel = { value: string; label: string };
type ModelOption = string | LabeledModel;

export function ModelPicker({ id, changeSlot, label, value, options, onValueChange, disabled = false, placeholder = "暂无可用模型", className, isModelDisabled, priceKind, onOpenChange, comparison }: {
  comparison?: { models: string[]; onChange: (models: string[]) => void; hint: (models: string[]) => string };
  id?: string;
  changeSlot?: string;
  label: string;
  value: string;
  options: readonly ModelOption[];
  onValueChange: (model: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  isModelDisabled?: (model: string) => boolean;
  priceKind?: RelayTokenKind;
  onOpenChange?: (open: boolean) => void;
}) {
  const draftChanges = useContext(ModelDraftContext);
  const pending = useRef<{ from: LabeledModel; to: LabeledModel } | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[] | null>(null);
  const multiple = comparison && draft;
  const summary = comparison && comparison.models.length > 1 ? `${comparison.models.length} 个图片模型` : "";
  const [groupConfig, setGroupConfig] = useState<ModelGroups | undefined>(configuredModelGroups);
  const prices = useModelPrices(priceKind, open);
  const models = useMemo(() => {
    const unique = new Map<string, LabeledModel>();
    for (const option of options) {
      const model = typeof option === "string" ? { value: option.trim(), label: option.trim() } : option;
      if (model.value && !unique.has(model.value)) unique.set(model.value, model);
    }
    return Array.from(unique.values());
  }, [options]);
  const groups = useMemo(() => groupModelsByFamily(models, groupConfig), [models, groupConfig]);
  const selected = models.find((model) => model.value === value);
  const unavailable = disabled || models.length === 0;

  // A parent may reject a selection, for example while a reference is uploading.
  useEffect(() => {
    const request = pending.current;
    pending.current = null;
    if (request?.to.value === value) draftChanges?.select(priceKind ?? "codex", request.from, request.to, changeSlot);
  }, [changeSlot, draftChanges, open, priceKind, value]);

  useEffect(() => {
    if (unavailable) setOpen(false);
  }, [unavailable]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchModelConfig().then(({ config }) => {
      if (!active) return;
      setGroupConfig(resolveModelGroupConfig([
        ...config.text_models, ...config.image_models, ...config.video_models, ...config.audio_models,
      ], config.model_groups));
    }).catch(() => {});
    return () => { active = false; };
  }, [open]);

  function changeOpen(next: boolean) {
    if (next && unavailable) return;
    if (next) setDraft(comparison && comparison.models.length > 1 ? comparison.models : null);
    setOpen(next);
    onOpenChange?.(next);
  }

  return <ModelSelector open={open && !unavailable} onOpenChange={changeOpen}>
    <ModelSelectorTrigger asChild>
      <Button id={id} type="button" variant="outline" size="default" disabled={unavailable} aria-label={label} className={cn("w-full min-w-0 justify-between", className)}>
        <ModelSelectorName>{summary || selected?.label || (models.length ? "选择模型" : placeholder)}</ModelSelectorName>
        <ChevronDown />
      </Button>
    </ModelSelectorTrigger>
    {open && !unavailable ? <ModelSelectorContent title={label}>
      {comparison ? <div className="flex items-center justify-between gap-2 border-b px-3 py-2 text-sm">
        <span>多模型对比</span>
        <Switch aria-label="多模型对比" checked={Boolean(multiple)} onCheckedChange={checked => setDraft(checked ? [value] : null)} />
      </div> : null}
      <ModelSelectorInput placeholder="搜索模型…" aria-label="搜索模型" />
      <ModelSelectorList>
        <ModelSelectorEmpty>没有找到模型</ModelSelectorEmpty>
        {groups.map((group) => <ModelSelectorGroup key={group.name} value={group.name} heading={
          <span className="flex min-w-0 items-center gap-2 py-0.5">
            <ModelProviderIcon className="size-4" provider={modelGroupProvider(group.name, groupConfig?.icons && Object.hasOwn(groupConfig.icons, group.name) ? groupConfig.icons[group.name] : undefined)} />
            <span className="truncate" data-tooltip={group.name}>{group.name}</span>
          </span>
        }>
          {group.options.map((model) => <ModelSelectorItem key={model.value} value={model.value} keywords={[model.label, group.name]} disabled={isModelDisabled?.(model.value)} data-checked={multiple ? multiple.includes(model.value) : model.value === value}
            onSelect={() => {
              if (unavailable || isModelDisabled?.(model.value)) return;
              if (multiple) {
                setDraft(multiple.includes(model.value) ? multiple.filter(id => id !== model.value) : [...multiple, model.value]);
                return;
              }
              if (model.value !== value) {
                pending.current = { from: selected ?? { value, label: value }, to: model };
              }
              onValueChange(model.value);
              changeOpen(false);
            }}>
            <div className="min-w-0 flex-1">
              <ModelSelectorName className="block" data-tooltip={model.label}>{model.label}</ModelSelectorName>
              {prices && <div className="min-h-4 text-xs break-words whitespace-pre-line text-muted-foreground tabular-nums">
                {prices(model.value)}
              </div>}
            </div>
          </ModelSelectorItem>)}
        </ModelSelectorGroup>)}
      </ModelSelectorList>
      {multiple && comparison ? <div className="flex items-center justify-between gap-2 border-t p-3">
        <div className="min-w-0 text-xs text-muted-foreground">
          <div className="truncate" data-tooltip={multiple.join("、")}>已选 {multiple.length} 个模型</div>
          {comparison.hint(multiple)}
        </div>
        <Button size="sm" type="button" disabled={!multiple.length || multiple.length > 15}
          onClick={() => {
            const primary = models.find(item => item.value === multiple[0]);
            if (primary && primary.value !== value) pending.current = { from: selected ?? { value, label: value }, to: primary };
            comparison.onChange(multiple);
            changeOpen(false);
          }}>确定</Button>
      </div> : null}
    </ModelSelectorContent> : null}
  </ModelSelector>;
}
