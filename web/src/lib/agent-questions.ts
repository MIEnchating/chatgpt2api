export type AgentQuestion = {
  question: string;
  options?: readonly (string | { label: string; description?: string })[];
};

export type QuestionResponse = { question: string; answer: string; options?: string[] };

export function questionResponses(questions: readonly { question: string; options?: string[] }[], answers: string[]): QuestionResponse[] {
  return questions.map(({ question, options }, i) => ({ question, options, answer: answers[i] }));
}

export function formatAgentAnswers(questions: readonly AgentQuestion[], answers: string[]) {
  if (questions.length === 1) return answers[0];
  return questions.map((item, index) => `${item.question}\n${answers[index]}`).join("\n\n");
}
