import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { QuestionIcon as CircleHelp } from "@phosphor-icons/react/dist/csr/Question";
import type { ReactNode } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function ImageParameterLabel({ children, help }: { children: ReactNode; help?: string }) {
  return (
    <div className="flex min-h-6 min-w-0 items-center gap-1 text-xs font-semibold text-foreground dark:text-foreground">
      <span className="min-w-0 break-words">{children}</span>
      {help ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-xs"
              type="button"
              className="inline-flex shrink-0 items-center justify-center"
              aria-label={`${String(children)}说明`}
            >
              <CircleHelp  />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{help}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}

export function ImageParameterSection({ title, summary, className, children }: {
  title: string;
  summary?: string;
  className?: string;
  children: ReactNode;
}) {
  return <Collapsible className={cn("min-w-0 border-t border-border pt-2", className)}>
    <CollapsibleTrigger asChild>
      <Button type="button" variant="ghost" size="sm" className="group h-auto min-h-9 w-full justify-start gap-2 px-2" aria-label={title}>
        <CaretDownIcon className="shrink-0 transition-transform group-data-[state=open]:rotate-180" />
        <span className="shrink-0 font-medium">{title}</span>
        {summary ? <span className="ml-auto min-w-0 truncate text-xs font-normal text-muted-foreground">{summary}</span> : null}
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent><div className="grid min-w-0 gap-3 px-2 pt-3 pb-2">{children}</div></CollapsibleContent>
  </Collapsible>;
}
