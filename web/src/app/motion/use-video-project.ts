import { useCallback, useEffect, useRef, useState } from "react";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import { cancelCreationTask, createVideoGenerationTask, fetchCreationTasks, type CreationTask } from "@/lib/api";
import { waitForCreationTask } from "@/lib/creation-task-events";
import { getCachedAuthSession } from "@/lib/session";
import { mergeImageConversationHistory, fetchImageConversationHistoryItem } from "@/services/api/image-conversations";
import { resolveMediaURL } from "@/services/file-storage";
import { persistCreationTaskOutputs } from "@/services/generation-result-storage";
import { addedImages, reviewHistory, revisionFiles, directorReply, projectRequest, recordProduction, type ProductionEvent, type Project, type ProjectImage, type ProjectSummary } from "./project";
import type { ReasoningEffort } from "@/lib/reasoning-effort";
import { rendererLabels, type MotionRenderer, type MotionPlan, type MotionBrief, type MotionSnapshot } from "@/lib/motion";

export function useVideoProject(id: string, sessionKey: string, onSaved: (project: ProjectSummary) => void) {
  const [project, setProject] = useState<Project>();
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  const [events, setEvents] = useState<ProductionEvent[]>([]);
  const [phase, setPhase] = useState("");
  const [workingShot, setWorkingShot] = useState<number>();
  const [frames, setFrames] = useState<MotionSnapshot[]>([]);
  const [progress, setProgress] = useState(0);
  const [queued, setQueued] = useState(false);
  const [stopping, setStopping] = useState(false);
  const mounted = useRef(false);
  const restoredTask = useRef("");
  const current = useCallback(() => mounted.current && getCachedAuthSession()?.key === sessionKey, [sessionKey]);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    if (id) {
      void fetchImageConversationHistoryItem(id, { workspace: "motion" }).then(({ item }) => {
        if (disposed || !current()) return;
        if (!item || item.id !== id || !Array.isArray(item.turns)) throw new Error("项目不存在或已删除");
        const restored = item as Project;
        restoredTask.current = restored.taskId;
        if (restored.video?.storageKey) {
          const video = restored.video;
          return resolveMediaURL(video.storageKey, video.url).then(url => {
            if (!disposed && current()) setProject({ ...restored, video: { ...video, url } });
          });
        }
        setProject(restored);
      }).catch(error => {
        if (!disposed) setIssue(error.message);
      }).finally(() => { if (!disposed) setLoading(false); });
    }
    return () => { disposed = true; mounted.current = false; };
  }, [current, id]);

  const save = useCallback(async (next: Project) => {
    if (!current()) return;
    setSaving(true);
    const snapshot = { ...next, revision: next.revision + 1, updatedAt: new Date().toISOString() };
    try {
      await mergeImageConversationHistory([snapshot], { workspace: "motion" });
      if (!current()) return;
      setProgress(0);
      setPhase("");
      setWorkingShot(undefined);
      setEvents([]);
      setFrames([]);
      setQueued(false);
      setStopping(false);
      setProject(snapshot);
      onSaved(snapshot);
    } catch (error) {
      if (current()) setIssue(error instanceof Error ? error.message : "保存项目失败");
    } finally {
      if (current()) setSaving(false);
    }
  }, [current, onSaved]);

  const running = project?.stage === "planning" || project?.stage === "rendering";
  useEffect(() => {
    if (!project || !running) return;
    const controller = new AbortController();
    const { signal } = controller;
    const stage = project.stage === "planning" ? "planning" : "rendering";
    let activePhase = "";
    let history: ProductionEvent[] = [];
    function record(phase: string, detail = "") {
      history = recordProduction(history, phase, detail);
      setEvents(history);
    }
    function update(task: CreationTask) {
      if (signal.aborted) return;
      setQueued(task.status === "queued");
      if (stage === "rendering") {
        if (task.status === "queued" || task.status === "success") return;
        activePhase = task.upstream_status || activePhase || (project?.brief ? "" : "rendering");
        setPhase(activePhase);
        setWorkingShot(task.motion_shot);
        const snapshots = task.data?.[0]?.motion_frames ?? [];
        if (task.status !== "running") return;
        setFrames(snapshots);
        const detail = activePhase === "reviewing" && snapshots.length ? `${snapshots.length} 张抽帧`
          : activePhase === "rendering" && typeof task.progress === "number" ? `${task.progress}%` : task.data?.[0]?.motion_activity;
        record(activePhase, detail);
      }
      if (typeof task.progress === "number") setProgress(task.progress);
    }

    async function execute(active: Project) {
      // Resume existing work. A reload can also land between the durable save and dispatch.
      const existing = restoredTask.current === active.taskId
        ? (await fetchCreationTasks([active.taskId], { signal })).items.find(task => task.id === active.taskId)
        : undefined;
      if (!current() || signal.aborted) return;
      const task = existing ?? await createVideoGenerationTask({ ...projectRequest(active), requestOptions: { signal } });
      update(task);
      const result = task.status === "queued" || task.status === "running"
        ? await waitForCreationTask(task.id, { signal, timeoutMs: null, onProgress: update }) : task;
      if (signal.aborted || !current()) return;
      if (result.status === "cancelled") {
        await save({ ...active, stage: "cancelled", failedStage: stage, events: history, failedPhase: activePhase });
        return;
      }
      if (result.status !== "success") {
        await save({
          ...active, stage: "failed", failedStage: stage, events: history,
          failedPhase: result.upstream_status || activePhase, error: result.error || "任务失败，请重试",
          draftRevisions: reviewHistory(active, result.data?.[0]?.motion_revisions),
          draftFiles: result.data?.[0]?.motion_draft ?? active.draftFiles,
        });
        return;
      }
      if (stage === "planning") {
        await save(directorReply(active, result.data?.[0]?.text_response || ""));
        return;
      }
      activePhase = "saving";
      setPhase(activePhase);
      record(activePhase);
      setProgress(100);
      const stored = await persistCreationTaskOutputs(result, {
        expectedSessionKey: sessionKey, signal,
        assetContext: { prompt: active.title, source: "代码动画" },
        onError: () => toast.warning("视频已生成，但未能保存到资产库，请及时下载"),
      });
      const output = stored.data?.[0];
      if (!output?.video_url) throw new Error("未收到可播放的视频");
      const video: Project["video"] = {
        kind: "video", title: active.title, url: output.video_url, mimeType: "video/mp4",
        storageKey: output.storageKey || output.storage_key,
      };
      const artifact = result.data?.[0]?.motion_artifact;
      if (active.brief && !artifact) throw new Error("未收到动画工程，请检查任务结果");
      if (!signal.aborted) await save({
        ...active, stage: "complete", video, events: history, previousFiles: undefined, draftFiles: undefined, draftRevisions: undefined,
        artifact: artifact && { ...artifact, revisions: reviewHistory(active, artifact.revisions) },
        turns: [...active.turns, { id: active.taskId, role: "assistant", content: rendererLabels[active.renderer ?? "hyperframes"] + " 成片已生成。你可以预览、下载，或告诉我想改哪里。", video }],
      });
    }

    void execute(project).catch(error => {
      if (signal.aborted || !current()) return;
      const message = error instanceof SyntaxError ? "模型未返回可用的制作方案，请重试" : error.message;
      void save({ ...project, stage: "failed", failedStage: stage, events: history, failedPhase: activePhase, error: message });
    });
    return () => controller.abort();
  }, [current, project, running, save, sessionKey]);

  async function send(prompt: string, model: string, tokenName: string, reasoningEffort: ReasoningEffort, images: ProjectImage[], renderer: MotionRenderer) {
    if (running || saving || !prompt.trim()) return;
    const now = new Date().toISOString();
    const taskId = nanoid();
    const added = addedImages(project?.images, images);
    await save({
      id: project?.id ?? nanoid(), title: project?.title ?? prompt.slice(0, 36),
      createdAt: project?.createdAt ?? now, updatedAt: now, revision: project?.revision ?? 0,
      model, tokenName, reasoningEffort, renderer, taskId, prompt, images, stage: "planning",
      brief: project?.brief, previousFiles: revisionFiles(project, renderer),
      plan: project?.plan, descriptions: project?.descriptions, summary: project?.summary,
      concept: project?.concept, direction: project?.direction,
      turns: [...(project?.turns ?? []), { role: "user", id: nanoid(), content: prompt, images: added.length ? added : undefined }],
    });
  }

  async function render(plan: MotionPlan | MotionBrief, confirmed: boolean, director?: Pick<Project, "model" | "reasoningEffort" | "tokenName" | "renderer">) {
    if (!project || running || saving) return;
    const renderer = director?.renderer ?? project.renderer ?? "hyperframes";
    await save({
      ...project, ...director, renderer, ...("shots" in plan ? { brief: plan, previousFiles: revisionFiles(project, renderer) } : { plan }),
      artifact: undefined, draftFiles: undefined, draftRevisions: undefined, stage: confirmed ? "rendering" : "review", taskId: nanoid(),
      error: undefined, failedStage: undefined, failedPhase: undefined, events: undefined, video: undefined, choices: undefined,
      turns: [...project.turns, { role: "user", id: nanoid(), content: confirmed ? "确认计划，使用 " + rendererLabels[renderer] + " 制作" : "已调整分镜与参数" }],
    });
  }

  async function stop() {
    if (!project || stopping) return;
    setStopping(true);
    try {
      await cancelCreationTask(project.taskId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "停止任务失败");
      setStopping(false);
    }
  }

  function retry() {
    if (!project?.failedStage) return;
    void save({ ...project, stage: project.failedStage, taskId: nanoid(), failedStage: undefined, failedPhase: undefined, events: undefined, error: undefined });
  }

  return { project, loading, saving, running, issue, events: project?.events ?? events, phase, workingShot, frames, progress, queued, stopping, send, render, stop, retry };
}
