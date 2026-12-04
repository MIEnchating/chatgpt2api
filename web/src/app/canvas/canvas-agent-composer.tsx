import { Spinner } from "@/components/ui/spinner";
import { useEffect, useRef, useState } from "react";
import { FolderOpenIcon as FolderOpen } from "@phosphor-icons/react/dist/csr/FolderOpen";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { UploadSimpleIcon as Upload } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { ShieldCheckIcon } from "@phosphor-icons/react/dist/csr/ShieldCheck";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { InputGroupButton } from "@/components/ui/input-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu";
import { TooltipHint } from "@/components/ui/tooltip";

const creationModes = [
  { value: "analyze", label: "仅分析", description: "查看画布并回答，不修改节点或生成媒体。", Icon: EyeIcon, readOnly: true, autoGenerateMedia: false },
  { value: "confirm", label: "确认后生成", description: "允许规划和编辑节点，生成媒体前由你确认。", Icon: ShieldCheckIcon, readOnly: false, autoGenerateMedia: false },
  { value: "auto", label: "自动生成", description: "按要求执行并生成媒体，保留必要提问与删除确认。", Icon: LightningIcon, readOnly: false, autoGenerateMedia: true },
] as const;

export function CanvasAgentModePicker({ readOnly, autoGenerateMedia, disabled, onChange }: {
  readOnly: boolean;
  autoGenerateMedia: boolean;
  disabled: boolean;
  onChange: (mode: { readOnly: boolean; autoGenerateMedia: boolean }) => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  const selected = creationModes[readOnly ? 0 : autoGenerateMedia ? 2 : 1];
  return <DropdownMenu open={open && !disabled} onOpenChange={setOpen}>
    <TooltipHint content={`Agent 模式：${selected.label}`}><span className="inline-flex shrink-0"><DropdownMenuTrigger asChild><InputGroupButton type="button" size="sm" variant="outline" className="h-7 min-w-0 shrink-0 gap-1 @max-[24rem]/agent:px-1.5" disabled={disabled} aria-label={`Agent 模式：${selected.label}`} data-agent-mode={selected.value}>
      <selected.Icon /><span className="@max-[28rem]/agent:hidden">{selected.label}</span><CaretDownIcon className="@max-[28rem]/agent:hidden" />
    </InputGroupButton></DropdownMenuTrigger></span></TooltipHint>
    <DropdownMenuContent side="top" align="start" className="w-96 max-w-[calc(100vw-2rem)]">
      <DropdownMenuLabel>Agent 模式</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={selected.value} onValueChange={value => {
        if (disabled) return;
        const mode = creationModes.find(mode => mode.value === value);
        if (mode && mode.value !== selected.value) onChange({ readOnly: mode.readOnly, autoGenerateMedia: mode.autoGenerateMedia });
      }}>
        {creationModes.map(mode => <DropdownMenuRadioItem key={mode.value} value={mode.value} disabled={disabled} title={mode.description}>
          <mode.Icon />
          <span className="grid min-w-0 flex-1 gap-1">
            <span className="truncate">{mode.label}</span>
            <span data-agent-mode-description className="truncate text-xs text-muted-foreground">{mode.description}</span>
          </span>
        </DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function CanvasAgentAssetMenu({ disabled, uploading = false, onUpload, onOpenAssets }: {
  disabled: boolean;
  uploading?: boolean;
  onUpload: () => void;
  onOpenAssets: () => void;
}) {
  const [open, setOpen] = useState(false);
  const actionSelectedRef = useRef(false);
  return <DropdownMenu open={open} onOpenChange={value => { setOpen(value); if (value) actionSelectedRef.current = false; }}>
    <TooltipHint content="添加资产"><span className="inline-flex shrink-0"><DropdownMenuTrigger asChild><InputGroupButton type="button" size="icon-sm" variant="ghost" className="shrink-0" aria-label="添加 Agent 资产" disabled={disabled}><Plus /></InputGroupButton></DropdownMenuTrigger></span></TooltipHint>
    <DropdownMenuContent side="top" align="start" className="w-40" onCloseAutoFocus={event => { if (actionSelectedRef.current) event.preventDefault(); }}>
      <DropdownMenuItem disabled={disabled || uploading} onSelect={() => { actionSelectedRef.current = true; onUpload(); }}>{uploading ? <Spinner aria-hidden="true" /> : <Upload />}上传文件</DropdownMenuItem>
      <DropdownMenuItem disabled={disabled} onSelect={() => { actionSelectedRef.current = true; onOpenAssets(); }}><FolderOpen />我的资产</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
