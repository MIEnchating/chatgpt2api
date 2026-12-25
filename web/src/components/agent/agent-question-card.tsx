import { useEffect, useRef, useState } from "react";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { Confirmation } from "@/components/ai-elements/confirmation";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AgentAnswerInput } from "./agent-answer-input";
import type { AgentQuestion } from "@/lib/agent-questions";

type Props = {
  questions: readonly AgentQuestion[];
  reason?: string;
  confirmation?: boolean;
  busy?: boolean;
  submitOnSelect?: boolean;
  submitDisabled?: boolean;
  allowEmpty?: boolean;
  maxLength?: number;
  onAnswer: (answers: string[]) => boolean;
  onCancel?: () => void;
};

export function AgentQuestionCard({ questions, reason, confirmation, busy = false, submitOnSelect, submitDisabled, allowEmpty, maxLength, onAnswer, onCancel }: Props) {
  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState(() => questions.map(() => ({ text: "", skipped: false })));
  const [collapsed, setCollapsed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const submitting = useRef(false);
  useEffect(() => {
    if (!busy) {
      submitting.current = false;
      setSubmitted(false);
    }
  }, [busy]);

  const current = questions[index];
  if (!current) return null;
  const multiple = questions.length > 1;
  const last = index === questions.length - 1;
  const sending = busy || submitted;
  const draft = drafts[index];
  const value = draft.skipped ? "" : draft.text;
  const missing = drafts.findIndex(item => !item.skipped && !item.text.trim());
  const options = new Map<string, { label: string; title?: string; description?: string }>();
  for (const option of current.options ?? []) {
    const label = (typeof option === "string" ? option : option.label).trim();
    if (!label) continue;
    const split = typeof option === "string" && label.match(/^([^：\n]{1,22})：(.{10,})$/u);
    options.set(label, split ? { label, title: split[1], description: split[2] }
      : { label, description: typeof option === "string" ? undefined : option.description });
  }

  function change(text: string, skipped = false) {
    setDrafts(previous => previous.map((item, i) => i === index ? { text, skipped } : item));
  }

  const incomplete = last && missing >= 0 && missing < index;
  const requiresText = !draft.skipped && (multiple || !allowEmpty);
  const disabled = sending || (!incomplete && (last && submitDisabled || requiresText && !value.trim()));
  const nextLabel = incomplete ? `补答第 ${missing + 1} 题` : last ? "发送" : "下一题";

  function toggleSkip() {
    change(draft.text, !draft.skipped);
    if (!draft.skipped && !last) setIndex(index + 1);
  }

  function respond(text: string) {
    if (sending || submitting.current) return;
    if (incomplete) { setIndex(missing); return; }
    if (requiresText && !text.trim()) return;
    if (!last) {
      setIndex(index + 1);
      return;
    }
    if (submitDisabled) return;
    const answers = drafts.map((item, i) => item.skipped ? "已跳过" : (i === index ? text : item.text).trim());
    submitting.current = true;
    try {
      if (onAnswer(answers)) setSubmitted(true);
      else submitting.current = false;
    } catch (error) {
      submitting.current = false;
      throw error;
    }
  }

  if (collapsed) return <Button type="button" variant="outline" size="sm" onClick={() => setCollapsed(false)}>继续回答（第 {index + 1} 题，共 {questions.length} 题）</Button>;
  return <Confirmation className="grid w-full max-h-[min(62cqh,36rem)] min-w-0 gap-x-2 gap-y-3 p-3 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)] [&>[data-slot=item-media]]:self-center" title={confirmation ? "需要确认" : "问题"} confirmation={confirmation} busy={sending} actions={<>
    {multiple ? <div className="flex items-center gap-1">
      <Button type="button" size="icon-xs" variant="ghost" aria-label="上一题" disabled={sending || index === 0} onClick={() => setIndex(index - 1)}><CaretLeftIcon /></Button>
      <span role="status" aria-label={`第 ${index + 1} 题，共 ${questions.length} 题`} className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">{index + 1} / {questions.length}</span>
      <Button type="button" size="icon-xs" variant="ghost" aria-label="下一题" disabled={sending || last} onClick={() => setIndex(index + 1)}><CaretRightIcon /></Button>
    </div> : null}
    {onCancel || multiple ? <Button type="button" size="icon-xs" variant="ghost" aria-label={onCancel ? "关闭问题" : "收起问题"} disabled={sending} onClick={onCancel ?? (() => setCollapsed(true))}><XIcon /></Button> : null}
  </>}>
    <AgentAnswerInput
      key={index}
      prompt={<div className="space-y-1.5 whitespace-pre-wrap wrap-anywhere">
        <p className="text-sm font-medium leading-6" aria-live="polite">{current.question}</p>
        {reason && reason !== current.question && <p className="text-xs leading-5 text-muted-foreground">{reason}</p>}
        {draft.skipped ? <p className="text-xs text-muted-foreground">已跳过，重新作答可更改</p> : null}
      </div>}
      options={[...options.values()]}
      value={value}
      onChange={change}
      onSelect={!multiple && submitOnSelect ? respond : change}
      onSubmitAnswer={respond}
      disabled={sending}
      maxLength={maxLength}
      actions={<>
        {multiple ? <Button type="button" variant="outline" size="sm" className="min-w-16" disabled={sending} onClick={toggleSkip}>{draft.skipped ? "撤销跳过" : "跳过"}</Button> : null}
        <Button type="button" size="sm" className="min-w-16" onClick={() => respond(value)} aria-busy={sending} disabled={disabled}>
          {sending ? <Spinner aria-hidden="true" /> : null}
          {nextLabel}
        </Button>
      </>}
    />
  </Confirmation>;
}
