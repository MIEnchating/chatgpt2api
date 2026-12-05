import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const baseURL = process.env.CANVAS_BROWSER_URL || 'http://127.0.0.1:8002';
const stamp = '2026-12-05T00:00:00Z';
const baseDocument = { id: 'canvas-recovery-fixture', version: 1, revision: 10, title: '服务器画布', updated_at: stamp, background: 'dots', show_image_info: false, nodes: [], connections: [], viewport: { zoom: 1, x: 0, y: 0 }, agent_sessions: [], agent_panel: { open: false, width: 420, mode: 'docked' } };

async function fixture() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage(), errors = [], writes = [];
  let doc = structuredClone(baseDocument), failSave = false, saveGate;
  page.on('pageerror', error => errors.push(error.message));
  await context.route(url => url.origin === new URL(baseURL).origin, async route => {
    const req = route.request(), { pathname } = new URL(req.url());
    if (pathname === '/__recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body>Isolated recovery checks</body></html>' });
    if (!/^\/(api|auth)\//.test(pathname)) return route.fulfill({ response: await route.fetch({ maxRetries: 2 }) });
    let json = { items: [], config: {}, preferences: {}, data: [] };
    if (pathname === '/auth/session') json = { credential_id: 'draft-test', role: 'admin', subject_id: 'draft-account', name: '草稿验证', menus: [] };
    if (pathname === '/api/model-config') json = { config: { text_models: [], image_models: [], video_models: [], audio_models: [], video_model_contracts: [], image_model_definitions: [] } };
    if (pathname === '/api/canvas') {
      if (req.method() === 'PUT') {
        writes.push(req.postDataJSON());
        if (saveGate) await saveGate;
        if (failSave) return route.fulfill({ status: 500, json: { detail: '模拟保存失败' } });
        doc = { ...req.postDataJSON(), revision: doc.revision + 1 };
      }
      if (req.method() === 'POST' && req.postDataJSON().action === 'import') {
        writes.push(req.postDataJSON());
        doc = { ...req.postDataJSON().document, id: 'canvas-recovered-copy', revision: 1 };
      }
      json = { document: doc, projects: [{ id: doc.id, title: doc.title, revision: doc.revision }], active_project_id: doc.id };
    }
    await route.fulfill({ json });
  });
  await page.goto(`${baseURL}/__recovery`);
  return { page, context, errors, writes, setDocument: next => { doc = next; }, setFailure: next => { failSave = next; }, pauseSave: () => { let release; saveGate = new Promise(resolve => { release = () => { saveGate = undefined; resolve(); }; }); return release; } };
}

async function seed(page, entries) {
  return page.evaluate(async ({ entries, base }) => {
    const m = await import('/src/app/canvas/canvas-recovery-draft.ts');
    for (const { id, title, version = 1, revision = 10, account = 'draft-account', project = base.id } of entries) {
      await m.writeCanvasRecoveryDraft({ id, scope: m.canvasRecoveryDraftScope(account, project), version, revision, updatedAt: Date.now() }, m.captureCanvasDraftChanges(base, { ...base, title }));
    }
  }, { entries, base: baseDocument });
}
async function drafts(page, account = 'draft-account', project = baseDocument.id) {
  return page.evaluate(async ({ account, project }) => {
    const m = await import('/src/app/canvas/canvas-recovery-draft.ts');
    return m.listCanvasRecoveryDrafts(m.canvasRecoveryDraftScope(account, project));
  }, { account, project });
}
async function openDrafts(page) {
  await page.getByRole('button', { name: '查看草稿', exact: true }).click();
  return page.getByRole('dialog', { name: '恢复本地草稿', exact: true });
}

try {
  const store = await fixture();
  try {
    const result = await store.page.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.open('chatgpt2api-canvas-recovery', 3);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore('drafts', {keyPath:['scope','id']}).createIndex('scope','scope');
          db.createObjectStore('changes');
          db.createObjectStore('snapshots');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction(['drafts','changes'], 'readwrite');
          const scope = JSON.stringify(['legacy-account','project']);
          transaction.objectStore('drafts').put({scope,id:'legacy',version:1,revision:1,updatedAt:1});
          transaction.objectStore('changes').put({canvas:{title:'原有未保存内容'},sessions:[],deletedSessionIDs:[]}, [scope,'legacy']);
          transaction.oncomplete = () => { db.close(); resolve(); };
        };
      });
      const m = await import('/src/app/canvas/canvas-recovery-draft.ts');
      const legacy = await m.listCanvasRecoveryDrafts(m.canvasRecoveryDraftScope('legacy-account','project'));
      const scope = m.canvasRecoveryDraftScope('storage-account', 'project');
      const summary = { scope, id: 'writer', revision: 1, version: 4, updatedAt: Date.now() };
      const changes = { canvas: { title: 'draft' }, sessions: [], deletedSessionIDs: [] };
      await m.clearCanvasRecoveryDraft(scope, summary.id, 4);
      await m.writeCanvasRecoveryDraft(summary, changes);
      const late = await m.listCanvasRecoveryDrafts(scope);
      await m.writeCanvasRecoveryDraft({ ...summary, version: 5 }, changes);
      await m.clearCanvasRecoveryDraft(scope, summary.id, 4);
      const newer = await m.listCanvasRecoveryDrafts(scope);
      const later = { ...summary, id: 'later-revision', revision: 7, version: 1 };
      await m.writeCanvasRecoveryDraft(later, changes);
      await m.clearSavedCanvasRecoveryDrafts(scope, { id: 'project', revision: 6, title: 'draft', nodes: [], connections: [] });
      const retained = await m.listCanvasRecoveryDrafts(scope);
      return { late, newer, legacy, retained };
    });
    assert.equal(result.legacy.length, 1, 'database upgrade preserves existing unsaved drafts');
    assert.equal(result.late.length, 0, 'a delayed settled version must not recreate a draft');
    assert.equal(result.newer[0].version, 5, 'newer edits survive older clear operations');
    assert.ok(result.retained.some(draft => draft.id === 'later-revision'), 'an older server snapshot cannot clear drafts from newer revisions');
  } finally { await store.context.unrouteAll({ behavior: 'ignoreErrors' }); await store.context.close(); }

  for (const copy of [false, true]) {
    const f = await fixture();
    try {
      await seed(f.page, [
        { id: 'already-saved', title: baseDocument.title },
        { id: 'duplicate-a', title: '已恢复的画布', revision: copy ? 9 : 10 },
        { id: 'duplicate-b', title: '已恢复的画布', revision: copy ? 9 : 10 },
        { id: 'other-account', title: '其他账号草稿', account: 'other-account' },
        { id: 'other-project', title: '其他画布草稿', project: 'other-project' },
      ]);
      await f.page.goto(`${baseURL}/canvas/${baseDocument.id.slice(7)}`);
      const dialog = await openDrafts(f.page);
      assert.equal(await dialog.getByRole('button', { name: '恢复草稿', exact: true }).count(), 2, 'already saved content is excluded');
      await dialog.getByRole('button', { name: '恢复草稿', exact: true }).first().click();
      await f.page.getByRole('heading', { name: copy ? '已恢复的画布（恢复草稿）' : '已恢复的画布', exact: true }).waitFor();
      assert.deepEqual(await drafts(f.page), [], 'identical recovery snapshots are retired together');
      assert.equal((await drafts(f.page, 'other-account')).length, 1);
      assert.equal((await drafts(f.page, 'draft-account', 'other-project')).length, 1);
      await f.page.reload();
      await f.page.getByRole('button', { name: '添加节点', exact: true }).waitFor();
      assert.equal(await f.page.locator('[data-canvas-recovery-drafts]').count(), 0, 'reloading a restored project has no recovery banner');
      assert.equal(f.writes.length, 1, 'recovery writes once');
      assert.deepEqual(f.errors, []);
    } catch (error) { console.error({ copy, error, errors: f.errors, writes: f.writes.map(value => ({action: value.action, title: value.title || value.document?.title})), body: (await f.page.locator('body').innerText()).slice(-2200) }); throw error; } finally { await f.context.unrouteAll({ behavior: 'ignoreErrors' }); await f.context.close(); }
  }

  const concurrent = await fixture();
  try {
    await seed(concurrent.page, [{ id: 'current', title: '需要恢复' }, { id: 'unrelated', title: '另一份未保存修改' }]);
    await concurrent.page.goto(`${baseURL}/canvas/${baseDocument.id.slice(7)}`);
    let dialog = await openDrafts(concurrent.page);
    concurrent.setFailure(true);
    await dialog.getByRole('button', { name: '恢复草稿', exact: true }).last().click();
    await dialog.getByRole('alert').waitFor();
    assert.equal((await drafts(concurrent.page)).length, 2, 'failed recovery preserves the original drafts');
    concurrent.setFailure(false);
    const release = concurrent.pauseSave();
    await dialog.getByRole('button', { name: '恢复草稿', exact: true }).last().click();
    await concurrent.page.waitForTimeout(200);
    await seed(concurrent.page, [{ id: 'current', title: '恢复期间的新修改', version: 2 }]);
    release();
    await concurrent.page.getByRole('heading', { name: '需要恢复', exact: true }).waitFor();
    const remaining = await drafts(concurrent.page);
    assert.equal(remaining.length, 2);
    assert.equal(remaining.find(draft => draft.id === 'current').version, 2, 'recovery must not erase newer writes');
    dialog = await openDrafts(concurrent.page);
    assert.equal(await dialog.getByRole('button', { name: '恢复草稿', exact: true }).count(), 2);
    assert.deepEqual(concurrent.errors, []);
  } finally { await concurrent.context.unrouteAll({ behavior: 'ignoreErrors' }); await concurrent.context.close(); }
  console.log('PASS settled-version fences, stale saved drafts, duplicate recovery, copy recovery, reload, failure, concurrent edits and account/project isolation');
} finally { await browser.close(); }
