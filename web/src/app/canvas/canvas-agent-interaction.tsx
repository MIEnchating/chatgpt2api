import { AgentQuestionCard } from "@/components/agent/agent-question-card";
import { formatAgentAnswers } from "@/lib/agent-questions";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import type { CanvasAgentQuestion } from "./agent/canvas-agent-types";

export function CanvasAgentQuestionRecord({ question, answer, cancelled }: { question: string; answer?: string; cancelled?: boolean }) {
  return <Message from="user" data-agent-question-record><MessageContent>
    <Bubble align="end" variant="muted" className="max-w-[84%]">
    <BubbleContent className="w-full space-y-1.5">
      <p data-agent-question-prompt className="whitespace-pre-wrap break-words text-muted-foreground">{question}</p>
      {answer ? <p data-agent-question-answer className="whitespace-pre-wrap font-medium text-foreground">{answer}</p> : cancelled ? <p className="text-foreground">已取消</p> : <p className="text-muted-foreground">等待回答</p>}
    </BubbleContent>
    </Bubble>
  </MessageContent></Message>;
}

export function CanvasAgentQuestionCard(props: { question: CanvasAgentQuestion; busy: boolean; active: boolean; onAnswer: (answer: string) => boolean; onCancel?: () => void }) {
  const { question, busy, onAnswer, onCancel } = props;
  const questions = question.questions?.length ? question.questions : [question];
  return <AgentQuestionCard
    key={question.id}
    questions={questions}
    reason={question.reason}
    confirmation={question.kind === "confirmation"}
    busy={busy}
    submitOnSelect
    onCancel={onCancel}
    onAnswer={answers => onAnswer(formatAgentAnswers(questions, answers))}
  />;
}
