import { AgentQuestionCard } from "@/components/agent/agent-question-card";
import { Confirmation } from "@/components/ai-elements/confirmation";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CanvasCodexAnswer, CanvasCodexApproval } from "./canvas-codex-agent";

type PendingApproval = CanvasCodexApproval & { sequence: number; resolve: (answer: CanvasCodexAnswer) => void };
export function useCanvasCodexApproval() {
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const sequence = useRef(0);
  const pendingRef = useRef<PendingApproval | null>(null);
  function settle(request: CanvasCodexApproval, answer: CanvasCodexAnswer) {
    const current = pendingRef.current;
    if (!current || current !== request) return false;
    pendingRef.current = null;
    setPending(null);
    current.resolve(answer);
    return true;
  }
  useEffect(() => () => { pendingRef.current?.resolve({ accepted: false }); pendingRef.current = null; }, []);
  function ask(approval: CanvasCodexApproval, signal: AbortSignal): Promise<CanvasCodexAnswer> {
    if (signal.aborted || approval.questions?.length === 0) return Promise.resolve({ accepted: false });
    pendingRef.current?.resolve({ accepted: false });
    return new Promise((resolve) => {
      const cancel = () => { if (pendingRef.current === request) { pendingRef.current = null; setPending(null); } request.resolve({ accepted: false }); };
      const request: PendingApproval = { ...approval, sequence: ++sequence.current, resolve: (answer) => { signal.removeEventListener("abort", cancel); resolve(answer); } };
      pendingRef.current = request; setPending(request);
      signal.addEventListener("abort", cancel, { once: true });
    });
  }
  const questions = pending?.questions;
  const questionCard = pending && !pending.generationNodeIDs && questions?.length ? (
    <AgentQuestionCard
      key={pending.sequence}
      questions={questions}
      reason={pending.description}
      submitOnSelect
      onCancel={() => settle(pending, { accepted: false })}
      onAnswer={values => settle(pending, {
        accepted: true,
        answers: Object.fromEntries(questions.map(({ id }, index) => [id, values[index]])),
      })}
    />
  ) : null;
  const dialog = pending && !pending.generationNodeIDs && !questions ? (
    <Dialog open onOpenChange={(open) => !open && settle(pending, { accepted: false })}>
      <DialogContent className="max-h-[85dvh] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Codex 请求确认</DialogTitle>
          <DialogDescription>确认当前请求后，Codex 才会继续操作。请先核对下方操作详情。</DialogDescription>
        </DialogHeader>
        <ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="py-1">
          <Confirmation
            confirmation
            title={pending.title || "确认当前操作"}
            actions={<>
              <Button type="button" size="sm" variant="outline" onClick={() => settle(pending, { accepted: false })}>拒绝</Button>
              <Button type="button" size="sm" onClick={() => settle(pending, { accepted: true, answers: {} })}>确认</Button>
            </>}
          >
            <div className="w-full min-w-0 space-y-3">
              {pending.description ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{pending.description}</p> : null}
              <ScrollArea className="max-h-80">
                <CodeBlock><CodeBlockContent wrap>{pending.details}</CodeBlockContent></CodeBlock>
              </ScrollArea>
            </div>
          </Confirmation>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  ) : null;
  return { ask, dialog, questionCard, generationReview: pending?.generationNodeIDs ? pending : null, answerGeneration: settle };
}
