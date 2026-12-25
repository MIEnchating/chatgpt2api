import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../src/app/canvas/library-page.tsx", import.meta.url), "utf8");
const appShellSource = readFileSync(new URL("../src/app/app-shell.tsx", import.meta.url), "utf8");
const assetsSource = readFileSync(new URL("../src/app/assets/page.tsx", import.meta.url), "utf8");
const usersSource = readFileSync(new URL("../src/app/users/page.tsx", import.meta.url), "utf8");
const rbacSource = readFileSync(new URL("../src/app/rbac/page.tsx", import.meta.url), "utf8");
const managementPageSource = readFileSync(new URL("../src/components/management-page.tsx", import.meta.url), "utf8");
const logsSource = readFileSync(new URL("../src/app/logs/page.tsx", import.meta.url), "utf8");
const globalStylesSource = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

test("pages share the full-width shell while the canvas owns its navigation", () => {
  assert.match(appShellSource, /w-full min-w-0 flex-col md:flex-row/);
  assert.match(appShellSource, /data-app-workspace/);
  assert.match(appShellSource, /!canvasEditor \? <TopNav/);
  assert.doesNotMatch(appShellSource, /max-w-\[1480px\]/);
  assert.doesNotMatch(appShellSource, /useLocation/);
});

test("navigation and content sections use the shared management layout", () => {
  assert.match(globalStylesSource, /--page-section-gap: 1rem/);
  assert.match(source, /<ManagementHeader title="无限画布"/);
  assert.match(source, /<ManagementPanel className="flex-1">/);
  assert.match(managementPageSource, /data-management-page/);
  for (const pageSource of [assetsSource, usersSource, rbacSource]) {
    assert.match(pageSource, /<ManagementPage/);
  }
});

test("management pages use navigation labels without duplicate page headers", () => {
  for (const pageSource of [assetsSource, usersSource, rbacSource, logsSource]) {
    assert.match(pageSource, /<ManagementPage[^>]+aria-label=/);
    assert.doesNotMatch(pageSource, /<ManagementPage[^>]+\btitle=/);
  }
  assert.doesNotMatch(managementPageSource, /PageHeader|data-page-header/);
  assert.match(managementPageSource, /\{\.\.\.props\}\s*>\s*\{children\}/);
});

test("canvas creation stays available when selection replaces secondary actions", () => {
  assert.doesNotMatch(source, /PageHeader|data-page-header/);
  const toolbar = source.slice(source.indexOf("data-canvas-project-toolbar"), source.indexOf("</ManagementToolbar>"));
  const header = source.slice(source.indexOf("<ManagementHeader"), source.indexOf("<ManagementPanel"));
  for (const action of ["新建画布", "导入画布", "Agent"]) {
    assert.ok(header.includes(action), `Missing canvas header action: ${action}`);
  }
  assert.match(toolbar, /min-w-0 shrink-0 flex-wrap/);
  assert.match(toolbar, /placeholder="搜索画布名称"/);
  assert.match(toolbar, /共 \$\{visibleProjects.length\} 个画布/);
  for (const action of ["导出选中", "删除选中", "取消选择", "全选当前结果", "画布视图"]) {
    assert.ok(toolbar.includes(action), `Missing canvas toolbar action: ${action}`);
  }
});

test("canvas loading and results share the selected library view", () => {
  assert.match(source, /data-canvas-project-content className="w-full p-page pr-page-end"/);
  assert.doesNotMatch(source, /max-w-\[1600px\]/);
  assert.match(source, /<LibraryViewSwitch [^>]*value=\{view\}/);
  assert.match(source, /<LibrarySkeleton gridClassName=\{canvasProjectGridClassName\} view=\{view\}/);
  assert.match(source, /data-canvas-project-grid className=\{view === "grid" \? canvasProjectGridClassName/);
});
