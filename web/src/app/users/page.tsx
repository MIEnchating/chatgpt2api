"use client";

import { Label } from "@/components/ui/label";
import { LabeledField } from "@/components/labeled-field";
import { Spinner } from "@/components/ui/spinner";
import { ErrorAlert } from "@/components/error-alert";
import { AlertTitle, AlertDescription } from "@/components/ui/alert";

import { PasswordInput } from "@/components/password-input";

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownIcon as ArrowDown } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowUpIcon as ArrowUp } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { ArrowsDownUpIcon as ArrowUpDown } from "@phosphor-icons/react/dist/csr/ArrowsDownUp";
import { ProhibitIcon as Ban } from "@phosphor-icons/react/dist/csr/Prohibit";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckCircleIcon as CheckCircle2 } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { KeyIcon as KeyRound } from "@phosphor-icons/react/dist/csr/Key";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { ArrowClockwiseIcon as RefreshCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ShieldCheckIcon as ShieldCheck } from "@phosphor-icons/react/dist/csr/ShieldCheck";
import { WarningIcon as TriangleAlert } from "@phosphor-icons/react/dist/csr/Warning";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { UserIcon as UserRound } from "@phosphor-icons/react/dist/csr/User";
import { FunnelIcon } from "@phosphor-icons/react/dist/csr/Funnel";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { toast } from "sonner";

import { ManagementHeader, ManagementPage, ManagementPagination, ManagementPanel, ManagementToolbar } from "@/components/management-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { Item, ItemGroup, ItemSeparator } from "@/components/ui/item";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PageLoading } from "@/components/page-loading";
import { LoadingState } from "@/components/ui/loading-state";
import { SearchInput } from "@/components/ui/search-input";
import { PageError, PageErrorRetry } from "@/components/page-error";
import { EmptyState } from "@/components/ui/empty-state";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipHint } from "@/components/ui/tooltip";
import {
  createManagedUser,
  deleteManagedUser,
  fetchManagedRoles,
  fetchManagedUsers,
  updateManagedUser,
  type CreateManagedUserPayload,
  type ManagedUser,
  type ManagedRole,
} from "@/lib/api";
import { useAuthGuard } from "@/lib/use-auth-guard";

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDateTime(value?: string | null) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return dateTimeFormatter.format(date);
}

function normalizeManagedUsers(items: ManagedUser[] | null | undefined) {
  return Array.isArray(items) ? items : [];
}

function normalizeManagedRoles(items: ManagedRole[] | null | undefined) {
  return Array.isArray(items) ? items : [];
}

type CreateUserForm = {
  username: string;
  name: string;
  password: string;
  confirmPassword: string;
  role_id: string;
  enabled: boolean;
};

type CreateUserErrors = Partial<Record<"username" | "password" | "confirmPassword", string>>;

const accountUsernamePattern = /^[a-z0-9][a-z0-9_.-]{2,31}$/;
const userPageSizeOptions = ["10", "20", "50", "100"];
type UserSortField = "id" | "name" | "role_name" | "call_count" | "last_used_at";
type UserSortOrder = "asc" | "desc";

function defaultUserSortOrder(field: UserSortField): UserSortOrder {
  switch (field) {
    case "name":
    case "role_name":
      return "asc";
    default:
      return "desc";
  }
}

function createEmptyUserForm(roleId = ""): CreateUserForm {
  return {
    username: "",
    name: "",
    password: "",
    confirmPassword: "",
    role_id: roleId,
    enabled: true,
  };
}

function validateCreateUserForm(values: CreateUserForm) {
  const errors: CreateUserErrors = {};
  const username = values.username.trim().toLowerCase();

  if (!accountUsernamePattern.test(username)) {
    errors.username = "用户名需为 3-32 位小写字母、数字、点、下划线或短横线，并以字母或数字开头";
  }
  const passwordBytes = new TextEncoder().encode(values.password).length;
  if (passwordBytes < 8) {
    errors.password = "密码长度不能少于 8 字节";
  } else if (passwordBytes > 72) {
    errors.password = "密码长度不能超过 72 字节";
  }
  if (!values.confirmPassword) {
    errors.confirmPassword = "请确认密码";
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = "两次输入的密码不一致";
  }

  return errors;
}

function createUserPayload(values: CreateUserForm): CreateManagedUserPayload {
  return {
    username: values.username.trim().toLowerCase(),
    name: values.name.trim(),
    password: values.password,
    role_id: values.role_id,
    enabled: values.enabled,
  };
}

function providerFilterLabel(provider?: string) {
  if (provider === "local") {
    return "本地账号";
  }
  if (provider === "newapi") {
    return "云棉";
  }
  if (provider === "linuxdo") {
    return "LinuxDo";
  }
  return provider || "未知";
}

function userSourceLabel(user: Pick<ManagedUser, "provider" | "username" | "has_session">) {
  if (user.provider === "local") {
    if (user.username) {
      return "账号用户";
    }
    if (user.has_session) {
      return "登录会话";
    }
    return "本地账号";
  }
  if (user.provider === "newapi") {
    return "云棉用户";
  }
  if (user.provider === "linuxdo") {
    return "LinuxDo 用户";
  }
  return user.provider || "未知";
}

function numeric(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

const compactNumberFormatter = new Intl.NumberFormat("zh-CN", {
  maximumFractionDigits: 1,
  notation: "compact",
});

const usageDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "UTC",
  day: "2-digit",
  month: "2-digit",
});

type NormalizedUsagePoint = {
  date: string;
  calls: number;
  success: number;
  failure: number;
};

function formatCompactNumber(value: unknown) {
  return compactNumberFormatter.format(numeric(value));
}

function formatUsageDate(value?: string) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return usageDateFormatter.format(date);
}

function normalizeUsageCurve(points?: ManagedUser["usage_curve"]): NormalizedUsagePoint[] {
  if (!Array.isArray(points)) {
    return [];
  }
  return points
    .filter((point) => Boolean(point.date))
    .map((point) => ({
      date: point.date,
      calls: numeric(point.calls),
      success: numeric(point.success),
      failure: numeric(point.failure),
    }))
    .sort((left, right) => left.date.localeCompare(right.date));
}

function todayCallCount(user: ManagedUser) {
  const points = user.usage_curve;
  if (!Array.isArray(points)) return 0;
  let latest: (typeof points)[number] | undefined;
  for (const point of points) {
    if (point.date && (!latest || point.date.localeCompare(latest.date) >= 0)) latest = point;
  }
  return numeric(latest?.calls);
}

const UsageSparkline = memo(function UsageSparkline({ points }: { points?: ManagedUser["usage_curve"] }) {
  const safePoints = normalizeUsageCurve(points);

  if (safePoints.length === 0) {
    return (
      <EmptyState compact title="暂无调用"
        className="h-12 min-h-0 min-w-0 max-w-44 flex-1 p-1"
        aria-label="调用曲线暂无数据"
      />
    );
  }

  const width = 220;
  const height = 64;
  const paddingX = 8;
  const paddingTop = 8;
  const paddingBottom = 12;
  const baselineY = height - paddingBottom;
  const plotWidth = width - paddingX * 2;
  const plotHeight = height - paddingTop - paddingBottom;
  const calls = safePoints.map((point) => point.calls);
  const maxCalls = Math.max(...calls);
  const minCalls = Math.min(...calls);
  const hasVariation = maxCalls > minCalls;
  const valueRange = Math.max(1, maxCalls - minCalls);
  const chartPoints = safePoints.map((point, index) => {
    const x = safePoints.length === 1 ? width / 2 : paddingX + (index / (safePoints.length - 1)) * plotWidth;
    const y = hasVariation
      ? paddingTop + ((maxCalls - point.calls) / valueRange) * plotHeight
      : maxCalls === 0
        ? baselineY
        : paddingTop + plotHeight / 2;
    return { point, x, y };
  });
  const firstPoint = chartPoints[0];
  const lastPoint = chartPoints[chartPoints.length - 1];
  const linePath = chartPoints.length === 1
    ? `M ${firstPoint.x - 12} ${firstPoint.y} L ${firstPoint.x + 12} ${firstPoint.y}`
    : chartPoints.map(({ x, y }, index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
  const areaPath = chartPoints.length === 1
    ? `M ${firstPoint.x - 12} ${baselineY} L ${firstPoint.x - 12} ${firstPoint.y} L ${firstPoint.x + 12} ${firstPoint.y} L ${firstPoint.x + 12} ${baselineY} Z`
    : `${linePath} L ${lastPoint.x} ${baselineY} L ${firstPoint.x} ${baselineY} Z`;
  const peakPoint = safePoints.reduce((peak, point) => (point.calls > peak.calls ? point : peak), safePoints[0]);
  const latestPoint = lastPoint.point;
  const label = `近 ${safePoints.length} 日调用曲线，今日 ${latestPoint.calls} 次，峰值 ${peakPoint.calls} 次`;

  return (
    <div className="min-w-0 max-w-44 flex-1 space-y-0.5" aria-label={label}>
      <div className="h-10">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" className="h-full w-full">
          <title>{label}</title>
          <line x1={paddingX} x2={width - paddingX} y1={paddingTop} y2={paddingTop} className="stroke-border/70" strokeDasharray="3 5" />
          <line x1={paddingX} x2={width - paddingX} y1={baselineY} y2={baselineY} className="stroke-border/70" />
          <path d={areaPath} className="fill-primary opacity-10 dark:opacity-15" />
          <path d={linePath} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" className="text-primary" />
          {chartPoints.map(({ point, x, y }, index) => {
            const isLatest = index === chartPoints.length - 1;
            return (
              <circle
                key={point.date}
                cx={x}
                cy={y}
                r={isLatest ? 3.4 : 2.4}
                className={isLatest ? "fill-primary" : "fill-background stroke-primary"}
                strokeWidth={isLatest ? 0 : 1.6}
              >
                <title>{`${point.date} 调用 ${point.calls} 次，成功 ${point.success} 次，失败 ${point.failure} 次`}</title>
              </circle>
            );
          })}
        </svg>
      </div>
      <div className="flex items-center justify-between gap-1 text-[11px] leading-4 text-muted-foreground tabular-nums">
        <span className="truncate">{formatUsageDate(safePoints[0].date)}-{formatUsageDate(latestPoint.date)}</span>
        <span>峰值 {formatCompactNumber(peakPoint.calls)}</span>
      </div>
    </div>
  );
});

function roleLabel(user: ManagedUser, roles: ManagedRole[]) {
  if (user.role_name) return user.role_name;
  const roleID = String(user.role_id || "").trim();
  const role = roles.find((item) => item.id === roleID);
  return role?.name || "普通用户";
}

function ManagedUserActions({ user, isPending, onRole, onToggle, onDelete }: {
  user: ManagedUser;
  isPending: boolean;
  onRole: (user: ManagedUser) => void;
  onToggle: (user: ManagedUser) => void;
  onDelete: (user: ManagedUser) => void;
}) {
  return (
    <div className="flex shrink-0 items-center justify-end gap-1">
      <Button type="button" variant="outline" size="sm" onClick={() => onRole(user)} disabled={isPending}>
        <ShieldCheck />角色
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => onToggle(user)} disabled={isPending}>
        {isPending ? <Spinner /> : user.enabled ? <Ban /> : <CheckCircle2 />}
        {user.enabled ? "禁用" : "启用"}
      </Button>
      <TooltipHint content="删除用户">
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`删除用户 ${user.name || user.username || user.id}`} onClick={() => onDelete(user)} disabled={isPending}>
          <Trash2 />
        </Button>
      </TooltipHint>
    </div>
  );
}

function UsersContent() {
  const pageActiveRef = useRef(true);
  const creatingUserRef = useRef(false);
  const pendingUserIdsRef = useRef(new Set<string>());
  const rolesLoadedRef = useRef(false);
  const loadRolesAbortRef = useRef<AbortController | null>(null);
  const loadUsersAbortRef = useRef<AbortController | null>(null);
  const loadUsersRequestRef = useRef(0);
  const [items, setItems] = useState<ManagedUser[]>([]);
  const [roles, setRoles] = useState<ManagedRole[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [rolesError, setRolesError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchText, setSearchText] = useState("");
  const [providerFilter, setProviderFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState<UserSortField>("last_used_at");
  const [sortOrder, setSortOrder] = useState<UserSortOrder>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState("20");
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [usageStatsAvailable, setUsageStatsAvailable] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(() => new Set());
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateUserForm>(() => createEmptyUserForm());
  const [createErrors, setCreateErrors] = useState<CreateUserErrors>({});
  const [isCreating, setIsCreating] = useState(false);
  const [deletingUser, setDeletingUser] = useState<ManagedUser | null>(null);
  const [roleUser, setRoleUser] = useState<ManagedUser | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [isSavingRole, setIsSavingRole] = useState(false);
  const usersQueryRef = useRef({ page, pageSize, searchText, providerFilter, statusFilter, sortBy, sortOrder });
  usersQueryRef.current = { page, pageSize, searchText, providerFilter, statusFilter, sortBy, sortOrder };

  const loadUsers = useCallback(async () => {
    if (!pageActiveRef.current) return;
    const { page, pageSize, searchText, providerFilter, statusFilter, sortBy, sortOrder } = usersQueryRef.current;
    const requestID = loadUsersRequestRef.current + 1;
    loadUsersRequestRef.current = requestID;
    loadUsersAbortRef.current?.abort();
    const controller = new AbortController();
    loadUsersAbortRef.current = controller;
    setIsLoading(true);
    setLoadError("");
    try {
      const usersData = await fetchManagedUsers({
        page,
        page_size: pageSize,
        search: searchText,
        provider: providerFilter,
        status: statusFilter,
        sort_by: sortBy,
        sort_order: sortOrder,
        signal: controller.signal,
      });
      if (requestID !== loadUsersRequestRef.current) {
        return;
      }
      setItems(normalizeManagedUsers(usersData.items));
      setTotal(Number.isFinite(usersData.total) ? usersData.total : 0);
      setTotalPages(Math.max(1, Number.isFinite(usersData.total_pages) ? usersData.total_pages : 1));
      setUsageStatsAvailable(usersData.usage_stats_available);
      if (usersData.page && usersData.page !== page) {
        setPage(usersData.page);
      }
    } catch (error) {
      if (controller.signal.aborted || requestID !== loadUsersRequestRef.current) {
        return;
      }
      setLoadError(error instanceof Error ? error.message : "加载用户失败");
    } finally {
      if (requestID === loadUsersRequestRef.current) {
        setIsLoading(false);
        if (loadUsersAbortRef.current === controller) {
          loadUsersAbortRef.current = null;
        }
      }
    }
  }, []);

  const loadRoles = async () => {
    if (!pageActiveRef.current || rolesLoadedRef.current || loadRolesAbortRef.current) return;
    const controller = new AbortController();
    loadRolesAbortRef.current = controller;
    setRolesLoading(true);
    setRolesError("");
    try {
      const { items: roleItems } = await fetchManagedRoles({ signal: controller.signal });
      if (controller.signal.aborted) return;
      const nextRoles = normalizeManagedRoles(roleItems);
      setRoles(nextRoles);
      if (!nextRoles.length) {
        setRolesError("暂无可用角色");
        return;
      }
      rolesLoadedRef.current = true;
      setCreateForm((current) => ({
        ...current,
        role_id: nextRoles.some((role) => role.id === current.role_id) ? current.role_id : nextRoles[0].id,
      }));
      setSelectedRoleId((current) => nextRoles.some((role) => role.id === current) ? current : "");
    } catch (error) {
      if (!controller.signal.aborted) setRolesError(error instanceof Error ? error.message : "加载角色失败");
    } finally {
      if (loadRolesAbortRef.current === controller) {
        loadRolesAbortRef.current = null;
        if (!controller.signal.aborted) setRolesLoading(false);
      }
    }
  };

  useEffect(() => {
    pageActiveRef.current = true;
    return () => {
      pageActiveRef.current = false;
      loadRolesAbortRef.current?.abort();
      loadRolesAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    void loadUsers();
    return () => {
      loadUsersRequestRef.current += 1;
      loadUsersAbortRef.current?.abort();
    };
  }, [loadUsers, page, pageSize, providerFilter, searchText, sortBy, sortOrder, statusFilter]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setSearchText(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  useEffect(() => {
    const visibleIds = new Set(items.map((item) => item.id));
    setSelectedUserIds((current) => {
      const next = new Set([...current].filter((id) => visibleIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [items]);

  const safePage = Math.min(page, totalPages);
  const filterCount = Number(providerFilter !== "all") + Number(statusFilter !== "all");
  const hasActiveFilters = searchInput.trim() !== "" || filterCount > 0;
  const pageUserIds = useMemo(() => items.map((item) => item.id), [items]);
  const allPageSelected = pageUserIds.length > 0 && pageUserIds.every((id) => selectedUserIds.has(id));
  const somePageSelected = pageUserIds.some((id) => selectedUserIds.has(id));
  const setItemPending = (id: string, isPending: boolean) => {
    if (isPending) pendingUserIdsRef.current.add(id);
    else pendingUserIdsRef.current.delete(id);
    setPendingIds((current) => {
      const next = new Set(current);
      if (isPending) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const toggleSelectedUser = (userId: string, checked: boolean) => {
    setSelectedUserIds((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(userId);
      } else {
        next.delete(userId);
      }
      return next;
    });
  };

  const togglePageSelection = (checked: boolean) => {
    setSelectedUserIds((current) => {
      const next = new Set(current);
      for (const id of pageUserIds) {
        if (checked) {
          next.add(id);
        } else {
          next.delete(id);
        }
      }
      return next;
    });
  };

  const handleSort = (field: UserSortField) => {
    setPage(1);
    if (sortBy === field) {
      setSortOrder((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(field);
    setSortOrder(defaultUserSortOrder(field));
  };

  const sortIcon = (field: UserSortField) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="size-3.5 opacity-45" aria-hidden="true" />;
    }
    return sortOrder === "asc" ? (
      <ArrowUp className="size-3.5" aria-hidden="true" />
    ) : (
      <ArrowDown className="size-3.5" aria-hidden="true" />
    );
  };

  const nextSortOrder = (field: UserSortField): UserSortOrder => {
    if (sortBy === field) {
      return sortOrder === "asc" ? "desc" : "asc";
    }
    return defaultUserSortOrder(field);
  };

  const sortableHead = (field: UserSortField, label: string, className: string) => (
    <TableHead
      className={className}
      aria-sort={sortBy === field ? (sortOrder === "asc" ? "ascending" : "descending") : "none"}
    >
      <Button variant="ghost"
        type="button"
        className="inline-flex items-center text-left justify-start px-0"
        onClick={() => handleSort(field)}
        disabled={field === "call_count" && !usageStatsAvailable}
        data-tooltip={field === "call_count" && !usageStatsAvailable ? "使用统计暂时不可用" : undefined}
        aria-label={`按${label}${nextSortOrder(field) === "asc" ? "升序" : "降序"}排序`}
      >
        <span>{label}</span>
        {sortIcon(field)}
      </Button>
    </TableHead>
  );

  const updateCreateField = <Key extends keyof CreateUserForm>(field: Key, value: CreateUserForm[Key]) => {
    setCreateForm((current) => ({ ...current, [field]: value }));
    if (field === "username" || field === "password" || field === "confirmPassword") {
      setCreateErrors((current) => ({ ...current, [field]: undefined }));
    }
  };

  const openCreateDialog = () => {
    if (creatingUserRef.current) return;
    const roleId = createForm.role_id || roles[0]?.id || "";
    setCreateForm(createEmptyUserForm(roleId));
    setCreateErrors({});
    setIsCreateDialogOpen(true);
    void loadRoles();
  };

  const closeCreateDialog = (open: boolean) => {
    if (creatingUserRef.current) return;
    setIsCreateDialogOpen(open);
    if (!open) {
      setCreateErrors({});
      setCreateForm(createEmptyUserForm(createForm.role_id || roles[0]?.id || ""));
    }
  };

  const handleCreate = async () => {
    if (!pageActiveRef.current || creatingUserRef.current || !rolesLoadedRef.current || !createForm.role_id) return;
    const nextErrors = validateCreateUserForm(createForm);
    if (Object.keys(nextErrors).length > 0) {
      setCreateErrors(nextErrors);
      return;
    }

    creatingUserRef.current = true;
    setIsCreating(true);
    try {
      await createManagedUser(createUserPayload(createForm));
      if (!pageActiveRef.current) return;
      setCreateForm(createEmptyUserForm(createForm.role_id));
      setCreateErrors({});
      setIsCreateDialogOpen(false);
      await loadUsers();
      if (!pageActiveRef.current) return;
      toast.success("用户已创建");
    } catch (error) {
      if (!pageActiveRef.current) return;
      toast.error(error instanceof Error ? error.message : "创建用户失败");
    } finally {
      creatingUserRef.current = false;
      if (pageActiveRef.current) setIsCreating(false);
    }
  };

  const handleToggle = async (user: ManagedUser) => {
    if (!pageActiveRef.current || pendingUserIdsRef.current.has(user.id)) return;
    setItemPending(user.id, true);
    try {
      await updateManagedUser(user.id, { enabled: !user.enabled });
      if (!pageActiveRef.current) return;
      await loadUsers();
      if (!pageActiveRef.current) return;
      toast.success(user.enabled ? "用户已禁用" : "用户已启用");
    } catch (error) {
      if (!pageActiveRef.current) return;
      toast.error(error instanceof Error ? error.message : "更新用户失败");
    } finally {
      if (pageActiveRef.current) setItemPending(user.id, false);
    }
  };

  const openRoleDialog = (user: ManagedUser) => {
    setRoleUser(user);
    setSelectedRoleId(user.role_id || "");
    void loadRoles();
  };

  const handleSaveRole = async () => {
    if (!pageActiveRef.current || !rolesLoadedRef.current || !roleUser || !selectedRoleId || pendingUserIdsRef.current.has(roleUser.id)) {
      return;
    }
    const user = roleUser;
    setIsSavingRole(true);
    setItemPending(user.id, true);
    try {
      await updateManagedUser(user.id, {
        role_id: selectedRoleId,
      });
      if (!pageActiveRef.current) return;
      await loadUsers();
      if (!pageActiveRef.current) return;
      setRoleUser(null);
      toast.success("角色已保存");
    } catch (error) {
      if (!pageActiveRef.current) return;
      toast.error(error instanceof Error ? error.message : "保存角色失败");
    } finally {
      if (pageActiveRef.current) {
        setIsSavingRole(false);
        setItemPending(user.id, false);
      }
    }
  };

  const handleDelete = async () => {
    if (!pageActiveRef.current || !deletingUser || pendingUserIdsRef.current.has(deletingUser.id)) {
      return;
    }
    const user = deletingUser;
    setItemPending(user.id, true);
    try {
      await deleteManagedUser(user.id);
      if (!pageActiveRef.current) return;
      setDeletingUser(null);
      await loadUsers();
      if (!pageActiveRef.current) return;
      toast.success("用户已删除");
    } catch (error) {
      if (!pageActiveRef.current) return;
      toast.error(error instanceof Error ? error.message : "删除用户失败");
    } finally {
      if (pageActiveRef.current) setItemPending(user.id, false);
    }
  };

  const roleLoadFeedback = rolesLoading ? (
    <LoadingState label="正在读取角色" className="min-h-12" />
  ) : rolesError ? (
    <ErrorAlert role="alert" className="flex flex-wrap items-center gap-2">
      <AlertDescription className="min-w-0 flex-1 break-words">{rolesError}</AlertDescription>
      <Button type="button" variant="outline" size="sm" onClick={() => void loadRoles()}>重试读取角色</Button>
    </ErrorAlert>
  ) : null;

  return (
    <ManagementPage data-users-layout aria-label="用户管理">
      <ManagementHeader title="用户管理" className="pt-4" action={
        <Button onClick={openCreateDialog}><Plus />创建用户</Button>
      } />
      <ManagementPanel className="flex-1">
          <ManagementToolbar>
            <Collapsible data-user-toolbar className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-2 lg:grid-cols-[minmax(0,26rem)_1fr_auto_auto]">
              <SearchInput
                value={searchInput}
                onValueChange={setSearchInput}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    setSearchText(searchInput.trim());
                    setPage(1);
                  }
                }}
                placeholder="搜索用户名、ID、所有者或会话"
              />
              <CollapsibleTrigger asChild>
                <Button variant="outline" className="max-sm:px-2 lg:hidden" aria-label={filterCount ? `筛选，已选 ${filterCount} 项` : "筛选"}>
                  <FunnelIcon /><span className="hidden sm:inline">筛选</span>
                  {filterCount ? <Badge variant="secondary">{filterCount}</Badge> : null}
                </Button>
              </CollapsibleTrigger>
              <Button
                type="button"
                variant="outline"
                size="icon"
                data-tooltip="清除筛选"
                aria-label="清除筛选"
                disabled={!hasActiveFilters}
                onClick={() => {
                  setSearchInput("");
                  setSearchText("");
                  setProviderFilter("all");
                  setStatusFilter("all");
                  setPage(1);
                }}
              >
                <X />
              </Button>
              <Button variant="outline" size="icon" data-tooltip="刷新" aria-label="刷新" onClick={() => void loadUsers()} disabled={isLoading}>
                {isLoading ? <Spinner /> : <RefreshCw />}
              </Button>
              <CollapsibleContent forceMount className="col-span-full grid grid-cols-2 gap-2 data-[state=closed]:hidden lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:grid-cols-[8rem_8rem] lg:data-[state=closed]:grid">
                <Select
                  value={providerFilter}
                  onValueChange={(value) => {
                    setProviderFilter(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full" aria-label="筛选登录来源">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部来源</SelectItem>
                    <SelectItem value="local">{providerFilterLabel("local")}</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={statusFilter}
                  onValueChange={(value) => {
                    setStatusFilter(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full" aria-label="筛选用户状态">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    <SelectItem value="enabled">已启用</SelectItem>
                    <SelectItem value="disabled">已禁用</SelectItem>
                  </SelectContent>
                </Select>
              </CollapsibleContent>
            </Collapsible>
          </ManagementToolbar>
          {loadError && !items.length ? (
            <PageError headingLevel={2} title="无法加载用户" description={loadError}>
              <PageErrorRetry onClick={() => void loadUsers()} />
            </PageError>
          ) : (
          <ScrollArea className="flex-1" contentClassName="@container/users [&_[data-slot=table-container]]:overflow-visible">
            {loadError ? <EmptyState role="alert" icon={TriangleAlert} title="无法加载用户" description={loadError} action={<Button variant="outline" onClick={() => void loadUsers()}>重试</Button>} /> : null}
            <div className="@[1060px]/users:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b py-2 pl-page pr-page-end">
                <Label className="flex items-center gap-2 text-xs">
                  <Checkbox checked={allPageSelected || (somePageSelected ? "indeterminate" : false)} onCheckedChange={(checked) => togglePageSelection(checked === true)} aria-label="选择当前页用户" />
                  选择本页
                </Label>
                <div className="flex items-center gap-1">
                  <Select value={sortBy} onValueChange={(value: UserSortField) => handleSort(value)}>
                    <SelectTrigger aria-label="用户排序字段" className="w-28 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="name">用户名称</SelectItem>
                      <SelectItem value="id">用户 ID</SelectItem>
                      <SelectItem value="role_name">角色</SelectItem>
                      <SelectItem value="call_count" disabled={!usageStatsAvailable}>调用次数</SelectItem>
                      <SelectItem value="last_used_at">使用时间</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="icon" onClick={() => handleSort(sortBy)} aria-label={sortOrder === "asc" ? "改为降序排列" : "改为升序排列"}>{sortIcon(sortBy)}</Button>
                </div>
              </div>
              <ItemGroup className="gap-0! pl-page pr-page-end" aria-label="用户列表" aria-busy={isLoading}>
                {items.map((user, index) => (
                  <Fragment key={user.id}>
                    {index > 0 ? <ItemSeparator className="my-0" /> : null}
                    <Item data-item-surface data-selected={selectedUserIds.has(user.id)} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 gap-y-2 px-0 py-3">
                      <div className="col-span-full flex min-w-0 items-start gap-3 @[40rem]/users:col-span-1">
                        <Checkbox className="mt-1" checked={selectedUserIds.has(user.id)} onCheckedChange={(checked) => toggleSelectedUser(user.id, checked === true)} aria-label={`选择 ${user.name || user.username || user.id}`} />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{user.name || "普通用户"}</span>
                            <Badge variant={user.enabled ? "secondary" : "destructive"}>{user.enabled ? "启用" : "禁用"}</Badge>
                          </div>
                          <p className="break-all text-xs text-muted-foreground">{user.username || user.id}</p>
                          <div className="flex flex-wrap gap-1.5"><Badge variant="outline" className="max-w-full"><span className="truncate">{roleLabel(user, roles)}</span></Badge><Badge variant="outline">{userSourceLabel(user)}</Badge></div>
                        </div>
                      </div>
                      <div className="col-start-2 row-start-2 @[40rem]/users:row-start-1 @[40rem]/users:row-span-2">
                        <ManagedUserActions user={user} isPending={pendingIds.has(user.id)} onRole={openRoleDialog} onToggle={handleToggle} onDelete={setDeletingUser} />
                      </div>
                      <Collapsible className="contents">
                        <CollapsibleTrigger asChild><Button variant="ghost" size="sm" className="group/details col-start-1 row-start-2 w-fit px-1"><span className="hidden @[28rem]/users:inline">账号</span>详情与用量<CaretDownIcon className="transition-transform group-aria-expanded/details:rotate-180" /></Button></CollapsibleTrigger>
                        <CollapsibleContent className="col-span-full row-start-3 pt-1">
                          <dl className="grid gap-2 text-xs text-muted-foreground @[40rem]/users:grid-cols-2 @[60rem]/users:grid-cols-4">
                            <div><dt>用户 ID</dt><dd className="break-all font-mono">{user.id}</dd></div>
                            <div><dt>创建时间</dt><dd>{formatDateTime(user.created_at)}</dd></div>
                            <div><dt>最近使用</dt><dd>{formatDateTime(user.last_used_at)}</dd></div>
                            {usageStatsAvailable ? <div><dt>近 14 日调用</dt><dd>总计 {formatCompactNumber(user.call_count)} · 今日 {formatCompactNumber(todayCallCount(user))} · 失败 {formatCompactNumber(user.failure_count)}</dd><UsageSparkline points={user.usage_curve} /></div> : <div role="status">统计暂时不可用，用户操作不受影响</div>}
                          </dl>
                        </CollapsibleContent>
                      </Collapsible>
                    </Item>
                  </Fragment>
                ))}
              </ItemGroup>
            </div>
            <div className="hidden @[1060px]/users:block">
            <Table aria-label="用户列表" aria-busy={isLoading} className="table-fixed">
              <TableHeader className="sticky top-0 z-10 bg-muted">
                <TableRow>
                  <TableHead className="w-14 pl-page">
                    <Checkbox
                      checked={allPageSelected || (somePageSelected ? "indeterminate" : false)}
                      onCheckedChange={(checked) => togglePageSelection(checked === true)}
                      aria-label="选择当前页用户"
                    />
                  </TableHead>
                  {sortableHead("name", "用户", "w-[18%]")}
                  {sortableHead("id", "用户 ID", "w-[14%]")}
                  {sortableHead("role_name", "角色", "w-[12%]")}
                  {sortableHead("call_count", "近 14 日调用", "")}
                  {sortableHead("last_used_at", "最近使用", "w-44")}
                  <TableHead className="w-48 pr-page-end text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((user) => {
                  const isPending = pendingIds.has(user.id);
                  return (
                    <TableRow key={user.id} data-item-surface data-state={selectedUserIds.has(user.id) ? "selected" : undefined}>
                      <TableCell className="pl-page">
                        <Checkbox
                          checked={selectedUserIds.has(user.id)}
                          onCheckedChange={(checked) => toggleSelectedUser(user.id, checked === true)}
                          aria-label={`选择 ${user.name || user.username || user.id}`}
                        />
                      </TableCell>
                      <TableCell className="max-w-[240px]">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <div className="truncate font-semibold text-foreground">{user.name || "普通用户"}</div>
                            <Badge variant={user.enabled ? "secondary" : "destructive"} className="shrink-0">
                              {user.enabled ? "启用" : "禁用"}
                            </Badge>
                          </div>
                          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            {user.username ? (
                              <span className="truncate" data-tooltip={user.username}>{user.username}</span>
                            ) : null}
                            <span className="shrink-0">{userSourceLabel(user)}</span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <TooltipHint content={user.id}><code className="block max-w-full truncate font-mono text-xs text-muted-foreground">
                          {user.id}
                        </code></TooltipHint>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <Badge variant="secondary" className="max-w-full">
                            <span className="truncate">{roleLabel(user, roles)}</span>
                          </Badge>
                          <code className="max-w-full truncate font-mono text-[11px] text-muted-foreground">
                            {user.role_id || "default-user"}
                          </code>
                        </div>
                      </TableCell>
                      <TableCell>
                        {usageStatsAvailable ? (
                          <div className="flex items-center gap-3">
                            <UsageSparkline points={user.usage_curve} />
                            <div className="shrink-0 space-y-0.5 text-xs text-muted-foreground tabular-nums">
                              <div>总计 {formatCompactNumber(user.call_count)}</div>
                              <div>今日 {formatCompactNumber(todayCallCount(user))}</div>
                              <div>失败 {formatCompactNumber(user.failure_count)}</div>
                            </div>
                          </div>
                        ) : (
                          <ErrorAlert
                            className="min-w-0 px-3 whitespace-normal"
                            role="status"
                          >
                            <AlertTitle>统计暂时不可用</AlertTitle>
                            <AlertDescription>用户数据与操作不受影响</AlertDescription>
                          </ErrorAlert>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1 text-xs leading-5 tabular-nums">
                          <div>{formatDateTime(user.last_used_at)}</div>
                          <div className="text-muted-foreground">创建 {formatDateTime(user.created_at)}</div>
                        </div>
                      </TableCell>
                      <TableCell className="pr-page-end text-right">
                        <ManagedUserActions user={user} isPending={isPending} onRole={openRoleDialog} onToggle={handleToggle} onDelete={setDeletingUser} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </div>
            {isLoading && items.length === 0 ? <LoadingState label="正在加载用户" /> : null}
            {!isLoading && !loadError && items.length === 0 ? <EmptyState icon={UserRound} title={hasActiveFilters ? "没有匹配的用户" : "暂无用户"} description={hasActiveFilters ? "调整搜索或筛选条件后再试" : "创建用户后可在这里管理账号与权限"} /> : null}
          </ScrollArea>
          )}
          <ManagementPagination
            page={safePage}
            totalPages={totalPages}
            totalItems={total}
            pageSize={Number(pageSize)}
            pageSizeOptions={userPageSizeOptions.map(Number)}
            disabled={isLoading}
            onPageChange={setPage}
            onPageSizeChange={(value) => {
              setPageSize(String(value));
              setPage(1);
            }}
          />
      </ManagementPanel>

      <Dialog open={isCreateDialogOpen} onOpenChange={closeCreateDialog}>
        <DialogContent className="sm:max-w-2xl" showCloseButton={!isCreating}>
          <DialogHeader >
            <DialogTitle>创建用户</DialogTitle>
            <DialogDescription >创建本地登录用户并绑定角色。</DialogDescription>
          </DialogHeader><ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
          <form
            id="create-managed-user-form"
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreate();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <LabeledField className="gap-2" label="用户名">{(fieldId) => <><div className="relative">
                  <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id={fieldId}
                    value={createForm.username}
                    disabled={isCreating}
                    onChange={(event) => updateCreateField("username", event.target.value.toLowerCase())}
                    placeholder="例如：operator_01"
                    autoComplete="username"
                    className="pl-9"
                    aria-invalid={Boolean(createErrors.username)}
                  />
                </div>
                {createErrors.username ? <p className="text-xs leading-5 text-destructive">{createErrors.username}</p> : null}</>}</LabeledField>
              <LabeledField className="gap-2" label="显示名称">{(fieldId) => <><Input id={fieldId}
                  value={createForm.name}
                  disabled={isCreating}
                  onChange={(event) => updateCreateField("name", event.target.value)}
                  placeholder="例如：运营账号"

                /></>}</LabeledField>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <LabeledField className="gap-2" label="密码">{(fieldId) => <><div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <PasswordInput id={fieldId}
                    value={createForm.password}
                    disabled={isCreating}
                    onChange={(event) => updateCreateField("password", event.target.value)}
                    placeholder="至少 8 位"
                    type="password"
                    autoComplete="new-password"

                    inputClassName="pl-9"
                    aria-invalid={Boolean(createErrors.password)}
                  />
                </div>
                {createErrors.password ? <p className="text-xs leading-5 text-destructive">{createErrors.password}</p> : null}</>}</LabeledField>
              <LabeledField className="gap-2" label="确认密码">{(fieldId) => <><PasswordInput id={fieldId}
                  value={createForm.confirmPassword}
                  disabled={isCreating}
                  onChange={(event) => updateCreateField("confirmPassword", event.target.value)}
                  placeholder="再次输入密码"
                  type="password"
                  autoComplete="new-password"

                  aria-invalid={Boolean(createErrors.confirmPassword)}
                />
                {createErrors.confirmPassword ? <p className="text-xs leading-5 text-destructive">{createErrors.confirmPassword}</p> : null}</>}</LabeledField>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <LabeledField className="gap-2" label="角色">{(fieldId) => <><Select value={createForm.role_id} onValueChange={(value) => updateCreateField("role_id", value)} disabled={isCreating || !roles.length}>
                  <SelectTrigger id={fieldId} >
                    <SelectValue placeholder="选择角色" />
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((role) => (
                      <SelectItem key={role.id} value={role.id}>
                        {role.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select></>}</LabeledField>
              <LabeledField className="gap-2" label="状态">{(fieldId) => <><Select value={createForm.enabled ? "true" : "false"} onValueChange={(value) => updateCreateField("enabled", value === "true")} disabled={isCreating}>
                  <SelectTrigger id={fieldId} >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">已启用</SelectItem>
                    <SelectItem value="false">已禁用</SelectItem>
                  </SelectContent>
                </Select></>}</LabeledField>
            </div>
            {roleLoadFeedback}
          </form>
          </ScrollArea><DialogFooter>
            <Button type="button" variant="secondary" onClick={() => closeCreateDialog(false)} disabled={isCreating}>
              取消
            </Button>
            <Button type="submit" form="create-managed-user-form" disabled={isCreating || !roles.length || !createForm.role_id}>
              {isCreating ? <Spinner /> : <Plus  />}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(roleUser)} onOpenChange={(open) => (!open && !pendingUserIdsRef.current.has(roleUser?.id || "") ? setRoleUser(null) : null)}>
        <DialogContent showCloseButton={!isSavingRole}>
          <DialogHeader >
            <DialogTitle className="flex items-center">
              <ShieldCheck className="size-5 text-primary" />
              <span>分配角色</span>
            </DialogTitle>
            <DialogDescription className="truncate">
              {roleUser?.name || "普通用户"} · {roleUser?.id}
            </DialogDescription>
          </DialogHeader><ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
          <LabeledField className="gap-2" label="角色">{(fieldId) => <><Select value={selectedRoleId} onValueChange={setSelectedRoleId} disabled={isSavingRole || !roles.length}>
              <SelectTrigger id={fieldId} >
                <SelectValue placeholder="选择角色" />
              </SelectTrigger>
              <SelectContent>
                {roles.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select></>}</LabeledField>
          {roleLoadFeedback}
          </ScrollArea><DialogFooter>
            <Button
              type="button"
              variant="secondary"

              onClick={() => setRoleUser(null)}
              disabled={isSavingRole}
            >
              取消
            </Button>
            <Button
              type="button"

              onClick={() => void handleSaveRole()}
              disabled={isSavingRole || !roles.length || !roleUser || !selectedRoleId}
            >
              {isSavingRole ? <Spinner /> : <ShieldCheck  />}
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletingUser)}
        title="删除用户"
        description={`确认删除「${deletingUser?.name ?? ""}」吗？`}
        confirmLabel="删除"
        destructive
        busy={deletingUser ? pendingIds.has(deletingUser.id) : false}
        onOpenChange={(open) => {
          if (!open) setDeletingUser(null);
        }}
        onConfirm={() => void handleDelete()}
      />
    </ManagementPage>
  );
}

export default function UsersPage() {
  const { isCheckingAuth, session } = useAuthGuard(undefined, "/users");
  if (isCheckingAuth || !session) {
    return <PageLoading label="正在加载用户管理" />;
  }
  return <UsersContent key={session.key} />;
}
