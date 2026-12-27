import { modelGroupName } from "@/lib/model-groups";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { ModelCallMethodSelector, type CallMethodOption } from "@/components/model-call-method-selector";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription } from "@/components/ui/alert";
import { ModelPicker } from "@/components/model-picker";
import { reasoningEffortLabels, type ReasoningEffort } from "@/lib/reasoning-effort";
import { reasoningProfile, reasoningProfiles, allCallMethods, builtinCallMethods, exportCallMethods, importCallMethods, modelImageCallBinding, modelTextCallBinding, textCallMethod, type CallMethodKind, type ModelCallMethod } from "@/lib/model-call-methods";
import { imageAdapterDefaults } from "@/lib/image-model-definitions";
import { defaultImageModelRoute, imageModelDefaults } from "@/lib/image-model-capabilities";
import { activeVideoModelContracts, videoModelContract, type VideoModelContract } from "@/lib/video-model-contracts";
import { fetchAdminVideoModelContracts, fetchModelConfig, type ManagedVideoModelContract } from "@/lib/api";
import { useSettingsStore } from "../store";
import { ImageModelDefinitionDialog } from "./image-model-definition-dialog";
import { LoadingState } from "@/components/ui/loading-state";
const VideoModelContractEditor = lazy(() => import("./video-model-contracts-card").then(module => ({ default: module.VideoModelContractEditor })));
const VideoModelContractsCard = lazy(() => import("./video-model-contracts-card").then(module => ({ default: module.VideoModelContractsCard })));

export function ModelCallMethodDialog({ kind, model, group, sessionKey, onClose }: { kind: CallMethodKind; model: string; group?: string; sessionKey: string; onClose: () => void }) {
  const config = useSettingsStore(state => state.config)!;
  const setMethods = useSettingsStore(state => state.setModelCallMethods);
  const setImages = useSettingsStore(state => state.setImageModelDefinitions);
  const methods = config.model_call_methods || { definitions: [], text_models: {} };
  const [editing, setEditing] = useState<ModelCallMethod | null>(null);
  const [imageEdit, setImageEdit] = useState(false);
  const [modelImageEdit, setModelImageEdit] = useState(false);
  const [error, setError] = useState("");
  const [pendingImport, setPendingImport] = useState<ModelCallMethod[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [videoItems, setVideoItems] = useState<ManagedVideoModelContract[]>([]);
  const [videoEditor, setVideoEditor] = useState<{ item?: ManagedVideoModelContract; initialContract?: VideoModelContract } | null>(null);
  const [videoManager, setVideoManager] = useState(false);
  const [contracts, setContracts] = useState(activeVideoModelContracts);
  useEffect(() => {
    if (kind !== "video") return;
    const controller = new AbortController();
    void fetchAdminVideoModelContracts({ signal: controller.signal }).then(data => { if (!controller.signal.aborted) setVideoItems(data.items); }).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "加载视频契约失败"); });
    return () => controller.abort();
  }, [kind]);
  const modelGroup = group || modelGroupName(model, config.model_groups);
  const imageBinding = modelImageCallBinding(model, config.image_model_definitions, methods, config.model_groups);
  const definition = group ? methods.image_groups?.[group] : imageBinding.definition;
  const textBinding = group ? undefined : modelTextCallBinding(model, methods, config.model_groups);
  const route = definition?.protocol || defaultImageModelRoute(model);
  const currentVideo = videoModelContract(model);
  const entries: CallMethodOption[] = kind === "video" ? contracts.map((contract, index) => ({
    id: `video:${index}`, name: contract.name, kind: "video", protocol: contract.driver, path: contract.transport.create_path,
    source: videoItems.some(item => item.contract.name === contract.name) ? "custom" : "builtin",
    capabilities: [contract.driver, ...contract.generation.modes.map(mode => mode.label)],
  })) : allCallMethods(methods).filter(item => item.kind === kind).map(item => ({ ...item, source: item.id.startsWith("custom:") ? "custom" : "builtin", capabilities: kind === "text" ? ["文本", "工具调用", "流式响应", ...reasoningProfile(item, group ? "" : model).map(level => reasoningEffortLabels[level as ReasoningEffort])] : kind === "image" ? ["文生图", "参考图", ...(item.image?.mask ? ["遮罩编辑"] : [])] : ["文字转语音"] }));
  const selected = kind === "text" ? textCallMethod(model, group ? methods.text_groups?.[group] || "text-responses" : undefined, methods, config.model_groups)?.id : kind === "image" ? entries.find(item => item.image && JSON.stringify(item.image) === JSON.stringify(definition))?.id || entries.find(item => item.protocol === route && item.source === "builtin")?.id : kind === "video" ? entries.find(item => item.name === currentVideo?.name)?.id : "audio-speech";
  const profile = editing && reasoningProfile(editing, "");
  function saveMethod() {
    if (!editing || !editing.name.trim() || !/^\/v1(?:beta)?\//.test(editing.path) || /[?#\\%\s]|\.\.|\/\//.test(editing.path)) { setError("请输入名称和有效的相对端点路径"); return; }
    setMethods({ ...methods, definitions: [...methods.definitions.filter(item => item.id !== editing.id), { ...editing, name: editing.name.trim() }] });
    setEditing(null); setError(""); toast.success("已加入自定义配置；保存设置后生效");
  }
  function openVideo(entry: CallMethodOption, copy: boolean) {
    const source = contracts[Number(entry.id.slice(6))];
    if (!source) return;
    const existing = !copy ? videoItems.find(item => item.contract.models.length === 1 && item.contract.models[0].toLowerCase() === model.toLowerCase()) : undefined;
    const next = structuredClone(source);
    next.models = [model]; next.model_profiles = undefined;
    next.name = existing?.contract.name || `${source.name} · ${model} · ${nanoid(5)}`;
    if (existing) setVideoEditor({ item: existing, initialContract: next });
    else setVideoEditor({ initialContract: next });
  }
  async function refreshVideos() { const data = await fetchModelConfig(); setContracts(data.config.video_model_contracts || []); const managed = await fetchAdminVideoModelContracts(); setVideoItems(managed.items); }
  function select(entry: CallMethodOption) {
    if (kind === "text") {
      if (group) setMethods({ ...methods, text_groups: { ...methods.text_groups, [group]: entry.id } });
      else setMethods({ ...methods, text_models: { ...methods.text_models, [model]: entry.id } });
    }
    if (kind === "image") {
      const image = entry.image || imageModelDefaults(group ? "" : model, entry.protocol as "openai-image" | "google-gemini-image" | "xai-image");
      if (group) setMethods({ ...methods, image_groups: { ...methods.image_groups, [group]: image } });
      else setImages({ ...config.image_model_definitions, [model]: image });
    }
    if (kind === "video") { if (entry.id !== selected) openVideo(entry, false); return; }
    toast.success(kind === "audio" ? "当前使用 OpenAI Speech" : "已选择；保存设置后生效"); onClose();
  }
  function clearBinding() {
    if (kind === "text") {
      if (group) { const next = { ...methods.text_groups }; delete next[group]; setMethods({ ...methods, text_groups: next }); }
      else { const next = { ...methods.text_models }; delete next[model]; setMethods({ ...methods, text_models: next }); }
    } else if (kind === "image") {
      if (group) { const next = { ...methods.image_groups }; delete next[group]; setMethods({ ...methods, image_groups: next }); }
      else { const next = { ...config.image_model_definitions }; delete next[model]; setImages(next); }
    }
    onClose();
  }
  const hasBinding = kind === "text" ? (group ? methods.text_groups?.[group] : methods.text_models[model]) : kind === "image" ? (group ? methods.image_groups?.[group] : config.image_model_definitions?.[model]) : false;
  const transferActions = <>
    {hasBinding ? <Button variant="outline" onClick={clearBinding}>{group ? "清除分组配置" : (kind === "text" ? methods.text_groups?.[modelGroup] : methods.image_groups?.[modelGroup]) ? "恢复分组继承" : "恢复内置默认"}</Button> : null}
    {kind === "text" || kind === "image" ? <><input ref={inputRef} hidden type="file" accept="application/json,.json" onChange={async event => {
      const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
      try { if (file.size > 1024 * 1024) throw new Error("配置文件不能超过 1 MB"); setPendingImport(importCallMethods(await file.text())); setError(""); } catch (cause) { setError(cause instanceof Error ? cause.message : "导入失败"); }
    }} /><Button variant="outline" onClick={() => inputRef.current?.click()}><UploadSimpleIcon />导入配置</Button><Button variant="outline" onClick={() => {
      const url = URL.createObjectURL(new Blob([exportCallMethods(methods)], { type: "application/json" })); const a = document.createElement("a"); a.href = url; a.download = "model-call-methods.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }}><DownloadSimpleIcon />导出自定义配置</Button></> : null}
    {kind === "image" ? <Button variant="outline" onClick={() => setModelImageEdit(true)}>{group ? "分组图片能力" : "当前模型能力"}</Button> : null}
    {kind === "video" ? <Button variant="outline" onClick={() => setVideoManager(true)}>契约、插件与导入导出</Button> : null}
    {error ? <ErrorAlert><AlertDescription>{error}</AlertDescription></ErrorAlert> : null}
  </>;
  return <>
    <ModelCallMethodSelector open={!editing && !videoEditor && !videoManager && !pendingImport && !modelImageEdit} onOpenChange={open => { if (!open) onClose(); }} model={group ? `分组 ${group}` : model} selected={selected} entries={entries} onSelect={select} actions={transferActions}
      description={group ? `配置「${group}」组的${kind === "text" ? "文本" : "图片"}调用方式，当前及以后加入的同类型模型自动继承。模型单独配置优先。${kind === "text" ? "可另存协议，为别名指定思考等级模板。" : ""}` : kind === "video" ? `为 ${model} 选择视频契约，审核并发布后生效。` : kind === "text" && textBinding?.source === "group" || kind === "image" && imageBinding.source === "group" ? `当前继承「${modelGroup}」分组。选择其他方式会为此模型设置独立配置。` : undefined}
      onCopy={kind === "audio" ? undefined : entry => { if (kind === "video") {openVideo(entry, true);return;} setError(""); setEditing({ kind: entry.kind, protocol: entry.protocol, path: entry.path, reasoning_model: entry.reasoning_model, id: `custom:${nanoid()}`, name: `${entry.name} 副本`, ...(kind === "image" ? { image: entry.image || imageModelDefaults(group ? "" : model, entry.protocol as "openai-image" | "google-gemini-image" | "xai-image") } : {}) }); }}
      onEdit={entry => { setError(""); if (kind === "video") { const item = videoItems.find(item => item.contract.name === entry.name); if (item) setVideoEditor({ item }); else openVideo(entry, true); } else setEditing(methods.definitions.find(item => item.id === entry.id) || null); }} />
    {editing ? <Dialog open onOpenChange={open => { if (!open) {setEditing(null);setError("");} }}><DialogContent><DialogHeader><DialogTitle>自定义调用方式</DialogTitle><DialogDescription>基于 {editing.protocol} 配置；保存时由服务端校验。认证沿用渠道设置。</DialogDescription></DialogHeader>
      <Field><FieldLabel htmlFor="call-method-name">名称</FieldLabel><Input id="call-method-name" value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} /></Field>
      <Field><FieldLabel htmlFor="call-method-path">接口路径</FieldLabel><Input id="call-method-path" value={editing.path} disabled={editing.kind === "image"} onChange={event => setEditing({ ...editing, path: event.target.value })} /></Field>
      {editing.kind === "text" ? <Field>
        <FieldLabel htmlFor="reasoning-profile">别名模型的思考等级</FieldLabel>
        <ModelPicker id="reasoning-profile" label="思考等级模板" options={reasoningProfiles(editing.protocol)} value={editing.reasoning_model || ""} placeholder="仅按模型名称识别" onValueChange={value => setEditing({ ...editing, reasoning_model: value })} />
        <p className="text-xs text-muted-foreground">仅对未识别的模型名称生效，组内已知模型沿用各自的等级。{profile && profile.map(level => reasoningEffortLabels[level as ReasoningEffort]).join("、")}</p>
        {editing.reasoning_model && <Button size="sm" variant="outline" onClick={() => setEditing({ ...editing, reasoning_model: undefined })}>清除模板</Button>}
      </Field> : null}
      {editing.kind === "image" ? <Button variant="outline" onClick={() => setImageEdit(true)}>编辑图片能力</Button> : null}
      {error ? <ErrorAlert><AlertDescription>{error}</AlertDescription></ErrorAlert> : null}
      <DialogFooter><Button variant="outline" onClick={() => {setEditing(null);setError("");}}>取消</Button><Button onClick={saveMethod}>保存配置</Button></DialogFooter>
    </DialogContent></Dialog> : null}
    {editing && imageEdit ? <ImageModelDefinitionDialog model={editing.name} definition={editing.image} onClose={() => setImageEdit(false)} onChange={image => { const definition = image || imageAdapterDefaults(editing.protocol as "openai-image" | "google-gemini-image" | "xai-image"); setEditing({ ...editing, image: definition, protocol: definition.protocol, path: builtinCallMethods.find(item => item.kind === "image" && item.protocol === definition.protocol)!.path }); }} /> : null}
    {modelImageEdit ? <ImageModelDefinitionDialog model={group || model} definition={definition || (route === "openai-image" || route === "google-gemini-image" || route === "xai-image" ? imageModelDefaults(group ? "" : model, route) : undefined)} onClose={() => setModelImageEdit(false)} onChange={image => { if (group) { const next = { ...methods.image_groups }; if (image) next[group] = image; else delete next[group]; setMethods({ ...methods, image_groups: next }); } else { const next = { ...config.image_model_definitions }; if (image) next[model] = image; else delete next[model]; setImages(next); } }} /> : null}
    {pendingImport ? <Dialog open onOpenChange={open => { if (!open) setPendingImport(null); }}><DialogContent><DialogHeader><DialogTitle>导入调用方式</DialogTitle><DialogDescription>将合并 {pendingImport.length} 项自定义配置。同 ID 配置会替换，模型绑定保持不变；保存设置后生效。</DialogDescription></DialogHeader><p className="break-words text-sm">{pendingImport.map(item => item.name).join("、") || "文件没有自定义配置"}</p><DialogFooter><Button variant="outline" onClick={() => setPendingImport(null)}>取消</Button><Button onClick={() => {setMethods({ ...methods, definitions: [...methods.definitions.filter(item => !pendingImport.some(next => next.id === item.id)), ...pendingImport] }); setPendingImport(null); toast.success("配置已合并，请保存设置");}}>合并配置</Button></DialogFooter></DialogContent></Dialog> : null}
    {videoEditor ? <Suspense fallback={<LoadingState />}><VideoModelContractEditor sessionKey={sessionKey} {...videoEditor} onClose={() => setVideoEditor(null)} onDraftSaved={setVideoItems} onPublished={() => { void refreshVideos().catch(cause => setError(String(cause))); }} /></Suspense> : null}
    {videoManager ? <Dialog open onOpenChange={open => { if (!open) {setVideoManager(false); void refreshVideos().catch(cause => setError(String(cause)));} }}><DialogContent className="sm:max-w-6xl"><DialogHeader><DialogTitle>视频调用方式与插件</DialogTitle><DialogDescription>复用视频契约管理，支持能力编辑、版本、插件和导入导出。</DialogDescription></DialogHeader><Suspense fallback={<LoadingState />}><VideoModelContractsCard sessionKey={sessionKey} /></Suspense></DialogContent></Dialog> : null}
  </>;
}
