"use client";

import { LabeledField } from "@/components/labeled-field";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";


import { TooltipHint } from "@/components/ui/tooltip";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { ArrowClockwiseIcon as RefreshCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { FloppyDiskIcon as Save } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { ShieldCheckIcon as ShieldCheck } from "@phosphor-icons/react/dist/csr/ShieldCheck";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { ArrowBendUpLeftIcon as Undo2 } from "@phosphor-icons/react/dist/csr/ArrowBendUpLeft";
import { UsersIcon as Users } from "@phosphor-icons/react/dist/csr/Users";
import { toast } from "sonner";

import { ManagementHeader, ManagementPage, ManagementPanel, ManagementToolbar } from "@/components/management-page";
import { PermissionEditor } from "@/components/permission-editor";
import { PageError, PageErrorRetry } from "@/components/page-error";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchInput } from "@/components/ui/search-input";
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import {
  createManagedRole,
  deleteManagedRole,
  fetchManagedRoles,
  fetchPermissionCatalog,
  updateManagedRole,
  type ApiPermission,
  type ManagedRole,
  type PermissionMenu,
} from "@/lib/api";
import { PageLoading } from "@/components/page-loading";
import { LoadingState } from "@/components/ui/loading-state";
import { useAuthGuard } from "@/lib/use-auth-guard";

function normalizeManagedRoles(items: ManagedRole[] | null | undefined) {
  return Array.isArray(items) ? items : [];
}

function uniqueSortedStrings(values: string[] | null | undefined) {
  return Array.from(new Set((Array.isArray(values) ? values : []).map((value) => String(value || "").trim()).filter(Boolean))).sort();
}

function sameStringSet(left: string[], right: string[] | null | undefined) {
  const normalizedLeft = uniqueSortedStrings(left);
  const normalizedRight = uniqueSortedStrings(right);
  if (normalizedLeft.length !== normalizedRight.length) {
    return false;
  }
  return normalizedLeft.every((value, index) => value === normalizedRight[index]);
}

function roleSearchText(role: ManagedRole) {
  return [role.id, role.name, role.description]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function permissionCountLabel(role: ManagedRole) {
  return `${uniqueSortedStrings(role.menu_paths).length} 菜单 / ${uniqueSortedStrings(role.api_permissions).length} API`;
}

function RBACContent({ admin }: { admin: boolean }) {
  const pageActiveRef = useRef(true);
  const mutationPendingRef = useRef(false);
  const selectedRoleIdRef = useRef("");
  const draftVersionRef = useRef(0);
  const loadRBACAbortRef = useRef<AbortController | null>(null);
  const loadRBACRequestRef = useRef(0);
  const [roles, setRoles] = useState<ManagedRole[]>([]);
  const [catalog, setCatalog] = useState<{ menus: PermissionMenu[]; apis: ApiPermission[] }>({ menus: [], apis: [] });
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [roleName, setRoleName] = useState("");
  const [roleDescription, setRoleDescription] = useState("");
  const [selectedMenuPaths, setSelectedMenuPaths] = useState<string[]>([]);
  const [disabledModules, setDisabledModules] = useState<string[]>([]);
  const [selectedApiPermissions, setSelectedApiPermissions] = useState<string[]>([]);
  const [searchText, setSearchText] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [deletingRole, setDeletingRole] = useState<ManagedRole | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pendingRole, setPendingRole] = useState<ManagedRole | null>(null);
  const [confirmCreate, setConfirmCreate] = useState(false);
  const isMutating = isSaving || isCreating || isDeleting;

  const applySelectedRole = useCallback((role: ManagedRole | null | undefined) => {
    const roleID = role?.id || "";
    draftVersionRef.current += 1;
    selectedRoleIdRef.current = roleID;
    setSelectedRoleId(roleID);
    setRoleName(role?.name || "");
    setRoleDescription(role?.description || "");
    setSelectedMenuPaths(uniqueSortedStrings(role?.menu_paths));
    setDisabledModules(uniqueSortedStrings(role?.disabled_modules));
    setSelectedApiPermissions(uniqueSortedStrings(role?.api_permissions));
  }, []);

  const loadRBAC = useCallback(async () => {
    if (!pageActiveRef.current || mutationPendingRef.current) return;
    const requestID = loadRBACRequestRef.current + 1;
    loadRBACRequestRef.current = requestID;
    loadRBACAbortRef.current?.abort();
    const controller = new AbortController();
    loadRBACAbortRef.current = controller;
    setIsLoading(true);
    setLoadError("");
    try {
      const [rolesData, catalogData] = await Promise.all([
        fetchManagedRoles({ signal: controller.signal }),
        fetchPermissionCatalog({ signal: controller.signal }),
      ]);
      if (requestID !== loadRBACRequestRef.current) return;
      const nextRoles = normalizeManagedRoles(rolesData.items);
      const nextCatalog = {
        menus: Array.isArray(catalogData.menus) ? catalogData.menus : [],
        apis: Array.isArray(catalogData.apis) ? catalogData.apis : [],
      };
      const currentID = selectedRoleIdRef.current;
      const nextSelected = nextRoles.find((role) => role.id === currentID) || nextRoles[0] || null;
      setRoles(nextRoles);
      setCatalog(nextCatalog);
      applySelectedRole(nextSelected);
    } catch (error) {
      if (controller.signal.aborted || requestID !== loadRBACRequestRef.current) return;
      setLoadError(error instanceof Error ? error.message : "加载角色权限失败");
    } finally {
      if (requestID === loadRBACRequestRef.current) {
        setIsLoading(false);
        if (loadRBACAbortRef.current === controller) loadRBACAbortRef.current = null;
      }
    }
  }, [applySelectedRole]);

  useEffect(() => {
    pageActiveRef.current = true;
    void loadRBAC();
    return () => {
      pageActiveRef.current = false;
      loadRBACRequestRef.current += 1;
      loadRBACAbortRef.current?.abort();
    };
  }, [loadRBAC]);

  const selectedRole = useMemo(
    () => roles.find((role) => role.id === selectedRoleId) || null,
    [roles, selectedRoleId],
  );

  const filteredRoles = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    if (!keyword) {
      return roles;
    }
    return roles.filter((role) => roleSearchText(role).includes(keyword));
  }, [roles, searchText]);

  const isDirty = Boolean(selectedRole)
    && (roleName.trim() !== (selectedRole?.name || "")
      || roleDescription.trim() !== (selectedRole?.description || "")
      || !sameStringSet(selectedMenuPaths, selectedRole?.menu_paths)
      || !sameStringSet(disabledModules, selectedRole?.disabled_modules)
      || !sameStringSet(selectedApiPermissions, selectedRole?.api_permissions));

  const requestRoleSelection = (role: ManagedRole) => {
    if (role.id === selectedRoleId) {
      return;
    }
    if (isDirty) {
      setPendingRole(role);
      return;
    }
    applySelectedRole(role);
  };

  const requestCreate = () => {
    if (isDirty) setConfirmCreate(true);
    else setIsCreateDialogOpen(true);
  };

  const handleSave = async () => {
    if (!pageActiveRef.current || !selectedRole || mutationPendingRef.current) {
      return;
    }
    const nextName = roleName.trim();
    if (!nextName) {
      toast.error("角色名称不能为空");
      return;
    }
    const savingRoleID = selectedRole.id;
    const savingDraftVersion = draftVersionRef.current;
    mutationPendingRef.current = true;
    loadRBACRequestRef.current += 1;
    loadRBACAbortRef.current?.abort();
    setIsLoading(false);
    setIsSaving(true);
    try {
      const data = await updateManagedRole(savingRoleID, {
        name: nextName,
        description: roleDescription.trim(),
        menu_paths: selectedMenuPaths,
        api_permissions: selectedApiPermissions,
        disabled_modules: disabledModules,
      });
      if (!pageActiveRef.current) return;
      const nextRoles = normalizeManagedRoles(data.items);
      setRoles(nextRoles);
      if (
        selectedRoleIdRef.current === savingRoleID
        && draftVersionRef.current === savingDraftVersion
      ) {
        applySelectedRole(nextRoles.find((role) => role.id === data.item.id) || data.item);
      }
      toast.success("角色已保存");
    } catch (error) {
      if (!pageActiveRef.current) return;
      toast.error(error instanceof Error ? error.message : "保存角色失败");
    } finally {
      mutationPendingRef.current = false;
      if (pageActiveRef.current) setIsSaving(false);
    }
  };

  const handleCreate = async () => {
    if (!pageActiveRef.current || mutationPendingRef.current) return;
    const nextName = createName.trim();
    if (!nextName) {
      toast.error("角色名称不能为空");
      return;
    }
    mutationPendingRef.current = true;
    loadRBACRequestRef.current += 1;
    loadRBACAbortRef.current?.abort();
    setIsLoading(false);
    setIsCreating(true);
    try {
      const data = await createManagedRole({
        name: nextName,
        description: createDescription.trim(),
      });
      if (!pageActiveRef.current) return;
      const nextRoles = normalizeManagedRoles(data.items);
      setRoles(nextRoles);
      applySelectedRole(nextRoles.find((role) => role.id === data.item.id) || data.item);
      setCreateName("");
      setCreateDescription("");
      setIsCreateDialogOpen(false);
      toast.success("角色已创建");
    } catch (error) {
      if (!pageActiveRef.current) return;
      toast.error(error instanceof Error ? error.message : "创建角色失败");
    } finally {
      mutationPendingRef.current = false;
      if (pageActiveRef.current) setIsCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!pageActiveRef.current || !deletingRole || mutationPendingRef.current) {
      return;
    }
    mutationPendingRef.current = true;
    loadRBACRequestRef.current += 1;
    loadRBACAbortRef.current?.abort();
    setIsLoading(false);
    setIsDeleting(true);
    try {
      const data = await deleteManagedRole(deletingRole.id);
      if (!pageActiveRef.current) return;
      const nextRoles = normalizeManagedRoles(data.items);
      setRoles(nextRoles);
      if (selectedRoleIdRef.current === deletingRole.id) {
        applySelectedRole(nextRoles[0] || null);
      }
      setDeletingRole(null);
      toast.success("角色已删除");
    } catch (error) {
      if (!pageActiveRef.current) return;
      toast.error(error instanceof Error ? error.message : "删除角色失败");
    } finally {
      mutationPendingRef.current = false;
      if (pageActiveRef.current) setIsDeleting(false);
    }
  };

  return (
    <ManagementPage data-rbac-layout aria-label="角色权限" className="p-page">
      <ManagementHeader title="角色权限" className="px-0 pt-0 pb-3" />
      {loadError && roles.length > 0 ? (
        <EmptyState role="alert" compact icon={ShieldCheck} title="无法加载角色权限" description={loadError}
          action={<Button variant="outline" size="sm" onClick={() => void loadRBAC()} disabled={isMutating}>重试</Button>} />
      ) : null}
      {!roles.length ? isLoading ? (
        <LoadingState label="正在加载角色" className="flex-1" />
      ) : loadError ? (
        <PageError headingLevel={2} title="无法加载角色权限" description={loadError}>
          <PageErrorRetry onClick={() => void loadRBAC()} disabled={isMutating} />
        </PageError>
      ) : (
        <EmptyState className="flex-1" icon={ShieldCheck} title="暂无角色" description="创建角色后可配置菜单与功能权限" action={
          <Button disabled={isMutating} onClick={requestCreate}><Plus />创建角色</Button>
        } />
      ) : (
      <ScrollAreaRoot data-slot="scroll-area" className="group/scroll-area relative -mr-3 flex min-h-0 min-w-0 flex-col overflow-hidden flex-1" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-x-contain [&>div]:block! [&>div]:h-full"><div className="min-w-0 grid h-full min-h-[34rem] grid-rows-[auto_minmax(0,1fr)] gap-3 xl:min-h-[26rem] xl:grid-rows-1 xl:grid-cols-[16rem_minmax(0,1fr)] xl:gap-0 2xl:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="flex min-w-0 items-center gap-2 xl:hidden">
          <Select value={selectedRoleId || ""} disabled={isLoading || isMutating} onValueChange={(id) => {
            const role = roles.find((item) => item.id === id);
            if (role) requestRoleSelection(role);
          }}>
            <SelectTrigger aria-label="选择角色" className="min-w-0 flex-1"><SelectValue placeholder="选择角色" /></SelectTrigger>
            <SelectContent>{roles.map((role) => <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>)}</SelectContent>
          </Select>
          <Button variant="outline" size="icon" aria-label="刷新角色权限" disabled={isLoading || isDirty || isMutating} onClick={() => void loadRBAC()}>{isLoading ? <Spinner /> : <RefreshCw />}</Button>
          <Button size="icon" aria-label="创建角色" disabled={isLoading || isMutating || Boolean(loadError)} onClick={requestCreate}><Plus /></Button>
        </div>
        <ManagementPanel className="hidden min-h-0 border-r xl:flex">
            <ManagementToolbar className="flex items-center gap-2 py-3 pr-3 pl-0">
              <div className="relative min-w-0 flex-1">
                <SearchInput value={searchText} onValueChange={setSearchText} placeholder="搜索角色" />
              </div>
            <TooltipHint content={"刷新角色权限"}><Button aria-label="刷新角色权限"
              variant="outline"
              size="icon"
              onClick={() => void loadRBAC()}
              disabled={isLoading || isDirty || isMutating}

            >
              {isLoading ? <Spinner /> : <RefreshCw />}
            </Button></TooltipHint>
            <TooltipHint content={"创建角色"}><Button aria-label="创建角色"
              size="icon"
              onClick={requestCreate}
              disabled={isLoading || isMutating || Boolean(loadError)}

            >
              <Plus  />
            </Button></TooltipHint>
            </ManagementToolbar>
            <ScrollArea className="flex-1" contentClassName="space-y-1 py-2">
              {isLoading ? (
                <LoadingState className="min-h-[320px]" label="正在加载角色" />
              ) : null}
              {!isLoading && !loadError && filteredRoles.length === 0 ? (
                <EmptyState compact icon={ShieldCheck} title="没有匹配的角色" description="换个关键词，或清除搜索查看全部角色。" action={<Button variant="outline" size="sm" onClick={() => setSearchText("")}>清除搜索</Button>} />
              ) : null}
              {!isLoading
                ? filteredRoles.map((role) => {
                    const active = role.id === selectedRoleId;
                    return (
                      <Toggle
                        key={role.id}
                        type="button"
                        className="block h-auto w-full min-w-0 px-3 py-2.5 text-left whitespace-normal"
                        pressed={active}
                        onClick={() => requestRoleSelection(role)}
                      >
                        <div className="flex min-w-0 items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-foreground" data-tooltip={role.name}>{role.name}</div>
                            <code className="mt-1 block truncate font-mono text-xs text-muted-foreground" data-tooltip={role.id}>{role.id}</code>
                          </div>
                          {role.builtin ? (
                            <Badge variant="secondary" className="shrink-0">
                              内置
                            </Badge>
                          ) : null}
                        </div>
                        {role.description ? (
                          <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">{role.description}</p>
                        ) : null}
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                          <span>{permissionCountLabel(role)}</span>
                          <span className="flex items-center gap-1">
                            <Users className="size-3.5" />
                            <span>{role.user_count || 0} 人</span>
                          </span>
                        </div>
                      </Toggle>
                    );
                  })
                : null}
            </ScrollArea>
        </ManagementPanel>

        <ManagementPanel className="min-h-0">
            <ManagementToolbar className="flex flex-col gap-2 px-0 pt-0 xl:pt-2 xl:pl-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="hidden min-w-0 items-center gap-2 sm:flex">
                    <ShieldCheck className="size-5 shrink-0 text-primary" />
                    <h2 className="truncate text-lg font-semibold text-foreground">
                      {selectedRole?.name || "未选择角色"}
                    </h2>
                  </div>
                  <code className="block truncate font-mono text-xs text-muted-foreground sm:mt-1" data-tooltip={selectedRole?.id}>
                    {selectedRole?.id || "-"}
                  </code>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isDirty ? (
                    <Badge variant="outline" className="w-fit">
                      未保存
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="w-fit">
                      已同步
                    </Badge>
                  )}
                  {isDirty ? (
                    <TooltipHint content={"撤销未保存修改"}><Button aria-label="撤销未保存修改"
                      type="button"
                      variant="outline"
                      size="icon"

                      disabled={isMutating}
                      onClick={() => applySelectedRole(selectedRole)}
                    >
                      <Undo2  />
                    </Button></TooltipHint>
                  ) : null}
                  <TooltipHint content={selectedRole?.builtin ? "内置角色不能删除" : selectedRole?.user_count ? "请先解除该角色绑定的用户" : "删除角色"}><Button aria-label={selectedRole?.builtin ? "内置角色不能删除" : selectedRole?.user_count ? "请先解除该角色绑定的用户" : "删除角色"}
                    type="button"
                    variant="outline"
                    size="icon"

                    disabled={!selectedRole || Boolean(selectedRole.builtin) || Boolean(selectedRole.user_count) || isLoading || isMutating}
                    onClick={() => selectedRole ? setDeletingRole(selectedRole) : null}
                  >
                    <Trash2  />
                  </Button></TooltipHint>
                  <Button
                    onClick={() => void handleSave()}
                    disabled={!selectedRole || !isDirty || isMutating || isLoading}

                  >
                    {isSaving ? <Spinner /> : <Save  />}
                    保存
                  </Button>
                </div>
              </div>
              <div className="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-3">
                <LabeledField className="grid min-w-0 gap-1" label="角色名称">{(fieldId) => <><Input id={fieldId}
                    value={roleName}
                    onChange={(event) => {
                      draftVersionRef.current += 1;
                      setRoleName(event.target.value);
                    }}
                    placeholder="角色名称"
                    disabled={!selectedRole || isLoading || isMutating}

                  /></>}</LabeledField>
                <LabeledField className="grid min-w-0 gap-1" label="角色说明">{(fieldId) => <><Input id={fieldId}
                    value={roleDescription}
                    onChange={(event) => {
                      draftVersionRef.current += 1;
                      setRoleDescription(event.target.value);
                    }}
                    placeholder="说明角色职责或适用范围"
                    disabled={!selectedRole || isLoading || isMutating}

                  /></>}</LabeledField>
              </div>
            </ManagementToolbar>
            <div className="min-h-0 flex-1 overflow-hidden">
              {isLoading ? (
                <LoadingState className="min-h-[420px]" label="正在加载权限" />
              ) : selectedRole ? (
                <PermissionEditor
                  menus={catalog.menus}
                  apis={catalog.apis}
                  selectedMenuPaths={selectedMenuPaths}
                  moduleAccess={admin ? { disabledModules, onChange: (modules) => {
                    draftVersionRef.current += 1;
                    setDisabledModules(modules);
                  } } : undefined}
                  selectedApiPermissions={selectedApiPermissions}
                  onMenuPathsChange={(paths) => {
                    draftVersionRef.current += 1;
                    setSelectedMenuPaths(paths);
                  }}
                  onApiPermissionsChange={(permissions) => {
                    draftVersionRef.current += 1;
                    setSelectedApiPermissions(permissions);
                  }}
                  disabled={isMutating}
                />
              ) : null}
            </div>
        </ManagementPanel>
      </div></ScrollAreaViewport><ScrollBar /></ScrollAreaRoot>
      )}

      <Dialog open={isCreateDialogOpen} onOpenChange={(open) => { if (!mutationPendingRef.current) setIsCreateDialogOpen(open); }}>
        <DialogContent showCloseButton={!isCreating}>
          <DialogHeader >
            <DialogTitle>创建角色</DialogTitle>
            <DialogDescription >新角色会复制默认用户权限，创建后可继续调整。</DialogDescription>
          </DialogHeader><ScrollArea data-slot="dialog-body" className="min-h-0 min-w-0 flex-1" contentClassName="grid gap-4 py-1">
          <LabeledField className="gap-2" label="名称">{(fieldId) => <><Input id={fieldId}
              value={createName}
              disabled={isCreating}
              onChange={(event) => setCreateName(event.target.value)}
              placeholder="例如：运营人员"

            /></>}</LabeledField>
          <LabeledField className="gap-2" label="描述">{(fieldId) => <><Input id={fieldId}
              value={createDescription}
              disabled={isCreating}
              onChange={(event) => setCreateDescription(event.target.value)}
              placeholder="角色职责或使用范围"

            /></>}</LabeledField>
          </ScrollArea><DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setIsCreateDialogOpen(false)} disabled={isCreating}>
              取消
            </Button>
            <Button type="button" onClick={() => void handleCreate()} disabled={isMutating}>
              {isCreating ? <Spinner /> : <Plus  />}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletingRole)}
        title="删除角色"
        description={`确认删除「${deletingRole?.name ?? ""}」吗？只有未绑定用户的自定义角色可以删除。`}
        confirmLabel="删除"
        destructive
        busy={isMutating}
        onOpenChange={(open) => {
          if (!open) setDeletingRole(null);
        }}
        onConfirm={() => void handleDelete()}
      />

      <ConfirmDialog
        open={Boolean(pendingRole) || confirmCreate}
        title="放弃未保存的修改？"
        description={confirmCreate ? "新角色创建成功后会打开它的权限，当前修改将丢失。" : `当前角色的名称、说明或权限已经修改。切换到「${pendingRole?.name}」后，这些修改不会保留。`}
        confirmLabel={confirmCreate ? "继续创建" : "放弃并切换"}
        cancelLabel="继续编辑"
        destructive
        onOpenChange={(open) => {
          if (!open) {
            setPendingRole(null);
            setConfirmCreate(false);
          }
        }}
        onConfirm={() => {
          if (confirmCreate) setIsCreateDialogOpen(true);
          else applySelectedRole(pendingRole);
          setPendingRole(null);
          setConfirmCreate(false);
        }}
      />
    </ManagementPage>
  );
}

export default function RBACPage() {
  const { isCheckingAuth, session } = useAuthGuard(undefined, "/rbac");
  if (isCheckingAuth || !session) {
    return <PageLoading label="正在加载角色权限" />;
  }
  return <RBACContent admin={session.role === "admin"} key={session.key} />;
}
