import { AgentQuestionCard } from "@/components/agent/agent-question-card";
import { formatAgentAnswers, questionResponses, type QuestionResponse } from "@/lib/agent-questions";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { AgentQuestionSummary } from "@/components/agent/agent-question-summary";
import type { CanvasAgentQuestion } from "./agent/canvas-agent-types";

export function CanvasAgentQuestionRecord({ question, answer, cancelled, responses }: { question: string; answer?: string; cancelled?: boolean; responses?: QuestionResponse[] }) {
  return <Message from="user" data-agent-question-record><MessageContent>
    {responses?.length && answer ? responses.map((response, i) => <AgentQuestionSummary key={i} {...response} />)
      : <AgentQuestionSummary question={question} answer={answer} cancelled={cancelled} />}
  </MessageContent></Message>;
}

export function CanvasAgentQuestionCard(props: { question: CanvasAgentQuestion; busy: boolean; active: boolean; onAnswer: (answer: string, responses: QuestionResponse[]) => boolean; onCancel?: () => void }) {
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
    onAnswer={answers => onAnswer(formatAgentAnswers(questions, answers), questionResponses(questions, answers))}
  />;
}
