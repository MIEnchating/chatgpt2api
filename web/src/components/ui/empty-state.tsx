import type { ComponentProps, ReactNode } from "react";
import type { Icon } from "@phosphor-icons/react";

import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "./empty";
import { cn } from "@/lib/utils";

type EmptyStateProps = ComponentProps<"div"> & {
  title: string;
  description?: ReactNode;
  icon?: Icon;
  media?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
};

export function EmptyState({
  title,
  description,
  icon: Icon,
  media,
  action,
  compact = false,
  headingLevel,
  className,
  ...props
}: EmptyStateProps) {
  return <Empty data-empty-state className={cn(compact ? "min-h-32" : "min-h-48", media && "min-h-fit flex-auto [@container(height<20rem)]:py-2", className)} {...props}>
    <EmptyHeader className={media ? "w-full" : undefined}>
      {media ? (
        <EmptyMedia aria-hidden="true" className="w-full [@container(height<20rem)]:hidden">{media}</EmptyMedia>
      ) : Icon ? (
        <EmptyMedia variant="icon"><Icon aria-hidden="true" /></EmptyMedia>
      ) : null}
      <EmptyTitle className={media ? "text-xl font-semibold" : undefined} role={headingLevel ? "heading" : undefined} aria-level={headingLevel}>{title}</EmptyTitle>
      {description ? <EmptyDescription>{description}</EmptyDescription> : null}
    </EmptyHeader>
    {action ? <EmptyContent>{action}</EmptyContent> : null}
  </Empty>;
}
