import type { ComponentProps } from "react";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function ErrorIndicator() {
  return (
    <Badge aria-hidden="true" variant="destructive" className="size-5 p-0">
      <WarningCircleIcon />
    </Badge>
  );
}

export function ErrorAlert({ children, className, ...props }: ComponentProps<"div">) {
  return (
    <Alert
      className={cn(
        "min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start items-start gap-x-2.5 gap-y-1 p-3 wrap-anywhere",
        "[&>:not(:first-child,footer)]:col-start-2 [&>button]:w-fit",
        className,
      )}
      {...props}
    >
      <ErrorIndicator />
      {children}
    </Alert>
  );
}
