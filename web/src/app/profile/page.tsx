"use client";
import { ModelPicker } from "@/components/model-picker";

import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { LabeledField } from "@/components/labeled-field";

import { PasswordInput } from "@/components/password-input";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { WaveformIcon as AudioLines } from "@phosphor-icons/react/dist/csr/Waveform";
import { FilmSlateIcon as Clapperboard } from "@phosphor-icons/react/dist/csr/FilmSlate";
import { ImageSquareIcon as ImageIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { QuestionIcon as CircleHelp } from "@phosphor-icons/react/dist/csr/Question";
import { PencilSimpleIcon as Pencil } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { FloppyDiskIcon as Save } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { ArrowClockwiseIcon as RefreshCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { TextboxIcon as TextCursorInput } from "@phosphor-icons/react/dist/csr/Textbox";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";

import { Badge } from "@/components/ui/badge";
import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription, AlertTitle } from "@/components/ui/alert";
import { SettingsWorkspace } from "@/components/settings-workspace";
import { personalSettingsSections } from "@/lib/settings-navigation";
import { useLocation } from "react-router-dom";
import { AppearanceSettings } from "./appearance-settings";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PageError, PageErrorRetry } from "@/components/page-error";
import { SettingsPanel, SettingsSection } from "@/components/settings-panel";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { MultiSelect } from "@/components/ui/multi-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { PromptInput } from "@/components/ai-elements/prompt-input";
import { InputGroupTextarea } from "@/components/ui/input-group";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  createCustomRelayConfig,
  fetchImageGenerationPreferences,
  fetchCustomRelayConfigs,
  fetchAudioVoices,
  fetchModelConfig,
  fetchProfileBalance,
  fetchRelayModels,
  deleteCustomRelayConfig,
  relayModelOptionsFromList,
  updateCustomRelayConfig,
  updateImageGenerationPreferences,
  type ImageGenerationPreferences,
  type CustomRelayConfigStatus,
  type CustomRelayConfigsResponse,
  type ModelCapability,
  type ProfileBalanceStatus,
} from "@/lib/api";
import { dispatchImageGenerationPreferencesChanged } from "@/lib/image-generation-preferences-events";
import { DEFAULT_CREATION_WORKBENCH_PREFERENCES } from "@/lib/use-image-generation-preferences";
import { displaySubjectId, getCachedAuthSession } from "@/lib/session";
import {
  relayTokenAvailabilityFromBalance,
  relayTokenNamesUpdateForAvailability,
  relayTokenOptions,
  relayTokenPreferencesFromNames,
  type RelayTokenAvailability,
  type RelayTokenKind,
} from "@/lib/relay-token-selection";
import { useRelayTokenPreferences } from "@/lib/use-relay-token-preferences";
import { PageLoading } from "@/components/page-loading";
import { LoadingState } from "@/components/ui/loading-state";
import { useAuthGuard } from "@/lib/use-auth-guard";
import { filterModelsByCapability } from "@/lib/model-capabilities";
import { configuredModelNames, resolveConfiguredModel } from "@/lib/model-config-selection";
import { ReasoningEffortPicker } from "@/components/reasoning-effort-picker";
import { modelEffortLevels, selectedReasoningEffort, type ModelReasoningEfforts, type ReasoningEffort } from "@/lib/reasoning-effort";
import type { StoredAuthSession } from "@/lib/auth-session";
import {
  AUDIO_FORMAT_OPTIONS,
  AUDIO_VOICE_OPTIONS,
  GEMINI_TTS_VOICE_OPTIONS,
  GLM_TTS_FORMAT_OPTIONS,
  GLM_TTS_VOICE_OPTIONS,
  GROK_TTS_FORMAT_OPTIONS,
  MIMO_TTS_FORMAT_OPTIONS,
  MIMO_TTS_VOICE_OPTIONS,
  canvasAudioProvider,
} from "@/app/canvas/canvas-audio";
import { StorageProviderCard } from "./storage-provider-card";

function providerLabel(provider?: string) {
  if (provider === "local") {
    return "本地账号";
  }
  if (provider === "newapi") {
    return "云棉";
  }
  if (provider === "sub2api") {
    return "Sub2API";
  }
  if (provider === "linuxdo") {
    return "LinuxDo";
  }
  return provider || "未知";
}

function sessionRoleLabel(session: StoredAuthSession) {
  if (session.role === "admin") {
    return "管理员";
  }
  return session.roleName || "普通用户";
}

function creationConcurrentLimitLabel(session: StoredAuthSession) {
  if (session.role === "admin" || session.creationConcurrentLimit === 0) {
    return "不限制";
  }
  return `${session.creationConcurrentLimit} 个`;
}

function creationRpmLimitLabel(session: StoredAuthSession) {
  if (session.role === "admin" || session.creationRpmLimit === 0) {
    return "不限制";
  }
  return `${session.creationRpmLimit} 次/分`;
}

function formatYunMianQuota(value: number | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "-";
  }
  return new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 500000);
}

function normalizeTokenNames(values: unknown) {
  return Array.isArray(values)
    ? Array.from(new Set(values.map((name) => String(name || "").trim()).filter(Boolean)))
    : [];
}

type InfoRowProps = {
  label: string;
  value: string;
  code?: boolean;
};

function AccountInfoField({ label, value, code = false }: InfoRowProps) {
  return (
    <div className="grid min-w-0 grid-cols-[5rem_minmax(0,1fr)] items-baseline gap-3 py-3 first:pt-0 last:pb-0 @[32rem]/settings:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium wrap-anywhere">
        {code ? <code className="font-mono">{value || "-"}</code> : value || "-"}
      </dd>
    </div>
  );
}

function RelayKeyPreference({
  customConfigs,
  customConfigurable,
  kind,
  onChange,
  onEditCustom,
  onDeleteCustom,
  selectedTokenNames,
  tokenNameOptions,
}: {
  customConfigs: CustomRelayConfigStatus[];
  customConfigurable: boolean;
  kind: RelayTokenKind;
  onChange: (value: string[]) => void;
  onEditCustom: (status?: CustomRelayConfigStatus) => void;
  onDeleteCustom: (status: CustomRelayConfigStatus) => void;
  selectedTokenNames: string[];
  tokenNameOptions: string[];
}) {
  const metadata = {
    text: { icon: TextCursorInput, title: "文本模型" },
    image: { icon: ImageIcon, title: "图片模型" },
    video: { icon: Clapperboard, title: "视频模型" },
    audio: { icon: AudioLines, title: "音频模型" },
  }[kind];
  const options = relayTokenOptions(tokenNameOptions, customConfigs, kind);
  const selected = selectedTokenNames.filter((name) => options.some((option) => option.value === name));

  return (
    <div className="grid min-w-0 gap-3 py-4 first:pt-0 last:pb-0 @[32rem]/settings:grid-cols-[8rem_minmax(0,1fr)] @[32rem]/settings:items-center @[32rem]/settings:gap-4">
      <Label id={`profile-${kind}-key-label`} htmlFor={`profile-${kind}-key`} className="flex items-center gap-2 text-sm font-medium">
        <metadata.icon className="size-4 text-muted-foreground" />
        {metadata.title}
      </Label>
      <div className="flex min-w-0 items-start gap-2">
        <MultiSelect
          id={`profile-${kind}-key`}
          aria-labelledby={`profile-${kind}-key-label`}
          className="min-w-0 flex-1"
          value={selected}
          options={options.map((option) => ({
            value: option.value,
            label: option.label,
            meta: option.custom ? "自定义" : null,
            action: option.custom && customConfigurable ? <div className="flex shrink-0 items-center gap-0.5">
              <TooltipButton type="button" size="icon-xs" tooltip="编辑自定义 Key" aria-label={`编辑 ${option.label}`} onClick={() => onEditCustom(option.custom)}><Pencil /></TooltipButton>
              <TooltipButton type="button" size="icon-xs" tooltip="删除自定义 Key" aria-label={`删除 ${option.label}`} onClick={() => { if (option.custom) onDeleteCustom(option.custom); }}><Trash2 /></TooltipButton>
            </div> : null,
          }))}
          disabled={options.length === 0}
          placeholder="请选择 Key"
          emptyText="暂无可用 Key"
          collapseTags
          collapseTagsTooltip
          onValueChange={onChange}
        />
        {customConfigurable ? <TooltipButton tooltip="添加自定义 API 配置" type="button" variant="outline" size="icon" onClick={() => onEditCustom()}><Plus /></TooltipButton> : null}
      </div>
    </div>
  );
}

function CustomRelayConfigDialog({
  deleteRequested = false,
  kind,
  onDeleted,
  onOpenChange,
  onSaved,
  open,
  status,
  sessionKey,
}: {
  deleteRequested?: boolean;
  kind: RelayTokenKind | null;
  onDeleted: (status: CustomRelayConfigStatus) => void;
  onOpenChange: (open: boolean) => void;
  onSaved: (status: CustomRelayConfigStatus) => void;
  open: boolean;
  status?: CustomRelayConfigStatus;
  sessionKey: string;
}) {
  const [baseURL, setBaseURL] = useState("");
  const [pricingGroup, setPricingGroup] = useState("");
  const [protocol, setProtocol] = useState<CustomRelayConfigStatus["protocol"]>("openai");
  const [name, setName] = useState("");
  const [apiKey, setAPIKey] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const isCurrentSession = () => mountedRef.current && getCachedAuthSession()?.key === sessionKey;

  useEffect(() => {
    if (!open) return;
    setName(status?.name || "");
    setProtocol(status?.protocol || "openai");
    setBaseURL(status?.base_url || "");
    setPricingGroup(status?.pricing_group || "");
    setAPIKey("");
    setConfirmDelete(deleteRequested);
  }, [open, deleteRequested, status?.id, status?.base_url, status?.name, status?.protocol, status?.pricing_group]);

  if (!kind) return null;
  const title = { text: "文本", image: "图片", video: "视频", audio: "音频" }[kind];
  const canSave = name.trim() !== "" && baseURL.trim() !== "" && (status?.has_key || apiKey.trim() !== "");

  const save = async () => {
    if (!canSave || isSaving || !isCurrentSession()) return;
    setIsSaving(true);
    try {
      const { item } = status
        ? await updateCustomRelayConfig(status.id, { protocol, name: name.trim(), base_url: baseURL.trim(), api_key: apiKey.trim(), pricing_group: pricingGroup.trim() })
        : await createCustomRelayConfig({ protocol, kind, name: name.trim(), base_url: baseURL.trim(), api_key: apiKey.trim(), pricing_group: pricingGroup.trim() });
      if (!isCurrentSession()) return;
      onSaved(item);
      toast.success(`${title}自定义 API 配置已保存`);
      onOpenChange(false);
    } catch (error) {
      if (!isCurrentSession()) return;
      toast.error(error instanceof Error ? error.message : "保存自定义 API 配置失败");
    } finally {
      if (isCurrentSession()) setIsSaving(false);
    }
  };

  const remove = async () => {
    if (!status || isSaving || !isCurrentSession()) return;
    setIsSaving(true);
    try {
      await deleteCustomRelayConfig(status.id);
      if (!isCurrentSession()) return;
      onDeleted(status);
      toast.success(`${title}自定义 API 配置已删除`);
      onOpenChange(false);
    } catch (error) {
      if (!isCurrentSession()) return;
      toast.error(error instanceof Error ? error.message : "删除自定义 API 配置失败");
    } finally {
      if (isCurrentSession()) setIsSaving(false);
    }
  };

  if (confirmDelete) return <ConfirmDialog
    open={open}
    title="删除自定义 Key"
    description={`确定删除“${status?.name}”？此配置将被移除，无法继续用于模型请求。`}
    confirmLabel="确认删除"
    destructive
    busy={isSaving}
    onOpenChange={onOpenChange}
    onConfirm={() => void remove()}
  />;

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!isSaving) onOpenChange(value); }}>
      <DialogContent className="w-[min(92vw,560px)] sm:max-w-none">
        <DialogHeader>
          <DialogTitle>{`${title}自定义 API 配置`}</DialogTitle>
          <DialogDescription className="break-words">{`仅用于${title}模型请求，保存后会作为独立选项出现在 API 密钥中。`}</DialogDescription>
        </DialogHeader><ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
        <div className="grid gap-4 py-1">
          <LabeledField className="grid gap-1.5 text-sm font-medium text-foreground" label={<span>配置名称</span>}>{(fieldId) => <><Input id={fieldId} value={name} onChange={(event) => setName(event.target.value)} placeholder={`例如 ${title}备用线路`} /></>}</LabeledField>
          <LabeledField className="grid gap-1.5 text-sm font-medium text-foreground" label={<span>计费分组</span>}>{(fieldId) => <><Input id={fieldId} value={pricingGroup} onChange={(event) => setPricingGroup(event.target.value)} placeholder="填写此 Key 在上游的分组，如 视频-测试" maxLength={128} />
            <span className="text-xs font-normal text-muted-foreground">用于按分组倍率显示价格；请与上游 Key 的实际分组保持一致。</span></>}</LabeledField>
          <LabeledField className="grid gap-1.5 text-sm font-medium text-foreground" label={<span>协议</span>}>{(fieldId) => <><Select value={protocol} onValueChange={(value) => setProtocol(value as CustomRelayConfigStatus["protocol"])}>
              <SelectTrigger id={fieldId}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="openai">OpenAI 兼容协议</SelectItem>
                {kind === "video" || kind === "audio" ? <SelectItem value="autodl">AutoDL ComfyUI 工作流</SelectItem> : null}
                {kind === "image" || kind === "video" || kind === "audio" ? <SelectItem value="runninghub">RunningHub 工作流</SelectItem> : null}
                {kind === "video" ? <SelectItem value="ark">火山方舟 Seedance 原生协议</SelectItem> : null}
              </SelectContent>
            </Select></>}</LabeledField>
          <LabeledField className="grid gap-1.5 text-sm font-medium text-foreground" label={<span>Base URL</span>}>{(fieldId) => <><Input id={fieldId} type="url" value={baseURL} onChange={(event) => setBaseURL(event.target.value)} placeholder="https://api.example.com" autoComplete="url" />
            <span className="text-xs font-normal leading-5 text-muted-foreground">{protocol === "autodl" ? "填写 AutoDL 基础地址，例如 https://autodl.art。工作流目录可在模型配置中拉取。" : protocol === "runninghub" ? "填写 RunningHub 基础地址和积分 API Key，工作流参数通过工作流 ID 拉取。" : protocol === "ark" ? "标准 API 填 https://ark.cn-beijing.volces.com/api/v3；Agent Plan 填 https://ark.cn-beijing.volces.com/api/plan/v3。" : "填写 OpenAI 兼容 API 的基础地址，不包含具体接口路径。"}</span></>}</LabeledField>
          <LabeledField className="grid gap-1.5 text-sm font-medium text-foreground" label={<span>API Key</span>}>{(fieldId) => <><PasswordInput id={fieldId} type="password" value={apiKey} onChange={(event) => setAPIKey(event.target.value)} placeholder={status?.has_key ? "已配置，留空保持原 Key" : "请输入 API Key"} autoComplete="new-password" /></>}</LabeledField>
        </div>
        </ScrollArea><DialogFooter>
          {status ? <Button type="button" variant="outline" className="sm:mr-auto" disabled={isSaving} onClick={() => setConfirmDelete(true)}>
            <Trash2 />删除配置
          </Button> : null}
          <Button type="button" variant="outline" disabled={isSaving} onClick={() => onOpenChange(false)}>取消</Button>
          <Button type="button" disabled={!canSave || isSaving} onClick={() => void save()}>
            {isSaving ? <Spinner /> : <Save  />}保存并使用
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AccountResourcesCard({
  customConfigs,
  customConfigurable,
  onEditCustom,
  onDeleteCustom,
  onTokenNameChange,
  selectedTokenNames,
  tokenNameOptions,
}: {
  customConfigs?: CustomRelayConfigsResponse["configs"];
  customConfigurable: boolean;
  onEditCustom: (kind: RelayTokenKind, status?: CustomRelayConfigStatus) => void;
  onDeleteCustom: (kind: RelayTokenKind, status: CustomRelayConfigStatus) => void;
  onTokenNameChange: (kind: RelayTokenKind, value: string[]) => void;
  selectedTokenNames: Record<RelayTokenKind, string[]>;
  tokenNameOptions: string[];
}) {
  return (
    <SettingsPanel title="API 密钥" description="按模型类型选择默认 Key，支持多选。" meta={
      <TooltipButton tooltip="按选择顺序匹配模型，前面的 Key 优先。" aria-label="查看 Key 匹配顺序说明"><CircleHelp /></TooltipButton>
    }>
      <Card className="gap-0 py-0">
        <CardContent className="min-w-0 divide-y p-(--card-spacing)">
          {(["text", "image", "video", "audio"] as const).map((kind) => (
            <RelayKeyPreference
              key={kind}
              kind={kind}
              customConfigs={customConfigs || []}
              customConfigurable={customConfigurable}
              selectedTokenNames={selectedTokenNames[kind]}
              tokenNameOptions={tokenNameOptions}
              onChange={(value) => onTokenNameChange(kind, value)}
              onEditCustom={(status) => onEditCustom(kind, status)}
              onDeleteCustom={(status) => onDeleteCustom(kind, status)}
            />
          ))}
        </CardContent>
      </Card>
    </SettingsPanel>
  );
}

const DEFAULT_IMAGE_GENERATION_PREFERENCES: ImageGenerationPreferences = {
  image_model_settings: {},
  video_model_settings: {},
  api_mode: "images",
  stream: false,
  partial_images: 1,
  response_format_b64_json: false,
  codex_cli_compatibility: false,
  system_prompt: "",
  video_system_prompt: "",
  audio_instructions: "",
  default_text_model: "",
  default_image_model: "",
  default_video_model: "",
  default_audio_model: "",
  canvas_default_image_count: 1,
  canvas_image_display: "original",
  node_regenerate_behavior: "new-node",
  default_audio_voice: "",
  default_audio_format: "",
  default_audio_speed: 1,
  default_text_relay_token_names: [],
  default_image_relay_token_names: [],
  default_video_relay_token_names: [],
  default_audio_relay_token_names: [],
  workbench: DEFAULT_CREATION_WORKBENCH_PREFERENCES,
};

type AudioPreferenceChoices = {
  voices: string[];
  formats: ImageGenerationPreferences["default_audio_format"][];
  minimumSpeed: number;
  maximumSpeed: number;
};

function audioPreferenceChoices(model: string, currentVoice: string, grokVoices: string[] = []): AudioPreferenceChoices {
  const provider = canvasAudioProvider(model);
  if (provider === "gemini") return { voices: [...GEMINI_TTS_VOICE_OPTIONS], formats: ["wav"], minimumSpeed: 1, maximumSpeed: 1 };
  if (provider === "glm") return { voices: [...GLM_TTS_VOICE_OPTIONS], formats: [...GLM_TTS_FORMAT_OPTIONS], minimumSpeed: 0.5, maximumSpeed: 2 };
  if (provider === "minimax") return { voices: Array.from(new Set([currentVoice, ...grokVoices, "female-yujie"].filter(Boolean))), formats: ["mp3", "wav", "flac"], minimumSpeed: 0.5, maximumSpeed: 2 };
  if (provider === "grok") return { voices: Array.from(new Set([currentVoice, ...grokVoices, "eve"].filter(Boolean))), formats: [...GROK_TTS_FORMAT_OPTIONS], minimumSpeed: 0.7, maximumSpeed: 1.5 };
  if (provider.startsWith("mimo-")) return { voices: [...MIMO_TTS_VOICE_OPTIONS], formats: [...MIMO_TTS_FORMAT_OPTIONS], minimumSpeed: 1, maximumSpeed: 1 };
  return { voices: [...AUDIO_VOICE_OPTIONS], formats: [...AUDIO_FORMAT_OPTIONS], minimumSpeed: 0.25, maximumSpeed: 4 };
}

function audioPreferenceDefaults(model: string) {
  if (!model.trim()) return { default_audio_voice: "", default_audio_format: "" as const, default_audio_speed: 1 };
  const provider = canvasAudioProvider(model);
  if (provider === "gemini") return { default_audio_voice: "Kore", default_audio_format: "wav" as const, default_audio_speed: 1 };
  if (provider === "glm") return { default_audio_voice: "tongtong", default_audio_format: "wav" as const, default_audio_speed: 1 };
  if (provider === "minimax") return { default_audio_voice: "female-yujie", default_audio_format: "mp3" as const, default_audio_speed: 1 };
  if (provider === "grok") return { default_audio_voice: "eve", default_audio_format: "mp3" as const, default_audio_speed: 1 };
  if (provider.startsWith("mimo-")) return { default_audio_voice: "冰糖", default_audio_format: "wav" as const, default_audio_speed: 1 };
  return { default_audio_voice: "alloy", default_audio_format: "mp3" as const, default_audio_speed: 1 };
}

function PreferenceRow({
  checked,
  description,
  disabled = false,
  onCheckedChange,
  title,
}: {
  checked: boolean;
  description: string;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  title: string;
}) {
  return (
    <div className="flex min-h-16 items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <h3 className="text-sm font-medium text-foreground">{title}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} aria-label={title} />
    </div>
  );
}

function ImageGenerationPreferencesCard({ sessionKey }: { sessionKey: string }) {
  const { tokenNames: relayTokenNames, tokenNameForModel } = useRelayTokenPreferences();
  const [preferences, setPreferences] = useState<ImageGenerationPreferences>(DEFAULT_IMAGE_GENERATION_PREFERENCES);
  const [modelConfig, setModelConfig] = useState({
    text: { models: [] as string[], defaultModel: "" },
    image: { models: [] as string[], defaultModel: "" },
    video: { models: [] as string[], defaultModel: "" },
    audio: { models: [] as string[], defaultModel: "" },
    efforts: {} as ModelReasoningEfforts,
    capabilities: {} as Record<string, ModelCapability>,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState("");
  const savedWorkbenchAudioRef = useRef(false);
  const saveVersionRef = useRef(0);
  const currentSessionKeyRef = useRef(sessionKey);
  currentSessionKeyRef.current = sessionKey;
  const [grokVoices, setGrokVoices] = useState<string[]>([]);
  const [loadingModelKind, setLoadingModelKind] = useState<RelayTokenKind | null>(null);
  const [pulledModels, setPulledModels] = useState<Record<RelayTokenKind, string[] | null>>({
    text: null,
    image: null,
    video: null,
    audio: null,
  });
  const modelPullControllerRef = useRef<AbortController | null>(null);
  const modelPullVersionRef = useRef(0);
  const currentRelayTokenNamesRef = useRef(relayTokenNames);
  currentRelayTokenNamesRef.current = relayTokenNames;
  const relayTokenSelectionKey = JSON.stringify(relayTokenNames);

  useEffect(() => {
    let ignore = false;
    saveVersionRef.current += 1;
    setIsSaving(false);
    setIsLoading(true);
    setLoadError("");
    void Promise.allSettled([fetchImageGenerationPreferences(), fetchModelConfig()])
      .then(([preferencesResult, modelConfigResult]) => {
        if (ignore) return;
        const config = modelConfigResult.status === "fulfilled" ? modelConfigResult.value.config : null;
        const configuredModels = config ? {
          text: configuredModelNames(config.text_models),
          image: configuredModelNames(config.image_models),
          video: configuredModelNames(config.video_models),
          audio: configuredModelNames(config.audio_models),
        } : null;
        const reconcileDefaults = (current: ImageGenerationPreferences) => !config || !configuredModels ? current : ({
          ...current,
          default_text_model: resolveConfiguredModel(configuredModels.text, current.default_text_model, config.default_text_model),
          default_image_model: resolveConfiguredModel(configuredModels.image, current.default_image_model, config.default_image_model),
          default_video_model: resolveConfiguredModel(configuredModels.video, current.default_video_model, config.default_video_model),
          default_audio_model: resolveConfiguredModel(configuredModels.audio, current.default_audio_model, config.default_audio_model),
        });

        if (configuredModels && config) {
          setModelConfig({
            text: { models: configuredModels.text, defaultModel: resolveConfiguredModel(configuredModels.text, config.default_text_model) },
            image: { models: configuredModels.image, defaultModel: resolveConfiguredModel(configuredModels.image, config.default_image_model) },
            video: { models: configuredModels.video, defaultModel: resolveConfiguredModel(configuredModels.video, config.default_video_model) },
            audio: { models: configuredModels.audio, defaultModel: resolveConfiguredModel(configuredModels.audio, config.default_audio_model) },
            efforts: { ...config.canvas_reasoning_efforts, ...config.text_reasoning_efforts },
            capabilities: config.model_capabilities || {},
          });
        }
        if (preferencesResult.status === "fulfilled") {
          const saved = preferencesResult.value.preferences;
          savedWorkbenchAudioRef.current = saved.workbench.video_generate_audio;
          setPreferences(reconcileDefaults({ ...DEFAULT_IMAGE_GENERATION_PREFERENCES, ...saved }));
        } else if (config) {
          setPreferences((current) => reconcileDefaults(current));
        }

        const failed = [preferencesResult, modelConfigResult].find((result) => result.status === "rejected");
        if (failed?.status === "rejected") {
          setLoadError(failed.reason instanceof Error ? failed.reason.message : "读取创作偏好失败");
        }
      })
      .catch((error: unknown) => {
        if (!ignore) setLoadError(error instanceof Error ? error.message : "读取创作偏好失败");
      })
      .finally(() => {
        if (!ignore) setIsLoading(false);
      });
    return () => {
      ignore = true;
      saveVersionRef.current += 1;
    };
  }, [loadAttempt, sessionKey]);

  useEffect(() => {
    modelPullVersionRef.current += 1;
    modelPullControllerRef.current?.abort();
    modelPullControllerRef.current = null;
    setLoadingModelKind(null);
    setPulledModels({ text: null, image: null, video: null, audio: null });
    return () => {
      modelPullVersionRef.current += 1;
      modelPullControllerRef.current?.abort();
      modelPullControllerRef.current = null;
    };
  }, [relayTokenSelectionKey, sessionKey]);

  const textLevels = modelEffortLevels(modelConfig.efforts, preferences.default_text_model);
  const selectedAudioModel = resolveConfiguredModel(modelConfig.audio.models, preferences.default_audio_model, modelConfig.audio.defaultModel);

  useEffect(() => {
    if (!["grok", "minimax"].includes(canvasAudioProvider(selectedAudioModel)) || !selectedAudioModel) {
      setGrokVoices([]);
      return;
    }
    let ignore = false;
    const tokenName = tokenNameForModel("audio", selectedAudioModel);
    if (!tokenName) {
      setGrokVoices([]);
      return;
    }
    void fetchAudioVoices(selectedAudioModel, tokenName)
      .then((voices) => { if (!ignore) setGrokVoices(voices.map((voice) => voice.voice_id.trim()).filter(Boolean)); })
      .catch(() => { if (!ignore) setGrokVoices([]); });
    return () => { ignore = true; };
  }, [selectedAudioModel, tokenNameForModel]);

  const audioDefaults = audioPreferenceDefaults(selectedAudioModel);
  const audioChoices = audioPreferenceChoices(selectedAudioModel, preferences.default_audio_voice, grokVoices);
  const selectedAudioVoice = audioChoices.voices.includes(preferences.default_audio_voice) ? preferences.default_audio_voice : audioDefaults.default_audio_voice;
  const selectedAudioFormat = audioChoices.formats.includes(preferences.default_audio_format) ? preferences.default_audio_format : audioDefaults.default_audio_format;
  const selectedAudioSpeed = audioChoices.minimumSpeed === audioChoices.maximumSpeed
    ? 1
    : Math.max(audioChoices.minimumSpeed, Math.min(audioChoices.maximumSpeed, Number(preferences.default_audio_speed) || 1));

  const pullModels = async (kind: RelayTokenKind) => {
    const tokenNames = [...relayTokenNames[kind]];
    if (tokenNames.length === 0) {
      toast.error(`请先在 API 密钥中设置${{ text: "文本", image: "图片", video: "视频", audio: "音频" }[kind]}模型 Key`);
      return;
    }
    modelPullControllerRef.current?.abort();
    const controller = new AbortController();
    const requestVersion = modelPullVersionRef.current + 1;
    modelPullVersionRef.current = requestVersion;
    modelPullControllerRef.current = controller;
    const requestSessionKey = sessionKey;
    const tokenSelectionKey = JSON.stringify(tokenNames);
    setLoadingModelKind(kind);
    try {
      const responses = await Promise.all(tokenNames.map((tokenName) => fetchRelayModels({ tokenName, signal: controller.signal })));
      if (
        controller.signal.aborted
        || modelPullVersionRef.current !== requestVersion
        || currentSessionKeyRef.current !== requestSessionKey
        || JSON.stringify(currentRelayTokenNamesRef.current[kind]) !== tokenSelectionKey
      ) return;
      const upstreamModels = filterModelsByCapability(
        Array.from(new Set(responses.flatMap((response) => relayModelOptionsFromList(response.data).map((option) => option.value)))),
        kind,
        modelConfig.capabilities,
      );
      const upstreamSet = new Set(upstreamModels);
      const availableModels = modelConfig[kind].models.filter((model) => upstreamSet.has(model));
      setPulledModels((current) => ({ ...current, [kind]: availableModels }));
      const field = `default_${kind}_model` as const;
      setPreferences((current) => {
        const nextModel = resolveConfiguredModel(availableModels, current[field]);
        return nextModel === current[field] ? current : { ...current, [field]: nextModel };
      });
      if (availableModels.length === 0) {
        toast.info(`该 Key 返回的模型中没有管理员开放的${{ text: "文本", image: "图片", video: "视频", audio: "音频" }[kind]}模型`);
      } else if (responses.some((response) => response.source === "ark_agent_plan_candidates")) {
        toast.info(`已载入 ${availableModels.length} 个候选模型，实际可用性以当前套餐为准，未验证 Key 权限。`);
      } else {
        toast.success(`已拉取 ${availableModels.length} 个可用模型`);
      }
    } catch (error) {
      if (controller.signal.aborted || modelPullVersionRef.current !== requestVersion) return;
      toast.error(error instanceof Error ? error.message : "拉取模型失败");
    } finally {
      if (modelPullVersionRef.current === requestVersion) {
        modelPullControllerRef.current = null;
        setLoadingModelKind(null);
      }
    }
  };

  const save = async () => {
    if (isLoading || loadError || isSaving) return;
    const saveVersion = saveVersionRef.current + 1;
    saveVersionRef.current = saveVersion;
    const saveSessionKey = sessionKey;
    setIsSaving(true);
    setMessage("");
    try {
      const normalizedPreferences = {
        ...preferences,
        ...relayTokenPreferencesFromNames(relayTokenNames),
        default_audio_voice: selectedAudioVoice,
        default_audio_format: selectedAudioFormat,
        default_audio_speed: selectedAudioSpeed,
      };
      const { preferences: saved } = await updateImageGenerationPreferences(normalizedPreferences, preferences.workbench.video_generate_audio === savedWorkbenchAudioRef.current ? undefined : preferences.workbench.video_generate_audio);
      if (saveVersionRef.current !== saveVersion || currentSessionKeyRef.current !== saveSessionKey) return;
      savedWorkbenchAudioRef.current = saved.workbench.video_generate_audio;
      setPreferences((current) => current === preferences ? saved : current);
      setMessage("设置已保存");
      dispatchImageGenerationPreferencesChanged(saveSessionKey, saved);
    } catch (error) {
      if (saveVersionRef.current === saveVersion && currentSessionKeyRef.current === saveSessionKey) {
        setMessage(error instanceof Error ? error.message : "保存图片生成设置失败");
      }
    } finally {
      if (saveVersionRef.current === saveVersion && currentSessionKeyRef.current === saveSessionKey) {
        setIsSaving(false);
      }
    }
  };

  return (
    <SettingsPanel
      data-profile-preferences-card
      title="创作偏好"
      description="设置创作时使用的默认值，单次调整不会覆盖这里的偏好。"
      contentScrollable={false}
      action={<Button type="button" onClick={() => void save()} disabled={isLoading || Boolean(loadError) || isSaving}>
        {isSaving ? <Spinner /> : <Save />}
        保存设置
      </Button>}
    >
      {isLoading ? <LoadingState label="正在读取创作偏好" /> : loadError ? (
        <PageError headingLevel={2} title="无法读取创作偏好" description={loadError}>
          <PageErrorRetry onClick={() => setLoadAttempt((attempt) => attempt + 1)} />
        </PageError>
      ) : <Tabs defaultValue="models" className="min-h-0 min-w-0 flex-1 gap-4">
        <TabsList aria-label="创作偏好分类" variant="line" className="w-full shrink-0 justify-start border-b @[32rem]/settings:[&>button]:max-w-24">
          <TabsTrigger value="models">模型</TabsTrigger>
          <TabsTrigger value="canvas">画布</TabsTrigger>
          <TabsTrigger value="api">接口</TabsTrigger>
          <TabsTrigger value="instructions">指令</TabsTrigger>
        </TabsList>
        <TabsContent value="models" forceMount className="min-h-0 min-w-0 data-[state=inactive]:hidden">
          <ScrollArea className="-mr-3 -ml-1 h-full min-h-0" contentClassName="min-w-0 py-1 pl-1">
            <SettingsSection title="默认模型" description="可用模型由管理员配置，也可以用当前 Key 刷新列表。">
              <div className="grid gap-4 @[36rem]/settings:grid-cols-2">
                {([
                  ["text", "文本模型", "default_text_model", TextCursorInput],
                  ["image", "图片模型", "default_image_model", ImageIcon],
                  ["video", "视频模型", "default_video_model", Clapperboard],
                  ["audio", "音频模型", "default_audio_model", AudioLines],
                ] as const).map(([kind, label, field, Icon]) => {
                  const options = pulledModels[kind] ?? modelConfig[kind].models;
                  const defaultModel = pulledModels[kind] === null ? modelConfig[kind].defaultModel : "";
                  const current = resolveConfiguredModel(options, preferences[field], defaultModel);
                  return <LabeledField key={kind} className="grid min-w-0 gap-2 text-sm font-medium" label={<span className="flex items-center gap-2"><Icon className="size-4 text-muted-foreground" /><span>{label}</span></span>}>{(fieldId) => <><span className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                      <ModelPicker id={fieldId} label={label} value={current} options={options} disabled={isLoading} priceKind={kind} placeholder={pulledModels[kind] !== null ? "该 Key 暂无可用模型" : "暂无可用模型"} onValueChange={(value) => setPreferences((state) => field === "default_audio_model" ? { ...state, [field]: value, ...audioPreferenceDefaults(value) }
                        : { ...state, [field]: value })} />
                      <TooltipHint content={`按当前 Key 拉取${label}`}><Button
                        type="button"
                        variant="outline"
                        size="icon"

                        disabled={isLoading || loadingModelKind !== null || relayTokenNames[kind].length === 0}
                        onClick={() => void pullModels(kind)}
                        aria-label={`按当前 Key 拉取${label}`}
                      >
                        {loadingModelKind === kind ? <Spinner /> : <RefreshCw  />}
                      </Button></TooltipHint>
                    </span></>}</LabeledField>;
                })}
              </div>
              <LabeledField className="grid min-w-0 gap-2 border-t pt-4 text-sm font-medium @[32rem]/settings:grid-cols-[minmax(0,1fr)_12rem] @[32rem]/settings:items-center" label="文本思考等级偏好">
                {(fieldId) => <>
                  {textLevels.length ? <ReasoningEffortPicker id={fieldId} label="文本思考等级偏好" className="w-full" disabled={isLoading || isSaving}
                    choice={{ levels: textLevels, value: selectedReasoningEffort(textLevels, preferences.default_text_reasoning_effort),
                      onChange: (value: ReasoningEffort) => setPreferences(current => ({ ...current, default_text_reasoning_effort: value })) }} /> : <span className="text-sm text-muted-foreground">该模型不支持调整思考强度</span>}
                  <span className="col-span-full text-xs leading-5 font-normal text-muted-foreground">文本生成和 Agent 优先使用会话选择，其次使用个人偏好。两者都不可用时选用模型支持的第一档。</span>
                </>}
              </LabeledField>
            </SettingsSection>
          </ScrollArea>
        </TabsContent>
        <TabsContent value="canvas" forceMount className="min-h-0 min-w-0 data-[state=inactive]:hidden">
          <ScrollArea className="-mr-3 -ml-1 h-full min-h-0" contentClassName="min-w-0 py-1 pl-1">
            <SettingsSection title="画布默认参数" description="设置节点再生成方式，以及新建节点的默认参数。已有节点保留自身参数。">
              <div className="grid gap-4 @[36rem]/settings:grid-cols-2">
                <LabeledField className="grid min-w-0 gap-2 text-sm font-medium" label="画布图片显示">{(fieldId) => <Select value={preferences.canvas_image_display} disabled={isLoading || isSaving} onValueChange={(canvas_image_display: ImageGenerationPreferences["canvas_image_display"]) => setPreferences((current) => ({ ...current, canvas_image_display }))}><SelectTrigger id={fieldId}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="original">原图</SelectItem><SelectItem value="thumbnail">缩略图</SelectItem></SelectContent></Select>}</LabeledField>
                <p className="self-center text-xs text-muted-foreground">缩略图适合图片较多的画布；放大预览、生成、编辑和导出始终使用原图。</p>
                <LabeledField className="grid min-w-0 gap-2 text-sm font-medium" label={<span>已有内容的节点再次生成时</span>}>{(fieldId) => <><Select value={preferences.node_regenerate_behavior} disabled={isLoading || isSaving} onValueChange={(node_regenerate_behavior: ImageGenerationPreferences["node_regenerate_behavior"]) => setPreferences((current) => ({ ...current, node_regenerate_behavior }))}><SelectTrigger id={fieldId} ><SelectValue /></SelectTrigger><SelectContent><SelectItem value="new-node">新建衍生节点，保留原结果</SelectItem><SelectItem value="overwrite">覆盖当前节点</SelectItem></SelectContent></Select></>}</LabeledField>
                <Label className="flex items-center justify-between gap-3 text-sm font-medium"><span>视频同步生成声音<span className="mt-1 block text-xs font-normal text-muted-foreground">与工作台声音选项同步，作为新建视频节点和 Agent 的默认值；实际以模型能力为准。</span></span><Switch checked={preferences.workbench.video_generate_audio} disabled={isLoading || isSaving} onCheckedChange={(video_generate_audio) => setPreferences((current) => ({ ...current, workbench: { ...current.workbench, video_generate_audio } }))} /></Label>
                <LabeledField className="grid min-w-0 gap-2 text-sm font-medium" label={<span>默认生图张数</span>}>{(fieldId) => <><NumberInput id={fieldId} min={1} max={15} step={1} value={preferences.canvas_default_image_count} controlsLayout="split" suffix="张" disabled={isLoading || isSaving} onValueChange={(value) => setPreferences((current) => ({ ...current, canvas_default_image_count: Math.max(1, Math.min(15, Math.floor(Number(value) || 1))) }))} /></>}</LabeledField>
                <LabeledField className="grid min-w-0 gap-2 text-sm font-medium" label={<span>默认音频声音</span>}>{(fieldId) => <><Select value={selectedAudioVoice} disabled={isLoading || audioChoices.voices.length === 0} onValueChange={(default_audio_voice) => setPreferences((current) => ({ ...current, default_audio_voice }))}><SelectTrigger id={fieldId} ><SelectValue /></SelectTrigger><SelectContent>{audioChoices.voices.map((voice) => <SelectItem key={voice} value={voice}>{voice}</SelectItem>)}</SelectContent></Select></>}</LabeledField>
                <LabeledField className="grid min-w-0 gap-2 text-sm font-medium" label={<span>默认音频格式</span>}>{(fieldId) => <><Select value={selectedAudioFormat} disabled={isLoading || audioChoices.formats.length <= 1} onValueChange={(default_audio_format: ImageGenerationPreferences["default_audio_format"]) => setPreferences((current) => ({ ...current, default_audio_format }))}><SelectTrigger id={fieldId} ><SelectValue /></SelectTrigger><SelectContent>{audioChoices.formats.map((format) => <SelectItem key={format} value={format}>{format.toUpperCase()}</SelectItem>)}</SelectContent></Select></>}</LabeledField>
                <LabeledField className="grid min-w-0 gap-2 text-sm font-medium" label={<span>默认音频语速</span>}>{(fieldId) => <><NumberInput id={fieldId} min={audioChoices.minimumSpeed} max={audioChoices.maximumSpeed} step={0.05} value={selectedAudioSpeed} controlsLayout="split" suffix="x" disabled={isLoading || isSaving || audioChoices.minimumSpeed === audioChoices.maximumSpeed} onValueChange={(value) => setPreferences((current) => ({ ...current, default_audio_speed: Math.max(audioChoices.minimumSpeed, Math.min(audioChoices.maximumSpeed, Number(Number(value || 1).toFixed(2)))) }))} /></>}</LabeledField>
              </div>
            </SettingsSection>
          </ScrollArea>
        </TabsContent>
        <TabsContent value="api" forceMount className="min-h-0 min-w-0 data-[state=inactive]:hidden">
          <ScrollArea className="-mr-3 -ml-1 h-full min-h-0" contentClassName="min-w-0 py-1 pl-1">
            <SettingsSection title="接口行为" description="控制图片请求的传输和兼容方式。">
              <div className="grid gap-x-6 @[40rem]/settings:grid-cols-2 @[40rem]/settings:divide-x @[40rem]/settings:divide-border/70">
                <div className="divide-y divide-border/70 @[40rem]/settings:pr-6">
                  <LabeledField className="grid min-h-20 content-center gap-2 py-3 text-sm font-medium" label={<span>默认图片接口模式</span>}>{(fieldId) => <><Select value={preferences.api_mode} disabled={isLoading} onValueChange={(api_mode: ImageGenerationPreferences["api_mode"]) => setPreferences((current) => ({ ...current, api_mode }))}>
                      <SelectTrigger id={fieldId} ><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="images">images</SelectItem><SelectItem value="responses">responses</SelectItem><SelectItem value="chat">chat</SelectItem></SelectContent>
                    </Select></>}</LabeledField>
                  <div className="flex min-h-20 flex-wrap items-center justify-between gap-3 py-3">
                    <div><p className="text-sm font-medium text-foreground">中间图数量</p><p className="mt-0.5 text-xs text-muted-foreground">流式传输开启时可返回 0-3 张过程图</p></div>
                    <Select value={String(preferences.partial_images)} onValueChange={(value) => setPreferences((current) => ({ ...current, partial_images: Number(value) }))} disabled={isLoading || !preferences.stream}>
                      <SelectTrigger className="w-28" aria-label="中间图数量"><SelectValue /></SelectTrigger>
                      <SelectContent>{[0, 1, 2, 3].map((value) => <SelectItem key={value} value={String(value)}>{value} 张</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="divide-y divide-border/70 @[40rem]/settings:pl-6">
                  <PreferenceRow title="流式传输" description="请求中发送 stream，并接收生成过程中的中间图片。" checked={preferences.stream} disabled={isLoading} onCheckedChange={(stream) => setPreferences((current) => ({ ...current, stream }))} />
                  <PreferenceRow title="返回 Base64 图片数据" description="请求中发送 response_format=b64_json，适用于需要直接读取图片数据的接口。" checked={preferences.response_format_b64_json} disabled={isLoading} onCheckedChange={(response_format_b64_json) => setPreferences((current) => ({ ...current, response_format_b64_json }))} />
                  <PreferenceRow title="Codex CLI 兼容模式" description="省略 quality，并给提示词添加防改写前缀，减少 Codex CLI 图片接口不兼容。" checked={preferences.codex_cli_compatibility} disabled={isLoading} onCheckedChange={(codex_cli_compatibility) => setPreferences((current) => ({ ...current, codex_cli_compatibility }))} />
                </div>
              </div>
            </SettingsSection>
          </ScrollArea>
        </TabsContent>
        <TabsContent value="instructions" forceMount className="min-h-0 min-w-0 data-[state=inactive]:hidden">
          <ScrollArea className="-mr-3 -ml-1 h-full min-h-0" contentClassName="min-w-0 py-1 pl-1">
            <SettingsSection title="音频与系统指令">
              <div className="grid gap-4">
              <LabeledField label="默认音频指令">{(fieldId) => <PromptInput><InputGroupTextarea id={fieldId}
                  value={preferences.audio_instructions}
                  disabled={isLoading || isSaving}
                  onChange={(event) => setPreferences((current) => ({ ...current, audio_instructions: event.target.value }))}
                  placeholder="例如：自然、温暖、适合旁白。"
                  className="min-h-28 resize-y"
                /></PromptInput>}</LabeledField>
              <LabeledField label="默认图片系统提示词">{(fieldId) => <PromptInput><InputGroupTextarea id={fieldId}
                  value={preferences.system_prompt}
                  disabled={isLoading || isSaving}
                  onChange={(event) => setPreferences((current) => ({ ...current, system_prompt: event.target.value }))}
                  placeholder="例如：你是一位擅长电影感写实摄影的视觉导演。"
                  className="min-h-28 resize-y"
                /></PromptInput>}</LabeledField>
              <LabeledField label="默认视频系统提示词">{(fieldId) => <PromptInput><InputGroupTextarea id={fieldId}
                  value={preferences.video_system_prompt}
                  disabled={isLoading || isSaving}
                  onChange={(event) => setPreferences((current) => ({ ...current, video_system_prompt: event.target.value }))}
                  placeholder="例如：你是一位擅长镜头运动、节奏和连续性的电影导演。"
                  className="min-h-28 resize-y"
                /></PromptInput>}</LabeledField>
              </div>
            </SettingsSection>
          </ScrollArea>
        </TabsContent>
      </Tabs>}
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
    </SettingsPanel>
  );
}

function AccountOverviewCard({ balance, error, isLoading, onRefresh, session }: { balance: ProfileBalanceStatus | null; error: string; isLoading: boolean; onRefresh: () => void; session: StoredAuthSession }) {
  const subjectId = displaySubjectId(session.subjectId, session.provider);
  const showBalance = session.provider === "newapi" || session.provider === "sub2api";
  const name = session.name || "用户";
  const initial = Array.from(name.trim()).slice(0, 2).join("").toLocaleUpperCase();
  const metrics = showBalance && balance?.has_balance
    ? [
      { label: "当前余额", value: formatYunMianQuota(balance.quota) },
      { label: "已用额度", value: formatYunMianQuota(balance.used_quota) },
      { label: "创作并发额度", value: creationConcurrentLimitLabel(session) },
      { label: "每分钟请求限制", value: creationRpmLimitLabel(session) },
    ]
    : [
      { label: "登录来源", value: providerLabel(session.provider) },
      { label: "创作并发额度", value: creationConcurrentLimitLabel(session) },
      { label: "每分钟请求限制", value: creationRpmLimitLabel(session) },
    ];
  return (
    <SettingsPanel
      title="账户信息"
      action={showBalance ? <Button type="button" variant="outline" onClick={onRefresh} disabled={isLoading} aria-label="刷新账户概览">
        {isLoading ? <Spinner /> : <RefreshCw />}刷新
      </Button> : null}
    >
      <div className="grid min-w-0 gap-section">
        <Card className="min-w-0 gap-0 py-0">
          <header data-account-identity className="flex min-w-0 items-center gap-4 p-4 @[32rem]/settings:p-5">
            <Avatar className="size-14 @[32rem]/settings:size-16"><AvatarFallback className="text-xl">{initial}</AvatarFallback></Avatar>
            <div className="grid min-w-0 gap-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="min-w-0 text-lg font-semibold wrap-anywhere">{name}</h2>
                <Badge variant="secondary">{sessionRoleLabel(session)}</Badge>
              </div>
              <p className="text-sm text-muted-foreground wrap-anywhere">@{subjectId}</p>
            </div>
          </header>
          <CardContent data-account-metrics className="border-t p-4 @[32rem]/settings:p-5">
            <dl className={`grid min-w-0 grid-cols-2 gap-x-4 gap-y-5 ${metrics.length === 4 ? "@[40rem]/settings:grid-cols-4" : "@[32rem]/settings:grid-cols-3 @max-[32rem]/settings:[&>*:last-child]:col-span-full"}`}>
              {metrics.map((metric) => <div key={metric.label} className="grid min-w-0 content-start gap-1.5">
                <dt className="text-xs text-muted-foreground">{metric.label}</dt>
                <dd className="text-lg font-semibold tabular-nums wrap-anywhere @[40rem]/settings:text-xl">{metric.value}</dd>
              </div>)}
            </dl>
          </CardContent>
        </Card>
        {showBalance && error ? <ErrorAlert role="alert">
          <AlertTitle>账户余额读取失败</AlertTitle>
          <AlertDescription className="wrap-anywhere">{error}</AlertDescription>
        </ErrorAlert> : null}
        {showBalance && isLoading && !balance ? <LoadingState label="正在读取账户概览" /> : null}
        {showBalance && !isLoading && !error && balance && !balance.has_balance ? (
          <p className="text-sm leading-6 text-muted-foreground">{balance.database_configured === false || /数据库连接/.test(balance.message || "") ? session.role === "admin" ? "请先配置数据库连接" : "数据库连接未配置，请联系管理员" : balance.message || "暂无账户余额数据"}</p>
        ) : null}
        <SettingsSection title="账号详情">
          <dl className="min-w-0 divide-y">
            <AccountInfoField label="用户 ID" value={subjectId} code />
            <AccountInfoField label="登录来源" value={providerLabel(session.provider)} />
            <AccountInfoField label="账户角色" value={sessionRoleLabel(session)} />
            {showBalance && balance?.has_balance ? <AccountInfoField label="邮箱" value={balance.email || "-"} /> : null}
          </dl>
        </SettingsSection>
      </div>
    </SettingsPanel>
  );
}

type ProfileSection = "account" | "appearance" | "keys" | "creation" | "storage";

function profileSectionFromHash(rawHash: string): ProfileSection {
  let hash: string;
  try {
    hash = decodeURIComponent(rawHash.slice(1));
  } catch {
    return "account";
  }
  return (["account", "appearance", "keys", "creation", "storage"] as const).includes(hash as ProfileSection) ? hash as ProfileSection : "account";
}

function ProfileContent({ session }: { session: StoredAuthSession }) {
  const [balance, setBalance] = useState<ProfileBalanceStatus | null>(null);
  const [balanceError, setBalanceError] = useState("");
  const balanceRequestRef = useRef<Promise<void> | null>(null);
  const [relayTokenAvailability, setRelayTokenAvailability] = useState<RelayTokenAvailability>({
    authoritative: false,
    names: [],
  });
  const [customRelayConfigs, setCustomRelayConfigs] = useState<CustomRelayConfigsResponse | null>(null);
  const [editingCustomRelay, setEditingCustomRelay] = useState<{ kind: RelayTokenKind; status?: CustomRelayConfigStatus; deleteRequested?: boolean } | null>(null);
  const { tokenNames: selectedTokenNames, setTokenNames } = useRelayTokenPreferences();
  const [isLoadingBalance, setIsLoadingBalance] = useState(true);
  const { hash } = useLocation();
  const activeSection = profileSectionFromHash(hash);
  const [visitedSections, setVisitedSections] = useState(() => new Set<ProfileSection>([activeSection]));
  useEffect(() => {
    setVisitedSections((current) => current.has(activeSection) ? current : new Set([...current, activeSection]));
  }, [activeSection]);
  const showCreation = activeSection === "creation" || visitedSections.has("creation");
  const showStorage = activeSection === "storage" || visitedSections.has("storage");
  const needsAccountBalance = (session.provider === "newapi" || session.provider === "sub2api")
    && (activeSection === "account" || visitedSections.has("account"));
  const needsBalance = needsAccountBalance || activeSection === "keys" || visitedSections.has("keys");
  const needsCustomRelay = activeSection === "keys" || visitedSections.has("keys");

  const selectRelayTokenNames = useCallback((kind: RelayTokenKind, values: string[]) => {
    void setTokenNames(kind, values).catch((error) => {
      toast.error(error instanceof Error ? error.message : "保存密钥选择失败");
    });
  }, [setTokenNames]);

  const tokenNameOptions = useMemo(() => normalizeTokenNames([
    ...relayTokenAvailability.names,
    ...(!relayTokenAvailability.authoritative ? Object.values(selectedTokenNames).flat() : []),
  ]), [relayTokenAvailability, selectedTokenNames]);
  const loadBalance = useCallback(() => {
    if (balanceRequestRef.current) return balanceRequestRef.current;
    setIsLoadingBalance(true);
    setBalanceError("");
    setRelayTokenAvailability((current) => ({ ...current, authoritative: false }));
    const isCurrent = () => getCachedAuthSession()?.key === session.key;
    const request = fetchProfileBalance()
      .then((nextBalance) => {
        if (!isCurrent()) return;
        setBalance(nextBalance);
        const nextAvailability = relayTokenAvailabilityFromBalance(nextBalance);
        if (nextAvailability.authoritative) setRelayTokenAvailability(nextAvailability);
      })
      .catch((error) => {
        if (isCurrent()) setBalanceError(error instanceof Error ? error.message : "读取账户余额失败");
      })
      .finally(() => {
        balanceRequestRef.current = null;
        if (isCurrent()) setIsLoadingBalance(false);
      });
    balanceRequestRef.current = request;
    return request;
  }, [session.key]);

  const loadCustomRelayConfigs = useCallback(async () => {
    try {
      setCustomRelayConfigs(await fetchCustomRelayConfigs());
    } catch (error) {
      setCustomRelayConfigs(null);
      toast.error(error instanceof Error ? error.message : "读取自定义 API 配置失败");
    }
  }, []);

  useEffect(() => {
    if (isLoadingBalance || !customRelayConfigs) {
      return;
    }
    (["text", "image", "video", "audio"] as const).forEach((kind) => {
      const customNames = customRelayConfigs.configs.filter((config) => config.kind === kind && config.configured).map((config) => config.token_name);
      const retainedNames = relayTokenNamesUpdateForAvailability(selectedTokenNames[kind], relayTokenAvailability, customNames);
      if (retainedNames) selectRelayTokenNames(kind, retainedNames);
    });
  }, [
    isLoadingBalance,
    customRelayConfigs,
    selectRelayTokenNames,
    selectedTokenNames,
    relayTokenAvailability,
  ]);

  useEffect(() => {
    if (needsBalance) void loadBalance();
  }, [loadBalance, needsBalance]);

  useEffect(() => {
    if (needsCustomRelay) void loadCustomRelayConfigs();
  }, [loadCustomRelayConfigs, needsCustomRelay]);

  return (
    <>
      <div data-profile-layout className="h-full min-h-0">
        <SettingsWorkspace items={personalSettingsSections} title="个人设置" activeId={activeSection}>

          <div hidden={activeSection !== "account"} className="h-full min-h-0"><AccountOverviewCard balance={balance} error={balanceError} isLoading={isLoadingBalance} onRefresh={() => void loadBalance()} session={session} /></div>
          <div hidden={activeSection !== "keys"} className="h-full min-h-0"><AccountResourcesCard customConfigs={customRelayConfigs?.configs} customConfigurable={customRelayConfigs?.configurable === true} selectedTokenNames={selectedTokenNames} tokenNameOptions={tokenNameOptions} onTokenNameChange={selectRelayTokenNames} onEditCustom={(kind, status) => setEditingCustomRelay({ kind, status })} onDeleteCustom={(kind, status) => setEditingCustomRelay({ kind, status, deleteRequested: true })} /></div>
          <div hidden={activeSection !== "appearance"} className="h-full"><AppearanceSettings /></div>
          {showCreation ? <div hidden={activeSection !== "creation"} className="h-full min-h-0"><ImageGenerationPreferencesCard sessionKey={session.key} /></div> : null}
          {showStorage ? <div hidden={activeSection !== "storage"} className="h-full min-h-0"><StorageProviderCard /></div> : null}
        </SettingsWorkspace>
      </div>
      <CustomRelayConfigDialog
        sessionKey={session.key}
        open={editingCustomRelay !== null}
        kind={editingCustomRelay?.kind || null}
        status={editingCustomRelay?.status}
        deleteRequested={editingCustomRelay?.deleteRequested}
        onOpenChange={(open) => { if (!open) setEditingCustomRelay(null); }}
        onSaved={(status) => {
          setCustomRelayConfigs((current) => current ? { ...current, configs: [...current.configs.filter((item) => item.id !== status.id), status] } : current);
          if (!selectedTokenNames[status.kind].includes(status.token_name)) selectRelayTokenNames(status.kind, [...selectedTokenNames[status.kind], status.token_name]);
        }}
        onDeleted={(status) => {
          setCustomRelayConfigs((current) => current ? { ...current, configs: current.configs.filter((item) => item.id !== status.id) } : current);
          if (selectedTokenNames[status.kind].includes(status.token_name)) selectRelayTokenNames(status.kind, selectedTokenNames[status.kind].filter((name) => name !== status.token_name));
        }}
      />
    </>
  );
}

export default function ProfilePage() {
  const { isCheckingAuth, session } = useAuthGuard(undefined, "/profile");
  if (isCheckingAuth || !session) {
    return (
      <PageLoading label="正在加载个人设置" />
    );
  }
  return <ProfileContent key={session.key} session={session} />;
}
