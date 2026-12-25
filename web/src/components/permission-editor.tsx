"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Item } from "@/components/ui/item";

import { useMemo, useState } from "react";
import { KeyIcon as KeyRound } from "@phosphor-icons/react/dist/csr/Key";
import { ListIcon as Menu } from "@phosphor-icons/react/dist/csr/List";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchInput } from "@/components/ui/search-input";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ApiPermission, PermissionMenu } from "@/lib/api";
import { creationModules } from "@/lib/creation-modules";
import { cn } from "@/lib/utils";

function flattenMenuPermissions(items: PermissionMenu[] | null | undefined): PermissionMenu[] {
  const out: PermissionMenu[] = [];
  (Array.isArray(items) ? items : []).forEach((item) => {
    out.push(item);
    out.push(...flattenMenuPermissions(item.children));
  });
  return out;
}

function groupApiPermissions(items: ApiPermission[]) {
  const groups = new Map<string, ApiPermission[]>();
  for (const item of items) {
    const group = item.group || "其他";
    const existing = groups.get(group);
    if (existing) existing.push(item);
    else groups.set(group, [item]);
  }
  return Array.from(groups, ([group, items]) => ({ group, items, keys: items.map((item) => item.key) }));
}

function toggleListValue(values: string[], value: string, checked: boolean) {
  const current = new Set(values);
  if (checked) current.add(value);
  else current.delete(value);
  return Array.from(current).sort();
}

function toggleListValues(values: string[], targets: string[], checked: boolean) {
  const current = new Set(values);
  targets.forEach((target) => {
    if (checked) current.add(target);
    else current.delete(target);
  });
  return Array.from(current).sort();
}

type PermissionEditorProps = {
  menus: PermissionMenu[];
  apis: ApiPermission[];
  moduleAccess?: { disabledModules: string[]; onChange: (modules: string[]) => void };
  selectedMenuPaths: string[];
  selectedApiPermissions: string[];
  onMenuPathsChange: (paths: string[]) => void;
  onApiPermissionsChange: (permissions: string[]) => void;
  disabled?: boolean;
  className?: string;
};

export function PermissionEditor({
  menus,
  apis,
  moduleAccess,
  selectedMenuPaths,
  selectedApiPermissions,
  onMenuPathsChange,
  onApiPermissionsChange,
  disabled = false,
  className,
}: PermissionEditorProps) {
  const [apiQuery, setApiQuery] = useState("");
  const menuPermissions = useMemo(() => flattenMenuPermissions(menus), [menus]);
  const apiSearchEntries = useMemo(() => apis.map((permission) => ({
    permission,
    search: `${permission.method} ${permission.path} ${permission.label} ${permission.group || ""}`.toLowerCase(),
  })), [apis]);
  const apiQueryTerms = apiQuery.trim().toLowerCase();
  const apiPermissionGroups = useMemo(() => {
    if (!apiQueryTerms) return groupApiPermissions(apis);
    const terms = apiQueryTerms.split(/\s+/);
    return groupApiPermissions(apiSearchEntries.filter(({ search }) => terms.every((term) => search.includes(term))).map(({ permission }) => permission));
  }, [apiQueryTerms, apiSearchEntries, apis]);
  const allMenuPaths = useMemo(() => menuPermissions.map((item) => item.path), [menuPermissions]);
  const selectedMenuSet = useMemo(() => new Set(selectedMenuPaths), [selectedMenuPaths]);
  const selectedApiSet = useMemo(() => new Set(selectedApiPermissions), [selectedApiPermissions]);
  const visibleApiKeys = useMemo(() => apiPermissionGroups.flatMap((group) => group.keys), [apiPermissionGroups]);

  return (
    <Tabs
      defaultValue="menus"
      data-permission-editor
      className={cn("h-full min-h-0 min-w-0 gap-0", className)}
      aria-busy={disabled}
    >
      <TabsList aria-label="权限分类" className="my-2 w-full shrink-0 xl:hidden">
        <TabsTrigger value="menus">菜单访问 {selectedMenuPaths.length}</TabsTrigger>
        <TabsTrigger value="apis">功能权限 {selectedApiPermissions.length}</TabsTrigger>
      </TabsList>
      <div className="grid min-h-0 min-w-0 flex-1 xl:grid-cols-[minmax(220px,0.7fr)_minmax(0,2fr)]">
      <TabsContent value="menus" forceMount asChild>
      <section className="flex min-h-0 min-w-0 flex-col data-[state=inactive]:hidden xl:border-r xl:data-[state=inactive]:flex">
        <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-1 border-b py-2 xl:min-h-14 xl:pr-2 xl:pl-3">
          <div className="flex min-w-0 items-center gap-2">
            <Menu className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground">菜单访问</h3>
              <p className="text-xs tabular-nums text-muted-foreground">{selectedMenuPaths.length} / {allMenuPaths.length}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button type="button" variant="ghost" size="sm"  disabled={disabled || selectedMenuPaths.length === allMenuPaths.length} onClick={() => onMenuPathsChange(allMenuPaths)}>全选</Button>
            <Button type="button" variant="ghost" size="sm"  disabled={disabled || selectedMenuPaths.length === 0} onClick={() => onMenuPathsChange([])}>清空</Button>
          </div>
        </div>
        <ScrollArea className="flex-1" contentClassName="space-y-1 py-2 xl:pl-2">
          {menuPermissions.length ? (
            <div className="space-y-1">
              {menuPermissions.map((item) => {
                const checked = selectedMenuSet.has(item.path);
                return (
                  <div key={item.path}>
                    <Item asChild><Label data-selected={checked} className="min-h-12 min-w-0 cursor-pointer flex-nowrap px-2.5 py-2">
                      <Checkbox checked={checked} disabled={disabled} onCheckedChange={(value) => onMenuPathsChange(toggleListValue(selectedMenuPaths, item.path, Boolean(value)))} />
                      <div className="min-w-0">
                        <div className="break-words text-sm font-medium leading-5 text-foreground">{item.label}</div>
                        <code className="mt-0.5 block font-mono [overflow-wrap:anywhere] text-[11px] text-muted-foreground">{item.path}</code>
                      </div>
                    </Label></Item>
                    {moduleAccess && checked && Object.entries(creationModules).filter(([, module]) => module.path === item.path).map(([id, module]) => {
                      const enabled = !moduleAccess.disabledModules.includes(id);
                      return <Item asChild key={id} size="xs"><Label className="min-h-9 cursor-pointer pl-9">
                        <Checkbox checked={enabled} disabled={disabled} onCheckedChange={(value) => moduleAccess.onChange(toggleListValue(moduleAccess.disabledModules, id, !value))} />
                        {module.label}
                      </Label></Item>;
                    })}
                  </div>
                );
              })}
            </div>
          ) : <EmptyState compact icon={Menu} title="暂无菜单权限" className="min-h-48" />}
        </ScrollArea>
      </section>
      </TabsContent>

      <TabsContent value="apis" forceMount asChild>
      <section className="flex min-h-0 min-w-0 flex-col data-[state=inactive]:hidden xl:data-[state=inactive]:flex">
        <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-1 border-b py-2 xl:min-h-14 xl:pr-2 xl:pl-3">
          <div className="flex min-w-0 items-center gap-2">
            <KeyRound className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground">功能权限</h3>
              <p className="text-xs tabular-nums text-muted-foreground">{selectedApiPermissions.length} / {apis.length}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button type="button" variant="ghost" size="sm" disabled={disabled || visibleApiKeys.every((key) => selectedApiSet.has(key))} onClick={() => onApiPermissionsChange(toggleListValues(selectedApiPermissions, visibleApiKeys, true))}>{apiQueryTerms ? "全选匹配项" : "全选"}</Button>
            <Button type="button" variant="ghost" size="sm" disabled={disabled || (apiQueryTerms ? !visibleApiKeys.some((key) => selectedApiSet.has(key)) : !selectedApiSet.size)} onClick={() => onApiPermissionsChange(apiQueryTerms ? toggleListValues(selectedApiPermissions, visibleApiKeys, false) : [])}>{apiQueryTerms ? "清空匹配项" : "清空"}</Button>
          </div>
        </div>
        <div className="shrink-0 border-b py-2 xl:pl-4">
          <SearchInput value={apiQuery} onValueChange={setApiQuery} aria-label="搜索 API 权限" placeholder="搜索名称、方法或路径" />
        </div>
        <ScrollArea className="flex-1" contentClassName="py-3 xl:pl-4">
          {apiPermissionGroups.length ? (
            <div className="space-y-4">
              {apiPermissionGroups.map((group) => {
                const groupKeys = group.keys;
                const selectedCount = groupKeys.filter((key) => selectedApiSet.has(key)).length;
                const groupChecked = selectedCount === groupKeys.length ? true : selectedCount > 0 ? "indeterminate" : false;
                return (
                  <section key={group.group} className="min-w-0">
                    <Item variant="muted" className="mb-2 flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
                      <Label className="flex min-w-0 cursor-pointer items-center gap-2.5">
                        <Checkbox checked={groupChecked} disabled={disabled} onCheckedChange={(value) => onApiPermissionsChange(toggleListValues(selectedApiPermissions, groupKeys, Boolean(value)))} />
                        <h4 className="truncate text-xs font-semibold text-foreground">{group.group}</h4>
                      </Label>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{selectedCount} / {group.items.length}</span>
                    </Item>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-2">
                      {group.items.map((permission) => {
                        const checked = selectedApiSet.has(permission.key);
                        return (
                          <Item key={permission.key} variant="outline" asChild><Label data-selected={checked} className="flex min-h-14 min-w-0 cursor-pointer flex-nowrap items-start gap-2.5 px-2.5 py-2">
                            <Checkbox checked={checked} disabled={disabled} className="mt-0.5" onCheckedChange={(value) => onApiPermissionsChange(toggleListValue(selectedApiPermissions, permission.key, Boolean(value)))} />
                            <div className="min-w-0 flex-1">
                              <div className="flex min-w-0 items-center gap-2">
                                <Badge variant="secondary" className="shrink-0 font-mono">{permission.method}</Badge>
                                <span className="text-xs font-medium leading-5 text-foreground [overflow-wrap:anywhere]">{permission.label}</span>
                              </div>
                              <code className="mt-1 block font-mono text-[11px] leading-4 text-muted-foreground [overflow-wrap:anywhere]">{permission.path}{permission.subtree ? "/*" : ""}</code>
                            </div>
                          </Label></Item>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : <EmptyState compact icon={KeyRound} title={apiQueryTerms ? "没有匹配的权限" : "暂无功能权限"} className="min-h-48" />}
        </ScrollArea>
      </section>
      </TabsContent>
      </div>
    </Tabs>
  );
}
