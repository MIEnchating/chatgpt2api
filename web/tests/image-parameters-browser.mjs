import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = process.env.CANVAS_BROWSER_URL || 'http://127.0.0.1:8002';
const screenshotDir = process.env.CANVAS_REVIEW_SCREENSHOTS;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/src/app/globals.css"></head><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
const React=(await import('/node_modules/.vite/deps/react.js')).default;
const {createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
const {ImageSettingsPanel}=await import('/src/components/generation/image-settings-panel.tsx');
const {CanvasImageParameterPopover}=await import('/src/app/canvas/canvas-image-parameters.tsx');
const {WorkflowImageSettings}=await import('/src/app/workflows/workflow-image-settings.tsx');
const {TooltipProvider}=await import('/src/components/ui/tooltip.tsx');
const {installImageModelDefinitions,imageAdapterDefaults}=await import('/src/lib/image-model-definitions.ts');
const e=React.createElement;
const surface=new URLSearchParams(location.search).get('surface');
const model=surface==='configured'?'configured-image':'gpt-image-2.6-sunburst';
if(surface==='configured')installImageModelDefinitions({[model]:{...imageAdapterDefaults('openai-image'),quality_values:['max','high','low'],max_output_count:10}});
function App(){
 const [value,setValue]=React.useState({mode:'custom',aspectRatio:'',resolution:'auto',customRatio:'',customWidth:'1008',customHeight:'784',quality:'high',snapToMultiple16:true,count:3,outputFormat:'png'});
 const [node,setNode]=React.useState({id:'test',type:'image',generation_model:model,generation_size:'1008x784',generation_quality:'high',generation_count:3,generation_output_format:'png',generation_snap_to_multiple_16:true});
 const writes=React.useRef([]);
 React.useEffect(()=>{window.testState={value,node,writes:writes.current};},[value,node]);
 const update=patch=>{writes.current.push(patch);setValue(current=>({...current,...patch}));};
 const content=surface==='canvas'?e(CanvasImageParameterPopover,{expanded:true,showModel:false,node,imageModel:model,imageModels:[model],onChange:patch=>{writes.current.push(patch);setNode(current=>({...current,...patch}));}})
 :surface.startsWith('workflow')?e(WorkflowImageSettings,{readOnly:surface==='workflow-readonly',model,models:{image_models:[model]},value,onChange:update})
 :e(ImageSettingsPanel,{model,value,onChange:update});
 return e(TooltipProvider,null,e('main',{className:'mx-auto w-full max-w-sm p-4', 'data-parameter-fixture':surface},content));
}
createRoot(document.getElementById('root')).render(e(App));
</script></body></html>`;

try {
  if (!process.argv.includes('--components-only') && !process.argv.includes('--configured-only')) {
  const studioContext = await browser.newContext({ viewport: { width: 1280, height: 960 }, colorScheme: 'dark' });
  try {
    const page = await studioContext.newPage(), errors = [], writes = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
    const stamp = '2026-12-04T00:00:00Z';
    const prompt = ['设计一个包装', '主体为纸质礼盒', '使用明亮的背景色', '添加细线插画', '用柔和的侧光', '增加几张设计草图', '保留品牌文字的空白区域'].join('\n');
    const conversation = { id: 'parameter-history', revision: 1, title: '参数验证', composerMode: 'image', createdAt: stamp, updatedAt: stamp, turns: [{ id: 'turn', prompt, model: 'gpt-image-2.6-sunburst', mode: 'generate', referenceImages: [], count: 3, size: '1008x784', sizeSelection: { mode: 'custom', aspectRatio: '', resolution: 'auto', customWidth: '1008', customHeight: '784' }, quality: 'high', outputFormat: 'png', images: [{ id: 'result', status: 'success', text_response: '已完成' }], status: 'success', createdAt: stamp }] };
    const history = { items: [conversation], has_more: false, next_cursor: null, generation: '1' };
    await studioContext.route(url => url.origin === new URL(baseURL).origin, async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (!/^\/(api|auth)\//.test(pathname)) { const response = await route.fetch({ maxRetries: 2 }); return route.fulfill({ response }); }
      let json = { items: [], config: {}, preferences: {}, data: [] };
      if (pathname === '/auth/session') json = { credential_id: 'parameter-fixture', role: 'admin', subject_id: 'parameter-fixture', name: '参数验证', menus: [] };
      if (pathname === '/api/model-config') json = { config: { image_models: ['gpt-image-2.6-sunburst'], text_models: ['gpt-6.1-sol'], video_models: [], audio_models: [], image_model_definitions: {} } };
      if (pathname === '/api/profile/image-conversations/window') json = { first_page: history, active_page: { ...history, items: [] } };
      if (pathname === '/api/profile/image-conversations') json = history;
      if (pathname === '/api/profile/image-conversations/parameter-history') json = { item: conversation, generation: '1' };
      if (pathname === '/api/profile/image-generation-preferences') json = { preferences: { image_model: 'gpt-image-2.6-sunburst' } };
      if (route.request().method() !== 'GET') writes.push(pathname);
      await route.fulfill({ json });
    });
    await page.goto(`${baseURL}/studio`, { waitUntil: 'domcontentloaded' });
    const expandPrompt = page.getByRole('button', { name: '展开提示词', exact: true });
    const collapsePrompt = page.getByRole('button', { name: '收起提示词', exact: true });
    assert.equal(await expandPrompt.getAttribute('aria-expanded'), 'false');
    await expandPrompt.press('Enter');
    assert.equal(await collapsePrompt.getAttribute('aria-expanded'), 'true');
    await collapsePrompt.press('Enter');
    assert.equal(await expandPrompt.getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: '编辑生成设置', exact: true }).click();
    await page.getByRole('button', { name: '编辑生成参数', exact: true }).click();
    const dialog = page.getByRole('dialog');
    assert.equal(await dialog.getByRole('textbox', { name: '提示词', exact: true }).inputValue(), prompt);
    await dialog.getByRole('button', { name: '自定义尺寸', exact: true }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: '自定义尺寸', exact: true }).getAttribute('aria-expanded'), 'false');
    assert.equal(await dialog.getByRole('button', { name: '输出设置', exact: true }).getAttribute('aria-expanded'), 'false');
    assert.deepEqual(await dialog.getByRole('radiogroup', { name: '编辑图片质量', exact: true }).getByRole('radio').allTextContents(), ['自动','低','中','高','超高','最高']);
    assert.equal(await dialog.locator('[data-aspect-ratio]').count(), 15);
    await dialog.getByRole('button', { name: '自定义尺寸', exact: true }).click();
    const inputs = dialog.locator('input[type=number]');
    assert.equal(await inputs.first().inputValue(), '1008');
    await dialog.getByRole('button', { name: '自定义尺寸', exact: true }).click();
    await dialog.getByRole('button', { name: '输出设置', exact: true }).click();
    assert.equal(await dialog.getByRole('spinbutton', { name: '编辑生成数量', exact: true }).inputValue(), '3');
    await dialog.getByRole('button', { name: '输出设置', exact: true }).click();
    if (screenshotDir) await dialog.screenshot({ path: `${screenshotDir}/history-edit-parameters.png` });
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '打开图像设置', exact: true }).click();
    const parameters = page.locator('[data-slot=popover-content]').filter({ has: page.getByText('图片参数', { exact: true }) });
    await parameters.getByRole('button', { name: '自定义尺寸', exact: true }).waitFor();
    assert.equal(await parameters.getByRole('button', { name: '自定义尺寸', exact: true }).getAttribute('aria-expanded'), 'false');
    assert.equal(await parameters.getByRole('button', { name: '输出设置', exact: true }).getAttribute('aria-expanded'), 'false');
    assert.deepEqual(await parameters.getByRole('radiogroup', { name: '图片质量', exact: true }).getByRole('radio').allTextContents(), ['自动','低','中','高','超高','最高']);
    assert.equal(await parameters.locator('[data-aspect-ratio]').count(), 15);
    if (screenshotDir) await parameters.screenshot({ path: `${screenshotDir}/studio-parameters-popover.png` });
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    assert.equal(writes.some(path => path.startsWith('/api/creation-tasks')), false);
    console.log('PASS actual studio history editor: ordered quality, ratio previews, collapsed custom size and output controls');
  } finally { await studioContext.unrouteAll({ behavior: 'ignoreErrors' }); await studioContext.close(); }
  }
  if (!process.argv.includes('--studio-only')) for (const surface of (process.argv.includes('--configured-only') ? ['configured'] : ['studio', 'canvas', 'workflow', 'workflow-readonly', 'configured'])) {
    const context = await browser.newContext({ viewport: { width: 390, height: 1000 }, colorScheme: 'dark' });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
    await context.route(url => url.origin === new URL(baseURL).origin && !/^\/(api|auth)\//.test(url.pathname), async route => {
      if (new URL(route.request().url()).pathname === '/__image-parameters') return route.fulfill({ contentType: 'text/html', body: html });
      const response = await route.fetch({ maxRetries: 2 });
      await route.fulfill({ response });
    });
    await context.route('**/api/model-config', route => route.fulfill({ json: { config: { image_models: ['gpt-image-2.6-sunburst'], text_models: [], video_models: [], audio_models: [] } } }));
    try {
      await page.goto(`${baseURL}/__image-parameters?surface=${surface}`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => document.documentElement.classList.add('dark'));
      const custom = page.getByRole('button', { name: '自定义尺寸', exact: true });
      const output = page.getByRole('button', { name: '输出设置', exact: true });
      await custom.waitFor(); await output.waitFor();
      const quality = page.locator('[aria-label="图片质量"]');
      assert.deepEqual(await quality.locator('button').allTextContents(), surface === 'configured' ? ['自动','低','高','最高'] : ['自动','低','中','高','超高','最高']);
      assert.equal(await custom.getAttribute('aria-expanded'), 'false');
      assert.equal(await output.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.getByRole('spinbutton', { name: '图片宽度', exact: true }).count(), 0);
      assert.equal(await page.getByRole('spinbutton', { name: '生成数量', exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => window.testState.writes.length), 0);
      if (surface === 'workflow-readonly') {
        await custom.click(); await output.click();
        assert.equal(await page.getByRole('spinbutton', { name: '图片宽度', exact: true }).isDisabled(), true);
        assert.equal(await page.getByRole('spinbutton', { name: '生成数量', exact: true }).isDisabled(), true);
        assert.equal(await page.evaluate(() => window.testState.writes.length), 0);
        console.log('PASS read-only workflow: collapsed values remain inspectable without enabling edits');
        continue;
      }
      if (surface !== 'configured') {
        const glyphs = page.locator('[data-aspect-ratio]');
        assert.equal(await glyphs.count(), 15);
        const previews = page.getByRole('group', { name: '图片常用比例', exact: true }).getByRole('button');
        assert.deepEqual((await previews.allTextContents()).map(text => text.trim()), ['1:1','3:2','2:3','4:3','3:4','16:9','9:16','21:9'], 'ratio previews retain numeric ratios without descriptive captions');
        const dimensions = await glyphs.evaluateAll(elements => elements.map(el => ({ ratio: el.dataset.aspectRatio, width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height })));
        assert.ok(dimensions.every(item => item.width > 0 && item.height > 0));
        assert.ok(dimensions.some(item => item.ratio === '16:9' && item.width > item.height));
        assert.ok(dimensions.some(item => item.ratio === '9:16' && item.width < item.height));
        await page.getByRole('button', { name: '图片 16:9', exact: true }).click();
      } else {
        await page.getByRole('combobox', { name: '图片画幅比例', exact: true }).click();
        await page.getByRole('option').first().waitFor();
        const ratio = page.getByRole('option', { name: '16:9', exact: true });
        await ratio.waitFor();
        await ratio.locator('[data-aspect-ratio]').waitFor();
        assert.equal(await ratio.locator('[data-aspect-ratio]').count(), 1);
        await ratio.click();
      }
      const beforeOpen = await page.evaluate(() => window.testState.writes.length);
      await custom.click();
      const width = page.getByRole('spinbutton', { name: '图片宽度', exact: true });
      await width.waitFor();
      assert.equal(await page.evaluate(() => window.testState.writes.length), beforeOpen);
      await width.fill('1001'); await width.press('Tab');
      assert.equal(await width.inputValue(), '1008');
      await custom.click(); await custom.click();
      assert.equal(await width.inputValue(), '1008');
      await custom.click();
      await output.click();
      const count = page.getByRole('spinbutton', { name: '生成数量', exact: true });
      await count.fill('4'); await count.press('Tab');
      await output.click(); await output.click();
      assert.equal(await count.inputValue(), '4');
      if (surface !== 'configured') {
        await page.getByRole('combobox', { name: '图片输出格式', exact: true }).click();
        await page.getByRole('option', { name: 'WEBP', exact: true }).click();
        await output.click(); await output.click();
        assert.match(await page.getByRole('combobox', { name: '图片输出格式', exact: true }).innerText(), /WEBP/);
      }
      await output.click();
      for (const viewportWidth of [320, 390, 768]) {
        await page.setViewportSize({ width: viewportWidth, height: 1000 });
        assert.ok(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${surface} fits ${viewportWidth}px`);
        if (screenshotDir && viewportWidth === 390) await page.locator('main').screenshot({ path: `${screenshotDir}/${surface}-parameters.png` });
      }
      await page.evaluate(() => document.documentElement.classList.remove('dark'));
      await page.setViewportSize({ width: 390, height: 1000 });
      if (screenshotDir && surface === 'studio') await page.locator('main').screenshot({ path: `${screenshotDir}/studio-parameters-light.png` });
      assert.deepEqual(errors, []);
      console.log(`PASS ${surface}: ascending quality, visible ratio examples, collapsed sections preserve values and fit mobile`);
    } finally { await context.unrouteAll({ behavior: 'ignoreErrors' }); await context.close(); }
  }
} finally { await browser.close(); }
