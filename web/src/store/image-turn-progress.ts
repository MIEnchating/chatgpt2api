"use client";

import { AUTH_SESSION_CHANGE_EVENT } from "@/lib/auth-session";
import type { AgentExecution } from "@/lib/agent-executions";
import type { StudioAgentResult } from "@/lib/studio-agent";

export type ImageTurnProgress = {
  agentRun?: AgentExecution<StudioAgentResult>;
  message: string;
  detail?: string;
  startedAt: number;
};

const IMAGE_TURN_PROGRESS_CHANGED_EVENT = "chatgpt2api:image-turn-progress-changed";

const emptyProgress: Record<string, ImageTurnProgress> = Object.freeze({});
const progressByConversation = new Map<string, Record<string, ImageTurnProgress>>();

export function imageTurnProgressKey(conversationId: string, turnId: string) {
  return `${conversationId}:${turnId}`;
}

export function imageTurnStartedAtTimestamp(processingStartedAt: string | undefined, createdAt: string) {
  const timestamp = Date.parse(processingStartedAt || createdAt);
  return Number.isFinite(timestamp) ? timestamp : Date.now();
}

export function getImageTurnProgressSnapshot(conversationId: string | null) {
  return conversationId ? progressByConversation.get(conversationId) ?? emptyProgress : emptyProgress;
}

function dispatchImageTurnProgressChanged() {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new Event(IMAGE_TURN_PROGRESS_CHANGED_EVENT));
}

export function subscribeImageTurnProgress(listener: () => void) {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  window.addEventListener(IMAGE_TURN_PROGRESS_CHANGED_EVENT, listener);
  return () => {
    window.removeEventListener(IMAGE_TURN_PROGRESS_CHANGED_EVENT, listener);
  };
}

export function setImageTurnProgress(
  conversationId: string,
  turnId: string,
  updates: Omit<ImageTurnProgress, "startedAt"> & { startedAt?: number },
) {
  const key = imageTurnProgressKey(conversationId, turnId);
  const current = getImageTurnProgressSnapshot(conversationId);
  progressByConversation.set(conversationId, {
    ...current,
    [key]: {
      ...updates,
      startedAt: updates.startedAt ?? current[key]?.startedAt ?? Date.now(),
    },
  });
  dispatchImageTurnProgressChanged();
}

export function clearImageTurnProgress(conversationId: string, turnId: string) {
  const key = imageTurnProgressKey(conversationId, turnId);
  const current = getImageTurnProgressSnapshot(conversationId);
  if (!current[key]) {
    return;
  }

  const nextProgress = { ...current };
  delete nextProgress[key];
  if (Object.keys(nextProgress).length) progressByConversation.set(conversationId, nextProgress);
  else progressByConversation.delete(conversationId);
  dispatchImageTurnProgressChanged();
}

function clearAllImageTurnProgress() {
  if (!progressByConversation.size) {
    return;
  }

  progressByConversation.clear();
  dispatchImageTurnProgressChanged();
}

if (typeof window !== "undefined") {
  window.addEventListener(AUTH_SESSION_CHANGE_EVENT, clearAllImageTurnProgress);
}
