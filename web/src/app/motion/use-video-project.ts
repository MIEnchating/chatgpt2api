import { ModelChangeDraft } from "@/lib/model-changes";
import { useStableCallback } from "@/lib/use-stable-callback";
import { useCallback, useEffect, useRef, useState } from "react";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import { cancelCreationTask, createVideoGenerationTask, type CreationTask } from "@/lib/api";
import { waitForCreationTask } from "@/lib/creation-task-events";
import { getCachedAuthSession } from "@/lib/session";
import { mergeImageConversationHistory, fetchImageConversationHistoryItem } from "@/services/api/image-conversations";
import { resolveMediaURL, uploadMediaBlob } from "@/services/file-storage";
import { ensureGeneratedMediaAsset } from "@/services/generation-result-storage";
import { addedAssets, projectAssets, projectMessages, projectUserTurn, reviewHistory, revisionFiles, directorReply, projectRequest, recordProduction, type ProductionEvent, type Project, type ProjectAsset, type ProjectMedia, type ProjectSummary } from "./project";
import type { RenderSample } from "./browser-render";
import type { ReasoningEffort } from "@/lib/reasoning-effort";
import { rendererLabels, type MotionRenderer, type MotionInspection, type MotionPlan, type MotionBrief, type MotionSnapshot } from "@/lib/motion";

const MAX_REPAIRS = 4;

export function useVideoProject(id: string, sessionKey: string, onSaved: (project: ProjectSummary) => void) {
  const [project, setProject] = useState<Project>();
  const [modelDraft] = useState(() => new ModelChangeDraft());
  const modelAnchor = useRef("");
  const [modelChanges, setModelChanges] = useState<Project["modelChanges"]>();
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  const [events, setEvents] = useState<ProductionEvent[]>([]);
  const [planningText, setPlanningText] = useState("");
  const [renderSample, setRenderSample] = useState<RenderSample>();
  const [phase, setPhase] = useState("");
  const [workingShot, setWorkingShot] = useState<number>();
  const [writingStep, setWritingStep] = useState(0);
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
        if (Array.isArray(restored.modelChanges)) setModelChanges(restored.modelChanges);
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

  const save = useStableCallback(async (next: Project) => {
    if (!current()) return;
    setSaving(true);
    const snapshot = { ...next, modelChanges, revision: next.revision + 1, updatedAt: new Date().toISOString() };
    try {
      await mergeImageConversationHistory([snapshot], { workspace: "motion" });
      if (!current()) return;
      setProgress(0);
      setPhase("");
      setPlanningText("");
      setRenderSample(undefined);
      setWorkingShot(undefined);
      setWritingStep(0);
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
  });

  const running = project?.stage === "planning" || project?.stage === "rendering";
  useEffect(() => {
    if (!project || !running) return;
    const controller = new AbortController();
    const { signal } = controller;
    const stage = project.stage === "planning" ? "planning" : "rendering";
    let activePhase = "";
    let position = 0;
    let version: string | undefined;
    let repair: Pick<ProductionEvent, "result" | "note"> = {};
    let repairShot: number | undefined;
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
    function log(phase: string, detail: string, result?: ProductionEvent["result"], note?: string) {
      history = recordProduction(history, phase, detail, { version, result, note, shot: phase === "repairing" ? repairShot : undefined });
      setEvents(history);
    }
    function change(phase: string, detail = "", shot?: number, step = 0, note?: string) {
      guard();
      if (phase === "repairing") {
        if (activePhase !== phase) {
          const result = activePhase === "reviewing" ? "审片需修改" : activePhase === "checking" ? "检查未通过" : "工程需修正";
          if (activePhase === "reviewing") log("reviewing", history.at(-1)?.detail || "", result);
          repair = { result };
          repairShot = undefined;
        }
        if (note) repair.note = note;
        repairShot = shot || repairShot;
        shot = repairShot;
      }
      // Ignore stale task snapshots within a pass. A new inspection starts its own timeline.
      const next = (shot ?? 0) * 4 + step;
      if (phase === activePhase && (phase === "authoring" || phase === "reviewing") && next < position) return;
      position = next;
      setWritingStep(step);
      activePhase = phase;
      setPhase(phase);
      setWorkingShot(shot);
      if (phase === "repairing") log(phase, detail, repair.result, repair.note);
      else if (phase === "reviewing") log(phase, detail, "抽帧完成");
      else log(phase, detail);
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
      if (stage === "planning") {
        const text = data?.text_response;
        if (text) setPlanningText(previous => previous.startsWith(text) ? previous : text);
      } else {
        // A review may enter repair within one model turn. Only the browser can start the next inspection.
        const phase = task.upstream_status;
        if (phase === activePhase || (phase === "repairing" && (activePhase === "reviewing" || activePhase === "authoring"))) {
          // Keep the review sheet until the first complete CHANGE line identifies the issue.
          if (phase === "repairing" && activePhase === "reviewing" && !data?.motion_note && !data?.motion_shot) return;
          change(phase, data?.motion_activity, data?.motion_shot, data?.motion_step, data?.motion_note);
        }
      }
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
      const task = await createVideoGenerationTask({ ...input, requestOptions: {
        signal,
        onDispatch: () => {
          const changes = modelDraft.dispatch({ text: input.model }, modelAnchor.current);
          if (changes.length) setModelChanges(previous => [...previous ?? [], ...changes]);
        },
      } });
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
      const browser = await prepareBrowser(active.brief ?? active.plan!, projectAssets(active), signal);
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
          if (!active.draftFiles) change("authoring");
          let source = (await request(input)).motion_artifact;
          // The last edit still needs fresh browser frames and a read-only verdict.
          for (let pass = 1; pass <= MAX_REPAIRS + 1; pass++) {
            const final = pass > MAX_REPAIRS;
            if (!source?.files) throw new Error("未收到动画工程");
            latest = { ...latest, draftFiles: source.files, draftRevisions: reviewHistory(latest, source.revisions) };
            version = final ? "最终复检" : "第 " + pass + " 版";
            // Keep the current visual until a real pair exists. Fast checks go straight to review.
            const started = Date.now();
            let visible = false;
            let inspection: MotionInspection;
            try {
              const film = await browser.open(source);
              try {
                inspection = await browser.inspect(film, (shot, samples) => {
                  if (!visible && (!samples.length || Date.now() - started < 350)) return;
                  visible = true;
                  change("checking", `已抽取 ${samples.length / 2}/${brief.shots.length} 镜`, shot);
                  setFrames(samples);
                });
              } finally {
                film.close();
              }
            } catch (error) {
              guard();
              setFrames([]);
              inspection = { feedback: (error instanceof Error ? error.message : String(error)).slice(0, 900) };
            }
            const revision = latest.draftRevisions?.at(-1);
            if (revision?.state === "pending") {
              latest = { ...latest, draftRevisions: [...latest.draftRevisions!.slice(0, -1),
                { ...revision, state: "feedback" in inspection ? "failed" : "checked" }] };
            }
            if ("frames" in inspection) {
              if (final) inspection.final = true;
              setFrames(inspection.frames);
              log("checking", `${inspection.frames.length} 张关键帧`, "抽帧完成");
              change("reviewing", "对照分镜计划");
            } else {
              const failedShot = Number(/^第 (\d+) 镜/.exec(inspection.feedback)?.[1]) || undefined;
              log("checking", inspection.feedback, "检查未通过");
              activePhase = "checking";
              if (final) throw new Error(inspection.feedback);
              change("repairing", "定位报错位置", failedShot, 0, inspection.feedback);
            }
            const reviewed = await request({
              ...input, clientTaskId: active.taskId + "-" + pass,
              production: { brief, files: source.files, resume: true, inspection },
            });
            source = reviewed.motion_artifact;
            if (source?.review && "frames" in inspection) {
              log("reviewing", source.review, "审片通过");
              artifact = { ...source, frames: inspection.frames, passes: pass, revisions: latest.draftRevisions };
              break;
            }
            const applied = source?.revisions?.findLast(item => item.state === "pending");
            const reason = applied?.note || (activePhase === "repairing" && repair.note) || source?.revisions?.find(item => item.note)?.note;
            const target = Number(/^第\s*(\d+)\s*镜/.exec(reason ?? "")?.[1]);
            if (activePhase !== "repairing" || (!repairShot && target)) {
              change("repairing", "应用修改", target > 0 && target <= brief.shots.length ? target : undefined, 0, reason);
            }
            log("repairing", applied?.files.join("、") || "工程文件", "已修改", reason);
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
        version ??= "第 " + artifact.passes + " 版";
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
      if (activePhase === "reviewing" && message?.includes("复检未通过")) log("reviewing", message, "复检未通过");
      void interrupt(false, message);
    });
    return () => {
      controller.abort();
      cancel.current = undefined;
    };
  }, [current, modelDraft, project, running, save, sessionKey]);

  async function send(prompt: string, model: string, tokenName: string, reasoningEffort: ReasoningEffort | undefined, assets: ProjectAsset[], renderer: MotionRenderer, answers?: string[]) {
    if (running || saving || !prompt.trim()) return;
    modelAnchor.current = project ? projectMessages(project).records.at(-1)?.id ?? "" : "";
    const now = new Date().toISOString();
    const taskId = nanoid();
    const saved = projectAssets(project);
    const added = addedAssets(saved, assets);
    const media = assets.filter((a): a is ProjectMedia => a.kind === "video" || a.kind === "audio");
    const images = assets.filter(a => a.kind !== "video" && a.kind !== "audio");
    const changed = added.length > 0 || saved.length !== assets.length;
    await save({
      id: project?.id ?? nanoid(), title: project?.title ?? prompt.slice(0, 36),
      createdAt: project?.createdAt ?? now, updatedAt: now, revision: project?.revision ?? 0,
      model, tokenName, reasoningEffort, renderer, taskId, prompt, images, media, stage: "planning",
      brief: project?.brief, previousFiles: changed ? undefined : revisionFiles(project, renderer),
      plan: project?.plan, descriptions: project?.descriptions, summary: project?.summary,
      concept: project?.concept, direction: project?.direction,
      turns: [...(project?.turns ?? []), projectUserTurn(project, nanoid(), prompt, added, answers)],
    });
  }

  async function render(plan: MotionPlan | MotionBrief, confirmed: boolean, director?: Pick<Project, "model" | "reasoningEffort" | "tokenName" | "renderer">) {
    if (!project || running || saving) return;
    if (confirmed) modelAnchor.current = projectMessages(project).records.at(-1)?.id ?? "";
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

  return { project, modelDraft, modelChanges, setModelChanges, loading, saving, running, issue, events: running ? events : project?.events ?? events, planningText, renderSample, phase, workingShot, writingStep, frames, progress, queued, stopping, send, render, stop, retry };
}
