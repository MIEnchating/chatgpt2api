import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const assetsSource = readFileSync(new URL("../src/app/assets/page.tsx", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const assetDisplaySource = readFileSync(new URL("../src/app/assets/asset-display.tsx", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const globalStylesSource = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const promptsSource = readFileSync(new URL("../src/app/image/components/image-prompt-market.tsx", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const canvasSidePanelSource = readFileSync(new URL("../src/app/canvas/canvas-side-panel.tsx", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const workflowsSource = readFileSync(new URL("../src/app/workflows/creative-workflow-workspace.tsx", import.meta.url), "utf8").replaceAll("\r\n", "\n");

test("asset filters and cards use the full content width", () => {
  assert.match(assetsSource, /data-asset-filter-bar/);
  assert.match(assetsSource, /data-asset-content/);
  assert.match(assetsSource, /data-asset-grid/);
  assert.match(assetsSource, /data-asset-selection-toolbar/);
  assert.match(assetsSource, /<ManagementPagination/);
  assert.match(assetsSource, /data-asset-selection-toolbar=\{hasSelection \? true : undefined\}/);
  assert.match(assetsSource, /<ScrollAreaViewport[^>]*ref=\{toolbarViewportRef\}/);
  assert.doesNotMatch(assetsSource, /删除\{deletableSelectedAssets\.length/);
  assert.match(assetsSource, /全选当前页/);
  assert.match(assetsSource, /downloadSelected/);
  assert.match(assetsSource, /deleteSelected/);
  assert.match(assetsSource, /updateSelectedVisibility/);
  assert.match(assetsSource, /placeholder="可见范围"/);
  assert.match(assetsSource, /设置所选资产可见范围/);
  assert.match(assetsSource, /<SelectItem value="private">/);
  assert.match(assetsSource, /<SelectItem value="public">/);
  assert.match(assetsSource, /updateManagedImageVisibility/);
  assert.doesNotMatch(assetsSource, /!selectedAssets\.length && "invisible"/);
  assert.match(assetsSource, /repeat\(auto-fill,minmax\(min\(100%,280px\),1fr\)\)/);
  assert.doesNotMatch(assetsSource, /max-w-7xl/);
  assert.match(assetDisplaySource, /data-selected=\{selected\}/);
  assert.match(assetDisplaySource, /data-asset-card/);
  assert.match(assetDisplaySource, /data-asset-card-content/);
  assert.doesNotMatch(assetDisplaySource, /data-asset-card-content className="[^"]*flex-1/);
  assert.doesNotMatch(assetDisplaySource, /mt-auto flex items-center gap-1\.5 text-\[11px\] tabular-nums/);
  assert.match(assetDisplaySource, /line-clamp-2 min-h-10 break-words text-sm font-semibold/);
  assert.doesNotMatch(assetDisplaySource, /line-clamp-2 min-h-10 break-words text-xs leading-5/);
  assert.match(assetDisplaySource, /<Eye\s*\/>查看/);
  assert.match(assetDisplaySource, /<Checkbox[\s\S]*?onCheckedChange/);
  assert.match(assetDisplaySource, /<OverflowMarqueeText[^>]+play="always"[^>]+delayMs=\{1500\}/);
  assert.match(assetDisplaySource, /<ScrollAreaRoot data-asset-preview-scroll[\s\S]*?aria-label="资产详情内容"/);
  assert.doesNotMatch(assetDisplaySource, /data-asset-preview-scroll[^>]+hide-scrollbar/);
  assert.doesNotMatch(assetDisplaySource, /\$\{assetKindLabel\(asset\.kind\)\} · \$\{asset\.source/);
  assert.match(assetDisplaySource, />复制提示词</);
  assert.match(assetDisplaySource, /Clock3/);
  assert.match(assetDisplaySource, /label="创建时间"/);
  assert.match(assetDisplaySource, /data-asset-video-thumbnail/);
  assert.match(assetDisplaySource, /asset\.kind === "video" && \(coverURL === mediaURL \|\| coverURL === asset\.url\)/);
  assert.match(assetDisplaySource, /asset\.kind === "image" && \(!fallbackCoverURL \|\| fallbackCoverURL\.startsWith\("blob:"\)\)/);
  assert.doesNotMatch(globalStylesSource, /\.selection-control/);
});

test("asset deletion commits the record before best-effort file cleanup", () => {
  const singleDelete = assetsSource.slice(
    assetsSource.indexOf("const confirmDelete"),
    assetsSource.indexOf("const toggleVisibleSelection"),
  );
  assert.ok(singleDelete.indexOf("await deleteAsset(deleting.id)") >= 0);
  assert.ok(singleDelete.indexOf("await createAssetStorageCleanup") > singleDelete.indexOf("await deleteAsset(deleting.id)"));
  assert.match(singleDelete, /资产记录已删除，文件清理失败/);

  const bulkDelete = assetsSource.slice(
    assetsSource.indexOf("const deleteSelected"),
    assetsSource.indexOf("return (", assetsSource.indexOf("const deleteSelected")),
  );
  assert.ok(bulkDelete.indexOf("await deleteAsset(asset.id)") >= 0);
  assert.ok(bulkDelete.indexOf("createAssetStorageCleanup") > bulkDelete.indexOf("await deleteAsset(asset.id)"));
  assert.match(bulkDelete, /settleAssetOperations\(deletedOwnedAssets, cleanup, signal\)/);
});

test("prompt and workflow libraries keep dense wide-screen layouts", () => {
  assert.match(promptsSource, /data-prompt-library-grid/);
  assert.match(promptsSource, /observer\.observe\(grid\)/);
  assert.match(promptsSource, /promptColumns\[index % columnCount\]\.push\(entry\)/);
  assert.match(promptsSource, /promptColumns\.map/);
  assert.match(promptsSource, /IntersectionObserver/);
  assert.match(workflowsSource, /data-workflow-grid/);
  const taskDialogsSource = readFileSync(new URL("../src/app/workflows/workflow-task-dialogs.tsx", import.meta.url), "utf8");
  assert.match(taskDialogsSource, /data-workflow-task-list/);
  assert.match(workflowsSource, /<WorkflowTaskHistoryDialog/);
  assert.match(taskDialogsSource, />任务记录</);
  assert.doesNotMatch(workflowsSource, /<section aria-labelledby="workflow-task-title"/);
  assert.doesNotMatch(workflowsSource, />新建多图</);
  assert.doesNotMatch(workflowsSource, />工作流模板</);
  assert.match(workflowsSource, /aria-label="工作流列表"/);
  assert.match(workflowsSource, /variant=\{isSeries \? "secondary" : "secondary"\}/);
  assert.match(workflowsSource, /isSeries \? "多图生成" : "单图生成"/);
  assert.doesNotMatch(workflowsSource, /文本渠道|Token 名|agentChannelID/);
  assert.match(workflowsSource, /channelID: tokenNameForModel\("text", model\)/);
  assert.match(workflowsSource, /generationSource: "workflow"/);
  assert.match(workflowsSource, /@container\/workflows/);
  assert.match(workflowsSource, /grid-cols-1 gap-section @min-\[36rem\]\/workflows:grid-cols-2 @min-\[56rem\]\/workflows:grid-cols-3 @min-\[80rem\]\/workflows:grid-cols-4/);
  assert.match(workflowsSource, /data-workflow-toolbar/);
  assert.match(workflowsSource, /data-workflow-actions/);
  assert.doesNotMatch(workflowsSource, /<PageHeader actions=\{workflowActions\}/);
  assert.match(workflowsSource, /data-workflow-toolbar[\s\S]*data-workflow-actions[\s\S]*\{workflowActions\}/);
  assert.match(workflowsSource, /<ManagementPagination/);
  assert.match(workflowsSource, /visibleWorkflows\.map/);
  assert.doesNotMatch(workflowsSource, /<h1 className="text-base font-semibold">创意工作流|个工作流\{/);
  assert.match(workflowsSource, /<ManagementPage aria-label="工作流">/);
  assert.doesNotMatch(workflowsSource, /<ManagementPage[^>]+\btitle=/);
  assert.doesNotMatch(workflowsSource, /max-w-\[1680px\]/);
  assert.match(taskDialogsSource, /<Button[^>]*aria-label=\{`查看任务/);
  assert.match(workflowsSource, /<WorkflowTaskDialog task=\{selectedTask\}/);
});

test("prompt filters match the reference category and tag taxonomy", () => {
  assert.doesNotMatch(promptsSource, /SYSTEM_PROMPT_CATEGORY|SYSTEM_PROMPT_SOURCE_ID/);
  assert.match(promptsSource, /searchPromptMarketEntries\(sourceFilteredPrompts, keyword\)/);
  assert.doesNotMatch(promptsSource, /prompts\.filter\(\(prompt\) => !prompt\.isNsfw\)/);
  assert.doesNotMatch(promptsSource, /localizedPrompt\.category,[\s\S]*localizedPrompt\.subCategory,[\s\S]*\.\.\.localizedPrompt\.tags/);
  assert.match(promptsSource, /分类：/);
  assert.match(promptsSource, /sourceConfigs\.filter\(\(item\) => item\.enabled\)/);
  assert.match(promptsSource, /data-prompt-category-select/);
  assert.match(promptsSource, /placeholder="搜索分类"/);
  assert.match(promptsSource, /md:grid-cols-\[minmax\(0,1fr\)_minmax\(0,0\.8fr\)_auto\]/);
  assert.match(promptsSource, /<DialogHeader className="block[^"]*"/);
  assert.match(promptsSource, /<ComboboxItem/);
  assert.doesNotMatch(promptsSource, /作者：|UserRound|selectedPrompt\?\.author/);
  assert.match(promptsSource, /\{tags\.map\(\(tag\) => \(/);
  assert.match(promptsSource, /tagsExpanded \? "收起" : "展开"/);
  assert.doesNotMatch(promptsSource, /ALL_CATEGORY_VALUE|setCategory\(|placeholder="来源"|slice\(0, 60\)/);
});

test("prompt pages keep result counts in filters and titles only in dialogs", () => {
  assert.doesNotMatch(promptsSource, /PageHeader|data-page-header/);
  assert.match(promptsSource, /data-prompt-library-layout aria-label="素材库"/);
  assert.match(promptsSource, /data-prompt-library-toolbar[\s\S]*data-prompt-library-count/);
  assert.match(promptsSource, /data-prompt-library-count[^>]+role="status"/);
  assert.match(promptsSource, /presentation === "dialog" \? <DialogHeader/);
});

test("prompt libraries load source configuration without settings permission", () => {
  assert.match(promptsSource, /fetchPromptSourcesConfig/);
  assert.doesNotMatch(promptsSource, /fetchSettingsConfig/);
  assert.match(canvasSidePanelSource, /fetchPromptSourcesConfig/);
  assert.doesNotMatch(canvasSidePanelSource, /fetchSettingsConfig/);
});
