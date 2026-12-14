import { useId, type ComponentProps, type ReactNode } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type SettingsPanelProps = ComponentProps<"section"> & {
  action?: ReactNode;
  contentClassName?: string;
  contentScrollable?: boolean;
  description?: string;
  meta?: ReactNode;
  title: string;
};

export function SettingsPanel({
  action,
  children,
  className,
  contentClassName,
  contentScrollable = true,
  description,
  meta,
  title,
  ...props
}: SettingsPanelProps) {
  const headingId = useId();
  return (
    <section
      data-settings-panel
      aria-labelledby={headingId}
      className={cn("mx-auto flex h-full min-h-0 w-full min-w-0 max-w-4xl flex-col gap-4 @[36rem]/settings:gap-5 [@media(max-height:540px)]:gap-2", className)}
      {...props}
    >
      <header data-settings-panel-header className="flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 id={headingId} className="text-xl font-semibold wrap-anywhere @[36rem]/settings:text-2xl">{title}</h1>
          {meta}
        </div>
        {action ? <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div> : null}
        {description ? <p className="basis-full text-sm leading-5 text-muted-foreground wrap-anywhere [@media(max-height:420px)]:sr-only">{description}</p> : null}
      </header>
      {contentScrollable ? (
        // Leave room for card rings and focus outlines inside the viewport.
        <ScrollArea
          data-settings-panel-body
          className="-mr-3 -ml-1 min-h-0 min-w-0 flex-1"
          contentClassName={cn("min-w-0 py-1 pl-1", contentClassName)}
          onWheel={(event) => event.stopPropagation()}
        >
          {children}
        </ScrollArea>
      ) : (
        <div data-settings-panel-body className={cn("flex min-h-0 min-w-0 flex-1 flex-col", contentClassName)}>
          {children}
        </div>
      )}
    </section>
  );
}

export function SettingsSection({
  title,
  description,
  action,
  children,
  className,
  contentClassName,
  ...props
}: Omit<ComponentProps<"section">, "title"> & {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  contentClassName?: string;
}) {
  const headingId = useId();
  return (
    <section data-settings-section aria-labelledby={headingId} className={cn("min-w-0", className)} {...props}>
      <Card className="h-full min-w-0">
        <CardHeader className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-[1_1_10rem] wrap-anywhere">
            <h2 id={headingId} className="text-base font-semibold">{title}</h2>
            {description ? <div className="mt-1 text-xs leading-5 text-muted-foreground">{description}</div> : null}
          </div>
          {action ? <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div> : null}
        </CardHeader>
        <CardContent className={cn("grid min-w-0 gap-4", contentClassName)}>{children}</CardContent>
      </Card>
    </section>
  );
}
