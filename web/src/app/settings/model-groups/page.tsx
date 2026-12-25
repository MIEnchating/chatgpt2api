import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { FloppyDiskIcon as Save } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { LabeledField } from "@/components/labeled-field";
import { ModelProviderIcon } from "@/components/model-provider-icon";
import { SettingsPanel } from "@/components/settings-panel";
import { SortableHandle, SortableItem, SortableList } from "@/components/sortable-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Item } from "@/components/ui/item";
import { LoadingState } from "@/components/ui/loading-state";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchInput } from "@/components/ui/search-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { normalizeModelNames } from "@/lib/api";
import { allCallMethods, modelImageCallBinding, modelTextCallBinding, renameCallMethodGroup, textCallMethod } from "@/lib/model-call-methods";
import { automaticModelGroup, groupModelsByFamily, renameModelGroup } from "@/lib/model-groups";
import { callMethodProvider, modelGroupProvider, modelProviders, type ModelProvider } from "@/lib/model-providers";
import { ModelCallMethodDialog } from "../components/model-call-method-dialog";
import { useSettingsStore } from "../store";

const modelKinds = ["text", "image", "video", "audio"] as const;
const kindLabels = { text: "文本", image: "图片", video: "视频", audio: "音频" };
function ModelGroupInput({ id, label, value, placeholder, onChange }: { id?: string; label: string; value: string; placeholder?: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <Input id={id} aria-label={label} value={draft} placeholder={placeholder} maxLength={128}
    onChange={(event) => setDraft(event.target.value)} onBlur={() => { onChange(draft.trim()); setDraft(value); }}
    onKeyDown={(event) => {
      if (event.key === "Enter") event.currentTarget.blur();
      if (event.key === "Escape") { event.stopPropagation(); setDraft(value); }
    }} />;
}

export default function ModelGroupsPage({ sessionKey }: { sessionKey: string }) {
  const config = useSettingsStore(state => state.config);
  const isLoadingConfig = useSettingsStore(state => state.isLoadingConfig);
  const isSavingConfig = useSettingsStore(state => state.isSavingConfig);
  const saveConfig = useSettingsStore(state => state.saveConfig);
  const setModelGroups = useSettingsStore(state => state.setModelGroups);
  const setModelCallMethods = useSettingsStore(state => state.setModelCallMethods);
  const [selectedName, setSelectedName] = useState("");
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("all");
  const [callMethodModel, setCallMethodModel] = useState<{ model: string; kind: "text" | "image"; group?: string } | null>(null);

  if (isLoadingConfig || !config) return <SettingsPanel title="模型分组"><LoadingState label="正在加载模型分组" /></SettingsPanel>;

  const modelsByKind = {
    text: normalizeModelNames(config.text_models, []), image: normalizeModelNames(config.image_models, []),
    video: normalizeModelNames(config.video_models, []), audio: normalizeModelNames(config.audio_models, []),
  };
  const allModels = Array.from(new Set(modelKinds.flatMap(kind => modelsByKind[kind])));
  const modelGroups = config.model_groups || { overrides: {}, order: [] };
  const groups = groupModelsByFamily(allModels.map(value => ({ value })), modelGroups).map(group => ({
    ...group, provider: modelGroupProvider(group.name, modelGroups.icons && Object.hasOwn(modelGroups.icons, group.name) ? modelGroups.icons[group.name] : undefined),
  }));
  const selected = groups.find(group => group.name === selectedName) || groups[0];
  const selectedIcon = selected && modelGroups.icons && Object.hasOwn(modelGroups.icons, selected.name) ? modelGroups.icons[selected.name] : "auto";
  const visibleModels = selected?.options.filter(({ value }) => value.toLowerCase().includes(search.trim().toLowerCase()) && (kind === "all" || modelsByKind[kind as typeof modelKinds[number]].includes(value))) || [];
  const sections = modelKinds.filter(type => kind === "all" || kind === type)
    .map(type => ({ type, models: visibleModels.filter(({ value }) => modelsByKind[type].includes(value)) }))
    .filter(section => section.models.length > 0);
  const methods = config.model_call_methods || { definitions: [], text_models: {} };

  const navigation = <SortableList values={groups.map(group => group.name)} onReorder={order => setModelGroups({ ...modelGroups, order })} aria-label="模型分组排序" className="space-y-1">
    {order => order.map(name => {
      const group = groups.find(item => item.name === name)!;
      return <SortableItem key={name} value={name} label={name}>
        <Item data-item-surface data-selected={selected?.name === name} size="xs" className="flex-nowrap gap-1 p-1">
          <Button data-item-action variant="ghost" aria-label={`切换至 ${name} 分组`} aria-pressed={selected?.name === name} className="h-auto min-w-0 flex-1 justify-start gap-2 px-2 py-2 text-left whitespace-normal" onClick={() => {
            setSelectedName(name); setSearch(""); setKind("all"); setNavigationOpen(false);
          }}>
            <ModelProviderIcon provider={group.provider} />
            <span className="min-w-0 flex-1 break-keep text-sm leading-5 [overflow-wrap:break-word]">{name}</span><span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{group.options.length}</span>
          </Button>
          <SortableHandle aria-label={`拖动 ${name} 分组排序`} />
        </Item>
      </SortableItem>;
    })}
  </SortableList>;

  return <>
    <SettingsPanel className="@container/groups max-w-5xl" title="模型分组"
      description="统一管理分组协议与模型归属，单模型配置优先于分组设置。"
      meta={<Badge variant="secondary">{groups.length} 个分组 · {allModels.length} 个模型</Badge>}
      contentScrollable={false}
      action={<>
        <Button asChild size="sm" variant="outline"><Link to="/settings#model-config"><ArrowLeftIcon /><span>模型服务</span></Link></Button>
        <Button type="button" size="sm" aria-label="保存分组配置" onClick={() => void saveConfig()} disabled={isSavingConfig}>{isSavingConfig ? <Spinner /> : <Save />}保存</Button>
      </>}
    >
      {selected ? <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-section @[52rem]/groups:grid-cols-[14rem_minmax(0,1fr)] @[52rem]/groups:grid-rows-1">
        <Card className="hidden min-h-0 gap-3 @[52rem]/groups:flex">
          <CardHeader><CardTitle>全部分组</CardTitle><CardDescription className="text-xs">拖动排序 · 点击切换</CardDescription></CardHeader>
          <ScrollArea className="min-h-0 flex-1" contentClassName="px-2 pb-1">{navigation}</ScrollArea>
        </Card>
        <div className="@[52rem]/groups:hidden">
          <Popover open={navigationOpen} onOpenChange={setNavigationOpen}>
            <PopoverTrigger asChild><Button variant="outline" aria-label="切换或排序分组" className="w-full justify-start"><ModelProviderIcon provider={selected.provider} /><span className="min-w-0 flex-1 truncate text-left">{selected.name}</span><Badge variant="secondary">{selected.options.length} 个模型</Badge><CaretDownIcon /></Button></PopoverTrigger>
            <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))]"><p className="text-xs text-muted-foreground">选择分组，或拖动手柄调整顺序</p><ScrollArea className="max-h-[50dvh]" contentClassName="py-1">{navigation}</ScrollArea></PopoverContent>
          </Popover>
        </div>
        <Card className="min-h-0 gap-0 py-0"><ScrollArea key={selected.name} className="min-h-0 flex-1" contentClassName="space-y-4 p-4 pr-1" aria-label="分组设置">
          <div className="grid min-w-0 gap-3 @sm/groups:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
            <div className="flex min-w-0 items-end gap-3">
              <ModelProviderIcon provider={selected.provider} className="mb-1 size-6" />
              <LabeledField label="分组名称" hint="重命名会同步更新组内模型，使用已有名称可合并分组。" className="min-w-0 flex-1">
                {id => <ModelGroupInput id={id} label={`${selected.name} 分组名称`} value={selected.name} onChange={newName => {
                  const renamed = renameModelGroup(allModels, modelGroups, selected.name, newName);
                  if (renamed === modelGroups) return;
                  setModelGroups(renamed);
                  setModelCallMethods(renameCallMethodGroup(methods, selected.name, newName.trim()));
                  setSelectedName(newName.trim());
                }} />}
              </LabeledField>
            </div>
            <LabeledField label="分组图标" className="min-w-0">
              {id => <Select value={selectedIcon} onValueChange={value => {
                const icons = { ...modelGroups.icons, [selected.name]: value as ModelProvider | "none" };
                if (value === "auto") delete icons[selected.name];
                setModelGroups({ ...modelGroups, icons });
              }}>
                <SelectTrigger id={id} aria-label="分组图标"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="auto">按分组名称自动识别</SelectItem><SelectItem value="none"><ModelProviderIcon />通用图标</SelectItem>
                  {Object.entries(modelProviders).map(([value, provider]) => <SelectItem key={value} value={value} aria-label={provider.name}><ModelProviderIcon provider={value as ModelProvider} />{provider.name}</SelectItem>)}
                </SelectContent>
              </Select>}
            </LabeledField>
          </div>
          {(["text", "image"] as const).some(kind => selected.options.some(item => modelsByKind[kind].includes(item.value))) ? <section className="grid min-w-0 gap-2" aria-label="分组调用协议">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-medium">调用协议</h2><span className="text-xs text-muted-foreground">新模型自动继承，单模型配置优先</span></div>
            <div className="grid min-w-0 gap-2 @sm/groups:grid-cols-2">
              {(["text", "image"] as const).filter(kind => selected.options.some(item => modelsByKind[kind].includes(item.value))).map(kind => {
                const id = kind === "text" ? methods.text_groups?.[selected.name] : undefined;
                const configured = kind === "text" ? !!id : !!methods.image_groups?.[selected.name];
                const protocols = kind === "text" ? [textCallMethod("", id || "text-responses", methods)!] : Array.from(new Map(
                  selected.options.filter(item => modelsByKind.image.includes(item.value)).map(item => {
                    const binding = modelImageCallBinding(item.value, {}, methods, modelGroups);
                    return [binding.protocol, { name: binding.label, protocol: binding.protocol, path: allCallMethods(methods).find(method => method.kind === "image" && method.protocol === binding.protocol)?.path }];
                  }),
                ).values());
                const method = protocols.length === 1 ? protocols[0] : undefined;
                const label = protocols.map(item => item.name).join(" / ");
                return <Item key={kind} variant="outline" size="sm" data-item-surface className="min-w-0 p-0">
                  <Button data-item-action variant="ghost" aria-label={`${kindLabels[kind]}调用方式：${label}`} data-tooltip={method?.path ? `POST ${method.path}` : "各模型使用对应的内置协议"} className="h-auto w-full min-w-0 justify-start gap-2.5 px-3 py-2.5 text-left whitespace-normal" onClick={() => setCallMethodModel({ model: selected.options.find(item => modelsByKind[kind].includes(item.value))!.value, kind, group: selected.name })}>
                    <ModelProviderIcon provider={method ? callMethodProvider(method.protocol, method.name) : undefined} />
                    <span className="grid min-w-0 flex-1 gap-0.5"><span className="text-xs font-normal text-muted-foreground">{kindLabels[kind]}模型 · {configured ? "分组配置" : "模型内置"}</span><span className="min-w-0 break-words text-sm">{label}</span></span>
                    <ArrowRightIcon />
                  </Button>
                </Item>;
              })}
            </div>
          </section> : null}
          <section className="@container/models grid min-w-0 gap-3" aria-label="组内模型">
            <div className="grid min-w-0 gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-medium">组内模型 <span className="ml-1 font-normal text-muted-foreground">{selected.options.length}</span></h2><span className="text-xs text-muted-foreground">所属分组留空时自动分组</span></div>
              <div className="flex min-w-0 flex-col gap-2 @[18rem]/models:flex-row">
                <SearchInput containerClassName="flex-1" value={search} onValueChange={setSearch} aria-label="搜索组内模型" placeholder="搜索模型名称" />
                <Select value={kind} onValueChange={setKind}><SelectTrigger aria-label="筛选模型类型" className="w-full @[18rem]/models:w-28"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">全部类型</SelectItem>{modelKinds.map(kind => <SelectItem key={kind} value={kind}>{kindLabels[kind]}</SelectItem>)}</SelectContent></Select>
              </div>
            </div>
            {sections.map(({ type, models }) => (
              <section key={type} aria-label={`${kindLabels[type]}模型`} className="min-w-0 border-t pt-3">
                <div className="grid min-w-0 items-center gap-3 pb-1 @[32rem]/models:grid-cols-[minmax(0,1fr)_minmax(8rem,1fr)_8rem] text-xs text-muted-foreground">
                  <h3 className="col-span-full flex items-center gap-2 text-sm font-medium text-foreground @[32rem]/models:col-span-1">
                    {kindLabels[type]}模型<Badge variant="secondary">{models.length}</Badge>
                  </h3>
                  <span className="hidden @[32rem]/models:block">{type === "text" || type === "image" ? "调用协议" : ""}</span>
                  <span className="hidden @[32rem]/models:block">所属分组</span>
                </div>
                <div className="divide-y">{models.map(({ value }) => {
                  const image = type === "image" ? modelImageCallBinding(value, config.image_model_definitions, methods, modelGroups) : undefined;
                  const text = type === "text" ? modelTextCallBinding(value, methods, modelGroups) : undefined;
                  const label = image?.label || (type === "text" ? textCallMethod(value, undefined, methods, modelGroups)?.name : undefined);
                  const source = image?.source || text?.source || "default";
                  return <div key={value} role="group" aria-label={`${value} 模型设置`} className="grid min-w-0 items-center gap-2 py-3 @[32rem]/models:grid-cols-[minmax(0,1fr)_minmax(8rem,1fr)_8rem] @[32rem]/models:gap-3 @[32rem]/models:py-2">
                    <div className="grid min-w-0 gap-1">
                      <code className="break-all text-xs leading-5">{value}</code>
                      {image?.protocol === "google-gemini-image" && ["gemini-3-pro-image-preview", "gemini-3.1-flash-image-preview"].includes(value.toLowerCase()) ? (
                        <span className="text-xs text-muted-foreground">Google 已停用此预览版，需中转渠道支持</span>
                      ) : null}
                    </div>
                    {type === "text" || type === "image" ? (
                      <Button type="button" variant="ghost" size="sm" aria-label={`配置 ${value} 的${kindLabels[type]}协议与能力`} className="h-auto w-full min-w-0 flex-col items-start gap-0.5 px-0 py-1.5 text-left whitespace-normal" onClick={() => setCallMethodModel({ model: value, kind: type })}>
                        <span className="flex min-w-0 max-w-full items-start gap-1.5"><span className="min-w-0 break-words text-xs">{label}</span><PencilSimpleIcon className="mt-0.5 size-3 shrink-0" /></span>
                        <span className="text-xs font-normal text-muted-foreground">{source === "model" ? "单独配置" : source === "group" ? "继承分组" : "内置默认"}</span>
                      </Button>
                    ) : null}
                    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 @[32rem]/models:col-start-3 @[32rem]/models:block">
                      <span className="text-xs text-muted-foreground @[32rem]/models:hidden">所属分组</span>
                      <ModelGroupInput label={`${value} 的分组`} value={modelGroups.overrides[value] || ""} placeholder={automaticModelGroup(value)} onChange={groupName => {
                        const overrides = { ...modelGroups.overrides };
                        if (groupName) overrides[value] = groupName; else delete overrides[value];
                        setModelGroups({ ...modelGroups, overrides });
                      }} />
                    </div>
                  </div>;
                })}</div>
              </section>
            ))}
            <div>
              {!visibleModels.length ? <EmptyState compact title="没有匹配的模型" action={<Button variant="outline" size="sm" onClick={() => { setSearch(""); setKind("all"); }}>清除筛选</Button>} /> : null}
              <p className="pt-3 text-xs text-muted-foreground">显示 {visibleModels.length} / {selected.options.length} 个模型</p>
            </div>
          </section>
        </ScrollArea></Card>
      </div> : <EmptyState title="暂无模型分组" description="先在模型服务中添加模型，系统将自动创建分组。" action={<Button asChild variant="outline"><Link to="/settings#model-config">添加模型</Link></Button>} />}
    </SettingsPanel>
    {callMethodModel ? <ModelCallMethodDialog {...callMethodModel} sessionKey={sessionKey} onClose={() => setCallMethodModel(null)} /> : null}
  </>;
}
