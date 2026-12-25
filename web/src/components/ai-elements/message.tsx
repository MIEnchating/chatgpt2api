// AI Elements message composition with the shared shadcn message primitives.
import { memo, useEffect, useState, type ComponentProps } from "react";
import { Streamdown } from "streamdown";
import { markdownTranslations } from "@/lib/markdown-translations";
import { cn } from "@/lib/utils";
import { Message as MessageRoot, MessageContent, MessageFooter, MessageHeader } from "@/components/ui/message";

export function Message({ from, ...props }: Omit<ComponentProps<typeof MessageRoot>, "align"> & { from: "user" | "assistant" }) {
  return <MessageRoot data-ai-element="message" data-role={from} align={from === "user" ? "end" : "start"} {...props} />;
}
export const MessageResponse = memo(function MessageResponse({ children, components, className, isAnimating = false, lineNumbers, controls, mode, rehypePlugins }: Pick<ComponentProps<typeof Streamdown>, "children" | "components" | "className" | "isAnimating" | "lineNumbers" | "controls" | "mode" | "rehypePlugins">) {
  const hasCodeBlocks = typeof children === "string" && children.includes("```");
  const [codeHighlighter, setCodeHighlighter] = useState<import("@streamdown/code").CodeHighlighterPlugin>();
  useEffect(() => {
    if (!hasCodeBlocks) return;
    let active = true;
    void import("@streamdown/code").then(({ code }) => {
      if (active) setCodeHighlighter(code);
    });
    return () => { active = false; };
  }, [hasCodeBlocks]);
  return <Streamdown mode={mode} rehypePlugins={rehypePlugins} data-ai-element="message-response" aria-busy={isAnimating} className={cn("min-w-0 break-words text-sm leading-6", className)} components={components} isAnimating={isAnimating} lineNumbers={lineNumbers} controls={controls} plugins={codeHighlighter ? { code: codeHighlighter } : {}} translations={markdownTranslations} linkSafety={{ enabled: false }} skipHtml>{children}</Streamdown>;
});
export { MessageContent, MessageFooter, MessageHeader };
