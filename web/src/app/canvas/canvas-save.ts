import type { CanvasDocument } from "@/services/api/canvas";
import { canvasAgentHistoryChanges, canvasAgentHistoryReceipt } from "./agent/canvas-agent-history";
import { isCanvasAgentSession, parseCanvasAgentSessions } from "./agent/canvas-agent-sessions";
import { mergeCanvasDocuments } from "./canvas-document-merge";

type SubmitCanvasSaveOptions = {
  base: CanvasDocument;
  payload: CanvasDocument;
  remote: CanvasDocument;
  save: (document: CanvasDocument) => Promise<{ document: CanvasDocument }>;
  loadRemote: (projectID: string, sessionIDs: string[]) => Promise<CanvasDocument>;
};

export async function submitCanvasSave({ base, payload, remote, save, loadRemote }: SubmitCanvasSaveOptions) {
  for (let attempt = 0; ; attempt++) {
    const submitted = mergeCanvasDocuments(base, payload, remote);
    const changes = canvasAgentHistoryChanges(submitted, remote);
    let document: CanvasDocument;
    try {
      ({ document } = await save(changes));
    } catch (error) {
      if ((error as { status?: number }).status !== 409 || attempt >= 3) throw error;
      const sessionIDs = (payload.agent_sessions || []).filter(isCanvasAgentSession).map((session) => session.id);
      remote = await loadRemote(payload.id, sessionIDs);
      continue;
    }
    return {
      submitted,
      document: canvasAgentHistoryReceipt(document, { ...submitted, agent_session_updates: changes.agent_session_updates }),
    };
  }
}

export type CanvasSaveFlushOptions = {
  save: () => Promise<boolean>;
  getChangeVersion: () => number;
  getProjectID: () => string;
  maxPasses?: number;
};

export function canvasSaveRequired(persistedVersion: number, changeVersion: number) {
  return persistedVersion !== changeVersion;
}

/** Wait until the save operation has observed the latest edit for one project. */
export async function flushCanvasSaves({ save, getChangeVersion, getProjectID, maxPasses = 8 }: CanvasSaveFlushOptions) {
  const projectID = getProjectID();
  for (let pass = 0; pass < Math.max(1, maxPasses); pass += 1) {
    const version = getChangeVersion();
    if (!(await save())) return false;
    if (getProjectID() !== projectID) return false;
    if (getChangeVersion() === version) return true;
  }
  return false;
}

export function canvasRecoveryCopy(local: CanvasDocument, complete: CanvasDocument): CanvasDocument {
  if (local.id !== complete.id || complete.agent_history_partial) throw new Error("无法读取完整画布，当前修改仍保留在本页");
  const sessions = new Map(parseCanvasAgentSessions(complete.agent_sessions).map(session => [session.id, session]));
  for (const session of parseCanvasAgentSessions(local.agent_sessions)) sessions.set(session.id, session);
  const encoder = new TextEncoder();
  let title = "";
  for (const char of local.title || "未命名画布") {
    if (encoder.encode(title + char + " 副本").length > 200) break;
    title += char;
  }
  for (const id of local.deleted_agent_session_ids || []) sessions.delete(id);
  return {
    ...local,
    title: title + " 副本",
    agent_run: undefined,
    pending_agent_request: undefined,
    agent_sessions: [...sessions.values()],
    agent_history_partial: undefined,
    agent_session_summaries: undefined,
    agent_session_updates: undefined,
    deleted_agent_session_ids: undefined,
  };
}
