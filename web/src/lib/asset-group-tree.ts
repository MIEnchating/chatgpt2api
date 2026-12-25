import type { AssetGroup } from "./asset-groups";

export type AssetGroupRow = {
  group: AssetGroup;
  ancestors: string[];
  path: string;
  hasChildren: boolean;
};

export function assetGroupRows(groups: readonly AssetGroup[]) {
  const children = new Map<string, AssetGroup[]>();
  for (const group of groups) {
    const parent = group.parentId || "";
    const siblings = children.get(parent);
    if (siblings) siblings.push(group);
    else children.set(parent, [group]);
  }

  const rows: AssetGroupRow[] = [];
  function visit(id: string, ancestors: string[], prefix: string) {
    for (const group of children.get(id) || []) {
      const path = prefix + group.name;
      const hasChildren = children.has(group.id);
      rows.push({ group, ancestors, path, hasChildren });
      if (hasChildren) visit(group.id, [...ancestors, group.id], path + " / ");
    }
  }
  visit("", [], "");
  return rows;
}

export function assetGroupKeys(rows: readonly AssetGroupRow[], ids: readonly string[]) {
  const selected = new Set(ids);
  const keys = new Set<string>();
  for (const { group, ancestors } of rows) {
    if (!selected.has(group.id) && !ancestors.some(id => selected.has(id))) continue;
    for (const key of group.assetKeys) keys.add(key);
  }
  return keys;
}
