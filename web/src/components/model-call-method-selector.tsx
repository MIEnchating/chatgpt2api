import { useState, type ReactNode } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/search-input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { ModelProviderIcon } from "@/components/model-provider-icon";
import { callMethodProvider } from "@/lib/model-providers";
import type { ModelCallMethod } from "@/lib/model-call-methods";

export type CallMethodOption = ModelCallMethod & { source: "builtin" | "custom" | "plugin"; capabilities?: string[]; disabled?: boolean };
const sources = { all: "全部来源", builtin: "内置", custom: "自定义", plugin: "插件" };
const kinds = {
  text: { label: "文本协议" },
  image: { label: "图片协议" },
  video: { label: "视频契约" },
  audio: { label: "音频协议" },
};
export function ModelCallMethodSelector({ open, onOpenChange, model, entries, selected, onSelect, onCopy, onEdit, actions, description }: {
  open: boolean; onOpenChange: (open: boolean) => void; model: string; entries: CallMethodOption[]; selected?: string;
  onSelect: (entry: CallMethodOption) => void; onCopy?: (entry: CallMethodOption) => void; onEdit?: (entry: CallMethodOption) => void;
  actions?: ReactNode; description?: string;
}) {
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("all");
  const visible = entries.filter(item => (source === "all" || item.source === source) && `${item.name} ${item.protocol} ${item.path}`.toLowerCase().includes(search.toLowerCase()));
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="sm:max-w-5xl">
    <DialogHeader><DialogTitle>选择调用方式</DialogTitle><DialogDescription>{description || `为 ${model} 选择协议。配置按模型保存，切换模型时恢复。`}</DialogDescription></DialogHeader>
    <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center">
      <Tabs value={source} onValueChange={setSource}><TabsList className="flex w-full">{Object.entries(sources).map(([value, label]) => <TabsTrigger className="flex-1" value={value} key={value}>{label}</TabsTrigger>)}</TabsList></Tabs>
      <SearchInput containerClassName="sm:flex-1" value={search} onValueChange={setSearch} placeholder="搜索名称、协议或接口路径" aria-label="搜索调用方式" />
    </div>
    <ScrollArea className="min-h-0 max-h-[60dvh]" contentClassName="grid gap-3 py-1 sm:grid-cols-2 lg:grid-cols-3">
      {visible.map(item => {
        const { label } = kinds[item.kind];
        const current = selected === item.id;
        return <Card data-item-surface data-selected={current} key={item.id} className="min-w-0 gap-0 py-0">
          <CardContent className="flex flex-1 p-0">
            <Button data-item-action variant="ghost" disabled={item.disabled} aria-pressed={current} className="h-auto min-h-40 w-full min-w-0 flex-col items-stretch justify-start gap-3 p-4 text-left whitespace-normal" onClick={() => onSelect(item)}>
              <span className="flex items-start gap-3">
                <ModelProviderIcon provider={callMethodProvider(item.protocol, item.name)} className="mt-0.5 size-7" />
                <span className="grid min-w-0 gap-1"><span className="break-words text-base font-semibold">{item.name}</span><span className="text-xs font-normal text-muted-foreground">{label} · {sources[item.source]}</span></span>
              </span>
              <span className="grid min-w-0 gap-1.5"><span className="text-xs font-normal text-muted-foreground">请求接口</span><code className="break-all text-xs leading-5">POST {item.path}</code></span>
              {item.capabilities?.length ? <span className="flex flex-wrap gap-1">{item.capabilities.map(capability => <Badge key={capability} variant="secondary">{capability}</Badge>)}</span> : null}
              <span className="mt-auto flex items-center gap-1.5 pt-1 text-xs">{current ? <><CheckIcon /><span>当前使用</span></> : item.disabled ? "暂不可用" : <><span>选择此协议</span><ArrowRightIcon /></>}</span>
            </Button>
          </CardContent>
          {onCopy || onEdit && (item.source === "custom" || item.kind === "video") ? <CardFooter className="justify-end gap-1 px-3 py-2">
            {onCopy ? <Button size="sm" variant="ghost" data-tooltip={`另存 ${item.name}`} onClick={() => onCopy(item)}><CopyIcon />另存</Button> : null}
            {onEdit && (item.source === "custom" || item.kind === "video") ? <Button size="sm" variant="ghost" data-tooltip={`编辑 ${item.name}`} onClick={() => onEdit(item)}><PencilSimpleIcon />编辑</Button> : null}
          </CardFooter> : null}
        </Card>;
      })}
      {!visible.length ? <EmptyState compact className="sm:col-span-2 lg:col-span-3" title="没有匹配的调用方式" /> : null}
    </ScrollArea>
    <DialogFooter className="flex-row flex-wrap justify-end">{actions}<Button variant="outline" onClick={() => onOpenChange(false)}>关闭</Button></DialogFooter>
  </DialogContent></Dialog>;
}
