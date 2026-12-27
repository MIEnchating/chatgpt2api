import { ModelDraftContext } from "@/components/model-change-context";
import { ModelChangeDraft } from "@/lib/model-changes";
import { ErrorAlert } from "@/components/error-alert";
import { LoadingState } from "@/components/ui/loading-state";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { PromptInput, PromptInputFooter, PromptInputSubmit } from "@/components/ai-elements/prompt-input";
import { Item } from "@/components/ui/item";
import { Card } from "@/components/ui/card";
import { ManagementHeader, ManagementPanel, ManagementToolbar } from "@/components/management-page";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import { CanvasAgentAssetMenu } from "./canvas-agent-composer";
import { CanvasAgentMediaModelPicker } from "./canvas-agent-media-model-picker";
import type { ModelReasoningEfforts } from "@/lib/reasoning-effort";
import { CanvasAgentReasoningPicker } from "./canvas-agent-reasoning-picker";
import { CanvasAgentPromptChipInput } from "./canvas-agent-prompt-chip-input";
import type { AgentSkill } from "@/services/api/agent-skills";
import { CanvasAgentSkillPicker } from "@/app/canvas/canvas-agent-skill-picker";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { GraphIcon } from "@phosphor-icons/react/dist/csr/Graph";
import { ArrowUpIcon as ArrowUp } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { AgentIcon } from "@/components/agent/agent-icon";
import { CheckSquareIcon as CheckSquare } from "@phosphor-icons/react/dist/csr/CheckSquare";
import { CopyIcon as Copy } from "@phosphor-icons/react/dist/csr/Copy";
import { DownloadSimpleIcon as Download } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { FileArrowUpIcon as FileUp } from "@phosphor-icons/react/dist/csr/FileArrowUp";
import { FolderOpenIcon as FolderOpen } from "@phosphor-icons/react/dist/csr/FolderOpen";
import { PencilSimpleIcon as Pencil } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageError, PageErrorRetry } from "@/components/page-error";
import { EmptyState } from "@/components/ui/empty-state";
import { LibraryIllustration, LibraryResults, LibrarySkeleton, LibraryViewSwitch } from "@/components/library-workspace";
import { ContentLoading } from "@/components/page-loading";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchInput } from "@/components/ui/search-input";
import { CanvasProjectDialog, type CanvasProjectDialogMode } from "@/app/canvas/canvas-project-dialog";
import { createCanvasProjectArchive, downloadCanvasProjectArchive, readCanvasProjectArchive } from "@/app/canvas/canvas-project-transfer";
import { CanvasAssetPicker } from "@/app/canvas/canvas-asset-picker";
import { canvasProjectPath } from "@/lib/canvas-project-route";
import { canvasAgentStarterLabel, createCanvasPendingAgentAsset, defaultCanvasAgentStarterConfig } from "@/app/canvas/agent/canvas-agent-starter";
import type { CanvasAgentConfig, CanvasInsertAssetPayload, CanvasPendingAgentAsset } from "@/app/canvas/agent/canvas-agent-types";
import { fetchModelConfig } from "@/lib/api";
import { configuredModelNames, resolveConfiguredModel } from "@/lib/model-config-selection";
import { loadImageGenerationPreferences } from "@/lib/use-image-generation-preferences";
import { resolveConfiguredVideoModel } from "@/lib/video-model-capabilities";
import { uploadAssetMediaFile } from "@/services/file-storage";
import { uploadImage } from "@/services/image-storage";
import {
  fetchCanvasDocument,
  fetchCanvasProjectList,
  mutateCanvasProjectList,
  saveCanvasDocument,
  updateCanvasProject,
  type CanvasProjectSummary,
} from "@/services/api/canvas";
import type { StoredAuthSession } from "@/lib/auth-session";
import { prepareCanvasMediaFiles } from "./canvas-media-import";

function projectDate(value?: string) {
  if (!value) return "暂无更新时间";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "暂无更新时间" : `更新于 ${date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
}

const agentStatusLabel = { running: "运行中", waiting: "等待处理", error: "执行失败", interrupted: "执行中断", success: "有新结果" };
const emptyAgentModels = { text: [], image: [], video: [] };

const canvasProjectGridClassName = "grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-section";

export default function CanvasLibraryPage({ session }: { session: StoredAuthSession }) {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<CanvasProjectSummary[]>([]);
  const [activeProjectID, setActiveProjectID] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const visibleProjects = useMemo(() => search ? projects.filter((project) => (project.title || "未命名画布").toLocaleLowerCase().includes(search)) : projects, [projects, search]);
  const [busy, setBusy] = useState(false);
  const [selectedProjectIDs, setSelectedProjectIDs] = useState<Set<string>>(new Set());
  const allVisibleSelected = visibleProjects.length > 0 && visibleProjects.every((project) => selectedProjectIDs.has(project.id));
  const [agentPrompt, setAgentPrompt] = useState("");
  const [pendingAssets, setPendingAssets] = useState<CanvasPendingAgentAsset[]>([]);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const uploadingAssetsRef = useRef(false);
  const [modelDraft] = useState(() => new ModelChangeDraft());
  const [agentConfig, setAgentConfig] = useState<CanvasAgentConfig>(defaultCanvasAgentStarterConfig);
  const [skills, setSkills] = useState<AgentSkill[]>([]);
  const changeSkills = (activeSkillIds: string[]) => setAgentConfig((current) => ({ ...current, activeSkillIds }));
  const [agentStarterOpen, setAgentStarterOpen] = useState(false);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [projectDialog, setProjectDialog] = useState<{ mode: CanvasProjectDialogMode; project?: CanvasProjectSummary; count?: number } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const agentUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [canvasEfforts, setCanvasEfforts] = useState<ModelReasoningEfforts>({});
  const [agentModels, setAgentModels] = useState<Record<"text" | "image" | "video", string[]>>(emptyAgentModels);
  const [agentModelLoading, setAgentModelLoading] = useState(false);
  const [agentModelError, setAgentModelError] = useState("");
  const [agentModelAttempt, setAgentModelAttempt] = useState(0);
  const agentTextModel = agentModels.text.includes(agentConfig.textModel || "") ? agentConfig.textModel || "" : "";

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    void fetchCanvasProjectList(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setProjects(list.projects);
        setActiveProjectID(list.active_project_id);
        setSelectedProjectIDs(new Set());
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "画布库加载失败");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [session.key, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    let refreshing = false;
    async function refreshAgentStatus() {
      if (refreshing || document.visibilityState !== "visible") return;
      refreshing = true;
      try {
        const list = await fetchCanvasProjectList(controller.signal);
        if (controller.signal.aborted) return;
        const updated = new Map(list.projects.map(project => [project.id, project]));
        setProjects(current => {
          let next: CanvasProjectSummary[] | undefined;
          current.forEach((project, index) => {
            const fresh = updated.get(project.id);
            if (!fresh || fresh.revision < project.revision) return;
            const status = fresh.agent_status;
            if (status?.status === project.agent_status?.status && status?.session_id === project.agent_status?.session_id) return;
            next ??= current.slice();
            next[index] = { ...project, agent_status: status };
          });
          return next ?? current;
        });
      } catch {
        // Keep the last known status until the next visible refresh.
      } finally {
        refreshing = false;
      }
    }
    const timer = window.setInterval(() => void refreshAgentStatus(), 10000);
    document.addEventListener("visibilitychange", refreshAgentStatus);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshAgentStatus);
    };
  }, [session.key]);

  useEffect(() => {
    if (!agentStarterOpen) return;
    let active = true;
    setAgentModels(emptyAgentModels);
    setAgentModelLoading(true);
    setAgentModelError("");
    void Promise.all([fetchModelConfig(), loadImageGenerationPreferences()])
      .then(([{ config }, result]) => {
        if (!active) return;
        if (result.status === "error") throw result.error;
        const { preferences } = result;
        const models = {
          text: configuredModelNames(config.text_models),
          image: configuredModelNames(config.image_models).filter((model) => model.toLowerCase() !== "auto"),
          video: configuredModelNames(config.video_models),
        };
        if (!models.text.length) setAgentModelError("暂无可用的文本模型");
        setCanvasEfforts(config.canvas_reasoning_efforts);
        setAgentModels(models);
        setAgentConfig((current) => ({
          ...current,
          textModel: resolveConfiguredModel(models.text, current.textModel, preferences.default_text_model, config.default_text_model),
          imageModel: resolveConfiguredModel(models.image, current.imageModel, preferences.default_image_model, config.default_image_model),
          videoModel: resolveConfiguredVideoModel(models.video, current.videoModel || "", preferences.workbench.video_model, preferences.default_video_model, config.default_video_model),
        }));
      })
      .catch((error) => { if (active) setAgentModelError(error instanceof Error ? error.message : "加载文本模型失败"); })
      .finally(() => { if (active) setAgentModelLoading(false); });
    return () => {
      active = false;
    };
  }, [agentStarterOpen, agentModelAttempt, session.key]);

  async function createAndOpen() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await mutateCanvasProjectList({ action: "create", title: `无限画布 ${projects.length + 1}` });
      navigate(canvasProjectPath(response.active_project_id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "创建画布失败");
    } finally {
      setBusy(false);
    }
  }

  async function uploadAgentAssets(input: File[]) {
    if (!input.length || uploadingAssetsRef.current) return;
    const { files, skipped } = prepareCanvasMediaFiles(input);
    if (skipped.length) toast.warning(`已跳过 ${skipped.length} 个不支持的文件`, { description: skipped.slice(0, 3).join("、") });
    if (!files.length) return;
    uploadingAssetsRef.current = true;
    setUploadingAsset(true);
    try {
      for (const file of files) {
        try {
          let payload: CanvasInsertAssetPayload;
          if (file.type.startsWith("image/")) {
            const uploaded = await uploadImage(file);
            payload = { kind: "image", dataUrl: uploaded.url, title: file.name, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType };
          } else {
            const uploaded = await uploadAssetMediaFile(file);
            payload = file.type.startsWith("video/")
              ? { kind: "video", url: uploaded.url, title: file.name, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType, durationMs: uploaded.durationMs }
              : { kind: "audio", url: uploaded.url, title: file.name, storageKey: uploaded.storageKey, bytes: uploaded.bytes, mimeType: uploaded.mimeType, durationMs: uploaded.durationMs };
          }
          addPendingAsset(payload);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "资产上传失败");
        }
      }
    } finally {
      uploadingAssetsRef.current = false;
      setUploadingAsset(false);
    }
  }

  function addPendingAsset(payload: CanvasInsertAssetPayload) {
    setPendingAssets((current) => [...current, createCanvasPendingAgentAsset(payload, canvasAgentStarterLabel(payload.kind, current))]);
  }

  function onAgentUploadChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    void uploadAgentAssets(files);
  }

  async function createWithAgent(value = agentPrompt) {
    const prompt = value.trim() || (pendingAssets.length ? "请查看这些附件" : "");
    if (!prompt || !agentTextModel || busy || uploadingAsset) return;
    setBusy(true);
    try {
      const created = await updateCanvasProject({ action: "create", title: `无限画布 ${projects.length + 1}` });
      const document = created.document;
      await saveCanvasDocument({
        ...document,
        agent_config: agentConfig,
        pending_agent_request: {
          prompt, assets: pendingAssets,
          modelChanges: modelDraft.changes({ text: agentTextModel, image: agentConfig.imageModel, video: agentConfig.videoModel }, ""),
        },
      });
      navigate(canvasProjectPath(created.active_project_id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Agent 创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function exportProject(project: CanvasProjectSummary) {
    if (busy) return;
    setBusy(true);
    try {
      const workspace = await fetchCanvasDocument(project.id);
      const safeTitle = (project.title || "无限画布").replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 80) || "无限画布";
      downloadCanvasProjectArchive(await createCanvasProjectArchive([workspace.document]), safeTitle);
      toast.success("画布已导出");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出画布失败");
    } finally {
      setBusy(false);
    }
  }

  async function duplicateProject(project: CanvasProjectSummary) {
    if (busy) return;
    setBusy(true);
    try {
      const workspace = await fetchCanvasDocument(project.id);
      const title = `${project.title || "未命名画布"} 副本`;
      const list = await mutateCanvasProjectList({ action: "import", document: { ...workspace.document, title } });
      setProjects(list.projects);
      setActiveProjectID(list.active_project_id);
      toast.success("画布副本已创建");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "复制画布失败");
    } finally {
      setBusy(false);
    }
  }

  function toggleProject(projectID: string) {
    setSelectedProjectIDs((current) => {
      const next = new Set(current);
      if (next.has(projectID)) next.delete(projectID);
      else next.add(projectID);
      return next;
    });
  }

  function toggleAllProjects() {
    setSelectedProjectIDs((current) => {
      const next = new Set(current);
      for (const project of visibleProjects) {
        if (allVisibleSelected) next.delete(project.id);
        else next.add(project.id);
      }
      return next;
    });
  }

  async function exportSelectedProjects() {
    const selected = projects.filter((project) => selectedProjectIDs.has(project.id));
    if (!selected.length || busy) return;
    setBusy(true);
    try {
      const documents = await Promise.all(selected.map(async (project) => (await fetchCanvasDocument(project.id)).document));
      downloadCanvasProjectArchive(await createCanvasProjectArchive(documents), `无限画布-${selected.length}个项目`);
      toast.success(`已导出 ${selected.length} 个画布`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出画布失败");
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelectedProjects() {
    const selected = projects.filter((project) => selectedProjectIDs.has(project.id));
    if (!selected.length || busy) return;
    setProjectDialog({ mode: "delete", count: selected.length });
  }

  async function confirmDeleteSelectedProjects() {
    const selected = projects.filter((project) => selectedProjectIDs.has(project.id));
    if (!selected.length || busy) return;
    setBusy(true);
    let deletedCount = 0;
    try {
      for (const project of selected) {
        const list = await mutateCanvasProjectList({ action: "delete", project_id: project.id, revision: project.revision });
        deletedCount += 1;
        setProjects(list.projects);
        setActiveProjectID(list.active_project_id);
        setSelectedProjectIDs((current) => new Set([...current].filter((id) => id !== project.id)));
      }
      setProjectDialog(null);
      setSelectedProjectIDs(new Set());
      toast.success(`已删除 ${selected.length} 个画布`);
    } catch (error) {
      if (deletedCount < selected.length) setProjectDialog({ mode: "delete", count: selected.length - deletedCount });
      toast.error(error instanceof Error ? error.message : "批量删除画布失败");
    } finally {
      setBusy(false);
    }
  }

  async function importProjects(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    let imported = 0;
    try {
      const projectsToImport = await readCanvasProjectArchive(file);
      if (!projectsToImport.length) throw new Error("文件中没有有效的画布项目");
      for (const project of projectsToImport) {
        await mutateCanvasProjectList({ action: "import", document: project });
        imported += 1;
      }
      toast.success(`已导入 ${projectsToImport.length} 个画布`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "导入画布失败";
      toast.error(imported ? `已导入 ${imported} 个画布，其余导入失败：${reason}` : reason);
    } finally {
      // Already imported projects must show up even when a later one failed.
      if (imported) {
        try {
          const list = await fetchCanvasProjectList();
          setProjects(list.projects);
          setActiveProjectID(list.active_project_id);
          setSelectedProjectIDs(new Set());
        } catch {
          toast.error("画布列表刷新失败，请重新加载页面");
        }
      }
      setBusy(false);
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  async function renameProject(project: CanvasProjectSummary) {
    if (busy) return;
    setProjectDialog({ mode: "rename", project });
  }

  async function confirmRenameProject(value?: string) {
    const project = projectDialog?.project;
    const title = value?.trim() || "";
    if (!project || !title || title === project.title || busy) {
      if (project && title === project.title) setProjectDialog(null);
      return;
    }
    setBusy(true);
    try {
      const list = await mutateCanvasProjectList({ action: "rename", project_id: project.id, title, revision: project.revision });
      setProjects(list.projects);
      setActiveProjectID(list.active_project_id);
      setProjectDialog(null);
      toast.success("画布名称已更新");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "重命名画布失败");
    } finally {
      setBusy(false);
    }
  }

  async function deleteProject(project: CanvasProjectSummary) {
    if (busy) return;
    setProjectDialog({ mode: "delete", project });
  }

  async function confirmDeleteProject() {
    const project = projectDialog?.project;
    if (!project || busy) return;
    setBusy(true);
    try {
      const list = await mutateCanvasProjectList({ action: "delete", project_id: project.id, revision: project.revision });
      setProjects(list.projects);
      setActiveProjectID(list.active_project_id);
      setProjectDialog(null);
      toast.success("画布已删除");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除画布失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="无限画布" className="flex h-full min-h-0 flex-col overflow-hidden">
      <ManagementHeader title="无限画布" action={<>
        {!selectedProjectIDs.size && <>
          <Button type="button" variant="outline" aria-label="导入画布" disabled={busy} onClick={() => importInputRef.current?.click()} className="max-sm:size-8 max-sm:p-0">
            <FileUp /><span className="max-sm:sr-only">导入画布</span>
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setAgentModels(emptyAgentModels); setAgentModelError(""); setAgentStarterOpen(true); }}><AgentIcon />Agent</Button>
        </>}
        <Button type="button" aria-label="新建画布" disabled={busy} onClick={() => void createAndOpen()} className="max-[380px]:size-8 max-[380px]:p-0">
          {busy ? <Spinner /> : <Plus />}<span className="max-[380px]:sr-only">新建画布</span>
        </Button>
      </>} />
      <ManagementPanel className="flex-1">
        <ManagementToolbar data-canvas-project-toolbar className="flex min-w-0 shrink-0 flex-wrap items-center gap-2">
          <SearchInput value={query} onValueChange={setQuery} placeholder="搜索画布名称" containerClassName="flex-1 max-w-sm" />
          {!loading && !loadError ? <span className="hidden shrink-0 text-xs tabular-nums text-muted-foreground sm:block" role="status">{`共 ${visibleProjects.length} 个画布`}</span> : null}
          {projects.length ? <Button type="button" variant="ghost" size="sm" disabled={busy || !visibleProjects.length} aria-label={allVisibleSelected ? "取消全选" : "全选当前结果"} onClick={toggleAllProjects}><CheckSquare /><span className="max-sm:sr-only">{allVisibleSelected ? "取消全选" : "全选"}</span></Button> : null}
          {selectedProjectIDs.size > 0 && (
            <div data-canvas-project-actions className="flex flex-wrap items-center gap-2 max-md:order-last max-md:basis-full">
              <span role="status" className="mr-auto text-xs tabular-nums">已选 {selectedProjectIDs.size}</span>
              <Button type="button" variant="outline" aria-label="导出选中" disabled={busy} onClick={() => void exportSelectedProjects()}><Download />导出</Button>
              <Button type="button" variant="outline" aria-label="删除选中" disabled={busy} onClick={() => void deleteSelectedProjects()}><Trash2 />删除</Button>
              <TooltipButton tooltip="取消选择" size="icon" disabled={busy} onClick={() => setSelectedProjectIDs(new Set())}><X /></TooltipButton>
            </div>
          )}
          <LibraryViewSwitch label="画布视图" value={view} onChange={setView} />
        </ManagementToolbar>
        <input ref={importInputRef} type="file" accept="application/zip,.zip" className="hidden" onChange={(event) => void importProjects(event.target.files?.[0])} />
        {!loading && loadError ? (
          <PageError headingLevel={2} icon={FolderOpen} title="画布加载失败" description={loadError}>
            <PageErrorRetry onClick={() => setReloadKey((key) => key + 1)}>重新加载</PageErrorRetry>
          </PageError>
        ) : (
          <LibraryResults>
            {loading ? (
              <ContentLoading label="正在加载画布" className="p-page pr-page-end">
                <LibrarySkeleton gridClassName={canvasProjectGridClassName} view={view} />
              </ContentLoading>
            ) : visibleProjects.length ? (
              <div data-canvas-project-content className="w-full p-page pr-page-end">
                <div data-canvas-project-grid className={view === "grid" ? canvasProjectGridClassName : "grid gap-1"}>
                  {visibleProjects.map((project) => {
                    const title = project.title || "未命名画布";
                    const current = project.id === activeProjectID;
                    const selected = selectedProjectIDs.has(project.id);
                    const agent = project.agent_status;
                    const checkbox = (
                      <Checkbox checked={selected} onCheckedChange={() => toggleProject(project.id)} disabled={busy} aria-label={`选择画布 ${title}`} className="z-10" />
                    );
                    const status = <>
                      {current && <Badge variant="secondary">当前画布</Badge>}
                      {agent && (
                        <Button type="button" variant="ghost" size="xs" className="relative z-10 h-auto p-0" disabled={busy}
                          aria-label={`${title} Agent ${agentStatusLabel[agent.status]}`} onClick={() => navigate(canvasProjectPath(project.id, agent.session_id))}>
                          <Badge variant={agent.status === "error" ? "destructive" : "outline"}><AgentIcon />{agentStatusLabel[agent.status]}</Badge>
                        </Button>
                      )}
                    </>;
                    // A translated button would constrain the full-card hit area to the title on press.
                    const name = (
                      <Button data-item-action variant="ghost" type="button" disabled={busy} onClick={() => navigate(canvasProjectPath(project.id))}
                        className="h-auto min-w-0 max-w-full justify-start p-0 text-left whitespace-normal after:absolute after:inset-0 translate-none!">
                        <span className="min-w-0 text-base leading-6 font-semibold text-balance wrap-anywhere">{title}</span>
                      </Button>
                    );
                    const nodes = <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums"><GraphIcon className="size-4" />{project.node_count} 个节点</span>;
                    const updated = <span className="text-xs text-muted-foreground tabular-nums">{projectDate(project.updated_at || project.created_at)}</span>;
                    const menu = (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={`更多操作：${title}`} className="relative z-10">
                            <DotsThreeIcon className="size-5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40">
                          <DropdownMenuItem onSelect={() => void renameProject(project)}><Pencil />重命名画布</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => void duplicateProject(project)}><Copy />复制画布</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => void exportProject(project)}><Download />导出画布</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => void deleteProject(project)}><Trash2 />删除画布</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    );

                    if (view === "list") return (
                      <Item key={project.id} data-item-surface data-selected={selected} data-current={current} className="relative isolate min-w-0 flex-nowrap gap-4">
                        {checkbox}
                        <div className="grid min-w-0 flex-1 items-center gap-1.5 md:grid-cols-[minmax(0,1fr)_auto] md:gap-4">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            {name}
                            {status}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 md:grid md:grid-cols-[7rem_10rem]">
                            {nodes}
                            {updated}
                          </div>
                        </div>
                        {menu}
                      </Item>
                    );

                    return (
                      <Card key={project.id} data-canvas-project-card data-item-surface data-selected={selected} data-current={current} className="relative isolate min-w-0 gap-3 px-4 pb-2 transition-colors">
                        <div className="flex min-h-5 items-center gap-4">
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{nodes}{status}</div>
                          {checkbox}
                        </div>
                        {name}
                        <div className="mt-auto -mr-2 flex items-center justify-between gap-2">
                          {updated}
                          {menu}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </div>
            ) : query.trim() ? (
              <EmptyState headingLevel={2} media={<LibraryIllustration icon={FolderOpen} />} title="没有找到匹配的画布" description="试试其他名称，或清除搜索查看所有画布。" action={<Button variant="outline" onClick={() => setQuery("")}>清除搜索</Button>} />
            ) : (
              <EmptyState headingLevel={2} media={<LibraryIllustration icon={SquaresFourIcon} />} title="还没有画布" description="新建一个画布开始你的创作。" action={<Button type="button" disabled={busy} onClick={() => void createAndOpen()}><Plus />新建画布</Button>} />
            )}
          </LibraryResults>
        )}
      </ManagementPanel>
      <Dialog open={agentStarterOpen} onOpenChange={(open) => !busy && setAgentStarterOpen(open)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><AgentIcon className="size-5 text-primary" /><span>Agent</span></DialogTitle>
            <DialogDescription>描述创作目标，Agent 将创建画布并直接开始执行。</DialogDescription>
          </DialogHeader>
          {agentModelLoading ? <LoadingState compact label="正在加载文本模型" /> : agentModelError ? (
            <ErrorAlert className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">{agentModelError}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setAgentModelAttempt((n) => n + 1)}>重试</Button>
            </ErrorAlert>
          ) : null}
          <ModelDraftContext value={modelDraft}>
          <PromptInput data-canvas-agent-starter className="@container/agent">
            <ScrollArea className="w-full max-h-[min(220px,40dvh)]" onKeyDownCapture={(event) => {
              if (event.key !== "Enter" || (!event.metaKey && !event.ctrlKey) || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              event.preventDefault();
              void createWithAgent();
            }}>
              <CanvasAgentPromptChipInput
                skills={skills} selectedSkillIDs={agentConfig.activeSkillIds} onSkillsChange={busy ? undefined : changeSkills}
                value={agentPrompt}
                references={[]}
                attachments={pendingAssets.map((asset) => asset.reference)}
                onRemoveAttachments={ids => {
                  const removed = pendingAssets.filter(item => ids.includes(item.reference.id));
                  setPendingAssets(current => current.filter(item => !ids.includes(item.reference.id)));
                  return () => setPendingAssets(current => [...current, ...removed]);
                }}
                onChange={setAgentPrompt}
                onPasteImages={(files) => void uploadAgentAssets(files)}
                onSubmit={(value) => void createWithAgent(value)}
                className="min-h-24 w-full px-2.5 py-2 text-base md:text-sm"
                placeholder="描述创作目标，/ 选择 Skill"
              />
            </ScrollArea>
            {uploadingAsset ? <LoadingState compact className="mt-1 shrink-0" label="附件上传中…" /> : null}
            <PromptInputFooter className="gap-1.5 @max-[24rem]/agent:gap-1">
              <CanvasAgentAssetMenu uploading={uploadingAsset} disabled={busy} onUpload={() => agentUploadInputRef.current?.click()} onOpenAssets={() => setAssetPickerOpen(true)} />
              <CanvasAgentMediaModelPicker disabled={busy || agentModelLoading} models={{
                image: { value: agentConfig.imageModel || "", options: agentModels.image, onChange: (imageModel) => setAgentConfig((current) => ({ ...current, imageModel })) },
                video: { value: agentConfig.videoModel || "", options: agentModels.video, onChange: (videoModel) => setAgentConfig((current) => ({ ...current, videoModel })) },
              }} />
              <CanvasAgentSkillPicker compact onItemsChange={setSkills} selectedIds={agentConfig.activeSkillIds || []} onChange={changeSkills} disabled={busy} />
              <div className="w-44 min-w-0">
                <CanvasAgentReasoningPicker config={agentConfig} canvasEfforts={canvasEfforts} model={agentTextModel} models={agentModels.text.map((value) => ({ value, label: value }))} disabled={busy} onChange={(patch) => setAgentConfig(current => ({ ...current, ...patch }))} onModelChange={(textModel) => setAgentConfig((current) => ({ ...current, textModel }))} />
              </div>
              <TooltipHint content="创建画布并执行"><PromptInputSubmit disabled={(!agentPrompt.trim() && !pendingAssets.length) || !agentTextModel || uploadingAsset || busy} aria-label="创建画布并执行" onClick={() => void createWithAgent()}>{busy ? <Spinner /> : <ArrowUp />}</PromptInputSubmit></TooltipHint>
            </PromptInputFooter>
            <input ref={agentUploadInputRef} hidden type="file" accept="image/*,video/*,audio/*" onChange={onAgentUploadChange} />
          </PromptInput>
          </ModelDraftContext>
        </DialogContent>
      </Dialog>
      <CanvasProjectDialog
        open={Boolean(projectDialog)}
        mode={projectDialog?.mode || "rename"}
        title={projectDialog?.project?.title || (projectDialog?.count ? `选中的 ${projectDialog.count} 个画布` : "")}
        description={projectDialog?.count ? `确定删除选中的 ${projectDialog.count} 个画布吗？此操作不可恢复。` : undefined}
        busy={busy}
        onOpenChange={(open) => !open && !busy && setProjectDialog(null)}
        onConfirm={(value) => void (projectDialog?.count ? confirmDeleteSelectedProjects() : projectDialog?.mode === "rename" ? confirmRenameProject(value) : confirmDeleteProject())}
      />
      <CanvasAssetPicker
        open={assetPickerOpen}
        session={session}
        onInsert={(payload) => {
          addPendingAsset(payload);
          setAssetPickerOpen(false);
        }}
        onClose={() => setAssetPickerOpen(false)}
      />
    </section>
  );
}
