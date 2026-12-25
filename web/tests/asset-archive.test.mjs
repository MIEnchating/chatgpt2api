import assert from "node:assert/strict";
import test from "node:test";
import { createAssetArchive, planArchiveLabels, readAssetArchive } from "../src/app/assets/asset-archive.ts";
import { createMyAsset } from "../src/lib/my-assets-core.ts";

test("asset archive preserves text metadata and nested label paths", async () => {
  const groups = [
    { id: "root", name: "Campaign", assetKeys: [] },
    { id: "child", name: "Drafts", parentId: "root", assetKeys: [] },
  ];
  const asset = createMyAsset({
    kind: "text", title: "Campaign..Draft", content: "A saved prompt", tags: ["Drafts"],
    source: "manual", note: "portable note", metadata: { prompt: "A saved prompt", channel_secret: "omit" },
  });
  const archive = await createAssetArchive([asset], groups, new AbortController().signal);
  const imported = await readAssetArchive(new File([archive], "assets.zip"), new AbortController().signal);
  assert.equal(imported.items.length, 1);
  assert.equal(imported.items[0].title, asset.title);
  assert.equal(await imported.items[0].file.text(), asset.content);
  assert.deepEqual(imported.items[0].tags, ["Drafts"]);
  assert.deepEqual(imported.items[0].metadata, { prompt: "A saved prompt" });
  assert.deepEqual(imported.labels, [{ name: "Campaign", parent: undefined }, { name: "Drafts", parent: "Campaign" }]);
});

test("asset archive label plan rejects same-name labels in another location", () => {
  const groups = [{ id: "existing", name: "Drafts", parentId: "other", assetKeys: [] }];
  assert.throws(() => planArchiveLabels([{ name: "Campaign" }, { name: "Drafts", parent: "Campaign" }], groups), /已存在于其他目录/);
});
