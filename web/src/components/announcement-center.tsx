"use client";

import { Spinner } from "@/components/ui/spinner";

import { Badge } from "@/components/ui/badge";

import { TooltipHint } from "@/components/ui/tooltip";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BellSimpleIcon as Bell } from "@phosphor-icons/react/dist/csr/BellSimple";
import { BellSimpleSlashIcon as BellOff } from "@phosphor-icons/react/dist/csr/BellSimpleSlash";
import { CalendarDotsIcon as CalendarClock } from "@phosphor-icons/react/dist/csr/CalendarDots";
import { CaretRightIcon as ChevronRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { BellSimpleIcon } from "@phosphor-icons/react/dist/csr/BellSimple";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  fetchAnnouncementPreferences,
  fetchAnnouncements,
  updateAnnouncementPreferences,
  type Announcement,
  type AnnouncementPreferences,
} from "@/lib/api";
import { ANNOUNCEMENTS_UPDATED_EVENT } from "@/lib/announcement-events";
import {
  AnnouncementLoadLifecycle,
  loadAnnouncementSnapshot,
  mergeAnnouncementPreferenceMutation,
  type AnnouncementPreferenceMutation,
} from "@/lib/announcement-lifecycle";
import { ScopedMutationLifecycle } from "@/lib/scoped-mutation-lifecycle";
import { cn } from "@/lib/utils";

const emptyPreferences: AnnouncementPreferences = {
  seen_versions: [],
  permanent_versions: [],
  snoozed_dates: {},
};
const ANNOUNCEMENT_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

function announcementVersion(item: Announcement) {
  return `${item.id}:${item.updated_at}`;
}

function uniqueAnnouncements(items: Announcement[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const version = announcementVersion(item);
    if (seen.has(version)) return false;
    seen.add(version);
    return true;
  });
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function announcementTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AnnouncementCenter({ className, sessionKey, side }: { className?: string; sessionKey: string; side: "right" | "bottom" }) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [preferences, setPreferences] = useState<AnnouncementPreferences>(emptyPreferences);
  const [isLoaded, setIsLoaded] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isAutomaticPrompt, setIsAutomaticPrompt] = useState(false);
  const [selected, setSelected] = useState<Announcement | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const lifecycleRef = useRef(new AnnouncementLoadLifecycle(sessionKey));
  const preferenceMutationLifecycleRef = useRef<ScopedMutationLifecycle | null>(null);
  const loadPromiseRef = useRef<{ promise: Promise<void>; sessionKey: string } | null>(null);
  lifecycleRef.current.activateSession(sessionKey);
  if (!preferenceMutationLifecycleRef.current) {
    preferenceMutationLifecycleRef.current = new ScopedMutationLifecycle(sessionKey);
  } else {
    preferenceMutationLifecycleRef.current.activateSession(sessionKey);
  }

  const load = useCallback((force = false) => {
    const inFlight = loadPromiseRef.current;
    if (inFlight?.sessionKey === sessionKey) return inFlight.promise;
    if (!force && !lifecycleRef.current.shouldLoad(sessionKey, Date.now(), ANNOUNCEMENT_REFRESH_INTERVAL_MS)) {
      return Promise.resolve();
    }
    const token = lifecycleRef.current.beginLoad(sessionKey);
    const request = loadAnnouncementSnapshot(fetchAnnouncements, fetchAnnouncementPreferences).then((snapshot) => {
      if (!lifecycleRef.current.completeLoad(token, Date.now())) return;
      setAnnouncements(Array.isArray(snapshot.announcements.items) ? uniqueAnnouncements(snapshot.announcements.items) : []);
      setPreferences(snapshot.preferences.preferences || emptyPreferences);
      setIsLoaded(true);
    }).catch(() => undefined).finally(() => {
      if (loadPromiseRef.current?.promise === request) loadPromiseRef.current = null;
    });
    loadPromiseRef.current = { promise: request, sessionKey };
    return request;
  }, [sessionKey]);

  const mutatePreferences = useCallback(async (mutation: AnnouncementPreferenceMutation) => {
    const token = preferenceMutationLifecycleRef.current!.begin(mutation.version);
    lifecycleRef.current.invalidateLoads(token.sessionKey);
    try {
      const data = await updateAnnouncementPreferences(mutation.version, mutation.action, mutation.localDate || "");
      const decision = preferenceMutationLifecycleRef.current!.complete(token, true);
      if (decision.current) {
        lifecycleRef.current.invalidateLoads(token.sessionKey);
        setPreferences((current) => mergeAnnouncementPreferenceMutation(current, data.preferences, mutation));
      }
      return { current: decision.current, error: null };
    } catch (error) {
      const decision = preferenceMutationLifecycleRef.current!.complete(token, false);
      return { current: decision.current, error };
    }
  }, []);

  useEffect(() => {
    const loadLifecycle = lifecycleRef.current;
    const preferenceMutationLifecycle = preferenceMutationLifecycleRef.current;
    loadLifecycle.activateSession(sessionKey);
    preferenceMutationLifecycle?.activateSession(sessionKey);
    setAnnouncements([]);
    setPreferences(emptyPreferences);
    setIsLoaded(false);
    setPopoverOpen(false);
    setDialogOpen(false);
    setIsAutomaticPrompt(false);
    setIsUpdating(false);
    setSelected(null);
    void load(true);
    const handleAnnouncementsUpdated = () => void load(true);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener(ANNOUNCEMENTS_UPDATED_EVENT, handleAnnouncementsUpdated);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, ANNOUNCEMENT_REFRESH_INTERVAL_MS);
    return () => {
      window.removeEventListener(ANNOUNCEMENTS_UPDATED_EVENT, handleAnnouncementsUpdated);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearInterval(refreshTimer);
      loadLifecycle.deactivateSession(sessionKey);
      preferenceMutationLifecycle?.deactivateSession(sessionKey);
      if (loadPromiseRef.current?.sessionKey === sessionKey) loadPromiseRef.current = null;
    };
  }, [load, sessionKey]);

  const seenVersions = useMemo(() => new Set(preferences.seen_versions || []), [preferences.seen_versions]);
  const permanentVersions = useMemo(
    () => new Set(preferences.permanent_versions || []),
    [preferences.permanent_versions],
  );
  const unreadCount = announcements.filter((item) => !seenVersions.has(announcementVersion(item))).length;

  useEffect(() => {
    if (!isLoaded || !lifecycleRef.current.consumeAutomaticPrompt(sessionKey)) {
      return;
    }
    const today = localDateKey();
    const candidate = announcements.find((item) => {
      const version = announcementVersion(item);
      return !permanentVersions.has(version) && preferences.snoozed_dates?.[version] !== today;
    });
    if (!candidate) {
      return;
    }
    setSelected(candidate);
    setIsAutomaticPrompt(true);
    setDialogOpen(true);
    const version = announcementVersion(candidate);
    if (!seenVersions.has(version)) {
      void mutatePreferences({ version, action: "seen" });
    }
  }, [announcements, isLoaded, mutatePreferences, permanentVersions, preferences.snoozed_dates, seenVersions, sessionKey]);

  const handlePopoverOpenChange = (open: boolean) => {
    setPopoverOpen(open);
    if (open) void load();
  };

  const openAnnouncement = (item: Announcement) => {
    setSelected(item);
    setIsAutomaticPrompt(false);
    setPopoverOpen(false);
    setDialogOpen(true);
    const version = announcementVersion(item);
    if (!seenVersions.has(version)) {
      void mutatePreferences({ version, action: "seen" });
    }
  };

  const closeAutomaticPrompt = async (action: "today" | "forever") => {
    if (!selected || isUpdating) {
      return;
    }
    setIsUpdating(true);
    const result = await mutatePreferences({
      version: announcementVersion(selected),
      action,
      localDate: action === "today" ? localDateKey() : "",
    });
    if (!result.current) return;
    setIsUpdating(false);
    if (result.error) {
      toast.error(result.error instanceof Error ? result.error.message : "保存公告偏好失败");
      return;
    }
    setIsAutomaticPrompt(false);
    setDialogOpen(false);
  };

  const handleDialogOpenChange = (open: boolean) => {
    if (open) {
      setDialogOpen(true);
      return;
    }
    if (isAutomaticPrompt) {
      void closeAutomaticPrompt("today");
      return;
    }
    setDialogOpen(false);
  };

  return (
    <>
      <Popover open={popoverOpen} onOpenChange={handlePopoverOpenChange}>
        <TooltipHint content={"系统公告"}><span className="inline-flex shrink-0"><PopoverTrigger asChild><Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn("relative", className)}
            aria-label={unreadCount > 0 ? `系统公告，${unreadCount} 条未读` : "系统公告"}
          >
            <BellSimpleIcon weight={popoverOpen ? "fill" : "regular"} className="size-5.5 dark:text-white" aria-hidden="true" />
            {unreadCount > 0 ? (
              <Badge variant="secondary" className="absolute -top-1 -right-1 inline-flex min-w-4 items-center justify-center">
                {unreadCount > 9 ? "9+" : unreadCount}
              </Badge>
            ) : null}
          </Button></PopoverTrigger></span></TooltipHint>
        <PopoverContent
          side={side}
          align="end"
          collisionPadding={8}
          sideOffset={8}
          className="w-[min(calc(100vw-1.5rem),360px)] overflow-hidden"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-border bg-muted/15 px-4 py-3">
            <div className="text-sm font-semibold text-foreground">系统公告</div>
            <div className="text-xs text-muted-foreground">{announcements.length} 条</div>
          </div>
          <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden max-h-[min(420px,65dvh)] flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain"><div className="min-w-0">
            {!isLoaded ? (
              <LoadingState label="正在加载公告" className="min-h-40" />
            ) : announcements.length === 0 ? (
              <EmptyState compact icon={Bell} title="暂无公告" description="新的系统消息会显示在这里" />
            ) : (
              announcements.map((item) => {
                const version = announcementVersion(item);
                const unread = !seenVersions.has(version);
                return (
                  <Button variant="outline"
                    key={version}
                    type="button"
                    className="group flex w-full items-start text-left transition justify-start h-auto min-h-8 whitespace-normal py-2"
                    onClick={() => openAnnouncement(item)}
                  >
                    <span
                      className={cn("mt-1.5 size-2 shrink-0 rounded-full", unread ? "bg-primary" : "bg-border")}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={cn("line-clamp-2 break-words text-sm leading-6 text-foreground", unread && "font-semibold")}>{item.title}</span>
                      <span className="mt-1 block text-[11px] text-muted-foreground">{unread ? "未读 · " : ""}{announcementTime(item.updated_at)}</span>
                      <span className="mt-1 line-clamp-2 break-words text-xs leading-5 text-muted-foreground">{item.content}</span>
                    </span>
                    <ChevronRight className="mt-2 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
                  </Button>
                );
              })
            )}
          </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
        </PopoverContent>
      </Popover>

      <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent className="w-[min(92vw,520px)] sm:max-w-none">
          <DialogHeader>
            <DialogTitle>{selected?.title || "系统公告"}</DialogTitle>
            <DialogDescription>
              系统公告{selected?.updated_at ? ` · ${announcementTime(selected.updated_at)}` : ""}
            </DialogDescription>
          </DialogHeader><ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
          <div className="whitespace-pre-wrap text-sm leading-7 text-foreground [overflow-wrap:anywhere]">
            {selected?.content || ""}
          </div>
          </ScrollArea><DialogFooter className="sm:justify-end">
            {isAutomaticPrompt ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isUpdating}
                  onClick={() => void closeAutomaticPrompt("today")}
                >
                  <CalendarClock  />
                  今日关闭
                </Button>
                <Button
                  type="button"
                  disabled={isUpdating}
                  onClick={() => void closeAutomaticPrompt("forever")}
                >
                  {isUpdating ? <Spinner /> : <BellOff  />}
                  永久关闭
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                关闭
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
