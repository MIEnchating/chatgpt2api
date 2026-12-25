import { useCallback, useEffect, useRef, useState } from "react";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import { cancelCreationTask, createVideoGenerationTask, type CreationTask } from "@/lib/api";
import { waitForCreationTask } from "@/lib/creation-task-events";
import { getCachedAuthSession } from "@/lib/session";
import { mergeImageConversationHistory, fetchImageConversationHistoryItem } from "@/services/api/image-conversations";
import { resolveMediaURL, uploadMediaBlob } from "@/services/file-storage";
import { ensureGeneratedMediaAsset } from "@/services/generation-result-storage";
import { addedImages, projectUserTurn, reviewHistory, revisionFiles, directorReply, projectRequest, recordProduction, type ProductionEvent, type Project, type ProjectImage, type ProjectSummary } from "./project";
import type { RenderSample } from "./browser-render";
import type { ReasoningEffort } from "@/lib/reasoning-effort";
import { rendererLabels, type MotionRenderer, type MotionInspection, type MotionPlan, type MotionBrief, type MotionSnapshot } from "@/lib/motion";

const MAX_REPAIRS = 4;

export function useVideoProject(id: string, sessionKey: string, onSaved: (project: ProjectSummary) => void) {
  const [project, setProject] = useState<Project>();
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  const [events, setEvents] = useState<ProductionEvent[]>([]);
  const [planningText, setPlanningText] = useState("");
  const [renderSample, setRenderSample] = useState<RenderSample>();
  const [phase, setPhase] = useState("");
  const [workingShot, setWorkingShot] = useState<number>();
  const [frames, setFrames] = useState<MotionSnapshot[]>([]);
  const [progress, setProgress] = useState(0);
  const [queued, setQueued] = useState(false);
  const [stopping, setStopping] = useState(false);
  const cancel = useRef<(() => Promise<void>) | undefined>(undefined);
  const mounted = useRef(false);
  const current = useCallback(() => mounted.current && getCachedAuthSession()?.key === sessionKey, [sessionKey]);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    if (id) {
      void fetchImageConversationHistoryItem(id, { workspace: "motion" }).then(({ item }) => {
        if (disposed || !current()) return;
        if (!item || item.id !== id || !Array.isArray(item.turns)) throw new Error("项目不存在或已删除");
        const restored = item as Project;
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
      setPlanningText("");
      setRenderSample(undefined);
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
    let latest = project;
    let pending = "";
    let queueHint: number | undefined;
    signal.addEventListener("abort", () => {
      if (queueHint !== undefined) window.clearTimeout(queueHint);
    }, { once: true });
    function guard() {
      signal.throwIfAborted();
      if (!current()) throw new DOMException("会话已变更", "AbortError");
    }
    function change(phase: string, detail = "", shot?: number) {
      guard();
      activePhase = phase;
      setPhase(phase);
      setWorkingShot(shot);
      history = recordProduction(history, phase, detail);
      setEvents(history);
    }
    function update(task: CreationTask) {
      guard();
      // A brief queue acknowledgement should not interrupt the current preview.
      if (task.status === "queued") {
        queueHint ??= window.setTimeout(() => setQueued(true), 400);
        return;
      }
      if (queueHint !== undefined) {
        window.clearTimeout(queueHint);
        queueHint = undefined;
        setQueued(false);
      }
      if (task.status !== "running") return;
      const data = task.data?.[0];
      if (stage === "planning") setPlanningText(data?.text_response ?? "");
      else if (task.upstream_status) change(task.upstream_status, data?.motion_activity, data?.motion_shot);
    }
    const interrupt = (cancelled: boolean, error?: string) => save({
      ...latest, stage: cancelled ? "cancelled" : "failed", failedStage: stage,
      events: history, failedPhase: activePhase, error,
    });
    cancel.current = async () => {
      controller.abort();
      if (pending) {
        try {
          await cancelCreationTask(pending);
        } catch {
          toast.warning("已停止浏览器制作，未能确认模型任务是否停止");
        }
      }
      await interrupt(true);
    };

    async function request(input: ReturnType<typeof projectRequest>) {
      guard();
      pending = input.clientTaskId;
      // Submission is idempotent per owner and clientTaskId, including after a reload.
      const task = await createVideoGenerationTask({ ...input, requestOptions: { signal } });
      update(task);
      const result = task.status === "queued" || task.status === "running"
        ? await waitForCreationTask(task.id, { signal, timeoutMs: null, onProgress: update }) : task;
      guard();
      pending = "";
      const item = result.data?.[0];
      if (result.status !== "success") {
        if (item?.motion_draft) latest = { ...latest, draftFiles: item.motion_draft, draftRevisions: reviewHistory(latest, item.motion_revisions) };
        if (result.status === "cancelled") {
          controller.abort();
          await interrupt(true);
          signal.throwIfAborted();
        }
        throw new Error(result.error || "任务失败，请重试");
      }
      if (!item) throw new Error("没有收到任务结果");
      return item;
    }

    async function execute(active: Project) {
      const input = projectRequest(active);
      if (stage === "planning") {
        const result = await request(input);
        await save(directorReply(active, result.text_response || ""));
        return;
      }
      const { prepareBrowser } = await import("./browser-render");
      guard();
      const browser = await prepareBrowser(active.brief ?? active.plan!, active.images ?? [], signal);
      guard();
      function progress(value: number, shot?: number, sample?: RenderSample, muxing = false) {
        guard();
        setProgress(value);
        setRenderSample(sample);
        if (muxing) change("muxing");
        else change("rendering", value + "%", shot);
      }
      let blob: Blob;
      if (active.brief) {
        const brief = active.brief;
        let artifact = active.artifact;
        if (!artifact) {
          change(active.draftFiles ? "checking" : "authoring");
          let source = (await request(input)).motion_artifact;
          // The last edit still needs fresh browser frames and a read-only verdict.
          for (let pass = 1; pass <= MAX_REPAIRS + 1; pass++) {
            const final = pass > MAX_REPAIRS;
            if (!source?.files) throw new Error("未收到动画工程");
            latest = { ...latest, draftFiles: source.files, draftRevisions: reviewHistory(latest, source.revisions) };
            change("checking", final ? "最终复检" : "第 " + pass + " 版");
            setFrames([]);
            let inspection: MotionInspection;
            try {
              const film = await browser.open(source);
              try {
                inspection = await browser.inspect(film, (shot, samples) => {
                  change("checking", "", shot);
                  setFrames(samples);
                });
              } finally {
                film.close();
              }
            } catch (error) {
              guard();
              setFrames([]);
              inspection = { feedback: String(error).slice(0, 900) };
            }
            const revision = latest.draftRevisions?.at(-1);
            if (revision?.state === "pending") {
              latest = { ...latest, draftRevisions: [...latest.draftRevisions!.slice(0, -1),
                { ...revision, state: "feedback" in inspection ? "failed" : "checked" }] };
            }
            if ("frames" in inspection) {
              if (final) inspection.final = true;
              setFrames(inspection.frames);
              change("reviewing", final ? "最终复检" : inspection.frames.length + " 张抽帧");
            } else {
              if (final) throw new Error(inspection.feedback);
              change("repairing");
            }
            const reviewed = await request({
              ...input, clientTaskId: active.taskId + "-" + pass,
              production: { brief, files: source.files, resume: true, inspection },
            });
            source = reviewed.motion_artifact;
            if (source?.review && "frames" in inspection) {
              artifact = { ...source, frames: inspection.frames, passes: pass, revisions: latest.draftRevisions };
              break;
            }
          }
          if (!artifact) {
            latest = { ...latest, draftFiles: source?.files ?? latest.draftFiles, draftRevisions: reviewHistory(latest, source?.revisions) };
            throw new Error("未收到最终审片结论，草稿已保存");
          }
          // Persist approval before encoding so reopening never repeats a paid review.
          latest = { ...latest, artifact, draftFiles: undefined, draftRevisions: undefined, previousFiles: undefined, revision: latest.revision + 1 };
          await mergeImageConversationHistory([latest], { workspace: "motion" });
        }
        guard();
        setFrames(artifact.frames);
        progress(0);
        const film = await browser.open(artifact);
        try {
          blob = await browser.encode(film, progress);
        } finally {
          film.close();
        }
      } else {
        const plan = (await request(input)).motion_plan;
        if (!plan) throw new Error("未收到已校验的分镜");
        progress(0);
        blob = await browser.encodePlan(plan, progress);
      }
      change("saving", (blob.size / 1048576).toFixed(1) + " MB");
      setProgress(100);
      const uploaded = await uploadMediaBlob(blob, "motion-" + active.taskId + ".mp4", signal);
      guard();
      if (!uploaded.storageKey || !uploaded.url || uploaded.url.startsWith("blob:")) throw new Error("上传成片失败，请重新导出");
      const video: Project["video"] = {
        kind: "video", title: active.title, url: uploaded.url, mimeType: "video/mp4", storageKey: uploaded.storageKey,
        renderer: active.renderer, seconds: (active.brief ?? active.plan!).seconds, resolution: (active.brief ?? active.plan!).resolution,
      };
      try {
        await ensureGeneratedMediaAsset({
          id: active.taskId, status: "success", mode: "video", model: active.model,
          created_at: active.createdAt, updated_at: new Date().toISOString(),
        }, {
          type: "video", video_url: uploaded.url, mime_type: video.mimeType, storageKey: video.storageKey,
          bytes: uploaded.bytes, width: uploaded.width, height: uploaded.height, duration_ms: uploaded.durationMs,
        }, 0, {
          expectedSessionKey: sessionKey, signal, assetContext: { prompt: active.title, source: "代码动画" },
        });
      } catch {
        guard();
        toast.warning("成片已保存到项目，但未能加入资产库");
      }
      guard();
      await save({
        ...latest, stage: "complete", video, events: history,
        turns: [...active.turns, { id: active.taskId, role: "assistant", content: rendererLabels[active.renderer ?? "hyperframes"] + " 成片已生成。你可以预览、下载，或告诉我想改哪里。", video }],
      });
    }

    void execute(project).catch(error => {
      if (signal.aborted || !current()) return;
      const message = error instanceof SyntaxError ? "模型未返回可用的制作方案，请重试" : error.message;
      void interrupt(false, message);
    });
    return () => {
      controller.abort();
      cancel.current = undefined;
    };
  }, [current, project, running, save, sessionKey]);

  async function send(prompt: string, model: string, tokenName: string, reasoningEffort: ReasoningEffort, images: ProjectImage[], renderer: MotionRenderer, answers?: string[]) {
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
      turns: [...(project?.turns ?? []), projectUserTurn(project, nanoid(), prompt, added, answers)],
    });
  }

  async function render(plan: MotionPlan | MotionBrief, confirmed: boolean, director?: Pick<Project, "model" | "reasoningEffort" | "tokenName" | "renderer">) {
    if (!project || running || saving) return;
    const renderer = director?.renderer ?? project.renderer ?? "hyperframes";
    await save({
      ...project, ...director, renderer, ...("shots" in plan ? { brief: plan, previousFiles: revisionFiles(project, renderer) } : { plan }),
      artifact: undefined, draftFiles: undefined, draftRevisions: undefined, stage: confirmed ? "rendering" : "review", taskId: nanoid(),
      error: undefined, failedStage: undefined, failedPhase: undefined, events: undefined, video: undefined, choices: undefined,
      turns: [...project.turns, { role: "user", action: true, id: nanoid(), content: confirmed ? "确认计划，使用 " + rendererLabels[renderer] + " 制作" : "已调整分镜与参数" }],
    });
  }

  async function stop() {
    if (!project || stopping) return;
    setStopping(true);
    await cancel.current?.();
  }

  function retry() {
    if (!project?.failedStage) return;
    void save({ ...project, stage: project.failedStage, taskId: nanoid(), failedStage: undefined, failedPhase: undefined, events: undefined, error: undefined });
  }

  return { project, loading, saving, running, issue, events: project?.events ?? events, planningText, renderSample, phase, workingShot, frames, progress, queued, stopping, send, render, stop, retry };
}
