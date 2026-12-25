"use client";

import { Spinner } from "@/components/ui/spinner";

import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from "@/components/ui/code-block";

import { Card } from "@/components/ui/card";



import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { EyeIcon as Eye } from "@phosphor-icons/react/dist/csr/Eye";
import { FunnelIcon as ListFilter } from "@phosphor-icons/react/dist/csr/Funnel";
import { ArrowClockwiseIcon as RefreshCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { MagnifyingGlassIcon as Search } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { toast } from "sonner";

import { AuthenticatedImage } from "@/components/authenticated-image";
import { DateRangeFilter } from "@/components/date-range-filter";
import { ImageLightbox } from "@/components/image-lightbox";
import { ManagementHeader, ManagementPage, ManagementPagination, ManagementPanel, ManagementToolbar } from "@/components/management-page";
import { Item, ItemGroup, ItemSeparator } from "@/components/ui/item";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageError, PageErrorRetry } from "@/components/page-error";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { LabeledField } from "@/components/labeled-field";
import { SearchInput } from "@/components/ui/search-input";
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fetchSystemLogs, type LogView, type SystemLog, type SystemLogFilters } from "@/lib/api";
import { PageLoading } from "@/components/page-loading";
import { LoadingState } from "@/components/ui/loading-state";
import { useAuthGuard } from "@/lib/use-auth-guard";

import { logCursorForPage, recordLogPageCursor, resetLogCursorStack } from "./log-pagination";

const methodOptions = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const statusOptions = [
  { value: "success", label: "成功" },
  { value: "failed", label: "失败" },
  ...["200", "201", "400", "401", "403", "404", "422", "429", "500", "502"].map((value) => ({ value, label: value })),
];
const logLevelOptions = ["info", "warning", "error"];
const pageSizeOptions = [15, 30, 50];
const logViewOptions: Array<{ value: LogView; label: string }> = [
  { value: "meaningful", label: "有意义日志" },
  { value: "business", label: "仅业务日志" },
  { value: "all", label: "全部日志" },
];

function normalizeLogView(value: unknown): LogView {
  if (value === "all" || value === "meaningful" || value === "business") {
    return value;
  }
  return "meaningful";
}

function createEmptyFilters(): SystemLogFilters {
  return {
    username: "",
    module: "",
    summary: "",
    method: "all",
    status: "all",
    ip_address: "",
    operation_type: "",
    log_level: "all",
    start_date: "",
    end_date: "",
  };
}

const detailLabels: Record<string, string> = {
  endpoint: "接口",
  model: "模型",
  method: "方法",
  path: "路径",
  module: "模块",
  status: "状态",
  outcome: "结果",
  log_level: "日志级别",
  operation_type: "操作类型",
  duration_ms: "耗时",
  response_time: "响应时间",
  started_at: "开始时间",
  ended_at: "结束时间",
  username: "操作人",
  key_name: "凭据名称",
  session_name: "会话名称",
  auth_kind: "认证方式",
  key_role: "角色",
  key_id: "凭据 ID",
  subject_id: "用户 ID",
  provider: "来源",
  ip_address: "IP 地址",
  user_agent: "User-Agent",
  error: "错误",
  token: "凭据",
  source: "来源事件",
  added: "新增",
  skipped: "跳过",
  removed: "删除",
  input_tokens: "总输入 Token",
  output_tokens: "输出 Token",
  total_tokens: "合计 Token",
  cache_read_tokens: "缓存读取 Token",
  cache_write_tokens: "缓存写入 Token",
};

const summaryDetailKeys = new Set([
  "method",
  "path",
  "endpoint",
  "module",
  "status",
  "outcome",
  "log_level",
  "duration_ms",
  "response_time",
]);

const detailSectionDefinitions = [
  {
    title: "请求",
    keys: ["operation_type", "ip_address", "user_agent", "model"],
  },
  {
    title: "身份",
    keys: ["username", "key_name", "session_name", "auth_kind", "key_role", "subject_id", "key_id", "provider"],
  },
  {
    title: "时间",
    keys: ["started_at", "ended_at"],
  },
] as const;

type DetailFieldSection = {
  title: string;
  entries: Array<readonly [string, unknown]>;
};

const groupedDetailKeys = new Set(detailSectionDefinitions.flatMap((section) => section.keys));
const payloadDetailKeys = new Set(["request_args", "request_body", "response_body"]);

function primitiveText(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function detailValue(item: SystemLog | null, key: string) {
  return item?.detail?.[key];
}

function detailText(item: SystemLog | null, key: string) {
  return primitiveText(detailValue(item, key));
}

function actorText(item: SystemLog | null) {
  return detailText(item, "username") || detailText(item, "key_name") || detailText(item, "subject_id") || detailText(item, "key_id") || detailText(item, "session_name") || "-";
}

function moduleText(item: SystemLog | null) {
  return detailText(item, "module") || "系统日志";
}

function pathText(item: SystemLog | null) {
  return detailText(item, "path") || detailText(item, "endpoint") || "-";
}

function eventText(item: SystemLog | null) {
  const summary = item?.summary?.trim() || "";
  const method = detailText(item, "method").toUpperCase();
  const path = pathText(item);
  if (summary && method && path !== "-" && summary.toUpperCase() === `${method} ${path}`.toUpperCase()) {
    return path;
  }
  return summary || path;
}

function eventPathText(item: SystemLog | null) {
  const path = pathText(item);
  return path !== "-" && path !== eventText(item) ? path : "";
}

function logTimeParts(item: SystemLog | null) {
  const value = item?.time?.trim() || "-";
  const [date, time] = value.split(/\s+/, 2);
  return time ? { date, time } : { date: "", time: date };
}

function logLevel(item: SystemLog | null) {
  const explicit = detailText(item, "log_level").trim().toLowerCase();
  if (explicit) return explicit;
  const outcome = detailText(item, "outcome").trim();
  if (outcome) return outcome === "failed" ? "warning" : "info";
  const status = detailText(item, "status").trim();
  return status === "failed" || Number(status) >= 400 ? "warning" : "info";
}

function statusText(item: SystemLog | null) {
  const status = detailValue(item, "status");
  if (status === "success") return "成功";
  if (status === "failed") return "失败";
  if (typeof status === "string" || typeof status === "number") return String(status);
  const outcome = detailValue(item, "outcome");
  if (outcome === "success") return "成功";
  if (outcome === "failed") return "失败";
  return "-";
}

function formatDuration(item: SystemLog | null) {
  const value = detailValue(item, "duration_ms") ?? detailValue(item, "response_time");
  const duration = typeof value === "number" ? value : Number(value);
  return Number.isFinite(duration) ? `${(duration / 1000).toFixed(2)} s` : "-";
}

function durationMs(item: SystemLog | null) {
  const value = detailValue(item, "duration_ms") ?? detailValue(item, "response_time");
  const duration = typeof value === "number" ? value : Number(value);
  return Number.isFinite(duration) ? duration : 0;
}

function statusBadgeVariant(item: SystemLog | null) {
  const status = detailValue(item, "status");
  if (status === "success") return "default";
  if (status === "failed") return "destructive";
  const numeric = typeof status === "number" ? status : Number(status);
  if (Number.isFinite(numeric)) {
    if (numeric >= 500) return "destructive";
    if (numeric >= 400) return "outline";
    return "default";
  }
  const outcome = detailValue(item, "outcome");
  if (outcome === "success") return "default";
  if (outcome === "failed") return "destructive";
  return "secondary";
}

function levelBadgeVariant(level: string) {
  if (level === "error") return "destructive";
  if (level === "warning") return "outline";
  return "secondary";
}

function levelLabel(level: string) {
  if (level === "error") return "错误";
  if (level === "warning") return "警告";
  return "信息";
}

function levelDotClass(level: string) {
  if (level === "error") return "bg-destructive";
  if (level === "warning") return "bg-chart-4";
  return "bg-muted-foreground";
}

function methodBadgeVariant(method: string) {
  if (method === "POST") return "outline";
  if (method === "DELETE") return "destructive";
  if (method === "PATCH" || method === "PUT") return "outline";
  return "secondary";
}

function getUrls(item: SystemLog | null) {
  const urls = item?.detail?.urls;
  return Array.isArray(urls) ? urls.filter((url): url is string => typeof url === "string") : [];
}

function detailLabel(key: string) {
  return detailLabels[key] || key;
}

function isPrimitiveDetail(value: unknown) {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

function isDisplayableDetailValue(value: unknown) {
  return isPrimitiveDetail(value) && value !== null && value !== undefined && value !== "";
}

function formatDetailValue(key: string, value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if ((key === "duration_ms" || key === "response_time") && typeof value === "number") return `${(value / 1000).toFixed(2)} s`;
  if (key === "status" || key === "outcome") {
    if (value === "success") return "成功";
    if (value === "failed") return "失败";
  }
  if (key === "auth_kind") {
    if (value === "session") return "登录会话";
    if (value === "api_key") return "本地凭据";
  }
  if (typeof value === "boolean") return value ? "是" : "否";
  return String(value);
}

function isRedundantDetailEntry(item: SystemLog | null, key: string, value: unknown) {
  if (summaryDetailKeys.has(key)) {
    return true;
  }
  const text = primitiveText(value);
  if (key === "session_name" && detailText(item, "auth_kind") === "session" && text === "登录会话") {
    return true;
  }
  if (text && ["username", "key_name", "session_name", "subject_id", "key_id"].includes(key)) {
    return actorText(item) === text;
  }
  return false;
}

function getDetailGroupEntries(item: SystemLog | null, keys: readonly string[]) {
  const detail = item?.detail || {};
  return keys
    .filter((key) => key in detail && isDisplayableDetailValue(detail[key]) && !isRedundantDetailEntry(item, key, detail[key]))
    .map((key) => [key, detail[key]] as const);
}

function getExtraDetailEntries(item: SystemLog | null) {
  const detail = item?.detail || {};
  const skipped = new Set([...summaryDetailKeys, ...groupedDetailKeys, ...payloadDetailKeys, "urls", "error"]);
  return Object.entries(detail).filter(([key, value]) => !skipped.has(key) && isDisplayableDetailValue(value));
}

function getDetailFieldSections(item: SystemLog | null) {
  const sections: DetailFieldSection[] = detailSectionDefinitions
    .map((section) => ({
      title: section.title,
      entries: getDetailGroupEntries(item, section.keys),
    }))
    .filter((section) => section.entries.length > 0);
  const modelUsage = item?.detail?.model_usage;
  if (modelUsage && typeof modelUsage === "object") {
    const counts = modelUsage as Record<string, unknown>;
    const entries = ["input_tokens", "output_tokens", "total_tokens", "cache_read_tokens", "cache_write_tokens"]
      .filter(key => typeof counts[key] === "number")
      .map(key => [key, counts[key]] as const);
    if (entries.length) sections.push({ title: "模型用量", entries });
  }
  const extraEntries = getExtraDetailEntries(item);
  if (extraEntries.length > 0) {
    sections.push({ title: "其他", entries: extraEntries });
  }
  return sections;
}

function detailJSON(item: SystemLog | null) {
  return JSON.stringify(item?.detail || {}, null, 2);
}

function normalizeFilters(filters: SystemLogFilters): SystemLogFilters {
  return {
    username: filters.username?.trim() || "",
    module: filters.module?.trim() || "",
    summary: filters.summary?.trim() || "",
    method: filters.method || "all",
    status: filters.status || "all",
    ip_address: filters.ip_address?.trim() || "",
    operation_type: filters.operation_type?.trim() || "",
    log_level: filters.log_level || "all",
    view: filters.view ? normalizeLogView(filters.view) : undefined,
    start_date: filters.start_date || "",
    end_date: filters.end_date || filters.start_date || "",
  };
}

function activeFilterCount(filters: SystemLogFilters, defaultView: LogView) {
  const normalized = normalizeFilters(filters);
  return [
    Boolean(normalized.view && normalized.view !== defaultView),
    Boolean(normalized.username),
    Boolean(normalized.module),
    Boolean(normalized.summary),
    Boolean(normalized.ip_address),
    Boolean(normalized.operation_type),
    normalized.method !== "all",
    normalized.status !== "all",
    normalized.log_level !== "all",
    Boolean(normalized.start_date || normalized.end_date),
  ].filter(Boolean).length;
}

function LogsContent() {
  const loadLogsAbortRef = useRef<AbortController | null>(null);
  const loadLogsRequestRef = useRef(0);
  const logCursorStackRef = useRef<string[]>(resetLogCursorStack());
  const initialFilters = createEmptyFilters();
  const [items, setItems] = useState<SystemLog[]>([]);
  const [defaultLogView, setDefaultLogView] = useState<LogView>("meaningful");
  const [resolvedLogView, setResolvedLogView] = useState<LogView>("meaningful");
  const [filters, setFilters] = useState<SystemLogFilters>(initialFilters);
  const [query, setQuery] = useState<SystemLogFilters>(initialFilters);
  const [detailLog, setDetailLog] = useState<SystemLog | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [advancedDraft, setAdvancedDraft] = useState<SystemLogFilters | null>(null);
  const detailUrls = getUrls(detailLog);
  const detailImages = detailUrls.map((url, index) => ({ id: `${index}`, src: url }));
  const detailMethod = detailText(detailLog, "method");
  const detailFieldSections = getDetailFieldSections(detailLog);
  const currentRows = items;
  const activeFilters = activeFilterCount(query, defaultLogView);
  const { errorCount, warningCount, slowRequestCount } = useMemo(() => {
    let errorCount = 0;
    let warningCount = 0;
    let slowRequestCount = 0;
    for (const item of items) {
      const level = logLevel(item);
      if (level === "error" || statusBadgeVariant(item) === "destructive") errorCount++;
      if (level === "warning") warningCount++;
      if (durationMs(item) >= 3000) slowRequestCount++;
    }
    return { errorCount, warningCount, slowRequestCount };
  }, [items]);

  const loadLogs = useCallback(async (
    nextQuery: SystemLogFilters,
    options: { cursor?: string; pageSize: number; reset?: boolean; targetPage?: number },
  ) => {
    const targetPage = options.targetPage || 1;
    if (options.reset) {
      logCursorStackRef.current = resetLogCursorStack();
      setItems([]);
      setPage(1);
      setHasMore(false);
    }
    const requestID = loadLogsRequestRef.current + 1;
    loadLogsRequestRef.current = requestID;
    loadLogsAbortRef.current?.abort();
    const controller = new AbortController();
    loadLogsAbortRef.current = controller;
    setIsLoading(true);
    setLoadError("");
    try {
      const data = await fetchSystemLogs(nextQuery, {
        signal: controller.signal,
        cursor: options.cursor,
        pageSize: options.pageSize,
      });
      if (requestID !== loadLogsRequestRef.current) return;
      logCursorStackRef.current = recordLogPageCursor(
        logCursorStackRef.current,
        targetPage,
        data.snapshot_cursor,
        data.next_cursor,
        data.has_more,
      );
      setItems(data.items);
      setDefaultLogView(normalizeLogView(data.default_view));
      setResolvedLogView(normalizeLogView(data.view));
      setHasMore(data.has_more);
      setPage(targetPage);
    } catch (error) {
      if (controller.signal.aborted || requestID !== loadLogsRequestRef.current) return;
      const message = error instanceof Error ? error.message : "加载日志失败";
      setLoadError(message);
      if (!options.reset) toast.error(message);
    } finally {
      if (requestID === loadLogsRequestRef.current) {
        setIsLoading(false);
        if (loadLogsAbortRef.current === controller) loadLogsAbortRef.current = null;
      }
    }
  }, []);

  const loadFirstLogPage = useCallback((nextQuery: SystemLogFilters, requestPageSize: number) => {
    return loadLogs(nextQuery, { cursor: "", pageSize: requestPageSize, reset: true, targetPage: 1 });
  }, [loadLogs]);

  const handlePageChange = (targetPage: number) => {
    const cursor = logCursorForPage(logCursorStackRef.current, targetPage);
    if (cursor === null) return;
    void loadLogs({ ...query, view: resolvedLogView }, { cursor, pageSize, targetPage });
  };

  const updateFilter = (key: keyof SystemLogFilters, value: string) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setQuery(normalizeFilters(filters));
  };

  const retryLogs = () => void loadFirstLogPage(query, pageSize);

  const clearFilters = () => {
    const nextFilters = createEmptyFilters();
    setFilters(nextFilters);
    setQuery(nextFilters);
    setAdvancedDraft(null);
  };

  const applyAdvancedFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!advancedDraft) return;
    setFilters(advancedDraft);
    setQuery(normalizeFilters(advancedDraft));
    setAdvancedDraft(null);
  };

  const openDetail = (item: SystemLog) => {
    setDetailLog(item);
    setDetailOpen(true);
  };


  useEffect(() => {
    void loadFirstLogPage(query, pageSize);
    return () => {
      loadLogsRequestRef.current += 1;
      loadLogsAbortRef.current?.abort();
    };
  }, [loadFirstLogPage, pageSize, query]);

  const primaryFilters = (values: SystemLogFilters, onChange: (next: SystemLogFilters) => void) => (
    <>
      <Select value={values.view || defaultLogView} onValueChange={(value) => onChange({ ...values, view: normalizeLogView(value) })}>
        <SelectTrigger className="w-full xl:w-[150px]" aria-label="日志视图"><SelectValue /></SelectTrigger>
        <SelectContent>
          {logViewOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={values.log_level || "all"} onValueChange={(value) => onChange({ ...values, log_level: value })}>
        <SelectTrigger className="w-full xl:w-[128px]" aria-label="日志级别"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部级别</SelectItem>
          {logLevelOptions.map((level) => <SelectItem key={level} value={level}>{level}</SelectItem>)}
        </SelectContent>
      </Select>
      <DateRangeFilter
        className="col-span-2 xl:w-[240px]"
        startDate={values.start_date || ""}
        endDate={values.end_date || ""}
        onChange={(startDate, endDate) => {
          onChange({ ...values, start_date: startDate, end_date: endDate });
        }}
      />
    </>
  );

  return (
    <ManagementPage data-logs-layout aria-label="请求日志">
      <ManagementHeader title="请求日志" className="pt-4" action={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums sm:gap-x-5" role="status">
          <span className="hidden sm:inline">本页 {isLoading && !items.length ? "—" : items.length} 条</span>
          <span className="flex items-center gap-1.5">
            <span className={`size-1.5 rounded-full ${levelDotClass("error")}`} />
            本页错误 <strong className="text-foreground">{errorCount}</strong>
          </span>
          <span className="flex items-center gap-1.5">
            <span className={`size-1.5 rounded-full ${levelDotClass("warning")}`} />
            本页警告 <strong className="text-foreground">{warningCount}</strong>
          </span>
          <span data-tooltip="慢请求（≥ 3 秒）">慢请求<span className="max-sm:sr-only">（≥ 3 秒）</span> <strong className="text-foreground">{slowRequestCount}</strong></span>
        </div>
      } />
      <ManagementPanel className="flex-1">
        <ManagementToolbar>
          <form className="flex min-w-0 flex-wrap items-center gap-2" onSubmit={handleSearch}>
              <SearchInput aria-label="搜索日志摘要或接口" placeholder="搜索摘要或接口" value={filters.summary || ""} onValueChange={(value) => updateFilter("summary", value)} containerClassName="flex-1 sm:max-w-md" />
              <div className="hidden gap-2 xl:flex">{primaryFilters(filters, setFilters)}</div>
              <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
                <Button type="submit" disabled={isLoading} className="flex-1 xl:flex-none">
                  {isLoading ? <Spinner /> : <Search  />}
                  查询
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1 xl:flex-none"
                  aria-haspopup="dialog"
                  onClick={() => setAdvancedDraft(filters)}
                >
                  <ListFilter  />
                  <span><span className="hidden xl:inline">更多</span>筛选</span>
                  {activeFilters > 0 ? <Badge variant="secondary" className="min-w-5">{activeFilters}</Badge> : null}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={retryLogs}
                  disabled={isLoading}
                  size="icon"
                  data-tooltip="刷新"
                  aria-label="刷新"
                >
                  {isLoading ? <Spinner /> : <RefreshCw />}
                </Button>
                {activeFilters ? <Button type="button" variant="outline" size="icon" aria-label="清空筛选" data-tooltip="清空筛选" onClick={clearFilters}><X /></Button> : null}
              </div>
          </form>
        </ManagementToolbar>

        {loadError && items.length === 0 ? (
          <PageError headingLevel={2} title="日志加载失败" description={loadError}><PageErrorRetry onClick={retryLogs}>重试</PageErrorRetry></PageError>
        ) : (
          <ScrollArea className="flex-1" contentClassName="@container/logs min-h-full [&_[data-slot=table-container]]:overflow-visible">
            <div className="hidden min-h-full flex-col @[1040px]/logs:flex">
            <Table aria-label="请求日志" aria-busy={isLoading} className="table-fixed">
              <TableHeader className="sticky top-0 z-10 bg-muted">
                <TableRow>
                  <TableHead className="w-32 pl-page">时间</TableHead>
                  <TableHead>事件</TableHead>
                  <TableHead className="w-[16%]">操作人</TableHead>
                  <TableHead className="w-[12%]">模块</TableHead>
                  <TableHead className="w-32">状态</TableHead>
                  <TableHead className="w-24 text-right">耗时</TableHead>
                  <TableHead className="w-14"><span className="sr-only">详情</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {currentRows.map((item, index) => {
                  const method = detailText(item, "method");
                  const level = logLevel(item);
                  const eventPath = eventPathText(item);
                  const time = logTimeParts(item);
                  return (
                    <TableRow key={`${item.time}-${index}`} data-item-surface className="cursor-pointer" onClick={() => openDetail(item)}>
                      <TableCell className="py-3 pl-page">
                        <div className="font-mono text-xs tabular-nums text-foreground">{time.time}</div>
                        {time.date ? <div className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">{time.date}</div> : null}
                      </TableCell>
                      <TableCell className="min-w-0">
                        <div className="flex min-w-0 items-center gap-2">
                          {method ? <Badge variant={methodBadgeVariant(method)} className="shrink-0">{method}</Badge> : null}
                          <span className="truncate font-medium" data-tooltip={eventText(item)}>{eventText(item)}</span>
                        </div>
                        {eventPath ? <div className="mt-1 truncate font-mono text-xs text-muted-foreground" data-tooltip={eventPath}>{eventPath}</div> : null}
                      </TableCell>
                      <TableCell className="min-w-0">
                        <div className="truncate text-foreground">{actorText(item)}</div>
                        {detailText(item, "ip_address") ? <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{detailText(item, "ip_address")}</div> : null}
                      </TableCell>
                      <TableCell><Badge variant="secondary" className="max-w-full truncate">{moduleText(item)}</Badge></TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={statusBadgeVariant(item)} >{statusText(item)}</Badge>
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
                            <span className={`size-1.5 rounded-full ${levelDotClass(level)}`} />
                            {levelLabel(level)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">{formatDuration(item)}</TableCell>
                      <TableCell className="pr-page-end text-right">
                        <Button
                          data-item-action
                          variant="ghost"
                          size="icon"

                          aria-label="查看日志详情"
                          data-tooltip="查看详情"
                          onClick={(event) => {
                            event.stopPropagation();
                            openDetail(item);
                          }}
                        >
                          <Eye  />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!isLoading && items.length === 0 ? (
                  <TableRow >
                    <TableCell colSpan={7} >
                      <EmptyState compact icon={ListFilter} title={activeFilters > 0 ? "没有匹配的日志" : "暂无日志"} description={activeFilters > 0 ? "调整筛选条件后再试" : "系统产生操作记录后会显示在这里"} />
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
            {isLoading && items.length === 0 ? <LoadingState className="min-h-40 flex-1" label="正在加载日志" /> : null}
            </div>
            <div className="flex min-h-full flex-col @[1040px]/logs:hidden">
            <ItemGroup className="gap-0! pl-page pr-page-end" aria-label="请求日志" aria-busy={isLoading}>
              {currentRows.map((item, index) => (
                <Fragment key={`${item.time}-${index}`}>
                  {index > 0 ? <ItemSeparator className="my-0" /> : null}
                  <Item data-item-surface className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 px-0 py-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge variant={statusBadgeVariant(item)}>{statusText(item)}</Badge>
                      <time className="text-xs text-muted-foreground tabular-nums">{item.time}</time>
                      <span className="ml-auto font-mono text-xs">{formatDuration(item)}</span>
                    </div>
                    <div className="col-span-full flex min-w-0 items-start gap-2">
                      {detailText(item, "method") ? <Badge variant={methodBadgeVariant(detailText(item, "method"))}>{detailText(item, "method")}</Badge> : null}
                      <span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{eventText(item)}</span>
                    </div>
                    {eventPathText(item) ? <code className="col-span-full break-all text-xs text-muted-foreground">{eventPathText(item)}</code> : null}
                    <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="break-all">{actorText(item)}</span>
                      <span className="break-all">{moduleText(item)}</span>
                      <span>{levelLabel(logLevel(item))}</span>
                    </div>
                    <Button data-item-action variant="ghost" size="icon" className="col-start-2 row-start-1" onClick={() => openDetail(item)} aria-label="查看日志详情" data-tooltip="查看详情"><Eye /></Button>
                  </Item>
                </Fragment>
              ))}
              {!isLoading && items.length === 0 ? <EmptyState compact icon={ListFilter} title={activeFilters > 0 ? "没有匹配的日志" : "暂无日志"} description="调整筛选条件后再试" /> : null}
            </ItemGroup>
            {isLoading && items.length === 0 ? <LoadingState className="min-h-40 flex-1" label="正在加载日志" /> : null}
            </div>
          </ScrollArea>
        )}
          <ManagementPagination
            mode="cursor"
            page={page}
            currentItems={items.length}
            hasMore={hasMore}
            pageSize={pageSize}
            pageSizeOptions={pageSizeOptions}
            disabled={isLoading}
            onPageChange={handlePageChange}
            onPageSizeChange={(value) => {
              setPageSize(value);
            }}
          />
      </ManagementPanel>

      <Dialog open={advancedDraft !== null} onOpenChange={(open) => { if (!open) setAdvancedDraft(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>更多筛选</DialogTitle>
            <DialogDescription>按操作信息和请求状态缩小查询范围。</DialogDescription>
          </DialogHeader>
          <ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1">
            <form id="log-advanced-filters" onSubmit={applyAdvancedFilters} className="grid gap-4 py-1 sm:grid-cols-2">
              {advancedDraft ? <div className="col-span-full grid grid-cols-2 gap-2 xl:hidden">{primaryFilters(advancedDraft, setAdvancedDraft)}</div> : null}
              {([["username", "操作人"], ["module", "模块"], ["ip_address", "IP 地址"], ["operation_type", "操作类型"]] as const).map(([key, label]) => (
                <LabeledField key={key} label={label}>
                  {(id) => <Input id={id} value={advancedDraft?.[key] || ""} onChange={(event) => {
                    const value = event.target.value;
                    setAdvancedDraft((current) => current && { ...current, [key]: value });
                  }} />}
                </LabeledField>
              ))}
              <LabeledField label="请求方法">
                {(id) => <Select value={advancedDraft?.method || "all"} onValueChange={(method) => setAdvancedDraft((current) => current && { ...current, method })}>
                  <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部方法</SelectItem>
                    {methodOptions.map((method) => <SelectItem key={method} value={method}>{method}</SelectItem>)}
                  </SelectContent>
                </Select>}
              </LabeledField>
              <LabeledField label="请求状态">
                {(id) => <Select value={advancedDraft?.status || "all"} onValueChange={(status) => setAdvancedDraft((current) => current && { ...current, status })}>
                  <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    {statusOptions.map((status) => <SelectItem key={status.value} value={status.value}>{status.label}</SelectItem>)}
                  </SelectContent>
                </Select>}
              </LabeledField>
            </form>
          </ScrollArea>
          <DialogFooter className="flex-row flex-wrap justify-end">
            <Button type="button" variant="ghost" onClick={clearFilters}><X />清空筛选</Button>
            <Button type="submit" form="log-advanced-filters">应用筛选</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="flex max-h-[90dvh] w-[min(94vw,980px)] grid-rows-none flex-col overflow-hidden sm:max-w-none">
          <DialogHeader className="shrink-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-2">
                <DialogTitle>日志详情</DialogTitle>
                <DialogDescription className="sr-only">查看请求摘要、响应状态和详细日志。</DialogDescription>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <Badge variant="secondary" >{moduleText(detailLog)}</Badge>
                  <Badge variant={statusBadgeVariant(detailLog)} >{statusText(detailLog)}</Badge>
                  <Badge variant={levelBadgeVariant(logLevel(detailLog))} >{logLevel(detailLog)}</Badge>
                  <span>{detailLog?.time || "—"}</span>
                </div>
              </div>
              <CodeBlockCopyButton variant="outline" size="default" className="shrink-0 self-start" value={detailJSON(detailLog)}>复制 JSON</CodeBlockCopyButton>
            </div>
          </DialogHeader>
          <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain"><div className="min-w-0 py-1">
            <div className="space-y-4">
              <section className="space-y-3">
                <div className="text-sm font-semibold text-foreground">摘要</div>
                <Card className="p-4 gap-0">
                  <div className="break-words text-sm font-medium text-foreground">{detailLog?.summary || "—"}</div>
                  <div className="mt-3 grid min-w-0 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <div className="text-xs text-muted-foreground">操作人</div>
                      <div className="mt-1 truncate font-medium text-foreground">{actorText(detailLog)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">模块</div>
                      <div className="mt-1 truncate font-medium text-foreground">{moduleText(detailLog)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">接口</div>
                      <div className="mt-1 flex min-w-0 items-center gap-2 font-medium text-foreground">
                        {detailMethod ? <Badge variant={methodBadgeVariant(detailMethod)} className="shrink-0">{detailMethod}</Badge> : null}
                        <span className="truncate">{pathText(detailLog)}</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">耗时</div>
                      <div className="mt-1 font-medium text-foreground">{formatDuration(detailLog)}</div>
                    </div>
                  </div>
                </Card>
              </section>

              {detailFieldSections.length > 0 ? (
                <section className="space-y-3">
                  <div className="text-sm font-semibold text-foreground">补充信息</div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {detailFieldSections.map((section) => (
                      <Card key={section.title} className="min-w-0 p-3 gap-0">
                        <div className="mb-2 text-xs font-semibold text-muted-foreground">{section.title}</div>
                        <div className="space-y-2">
                          {section.entries.map(([key, value]) => (
                            <div key={key} className="flex min-w-0 items-start justify-between gap-4 text-sm">
                              <span className="shrink-0 text-muted-foreground">{detailLabel(key)}</span>
                              <span className="min-w-0 break-words text-right font-medium text-foreground">{formatDetailValue(key, value)}</span>
                            </div>
                          ))}
                        </div>
                      </Card>
                    ))}
                  </div>
                </section>
              ) : null}

              {typeof detailLog?.detail?.error === "string" && detailLog.detail.error ? (
                <section className="space-y-3">
                  <div className="text-sm font-semibold text-foreground">错误信息</div>
                  <CodeBlock variant="destructive"><CodeBlockContent wrap className="max-h-48">{detailLog.detail.error}</CodeBlockContent></CodeBlock>
                </section>
              ) : null}

              {detailUrls.length ? (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-sm font-semibold text-foreground">图片结果</div>
                    <Badge variant="secondary" >{detailUrls.length} 张</Badge>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                    {detailUrls.map((url, index) => (
                      <Button variant="outline"
                        key={url}
                        type="button"
                        className="block h-auto justify-start whitespace-normal p-0 group overflow-hidden text-left"
                        onClick={() => {
                          setLightboxIndex(index);
                          setLightboxOpen(true);
                        }}
                      >
                        <div className="aspect-square overflow-hidden bg-muted">
                          <AuthenticatedImage src={url} alt="" className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.02]" />
                        </div>
                        <div className="truncate border-t border-border px-3 py-2 text-xs text-muted-foreground">{url}</div>
                      </Button>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
        </DialogContent>
      </Dialog>
      <ImageLightbox
        images={detailImages}
        currentIndex={lightboxIndex}
        open={lightboxOpen}
        onOpenChange={setLightboxOpen}
        onIndexChange={setLightboxIndex}
      />
    </ManagementPage>
  );
}

export default function LogsPage() {
  const { isCheckingAuth, session } = useAuthGuard(undefined, "/logs");
  if (isCheckingAuth || !session) {
    return <PageLoading label="正在加载请求日志" />;
  }
  return <LogsContent key={session.key} />;
}
