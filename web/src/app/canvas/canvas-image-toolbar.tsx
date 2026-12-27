import { readBrowserPreference, writeBrowserPreference } from "@/lib/browser-preferences";
import { useState } from "react";
import type { Icon } from "@phosphor-icons/react";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { toast } from "sonner";

import { ImagePreview } from "@/components/image-preview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { CanvasNodeActionBar } from "./canvas-node-toolbar";
import { Switch } from "@/components/ui/switch";
import { TooltipButton } from "@/components/ui/tooltip";

export type ImageTool = {
  key: string;
  label: string;
  icon: Icon;
  disabled?: boolean;
  onClick: () => void;
};

type ToolbarSettings = { hidden: string[]; labels: boolean };
const defaults: ToolbarSettings = { hidden: ["resize"], labels: true };
const storageKey = "canvasToolbar";

function readSettings(): ToolbarSettings {
  try {
    const saved = readBrowserPreference(storageKey) as ToolbarSettings | undefined;
    if (Array.isArray(saved?.hidden) && saved.hidden.every((key: unknown) => typeof key === "string") && typeof saved.labels === "boolean") return saved;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return defaults;
}

function ImageToolStrip({ tools, settings, preview, onCustomize }: {
  tools: ImageTool[];
  settings: ToolbarSettings;
  preview?: boolean;
  onCustomize?: () => void;
}) {
  const visible = tools.filter(tool => !settings.hidden.includes(tool.key));
  return <CanvasNodeActionBar preview={preview} trailing={
    <TooltipButton tooltip="配置快捷工具" aria-label="更多" size={settings.labels ? "sm" : "icon-sm"} inert={preview} onClick={onCustomize}>
      <DotsThreeIcon className="size-4" />{settings.labels && "更多"}
    </TooltipButton>
  }>
    {visible.length > 0 && visible.map(({ key, label, icon: Icon, disabled, onClick }) => <TooltipButton
      key={key} tooltip={label} size={settings.labels ? "sm" : "icon-sm"}
      variant={key === "delete" ? "destructive" : "ghost"} disabled={!preview && disabled}
      onClick={preview ? undefined : onClick}
    ><Icon className="size-4" />{settings.labels && label}</TooltipButton>)}
  </CanvasNodeActionBar>;
}

export function CanvasImageToolbar({ tools, src }: { tools: ImageTool[]; src: string }) {
  const [settings, setSettings] = useState(readSettings);
  const [draft, setDraft] = useState<ToolbarSettings | null>(null);
  function save(next: ToolbarSettings) {
    setSettings(next);
    setDraft(null);
    if (!writeBrowserPreference(storageKey, next)) {
      toast.error("无法保存到浏览器，工具栏设置仅在当前节点生效");
    }
  }
  return <>
    <ImageToolStrip tools={tools} settings={settings} onCustomize={() => setDraft(settings)} />
    {draft && <Dialog open onOpenChange={open => { if (!open) setDraft(null); }}>
      <DialogContent data-canvas-no-pan data-canvas-no-zoom className="sm:max-w-[760px]">
        <DialogHeader>
          <DialogTitle className="text-lg">自定义工具栏</DialogTitle>
          <DialogDescription>选择图片节点上方的快捷工具，设置将保存在当前浏览器。</DialogDescription>
        </DialogHeader>
        <ScrollArea data-slot="dialog-body" contentClassName="grid min-w-0 gap-4 py-1">
          <Card className="min-w-0 gap-0 overflow-hidden p-0">
            <div className="flex items-center gap-2 px-4 py-3 font-medium"><SlidersHorizontalIcon /><span>节点预览</span></div>
            <div className="canvas-grid canvas-image-preview-grid grid min-w-0 justify-items-center gap-4 p-4 sm:py-5">
              <ImageToolStrip tools={tools} settings={draft} preview />
              <ImagePreview src={src} alt="图片节点" className="max-h-[min(20dvh,168px)] max-w-full object-contain" />
            </div>
          </Card>
          <div className="flex items-center gap-2 font-medium">
            快捷工具<Badge variant="outline">{tools.filter(tool => !draft.hidden.includes(tool.key)).length}/{tools.length}</Badge>
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setDraft(defaults)}>恢复默认</Button>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3 sm:gap-x-6">
            {tools.map(({ key, label, icon: Icon }) => <Label key={key} className="min-h-8 cursor-pointer text-xs sm:text-sm">
              <Checkbox checked={!draft.hidden.includes(key)} onCheckedChange={checked => setDraft({
                ...draft, hidden: checked ? draft.hidden.filter(id => id !== key) : [...draft.hidden, key],
              })} />
              <Icon className="size-4 shrink-0" /><span>{label}</span>
            </Label>)}
          </div>
        </ScrollArea>
        <DialogFooter className="flex-row flex-wrap items-center justify-end">
          <Label className="mr-auto text-xs sm:text-sm">显示按钮文字<Switch checked={draft.labels} onCheckedChange={labels => setDraft({ ...draft, labels })} /></Label>
          <Button variant="outline" onClick={() => setDraft(null)}>取消</Button>
          <Button onClick={() => save(draft)}>保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>}
  </>;
}
