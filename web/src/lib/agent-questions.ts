export type AgentQuestion = {
  question: string;
  options?: readonly (string | { label: string; description?: string })[];
};

export function formatAgentAnswers(questions: readonly AgentQuestion[], answers: string[]) {
  if (questions.length === 1) return answers[0];
  return questions.map((item, index) => `${item.question}\n${answers[index]}`).join("\n\n");
}
