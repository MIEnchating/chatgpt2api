import { ModelChangeDraft } from "@/lib/model-changes";
import { createContext, useState, type ReactElement } from "react";
import { toast } from "sonner";

export type ModelNotice = ReactElement<{ kind: "model" | "effort"; children: string }>;

// Standalone selectors in forms use the app's notification area.
export const ModelChangeContext = createContext<(notice: ModelNotice) => void>(notice => {
  toast(notice, { id: "model-change", classNames: { content: "w-full min-w-0" } });
});

export const ModelDraftContext = createContext<ModelChangeDraft | null>(null);

export function useModelChangeDraft(owner: string) {
  const [current, setCurrent] = useState(() => ({ owner, draft: new ModelChangeDraft() }));
  if (current.owner !== owner) setCurrent({ owner, draft: new ModelChangeDraft() });
  return current.draft;
}
