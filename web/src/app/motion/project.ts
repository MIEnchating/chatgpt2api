import { motionTimeline } from "../../../../motion/animation.js";
import { questionResponses, type QuestionResponse } from "@/lib/agent-questions";
import type { PlanStep } from "@/components/ai-elements/plan";
import { validMotionBrief, type MotionMedia, type MotionPlan, type MotionBrief, type MotionArtifact, type MotionRevision, type MotionRenderer } from "@/lib/motion";
import type { VideoGenerationTaskRequestInput } from "@/lib/video-request-normalizer";

type Stage = "planning" | "question" | "review" | "rendering" | "complete" | "failed" | "cancelled";
type Video = { seconds?: number; resolution?: string; renderer?: MotionRenderer; kind: "video"; title: string; url: string; storageKey?: string; mimeType: "video/mp4" };
type Turn = { responses?: QuestionResponse[]; action?: boolean; id: string; role: "user" | "assistant"; content: string; video?: Video; images?: TurnAsset[] };
export type ProjectImage = { id: string; name: string; storageKey?: string; kind?: "image" };
export type ProjectMedia = MotionMedia & { name: string; mimeType: string; storageKey: string; previewKey?: string };
export type ProjectAsset = ProjectImage | ProjectMedia;
export type TurnAsset = ProjectAsset & { number: number };

export function projectAssets(project?: Project): ProjectAsset[] {
  return [...(project?.images ?? []), ...(project?.media ?? [])];
}

export function addedAssets(saved: ProjectAsset[], assets: ProjectAsset[]): TurnAsset[] {
  const existing = new Set(saved.map(asset => asset.id));
  const counts = { image: 0, video: 0, audio: 0 };
  return assets.flatMap(asset => {
    const number = ++counts[asset.kind ?? "image"];
    return existing.has(asset.id) ? [] : [{ ...asset, number }];
  });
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
  modelChanges?: import("@/lib/model-changes").ModelChange[];
  images?: ProjectImage[];
  media?: ProjectMedia[];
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

export function projectUserTurn(project: Project | undefined, id: string, content: string, images: TurnAsset[], answers?: string[]): Turn {
  const turn: Turn = { id, role: "user", content };
  if (images.length) turn.images = images;
  const pending = project?.turns.at(-1);
  if (project?.stage === "question" && pending && answers) {
    const questions = project.questions ?? [{ question: pending.content, options: project.choices }];
    turn.responses = questionResponses(questions, answers.map(answer => answer || content));
  }
  return turn;
}

export function projectMessages(project: Project, selection?: { task: string; version: number }) {
  const pending = project.stage === "question" ? project.turns.at(-1) : undefined;
  const records: (Turn & { version?: number; current?: boolean })[] = [];
  const history: Video[] = [];
  const summary = project.brief?.summary ?? project.summary;
  const planIndex = summary && !pending && project.stage !== "planning"
    ? project.turns.findLastIndex(turn => turn.role === "assistant" && !turn.video && turn.content === summary)
    : -1;
  for (const [index, turn] of project.turns.entries()) {
    if (turn === pending || index === planIndex) continue;
    if (turn.action) continue;
    if (turn.role === "assistant" && !turn.video && project.turns[index + 1]?.responses?.length) continue;
    if (!turn.video) {
      records.push(turn);
      continue;
    }
    const current = project.stage === "complete" && !!project.video?.url && turn.id === project.taskId;
    const version = history.length + 1;
    if (!current) history.push(turn.video);
    records.push({ ...turn, version, current, content: current && version === 1 ? "成片已生成。" : `第 ${version} 版成片已生成。` });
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
    motionMedia: project.media?.map((asset): MotionMedia => {
      const { id, durationMs, hasAudio, kind } = asset;
      return kind === "audio" ? { id, durationMs, hasAudio, kind }
        : { id, durationMs, hasAudio, kind, width: asset.width, height: asset.height, previewId: asset.previewId };
    }),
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

// The collapsed card already displays the shot's time range.
export function shotPreviewText(description: string, start: number, end: number) {
  const text = description.trim();
  const range = /^(\d+(?:\.\d+)?)\s*[秒s]?\s*[-–—~～至到]\s*(\d+(?:\.\d+)?)\s*[秒s](?:\s*[。.:：，,]|\s)\s*/iu.exec(text);
  const matches = range && Number(range[1]) === start && Number(range[2]) === end;
  const body = matches ? text.slice(range[0].length) : text;
  return motionPreviewText(body || text, 21);
}

// Prefer sentence and clause boundaries. Decimal points are not sentence breaks.
export function motionPreviewText(value: string, limit: number) {
  const first = value.trim().split(/(?<=[。！？!?])|(?<=\.)\s+|[\r\n]/u, 1)[0];
  const chars = Array.from(first);
  if (chars.length <= limit) return first;
  const prefix = chars.slice(0, limit).join("");
  const end = prefix.search(/[，,；;][^，,；;]*$/u);
  return end >= 6 ? prefix.slice(0, end) : prefix.trimEnd() + "…";
}

export const productionPhases: Record<string, string> = {
  authoring: "正在编写动画工程", checking: "正在浏览器中抽帧",
  reviewing: "正在审阅关键帧", repairing: "正在修正动画工程",
  rendering: "正在浏览器中渲染", muxing: "正在封装 MP4", saving: "正在保存成片",
};

export function projectSteps(project: Project, phase: string): PlanStep[] {
  const stage = project.failedStage ?? project.stage;
  phase = project.failedPhase ?? phase;
  const labels = ["设计分镜", "制作动画", "检查画面", "导出成片"];
  const current = stage === "complete" ? labels.length
    : stage !== "rendering" ? 0
    : ["rendering", "muxing", "saving"].includes(phase) ? 3
    : ["checking", "reviewing", "repairing"].includes(phase) ? 2 : 1;
  return labels.map((title, index) => ({
    id: String(index), title,
    status: index < current ? "completed" : index > current ? "pending" : project.failedStage ? "deferred" : "in_progress",
  }));
}

export type BoardTab = "plan" | "process" | "video";
export type ProductionEvent = {
  phase: string;
  detail: string;
  version?: string;
  shot?: number;
  result?: "抽帧完成" | "检查未通过" | "审片需修改" | "审片通过" | "复检未通过" | "已修改" | "工程需修正";
  note?: string;
};

export function recordProduction(events: ProductionEvent[], phase: string, detail: string,
  info: Omit<ProductionEvent, "phase" | "detail"> = {}) {
  if (!Object.hasOwn(productionPhases, phase)) return events;
  const last = events.at(-1);
  if (last?.phase !== phase || last.version !== info.version) return [...events, { phase, detail, ...info }];
  const next = { ...last, ...info, detail: detail || last.detail };
  if (next.detail === last.detail && next.result === last.result && next.note === last.note && next.shot === last.shot) return events;
  return [...events.slice(0, -1), next];
}

export function projectFlow(project: Project, phase: string, frameCount: number, progress: number, queued: boolean, stopping: boolean, shot?: number, planningText = "", writingStep = 0) {
  const { stage, brief } = project;
  const producing = stage === "rendering";
  const completed = stage === "complete" && !!project.video?.url;
  const hasPlan = !!(brief || project.plan) && stage !== "planning" && stage !== "question";
  const hasFrames = !!brief && frameCount === brief.shots.length * 2 && (completed ||
    (project.failedStage === "rendering" && !!project.artifact) ||
    (producing && ["reviewing", "rendering", "muxing", "saving"].includes(phase)));
  const hasProcess = hasPlan && !!brief && (producing || hasFrames || !!project.artifact ||
    !!project.events?.length || !!project.draftRevisions?.length);
  const hasVideo = hasPlan && (completed || hasFrames || !brief);
  const tab: BoardTab = hasProcess && !completed ? "process" : hasVideo && (completed || producing) ? "video" : "plan";
  const visualPhase = stage === "planning" ? "planning" : producing && phase ? phase : undefined;
  const activePhase = queued || stopping ? undefined : visualPhase;
  const draft = stage === "planning" ? planningPreview(activePhase ? planningText : "") : undefined;
  const rendering = activePhase === "rendering";
  const workingShot = activePhase && ["authoring", "checking", "reviewing", "repairing", "rendering"].includes(activePhase) &&
    brief && shot && Number.isInteger(shot) && shot > 0 && shot <= brief.shots.length ? shot - 1 : undefined;
  const steps = projectSteps(project, phase);
  const current = steps.findIndex(s => s.status === "in_progress" || s.status === "deferred");
  const labels = {
    question: "等待补充", planning: draft?.status ?? "正在规划创意", review: "等待确认计划",
    rendering: productionPhases[phase] || "正在准备制作", complete: "已完成",
    cancelled: "已停止", failed: "执行失败",
  };
  let title = labels[stage];
  if (queued) title = phase === "reviewing" ? "等待审片" : phase === "repairing" ? "等待修正" : "任务排队中";
  if (stopping) title = "正在停止";
  if (current >= 0 && !project.failedStage && !activePhase) steps[current].title = title;
  const progressLabel = stage === "planning"
    ? queued ? "等待开始规划"
      : draft?.writing ? `已整理 ${Math.max(0, draft.shots.length - 1)} 镜 · 正在写第 ${draft.shots.length} 镜`
        : draft?.shots.length ? `已生成 ${draft.shots.length} 镜` : draft?.status ?? "正在规划创意"
    : current < 0 ? "已完成" : `第 ${current + 1}/${steps.length} 步`;
  const status = rendering ? `渲染中 · ${progress}%` : title;
  const targets: (BoardTab | undefined)[] = steps.map((step, i) => {
    if (i === current && stage === "planning") return "plan";
    if (!hasPlan || step.status === "pending") return undefined;
    if (producing && i === current && hasProcess) return "process";
    if (i === 0) return "plan";
    if (i === 1 && hasProcess) return "process";
    if (hasVideo) return "video";
    return hasProcess ? "process" : undefined;
  });
  return { title, status, visualPhase, activePhase, draft, rendering, workingShot, writingStep, hasProcess, hasVideo, hasFrames, hasPlan, tab, steps, current, targets, progressLabel };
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

// Read only display fields from the incomplete director reply. Final validation stays in directorReply.
export function planningPreview(text: string) {
  const shots: { chapter: string; description: string; start?: number }[] = [];
  let title = "", concept = "", summary = "", direction = "", key = "", inShots = false, writing = false;
  // A streamed JSON escape can span updates. Keep the decoded prefix visible.
  const partial = text.slice(0, 64000).replace(/((?:^|[^\\])(?:\\\\)*)\\(?:u[\da-fA-F]{0,3})?$/, "$1");
  for (const token of partial.matchAll(/"(?:[^"\\]|\\.)*(?:"|$)|true|false|null|[{}[\]:]|\d+(?:\.\d+)?/g)) {
    const part = token[0];
    if (part === "[") {
      inShots = key === "shots";
      key = "";
    } else if (part === "]") {
      inShots = false;
    } else if (part === "{") {
      if (inShots && shots.length < 12) {
        shots.push({ chapter: "", description: "" });
        writing = true;
      }
    } else if (part === "}") {
      writing = false;
    } else if (part !== ":") {
      let value: string;
      try {
        const closed = part.length > 1 && /(?:^|[^\\])(?:\\\\)*"$/.test(part);
        value = part.startsWith('"') ? JSON.parse(closed ? part : part + '"') : part;
      } catch {
        break;
      }
      if (!key) {
        key = value;
        continue;
      }
      const shot = shots.at(-1);
      if (writing && shot) {
        if (key === "chapter") shot.chapter = value.trim().slice(0, 48);
        if (key === "description") shot.description = value.trim().slice(0, 600);
        if (key === "start" && Number.isFinite(Number(value))) shot.start = Number(value);
      } else if (key === "title") title = value.slice(0, 60);
      else if (key === "concept") concept = value.slice(0, 160);
      else if (key === "summary") summary = value.slice(0, 1600);
      else if (key === "direction") direction = value.slice(0, 2000);
      key = "";
    }
  }
  const status = writing ? `正在写第 ${shots.length} 镜` : shots.length ? "正在整理分镜"
    : direction ? "正在设计画面风格" : title || concept ? "正在构思影片" : "正在规划创意";
  return { title, concept, summary, direction, shots, writing, status };
}
