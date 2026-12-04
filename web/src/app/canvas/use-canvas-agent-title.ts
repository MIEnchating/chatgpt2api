import { useEffect, useRef } from "react";
import { getCachedAuthSession } from "@/lib/session";
import { useStableCallback } from "@/lib/use-stable-callback";
import { generateCanvasAgentTitle } from "./agent/canvas-agent-title";
import { canvasAgentAutoTitle } from "./agent/canvas-agent-sessions";
import type { CanvasAssistantSession } from "./agent/canvas-agent-types";

export function useCanvasAgentTitle({ accountKey, canvasID, getSession, onTitle }: {
  accountKey?: string;
  canvasID: string;
  getSession: (id: string) => CanvasAssistantSession | undefined;
  onTitle: (id: string, title: string) => void;
}) {
  const requests = useRef(new Map<string, AbortController>());
  const attempted = useRef(new Set<string>());
  const scope = useRef({ accountKey, canvasID });
  useEffect(() => {
    const active = requests.current;
    scope.current = { accountKey, canvasID };
    attempted.current.clear();
    return () => { for (const request of active.values()) request.abort(); active.clear(); };
  }, [accountKey, canvasID]);
  return useStableCallback((id: string, messageID: string, prompt: string, model: string, relayTokenName: string) => {
    if (!accountKey || !model || !relayTokenName || attempted.current.has(id)) return;
    const session = getSession(id);
    const first = session?.messages.find(message => message.role === "user");
    const defaultTitle = canvasAgentAutoTitle(prompt);
    if (!session || first?.id !== messageID || first.text !== prompt || session.title !== defaultTitle) return;
    attempted.current.add(id);
    const request = new AbortController();
    requests.current.set(id, request);
    const current = () => !request.signal.aborted && scope.current.accountKey === accountKey && scope.current.canvasID === canvasID && getCachedAuthSession()?.key === accountKey;
    void generateCanvasAgentTitle({ prompt, model, relayTokenName, taskID: `canvas-title-${crypto.randomUUID()}`, signal: request.signal, isAccountCurrent: () => getCachedAuthSession()?.key === accountKey }).then(title => {
      if (!title || !current()) return;
      const latest = getSession(id);
      const first = latest?.messages.find(message => message.role === "user");
      if (latest?.title !== defaultTitle || first?.id !== messageID || first.text !== prompt) return;
      onTitle(id, title);
    }).finally(() => { if (requests.current.get(id) === request) requests.current.delete(id); });
  });
}
