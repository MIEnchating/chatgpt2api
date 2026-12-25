import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSource = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const managementSource = readSource("../src/components/management-page.tsx");
const assetsSource = readSource("../src/app/assets/page.tsx");
const usersSource = readSource("../src/app/users/page.tsx");
const rbacSource = readSource("../src/app/rbac/page.tsx");
const permissionEditorSource = readSource("../src/components/permission-editor.tsx");
const logsSource = readSource("../src/app/logs/page.tsx");
const apiSource = readSource("../src/lib/api.ts");
const workflowsSource = readSource("../src/app/workflows/creative-workflow-workspace.tsx");
const emptyStateSource = readSource("../src/components/ui/empty-state.tsx");

test("management pages share one page and panel layout contract", () => {
  for (const source of [usersSource, rbacSource, logsSource]) {
    assert.match(source, /<ManagementPage/);
    assert.match(source, /<ManagementPanel/);
  }
  for (const source of [usersSource, rbacSource, logsSource]) {
    assert.match(source, /<ManagementToolbar/);
  }

  assert.match(managementSource, /data-management-page/);
  assert.match(managementSource, /data-management-panel/);
  assert.doesNotMatch(managementSource, /data-management-panel[\s\S]{0,240}bg-background/);
  assert.doesNotMatch(managementSource, /components\/ui\/card/);
  assert.match(managementSource, /data-management-toolbar/);
});

test("session changes remount stateful management pages", () => {
  assert.match(usersSource, /<UsersContent key=\{session\.key\} \/>/);
  assert.match(rbacSource, /<RBACContent [^>]*key=\{session\.key\} \/>/);
  assert.match(logsSource, /<LogsContent key=\{session\.key\} \/>/);
});

test("assets, users, and logs use the same responsive pagination contract", () => {
  assert.match(assetsSource, /<ManagementPagination/);
  assert.match(usersSource, /<ManagementPagination/);
  assert.match(logsSource, /<ManagementPagination/);
  assert.doesNotMatch(assetsSource, /aria-label="上一页"/);
  assert.doesNotMatch(usersSource, /aria-label="上一页"/);
  assert.doesNotMatch(logsSource, /aria-label="上一页"/);

  assert.match(managementSource, /data-management-pagination/);
  assert.doesNotMatch(managementSource, /col-span-2 row-start-2/);
  assert.match(
    managementSource,
    /grid-cols-\[minmax\(0,1fr\)_auto_auto\][\s\S]*sm:grid-cols-\[1fr_auto_1fr\]/
  );
  assert.match(
    managementSource,
    /const canGoPrevious = cursorMode \? page > 1 : hasItems && page > 1;/
  );
  assert.match(
    managementSource,
    /const canGoNext = cursorMode \? props\.hasMore : hasItems && page < totalPages;/
  );
  assert.match(managementSource, /mode: "cursor";[\s\S]*currentItems: number;[\s\S]*hasMore: boolean;/);
  assert.match(logsSource, /mode="cursor"/);
});

test("user toolbar leaves totals and empty selection state to pagination and row controls", () => {
  assert.match(usersSource, /data-user-toolbar/);
  assert.doesNotMatch(usersSource, /共 \{total\} 个用户|未选择用户/);
});

test("every page-level pagination stays fixed to the bottom of its full-height panel", () => {
  assert.match(managementSource, /data-management-pagination[\s\S]*className=\{cn\("mt-auto/);
  assert.match(assetsSource, /<LibraryWorkspace/);
  assert.match(assetsSource, /<ManagementPagination/);
  for (const source of [usersSource, logsSource]) {
    assert.match(source, /<ManagementPanel className="flex-1">/);
    assert.match(source, /<ManagementPagination/);
  }
  for (const source of [usersSource, logsSource]) {
    assert.match(source, /<ScrollArea className="flex-1"[^>]*>[\s\S]*?<\/ScrollArea>[\s\S]*?<ManagementPagination/);
  }
});

test("role panels use the full shared management content height", () => {
  assert.doesNotMatch(rbacSource, /max-h-\[calc\(100dvh-/);
  assert.match(rbacSource, /<ManagementPage data-rbac-layout[\s\S]*className="p-page"/);
  assert.match(rbacSource, /<ScrollAreaViewport[^>]*className="[^"]*flex-1[^"]*"[^>]*><div className="min-w-0 grid h-full/);
});

test("role authorization separates permission types and supports focused review", () => {
  assert.match(permissionEditorSource, /data-permission-editor/);
  assert.match(permissionEditorSource, /菜单访问/);
  assert.match(permissionEditorSource, /功能权限/);
  assert.match(permissionEditorSource, /toggleListValues/);
  assert.match(permissionEditorSource, /disabled=\{disabled\}/);
  assert.match(permissionEditorSource, /xl:grid-cols-\[minmax\(220px,0\.7fr\)_minmax\(0,2fr\)\]/);
  assert.doesNotMatch(permissionEditorSource, /仅看已选|setSection/);
});

test("switching roles protects unsaved authorization changes", () => {
  assert.match(rbacSource, /requestRoleSelection/);
  assert.match(rbacSource, /setPendingRole\(role\)/);
  assert.match(rbacSource, /放弃未保存的修改/);
  assert.match(rbacSource, /撤销未保存修改/);
});

test("management pages retain create and refresh actions alongside filters", () => {
  assert.match(assetsSource, /data-asset-filter-bar[\s\S]*新增资产/);
  assert.match(usersSource, /<ManagementHeader[\s\S]*?创建用户[\s\S]*?data-user-toolbar[\s\S]*?刷新/);
  assert.match(logsSource, /<ManagementToolbar[^>]*>[\s\S]*刷新[\s\S]*<\/ManagementToolbar>/);
  assert.match(rbacSource, /<ManagementToolbar className="flex items-center gap-2[^"]*">[\s\S]*刷新角色权限[\s\S]*创建角色/);
  for (const source of [assetsSource, usersSource, rbacSource, logsSource]) {
    assert.doesNotMatch(source, /<ManagementPage[\s\S]{0,120}actions=\{/);
  }
  assert.match(logsSource, /<ManagementToolbar>[^]*?onClick=\{retryLogs\}[^]*?刷新[^]*?<\/ManagementToolbar>/);
  assert.match(logsSource, /title="日志加载失败"[^\n]*onClick=\{retryLogs\}[^\n]*重试/);
});

test("log queries abort stale loads and only the latest request updates state", () => {
  assert.match(logsSource, /loadLogsAbortRef = useRef<AbortController \| null>/);
  assert.match(logsSource, /loadLogsRequestRef = useRef\(0\)/);
  assert.match(logsSource, /loadLogsAbortRef\.current\?\.abort\(\)/);
  assert.match(logsSource, /fetchSystemLogs\(nextQuery, \{[\s\S]{0,180}signal: controller\.signal,[\s\S]{0,180}cursor: options\.cursor,[\s\S]{0,180}pageSize: options\.pageSize/);
  assert.match(logsSource, /requestID !== loadLogsRequestRef\.current/);
  assert.match(logsSource, /requestID === loadLogsRequestRef\.current/);
  assert.match(logsSource, /return \(\) => \{[\s\S]*loadLogsRequestRef\.current \+= 1;[\s\S]*loadLogsAbortRef\.current\?\.abort\(\)/);
  assert.match(apiSource, /fetchSystemLogs\([\s\S]{0,100}filters: SystemLogFilters,[\s\S]{0,120}cursor\?: string; pageSize\?: number/);
  assert.match(apiSource, /`\/api\/logs[\s\S]*\{ signal: options\.signal \}/);
});

test("role permission queries abort stale loads and preserve the latest selection", () => {
  assert.match(rbacSource, /loadRBACAbortRef = useRef<AbortController \| null>/);
  assert.match(rbacSource, /loadRBACRequestRef = useRef\(0\)/);
  assert.match(rbacSource, /fetchManagedRoles\(\{ signal: controller\.signal \}\)/);
  assert.match(rbacSource, /fetchPermissionCatalog\(\{ signal: controller\.signal \}\)/);
  assert.match(rbacSource, /requestID !== loadRBACRequestRef\.current/);
  assert.match(rbacSource, /loadRBACRequestRef\.current \+= 1;[\s\S]*loadRBACAbortRef\.current\?\.abort\(\)/);
  assert.match(rbacSource, /selectedRoleIdRef\.current = roleID;[\s\S]*setSelectedRoleId\(roleID\)/);
  assert.match(rbacSource, /const savingRoleID = selectedRole\.id/);
  assert.match(rbacSource, /const savingDraftVersion = draftVersionRef\.current/);
  assert.match(rbacSource, /selectedRoleIdRef\.current === savingRoleID[\s\S]*draftVersionRef\.current === savingDraftVersion[\s\S]*applySelectedRole/);
  assert.match(rbacSource, /const applySelectedRole = useCallback[\s\S]{0,180}draftVersionRef\.current \+= 1/);
  assert.match(rbacSource, /onChange=\{\(event\) => \{\s*draftVersionRef\.current \+= 1;\s*setRoleName\(event\.target\.value\)/);
  assert.match(rbacSource, /onMenuPathsChange=\{\(paths\) => \{\s*draftVersionRef\.current \+= 1;\s*setSelectedMenuPaths\(paths\)/);
  assert.match(rbacSource, /onApiPermissionsChange=\{\(permissions\) => \{\s*draftVersionRef\.current \+= 1;\s*setSelectedApiPermissions\(permissions\)/);
  assert.match(apiSource, /fetchManagedRoles\(options: \{ signal\?: AbortSignal \} = \{\}\)/);
  assert.match(apiSource, /fetchPermissionCatalog\(options: \{ signal\?: AbortSignal \} = \{\}\)/);
});

test("log detail header reserves the global dialog close-button area", () => {
  assert.match(logsSource, /<DialogHeader className="shrink-0[^"]*">/);
  assert.match(logsSource, /className="shrink-0 self-start"[\s\S]*?复制 JSON/);
  assert.doesNotMatch(logsSource, /<DialogHeader className="[^"]*px-6[^"]*">[\s\S]*?复制 JSON/);
});

test("major libraries and management pages share one page-level empty state", () => {
  assert.match(emptyStateSource, /data-empty-state/);
  assert.match(emptyStateSource, /compact \? "min-h-32" : "min-h-48"/);
  for (const source of [assetsSource, usersSource, rbacSource, logsSource, workflowsSource]) {
    assert.match(source, /<EmptyState/);
  }
  assert.doesNotMatch(usersSource, /px-6 py-14 text-center text-sm text-stone-500/);
  assert.doesNotMatch(rbacSource, /px-5 py-12 text-center text-sm text-muted-foreground/);
});
