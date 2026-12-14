import { motionTimeline } from "../../../../motion/animation.js";
import type { PlanStep } from "@/components/ai-elements/plan";
import { validMotionBrief, type MotionPlan, type MotionBrief, type MotionArtifact, type MotionRevision, type MotionRenderer } from "@/lib/motion";
import type { VideoGenerationTaskRequestInput } from "@/lib/video-request-normalizer";

type Stage = "planning" | "question" | "review" | "rendering" | "complete" | "failed" | "cancelled";
type Video = { kind: "video"; title: string; url: string; storageKey?: string; mimeType: "video/mp4" };
type Turn = { id: string; role: "user" | "assistant"; content: string; video?: Video; images?: TurnImage[] };
export type ProjectImage = { id: string; name: string };
export type TurnImage = ProjectImage & { number: number };

export function addedImages(saved: ProjectImage[] = [], images: ProjectImage[]): TurnImage[] {
  const existing = new Set(saved.map(image => image.id));
  return images.flatMap((image, i) => existing.has(image.id) ? [] : [{ ...image, number: i + 1 }]);
}

export type ProjectSummary = { id: string; title: string; updatedAt: string };
export type Project = ProjectSummary & {
  createdAt: string;
  revision: number;
  model: string;
  renderer?: MotionRenderer;
  reasoningEffort?: import("@/lib/reasoning-effort").ReasoningEffort;
  tokenName: string;
  turns: Turn[];
  images?: ProjectImage[];
  stage: Stage;
  taskId: string;
  prompt: string;
  choices?: string[];
  questions?: { question: string; options: string[] }[];
  brief?: MotionBrief;
  artifact?: MotionArtifact;
  previousFiles?: Record<string, string>;
  draftFiles?: Record<string, string>;
  draftRevisions?: MotionRevision[];
  plan?: MotionPlan;
  descriptions?: string[];
  summary?: string;
  concept?: string;
  direction?: string;
  error?: string;
  events?: ProductionEvent[];
  failedPhase?: string;
  failedStage?: "planning" | "rendering";
  video?: Video;
};

export function directorReply(project: Project, text: string): Project {
  const raw = JSON.parse(text);
  const reply = (content: string): Turn => ({ id: project.taskId, role: "assistant", content });
  if (raw?.questions !== undefined) {
    if (!Array.isArray(raw.questions) || raw.questions.length < 2 || raw.questions.length > 4) throw new Error("导演应一次提出 2 至 4 个问题");
    const questions: NonNullable<Project["questions"]> = raw.questions.map((item: { question?: unknown; options?: unknown }) => {
      if (typeof item?.question !== "string" || !item.question.trim() || item.question.length > 500 ||
        !Array.isArray(item.options) || item.options.length > 4 ||
        !item.options.every(option => typeof option === "string" && option.trim() && option.length <= 120)) {
        throw new Error("导演的问题或选项无效，请重试");
      }
      return { question: item.question.trim(), options: item.options.map((option: string) => option.trim()) };
    });
    const content = questions.map((item, i) => `${i + 1}. ${item.question}`).join("\n");
    return { ...project, stage: "question", questions, choices: undefined, turns: [...project.turns, reply(content)] };
  }
  if (typeof raw?.question === "string" && raw.question.trim()) {
    const question = raw.question.trim();
    if (question.length > 1000) throw new Error("导演的问题过长，请重试");
    const choices = Array.isArray(raw.choices) ? raw.choices.filter((s: unknown) =>
      typeof s === "string" && s.trim() && s.length <= 100).slice(0, 3) : [];
    return { ...project, stage: "question", choices, questions: undefined, turns: [...project.turns, reply(question)] };
  }
  if (!validMotionBrief(raw)) throw new Error("计划的时间、分镜或输出规格无效，请重新规划");
  const { title, concept, summary, direction, seconds, fps, size, resolution, audio, shots } = raw as MotionBrief;
  const brief = { title, concept, summary, direction, seconds, fps, size, resolution, audio,
    shots: shots.map(({ chapter, start, description }) => ({ chapter, start, description })) };
  return {
    ...project, stage: "review", title, brief, plan: undefined, video: undefined,
    choices: undefined, questions: undefined, turns: [...project.turns, reply(summary)],
  };
}

export function projectMessages(project: Project, selection?: { task: string; version: number }) {
  const pending = project.stage === "question" ? project.turns.at(-1) : undefined;
  const records: Turn[] = [];
  const history: Video[] = [];
  const summary = project.brief?.summary ?? project.summary;
  const planIndex = summary && !pending && project.stage !== "planning"
    ? project.turns.findLastIndex(turn => turn.role === "assistant" && !turn.video && turn.content === summary)
    : -1;
  for (const [index, turn] of project.turns.entries()) {
    if (turn === pending || index === planIndex) continue;
    if (!turn.video) {
      records.push(turn);
      continue;
    }
    const current = project.stage === "complete" && project.video?.url && turn.id === project.taskId;
    const version = history.length + 1;
    if (!current) history.push(turn.video);
    records.push({ ...turn, content: current && version === 1 ? "成片已生成。" : `第 ${version} 版成片已生成。` });
  }
  const video = selection?.task === project.taskId && history[selection.version - 1];
  const preview = video ? { version: selection.version, video } : undefined;
  return { pending, records, history, preview };
}

export function reviewHistory(project: Project, revisions?: MotionRevision[]) {
  return [...(project.draftRevisions ?? []), ...(revisions ?? [])];
}

export function revisionFiles(project: Project | undefined, renderer: MotionRenderer) {
  if (!project || (project.renderer ?? "hyperframes") !== renderer) return undefined;
  return project.artifact?.files ?? project.previousFiles;
}

export function projectRequest(project: Project): VideoGenerationTaskRequestInput {
  const request: VideoGenerationTaskRequestInput = {
    renderer: project.renderer ?? "hyperframes", projectId: project.id, imageIds: project.images?.map(image => image.id), clientTaskId: project.taskId, model: project.model,
    relayTokenName: project.tokenName, prompt: project.prompt,
  };
  if (project.stage === "rendering" && project.brief) {
    const production = project.draftFiles
      ? { brief: project.brief, files: project.draftFiles, resume: true }
      : { brief: project.brief, files: project.previousFiles };
    return { ...request, production, reasoningEffort: project.reasoningEffort };
  }
  if (project.stage === "rendering" && project.plan) {
    const { size, seconds, resolution, audio, options } = project.plan;
    return { ...request, size, seconds, resolution, generateAudio: audio, motion: options };
  }
  if (project.stage !== "planning") throw new Error("当前项目没有待执行的任务");
  const dialogue = project.turns.slice(-23, -1).map(({ role, content }) => ({ role, content }));
  if (project.brief) {
    dialogue.push({ role: "assistant", content: JSON.stringify(project.brief) });
  } else if (project.plan) {
    const { options, ...format } = project.plan;
    dialogue.push({ role: "assistant", content: JSON.stringify({ ...format, ...options, concept: project.concept, summary: project.summary, direction: project.direction }) });
  }
  return { ...request, planOnly: true, reasoningEffort: project.reasoningEffort, dialogue };
}

// Only strip a matching ordinal with a clear separator. Preserve times, decimals and product names.
export function shotName(chapter: string, index: number) {
  const name = chapter.trim();
  const prefix = /^(?:第\s*|镜头\s*|分镜\s*)?(\d{1,2})(?:\s*镜(?:头)?)?\s*(?:[|｜、·]|[.．:：\-–—](?!\d))\s*/u.exec(name);
  if (!prefix || Number(prefix[1]) !== index + 1) return name;
  return name.slice(prefix[0].length) || name;
}

export const productionPhases: Record<string, string> = {
  authoring: "正在编写动画工程", checking: "正在运行工程、检查并抽帧",
  reviewing: "正在审阅关键帧", repairing: "正在修正动画工程",
  rendering: "正在渲染成片", saving: "正在保存成片",
};

export function projectSteps(project: Project, phase: string): PlanStep[] {
  const stage = project.failedStage ?? project.stage;
  phase = project.failedPhase ?? phase;
  const labels = ["设计分镜", "制作动画", "检查画面", "导出成片"];
  const current = stage === "complete" ? labels.length
    : stage !== "rendering" ? 0
    : phase === "saving" || phase === "rendering" ? 3
    : ["checking", "reviewing", "repairing"].includes(phase) ? 2 : 1;
  return labels.map((title, index) => ({
    id: String(index), title,
    status: index < current ? "completed" : index > current ? "pending" : project.failedStage ? "deferred" : "in_progress",
  }));
}

export type BoardTab = "plan" | "process" | "video";
export type ProductionEvent = { phase: string; detail: string };

export function recordProduction(events: ProductionEvent[], phase: string, detail: string) {
  if (!Object.hasOwn(productionPhases, phase)) return events;
  const last = events.at(-1);
  if (last?.phase !== phase) return [...events, { phase, detail }];
  if (!detail || last.detail === detail) return events;
  return [...events.slice(0, -1), { phase, detail }];
}

export function projectFlow(project: Project, phase: string, frameCount: number, progress: number, queued: boolean, stopping: boolean, shot?: number) {
  const { stage, brief } = project;
  const producing = stage === "rendering";
  const completed = stage === "complete" && !!project.video?.url;
  const hasPlan = !!(brief || project.plan) && stage !== "planning" && stage !== "question";
  const hasFrames = !!brief && frameCount === brief.shots.length * 2 && (completed ||
    (producing && !queued && ["reviewing", "rendering", "saving"].includes(phase)));
  const hasProcess = hasPlan && !!brief && (producing || project.failedStage === "rendering" || completed);
  const hasVideo = hasPlan && (completed || hasFrames || !brief);
  const tab: BoardTab = hasProcess && !completed ? "process" : hasVideo && (completed || producing) ? "video" : "plan";
  const rendering = producing && phase === "rendering" && !queued && !stopping;
  const workingShot = producing && !queued && !stopping && (phase === "checking" || rendering) &&
    brief && shot && Number.isInteger(shot) && shot > 0 && shot <= brief.shots.length ? shot - 1 : undefined;
  const steps = projectSteps(project, phase);
  const current = steps.findIndex(s => s.status === "in_progress" || s.status === "deferred");
  const labels = {
    question: "等待补充", planning: "正在设计分镜", review: "等待确认计划",
    rendering: productionPhases[phase] || "正在准备制作", complete: "已完成",
    cancelled: "已停止", failed: "执行失败",
  };
  let title = labels[stage];
  if (queued) title = "任务排队中";
  if (stopping) title = "正在停止";
  if (current >= 0 && !project.failedStage) steps[current].title = title;
  const progressLabel = current < 0 ? "已完成" : `第 ${current + 1}/${steps.length} 步`;
  const status = rendering ? `渲染中 · ${progress}%` : title;
  const targets: (BoardTab | undefined)[] = steps.map((step, i) => {
    if (!hasPlan || step.status === "pending") return undefined;
    if (i === 0) return "plan";
    if (i === 1 && hasProcess) return "process";
    if (hasVideo) return "video";
    return hasProcess ? "process" : undefined;
  });
  return { title, status, rendering, workingShot, hasProcess, hasVideo, hasFrames, hasPlan, tab, steps, current, targets, progressLabel };
}

export type ProjectFlow = ReturnType<typeof projectFlow>;

export function storyboardFrames(plan: MotionPlan) {
  const { scenes, bpm } = plan.options;
  const cuts = motionTimeline({ scenes, seconds: plan.seconds, bpm });
  const stills = scenes.map((scene, i) => {
    const position = scene.shape === "signal" && scene.title && i === scenes.length-1 ? 0.9
      : scene.shape.startsWith("voxel") || scene.shape === "silk" ? 0.67
      : ["fieldWave", "fieldVortex", "typeBounce", "typeFocus", "lockup"].includes(scene.shape) ? 0.62 : 0.5;
    return cuts[i] + (cuts[i+1] - cuts[i]) * position;
  });
  return { cuts, stills };
}
