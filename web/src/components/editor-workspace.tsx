import type { ReactNode } from "react";
import { ArrowLeftIcon as ArrowLeft } from "@phosphor-icons/react/dist/csr/ArrowLeft";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

export function EditorWorkspace({
  title,
  description,
  backLabel,
  onBack,
  busy = false,
  actions,
  status,
  children,
}: {
  title: string;
  description: string;
  backLabel: string;
  onBack: () => void;
  busy?: boolean;
  actions: ReactNode;
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section data-editor-workspace aria-label={title} className="flex h-full min-h-0 min-w-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-page py-3 sm:gap-3 [@media(max-height:540px)]:py-2">
        <Button variant="ghost" size="icon" aria-label={backLabel} disabled={busy} onClick={onBack}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold">{title}</h1>
          <p className="mt-1 hidden text-sm text-muted-foreground sm:block [@media(max-height:540px)]:hidden">{description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
        {status ? <div className="w-full min-w-0">{status}</div> : null}
      </header>
      <ScrollArea
        className="min-h-0 min-w-0 flex-1"
        contentClassName="@container/editor mx-auto max-w-7xl p-page pr-page-end"
        onWheel={(event) => event.stopPropagation()}
      >
        {children}
      </ScrollArea>
    </section>
  );
}
