import type { Icon } from "@phosphor-icons/react";
import { GlobeIcon } from "@phosphor-icons/react/dist/csr/Globe";
import { ListIcon } from "@phosphor-icons/react/dist/csr/List";
import { LockKeyIcon } from "@phosphor-icons/react/dist/csr/LockKey";
import { SidebarSimpleIcon } from "@phosphor-icons/react/dist/csr/SidebarSimple";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ManagementToolbar } from "@/components/management-page";
import { GenerationDots } from "@/components/generation/generation-progress";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchInput } from "@/components/ui/search-input";
import { Toggle } from "@/components/ui/toggle";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const scopeOptions = [
  { value: "all", label: "全部", icon: null },
  { value: "private", label: "个人", icon: LockKeyIcon },
  { value: "public", label: "公开", icon: GlobeIcon },
] as const;

type LibraryScope = (typeof scopeOptions)[number]["value"];
type LibraryView = "grid" | "list";

export function LibraryResults({ children }: { children: ReactNode }) {
  return (
    <ScrollArea
      data-library-results
      className="flex-1 [container-type:size]"
      contentClassName="flex min-h-[100cqh] flex-col"
      onWheel={(event) => event.stopPropagation()}
    >
      {children}
    </ScrollArea>
  );
}

export function LibrarySkeleton({ gridClassName, view = "grid", preview = false }: {
  gridClassName: string;
  view?: LibraryView;
  preview?: boolean;
}) {
  if (view === "list") {
    return (
      <div className="grid gap-4">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="size-10 shrink-0" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="ml-auto h-3 w-1/5" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={gridClassName}>
      {Array.from({ length: 6 }, (_, i) => (
        <Card key={i} className="min-w-0 gap-4 p-4">
          <Skeleton className={preview ? "aspect-video w-full" : "h-5 w-1/4"} />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
          <div className="mt-2 flex justify-end gap-2">
            <Skeleton className="size-8" />
            <Skeleton className="size-8" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function LibraryIllustration({ icon: Icon }: { icon: Icon }) {
  return (
    <div className="relative grid h-32 w-full place-items-center">
      <div className="absolute -inset-y-6 inset-x-0 mask-radial-from-25% mask-radial-to-70%">
        <GenerationDots active={false} />
      </div>
      {["-translate-x-14 -rotate-12", "translate-x-14 rotate-12"].map((position) => (
        <Card key={position} size="sm" className={cn("absolute w-20 translate-y-2 gap-2 p-2", position)}>
          <Skeleton className="h-10 animate-none" />
          <Skeleton className="h-1.5 w-3/4 animate-none" />
        </Card>
      ))}
      <Card size="sm" className="relative size-24 items-center justify-center">
        <Icon className="size-12" />
      </Card>
    </div>
  );
}

export function LibraryToolbar({
  sidebarToggle,
  title,
  search,
  onSearchChange,
  placeholder,
  action,
  embedded,
  children,
  ...props
}: {
  sidebarToggle: ReactNode;
  title: string;
  search: string;
  onSearchChange: (search: string) => void;
  placeholder: string;
  action: ReactNode;
  embedded?: boolean;
  children: ReactNode;
}) {
  return (
    <ManagementToolbar className="@container/toolbar space-y-2">
      <div
        {...props}
        className={cn(
          "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 @min-[36rem]/toolbar:grid-cols-[minmax(0,1fr)_min(45%,22rem)_auto]",
          embedded && "pr-10",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          {sidebarToggle}
          <h1 className="truncate text-xl font-semibold" data-tooltip={title}>{title}</h1>
        </div>
        <SearchInput
          value={search}
          onValueChange={onSearchChange}
          placeholder={placeholder}
          containerClassName="col-span-full row-start-2 @min-[36rem]/toolbar:col-span-1 @min-[36rem]/toolbar:col-start-2 @min-[36rem]/toolbar:row-start-1"
        />
        {action}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
    </ManagementToolbar>
  );
}

export function LibraryScopeFilter({ label, value, onChange }: {
  label: string;
  value: LibraryScope;
  onChange: (scope: LibraryScope) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1 @max-[25rem]/toolbar:[&_svg]:hidden">
      {scopeOptions.map(({ value: scope, label, icon: Icon }) => (
        <Toggle key={scope} pressed={value === scope} onPressedChange={() => onChange(scope)}>
          {Icon ? <Icon /> : null}
          {label}
        </Toggle>
      ))}
    </div>
  );
}

export function LibraryViewSwitch({ label, value, onChange }: {
  label: string;
  value: LibraryView;
  onChange: (view: LibraryView) => void;
}) {
  return (
    <div role="group" aria-label={label} className="ml-auto flex shrink-0 items-center gap-1">
      <TooltipButton tooltip="卡片视图" size="icon" aria-pressed={value === "grid"} onClick={() => onChange("grid")}>
        <SquaresFourIcon />
      </TooltipButton>
      <TooltipButton tooltip="列表视图" size="icon" aria-pressed={value === "list"} onClick={() => onChange("list")}>
        <ListIcon />
      </TooltipButton>
    </div>
  );
}

export function LibraryWorkspace({
  title,
  sidebar,
  sidebarAction,
  footer,
  children,
}: {
  title: string;
  sidebar: ReactNode;
  sidebarAction?: ReactNode;
  footer?: ReactNode;
  children: (sidebarToggle: ReactNode) => ReactNode;
}) {
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const sidebarID = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const previousContentLeft = useRef<number | null>(null);
  const open = desktop ? desktopOpen : mobileOpen;
  useLayoutEffect(() => {
    const content = contentRef.current;
    const previousLeft = previousContentLeft.current;
    previousContentLeft.current = null;
    if (!content || previousLeft === null || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const offset = previousLeft - content.getBoundingClientRect().left;
    if (!offset) return;
    // Animate position only so container queries resolve once at the final width.
    const animation = content.animate(
      [{ transform: `translateX(${offset}px)` }, { transform: "translateX(0)" }],
      { duration: 200, easing: "cubic-bezier(0, 0, 0.2, 1)" },
    );
    return () => animation.cancel();
  }, [open]);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const change = () => setDesktop(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  const label = open ? "收起资料分类" : "展开资料分类";
  const toggle = (
    <TooltipHint content={label}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-expanded={open}
        aria-controls={sidebarID}
        onClick={() => {
          previousContentLeft.current = contentRef.current?.getBoundingClientRect().left ?? null;
          if (desktop) setDesktopOpen((value) => !value);
          else setMobileOpen((value) => !value);
        }}
      >
        <SidebarSimpleIcon />
      </Button>
    </TooltipHint>
  );
  return (
    <div
      data-library-workspace
      className={cn(
        "relative grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden md:grid-cols-[0px_minmax(0,1fr)] md:grid-rows-1",
        "md:[--library-sidebar:12rem] xl:[--library-sidebar:13.5rem]",
        desktopOpen && "md:grid-cols-[var(--library-sidebar)_minmax(0,1fr)]",
      )}
    >
      <aside
        id={sidebarID}
        aria-label={`${title}分类`}
        aria-hidden={!open}
        inert={!open}
        className={cn(
          "row-start-1 min-h-0 min-w-0 overflow-hidden bg-background md:absolute md:inset-y-0 md:left-0 md:z-10 md:block md:w-(--library-sidebar) md:transition-transform md:duration-200 md:ease-out motion-reduce:transition-none",
          !open && "hidden md:-translate-x-full",
        )}
      >
        <div className="flex h-full min-h-0 flex-col border-b md:border-r md:border-b-0">
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 pr-3 pl-5">
            <h2 className="text-base font-semibold">{title}</h2>
            {sidebarAction}
          </div>
          <div
            className="flex min-h-0 flex-1 flex-col"
            onClick={(event) => {
              if (!desktop && event.target instanceof Element && event.target.closest("[data-library-filter]"))
                setMobileOpen(false);
            }}
          >
            <ScrollArea
              className="max-h-[min(35dvh,200px)] min-h-0 flex-1 md:max-h-none"
              contentClassName="space-y-4 pb-3 pl-3 pr-0"
            >
              {sidebar}
            </ScrollArea>
            {footer ? <div className="shrink-0 border-t px-3 py-2">{footer}</div> : null}
          </div>
        </div>
      </aside>
      <div ref={contentRef} className="row-start-2 flex min-h-0 min-w-0 flex-col md:col-start-2 md:row-start-1">{children(toggle)}</div>
    </div>
  );
}
