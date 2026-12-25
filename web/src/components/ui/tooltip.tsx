// shadcn/ui (MIT). See LICENSE.shadcn.
"use client"

import * as React from "react"
import { OverlayLayerProvider, useOverlayLayer } from "@/lib/use-overlay-layer"
import { Button } from "./button";
import { cn } from "@/lib/utils"
import { Tooltip as TooltipPrimitive } from "radix-ui"

const TOOLTIP_DELAY = 300;
const TOOLTIP_NAVIGATION_KEYS = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);
const TooltipSideContext = React.createContext<"top" | "right" | "bottom" | "left">("top");
const TooltipSideProvider = TooltipSideContext.Provider;

type TooltipInteraction = {
  keyboard: boolean;
  // Suppress a delayed Radix open after the user has already acted.
  dismissed: boolean;
  close?: () => void;
};
const TooltipInteractionContext = React.createContext<React.RefObject<TooltipInteraction>>({ current: { keyboard: false, dismissed: false } });

function TooltipProvider({ children, delayDuration = TOOLTIP_DELAY }: React.PropsWithChildren<{ delayDuration?: number }>) {
  const interaction = React.useRef<TooltipInteraction>({ keyboard: false, dismissed: false });
  return (
    <TooltipInteractionContext.Provider value={interaction}>
      <TooltipPrimitive.Provider delayDuration={delayDuration} skipDelayDuration={0} disableHoverableContent>
        <TooltipDomBridge delayDuration={delayDuration} />
        {children}
      </TooltipPrimitive.Provider>
    </TooltipInteractionContext.Provider>
  );
}

function Tooltip({ children }: { children: React.ReactNode }) {
  const interaction = React.useContext(TooltipInteractionContext);
  const [open, setOpen] = React.useState(false);

  React.useLayoutEffect(() => {
    if (!open) return;
    const state = interaction.current;
    const close = () => setOpen(false);
    state.close = close;
    return () => {
      if (state.close === close) state.close = undefined;
    };
  }, [interaction, open]);

  return (
    <TooltipPrimitive.Root open={open} onOpenChange={next => setOpen(next && !interaction.current.dismissed)}>
      {children}
    </TooltipPrimitive.Root>
  );
}

function TooltipTrigger({ onFocus, onPointerMove, ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  const interaction = React.useContext(TooltipInteractionContext);
  return <TooltipPrimitive.Trigger
    data-tooltip-trigger=""
    {...props}
    onPointerMove={event => {
      onPointerMove?.(event);
      if (event.buttons) event.preventDefault();
    }}
    onFocus={event => {
      onFocus?.(event);
      // Restoring focus after a dialog closes must not reopen the trigger tooltip.
      if (!interaction.current.keyboard) event.preventDefault();
    }}
  />;
}

function TooltipContent({
  className,
  sideOffset = 4,
  collisionPadding = 8,
  side,
  children,
  style,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const layer = useOverlayLayer("tooltip");
  const inheritedSide = React.useContext(TooltipSideContext);
  if (children == null || children === false || (typeof children === "string" && !children.trim())) return null;
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        data-overlay-layer={layer}
        style={{ ...style, zIndex: layer, pointerEvents: "none" }}
        collisionPadding={collisionPadding}
        hideWhenDetached
        sideOffset={sideOffset}
        side={side ?? inheritedSide}
        className={cn(
          "z-50 inline-flex w-fit max-w-[min(20rem,var(--radix-tooltip-content-available-width))] wrap-anywhere whitespace-normal origin-(--radix-tooltip-content-transform-origin) items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs text-background has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm data-[state$=open]:animate-in data-[state$=open]:fade-in-0 data-[state$=open]:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className
        )}
        {...props}
      >
        <div className="min-w-0 line-clamp-8 max-h-[max(1rem,calc(var(--radix-tooltip-content-available-height)-0.75rem))]">{children}</div>
        <TooltipPrimitive.Arrow className="z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}


type TooltipHintProps = Omit<React.ComponentProps<typeof TooltipContent>, "children" | "content"> & {
  children: React.ReactElement;
  content: React.ReactNode;
};

function TooltipHint({ children, content, ...contentProps }: TooltipHintProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent {...contentProps}>{content}</TooltipContent>
    </Tooltip>
  );
}

type TooltipButtonProps = Omit<React.ComponentProps<typeof Button>, "title"> & {
  tooltip: React.ReactNode;
};

const TooltipButton = React.forwardRef<HTMLButtonElement, TooltipButtonProps>(
  ({ "aria-label": ariaLabel, tooltip, ...props }, ref) => (
    <TooltipHint content={tooltip}>
      <Button variant="ghost" size="icon-sm"
        ref={ref}
        aria-label={ariaLabel || (typeof tooltip === "string" ? tooltip : undefined)}
        {...props}
      />
    </TooltipHint>
  ),
);

TooltipButton.displayName = "TooltipButton";

// Point Radix at the actual element, including chips created by contenteditable.
function TooltipDomAnchor({ target, ref, "aria-describedby": id }: {
  target: HTMLElement;
  ref?: React.Ref<HTMLElement>;
  "aria-describedby"?: string;
}) {
  React.useImperativeHandle(ref, () => target, [target]);
  React.useLayoutEffect(() => {
    if (!id) return;
    const previous = target.getAttribute("aria-describedby");
    target.setAttribute("aria-describedby", previous ? `${previous} ${id}` : id);
    return () => {
      const remaining = target.getAttribute("aria-describedby")?.split(/\s+/).filter(value => value !== id).join(" ");
      if (remaining) target.setAttribute("aria-describedby", remaining);
      else target.removeAttribute("aria-describedby");
    };
  }, [id, target]);
  return null;
}

function tooltipTarget(node: EventTarget | null) {
  if (!(node instanceof Element) || node.closest("[data-tooltip-trigger]")) return null;
  const target = node.closest<HTMLElement>("[data-tooltip], button, a, input, [role=button]");
  if (!target?.dataset.tooltip?.trim() || target.matches('[aria-expanded="true"][aria-haspopup]')) return null;
  return target;
}

function TooltipDomBridge({ delayDuration }: { delayDuration: number }) {
  const interaction = React.useContext(TooltipInteractionContext);
  const [target, setTarget] = React.useState<HTMLElement | null>(null);
  const [text, setText] = React.useState("");

  React.useEffect(() => {
    const state = interaction.current;
    let timer: number | undefined;
    function dismiss() {
      window.clearTimeout(timer);
      state.dismissed = true;
      state.close?.();
      setTarget(null);
    }
    function handlePointerDown() {
      state.keyboard = false;
      dismiss();
    }
    function handlePointerOver(event: PointerEvent) {
      if (event.pointerType === "touch" || event.buttons) return;
      const next = tooltipTarget(event.target);
      state.dismissed = false;
      if (!next || next === tooltipTarget(event.relatedTarget)) return;
      state.close?.();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (next.isConnected && tooltipTarget(next) === next) setTarget(next);
      }, delayDuration);
    }
    function handlePointerOut(event: PointerEvent) {
      if (tooltipTarget(event.target) !== tooltipTarget(event.relatedTarget)) {
        window.clearTimeout(timer);
        setTarget(null);
      }
    }
    function handleFocusIn(event: FocusEvent) {
      if (!state.keyboard) return;
      dismiss();
      state.dismissed = false;
      setTarget(tooltipTarget(event.target));
    }
    function handleFocusOut(event: FocusEvent) {
      // Moving over a menu item shifts focus after pointerover. Keep its timer.
      setTarget(current => current === event.target ? null : current);
    }
    function handleKeyDown(event: KeyboardEvent) {
      state.keyboard = TOOLTIP_NAVIGATION_KEYS.has(event.key);
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") dismiss();
    }

    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    document.addEventListener("pointerover", handlePointerOver, options);
    document.addEventListener("pointerout", handlePointerOut, options);
    document.addEventListener("pointerdown", handlePointerDown, options);
    document.addEventListener("pointercancel", dismiss, options);
    document.addEventListener("click", dismiss, options);
    document.addEventListener("keydown", handleKeyDown, options);
    document.addEventListener("focusin", handleFocusIn, options);
    document.addEventListener("focusout", handleFocusOut, options);
    window.addEventListener("blur", dismiss, { signal: controller.signal });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [delayDuration, interaction]);

  React.useLayoutEffect(() => {
    if (!target) return;
    const refresh = () => {
      if (!target.isConnected || !target.getClientRects().length || tooltipTarget(target) !== target) {
        setTarget(null);
        return;
      }
      setText(target.dataset.tooltip || "");
    };
    refresh();
    const mutation = new MutationObserver(refresh);
    mutation.observe(target, { attributeFilter: ["data-tooltip", "aria-expanded"] });
    const resize = new ResizeObserver(refresh);
    resize.observe(target);
    return () => {
      mutation.disconnect();
      resize.disconnect();
    };
  }, [target]);

  if (!target) return null;
  return (
    <OverlayLayerProvider value={Number(target.closest<HTMLElement>("[data-overlay-layer]")?.dataset.overlayLayer || 0)}>
      <TooltipPrimitive.Root open onOpenChange={open => { if (!open) setTarget(null); }}>
        <TooltipTrigger asChild>
          <TooltipDomAnchor target={target} />
        </TooltipTrigger>
        <TooltipContent side={target.closest('[data-tooltip-side="right"]') ? "right" : undefined}>
          {text}
        </TooltipContent>
      </TooltipPrimitive.Root>
    </OverlayLayerProvider>
  );
}

export { Tooltip, TooltipButton, TooltipContent, TooltipHint, TooltipProvider, TooltipSideProvider, TooltipTrigger };
