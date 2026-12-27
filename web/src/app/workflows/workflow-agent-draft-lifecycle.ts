export type WorkflowAgentDraftRun<TResponse> = {
  signal: AbortSignal;
  isCurrent: () => boolean;
  references: readonly { storageKey?: string }[];
  submit: (references: string[], signal: AbortSignal) => Promise<TResponse>;
  commit: (response: TResponse) => void;
};

export async function runCurrentWorkflowAgentDraft<TResponse>(
  run: WorkflowAgentDraftRun<TResponse>,
) {
  const isCurrent = () => !run.signal.aborted && run.isCurrent();
  if (!isCurrent()) return false;
  if (run.references.length > 14) throw new Error("工作流最多支持 14 张参考图");
  const references = run.references.map(({ storageKey }) => {
    const id = storageKey?.startsWith("server:") && storageKey.slice(7);
    if (!id) throw new Error("请重新上传工作流参考图");
    return `/api/files/${encodeURIComponent(id)}/content`;
  });
  const response = await run.submit(references, run.signal);
  if (!isCurrent()) return false;
  run.commit(response);
  return true;
}
