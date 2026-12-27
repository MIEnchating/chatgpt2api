import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';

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
// Load the same module instance as the panel, including Vite's HMR timestamp.
const definitionsURL=performance.getEntriesByType('resource').find(entry=>new URL(entry.name).pathname==='/src/lib/image-model-definitions.ts').name;
const {installImageModelDefinitions,imageAdapterDefaults}=await import(definitionsURL);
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
    const conversation = { id: 'parameter-history', revision: 1, title: '参数验证', composerMode: 'image', createdAt: stamp, updatedAt: stamp, turns: [{ id: 'turn', prompt, model: 'gpt-image-2.6-sunburst', mode: 'image', referenceImages: [{ name: 'source.webp', type: 'image/webp', dataUrl: '/presets/stellar-poster.webp', source: 'upload' }], count: 3, size: '1008x784', sizeSelection: { mode: 'custom', aspectRatio: '', resolution: 'auto', customWidth: '1008', customHeight: '784' }, quality: 'high', outputFormat: 'png', images: [{ id: 'result', status: 'success', url: `${baseURL}/presets/qinghua-museum-infographic.webp`, width: 720, height: 576, outputFormat: 'webp', generationDurationMs: 39000, taskUpdatedAt: stamp, qualityCheck: { size_matched: false, requested_size: '1008x784', actual_size: '720x576' } }], status: 'success', createdAt: stamp }] };
    const { contracts } = JSON.parse(await readFile(new URL('../../internal/protocol/video_model_contracts.json', import.meta.url), 'utf8'));
    const video = contracts.find(item => item.models.includes('seedance2.0-A'));
    await page.route(url => url.origin !== new URL(baseURL).origin, route => route.abort());
    const comparisons = [];
    const history = { items: [conversation], has_more: false, next_cursor: null, generation: '1' };
    await studioContext.route(url => url.origin === new URL(baseURL).origin, async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (!/^\/(api|auth)\//.test(pathname)) { const response = await route.fetch({ maxRetries: 2 }); return route.fulfill({ response }); }
      let json = { items: [], config: {}, preferences: {}, data: [] };
      if (pathname === '/auth/session') json = { credential_id: 'parameter-fixture', role: 'admin', subject_id: 'parameter-fixture', name: '参数验证', menus: [] };
      if (pathname === '/api/model-config') json = { config: { image_models: ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gemini-nano-banana-3'], text_models: ['gpt-6.1-sol', 'test-text-model', 'unavailable-text'], agent_reasoning_efforts: { 'gpt-6.1-sol': ['low', 'high'], 'test-text-model': ['medium', 'max'] }, video_models: ['seedance2.0-A'], video_model_contracts: [video], audio_models: [], image_model_definitions: {} } };
      if (pathname === '/api/prompt-sources') json = { sources: [{ id: 'fixture', label: '分镜图库', url: baseURL + '/api/test-covers', format: 'generic-json', enabled: true }] };
      if (pathname === '/api/test-covers') json = { items: [{ title: '空案例', prompt: '没有图片', tags: ['插画'] }, { title: '海报', prompt: '案例原文', tags: ['摄影'], coverUrl: baseURL + '/presets/stellar-poster.webp' },
        { title: '原图案例', prompt: '自带原图', coverUrl: baseURL + '/presets/stellar-poster.webp', referenceImageUrls: [baseURL + '/presets/qinghua-museum-infographic.webp?original'] },
        { title: '失效案例', prompt: '不可覆盖', coverUrl: baseURL + '/presets/stellar-poster.webp', referenceImageUrls: [baseURL + '/api/missing-reference'] },
        ...Array.from({ length: 75 }, (_, i) => ({ id: 'sample-' + i, title: '样本' + i, prompt: '案例' + i, coverUrl: baseURL + '/presets/stellar-poster.webp' }))] };
      if (pathname === '/api/missing-reference') return route.fulfill({ status: 404 });
      if (pathname === '/api/creation-tasks/video-image-reference-uploads') json = { url: baseURL + '/presets/stellar-poster.webp', content_type: 'image/webp', name: '海报.webp' };
      if (pathname === '/api/profile/image-conversations/window') json = { first_page: history, active_page: { ...history, items: [] } };
      if (pathname === '/api/profile/image-conversations') {
        json = history;
        if (route.request().method() === 'POST') {
          const [saved] = route.request().postDataJSON().items;
          const { id, revision } = saved;
          if (id === conversation.id) Object.assign(conversation, { revision, workbench: saved.workbench, composerMode: saved.composerMode });
          json = { id, revision, accepted: true, generation: '1' };
        }
      }
      if (pathname === '/api/profile/image-conversations/parameter-history') json = { item: conversation, generation: '1' };
      if (pathname === '/api/profile/image-generation-preferences') json = { preferences: { image_model: 'gpt-image-2.6-sunburst', default_text_relay_token_names: ['text-fixture'], default_image_relay_token_names: ['image-fixture'], default_text_reasoning_effort: 'low' } };
      if (pathname === '/api/profile/upstream-models') json = { data: [{ id: 'gpt-6.1-sol' }, { id: 'test-text-model' },
        ...['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare'].map(id => ({ id, pricing: { currency: 'USD', mode: 'per_request', rates: [{ label: 'base', unit: 'request', amount: 0.04 }] } }))] };
      if (pathname === '/api/creation-tasks/image-generations') {
        const body = route.request().postDataJSON();
        comparisons.push(body);
        const finished = Date.now() + 3500;
        json = { id: body.client_task_id, status: 'success', mode: 'generate', model: body.model, count: 1,
          created_at: new Date(finished - 3500).toISOString(), started_at: new Date(finished - 2800).toISOString(),
          completed_at: new Date(finished).toISOString(), updated_at: new Date(finished).toISOString(),
          data: [{ url: baseURL + '/presets/stellar-poster.webp', width: 1024, height: 1024 }] };
      }
      if (pathname === '/api/profile/image-conversation-assets') json = { items: [{ name: 'result.webp', type: 'image/webp', url: '/presets/qinghua-museum-infographic.webp' }] };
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
    const user = page.locator('[data-message-role=user]');
    const composer = page.locator('[data-creation-composer]');
    const textarea = composer.getByRole('textbox', { name: '图片提示词' });
    if (process.argv.includes('--model-changes-only')) {
      const notices = page.locator('[data-model-change=model]');
      const select = async model => {
        await composer.getByRole('button', { name: /^选择模型，当前/ }).click();
        await page.getByRole('option').filter({ has: page.getByText(model, { exact: true }) }).click();
        await composer.getByRole('button', { name: '选择模型，当前 ' + model }).waitFor();
        assert.equal(await notices.count(), 0);
      };
      const original = 'gpt-image-2.6-sunburst', chosen = 'gpt-image-2.6-flare';
      await select(chosen);
      await select(original);
      await select(chosen);
      assert.equal(conversation.workbench?.modelChanges?.length ?? 0, 0);
      assert.equal(comparisons.length, 0);
      const gate = Promise.withResolvers();
      await page.route('**/api/creation-tasks/image-generations', async route => {
        await gate.promise;
        await route.fallback();
      });
      const dispatch = page.waitForRequest('**/api/creation-tasks/image-generations');
      await textarea.fill('设计一张新海报');
      await textarea.press('Enter');
      assert.equal((await dispatch).postDataJSON().model, chosen);
      await notices.waitFor({ timeout: 5000 });
      assert.deepEqual(await notices.allTextContents(), [`图片模型已从 ${original} 切换为 ${chosen}`]);
      assert.ok((await notices.boundingBox()).y < (await user.last().boundingBox()).y);
      if (screenshotDir) await page.screenshot({ path: screenshotDir + '/studio-model-sent.png' });
      gate.resolve();
      await page.locator('[data-image-result-card]').nth(1).waitFor();
      assert.equal(await notices.count(), 1);
      await page.reload({ waitUntil: "domcontentloaded" });
      await notices.waitFor({ timeout: 5000 });
      assert.equal(await notices.count(), 1);
      assert.deepEqual(errors, []);
      console.log('PASS studio model switch only on dispatch, once across results and reload');
      await browser.close();
      process.exit(0);
    }
    const reuse = user.getByRole('button', { name: '复用提示词' });
    const result = page.locator('[data-image-result-card] [data-slot=attachment-trigger]');
    assert.doesNotMatch(await user.innerText(), /第 1 轮|图生图|文生图|12\/04/);
    assert.equal(await user.getByRole('button', { name: /编辑生成设置|重新生成/ }).count(), 0);
    await reuse.click();
    assert.equal(await textarea.inputValue(), prompt);
    assert.equal(await textarea.evaluate(el => document.activeElement === el), true);
    await composer.getByRole('button', { name: '移除参考图 source.webp' }).waitFor();
    const header = page.locator('header[aria-label="当前会话"]');
    const generation = header.getByRole('tablist', { name: '生成方式' });
    const switchWithSlide = async (list, tab) => {
      await list.evaluate(el => {
        el.dataset.slid = "false";
        el.addEventListener("transitionend", function onSlide(event) {
          if (!["transform", "translate"].includes(event.propertyName)) return;
          const selected = el.querySelector('[aria-selected="true"]').getBoundingClientRect();
          const indicator = event.target.getBoundingClientRect();
          el.dataset.slid = String(Math.abs(selected.left - indicator.left) < 1 && Math.abs(selected.width - indicator.width) < 1);
          el.removeEventListener("transitionend", onSlide);
        });
      });
      await tab.click();
      await list.and(page.locator('[data-slid="true"]')).waitFor({ timeout: 2500 });
    };
    const direct = generation.getByRole('tab', { name: '直接生成' });
    const smart = generation.getByRole('tab', { name: '智能生成' });
    assert.equal(await direct.getAttribute('aria-selected'), 'true');
    const toolbar = composer.locator('[data-agent-composer-toolbar]');
    const agentPicker = toolbar.getByRole('button', { name: /^模型与思考强度/ });
    assert.equal(await agentPicker.count(), 0);
    await switchWithSlide(generation, smart);
    assert.equal(await smart.getAttribute('aria-selected'), 'true');
    assert.equal(await header.getByRole('button', { name: /^模型与思考强度/ }).count(), 0);
    assert.equal(await composer.getByRole('switch', { name: '智能生成' }).count(), 0);
    assert.equal(await composer.getByRole('button', { name: /智能生成|选择文本 Key/ }).count(), 0);
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await textarea.inputValue(), prompt);
    await composer.getByRole('button', { name: '移除参考图 source.webp' }).waitFor();
    const settings = page.getByRole('dialog', { name: '模型与思考强度设置' });
    const chooseAgentModel = async model => {
      await settings.getByRole('button', { name: '智能生成文本模型' }).click();
      const models = page.getByRole('dialog', { name: '智能生成文本模型' });
      await models.getByRole('option', { name: model }).waitFor();
      assert.equal(await models.getByText('unavailable-text').count(), 0);
      await models.getByRole('option', { name: model }).click();
      await settings.waitFor({ state: 'hidden' });
    };
    await toolbar.getByRole('button', { name: '模型与思考强度：gpt-6.1-sol，低' }).click();
    await settings.getByRole('button', { name: '高', exact: true }).click();
    const changes = page.locator('[data-creation-results] [data-model-change]');
    await changes.getByText('推理强度已从 低 调整为 高', { exact: true }).waitFor({ timeout: 3000 });
    await chooseAgentModel('test-text-model');
    assert.equal(await page.locator('[data-model-change=model]').count(), 0);
    await toolbar.getByRole('button', { name: '模型与思考强度：test-text-model，中' }).click();
    assert.equal(await settings.getByRole('button', { name: '自动', exact: true }).count(), 0);
    assert.equal(await settings.getByRole('button', { name: '高', exact: true }).count(), 0);
    await settings.getByRole('button', { name: '中', exact: true, pressed: true }).waitFor();
    await settings.getByRole('button', { name: '最高', exact: true }).click();
    await chooseAgentModel('gpt-6.1-sol');
    await toolbar.getByRole('button', { name: '模型与思考强度：gpt-6.1-sol，高' }).waitFor();
    if (screenshotDir) await page.screenshot({ path: screenshotDir + '/studio-smart-footer.png' });
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await header.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await composer.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await toolbar.evaluate(el => el.scrollWidth <= el.clientWidth));
    await toolbar.locator('[data-agent-send]').waitFor();
    if (screenshotDir) await page.screenshot({ path: screenshotDir + '/studio-smart-mobile.png' });
    await agentPicker.click();
    await settings.getByRole('button', { name: '高', exact: true, pressed: true }).waitFor();
    if (screenshotDir) await page.screenshot({ path: screenshotDir + '/studio-smart-settings.png' });
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'hidden' });
    await smart.press('ArrowLeft');
    await generation.getByRole('tab', { name: '直接生成', selected: true }).waitFor();
    assert.equal(await direct.getAttribute('aria-selected'), 'true');
    assert.equal(await agentPicker.count(), 0);
    await page.setViewportSize({ width: 1280, height: 960 });
    await smart.click();
    await toolbar.getByRole('button', { name: '模型与思考强度：gpt-6.1-sol，高' }).waitFor();
    const picker = composer.getByRole('button', { name: /^选择模型，当前/ });
    const multi = page.getByRole('switch', { name: '多模型对比' });
    const confirmModels = page.getByRole('button', { name: '确定', exact: true });
    await picker.click();
    await multi.click();
    await page.getByRole('option', { name: /gpt-image-2.6-flare/ }).click();
    await confirmModels.click();
    await composer.getByText('2 个图片模型').waitFor();
    await composer.getByText('2 个模型 × 3 张，共 6 张').waitFor();
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await composer.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.setViewportSize({ width: 1280, height: 960 });
    await page.getByRole('button', { name: '新建对话', exact: true }).click();
    assert.equal(await composer.getByText('2 个图片模型').count(), 0);
    await smart.click();
    await toolbar.getByRole('button', { name: '模型与思考强度：gpt-6.1-sol，低' }).waitFor();
    assert.equal(await changes.count(), 0);
    await page.locator('[data-conversation-id="parameter-history"] [data-item-action]').click();
    await toolbar.getByRole('button', { name: '模型与思考强度：gpt-6.1-sol，高' }).waitFor();
    assert.equal(await smart.getAttribute('aria-selected'), 'true');
    await composer.getByText('2 个图片模型').waitFor();
    await picker.click();
    await page.getByRole('option', { name: /gemini-nano-banana-3/ }).click();
    await confirmModels.click();
    await header.getByText('含原生多轮模型 · 直接生成').waitFor();
    assert.equal(await agentPicker.count(), 0);
    await picker.click();
    await multi.click();
    await page.getByRole('option', { name: /gpt-image-2.6-sunburst/ }).click();
    await direct.click();
    console.log('PASS comparison estimates, session selection and native model isolation');
    await reuse.click();
    assert.equal(await changes.count(), 2);
    assert.equal(await page.locator('[data-model-change=model]').count(), 0);
    console.log('PASS generation tabs preserve drafts, scope reasoning to a conversation and inherit preferences in new drafts');
    assert.equal(writes.includes('/api/profile/image-conversation-assets'), false);
    await textarea.fill('保留当前输入');
    await result.dragTo(textarea);
    await composer.getByRole('button', { name: '移除参考图 result.webp' }).waitFor();
    assert.equal(await textarea.inputValue(), '保留当前输入');
    assert.equal(await composer.getByRole('button', { name: /移除参考图/ }).count(), 2);
    assert.equal(writes.filter(path => path === '/api/profile/image-conversation-assets').length, 1);
    assert.equal(await page.locator('[data-image-result-card]').getAttribute('data-selected'), 'false');
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/studio-prompt-reuse.png` });
    await reuse.click();
    assert.equal(await composer.getByRole('button', { name: /移除参考图/ }).count(), 1);
    const market = page.getByRole('dialog');
    const marketViewport = market.locator('[data-slot="scroll-area-viewport"]').filter({ has: page.locator('[data-prompt-library-grid]') });
    const openMarket = composer.getByRole('button', { name: '打开素材库', exact: true });
    const closeLibrary = async () => {
      await page.keyboard.press('Escape');
      await market.waitFor({ state: 'hidden' });
    };
    await openMarket.click();
    await marketViewport.waitFor();
    await market.getByText('当前对话 · 参数验证', { exact: true }).waitFor();
    const tags = market.getByRole('group', { name: '标签（可多选）' });
    const tag = name => tags.getByRole('button', { name, exact: true });
    await tag('插画').click();
    await tag('摄影').press('Space');
    assert.equal(await tags.getByRole('button', { pressed: true }).count(), 2);
    assert.equal(await market.locator('[data-prompt-key]').count(), 2);
    await tags.getByRole('button', { name: /展开/ }).click();
    assert.ok(await tags.getByText('已选 2').isVisible());
    await tag('插画').click();
    assert.equal(await tag('摄影').getAttribute('aria-pressed'), 'true');
    assert.equal(await market.locator('[data-prompt-key]').count(), 1);
    await tag('全部').click();
    assert.equal(await tag('全部').getAttribute('aria-pressed'), 'true');
    assert.equal(await tags.getByRole('button', { pressed: true }).count(), 1);
    await tags.getByRole('button', { name: /收起/ }).click();
    const textOnly = market.locator('[data-prompt-key]').filter({ hasText: '空案例' });
    await textOnly.getByRole('button', { name: '只用提示词' }).waitFor();
    assert.equal(await textOnly.getByRole('button', { name: '使用', exact: true }).count(), 0);
    await page.waitForFunction(() => document.querySelector('[data-prompt-library-grid]')?.children.length >= 3);
    const firstVisible = el => [...el.querySelectorAll('[data-prompt-key]')].find(card => card.getBoundingClientRect().bottom > el.getBoundingClientRect().top)?.dataset.promptKey;
    await marketViewport.evaluate(el => { el.scrollTop = 1250; });
    const anchor = await marketViewport.evaluate(firstVisible);
    await closeLibrary();
    await page.setViewportSize({ width: 960, height: 900 });
    await openMarket.click();
    await page.waitForFunction(key => {
      const grid = document.querySelector('[data-prompt-library-grid]');
      const card = grid?.querySelector('[data-prompt-key="' + key + '"]');
      if (!card || grid.children.length !== 3) return false;
      const view = grid.closest('[data-slot="scroll-area-viewport"]').getBoundingClientRect();
      return card.getBoundingClientRect().bottom > view.top && card.getBoundingClientRect().top < view.bottom && grid.closest('[data-slot="scroll-area-viewport"]').scrollTop > 0;
    }, anchor);
    if (screenshotDir) await market.screenshot({ path: screenshotDir + '/restored-library.png' });
    await page.setViewportSize({ width: 1280, height: 960 });
    await market.getByPlaceholder('搜索提示词').fill('海报');
    const useMaterial = market.getByRole('button', { name: '使用', exact: true });
    await useMaterial.waitFor();
    assert.equal(await marketViewport.evaluate(el => el.scrollTop), 0);
    await useMaterial.click();
    await page.getByRole('menu').getByText('使用预览图作为参考图').waitFor();
    if (screenshotDir) await page.screenshot({ path: screenshotDir + '/studio-library-actions.png' });
    await page.getByRole('menuitem', { name: '只用参考图' }).click();
    await composer.getByRole('button', { name: '移除参考图 result.webp' }).waitFor();
    assert.equal(await textarea.inputValue(), prompt);
    assert.equal(await composer.getByRole('button', { name: /移除参考图/ }).count(), 2);
    assert.equal(writes.filter(path => path === '/api/profile/image-conversation-assets').length, 2);
    if (screenshotDir) await composer.screenshot({ path: screenshotDir + '/image-reference.png' });
    await composer.getByRole('button', { name: '移除参考图 result.webp' }).click();
    await openMarket.click();
    await useMaterial.click();
    await page.getByRole('menuitem', { name: '只用提示词' }).click();
    assert.equal(await textarea.inputValue(), '案例原文');
    await composer.getByRole('button', { name: '移除参考图 source.webp' }).waitFor();
    await textarea.fill('我的草稿');
    await openMarket.click();
    await market.getByPlaceholder('搜索提示词').fill('失效案例');
    await useMaterial.click();
    await page.getByRole('menuitem', { name: '提示词和参考图' }).click();
    await page.getByText('读取图片失败 (404)').waitFor();
    await market.getByRole('button', { name: '关闭', exact: true }).click();
    await market.waitFor({ state: 'hidden' });
    assert.equal(await textarea.inputValue(), '我的草稿');
    assert.equal(await composer.getByRole('button', { name: /移除参考图/ }).count(), 1);
    await openMarket.click();
    await market.getByPlaceholder('搜索提示词').fill('海报');
    await market.getByRole('button', { name: '查看提示词：海报' }).click();
    await page.getByRole('dialog', { name: '海报' }).getByRole('button', { name: '使用', exact: true }).click();
    await page.getByRole('menuitem', { name: '提示词和参考图' }).click();
    await composer.getByRole('button', { name: '移除参考图 result.webp' }).waitFor();
    assert.equal(await textarea.inputValue(), '案例原文');
    assert.equal(await composer.getByRole('button', { name: /移除参考图/ }).count(), 2);
    await composer.getByRole('button', { name: '移除参考图 result.webp' }).click();
    console.log('PASS studio material selection preserves unselected content, settings and scroll position');
    const card = page.locator('[data-image-result-card]');
    const resultHeader = await page.locator('[data-result-header]').innerText();
    assert.match(resultHeader, /尺寸不一致/);
    assert.doesNotMatch(resultHeader, /已生成|720 × 576|耗时/);
    assert.match(await card.innerText(), /720 × 576[\s\S]*耗时 00:39/);
    await card.getByRole('button', { name: '查看生成详情' }).click();
    const details = page.getByRole('dialog', { name: '生成详情' });
    await details.getByText('尺寸不一致', { exact: true }).waitFor();
    assert.equal(await details.getByRole('button', { name: /编辑|重新生成/ }).count(), 0);
    for (const label of ['720 × 576', 'WEBP', '00:39', '完成时间', 'gpt-image-2.6-sunburst', '1008 × 784']) {
      assert.ok((await details.innerText()).includes(label), label);
    }
    if (screenshotDir) await details.screenshot({ path: `${screenshotDir}/studio-generation-details.png` });
    await page.keyboard.press('Escape');
    await details.waitFor({ state: 'hidden' });
    const publish = card.getByRole('button', { name: '公开图片', exact: true });
    const sharing = page.getByRole('dialog', { name: '公开图片' });
    const sharePrompt = sharing.getByRole('checkbox', { name: '公开提示词和生成参数' });
    const shareReferences = sharing.getByRole('checkbox', { name: '公开原始参考图' });
    await publish.click();
    assert.equal(await sharePrompt.isChecked(), false);
    assert.equal(await shareReferences.isDisabled(), true);
    await sharing.getByText(/请先勾选/).waitFor();
    await sharing.getByText('公开提示词和生成参数', { exact: true }).click();
    assert.equal(await shareReferences.isEnabled(), true);
    await shareReferences.press('Space');
    assert.equal(await shareReferences.isChecked(), true);
    await sharePrompt.click();
    assert.equal(await shareReferences.isChecked(), false);
    assert.equal(await shareReferences.isDisabled(), true);
    await sharePrompt.click();
    await sharing.getByRole('button', { name: '取消' }).click();
    await sharing.waitFor({ state: 'hidden' });
    await publish.click();
    assert.equal(await sharePrompt.isChecked(), false);
    await page.keyboard.press('Escape');
    await sharing.waitFor({ state: 'hidden' });
    assert.equal(writes.includes('/api/images/visibility'), false);
    await page.getByRole('button', { name: '打开图像设置', exact: true }).click();
    const parameters = page.locator('[data-slot=popover-content]').filter({ has: page.getByText('图片参数', { exact: true }) });
    await parameters.getByRole('spinbutton', { name: '图片宽度', exact: true }).waitFor();
    const resolution = parameters.getByRole('radiogroup', { name: '图片分辨率' });
    assert.deepEqual(await resolution.getByRole('radio').allTextContents(), ['自动', '1080P', '2K', '4K']);
    await parameters.getByRole('button', { name: '图片 16:9', exact: true }).click();
    await resolution.getByRole('radio', { name: '2K' }).click();
    assert.equal(await parameters.getByRole('spinbutton', { name: '图片宽度' }).inputValue(), '2048');
    assert.equal(await parameters.getByRole('spinbutton', { name: '图片高度' }).inputValue(), '1152');
    assert.equal(await parameters.getByRole('button', { name: '输出设置', exact: true }).getAttribute('aria-expanded'), 'false');
    assert.deepEqual(await parameters.getByRole('radiogroup', { name: '图片质量', exact: true }).getByRole('radio').allTextContents(), ['自动','低','中','高','超高','最高']);
    assert.equal(await parameters.locator('[data-aspect-ratio]').count(), 8);
    if (screenshotDir) await parameters.screenshot({ path: `${screenshotDir}/studio-parameters-popover.png` });
    await page.keyboard.press('Escape');
    const modes = page.getByRole('tablist', { name: '创作类型' });
    const imageMode = modes.getByRole('tab', { name: '图片' });
    const videoMode = modes.getByRole('tab', { name: '视频' });
    const draft = await textarea.inputValue();
    const promptElement = await textarea.elementHandle();
    await smart.click();
    await switchWithSlide(modes, videoMode);
    assert.equal(await generation.count(), 0);
    assert.equal(await agentPicker.count(), 0);
    const videoPrompt = composer.getByRole('textbox', { name: '视频提示词' });
    await videoPrompt.waitFor();
    assert.equal(await videoPrompt.evaluate((el, previous) => el === previous, promptElement), true);
    assert.equal(await videoPrompt.inputValue(), draft);
    assert.equal(await videoMode.getAttribute('aria-selected'), 'true');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await videoMode.press('ArrowLeft');
    await textarea.waitFor();
    assert.equal(await smart.getAttribute('aria-selected'), 'true');
    await toolbar.getByRole('button', { name: '模型与思考强度：gpt-6.1-sol，高' }).waitFor();
    assert.equal(await textarea.inputValue(), draft);
    assert.equal(await composer.locator('[data-studio-composer]').evaluate(el => el.getAnimations({ subtree: true }).some(animation => animation.effect.getTiming().duration > 1)), false);
    assert.equal(await imageMode.getAttribute('aria-selected'), 'true');
    assert.equal(await imageMode.evaluate(el => document.activeElement === el), true);
    assert.equal(await modes.evaluate(el => el.getAnimations({ subtree: true }).some(animation => animation.effect.getTiming().duration > 1)), false);
    await direct.click();
    assert.equal(await generation.evaluate(el => el.getAnimations({ subtree: true }).some(animation => animation.effect.getTiming().duration > 1)), false);
    assert.deepEqual(errors, []);
    assert.equal(writes.some(path => path.startsWith('/api/creation-tasks')), false);
    await composer.getByRole('button', { name: /移除参考图/ }).click();
    await videoMode.click();
    await videoPrompt.fill('保持构图，镜头慢慢推进');
    const materials = async () => {
      await composer.getByRole('button', { name: '打开视频设置' }).click();
      const tab = page.getByRole('radiogroup', { name: '视频设置分区' }).getByRole('radio', { name: /^参考资产/ });
      const popover = page.locator('[data-slot=popover-content]').filter({ has: tab });
      if (await tab.getAttribute('aria-checked') !== 'true') {
        const timeline = popover.getByRole('slider', { name: '视频时长' });
        await timeline.press('ArrowRight');
        assert.equal(await timeline.getAttribute('aria-valuetext'), '5 秒');
        await popover.getByRole('button', { name: '视频自动尺寸' }).click();
        const portrait = popover.getByRole('button', { name: /竖屏 · 9:16/ });
        await portrait.click();
        assert.equal(await portrait.getAttribute('aria-pressed'), 'true');
        if (screenshotDir) await popover.screenshot({ path: `${screenshotDir}/video-parameters.png` });
        await tab.click();
        await popover.getByRole('button', { name: '上传首帧' }).waitFor();
        if (screenshotDir) await popover.screenshot({ path: `${screenshotDir}/video-materials.png` });
        await popover.getByRole('button', { name: '添加链接' }).click();
        await popover.getByRole('textbox', { name: '参考视频公网 URL' }).waitFor();
        await popover.getByRole('button', { name: '收起链接' }).click();
      }
    };
    const library = page.getByRole('dialog');
    const positions = [];
    for (const [index, target] of ['首帧', '尾帧', '参考图'].entries()) {
      await materials();
      await page.getByRole('button', { name: '从素材库选择' + target }).click();
      if (!index) await library.getByPlaceholder('搜索提示词').fill('');
      await page.waitForFunction(() => document.querySelectorAll('[data-prompt-key]').length >= 30);
      assert.equal(await marketViewport.evaluate(el => el.scrollTop), 0);
      await page.waitForFunction(() => [...document.querySelectorAll('[data-prompt-key] img')].slice(0, 5).every(img => img.naturalWidth));
      await marketViewport.evaluate((el, index) => { el.scrollTop = 900 + index * 1250; }, index);
      positions.push(await marketViewport.evaluate(firstVisible));
      await closeLibrary();
    }
    assert.equal(new Set(positions).size, 3);
    for (const [index, target] of ['首帧', '尾帧', '参考图'].entries()) {
      await materials();
      await page.getByRole('button', { name: '从素材库选择' + target }).click();
      await marketViewport.waitFor();
      await page.waitForFunction(key => {
        const card = document.querySelector('[data-prompt-key="' + key + '"]');
        const viewport = card?.closest('[data-slot="scroll-area-viewport"]');
        if (!viewport || !viewport.scrollTop) return false;
        const view = viewport.getBoundingClientRect();
        return card.getBoundingClientRect().bottom > view.top && card.getBoundingClientRect().top < view.bottom;
      }, positions[index], { timeout: 5000 }).catch(async error => {
        console.error(target, positions, await marketViewport.evaluate(firstVisible), await marketViewport.evaluate(el => el.scrollTop));
        throw error;
      });
      if (index === 2) await library.getByPlaceholder('搜索提示词').fill('海报');
      await closeLibrary();
    }
    console.log('PASS separate first-frame, last-frame and reference library positions');
    for (const target of ['首帧', '尾帧', '参考图']) {
      await materials();
      await page.getByRole('button', { name: '从素材库选择' + target }).click();
      const apply = library.getByRole('button', { name: '用作' + target });
      await apply.waitFor();
      assert.equal(await apply.count(), 1);
      await apply.click();
      await library.waitFor({ state: 'hidden' });
      await composer.getByRole('button', { name: new RegExp('移除' + target) }).first().waitFor();
      assert.equal(await videoPrompt.inputValue(), '保持构图，镜头慢慢推进');
      if (target === '尾帧') {
        await materials();
        await library.getByRole('button', { name: '移除首帧' }).click();
        await library.getByRole('button', { name: '移除尾帧' }).click();
        await page.keyboard.press('Escape');
      }
    }
    assert.equal(writes.filter(path => path.endsWith('/video-image-reference-uploads')).length, 3);
    assert.deepEqual(errors, []);
    console.log('PASS studio video cover selection keeps the prompt and uploads only the chosen images');
    console.log('PASS studio result metadata, read-only details, sharing options, prompt reuse, drag, image settings and mode switching');

    const clip = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x180:d=2:r=10',
      '-an', '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1']);
    await page.route('**/videos/*.mp4', route => route.fulfill({ contentType: 'video/mp4', body: clip }));
    await page.route('**/api/creation-tasks/video-reference-uploads', route => {
      writes.push('/api/creation-tasks/video-reference-uploads');
      return route.fulfill({ json: { url: '/videos/uploaded.mp4' } });
    });
    conversation.composerMode = 'video';
    conversation.turns = [{
      id: 'video-turn', mode: 'video', model: 'seedance2.0-A', status: 'success', prompt, createdAt: stamp,
      size: '16:9', count: 2, videoResolution: '720p', videoSeconds: 4, videoGenerateAudio: false,
      referenceImages: [], videoReferenceImageURLs: ['/presets/stellar-poster.webp'],
      videoReferenceVideoURLs: ['/videos/input.mp4'], videoReferenceAudioURLs: ['/audio/input.wav'],
      images: [39000, 80000].map((generationDurationMs, index) => ({
        id: 'clip-' + index, mediaType: 'video', videoUrl: '/videos/clip-' + index + '.mp4',
        resolution: '720p', status: 'success', bytes: clip.length, generationDurationMs, taskUpdatedAt: stamp,
      })),
    }];
    await page.setViewportSize({ width: 1360, height: 980 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const clips = page.locator('[data-video-result-card]');
    await clips.last().getByText('320 × 180').waitFor();
    assert.doesNotMatch(await page.locator('[data-result-header]').innerText(), /已生成/);
    assert.match(await clips.first().innerText(), /耗时 00:39/);
    await clips.last().getByRole('button', { name: '查看生成详情' }).click();
    await details.getByText('01:20').waitFor();
    assert.match(await details.innerText(), /MP4 · .* KB/);
    assert.doesNotMatch(await details.innerText(), /检测|编辑|重新生成/);
    await page.keyboard.press('Escape');
    await clips.last().getByRole('checkbox').click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /下载已选/ }).click();
    assert.match((await download).suggestedFilename(), /-02\.mp4$/);
    assert.equal(await generation.count(), 0);
    assert.equal(await agentPicker.count(), 0);
    await reuse.click();
    for (const name of ['移除参考图 1', '移除参考视频 1', '移除参考音频 1']) {
      await composer.getByRole('button', { name, exact: true }).waitFor();
    }
    assert.equal(await videoPrompt.inputValue(), prompt);
    await videoPrompt.fill('保留当前视频提示词');
    await clips.first().locator('[data-app-video-player]').dragTo(videoPrompt);
    await composer.getByRole('button', { name: '移除参考视频 2' }).waitFor();
    assert.equal(await videoPrompt.inputValue(), '保留当前视频提示词');
    assert.equal(writes.filter(path => path.endsWith('/video-reference-uploads')).length, 1);
    assert.deepEqual(errors, []);
    console.log('PASS studio video metadata, selected download, prompt reuse and dragging a clip into the draft');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/profile/image-conversations/window', async route => {
      await new Promise(resolve => setTimeout(resolve, 400));
      await route.fallback();
    });
    await page.goto(baseURL + '/prompt-library', { waitUntil: 'domcontentloaded' });
    await page.getByPlaceholder('搜索提示词').fill('原图案例');
    await page.waitForFunction(() => document.querySelector('[data-prompt-key] img')?.naturalWidth > 0);
    await page.getByRole('button', { name: '使用', exact: true }).click();
    const menu = page.getByRole('menu');
    await menu.getByText('新建图片对话').waitFor();
    await menu.getByText('案例自带 1 张参考图').waitFor();
    if (screenshotDir) await page.screenshot({ path: screenshotDir + '/library-mobile-actions.png' });
    const original = page.waitForRequest(request => request.url().endsWith('webp?original'));
    const writesBefore = writes.length;
    await page.getByRole('menuitem', { name: '提示词和参考图' }).click();
    await original;
    await composer.getByRole('button', { name: '移除参考图 result.webp' }).waitFor();
    await page.locator('[data-studio-suggestions]').waitFor();
    assert.equal(await textarea.inputValue(), '自带原图');
    assert.equal(await user.count(), 0);
    assert.equal(writes.slice(writesBefore).some(path => path === '/api/profile/image-conversations' || path.startsWith('/api/creation-tasks')), false);
    assert.deepEqual(errors, []);
    console.log('PASS library selection starts a new image draft despite an active video conversation');
    await composer.getByRole('button', { name: '移除参考图 result.webp' }).click();
    await direct.click();
    await picker.click();
    await multi.click();
    await page.getByRole('option', { name: /gpt-image-2.6-flare/ }).click();
    await confirmModels.click();
    await composer.getByText(/预计图片费用 .*0.08/).waitFor({ timeout: 5000 });
    await textarea.fill('对比海报');
    await textarea.press('Enter');
    await page.locator('[data-image-result-card]').nth(1).waitFor({ timeout: 10000 });
    assert.deepEqual(comparisons.map(body => body.model).sort(), ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']);
    assert.ok(comparisons.every(body => body.prompt === '对比海报'));
    const cards = page.locator('[data-image-result-card]');
    assert.match(await cards.first().innerText(), /gpt-image-2.6-sunburst/);
    assert.match(await cards.nth(1).innerText(), /gpt-image-2.6-flare/);
    await page.getByText(/本轮总耗时/).waitFor();
    await page.getByRole('button', { name: '生成过程' }).click();
    await page.getByText(/生成与保存/).first().waitFor();
    await cards.nth(1).getByRole('button', { name: '用此模型再生成一张' }).click();
    await cards.nth(2).waitFor({ timeout: 10000 });
    assert.equal(comparisons.length, 3);
    assert.equal(comparisons[2].model, 'gpt-image-2.6-flare');
    assert.deepEqual(errors, []);
    console.log('PASS direct comparison, per-request estimate, stage timings and single-model retry');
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
    await context.route('**/api/model-config', route => route.fulfill({ json: { config: { image_models: ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gemini-nano-banana-3'], text_models: [], video_models: [], audio_models: [] } } }));
    try {
      await page.goto(`${baseURL}/__image-parameters?surface=${surface}`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => document.documentElement.classList.add('dark'));
      const width = page.getByRole('spinbutton', { name: '图片宽度', exact: true });
      const output = page.getByRole('button', { name: '输出设置', exact: true });
      await width.waitFor(); await output.waitFor();
      const quality = page.locator('[aria-label="图片质量"]');
      assert.deepEqual(await quality.locator('button').allTextContents(), surface === 'configured' ? ['自动','低','高','最高'] : ['自动','低','中','高','超高','最高']);
      assert.equal(await output.getAttribute('aria-expanded'), 'false');
      assert.equal(await width.isVisible(), true);
      assert.equal(await page.getByRole('spinbutton', { name: '生成数量', exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => window.testState.writes.length), 0);
      if (surface === 'workflow-readonly') {
        await output.click();
        assert.equal(await page.getByRole('spinbutton', { name: '图片宽度', exact: true }).isDisabled(), true);
        assert.equal(await page.getByRole('spinbutton', { name: '生成数量', exact: true }).isDisabled(), true);
        assert.equal(await page.evaluate(() => window.testState.writes.length), 0);
        console.log('PASS read-only workflow: collapsed values remain inspectable without enabling edits');
        continue;
      }
      if (surface !== 'configured') {
        const glyphs = page.locator('[data-aspect-ratio]');
        assert.equal(await glyphs.count(), 8);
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
      const resolution = page.getByRole('radiogroup', { name: '图片分辨率' });
      await resolution.getByRole('radio', { name: '4K' }).click();
      assert.equal(await width.inputValue(), '3840');
      await resolution.getByRole('radio', { name: '自动' }).click();
      assert.equal(await width.inputValue(), '1920');
      const beforeFocus = await page.evaluate(() => window.testState.writes.length);
      await width.focus(); await width.press('Tab');
      assert.equal(await page.evaluate(() => window.testState.writes.length), beforeFocus);
      await width.fill('1001'); await width.press('Tab');
      assert.equal(await width.inputValue(), '1008');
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
      console.log(`PASS ${surface}: ascending quality, visible ratio examples, resolution and custom dimensions preserve values and fit mobile`);
    } finally { await context.unrouteAll({ behavior: 'ignoreErrors' }); await context.close(); }
  }
} finally { await browser.close(); }
