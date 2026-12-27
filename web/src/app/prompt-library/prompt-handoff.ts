import type { BananaPrompt } from "@/app/image/banana-prompts";

const PROMPT_HANDOFF_KEY = "yunmian:prompt-library:pending-apply";

export type PromptApplication = Pick<BananaPrompt, "prompt" | "referenceImageUrls">;

type PromptHandoff = {
  prompt: PromptApplication;
  sessionKey: string;
};

export function stagePromptForWorkbench(prompt: PromptApplication, sessionKey: string): boolean {
  if (typeof window === "undefined") return false;
  const normalizedSessionKey = sessionKey.trim();
  if (!normalizedSessionKey) return false;
  try {
    window.sessionStorage.setItem(PROMPT_HANDOFF_KEY, JSON.stringify({ prompt, sessionKey: normalizedSessionKey }));
    return true;
  } catch {
    return false;
  }
}

export function consumePromptForWorkbench(sessionKey: string): PromptApplication | null {
  if (typeof window === "undefined") return null;
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(PROMPT_HANDOFF_KEY);
    window.sessionStorage.removeItem(PROMPT_HANDOFF_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const handoff = JSON.parse(raw) as Partial<PromptHandoff>;
    if (handoff.sessionKey !== sessionKey.trim() || !handoff.prompt || typeof handoff.prompt !== "object") {
      return null;
    }
    const { prompt, referenceImageUrls } = handoff.prompt;
    if (typeof prompt !== "string" || !Array.isArray(referenceImageUrls)
      || !referenceImageUrls.every(url => typeof url === "string" && url.trim())
      || (!prompt.trim() && !referenceImageUrls.length)) return null;
    return { prompt, referenceImageUrls };
  } catch {
    return null;
  }
}
