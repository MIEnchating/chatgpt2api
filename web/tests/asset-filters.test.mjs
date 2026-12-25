import assert from "node:assert/strict";
import test from "node:test";

import { assetGroupKeys, assetGroupRows } from "../src/lib/asset-group-tree.ts";
import { indexAssetLabels } from "../src/app/assets/asset-filters.ts";
import { assetListKey } from "../src/app/assets/asset-library.ts";
import { normalizeMyAssets, normalizeMyAssetTags } from "../src/lib/my-assets-core.ts";

const asset = { id: "same", kind: "text", title: "提示词", content: "内容", tags: ["产品", "人物"], visibility: "private" };

test("tag normalization preserves existing labels, including literal commas, when editing", () => {
  const existing = { ...asset, tags: ["产品", "red, blue"] };
  assert.deepEqual(normalizeMyAssets([{ ...existing, title: "修改标题" }])[0].tags, existing.tags);
  assert.deepEqual(normalizeMyAssetTags([" 产品 ", "", "产品", "人物"]), ["产品", "人物"]);
});

test("asset labels preserve group order and keep matching IDs from different owners separate", () => {
  const shared = { ...asset, ownerId: "other", owned: false, visibility: "public" };
  const ownKey = assetListKey(asset);
  const sharedKey = assetListKey(shared);
  const labels = indexAssetLabels([
    { id: "product", name: "产品", assetKeys: [ownKey, ownKey] },
    { id: "shared", name: "公开", assetKeys: [sharedKey] },
    { id: "approved", name: "已审核", assetKeys: [ownKey, sharedKey] },
  ]);
  assert.deepEqual(labels.get(ownKey), ["产品", "已审核"]);
  assert.deepEqual(labels.get(sharedKey), ["公开", "已审核"]);
  assert.equal(labels.has("self:untagged"), false);
});

test("nested labels order by branch and aggregate distinct keys without changing direct labels", () => {
  const groups = [
    { id: "leaf", name: "夜景", parentId: "child", assetKeys: ["self:one", "other:one"] },
    { id: "root", name: "项目", assetKeys: ["self:one"] },
    { id: "other", name: "其他", assetKeys: ["self:two"] },
    { id: "child", name: "外景", parentId: "root", assetKeys: ["self:three"] },
  ];
  const rows = assetGroupRows(groups);
  assert.deepEqual(rows.map(row => row.path), ["项目", "项目 / 外景", "项目 / 外景 / 夜景", "其他"]);
  assert.deepEqual(rows[2].ancestors, ["root", "child"]);
  assert.deepEqual(rows.map(row => row.hasChildren), [true, true, false, false]);
  assert.deepEqual([...assetGroupKeys(rows, ["root"])], ["self:one", "self:three", "other:one"]);
  assert.deepEqual([...assetGroupKeys(rows, ["leaf"])], ["self:one", "other:one"]);
  assert.deepEqual([...assetGroupKeys(rows, ["leaf", "child", "other"])], ["self:three", "self:one", "other:one", "self:two"]);
  assert.deepEqual(indexAssetLabels(groups).get("other:one"), ["夜景"]);
});
