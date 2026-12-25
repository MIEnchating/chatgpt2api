import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function load(path, dependencies, globals = {}) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function('exports', 'require', ...Object.keys(globals), code)(exports, name => { assert.ok(name in dependencies, name); return dependencies[name]; }, ...Object.values(globals));
  return exports;
}
const autoTitle = text => text.trim() || '新对话';
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; return { promise: new Promise(done => { resolve = done; }), resolve }; }

test('title generation uses a separate text task and accepts only a concise title', async () => {
  for (const text of ['蓝调灯塔品牌短片', '“蓝调灯塔”', '', '标题\n解释', '很'.repeat(49)]) {
    const calls = [];
    const { generateCanvasAgentTitle } = load('../src/app/canvas/agent/canvas-agent-title.ts', {
      '@/lib/api': { createChatGenerationTask: async input => { calls.push(input); return { id: 'title', status: 'queued' }; }, cancelCreationTask: () => assert.fail('Completed task was cancelled') },
      '@/lib/creation-task-events': { waitForCreationTask: async () => ({ status: 'success', data: [{ text_response: text }] }) },
      './canvas-agent-sessions': { canvasAgentAutoTitle: autoTitle },
    });
    const title = await generateCanvasAgentTitle({ prompt: '制作品牌短片', model: 'text-model', relayTokenName: 'key', taskID: 'title', signal: new AbortController().signal, isAccountCurrent: () => true });
    assert.equal(title, text === '蓝调灯塔品牌短片' ? text : text === '“蓝调灯塔”' ? '蓝调灯塔' : undefined);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].messages.length, 2);
    assert.equal(calls[0].messages[1].content, '制作品牌短片');
    assert.equal(calls[0].tools, undefined);
    assert.equal(calls[0].relayTokenName, 'key');
  }
});

test('failed or cancelled title generation is silent and cancels only unfinished tasks for the same account', async () => {
  for (const current of [true, false]) {
    let cancelled = 0;
    const gate = deferred(), controller = new AbortController();
    const { generateCanvasAgentTitle } = load('../src/app/canvas/agent/canvas-agent-title.ts', {
      '@/lib/api': { createChatGenerationTask: async () => ({ id: 'title', status: 'running' }), cancelCreationTask: async () => { cancelled++; } },
      '@/lib/creation-task-events': { waitForCreationTask: (_id, { signal }) => new Promise((resolve, reject) => { gate.promise.then(resolve); signal.addEventListener('abort', () => reject(signal.reason), { once: true }); }) },
      './canvas-agent-sessions': { canvasAgentAutoTitle: autoTitle },
    });
    let activeAccount = true;
    const pending = generateCanvasAgentTitle({ prompt: 'hello', model: 'model', relayTokenName: 'key', taskID: 'title', signal: controller.signal, isAccountCurrent: () => activeAccount });
    await tick(); activeAccount = current; controller.abort(); gate.resolve({ status: 'success', data: [{ text_response: 'Late title' }] });
    assert.equal(await pending, undefined);
    assert.equal(cancelled, current ? 1 : 0);
  }
});

function coordinator() {
  const refs = [], effects = [];
  let index = 0, accountKey = 'account';
  const requests = [], titles = [], sessions = new Map([['s', { id: 's', title: '首条请求', messages: [{ id: 'first', role: 'user', text: '首条请求' }] }]]);
  const { useCanvasAgentTitle } = load('../src/app/canvas/use-canvas-agent-title.ts', {
    react: { useRef: value => { const i = index++; return refs[i] ||= { current: value }; }, useEffect: fn => effects.push(fn) },
    '@/lib/session': { getCachedAuthSession: () => ({ key: accountKey }) },
    '@/lib/use-stable-callback': { useStableCallback: fn => fn },
    './agent/canvas-agent-title': { generateCanvasAgentTitle: input => { const gate = deferred(); requests.push({ ...input, gate }); return gate.promise; } },
    './agent/canvas-agent-sessions': { canvasAgentAutoTitle: autoTitle },
  });
  const render = useCanvasAgentTitle;
  const start = render({ accountKey, canvasID: 'canvas', getSession: id => sessions.get(id), onTitle: (id, title) => titles.push({ id, title }) });
  const cleanups = effects.map(effect => effect());
  return { start: (...args) => start('s', 'first', '首条请求', 'model', 'key', ...args), requests, titles, sessions, setAccount: key => { accountKey = key; }, dispose: () => cleanups.forEach(cleanup => cleanup?.()) };
}

test('independent title requests deduplicate and reject stale, renamed, deleted or edited sessions', async () => {
  for (const change of ['none','rename','delete','edit','account','unmount','failure']) {
    const c = coordinator(); c.start(); c.start();
    assert.equal(c.requests.length, 1);
    if (change === 'rename') c.sessions.get('s').title = '用户标题';
    if (change === 'delete') c.sessions.delete('s');
    if (change === 'edit') c.sessions.get('s').messages[0].text = '不同的请求';
    if (change === 'account') c.setAccount('other');
    if (change === 'unmount') c.dispose();
    c.requests[0].gate.resolve(change === 'failure' ? undefined : 'AI 标题');
    await tick();
    assert.deepEqual(c.titles, change === 'none' ? [{ id: 's', title: 'AI 标题' }] : []);
    if (change === 'unmount') assert.equal(c.requests[0].signal.aborted, true);
    c.dispose();
  }
});

test('Skill drafts only use the selected source and cannot carry permissions, attachments or hidden traces into the editor', async () => {
  const requests = [];
  const { generateSkillDraft, parseSkillDraft } = load('../src/app/canvas/agent/canvas-agent-skill-draft.ts', {
    nanoid: { nanoid: () => 'draft' },
    '@/lib/api': { createChatGenerationTask: async input => {
      requests.push(input);
      return { status: 'success', data: [{ text_response: JSON.stringify({ name: '短片', description: '分镜', content: '按顺序制作', files: { file: 'private' }, scope: 'system' }) }] };
    } },
    '@/lib/creation-task-events': {},
  });
  const node = { id: 'private-id', type: 'video', generation_video_seconds: 6, url: 'private', prompt: '跟拍' };
  const context = { model: 'writer', relayTokenName: 'channel', nodes: [{ id: 'up', type: 'text', prompt: '剧本' }, node],
    connections: [{ from_node_id: 'up', to_node_id: node.id }], messages: [
      { role: 'user', text: '广告 https://example.org/private' },
      { role: 'assistant', text: '已完成', trace: [{ type: 'reasoning', text: 'private' }, { type: 'operation', status: 'success', label: '生成视频', detail: 'private' }], generationReviews: [{ choice: 'generate', items: [{ node }] }] },
    ] };
  for (const source of ['conversation', 'canvas']) {
    const draft = await generateSkillDraft(source, context, new AbortController().signal, () => true);
    assert.deepEqual(draft, { name: '短片', description: '分镜', content: '按顺序制作', enabled: true });
    const request = requests.at(-1);
    assert.equal(request.tools, undefined);
    const json = request.messages[1].content;
    assert.doesNotMatch(json, /private/);
    assert.match(json, /跟拍/);
    if (source === 'conversation') {
      assert.match(json, /广告.*生成视频/);
      assert.doesNotMatch(json, /剧本/);
    } else {
      assert.deepEqual(JSON.parse(json).links, [[1, 2]]);
      assert.equal(JSON.parse(json).nodes[1].seconds, 6);
      assert.doesNotMatch(json, /广告/);
    }
  }
  assert.throws(() => parseSkillDraft('not json'));
  assert.throws(() => parseSkillDraft('{"name":"draft","description":"","content":" "}'));
});

test('stopping Skill generation rejects late content and only cancels tasks for the same account', async () => {
  for (const current of [true, false]) {
    const cancelled = [];
    const { generateSkillDraft } = load('../src/app/canvas/agent/canvas-agent-skill-draft.ts', {
      nanoid: { nanoid: () => 'draft' },
      '@/lib/api': {
        createChatGenerationTask: async () => ({ id: 'queued-skill', status: 'queued' }),
        cancelCreationTask: async id => { cancelled.push(id); },
      },
      '@/lib/creation-task-events': { waitForCreationTask: (_id, { signal }) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }) },
    });
    const controller = new AbortController();
    const pending = generateSkillDraft('canvas', { model: 'writer', relayTokenName: 'account', nodes: [{ id: 'n', type: 'text', prompt: '海报' }], connections: [] }, controller.signal, () => current);
    await tick();
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.deepEqual(cancelled, current ? ['queued-skill'] : []);
  }
});
