import { InputGroupAddon } from "@/components/ui/input-group";
import type { ReactNode } from "react";

export function CanvasNodeInputToolbar({ children, upload, action }: { children: ReactNode; upload?: ReactNode; action?: ReactNode }) {
  return <InputGroupAddon align="block-end" data-canvas-input-toolbar className="min-w-0 shrink-0 flex-wrap py-0" onClick={(event) => event.stopPropagation()}>
    {upload}
    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 [&>[data-canvas-inline-model]]:max-w-[min(16rem,100%)] [&>[data-canvas-inline-model]]:flex-none">
      {children}
    </div>
    {action ? <div className="shrink-0">{action}</div> : null}
  </InputGroupAddon>;
}
