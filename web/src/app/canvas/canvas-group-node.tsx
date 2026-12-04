import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function CanvasGroupNode({ className, ...props }: ComponentProps<"div">) {
  return <div data-canvas-group-node className={cn("rounded-xl border bg-card/75", className)} {...props} />;
}
