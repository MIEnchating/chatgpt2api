import { Attachment, AttachmentGroup, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentActions, AttachmentAction } from "@/components/ui/attachment";

import { FieldSet } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LabeledField } from "@/components/labeled-field";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ErrorAlert } from "@/components/error-alert";
import { AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { Toggle } from "@/components/ui/toggle";
import { TooltipHint } from "@/components/ui/tooltip";
import { useEffect, useRef, useState } from "react";
import { PuzzlePieceIcon } from "@phosphor-icons/react/dist/csr/PuzzlePiece";
import { CaretDownIcon as ChevronDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon as Check } from "@phosphor-icons/react/dist/csr/Check";
import { FilePlusIcon as FilePlus2 } from "@phosphor-icons/react/dist/csr/FilePlus";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { PencilSimpleIcon as Pencil } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { UploadSimpleIcon as Upload } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { toast } from "sonner";

import { generateSkillDraft, type SkillSource, type SkillDraftContext } from "./agent/canvas-agent-skill-draft";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { AUTH_SESSION_CHANGE_EVENT } from "@/lib/auth-session";
import { getCachedAuthSession } from "@/lib/session";
import { useAuthSessionRevision } from "@/lib/use-auth-session-revision";
import { cn } from "@/lib/utils";
import { deleteAgentSkill, fetchAgentSkills, saveAgentSkill, type AgentSkill, type AgentSkillInput } from "@/services/api/agent-skills";

type SkillPickerProps = { onItemsChange?: (items: AgentSkill[]) => void; selectedIds: string[]; onChange: (ids: string[]) => void; disabled?: boolean; compact?: boolean; context?: SkillDraftContext };

export function CanvasAgentSkillPicker(props: SkillPickerProps) {
  const revision = useAuthSessionRevision();
  return <SkillPicker key={revision} {...props} />;
}

function SkillPicker({ onItemsChange, selectedIds, onChange, disabled, compact, context }: SkillPickerProps) {
  const [items, setItems] = useState<AgentSkill[]>([]);
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const sessionKey = getCachedAuthSession()?.key;
    setLoading(true);
    void fetchAgentSkills(false, controller.signal).then(({ items }) => {
      if (controller.signal.aborted || getCachedAuthSession()?.key !== sessionKey) return;
      const enabled = items.filter(item => item.enabled && !item.memory);
      setItems(enabled);
      onItemsChange?.(enabled);
      setError("");
    }).catch((error) => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Skill 加载失败"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); onItemsChange?.([]); };
  }, [refresh, onItemsChange]);

  function toggle(id: string) {
    if (selectedIds.includes(id)) onChange(selectedIds.filter((value) => value !== id));
    else if (selectedIds.length < 5) onChange([...selectedIds, id]);
    else toast.error("最多同时选择 5 个 Skill");
  }

  return <>
    <Popover open={open} onOpenChange={setOpen}>
      <TooltipHint content={"Skill"}><span className={cn("inline-flex min-w-0 max-w-full", compact && "shrink-0")}><PopoverTrigger asChild><Button type="button" variant="ghost" size={compact ? "icon-sm" : "sm"} disabled={disabled} aria-label="创作技能" className={cn("relative", compact ? "shrink-0" : "min-w-0 shrink")}><PuzzlePieceIcon className="size-[18px] shrink-0" />{compact ? (selectedIds.length ? <Badge className="absolute -right-0.5 -top-0.5">{selectedIds.length}</Badge> : null) : <><span className="truncate">Skill{selectedIds.length ? ` · ${selectedIds.length}` : ""}</span><ChevronDown className="shrink-0" /></>}</Button></PopoverTrigger></span></TooltipHint>
      {open ? <PopoverContent className="w-[min(320px,calc(100vw-2rem))] overflow-hidden" side="top" align="start">
        <div className="mb-2 flex items-center justify-between"><span className="text-sm font-medium">创作 Skill</span><Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(false); setManage(true); }}><GearSixIcon  />管理</Button></div>
        <p className="mb-2 text-xs text-muted-foreground">最多选 5 个，优先采用所选创作规则。</p>
        {loading ? <LoadingState className="h-auto min-h-24 px-2 py-4" label="正在加载 Skill" /> : error ? <ErrorAlert><AlertDescription>{error}</AlertDescription><Button type="button" variant="ghost" size="sm" onClick={() => setRefresh((value) => value + 1)}>重试</Button></ErrorAlert> : null}
        <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden max-h-72 flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain"><div className="min-w-0"><div className="space-y-1">{items.map((skill) => <Toggle  key={skill.id} type="button" pressed={selectedIds.includes(skill.id)} onClick={() => toggle(skill.id)} className="flex w-full items-start text-left justify-start h-auto min-h-8 whitespace-normal py-2"><Check aria-hidden="true" className={selectedIds.includes(skill.id) ? "shrink-0" : "shrink-0 invisible"} /><span className="min-w-0"><span className="block text-sm">{skill.name}<span className="ml-2 text-[10px] text-muted-foreground">{skill.scope === "system" ? "系统" : "个人"}</span></span><span className="mt-0.5 block text-xs text-muted-foreground">{skill.description}</span></span></Toggle>)}</div></div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
        {!loading && !error && !items.length ? <EmptyState compact title="暂无可用 Skill" description="点击管理可新建或导入创作规则。" className="min-h-32 p-3" /> : null}
        {selectedIds.some((id) => !items.some((item) => item.id === id)) && !loading && !error ? <ErrorAlert className="mt-2"><AlertDescription>部分所选 Skill 已被移除或停用，请重新选择。</AlertDescription></ErrorAlert> : null}
        {selectedIds.length ? <Button type="button" variant="ghost" size="sm" className="mt-2 w-full" onClick={() => onChange([])}>清空选择</Button> : null}
      </PopoverContent> : null}
    </Popover>
    <SkillManager context={context} open={manage} onClose={() => { setManage(false); setRefresh((value) => value + 1); }} />
  </>;
}

const blankSkill = (): AgentSkillInput => ({ name: "", description: "", content: "", enabled: true, files: {} });

function SkillManager({ open, onClose, context }: { context?: SkillDraftContext; open: boolean; onClose: () => void }) {
  const admin = getCachedAuthSession()?.role === "admin";
  const [system, setSystem] = useState(false);
  const [items, setItems] = useState<AgentSkill[]>([]);
  const [editing, setEditing] = useState<AgentSkill | null>(null);
  const [draft, setDraft] = useState<AgentSkillInput>(blankSkill);
  const [editorOpen, setEditorOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [deleteID, setDeleteID] = useState("");
  const importRef = useRef<HTMLInputElement>(null);
  const attachmentRef = useRef<HTMLInputElement>(null);
  const mutationRef = useRef<AbortController | null>(null);
  const readEpochRef = useRef(0);
  const [reading, setReading] = useState(false);

  const [generating, setGenerating] = useState(false);

  async function generate(source: SkillSource) {
    if (!context || system || editorOpen || reading || mutationRef.current) return;
    const controller = new AbortController();
    const sessionKey = getCachedAuthSession()?.key;
    const isCurrent = () => getCachedAuthSession()?.key === sessionKey;
    mutationRef.current = controller;
    setGenerating(true);
    setBusy(true);
    try {
      const result = await generateSkillDraft(source, context, controller.signal, isCurrent);
      if (controller.signal.aborted || !isCurrent()) return;
      setEditing(null);
      setDraft(result);
      setEditorOpen(true);
    } catch (error) {
      if (!controller.signal.aborted && isCurrent()) toast.error(error instanceof Error ? error.message : "生成 Skill 草稿失败");
    } finally {
      mutationRef.current = null;
      setGenerating(false);
      setBusy(false);
    }
  }

  function invalidateRead() {
    readEpochRef.current += 1;
    setReading(false);
  }

  useEffect(() => {
    const cancel = () => { mutationRef.current?.abort(); readEpochRef.current += 1; };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, cancel);
    return () => { cancel(); window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, cancel); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetchAgentSkills(system, controller.signal).then(({ items }) => {
      if (!controller.signal.aborted) setItems(items.filter((item) => item.scope === (system ? "system" : "personal")));
    }).catch((error) => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Skill 加载失败"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, system, refresh]);

  async function mutate(operation: (signal: AbortSignal) => Promise<unknown>) {
    if (mutationRef.current || reading) return;
    invalidateRead();
    const controller = new AbortController();
    mutationRef.current = controller;
    const sessionKey = getCachedAuthSession()?.key;
    setBusy(true);
    try {
      await operation(controller.signal);
      if (controller.signal.aborted || getCachedAuthSession()?.key !== sessionKey) return;
      setEditorOpen(false); setDeleteID(""); setRefresh((value) => value + 1);
      toast.success("更改已保存");
    } catch (error) {
      if (!controller.signal.aborted && getCachedAuthSession()?.key === sessionKey) toast.error(error instanceof Error ? error.message : "Skill 操作失败");
    } finally {
      if (mutationRef.current === controller) { mutationRef.current = null; setBusy(false); }
    }
  }

  async function importMarkdown(file: File | undefined) {
    if (!file) return;
    if (!/\.md$/i.test(file.name) || file.size > 128 * 1024) return toast.error("请选择 128 KiB 以内的 Markdown 文件");
    const sessionKey = getCachedAuthSession()?.key;
    const epoch = ++readEpochRef.current;
    setReading(true);
    try {
      const content = await file.text();
      if (readEpochRef.current !== epoch || getCachedAuthSession()?.key !== sessionKey) return;
      setEditing(null); setDraft({ ...blankSkill(), name: file.name.replace(/\.md$/i, ""), content }); setEditorOpen(true);
    } catch { if (readEpochRef.current === epoch) toast.error("文件读取失败"); }
    finally { if (readEpochRef.current === epoch) setReading(false); }
  }

  async function addAttachments(files: FileList | null) {
    if (!files || !system || !editorOpen) return;
    const sessionKey = getCachedAuthSession()?.key;
    const epoch = ++readEpochRef.current;
    setReading(true);
    try {
      const entries = await Promise.all(Array.from(files).map(async (file) => {
        if (!/\.(md|txt)$/i.test(file.name) || file.size > 128 * 1024) throw new Error("附属文件必须是 128 KiB 以内的 Markdown 或文本");
        return [`references/${file.name}`, await file.text()] as const;
      }));
      if (readEpochRef.current !== epoch || getCachedAuthSession()?.key !== sessionKey) return;
      const nextFiles = { ...draft.files, ...Object.fromEntries(entries) };
      if (Object.keys(nextFiles).length > 30 || new TextEncoder().encode(draft.content + Object.values(nextFiles).join("")).length > 512 * 1024) throw new Error("附属文件最多 30 个，Skill 总大小最多 512 KiB");
      setDraft((current) => ({ ...current, files: nextFiles }));
    } catch (error) { if (readEpochRef.current === epoch) toast.error(error instanceof Error ? error.message : "附属文件读取失败"); }
    finally { if (readEpochRef.current === epoch) setReading(false); }
  }

  return <Dialog open={open} onOpenChange={(value) => { if (!value && !busy) { invalidateRead(); setEditorOpen(false); setDeleteID(""); onClose(); } }}>
    {open ? <DialogContent className="w-[min(94vw,768px)] sm:max-w-none">
      <DialogHeader><DialogTitle>Skill 管理</DialogTitle><DialogDescription>启用的个人记忆自动用于各项目的内置画布创作，最多 10 条。Skill 需手动选择。候选经你审核启用后生效。</DialogDescription></DialogHeader><ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
      <div className="flex flex-wrap items-center gap-2">
        <Toggle type="button"  pressed={!system} disabled={busy} onClick={() => { invalidateRead(); setSystem(false); setEditorOpen(false); setDeleteID(""); }}>个人</Toggle>
        {admin ? <Toggle type="button"  pressed={system} disabled={busy} onClick={() => { invalidateRead(); setSystem(true); setEditorOpen(false); setDeleteID(""); }}>系统</Toggle> : null}
        <Button type="button" variant="outline" disabled={busy} onClick={() => { invalidateRead(); setEditing(null); setDraft(blankSkill()); setEditorOpen(true); }}><Plus />新建</Button>
        {!system ? <Button type="button" variant="outline" disabled={busy} onClick={() => { invalidateRead(); setEditing(null); setDraft({ ...blankSkill(), memory: true }); setEditorOpen(true); }}>新建记忆</Button> : null}
        <Button type="button" variant="outline" disabled={busy} onClick={() => importRef.current?.click()}><Upload />导入 Markdown</Button>
        {context && !system && !editorOpen ? generating ?
          <Button type="button" variant="outline" onClick={() => mutationRef.current?.abort()}><Spinner />停止生成</Button>
          : <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" variant="outline" disabled={busy || reading}>生成草稿<ChevronDown /></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem disabled={!context.messages.some(message => message.role === "user")} onSelect={() => void generate("conversation")}>从当前对话生成</DropdownMenuItem>
              <DropdownMenuItem disabled={!context.nodes.length} onSelect={() => void generate("canvas")}>从当前画布生成</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu> : null}
        <input ref={importRef} type="file" accept=".md,text/markdown" hidden onChange={(event) => { void importMarkdown(event.target.files?.[0]); event.target.value = ""; }} />
      </div>
      {reading ? <LoadingState compact label="正在读取文件…" /> : null}
      {editorOpen ? <FieldSet disabled={busy || reading} className="space-y-3">
        <LabeledField className="grid gap-1 text-sm" label={<span>名称（必填）</span>}>{(fieldId) => <><Input id={fieldId} required value={draft.name} maxLength={80} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></>}</LabeledField>
        <LabeledField className="grid gap-1 text-sm" label={<span>说明</span>}>{(fieldId) => <><Input id={fieldId} value={draft.description} maxLength={500} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></>}</LabeledField>
        <LabeledField className="grid gap-1 text-sm" label={draft.memory ? "个人记忆（必填，最多 320 字）" : "创作规则（必填）"}>{(fieldId) => <><Textarea id={fieldId} required aria-label={draft.memory ? "个人记忆" : "创作规则"} maxLength={draft.memory ? 320 : undefined} value={draft.content} className="min-h-40 sm:min-h-64" rows={8} onChange={(event) => setDraft({ ...draft, content: event.target.value })} placeholder={draft.memory ? "例如，产品海报默认使用竖版构图。" : "描述适用场景、创作步骤、输出格式和约束。"} /></>}</LabeledField>
        {editing?.candidate ? <p className="text-sm">这是 Agent 提取的候选。请先检查内容，移除项目专属信息，再决定是否启用。</p> : null}
        {editing?.suggestion ? <Card className="gap-2 p-3">
          <p className="text-sm font-medium">Agent 修改建议</p>
          <p className="whitespace-pre-wrap break-words text-sm">{editing.suggestion}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setDraft({ ...draft, content: editing.suggestion ?? draft.content })}>将建议填入正文</Button>
          <p className="text-xs text-muted-foreground">保存后以编辑框内容为准，并清除此建议。</p>
        </Card> : null}
        {editing?.previous ? <div className="space-y-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setDraft({ ...draft, ...editing.previous })}>恢复上一版到编辑框</Button>
          <p className="text-xs text-muted-foreground">保存后生效，只保留上一版。</p>
        </div> : null}
        <Label className="flex items-center gap-2 text-sm"><Checkbox checked={draft.enabled} onCheckedChange={(checked) => setDraft({ ...draft, enabled: checked === true })} />启用</Label>
        {system ? <div className="space-y-2"><Button type="button" variant="outline" size="sm" onClick={() => attachmentRef.current?.click()}><FilePlus2 />添加附属文件</Button><input ref={attachmentRef} type="file" accept=".md,.txt" multiple hidden onChange={(event) => { void addAttachments(event.target.files); event.target.value = ""; }} /><p className="text-xs text-muted-foreground">在创作规则中引用下面的相对路径，Agent 会按需读取。</p><AttachmentGroup className="flex-wrap overflow-x-visible">{Object.keys(draft.files || {}).map((path) => <Attachment key={path} size="sm" className="w-full">
          <AttachmentMedia><FileText /></AttachmentMedia><AttachmentContent><AttachmentTitle data-tooltip={path}>{path}</AttachmentTitle></AttachmentContent>
          <AttachmentActions><AttachmentAction aria-label={`移除 ${path}`} disabled={busy || reading} onClick={() => setDraft((current) => ({ ...current, files: Object.fromEntries(Object.entries(current.files || {}).filter(([key]) => key !== path)) }))}><X /></AttachmentAction></AttachmentActions>
        </Attachment>)}</AttachmentGroup></div> : null}
      </FieldSet> : <div className="space-y-2">
        {loading ? <LoadingState className="h-auto" label="正在加载 Skill" /> : error ? <ErrorAlert><AlertDescription>{error}</AlertDescription><Button type="button" variant="ghost" onClick={() => setRefresh((value) => value + 1)}>重试</Button></ErrorAlert> : !items.length ? <EmptyState compact title="暂无 Skill" description="可以新建或导入 Markdown。" /> : items.map((skill) => (
          <Card key={skill.id} className="gap-2 p-3">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-words text-sm font-medium">{skill.name}</span>
                  {skill.memory ? <Badge variant="secondary">个人记忆</Badge> : null}
                  {skill.candidate || skill.suggestion ? <Badge variant="outline">{skill.candidate ? "待审核" : "有修改建议"}</Badge> : !skill.enabled ? <Badge variant="outline">已停用</Badge> : null}
                </div>
                <p className="line-clamp-2 break-words text-xs text-muted-foreground">{skill.memory || skill.candidate ? skill.content : skill.description}</p>
              </div>
              <Button type="button" size="icon" variant="ghost" disabled={busy} aria-label={`编辑 ${skill.name}`} onClick={() => {
                invalidateRead();
                setEditing(skill);
                setDraft({ name: skill.name, description: skill.description, content: skill.content, enabled: skill.enabled, memory: skill.memory, files: skill.files || {} });
                setEditorOpen(true);
              }}><Pencil /></Button>
              <Button type="button" size="icon" variant="ghost" disabled={busy} aria-label={`删除 ${skill.name}`} onClick={() => setDeleteID(skill.id)}><Trash2 /></Button>
            </div>
          </Card>
        ))}
      </div>}
      {editorOpen ? <DialogFooter>
        <Button type="button" variant="outline" disabled={busy || reading} onClick={() => { invalidateRead(); setEditorOpen(false); }}>取消</Button>
        <Button type="button" disabled={busy || reading || !draft.name.trim() || !draft.content.trim()} aria-busy={busy} onClick={() => void mutate((signal) => saveAgentSkill({ ...draft, revision: editing?.revision }, editing?.id, system, signal))}>{busy ? <Spinner /> : <Check />}保存</Button>
      </DialogFooter> : null}
    </ScrollArea>
    <ConfirmDialog
      open={Boolean(deleteID)}
      onOpenChange={(open) => { if (!open) setDeleteID(""); }}
      title={items.find((item) => item.id === deleteID)?.memory ? "删除个人记忆？" : "删除 Skill？"}
      description="删除后，该条目、修改建议和上一版都会移除，已有对话记录不变。"
      confirmLabel="删除"
      destructive
      busy={busy}
      onConfirm={() => {
        const skill = items.find((item) => item.id === deleteID);
        if (skill) void mutate((signal) => deleteAgentSkill(skill, signal));
      }}
    />
    </DialogContent> : null}
  </Dialog>;
}
