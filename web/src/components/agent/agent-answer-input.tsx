import { useId, type ReactNode } from "react";
import { Questionnaire, QuestionnaireItem, QuestionnaireChoices, QuestionnaireChoice, QuestionnaireChoiceDescription } from "@/components/ui/questionnaire";
import { PromptInput } from "@/components/ai-elements/prompt-input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { PencilSimpleLineIcon } from "@phosphor-icons/react/dist/csr/PencilSimpleLine";
import { InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";

export function AgentAnswerInput({ prompt, options, value, onChange, onSelect, onSubmitAnswer, maxLength, actions, disabled = false, label = "你的回答" }: {
  prompt: ReactNode;
  options: readonly { label: string; description?: string }[];
  value: string;
  onChange: (value: string) => void;
  onSelect: (value: string) => void;
  onSubmitAnswer?: (value: string) => void;
  maxLength?: number;
  actions?: ReactNode;
  disabled?: boolean;
  label?: string;
}) {
  const id = useId();
  function choose(answer: string, respond = onSelect) {
    if (!disabled && answer.trim()) respond(answer.trim());
  }
  return <Questionnaire
    data-agent-answer-input
    className="col-span-full min-h-0 self-stretch gap-2"
    shortcuts="numbers"
    items={[{ name: id, choices: options.map(option => ({ value: option.label, disabled })) }]}
    onSubmit={event => { event.preventDefault(); choose(value, onSubmitAnswer); }}
  >
    {/* Disabled questionnaire items become inactive and hidden; disable their controls instead. */}
    <QuestionnaireItem className="min-h-0 flex-1 gap-2" name={id} aria-disabled={disabled}>
      <ScrollArea data-agent-question-scroll className="min-h-0 shrink" contentClassName="space-y-2 py-1 pl-1">
        {prompt}
        {options.length ? <QuestionnaireChoices className="gap-1" aria-label="回答选项">
          {options.map(option => <QuestionnaireChoice
            className="min-h-9 items-center py-1.5 [&>[data-slot=questionnaire-choice-shortcut]]:order-first [&>[data-slot=questionnaire-choice-shortcut]]:ms-0 [&>[data-slot=questionnaire-choice-shortcut]]:translate-y-0 [&>[data-slot=questionnaire-choice-indicator]]:hidden"
            key={option.label}
            value={option.label}
            checked={value === option.label}
            disabled={disabled}
            onClick={event => {
              // A label forwards a second click to its input; submit only that activation.
              if ((event.target as HTMLElement).tagName === "INPUT") choose(option.label);
            }} onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== "Enter") return;
              event.preventDefault();
              choose(option.label);
            }}
          >
            <span className="wrap-anywhere">{option.label}</span>
            {option.description ? <QuestionnaireChoiceDescription className="wrap-anywhere">{option.description}</QuestionnaireChoiceDescription> : null}
          </QuestionnaireChoice>)}
        </QuestionnaireChoices> : null}
      </ScrollArea>
      <PromptInput className="shrink-0 flex-row" onClick={(event) => {
        if (event.defaultPrevented || disabled || (event.target as HTMLElement).closest("button, textarea")) return;
        event.currentTarget.querySelector("textarea")?.focus();
      }}>
        <InputGroupAddon><PencilSimpleLineIcon aria-hidden="true" /></InputGroupAddon>
        <InputGroupTextarea rows={1} maxLength={maxLength} aria-label={label} placeholder={options.length ? "或自行撰写回复" : "输入你的回答…"} disabled={disabled} value={value} onChange={(event) => { onChange(event.target.value); }} onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== "Enter" || event.shiftKey) return;
          event.preventDefault();
          choose(value, onSubmitAnswer);
        }} className="max-h-[min(12cqh,7rem)] min-h-9 min-w-0 resize-none px-1.5" />
        {actions ? <InputGroupAddon align="inline-end" className="shrink-0 gap-1">{actions}</InputGroupAddon> : null}
      </PromptInput>
    </QuestionnaireItem>
  </Questionnaire>;
}
