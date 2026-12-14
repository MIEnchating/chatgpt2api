import type { MotionOptions, MotionScene } from "../web/src/lib/motion";

export function drawMotion(canvas: HTMLCanvasElement, film: MotionOptions & { seconds: number; scenes: MotionScene[] }, time: number): void;
export function motionTimeline(film: { seconds: number; bpm: number; scenes: MotionScene[] }): number[];
