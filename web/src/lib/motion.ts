export type MotionMedia = {
  id: string;
  durationMs: number;
  hasAudio: boolean;
} & (
  | { kind: "video"; width: number; height: number; previewId: string }
  | { kind: "audio" }
);

export type MotionBrief = {
  title: string;
  concept: string;
  summary: string;
  direction: string;
  seconds: number;
  fps: number;
  size: string;
  resolution: string;
  audio: boolean;
  shots: { start: number; chapter: string; description: string }[];
};
export type MotionSnapshot = { time: number; image: string };
export type MotionRenderer = "hyperframes" | "remotion";
export const rendererLabels = { hyperframes: "HyperFrames", remotion: "Remotion" } as const;

export type MotionRevision = {
  note: string;
  files: string[];
  state: "pending" | "checked" | "failed" | "unapplied";
};

export type MotionInspection = { feedback: string } | { frames: MotionSnapshot[]; cuts: string; final?: boolean };

export type MotionSource = {
  revisions?: MotionRevision[];
  renderer: MotionRenderer;
  image_formats?: ("png" | "jpeg" | "webp")[];
  files: Record<string, string>;
  review: string;
};

export type MotionArtifact = MotionSource & {
  index?: string;
  soundtrack?: string;
  frames: MotionSnapshot[];
  passes: number;
};

export function validMotionBrief(b: MotionBrief) {
  const valid = (s: string, n: number) => typeof s === "string" && !!s.trim() && [...s].length <= n;
  return !!b && valid(b.title, 60) && valid(b.concept, 160) && valid(b.summary, 1600) && valid(b.direction, 2000)
    && typeof b.audio === "boolean" && ratios.includes(b.size) && Object.hasOwn(resolutions, b.resolution)
    && [24, 30, 60].includes(b.fps) && Number.isInteger(b.seconds) && b.seconds >= 3
    && b.seconds <= motionDimensions({ size: b.size, resolution: b.resolution, options: { fps: b.fps } }).maxSeconds
    && Array.isArray(b.shots) && b.shots.length > 0 && b.shots.length <= 12
    && b.shots.every((shot, i) => shot && valid(shot.chapter, 48) && valid(shot.description, 600)
      && Number.isFinite(shot.start) && shot.start <= b.seconds - 0.1
      && (i === 0 ? shot.start === 0 : shot.start - b.shots[i - 1].start >= 0.1 - 1e-6));
}

export const shapes = {
  silk: "纤维光雕", signal: "弦振曲线", typeBounce: "逐字回弹", typeEcho: "排印重影", typeFocus: "逐字对焦", fieldWave: "粒子波面", fieldVortex: "粒子旋涡", lockup: "双行题字",
  voxelCloud: "体素漂浮", voxelTunnel: "螺旋通道", voxelWall: "波浪阵列", voxelSphere: "体素球面", voxelText: "体素文字",
  knot: "金属扭结", coil: "螺旋", bloom: "光学花瓣", tunnel: "穿梭", wave: "波浪", orbit: "轨道", fan: "放射", particles: "星尘", grid: "矩阵", ribbon: "丝带", rings: "圆环", type: "动态大字" };
export const frames = { wide: "全景", macro: "特写", poster: "巨字背景", split: "图文分置", center: "居中" };
export const styles = { studio: "深色", neon: "霓虹", paper: "纸白", mono: "黑白" };
export const transitions = { fade: "溶解", slide: "推入", wipe: "擦除", zoom: "缩放", cut: "直接切换" };
export const fonts = { "sans-serif": "无衬线", serif: "衬线", monospace: "等宽" };
export const musicStyles = { foley: "动作音效", pulse: "律动", ambient: "氛围", keys: "琴音" };
export const resolutions: Record<string, number> = { "720p": 720, "1080p": 1080, "2K": 1440, "4K": 2160 };
export const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
export const motionTitleLimit = 24;

export type MotionLayer = {
  path?: number[][];
  ellipse?: number[];
  text?: string;
  font?: keyof typeof fonts;
  bold?: boolean;
  color: string;
  endColor?: string;
  stroke?: number;
  timing?: number[];
  opacity?: number[];
  via?: number[];
  keys?: number[][];
  easing?: "linear" | "smooth" | "in" | "out";
  from: number[];
  to: number[];
};

export type MotionScene = {
  title: string;
  caption: string;
  shape: keyof typeof shapes | "vector" | "voxelArt";
  frame?: keyof typeof frames;
  camera?: number[];
  cues?: number[];
  weave?: number[];
  chapter?: string;
  layers?: MotionLayer[];
  background?: string[];
  ink?: string;
  weight?: number;
  color: string;
  note: number;
};

export type MotionOptions = {
  imprint?: string;
  count: number;
  fps: number;
  style: keyof typeof styles;
  transition: keyof typeof transitions;
  font: keyof typeof fonts;
  music: keyof typeof musicStyles;
  bpm: number;
  volume: number;
  scenes?: MotionScene[];
};


export type MotionPlan = {
  seconds: number;
  size: string;
  audio: boolean;
  resolution: string;
  options: MotionOptions & { scenes: MotionScene[] };
};

export function motionTurnFields(plan?: MotionPlan) {
  return {
    size: plan?.size ?? "",
    videoResolution: plan?.resolution,
    videoSeconds: plan?.seconds,
    videoGenerateAudio: plan?.audio,
    motion: plan?.options,
  };
}

export function motionDimensions(draft: Pick<MotionPlan, "size" | "resolution"> & { options: { fps: number } }) {
  const [x, y] = draft.size.split(":").map(Number);
  const unit = resolutions[draft.resolution] / Math.min(x, y);
  const width = x * unit;
  const height = y * unit;
  const maxSeconds = Math.min(60, Math.floor(1920 * 1080 * 1800 / (width * height * draft.options.fps)));
  return { width, height, maxSeconds };
}

const validColor = (value: unknown) => typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);

function validPair(value: number[], min: number, max: number) {
  return Array.isArray(value) && value.length === 2 && value.every(v => Number.isFinite(v) && v >= min && v <= max);
}

function validMotionPose(p: number[]) {
  return Array.isArray(p) && p.length === 4 && p.every(Number.isFinite)
    && p[0] >= -100 && p[0] <= 200 && p[1] >= -100 && p[1] <= 200 && p[2] >= 0 && p[2] <= 400 && Math.abs(p[3]) <= 1440;
}

function validLayer(layer: MotionLayer) {
  if (!layer || !validColor(layer.color) || (layer.endColor !== undefined && !validColor(layer.endColor))) return false;
  if (layer.stroke !== undefined && (!Number.isFinite(layer.stroke) || layer.stroke < 0 || layer.stroke > 20)) return false;
  if (layer.timing !== undefined && (!validPair(layer.timing, 0, 1) || layer.timing[0] >= layer.timing[1])) return false;
  if (layer.opacity !== undefined && !validPair(layer.opacity, 0, 1)) return false;
  if (layer.via !== undefined && !validPair(layer.via, -100, 200)) return false;
  if (layer.easing !== undefined && !["linear", "smooth", "in", "out"].includes(layer.easing)) return false;
  if (layer.font !== undefined && (typeof layer.font !== "string" || !Object.hasOwn(fonts, layer.font))) return false;
  if (layer.bold !== undefined && typeof layer.bold !== "boolean") return false;
  if (!validMotionPose(layer.from) || !validMotionPose(layer.to)) return false;
  if (layer.keys !== undefined && (layer.via !== undefined || !Array.isArray(layer.keys) || !layer.keys.length || layer.keys.length > 8
    || !layer.keys.every((key, i, keys) => Array.isArray(key) && Number.isFinite(key[0]) && key[0] > (i ? keys[i-1][0] : 0)
      && key[0] < 1 && validMotionPose(key.slice(1))))) return false;
  if (layer.text !== undefined) return layer.path === undefined && layer.ellipse === undefined &&
    typeof layer.text === "string" && !!layer.text.trim() && [...layer.text].length <= 48;
  if (layer.ellipse !== undefined) return layer.path === undefined && validPair(layer.ellipse, 0, 200) && layer.ellipse.every(v => v > 0);
  return Array.isArray(layer.path) && layer.path.length >= 2 && layer.path.length <= 40
    && layer.path.every((point, index) => Array.isArray(point) && (point.length === 2 || (index > 0 && point.length === 6))
      && point.every(v => Number.isFinite(v) && Math.abs(v) <= 200));
}

export function usesMotionCamera(shape: MotionScene["shape"]) {
  return shape.startsWith("voxel") || shape === "fieldWave" || shape === "fieldVortex" || shape === "silk" || shape === "bloom";
}

export function usesMotionCues(shape: MotionScene["shape"]) {
  return shape === "signal" || usesMotionCamera(shape);
}

export function validMotionScene(scene: MotionScene) {
  return scene && typeof scene.title === "string" && [...scene.title].length <= motionTitleLimit
    && typeof scene.caption === "string" && [...scene.caption].length <= 28
    && typeof scene.shape === "string"
    && (!["type", "voxelText", "typeBounce", "typeEcho", "typeFocus", "lockup"].includes(scene.shape) || !!scene.title.trim())
    && (scene.cues === undefined || (usesMotionCues(scene.shape) && Array.isArray(scene.cues)
      && scene.cues.length >= 1 && scene.cues.length <= 8
      && scene.cues.every((v, i, cues) => Number.isFinite(v) && v >= 0 && v < 1 && (!i || v > cues[i-1]))))
    && (scene.weave === undefined || (scene.shape === "silk" && Array.isArray(scene.weave) && scene.weave.length === 3
      && scene.weave.every(Number.isInteger) && scene.weave[0] >= 1 && scene.weave[0] <= 12
      && Math.abs(scene.weave[1]) <= 6 && scene.weave[2] >= 0 && scene.weave[2] <= 100))
    && (scene.camera === undefined || (usesMotionCamera(scene.shape) && Array.isArray(scene.camera)
      && scene.camera.length === 3 && scene.camera.every(Number.isFinite) && Math.abs(scene.camera[0]) <= 90
      && Math.abs(scene.camera[1]) <= 75 && scene.camera[2] >= 0.4 && scene.camera[2] <= 2))
    && (scene.chapter === undefined || (typeof scene.chapter === "string" && [...scene.chapter].length <= 32))
    && (scene.frame === undefined || Object.hasOwn(frames, scene.frame))
    && (scene.weight === undefined || (Number.isInteger(scene.weight) && scene.weight >= 1 && scene.weight <= 8))
    && (scene.background === undefined || (Array.isArray(scene.background) && scene.background.length <= 2 && scene.background.every(validColor)))
    && (scene.ink === undefined || validColor(scene.ink))
    && (scene.layers === undefined || (Array.isArray(scene.layers) && scene.layers.length <= 32 && scene.layers.every(validLayer)))
    && (scene.shape === "vector" || scene.shape === "voxelArt" ? !!scene.layers?.length : Object.hasOwn(shapes, scene.shape)) && validColor(scene.color)
    && Number.isInteger(scene.note) && scene.note >= 0 && scene.note <= 11;
}

export function parseMotionPlan(text: string): MotionPlan {
  const raw = JSON.parse(text);
  const options = normalizeMotionOptions({ ...raw, count: raw?.scenes?.length });
  if (!options?.scenes || !ratios.includes(raw.size) || typeof raw.resolution !== "string"
    || !Object.hasOwn(resolutions, raw.resolution) || typeof raw.audio !== "boolean"
    || !Number.isInteger(raw.seconds) || raw.seconds < Math.max(3, options.count)) {
    throw new Error("模型返回的动效方案不完整，请重新生成");
  }
  const plan: MotionPlan = {
    seconds: raw.seconds, size: raw.size, resolution: raw.resolution, audio: raw.audio,
    options: { ...options, scenes: options.scenes },
  };
  if (plan.seconds > motionDimensions(plan).maxSeconds) throw new Error("动效方案超出渲染上限，请缩短时长或降低画质");
  return plan;
}

export function normalizeMotionOptions(value: unknown): MotionOptions | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (raw.imprint !== undefined && (typeof raw.imprint !== "string" || [...raw.imprint].length > 24)) return undefined;
  if (!Number.isInteger(raw.count) || !Number.isInteger(raw.fps) || !Number.isInteger(raw.bpm) || !Number.isInteger(raw.volume)
    || !Object.hasOwn(styles, String(raw.style)) || !Object.hasOwn(transitions, String(raw.transition))
    || !Object.hasOwn(fonts, String(raw.font)) || !Object.hasOwn(musicStyles, String(raw.music))) return undefined;
  const count = Number(raw.count);
  const fps = Number(raw.fps);
  const bpm = Number(raw.bpm);
  const volume = Number(raw.volume);
  if (count < 1 || count > 12 || ![24, 30, 60].includes(fps) || bpm < 60 || bpm > 180 || volume < 0 || volume > 100) return undefined;
  let scenes: MotionScene[] | undefined;
  if (raw.scenes !== undefined) {
    if (!Array.isArray(raw.scenes) || raw.scenes.length !== count || !raw.scenes.every(validMotionScene)) return undefined;
    scenes = raw.scenes as MotionScene[];
  }
  return { count, fps, bpm, volume, ...(raw.imprint ? { imprint: raw.imprint } : {}), style: raw.style as MotionOptions["style"], transition: raw.transition as MotionOptions["transition"], font: raw.font as MotionOptions["font"], music: raw.music as MotionOptions["music"], scenes };
}

export function normalizeMotionTurnFields(value: { videoRenderer?: unknown; motion?: unknown }) {
  if (value.videoRenderer !== "hyperframes") return {};
  return {
    videoRenderer: "hyperframes" as const,
    motion: normalizeMotionOptions(value.motion),
  };
}
