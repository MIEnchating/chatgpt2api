"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { PromptMarketSkeleton } from "./prompt-market-skeleton";

import { Spinner } from "@/components/ui/spinner";

import { Alert } from "@/components/ui/alert";

import { Card } from "@/components/ui/card";
import { ManagementHeader, ManagementPanel } from "@/components/management-page";
import { Badge } from "@/components/ui/badge";

import { Toggle } from "@/components/ui/toggle";


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaretDownIcon as ChevronDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon as ChevronUp } from "@phosphor-icons/react/dist/csr/CaretUp";
import { FolderPlusIcon as FolderPlus } from "@phosphor-icons/react/dist/csr/FolderPlus";
import { ImagesIcon as Images } from "@phosphor-icons/react/dist/csr/Images";
import { ArrowCounterClockwiseIcon as RefreshCcw } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { MagnifyingGlassIcon as Search } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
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
import { TooltipHint } from "@/components/ui/tooltip";

type PromptMarketSourceFilter = "all" | PromptMarketSourceId;
type PromptMarketFavoriteFilter = "all" | "favorites";

type ImagePromptMarketProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplyPrompt: (prompt: BananaPrompt) => void | Promise<void>;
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

  if (failed || !prompt.preview) {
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

export function ImagePromptMarket({ open, onOpenChange, onApplyPrompt, onSavePrompt, presentation = "dialog", initialSource }: ImagePromptMarketProps) {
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

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_COUNT);
    scrollAreaRef.current?.scrollTo({ top: 0 });
  }, [keyword, source, favoriteFilter, tagFilters]);

  useEffect(() => {
    if (open) {
      scrollAreaRef.current?.scrollTo({ top: 0 });
    }
  }, [open]);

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

  const filteredPrompts = useMemo(() => {
    if (!tagFilters.length) return keywordFilteredPrompts;
    const selectedTags = new Set(tagFilters);
    return keywordFilteredPrompts.filter((entry) => entry.tags.some((tag) => selectedTags.has(tag)));
  }, [keywordFilteredPrompts, tagFilters]);

  const visiblePrompts = filteredPrompts.slice(0, visibleCount);
  const [columnCount, setColumnCount] = useState(1);
  const observeGrid = useCallback((grid: HTMLDivElement | null) => {
    if (!grid) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setColumnCount(width >= 1120 ? 4 : width >= 832 ? 3 : width >= 544 ? 2 : 1);
    });
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);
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
  }, [filteredPrompts.length, hasMore, visiblePrompts.length]);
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

  const renderFavoriteTabs = (className?: string) => (
    <div className={cn("flex h-10 p-1", className)} role="group" aria-label="提示词收藏筛选">
      <Toggle
        type="button"
        className="inline-flex min-w-0 flex-1 items-center justify-center"
        onClick={() => setFavoriteFilter("all")}
        pressed={favoriteFilter === "all"}
      >
        全部
      </Toggle>
      <Toggle
        type="button"
        className="inline-flex min-w-0 flex-1 items-center justify-center"
        onClick={() => setFavoriteFilter("favorites")}
        pressed={favoriteFilter === "favorites"}
      >
        <Star className="size-3.5" />
        {favoritePrompts.length > 0 ? `收藏 ${favoritePrompts.length}` : "收藏"}
      </Toggle>
    </div>
  );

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
      <ComboboxContent>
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

  const content = (
    <>
        {presentation === "dialog" ? <DialogHeader className="block">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold">素材库</h1>
              <p className="mt-2 hidden text-sm leading-6 text-muted-foreground sm:block [@media(max-height:540px)]:hidden">
                搜索、筛选并收藏提示词，也可以保存为文本资产或套用。
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 pt-0.5 text-xs text-muted-foreground">
              <Badge variant="secondary">
                {favoriteFilter === "favorites"
                  ? isLoadingFavorites
                    ? "读取收藏"
                    : `已收藏 ${filteredPrompts.length}`
                  : prompts.length > 0
                    ? `${filteredPrompts.length} / ${sourceFilteredPrompts.length}`
                    : "远程市场"}
              </Badge>
            </div>
          </div>
        </DialogHeader> : null}

        <div className={cn("border-b border-border [@media(max-height:540px)]:py-1", presentation === "page" ? "px-page py-3" : "pb-3")}>
          <div data-prompt-library-toolbar className="grid min-w-0 gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_auto]">
              <SearchInput
                value={keyword}
                onValueChange={setKeyword}
                placeholder="搜索标题或提示词"
              />
            {renderCategoryFilters()}
            <div className="flex min-w-0 items-center gap-3">
              {renderFavoriteTabs("min-w-0 flex-1 md:w-[150px] md:flex-none")}
              {presentation === "page" ? (
                <span data-prompt-library-count className="shrink-0 text-xs tabular-nums text-muted-foreground" role="status">
                  {isLoading || (favoriteFilter === "favorites" && isLoadingFavorites) ? "正在加载" : `${filteredPrompts.length} 条提示词`}
                </span>
              ) : null}
            </div>
          </div>
          {tags.length > 0 ? (
            <div className="mt-2 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
              <span className="pt-1.5 text-xs font-medium text-muted-foreground">标签</span>
              <div className="flex min-w-0 items-start gap-2">
                <ScrollAreaRoot data-slot="scroll-area" className={cn("group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden", cn("min-w-0 flex-1", tagsExpanded ? "max-h-40" : "max-h-8 [&>div[aria-hidden]]:hidden"))} onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className={cn("scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain", tagsExpanded ? undefined : "!overflow-hidden")}><div className="min-w-0 flex flex-wrap items-center gap-1.5 pb-0.5">
                  <Toggle
                    type="button"
                    onPressedChange={() => setTagFilters([])}

                    className="max-w-44 shrink-0 truncate"
                   pressed={tagFilters.length === 0}>
                    全部
                  </Toggle>
                  {tags.map((tag) => (
                    <TooltipHint key={tag} content={tag}><span className="inline-flex shrink-0"><Toggle
                      type="button"
                      onPressedChange={() => setTagFilters((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag])}
                      className="max-w-44 shrink-0 truncate"


                     pressed={tagFilters.includes(tag)}>
                      {tag}
                    </Toggle></span></TooltipHint>
                  ))}
                </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setTagsExpanded((current) => !current)}
                  aria-expanded={tagsExpanded}
                >
                  {tagsExpanded ? <ChevronUp  /> : <ChevronDown  />}
                  {!tagsExpanded && tagFilters.length ? <span>已选 {tagFilters.length}</span> : null}
                  {tagsExpanded ? "收起" : "展开"}
                </Button>
              </div>
            </div>
          ) : null}
          {favoriteError ? (
            <Alert variant="destructive" role="alert" className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 break-words">{favoriteError}</span>
              <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={loadFavoriteData}>
                重试
              </Button>
            </Alert>
          ) : null}
        </div>

        <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className={cn("scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto", presentation === "page" ? "overscroll-x-contain" : "overscroll-contain")} ref={scrollAreaRef}><div className={cn("min-w-0", presentation === "page" ? "p-page pr-page-end" : "py-1")}>
          {favoriteFilter !== "favorites" ? <PromptMarketSourceAlert sources={failedSources} loading={isLoading} onRetry={loadPromptData} /> : null}
          {favoriteFilter !== "favorites" && isLoading && !prompts.length ? (
            <PromptMarketSkeleton />
          ) : favoriteFilter !== "favorites" && error && !prompts.length ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-4 text-center">
              <div className="max-w-[420px] text-sm leading-6 text-muted-foreground">{error}</div>
              <Button
                type="button"
                variant="outline"

                onClick={loadPromptData}
              >
                <RefreshCcw  />
                重新加载
              </Button>
            </div>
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
                className="grid w-full min-w-0 gap-section"
                style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }}
              >
                {promptColumns.map((column, columnIndex) => (
                  <div key={columnIndex} className="flex min-w-0 flex-col gap-section">
                    {column.map((entry) => {
                      const { original: prompt, localized: localizedPrompt } = entry;
                      const favoriteKey = promptFavoriteKey(prompt);
                      const isFavorite = favoriteIds.has(favoriteKey);
                      const isFavoriteBusy = favoriteBusyIds.has(favoriteKey);

                      return (
                        <Card key={favoriteKey} className="relative flex w-full min-w-0 max-w-full flex-col overflow-hidden gap-0 p-0">
                          <Button
                            variant="ghost"
                            type="button"
                            className="relative block h-auto w-full overflow-hidden p-0 text-left"
                            onClick={() => setSelectedEntry(entry)}
                            aria-label={`查看提示词：${localizedPrompt.title}`}
                          >
                            <PromptPreviewImage key={localizedPrompt.preview} prompt={localizedPrompt} className="block h-auto w-full object-cover" />
                          </Button>
                          <div className="flex flex-wrap items-center justify-end gap-1 p-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void toggleFavorite(prompt)}
                              disabled={isFavoriteBusy}
                              aria-label={isFavorite ? "取消收藏" : "收藏"}
                            >
                              {isFavoriteBusy ? <Spinner /> : <Star className="size-3.5" />}
                              {isFavorite ? "取消收藏" : "收藏"}
                            </Button>
                            {onSavePrompt ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label="加入资产"
                                disabled={saveBusyIds.has(localizedPrompt.id)}
                                onClick={() => void savePrompt(localizedPrompt)}
                              >
                                {saveBusyIds.has(localizedPrompt.id) ? <><Spinner />添加中</> : <><FolderPlus />加入资产</>}
                              </Button>
                            ) : null}
                            <CodeBlockCopyButton size="sm" variant="outline" value={localizedPrompt.prompt}>复制</CodeBlockCopyButton>
                            <Button type="button" size="sm" onClick={() => void onApplyPrompt(localizedPrompt)}>
                              套用
                            </Button>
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
                <DialogTitle className="line-clamp-2 shrink-0 wrap-anywhere" title={selectedPrompt?.title}>{selectedPrompt?.title}</DialogTitle>
                <DialogDescription className="mt-1.5 truncate shrink-0" title={selectedPrompt?.source}>{selectedPrompt?.source}</DialogDescription>
                <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden mt-3 flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain"><div className="min-w-0">
                  <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-7 text-foreground">{selectedPrompt?.prompt}</p>
                  {selectedEntry?.tags.length ? <div className="mt-4 flex flex-wrap gap-1.5">{selectedEntry.tags.map((tag) => <Badge variant="secondary" key={tag}>{tag}</Badge>)}</div> : null}
                  {selectedPrompt?.referenceImageUrls.length ? <p className="mt-4 text-xs text-muted-foreground">包含 {selectedPrompt.referenceImageUrls.length} 张参考图，套用时会一并载入。</p> : null}
                </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
                <div className="mt-3 flex shrink-0 flex-wrap justify-end gap-2 border-t border-border pt-3">
                  {selectedPrompt && onSavePrompt ? <Button type="button" variant="outline" disabled={saveBusyIds.has(selectedPrompt.id)} onClick={() => void savePrompt(selectedPrompt)}>{saveBusyIds.has(selectedPrompt.id) ? <><Spinner />保存中</> : "保存到我的资产"}</Button> : null}
                  {selectedPrompt ? <CodeBlockCopyButton variant="outline" size="default" value={selectedPrompt.prompt}>复制提示词</CodeBlockCopyButton> : null}
                  {selectedPrompt ? <Button type="button" onClick={() => void onApplyPrompt(selectedPrompt)}>套用</Button> : null}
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
          <ManagementHeader title="素材库" description="搜索、筛选并收藏提示词，保存为资产或直接套用。" />
          {content}
        </ManagementPanel>
      </section>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("sm:max-w-none", cn("h-[min(94dvh,860px)] sm:h-[min(90dvh,860px)]", "flex w-[min(96vw,1180px)] max-w-none flex-col overflow-hidden"))}>
        <DialogTitle className="sr-only">素材库</DialogTitle>
        <DialogDescription className="sr-only">搜索、筛选、收藏并套用提示词。</DialogDescription>
        {content}
      </DialogContent>
    </Dialog>
  );
}
