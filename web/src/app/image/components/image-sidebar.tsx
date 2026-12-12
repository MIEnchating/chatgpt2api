"use client";

import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { Badge } from "@/components/ui/badge";
import { Item } from "@/components/ui/item";

import { DownloadSimpleIcon as Download } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { ClockCounterClockwiseIcon as History } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { ChatCircleDotsIcon as SquarePen } from "@phosphor-icons/react/dist/csr/ChatCircleDots";
import { MagnifyingGlassIcon as Search } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { PushPinIcon as Pin } from "@phosphor-icons/react/dist/csr/PushPin";
import { DotsThreeIcon as MoreHorizontal } from "@phosphor-icons/react/dist/csr/DotsThree";
import { PencilSimpleIcon as Pencil } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { ListChecksIcon as ListChecks } from "@phosphor-icons/react/dist/csr/ListChecks";
import { useMemo, useState } from "react";
import { useAppMeta } from "@/lib/use-app-meta";
import { resolveSiteIconSrc } from "@/lib/app-meta";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { TooltipButton } from "@/components/ui/tooltip";

import { useHistoryDownload } from "@/app/image/use-history-download";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchInput } from "@/components/ui/search-input";
import {
  getImageConversationStats,
  type ImageConversation,
} from "@/store/image-conversations";

type ImageSidebarProps = {
  conversations: ImageConversation[];
  isLoadingHistory: boolean;
  historyError: string;
  onRetryHistory: () => void;
  isLoadingMoreHistory: boolean;
  hasMoreHistory: boolean;
  selectedConversationId: string | null;
  onCreateDraft: () => void;
  onClearHistory: () => void | Promise<void>;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void | Promise<void>;
  onLoadMore: () => void | Promise<void>;
  pinnedIds: string[];
  unreadIds: string[];
  onTogglePin: (id: string) => void;
  onRenameConversation: (id: string) => void;
  hideActionButtons?: boolean;
};

export function ImageSidebar({
  conversations,
  isLoadingHistory,
  historyError,
  onRetryHistory,
  isLoadingMoreHistory,
  hasMoreHistory,
  selectedConversationId,
  onCreateDraft,
  onClearHistory,
  onSelectConversation,
  onDeleteConversation,
  onLoadMore,
  pinnedIds,
  unreadIds,
  onTogglePin,
  onRenameConversation,
  hideActionButtons = false,
}: ImageSidebarProps) {
  const appMeta = useAppMeta();
  const [searchOpen, setSearchOpen] = useState(false);
  const batch = useHistoryDownload(conversations);
  const [query, setQuery] = useState("");
  const pinOrder = useMemo(() => new Map(pinnedIds.map((id, index) => [id, index])), [pinnedIds]);
  const unreadSet = useMemo(() => new Set(unreadIds), [unreadIds]);
  const sortedConversations = useMemo(() => [...conversations]
    .sort((a, b) => (pinOrder.get(a.id) ?? Infinity) - (pinOrder.get(b.id) ?? Infinity)), [conversations, pinOrder]);
  const search = query.trim().toLocaleLowerCase();
  const visibleConversations = useMemo(() => search
    ? sortedConversations.filter((conversation) => conversation.title.toLocaleLowerCase().includes(search))
    : sortedConversations, [search, sortedConversations]);
  const selectedVisibleCount = visibleConversations.filter((conversation) => batch.selected.has(conversation.id)).length;
  const allVisibleSelected = visibleConversations.length > 0 && selectedVisibleCount === visibleConversations.length;
  return (
    <aside aria-label="创作会话" className="h-full min-h-0">
      <div className="flex h-full min-h-0 flex-col gap-2">
        <div className="flex min-h-10 items-center gap-1">
          <div className="flex min-w-0 flex-1 items-center gap-2 px-1.5">
            <img src={resolveSiteIconSrc(appMeta.site_icon_url)} alt="" aria-hidden="true" className="size-7 shrink-0 object-contain" />
            <span className="truncate text-base font-semibold">{appMeta.app_title}</span>
          </div>
          <TooltipButton tooltip="搜索会话" aria-label="搜索会话" aria-expanded={searchOpen} onClick={() => { setSearchOpen((open) => !open); setQuery(""); }}><Search className="size-5" /></TooltipButton>
        </div>
        {!hideActionButtons && (
          <Button variant="outline" className="mb-1 w-full justify-start" onClick={onCreateDraft}>
            <SquarePen />
            新建对话
          </Button>
        )}

        {searchOpen ? <SearchInput containerClassName="h-10" value={query} onValueChange={setQuery} placeholder="搜索已加载的会话" /> : null}
        {batch.selecting ? (
          <div role="toolbar" aria-label="会话批量操作" className="flex min-h-8 items-center gap-1 px-1">
            <Label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                aria-label="全选当前列表"
                checked={allVisibleSelected ? true : selectedVisibleCount > 0 ? "indeterminate" : false}
                disabled={batch.busy || visibleConversations.length === 0}
                onCheckedChange={() => batch.setSelected((current) => {
                  const next = new Set(current);
                  for (const conversation of visibleConversations) {
                    if (allVisibleSelected) next.delete(conversation.id);
                    else next.add(conversation.id);
                  }
                  return next;
                })}
              />
              {batch.busy ? <Spinner aria-label="正在打包" /> : null}
              <span aria-live="polite" className="truncate">{batch.busy ? "正在打包…" : `已选 ${batch.selected.size} 个会话`}</span>
            </Label>
            <TooltipButton tooltip="下载所选会话" aria-label="下载所选会话" disabled={batch.busy || batch.selected.size === 0} onClick={() => void batch.download()}><Download /></TooltipButton>
            <TooltipButton tooltip={batch.busy ? "取消下载" : "退出选择"} aria-label={batch.busy ? "取消下载" : "退出选择"} onClick={() => {
              if (batch.busy) { batch.cancel(); return; }
              batch.setSelecting(false);
              batch.setSelected(new Set());
            }}>
              <X />
            </TooltipButton>
          </div>
        ) : (
          <div className="flex min-h-8 items-center justify-between gap-2 px-1">
            <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
              <span>最近会话</span>
              <Badge variant="secondary" className="tabular-nums">{conversations.length}</Badge>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="会话管理" disabled={conversations.length === 0}><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="right" className="w-40">
                <DropdownMenuItem onSelect={() => { batch.setSelecting(true); batch.setSelected(new Set()); }}><ListChecks />批量下载</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => void onClearHistory()}><Trash2 />清空会话记录</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
        <ScrollArea className="-mx-3 flex-1" contentClassName="pl-3" onWheel={(event) => { event.stopPropagation(); }}>
          <div className="flex min-h-full flex-col gap-1">
            {historyError ? <EmptyState compact role="alert" title="会话记录读取失败" description={historyError} className="min-h-0 px-2 py-4" action={<Button variant="outline" size="sm" onClick={onRetryHistory}>重试读取</Button>} /> : null}
            {isLoadingHistory ? (
              <LoadingState compact className="justify-start px-2 py-3" label="正在读取会话记录" />
            ) : conversations.length === 0 ? (
              !historyError ? <EmptyState compact icon={History} title="还没有创作记录" description="从一个想法开始，你的创作会保存在这里。" className="px-4 py-10" /> : null
            ) : (
              <>
              {visibleConversations.length === 0 ? <EmptyState compact title="没有匹配的会话" className="min-h-0 px-2 py-5" action={<Button variant="link" size="sm" onClick={() => setQuery("")}>清除搜索</Button>} /> : null}
              {visibleConversations.map((conversation) => {
                const active = conversation.id === selectedConversationId;
                const stats = getImageConversationStats(conversation);
                const busy = stats.running + stats.queued > 0;
                const pinned = pinOrder.has(conversation.id);
                const unread = unreadSet.has(conversation.id) && !active;
                return (
                  <Item
                    key={conversation.id}
                    size="xs"
                    className="flex-nowrap gap-1 py-0 pr-1 pl-0"
                    data-conversation-id={conversation.id}
                    data-item-surface
                    data-current={!batch.selecting && active}
                    data-selected={batch.selecting && batch.selected.has(conversation.id)}
                  >
                    {batch.selecting ? <Checkbox
                      aria-label={`选择会话：${conversation.title}`}
                      checked={batch.selected.has(conversation.id)}
                      disabled={batch.busy}
                      onCheckedChange={() => batch.toggle(conversation.id)}
                      className="ml-2.5"
                    /> : null}
                    <Button variant="ghost"
                      type="button"
                      data-item-action
                      onClick={() => { if (batch.selecting) batch.toggle(conversation.id); else onSelectConversation(conversation.id); }}
                      disabled={batch.busy}
                      aria-current={active ? "true" : undefined}
                      className="h-9 min-w-0 flex-1 justify-start gap-1.5 px-2 text-left font-normal"
                    >
                      <span className="min-w-0 flex-1 truncate" title={conversation.title}>{conversation.title}</span>
                    </Button>
                    {busy || unread ? <span className="pointer-events-none flex shrink-0 items-center">
                      {busy ? <Spinner aria-label="任务处理中" className="size-3.5 motion-reduce:animate-none" /> : <span role="status" aria-label="任务已完成，未查看" className="size-2 rounded-full bg-current" />}
                    </span> : null}
                    {!batch.selecting ? (
                      <div className="flex shrink-0 items-center [@media(hover:hover)]:[&>button:not([aria-pressed=true])]:opacity-0 group-hover/item:[&>button]:opacity-100 group-focus-within/item:[&>button]:opacity-100 [&>button[data-state=open]]:opacity-100">
                        <Button type="button" variant="ghost" size="icon-xs" aria-label={`${pinned ? "取消置顶" : "置顶"}会话：${conversation.title}`} aria-pressed={pinned} onClick={() => onTogglePin(conversation.id)}>
                          <Pin />
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon-xs" aria-label={`更多操作：${conversation.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="start" side="right" className="w-40">
                            <DropdownMenuItem onSelect={() => onRenameConversation(conversation.id)}><Pencil />重命名</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onTogglePin(conversation.id)}><Pin />{pinned ? "取消置顶" : "置顶"}</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => void onDeleteConversation(conversation.id)}><Trash2 />删除</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    ) : null}
                  </Item>
                );
              })}
              {hasMoreHistory ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="mt-1 shrink-0"
                  disabled={isLoadingMoreHistory}
                  onClick={() => void onLoadMore()}
                >
                  {isLoadingMoreHistory ? <Spinner /> : null}
                  {isLoadingMoreHistory ? "正在加载" : "加载更多"}
                </Button>
              ) : null}
              </>
            )}
          </div>
        </ScrollArea>
      </div>
    </aside>
  );
}
