import { memo, useState } from "react";
import { CodeIcon } from "@phosphor-icons/react/dist/csr/Code";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { FileCodeIcon } from "@phosphor-icons/react/dist/csr/FileCode";
import { toast } from "sonner";
import { MessageResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { CanvasNodeActionBar } from "./canvas-node-toolbar";
import { CodeBlockCopyButton } from "@/components/ui/code-block";
import { EmptyState } from "@/components/ui/empty-state";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InputGroupTextarea } from "@/components/ui/input-group";
import { TooltipButton } from "@/components/ui/tooltip";
import type { CanvasNode } from "@/services/api/canvas";
import { contentFormats, prepareContent } from "./canvas-content";

const staticMarkdown = {
  img: ({ alt }: { alt?: string }) => <span>{alt}</span>,
  a: ({ children }: { children?: React.ReactNode }) => <span>{children}</span>,
};

export const CanvasDocumentPreview = memo(function CanvasDocumentPreview({ format, source, input, expanded }: {
  format: CanvasNode["document_format"]; source?: string; input: string | null; expanded?: boolean;
}) {
  if (!source?.trim()) return <EmptyState compact className="h-full" icon={FileCodeIcon} title="添加内容" description="选择格式，在下方编辑源码" />;
  const preview = prepareContent(format, source, input);
  if ("error" in preview || !preview.markup) return <EmptyState compact className="h-full" title={"error" in preview ? preview.error : "请输入 SVG 图形"} />;
  if (format === "html") return <iframe sandbox="" referrerPolicy="no-referrer" title="HTML 静态预览" tabIndex={expanded ? 0 : -1} className={expanded ? "size-full" : "pointer-events-none size-full"} srcDoc={preview.markup} />;
  if (format === "svg") return <img draggable={false} className="pointer-events-none size-full object-contain" alt="SVG 预览" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.markup)}`} />;
  return <ScrollArea className="h-full" contentClassName="p-4">
    <MessageResponse mode="static" rehypePlugins={[]} components={staticMarkdown} controls={false}>{preview.markup}</MessageResponse>
  </ScrollArea>;
});

export function CanvasDocumentActions({ node, editing, onToggle, onFormat, onDownload }: {
  node: CanvasNode; editing: boolean; onToggle: () => void;
  onFormat: (format: NonNullable<CanvasNode["document_format"]>) => void;
  onDownload: () => void;
}) {
  const source = node.document_source || "";
  return <CanvasNodeActionBar>
    <Select value={node.document_format} onValueChange={(value) => {
      const format = value as keyof typeof contentFormats;
      const result = prepareContent(format, source);
      if ("error" in result) return toast.error(result.error);
      onFormat(format);
    }}>
      <SelectTrigger aria-label="内容格式" size="sm"><SelectValue /></SelectTrigger>
      <SelectContent>{Object.entries(contentFormats).map(([value, title]) => <SelectItem key={value} value={value}>{title}</SelectItem>)}</SelectContent>
    </Select>
    <Button type="button" variant="ghost" size="sm" onClick={onToggle}>{editing ? <EyeIcon /> : <CodeIcon />}{editing ? "预览" : "源码"}</Button>
    <CodeBlockCopyButton size="icon-sm" value={source} disabled={!source} aria-label="复制源码" />
    <TooltipButton tooltip="下载源码" aria-label="下载源码" disabled={!source} onClick={onDownload}><DownloadSimpleIcon /></TooltipButton>
  </CanvasNodeActionBar>;
}

export function CanvasDocumentEditor({ node, onChange, onCommit }: {
  node: CanvasNode; onChange: (source: string) => void; onCommit: () => void;
}) {
  const [invalid, setInvalid] = useState<{ value: string; error: string }>();
  return <div className="flex h-full min-h-0 flex-col gap-1 px-0.5">
    <InputGroupTextarea data-content-source aria-label="内容源码" spellCheck={false} aria-invalid={Boolean(invalid)} className="min-h-0 overflow-x-hidden font-mono [field-sizing:fixed]" placeholder="输入源码，用 {{input}} 引用上游文字" value={invalid?.value ?? node.document_source ?? ""}
      onChange={(event) => {
        const value = event.currentTarget.value;
        const result = prepareContent(node.document_format, value);
        if ("error" in result) return setInvalid({ value, error: result.error });
        setInvalid(undefined);
        onChange(value);
      }} onBlur={onCommit} />
    {invalid ? <p role="alert" className="text-xs text-destructive">未保存，{invalid.error}</p> : null}
  </div>;
}
