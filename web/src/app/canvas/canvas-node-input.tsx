import type { ComponentProps, ReactNode } from "react";

export function CanvasNodeInput({ references, children }: { references: ReactNode; children: ReactNode }) {
  return <div data-canvas-node-input className="flex h-full min-h-0 min-w-0 flex-col gap-1 py-1.5 [&:not(:has([data-canvas-reference-cards]))]:pt-11 group-data-[expanded=true]/editor:[&:not(:has([data-canvas-reference-cards])):has([data-content-source])]:pt-1.5">
    {references}
    <div className="min-h-0 min-w-0 flex-1">{children}</div>
  </div>;
}

export function CanvasNodeInputContent({ header, children, feedback, toolbar, ...props }: Omit<ComponentProps<"div">, "className"> & {
  header?: ReactNode;
  feedback?: ReactNode;
  toolbar?: ReactNode;
}) {
  return <div {...props} data-canvas-node-input-content className="flex h-full min-h-0 min-w-0 flex-col gap-1">
    {header ? <div className="min-w-0 shrink-0">{header}</div> : null}
    {children ? <div data-canvas-node-input-body className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div> : null}
    {feedback ? <div className="min-w-0 shrink-0">{feedback}</div> : null}
    {toolbar ? <div className="min-w-0 shrink-0">{toolbar}</div> : null}
  </div>;
}
