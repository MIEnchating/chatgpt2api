import type { ReactNode } from "react";
import type { Icon } from "@phosphor-icons/react";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { CloudWarningIcon } from "@phosphor-icons/react/dist/csr/CloudWarning";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";

import { GenerationDots } from "@/components/generation/generation-progress";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

type PageErrorProps = {
  icon?: Icon;
  title: string;
  description: string;
  children: ReactNode;
  headingLevel?: 1 | 2;
};

export function PageError(props: PageErrorProps) {
  return (
    <ScrollAreaRoot data-slot="scroll-area" className="relative size-full min-h-0 min-w-0 flex-1 overflow-hidden">
      <ScrollAreaViewport data-slot="scroll-area-viewport" className="size-full [&>div]:block! [&>div]:h-full">
        <PageErrorContent headingLevel={1} {...props} className="min-h-full ps-page pe-page-end" />
      </ScrollAreaViewport>
      <ScrollBar />
    </ScrollAreaRoot>
  );
}

export function PageErrorContent({
  icon: Icon = CloudWarningIcon,
  title,
  description,
  children,
  headingLevel = 2,
  className,
}: PageErrorProps & { className?: string }) {
  return (
    <Empty role="alert" className={cn("gap-7 py-8", className)}>
      <EmptyHeader className="w-full gap-3">
        <EmptyMedia aria-hidden="true" className="relative h-24 w-full max-w-72">
          <div className="absolute inset-x-0 -inset-y-5 mask-radial-from-25% mask-radial-to-70%">
            <GenerationDots active={false} />
          </div>
          <SparkleIcon className="absolute top-3 left-[68%] size-5 text-muted-foreground" />
          <Icon className="relative size-18" />
          <SparkleIcon className="absolute right-[68%] bottom-5 size-3.5 text-muted-foreground" />
        </EmptyMedia>
        <EmptyTitle role="heading" aria-level={headingLevel} className="text-2xl font-semibold sm:text-3xl">
          {title}
        </EmptyTitle>
        {description && description !== title ? (
          <EmptyDescription className="max-w-full wrap-anywhere sm:text-base">{description}</EmptyDescription>
        ) : null}
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center gap-3 *:h-10 *:min-w-30">
        {children}
      </EmptyContent>
    </Empty>
  );
}

export function PageErrorRetry({ onClick, children = "重试", disabled }: {
  onClick: () => void;
  children?: string;
  disabled?: boolean;
}) {
  return (
    <Button type="button" size="lg" onClick={onClick} disabled={disabled}>
      <ArrowClockwiseIcon aria-hidden="true" />{children}
    </Button>
  );
}
