import { useId, type ReactNode } from "react";
import { Questionnaire, QuestionnaireItem, QuestionnaireChoices, QuestionnaireChoice, QuestionnaireChoiceDescription } from "@/components/ui/questionnaire";
import { PromptInput, PromptInputFooter } from "@/components/ai-elements/prompt-input";
import { InputGroupTextarea } from "@/components/ui/input-group";

export function CanvasAgentAnswerInput({ options, value, onChange, onSelect, onSubmitAnswer, maxLength, onInteract, actions, disabled = false, label = "你的回答" }: {
  options: readonly { label: string; description?: string }[];
  value: string;
  onChange: (value: string) => void;
  onSelect: (value: string) => void;
  onSubmitAnswer?: (value: string) => void;
  maxLength?: number;
  onInteract?: () => void;
  actions?: ReactNode;
  disabled?: boolean;
  label?: string;
}) {
  const id = useId();
  function choose(answer: string, respond = onSelect) { if (!disabled && answer.trim()) { onInteract?.(); respond(answer.trim()); } }
  return <Questionnaire data-agent-answer-input shortcuts="numbers" items={[{ name: id, choices: options.map(option => ({ value: option.label, disabled })) }]} onSubmit={(event) => { event.preventDefault(); if (value.trim() && !disabled) choose(value, onSubmitAnswer); }}>
    {/* Disabled questionnaire items become inactive and hidden; disable their controls instead. */}
    <QuestionnaireItem name={id} aria-disabled={disabled}>
      {options.length ? <QuestionnaireChoices aria-label="回答选项">
        {options.map(option => <QuestionnaireChoice key={option.label} value={option.label} checked={value === option.label} disabled={disabled} onClick={event => {
          // A label forwards a second click to its input; submit only that activation.
          if ((event.target as HTMLElement).tagName === "INPUT") choose(option.label);
        }} onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== "Enter") return;
          event.preventDefault();
          choose(option.label);
        }}>
          <span className="break-words">{option.label}</span>
          {option.description ? <QuestionnaireChoiceDescription className="break-words">{option.description}</QuestionnaireChoiceDescription> : null}
        </QuestionnaireChoice>)}
      </QuestionnaireChoices> : null}
      <PromptInput onClick={(event) => {
        if (event.defaultPrevented || disabled || (event.target as HTMLElement).closest("button, textarea")) return;
        event.currentTarget.querySelector("textarea")?.focus();
      }}>
        <InputGroupTextarea rows={1} maxLength={maxLength} aria-label={label} placeholder={options.length ? "或自行撰写回复" : "输入你的回答…"} disabled={disabled} value={value} onCompositionStart={onInteract} onChange={(event) => { onInteract?.(); onChange(event.target.value); }} onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== "Enter" || event.shiftKey) return;
          event.preventDefault();
          choose(value, onSubmitAnswer);
        }} className="min-h-9 max-h-36 resize-none" />
        {actions ? <PromptInputFooter className="flex-wrap justify-end gap-2">{actions}</PromptInputFooter> : null}
      </PromptInput>
    </QuestionnaireItem>
  </Questionnaire>;
}
