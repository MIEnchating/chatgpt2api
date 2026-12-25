import { isValidElement, type ReactNode } from "react";

// Anonymous flex items cannot be styled. Keep adjacent text and counts in one
// label so the control's gap only separates the label from its siblings.
export function wrapControlLabels(children: ReactNode): ReactNode {
  if (!Array.isArray(children) || !children.some(isValidElement)) return children;
  if (!children.some(child => typeof child === "string" || typeof child === "number")) return children;

  const items: ReactNode[] = [];
  let label = "";
  for (const child of children) {
    if (typeof child === "string" || typeof child === "number") {
      label += child;
      continue;
    }
    if (child == null || typeof child === "boolean") continue;
    if (label) items.push(<span key={`label-${items.length}`}>{label}</span>);
    label = "";
    items.push(child);
  }
  if (label) items.push(<span key={`label-${items.length}`}>{label}</span>);
  return items;
}
