import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const baseURL = process.env.CANVAS_BROWSER_URL || 'http://127.0.0.1:8002';
const stamp = '2026-12-05T00:00:00Z';
const baseDocument = { id: 'canvas-save-fixture', version: 1, revision: 10, title: '服务器画布', updated_at: stamp, background: 'dots', show_image_info: false, nodes: [], connections: [], viewport: { zoom: 1, x: 0, y: 0 }, active_agent_session_id: 'chat', agent_sessions: [{
  id: 'chat', title: '对话', createdAt: stamp, updatedAt: stamp, messages: [], protocolMessages: [],
  agentState: { phase: 'intake', approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] },
}], agent_panel: { open: true, width: 420, mode: 'docked' } };

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage(), errors = [], writes = [], databases = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.exposeFunction('databaseOpened', name => databases.push(name));
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      void window.databaseOpened(args[0]);
      return open.apply(this, args);
    };
  });
  let doc = structuredClone(baseDocument), failSave = true;
  await context.route(url => url.origin === new URL(baseURL).origin, async route => {
    const req = route.request(), { pathname } = new URL(req.url());
    if (!/^\/(api|auth)\//.test(pathname)) return route.continue();
    let json = { items: [], config: {}, preferences: {}, data: [] };
    if (pathname === '/auth/session') json = { credential_id: 'save-test', role: 'admin', subject_id: 'save-account', name: '保存验证', menus: [] };
    if (pathname === '/api/model-config') json = { config: { text_models: [], image_models: [], video_models: [], audio_models: [], video_model_contracts: [], image_model_definitions: [] } };
    if (pathname === '/api/canvas') {
      if (req.method() === 'PUT') {
        writes.push(req.postDataJSON());
        if (failSave) return route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' });
        const body = req.postDataJSON();
        doc = { ...body, agent_sessions: body.agent_sessions?.length ? body.agent_sessions : doc.agent_sessions, revision: doc.revision + 1 };
      }
      if (req.method() === 'POST' && req.postDataJSON().action === 'import') writes.push(req.postDataJSON());
      json = { document: doc, projects: [{ id: doc.id, title: doc.title, revision: doc.revision }], active_project_id: doc.id };
    }
    await route.fulfill({ json });
  });
  await page.goto(`${baseURL}/canvas/${baseDocument.id.slice(7)}`);
  const zoom = page.getByRole('button', { name: '缩放比例' });
  const protectedFromExit = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  const editor = page.locator('[data-agent-composer-scroll] [contenteditable="true"][role="textbox"]');
  await editor.fill('仅保留在页面中的文本');
  await zoom.click();
  await page.getByRole('button', { name: '缩放至50%' }).click();
  const warning = page.locator('[data-canvas-save-error]');
  await warning.waitFor();
  assert.match(await warning.innerText(), /服务暂时不可用.*502/);
  assert.equal(await page.locator('[data-sonner-toast][data-type="error"]').count(), 0);
  await warning.getByRole('button', { name: '重新加载' }).click();
  const confirm = page.getByRole('dialog', { name: '重新加载已保存版本？' });
  await confirm.getByRole('button', { name: '取消' }).click();
  await confirm.waitFor({ state: 'hidden' });
  assert.equal(await warning.isVisible(), true);
  assert.equal(await protectedFromExit(), true);
  assert.equal(writes[0].viewport.zoom, 0.5);
  failSave = false;
  await warning.getByRole('button', { name: '重试保存' }).click();
  await warning.waitFor({ state: 'hidden' });
  assert.equal(await protectedFromExit(), false);
  assert.equal(writes.length, 2);
  assert.equal(doc.viewport.zoom, 0.5);
  assert.equal(await editor.innerText(), '仅保留在页面中的文本');
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('canvas-agent-draft:'))), []);
  assert.ok(!JSON.stringify(writes).includes('仅保留在页面中的文本'));
  await page.reload();
  await zoom.waitFor();
  await editor.waitFor();
  assert.equal((await editor.innerText()).trim(), '');
  assert.equal(await zoom.textContent(), '50%');
  assert.ok(!databases.includes('chatgpt2api-canvas-recovery'), 'opening, editing and retrying must not access local recovery storage');

  await page.evaluate(async base => {
    const api = await import('/src/services/api/canvas.ts');
    const document = { ...base, nodes: [
      { id: 'original', type: 'image', bytes: 12345 },
      { id: 'edit', type: 'image', bytes: '1536x864', natural_width: 1536, natural_height: 864, task_id: 'completed-edit' },
    ] };
    await api.saveCanvasDocument(document);
    await api.importCanvasProject(document);
    await api.mutateCanvasProjectList({ action: 'import', document });
  }, baseDocument);
  assert.equal(writes.length, 5);
  for (const { nodes } of [writes[2], writes[3].document, writes[4].document]) {
    assert.equal(nodes[0].bytes, 12345);
    assert.equal('bytes' in nodes[1], false);
    assert.equal(nodes[1].natural_width, 1536);
    assert.equal(nodes[1].task_id, 'completed-edit');
  }
  assert.deepEqual(errors, []);
  console.log('Canvas autosave, retry, reload and import checks passed');
} finally {
  await browser.close();
}
