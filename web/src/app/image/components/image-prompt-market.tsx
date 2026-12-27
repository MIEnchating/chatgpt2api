"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { PromptMarketSkeleton } from "./prompt-market-skeleton";

import { Spinner } from "@/components/ui/spinner";

import { ErrorAlert } from "@/components/error-alert";

import { Card } from "@/components/ui/card";
import { ManagementPanel } from "@/components/management-page";
import { Badge } from "@/components/ui/badge";

import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaretDownIcon as ChevronDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon as ChevronUp } from "@phosphor-icons/react/dist/csr/CaretUp";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FolderPlusIcon as FolderPlus } from "@phosphor-icons/react/dist/csr/FolderPlus";
import { ImagesIcon as Images } from "@phosphor-icons/react/dist/csr/Images";
import { PageErrorContent, PageErrorRetry } from "@/components/page-error";
import { MagnifyingGlassIcon as Search } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { SquareIcon } from "@phosphor-icons/react/dist/csr/Square";
import { StarIcon as Star } from "@phosphor-icons/react/dist/csr/Star";
import { toast } from "sonner";

import {
  DEFAULT_PROMPT_MARKET_SOURCES,
  fetchPromptMarketPrompts,
  normalizePromptMarketSources,
  preparePromptMarketEntries,
  searchPromptMarketEntries,
  type BananaPrompt,
  type PromptMarketEntry,
  type PromptMarketSourceId,
} from "@/app/image/banana-prompts";
import { fetchPromptSourcesConfig } from "@/lib/api";
import {
  createPromptFavorite,
  deletePromptFavorite,
  fetchPromptFavorites,
  promptFavoriteKey,
  promptFavoriteRecordKey,
  promptFavoriteToBananaPrompt,
  type PromptFavorite,
} from "@/app/image/prompt-favorites";
import type { PromptApplication } from "@/app/prompt-library/prompt-handoff";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { hasPromptPreview } from "../prompt-preview-file";
import { PromptFavoriteRequestLifecycle } from "@/app/image/prompt-favorite-request-lifecycle";
import { PromptMarketSourceAlert } from "./prompt-market-source-alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from "@/components/ui/combobox";
import { SearchInput } from "@/components/ui/search-input";
import { cn } from "@/lib/utils";
import { CodeBlockCopyButton } from "@/components/ui/code-block";
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { TooltipButton, TooltipHint } from "@/components/ui/tooltip";

type PromptMarketSourceFilter = "all" | PromptMarketSourceId;
type PromptMarketFavoriteFilter = "all" | "favorites";

type ImagePromptMarketProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imagePicker?: {
    target: "首帧" | "尾帧" | "参考图";
    onPick: (prompt: BananaPrompt) => void | Promise<void>;
  };
  destination?: string;
  referenceError?: (count: number) => string;
  onApplyPrompt: (selection: PromptApplication) => void | Promise<void>;
  onSavePrompt?: (prompt: BananaPrompt) => void | Promise<void>;
  presentation?: "dialog" | "page";
  initialSource?: string;
};

const INITIAL_VISIBLE_COUNT = 60;
const VISIBLE_COUNT_STEP = 60;
function PromptPreviewImage({ prompt, className, fill = false }: { prompt: BananaPrompt; className: string; fill?: boolean }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth > 0) setLoaded(true);
  }, []);

  if (failed || !hasPromptPreview(prompt)) {
    return (
      <div className={cn("flex min-h-40 w-full flex-col items-center justify-center gap-2 bg-muted text-muted-foreground", fill ? "h-full" : "aspect-[4/5]")}>
        <Images className="size-8" aria-hidden="true" />
        <span className="text-xs">暂无预览</span>
      </div>
    );
  }

  return (
    <div aria-busy={!loaded} className={cn("relative w-full overflow-hidden", fill ? "h-full" : !loaded && "aspect-[4/5]")}>
      {!loaded ? <Skeleton aria-hidden="true" className="absolute inset-0 size-full motion-reduce:animate-none" /> : null}
      <img
        ref={imageRef}
        src={prompt.preview}
        alt={prompt.title}
        loading="lazy"
        decoding="async"
        className={cn(className, "transition-opacity duration-300 motion-reduce:transition-none", loaded ? "opacity-100" : "absolute inset-0 opacity-0")}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </div>
  );
}

export function ImagePromptMarket({ imagePicker, destination, referenceError, open, onOpenChange, onApplyPrompt, onSavePrompt, presentation = "dialog", initialSource }: ImagePromptMarketProps) {
  const [prompts, setPrompts] = useState<BananaPrompt[]>([]);
  const [sourceConfigs, setSourceConfigs] = useState(DEFAULT_PROMPT_MARKET_SOURCES);
  const [favoriteItems, setFavoriteItems] = useState<PromptFavorite[]>([]);
  const [isLoading, setIsLoading] = useState(open);
  const [isLoadingFavorites, setIsLoadingFavorites] = useState(open);
  const [error, setError] = useState("");
  const [promptReloadKey, setPromptReloadKey] = useState(0);
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const loadedPromptKey = useRef<number | null>(null);
  const [favoriteError, setFavoriteError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [favoriteFilter, setFavoriteFilter] = useState<PromptMarketFavoriteFilter>("all");
  const [tagFilters, setTagFilters] = useState<string[]>([]);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [source, setSource] = useState<PromptMarketSourceFilter>(initialSource || "all");
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const [favoriteBusyIds, setFavoriteBusyIds] = useState<Set<string>>(() => new Set());
  const [saveBusyIds, setSaveBusyIds] = useState<Set<string>>(() => new Set());
  const [selectedEntry, setSelectedEntry] = useState<PromptMarketEntry | null>(null);
  const selectedPrompt = selectedEntry?.localized;
  const imageTarget = imagePicker?.target;
  const applyTarget = presentation === "page" ? "新建图片对话" : destination;
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  const favoriteRequestLifecycleRef = useRef(new PromptFavoriteRequestLifecycle());
  openRef.current = open;

  useEffect(() => {
    setSource(initialSource || "all");
  }, [initialSource]);

  const updateFavoriteItems = (items: PromptFavorite[]) => {
    setFavoriteItems(Array.isArray(items) ? items : []);
  };

  const loadPromptData = () => {
    setPromptReloadKey((current) => current + 1);
  };

  const loadFavoriteData = () => {
    const lifecycle = favoriteRequestLifecycleRef.current;
    const request = lifecycle.beginLoad();
    if (!request) return null;

    setIsLoadingFavorites(true);
    setFavoriteError("");

    void fetchPromptFavorites(request.controller.signal)
      .then((data) => {
        if (!openRef.current || !lifecycle.isCurrentLoad(request)) return;
        updateFavoriteItems(data.items);
      })
      .catch((loadError: unknown) => {
        if (!openRef.current || !lifecycle.isCurrentLoad(request)) return;
        const message = loadError instanceof Error ? loadError.message : "读取收藏失败";
        setFavoriteError(message);
        toast.error(message);
      })
      .finally(() => {
        if (openRef.current && lifecycle.isCurrentLoad(request)) {
          setIsLoadingFavorites(false);
        }
        lifecycle.releaseLoad(request);
      });

    return request;
  };

  useEffect(() => {
    const lifecycle = favoriteRequestLifecycleRef.current;
    if (open) {
      lifecycle.activate();
      return () => lifecycle.deactivate();
    }

    lifecycle.deactivate();
    setIsLoadingFavorites(false);
    setFavoriteBusyIds((current) => current.size === 0 ? current : new Set());
  }, [open]);

  useEffect(() => {
    if (!open || loadedPromptKey.current === promptReloadKey) {
      return;
    }

    setIsLoading(true);
    setError("");
    const controller = new AbortController();

    void fetchPromptSourcesConfig()
      .then(({ sources }) => {
        controller.signal.throwIfAborted();
        const configured = normalizePromptMarketSources(sources);
        setSourceConfigs(configured);
        return fetchPromptMarketPrompts(controller.signal, configured);
      })
      .then(({ prompts: items, failedSources }) => {
        controller.signal.throwIfAborted();
        loadedPromptKey.current = promptReloadKey;
        setPrompts(items);
        setFailedSources(failedSources);
      })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setError(loadError instanceof Error ? loadError.message : "读取提示词市场失败");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [open, promptReloadKey]);

  useEffect(() => {
    if (!open || favoriteItems.length > 0) {
      return;
    }

    const lifecycle = favoriteRequestLifecycleRef.current;
    const request = loadFavoriteData();
    return () => {
      if (request) lifecycle.cancelLoad(request);
    };
  }, [favoriteItems.length, open]);

  const positions = useRef(new Map<string, { top: number; key?: string; offset: number }>());
  const purpose = imageTarget ?? "提示词";
  const filters = JSON.stringify([keyword, source, favoriteFilter, tagFilters]);
  const lastFilters = useRef(filters);
  useEffect(() => {
    if (filters === lastFilters.current) return;
    lastFilters.current = filters;
    positions.current.clear();
    setVisibleCount(INITIAL_VISIBLE_COUNT);
    scrollAreaRef.current?.scrollTo({ top: 0 });
  }, [filters]);

  const favoritePrompts = useMemo(
    () => preparePromptMarketEntries(favoriteItems.map(promptFavoriteToBananaPrompt)),
    [favoriteItems],
  );
  const marketPrompts = useMemo(() => preparePromptMarketEntries(prompts), [prompts]);

  const favoriteIds = useMemo(() => new Set(favoriteItems.map((item) => promptFavoriteRecordKey(item))), [favoriteItems]);

  const favoriteByPromptKey = useMemo(() => {
    const items = new Map<string, PromptFavorite>();
    favoriteItems.forEach((item) => {
      items.set(promptFavoriteRecordKey(item), item);
    });
    return items;
  }, [favoriteItems]);

  const promptPool = favoriteFilter === "favorites" ? favoritePrompts : marketPrompts;
  const loadingPool = favoriteFilter === "favorites" ? isLoadingFavorites : isLoading;

  const sourceFilteredPrompts = useMemo(() => {
    if (source === "all") return promptPool;
    return promptPool.filter(({ original }) => original.source === source);
  }, [promptPool, source]);

  const keywordFilteredPrompts = useMemo(
    () => searchPromptMarketEntries(sourceFilteredPrompts, keyword),
    [keyword, sourceFilteredPrompts],
  );

  const tags = useMemo(() => {
    const availableTags = new Set<string>();
    for (const entry of keywordFilteredPrompts) {
      for (const tag of entry.tags) availableTags.add(tag);
    }
    return [...availableTags];
  }, [keywordFilteredPrompts]);

  useEffect(() => {
    setTagFilters((current) => {
      const next = current.filter((tag) => tags.includes(tag));
      return next.length === current.length ? current : next;
    });
  }, [tags]);

  const selectedTags = useMemo(() => new Set(tagFilters), [tagFilters]);
  const filteredPrompts = useMemo(() => {
    const available = imageTarget ? keywordFilteredPrompts.filter(({ localized }) => hasPromptPreview(localized)) : keywordFilteredPrompts;
    if (!selectedTags.size) return available;
    return available.filter((entry) => entry.tags.some((tag) => selectedTags.has(tag)));
  }, [imageTarget, keywordFilteredPrompts, selectedTags]);

  const visiblePrompts = filteredPrompts.slice(0, visibleCount);
  const [columnCount, setColumnCount] = useState(1);
  const observeGrid = useCallback((grid: HTMLDivElement | null) => {
    if (!grid) return;
    const viewport = grid.closest<HTMLElement>("[data-slot=scroll-area-viewport]");
    if (!viewport) return;
    const saved = positions.current.get(purpose);
    let restoring = Boolean(saved?.top);
    let measured = false;
    const stop = () => { restoring = false; };
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (!width) return;
      measured = true;
      setColumnCount(width < 320 ? 1 : Math.max(2, Math.min(6, Math.floor(width / 256))));
      if (!restoring || !saved || positions.current.get(purpose) !== saved) return;
      // Lazy previews change column heights. Follow the saved card until the user takes over.
      const anchor = saved.key && grid.querySelector<HTMLElement>(`[data-prompt-key="${CSS.escape(saved.key)}"]`);
      viewport.scrollTop = anchor
        ? viewport.scrollTop + anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - saved.offset
        : saved.top;
    });
    observer.observe(grid);
    const root = viewport.parentElement!;
    const events = ["wheel", "pointerdown", "keydown"];
    events.forEach(name => root.addEventListener(name, stop, { capture: true, passive: true }));
    return () => {
      observer.disconnect();
      events.forEach(name => root.removeEventListener(name, stop, true));
      if (!measured) return;
      const top = viewport.scrollTop;
      const edge = viewport.getBoundingClientRect().top;
      const focused = document.activeElement?.closest<HTMLElement>("[data-prompt-key]");
      const anchor = top && focused && grid.contains(focused) ? focused
        : top ? Array.from(grid.querySelectorAll<HTMLElement>("[data-prompt-key]")).find(card => card.getBoundingClientRect().bottom > edge) : undefined;
      positions.current.set(purpose, { top, key: anchor?.dataset.promptKey, offset: anchor ? anchor.getBoundingClientRect().top - edge : 0 });
    };
  }, [purpose]);
  const promptColumns = Array.from({ length: columnCount }, () => [] as PromptMarketEntry[]);
  visiblePrompts.forEach((entry, index) => promptColumns[index % columnCount].push(entry));
  const hasMore = visiblePrompts.length < filteredPrompts.length;

  useEffect(() => {
    const viewport = scrollAreaRef.current;
    const sentinel = loadMoreRef.current;
    if (!viewport || !sentinel || !hasMore) return;

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setVisibleCount((current) => Math.min(current + VISIBLE_COUNT_STEP, filteredPrompts.length));
    }, { root: viewport, rootMargin: "320px 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, filteredPrompts.length, hasMore, visiblePrompts.length]);
  const categoryOptions = useMemo(
    () => [
      { id: "all", label: "全部" },
      ...sourceConfigs.filter((item) => item.enabled).map(({ id, label }) => ({ id, label })),
    ],
    [sourceConfigs],
  );
  const selectedCategory = categoryOptions.find((item) => item.id === source) ?? categoryOptions[0];
  const setFavoriteBusy = (id: string, busy: boolean) => {
    setFavoriteBusyIds((current) => {
      const next = new Set(current);
      if (busy) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const toggleFavorite = async (prompt: BananaPrompt) => {
    const key = promptFavoriteKey(prompt);
    if (favoriteBusyIds.has(key)) {
      return;
    }

    const lifecycle = favoriteRequestLifecycleRef.current;
    const mutation = lifecycle.beginMutation();
    if (!mutation) return;

    const existing = favoriteByPromptKey.get(key);
    setIsLoadingFavorites(false);
    setFavoriteBusy(key, true);
    let reconcile = false;
    try {
      if (existing) {
        const data = await deletePromptFavorite(existing.id);
        const decision = lifecycle.completeMutation(mutation, true);
        if (!openRef.current || !decision.current) return;
        if (decision.applySnapshot) updateFavoriteItems(data.items);
        reconcile = decision.reconcile;
        toast.success("已取消收藏");
      } else {
        const data = await createPromptFavorite(prompt);
        const decision = lifecycle.completeMutation(mutation, true);
        if (!openRef.current || !decision.current) return;
        if (decision.applySnapshot) updateFavoriteItems(data.items);
        reconcile = decision.reconcile;
        toast.success("已收藏");
      }
    } catch (toggleError) {
      const decision = lifecycle.completeMutation(mutation, false);
      if (!openRef.current || !decision.current) return;
      reconcile = decision.reconcile;
      toast.error(toggleError instanceof Error ? toggleError.message : "收藏操作失败");
    } finally {
      if (openRef.current && lifecycle.isCurrentLifecycle(mutation)) {
        setFavoriteBusy(key, false);
      }
      if (reconcile && openRef.current) loadFavoriteData();
    }
  };


  const savePrompt = async (prompt: BananaPrompt) => {
    if (!onSavePrompt || saveBusyIds.has(prompt.id)) {
      return;
    }
    setSaveBusyIds((current) => new Set(current).add(prompt.id));
    try {
      await onSavePrompt(prompt);
    } finally {
      setSaveBusyIds((current) => {
        const next = new Set(current);
        next.delete(prompt.id);
        return next;
      });
    }
  };

  function renderApplyAction(item: BananaPrompt, size: "sm" | "default") {
    if (imagePicker) {
      return <Button type="button" size={size} onClick={() => {
        setSelectedEntry(null);
        void imagePicker.onPick(item);
      }}>用作{imagePicker.target}</Button>;
    }

    const apply = (prompt: string, referenceImageUrls: string[]) => {
      setSelectedEntry(null);
      void onApplyPrompt({ prompt, referenceImageUrls });
    };
    const references = [...new Set(item.referenceImageUrls.map(url => url.trim()).filter(Boolean))];
    const images = references.length ? references : hasPromptPreview(item) ? [item.preview] : [];
    if (!applyTarget || !images.length) {
      return <Button type="button" size={size} onClick={() => apply(item.prompt, [])}>只用提示词</Button>;
    }

    const disabledReason = referenceError?.(images.length);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size={size}>使用<ChevronDown /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel className="truncate" data-tooltip={applyTarget}>{applyTarget}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => apply(item.prompt, [])}>只用提示词</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{disabledReason || (references.length ? `案例自带 ${references.length} 张参考图` : "使用预览图作为参考图")}</DropdownMenuLabel>
          <DropdownMenuItem disabled={Boolean(disabledReason)} onSelect={() => apply("", images)}>只用参考图</DropdownMenuItem>
          <DropdownMenuItem disabled={Boolean(disabledReason)} onSelect={() => apply(item.prompt, images)}>提示词和参考图</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  const renderCategoryFilters = () => (
    <Combobox
      items={categoryOptions}
      value={selectedCategory}
      itemToStringLabel={(item) => item.label}
      isItemEqualToValue={(item, value) => item.id === value.id}
      filter={(item, query) => `${item.id} ${item.label}`.toLowerCase().includes(query.trim().toLowerCase())}
      onValueChange={(item) => { if (item) setSource(item.id); }}
    >
      <ComboboxTrigger
        data-prompt-category-select
        aria-label="提示词分类"
        render={<Button type="button" variant="outline" className="w-full min-w-0 justify-between" />}
      >
        <span className="min-w-0 truncate">分类：{selectedCategory.label}</span>
      </ComboboxTrigger>
      <ComboboxContent className="min-w-60">
        <ComboboxInput placeholder="搜索分类" aria-label="搜索分类" showTrigger={false} />
        <ComboboxEmpty>没有匹配的分类</ComboboxEmpty>
        <ComboboxList>
          {(item: (typeof categoryOptions)[number]) => (
            <ComboboxItem key={item.id} value={item} className="items-start py-2">
              <span className="min-w-0 break-words">{item.label}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );

  if (!open && presentation === "dialog") return <Dialog open={false} onOpenChange={onOpenChange} />;

  const promptLoadFailed = favoriteFilter !== "favorites" && !isLoading && error && !prompts.length;
  const content = (
    <>
        <div className={cn("shrink-0 space-y-3 border-b border-border pb-3 [@media(max-height:540px)]:space-y-2 [@media(max-height:540px)]:pb-2", presentation === "page" && "px-page pt-page [@media(max-height:540px)]:pt-2")}>
          <div data-prompt-library-toolbar className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(7.25rem,0.65fr)] items-center gap-2 md:flex md:justify-between md:gap-4", presentation === "dialog" && "md:pr-8")}>
            <div className="flex shrink-0 items-center gap-2">
              {presentation === "dialog" ? <DialogHeader className="block pr-0">
                <DialogTitle>{imageTarget ? `选择${imageTarget}` : "素材库"}</DialogTitle>
                <DialogDescription className="sr-only">搜索、筛选和收藏素材。</DialogDescription>
              </DialogHeader> : <h1 className="text-xl font-bold md:text-2xl">素材库</h1>}
              <Badge data-prompt-library-count variant="secondary" role="status" className="tabular-nums">
                {loadingPool
                  ? "加载中"
                  : <>{filteredPrompts.length}<span className="max-sm:sr-only">条提示词</span></>}
              </Badge>
            </div>
            <div className="contents min-w-0 md:grid md:w-full md:max-w-3xl md:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_auto] md:items-center md:gap-2 lg:grid-cols-[minmax(0,1fr)_14rem_auto]">
              <SearchInput
                value={keyword}
                onValueChange={setKeyword}
                aria-label="搜索标题或提示词"
                placeholder="搜索提示词"
              />
              {renderCategoryFilters()}
              <ToggleGroup
                type="single"
                variant="outline"
                spacing={0}
                value={favoriteFilter}
                onValueChange={(value) => { if (value === "all" || value === "favorites") setFavoriteFilter(value); }}
                aria-label="提示词收藏筛选"
                className={cn("justify-self-end max-md:col-start-2 max-md:row-start-1", presentation === "dialog" && "max-md:mr-8")}
              >
                <ToggleGroupItem value="all">全部</ToggleGroupItem>
                <ToggleGroupItem value="favorites">
                  <Star />
                  收藏
                  {favoritePrompts.length > 0 ? <span className="hidden tabular-nums sm:inline">{favoritePrompts.length}</span> : null}
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>
          {applyTarget ? (
            <p className="truncate text-xs text-muted-foreground" data-tooltip={applyTarget}>
              <span>{applyTarget}</span> · {imageTarget ? `仅将预览图用作${imageTarget}` : presentation === "page" ? "仅填入草稿，确认后再发送" : "选提示词会替换文字，选参考图会追加图片"}
            </p>
          ) : null}
          {loadingPool && !promptPool.length ? (
            <Skeleton aria-hidden="true" className="h-7 w-full motion-reduce:animate-none" />
          ) : tags.length > 0 ? (
            <div role="group" aria-label="标签（可多选）" className="flex min-w-0 items-start gap-2">
              <span className="flex h-7 shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <span className="hidden sm:inline">标签 ·</span>可多选
              </span>
              <ScrollAreaRoot data-slot="scroll-area" className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden", tagsExpanded ? "max-h-[min(10.25rem,25dvh)]" : "h-7 mask-r-from-[calc(100%-1rem)]")}>
                <ScrollAreaViewport data-slot="scroll-area-viewport" className="min-h-0 w-full flex-1 [&>div]:block!">
                  <div className={cn("flex items-center gap-1.5", tagsExpanded && "flex-wrap")}>
                    <Toggle
                      type="button"
                      size="sm"
                      variant="outline"
                      className="shrink-0"
                      onPressedChange={() => setTagFilters([])}
                      pressed={tagFilters.length === 0}
                    >
                      全部
                    </Toggle>
                    {tags.map((tag) => (
                      <TooltipHint key={tag} content={tag}>
                        <span className="inline-flex max-w-[min(12rem,100%)] shrink-0">
                          <Toggle
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-w-0 max-w-full"
                            onPressedChange={() => setTagFilters((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag])}
                            pressed={selectedTags.has(tag)}
                          >
                            {selectedTags.has(tag)
                              ? <CheckIcon aria-hidden="true" data-icon="inline-start" className="size-4" />
                              : <SquareIcon aria-hidden="true" data-icon="inline-start" className="size-4" />}
                            <span className="truncate">{tag}</span>
                          </Toggle>
                        </span>
                      </TooltipHint>
                    ))}
                  </div>
                </ScrollAreaViewport>
                <ScrollBar orientation={tagsExpanded ? "vertical" : "horizontal"} className={tagsExpanded ? undefined : "data-horizontal:h-1"} />
              </ScrollAreaRoot>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setTagsExpanded((current) => !current)}
                aria-expanded={tagsExpanded}
              >
                {tagFilters.length ? <span>已选 {tagFilters.length}</span> : null}
                {tagsExpanded ? "收起" : "展开"}
                {tagsExpanded ? <ChevronUp /> : <ChevronDown />}
              </Button>
            </div>
          ) : null}
          {favoriteError ? (
            <ErrorAlert role="alert" className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 break-words">{favoriteError}</span>
              <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={loadFavoriteData}>
                重试
              </Button>
            </ErrorAlert>
          ) : null}
        </div>

        <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" onWheel={(event) => event.stopPropagation()}>
          <ScrollAreaViewport data-slot="scroll-area-viewport" ref={scrollAreaRef} className={cn(
            "scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto",
            presentation === "page" ? "overscroll-x-contain" : "overscroll-contain",
            promptLoadFailed && "[&>div]:block! [&>div]:h-full",
          )}>
          <div className={cn("min-w-0", presentation === "page" ? "px-page pt-section pb-page pr-page-end" : "py-1", promptLoadFailed && "flex min-h-full flex-col")}>
          {favoriteFilter !== "favorites" ? <PromptMarketSourceAlert sources={failedSources} loading={isLoading} onRetry={loadPromptData} /> : null}
          {favoriteFilter !== "favorites" && isLoading && !prompts.length ? (
            <PromptMarketSkeleton />
          ) : promptLoadFailed ? (
            <PageErrorContent title="无法加载提示词" description={error} className="px-0">
              <PageErrorRetry onClick={loadPromptData}>重新加载</PageErrorRetry>
            </PageErrorContent>
          ) : favoriteFilter === "favorites" && isLoadingFavorites && favoriteItems.length === 0 ? (
            <PromptMarketSkeleton label="正在加载收藏" />
          ) : visiblePrompts.length === 0 ? (
            <EmptyState icon={favoriteFilter === "favorites" ? Star : Search} className="min-h-72" title={favoriteFilter === "favorites"
                  ? favoritePrompts.length === 0
                    ? "还没有收藏提示词"
                    : "没有匹配的收藏提示词"
                : "没有找到匹配的提示词"} description={favoriteFilter === "favorites" && favoritePrompts.length === 0 ? "点击提示词卡片上的星标，将常用提示词保存在这里。" : "试试其他关键词，或调整分类与标签筛选。"} action={keyword || source !== "all" || tagFilters.length ? <Button variant="outline" onClick={() => { setKeyword(""); setSource("all"); setTagFilters([]); }}>清除筛选</Button> : favoriteFilter === "favorites" ? <Button variant="outline" onClick={() => setFavoriteFilter("all")}>浏览全部提示词</Button> : undefined} />
          ) : (
            <div className="flex w-full min-w-0 flex-col gap-4">
              <div
                data-prompt-library-grid
                ref={observeGrid}
                className="grid w-full min-w-0 gap-2.5 sm:gap-section"
                style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }}
              >
                {promptColumns.map((column, columnIndex) => (
                  <div key={columnIndex} className="flex min-w-0 flex-col gap-2.5 sm:gap-section">
                    {column.map((entry) => {
                      const { original: prompt, localized: localizedPrompt } = entry;
                      const favoriteKey = promptFavoriteKey(prompt);
                      const isFavorite = favoriteIds.has(favoriteKey);
                      const isFavoriteBusy = favoriteBusyIds.has(favoriteKey);

                      return (
                        <Card key={favoriteKey} data-prompt-key={favoriteKey} data-item-surface className="@container/prompt min-w-0 gap-0 p-0">
                          <Button
                            data-item-action
                            variant="ghost"
                            type="button"
                            className="block h-auto w-full overflow-hidden p-0 text-left"
                            onClick={() => setSelectedEntry(entry)}
                            aria-label={`查看提示词：${localizedPrompt.title}`}
                          >
                            <PromptPreviewImage key={localizedPrompt.preview} prompt={localizedPrompt} className="block h-auto w-full object-cover" />
                            <span className="block truncate px-2 pt-2 @[220px]/prompt:px-3 @[220px]/prompt:pt-3" data-tooltip={localizedPrompt.title}>
                              {localizedPrompt.title}
                            </span>
                          </Button>
                          <div className="flex flex-wrap items-center px-1.5 pt-1 pb-1.5 @[220px]/prompt:gap-1 @[220px]/prompt:p-2">
                            <TooltipButton
                              type="button"
                              tooltip={isFavorite ? "取消收藏" : "收藏"}
                              aria-pressed={isFavorite}
                              onClick={() => void toggleFavorite(prompt)}
                              disabled={isFavoriteBusy}
                            >
                              {isFavoriteBusy ? <Spinner /> : <Star />}
                            </TooltipButton>
                            {onSavePrompt ? (
                              <TooltipButton
                                type="button"
                                tooltip="加入资产"
                                disabled={saveBusyIds.has(localizedPrompt.id)}
                                onClick={() => void savePrompt(localizedPrompt)}
                              >
                                {saveBusyIds.has(localizedPrompt.id) ? <Spinner /> : <FolderPlus />}
                              </TooltipButton>
                            ) : null}
                            <TooltipHint content="复制提示词">
                              <CodeBlockCopyButton size="icon-sm" value={localizedPrompt.prompt} />
                            </TooltipHint>
                            <div className="ml-auto">{renderApplyAction(localizedPrompt, "sm")}</div>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                ))}
              </div>
              {hasMore ? (
                <div ref={loadMoreRef} className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="outline"

                    onClick={() => setVisibleCount((current) => current + VISIBLE_COUNT_STEP)}
                  >
                    加载更多 ({visiblePrompts.length}/{filteredPrompts.length})
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
        <Dialog open={Boolean(selectedEntry)} onOpenChange={(nextOpen) => !nextOpen && setSelectedEntry(null)}>
          <DialogContent className={cn("sm:max-w-none", cn("h-[min(90dvh,760px)]", "flex w-[min(94vw,920px)] max-w-none flex-col overflow-hidden"))}>
            <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,0.7fr)_minmax(0,1.3fr)] md:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)] md:grid-rows-1">
              <div className="relative flex min-h-0 items-center justify-center overflow-hidden bg-muted">
                {selectedPrompt ? <PromptPreviewImage key={selectedPrompt.preview} prompt={selectedPrompt} fill className="size-full object-contain" /> : null}
              </div>
              <div className="flex min-h-0 min-w-0 flex-col p-4 pr-8 [@media(max-height:540px)]:py-2">
                <DialogTitle className="line-clamp-2 shrink-0 wrap-anywhere" data-tooltip={selectedPrompt?.title}>{selectedPrompt?.title}</DialogTitle>
                <DialogDescription className="mt-1.5 truncate shrink-0" data-tooltip={selectedPrompt?.source}>{selectedPrompt?.source}</DialogDescription>
                <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden mt-3 flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain"><div className="min-w-0">
                  <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-7 text-foreground">{selectedPrompt?.prompt}</p>
                  {selectedEntry?.tags.length ? <div className="mt-4 flex flex-wrap gap-1.5">{selectedEntry.tags.map((tag) => <Badge variant="secondary" key={tag}>{tag}</Badge>)}</div> : null}
                </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
                {applyTarget ? <p className="mt-2 truncate text-xs text-muted-foreground" data-tooltip={applyTarget}>{applyTarget}</p> : null}
                <div className="mt-3 flex shrink-0 flex-wrap justify-end gap-2 border-t border-border pt-3">
                  {selectedPrompt && onSavePrompt ? <Button type="button" variant="outline" disabled={saveBusyIds.has(selectedPrompt.id)} onClick={() => void savePrompt(selectedPrompt)}>{saveBusyIds.has(selectedPrompt.id) ? <><Spinner /><span>保存中</span></> : "保存到我的资产"}</Button> : null}
                  {selectedPrompt ? <CodeBlockCopyButton variant="outline" size="default" value={selectedPrompt.prompt}>复制提示词</CodeBlockCopyButton> : null}
                  {selectedPrompt ? renderApplyAction(selectedPrompt, "default") : null}
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
    </>
  );

  if (presentation === "page") {
    return (
      <section data-prompt-library-layout aria-label="素材库" className="flex h-full min-h-0 min-w-0 flex-col">
        <ManagementPanel className="flex-1">
          {content}
        </ManagementPanel>
      </section>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("sm:max-w-none", cn("h-[min(94dvh,860px)] sm:h-[min(90dvh,860px)]", "flex w-[min(96vw,1180px)] max-w-none flex-col overflow-hidden"))}>
        {content}
      </DialogContent>
    </Dialog>
  );
}
