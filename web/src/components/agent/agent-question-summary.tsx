import { useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { ChatCircleIcon } from "@phosphor-icons/react/dist/csr/ChatCircle";
import { ArrowBendDownRightIcon } from "@phosphor-icons/react/dist/csr/ArrowBendDownRight";
import { TooltipButton } from "@/components/ui/tooltip";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { cn } from "@/lib/utils";

type Props = { question: string; answer?: string; options?: string[]; cancelled?: boolean };

export function AgentQuestionSummary({ question, answer, options, cancelled }: Props) {
  const [open, setOpen] = useState(false);
  const longAnswer = answer && (answer.length > 72 || answer.split("\n").length > 2);
  const expandable = !!options?.length || longAnswer;
  return <Bubble align="end" variant="muted" className="max-w-[96%]">
    <BubbleContent className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-1.5">
      <ChatCircleIcon className="mt-1 size-3.5 text-muted-foreground" aria-label="问题" />
      <div className="flex min-w-0 items-start gap-1.5">
        <p data-agent-question-prompt className="flex-1 whitespace-pre-wrap wrap-anywhere text-muted-foreground">{question}</p>
        {expandable && <TooltipButton size="icon-xs" variant="ghost" tooltip={open ? "收起问答" : "展开问答"}
          aria-expanded={open} onClick={() => setOpen(!open)}>
          <CaretDownIcon className={cn(open && "rotate-180")} />
        </TooltipButton>}
      </div>
      {open && !!options?.length && <ul aria-label="原始选项" className="col-start-2 grid gap-1 text-xs leading-5 text-muted-foreground">
        {options.map((option,i) => <li key={i} className="wrap-anywhere">{option}</li>)}
      </ul>}
      <ArrowBendDownRightIcon aria-label="回答" className="mt-1 size-3.5" />
      {answer ? <p data-agent-question-answer className={cn("whitespace-pre-wrap wrap-anywhere font-medium text-foreground", longAnswer && !open && "line-clamp-2")}>{answer}</p>
        : <p className="text-muted-foreground">{cancelled ? "已取消" : "等待回答"}</p>}
    </BubbleContent>
  </Bubble>;
}
