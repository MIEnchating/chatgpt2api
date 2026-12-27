import { compileModule, sourceFile } from "./source-fixtures.mjs";
import { supportsImageOutputCompression } from "../src/lib/api.ts";
import { assetGroupRows } from "../src/lib/asset-group-tree.ts";
import { formatAgentAnswers } from "../src/lib/agent-questions.ts";
import * as callMethods from "../src/lib/model-call-methods.ts";
import * as reasoningEffort from "../src/lib/reasoning-effort.ts";
import * as canvasConfigInputs from "../src/app/canvas/canvas-config-inputs.ts";
import * as canvasNodeSpecs from "../src/app/canvas/canvas-node-specs.ts";
import * as canvasNodeIcons from "../src/app/canvas/canvas-node-icons.ts";
import * as agentModelSettings from "../src/app/canvas/agent/canvas-agent-model-settings.ts";
import * as agentMemory from "../src/app/canvas/agent/canvas-agent-memory.ts";
import { canvasAgentGenerationSources } from "../src/app/canvas/agent/canvas-agent-generation-review.ts";
import assert from "node:assert/strict";
import { canvasDocumentValuesEqual } from "../src/app/canvas/canvas-document-equality.ts";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { createElement, lazy } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createHash } from "node:crypto";
import { ScrollArea } from "../src/components/ui/scroll-area.tsx";
import { LabeledField } from "../src/components/labeled-field.tsx";
import * as imageOptions from "../src/lib/image-options.ts";
import { imageTurnProgressKey } from "../src/store/image-turn-progress.ts";
import * as studioTaskResults from "../src/app/image/studio-task-results.ts";
import * as generationFrameAspect from "../src/lib/generation-frame-aspect.ts";
import { resolveSiteIconSrc } from "../src/lib/app-meta.ts";
import { createExpiringRequestCache } from "../src/lib/expiring-request-cache.ts";
import { generationQualityLabel } from "../src/app/workflows/workflow-image-parameters.ts";

function hooks() {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const react = {
    forwardRef: (render) => render,
    useContext: context => context.current,
    useId: () => `test-${cursor++}`,
    useRef(initial) {
      const index = cursor++;
      return slots[index] ??= { current: initial };
    },
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
    },
    useMemo: (create) => create(),
    useCallback: (callback) => callback,
    useEffect: (effect) => { effects.push(effect); },
    useLayoutEffect: () => {},
    useImperativeHandle: () => {},
    useSyncExternalStore: (_, snapshot) => snapshot(),
  };
  return {
    react,
    get effects() { return effects; },
    render(component, props = {}) {
      cursor = 0;
      effects = [];
      return component(props);
    },
  };
}

function loadSource(path, imports = {}, globals = {}, extra = "") {
  const output = compileModule(path, extra);
  const exports = {};
  const jsx = (type, props, key) => ({ type, props, key });
  const placeholders = new Proxy({}, { get: (_, name) => String(name) });
  vm.runInNewContext(output, {
    exports,
    require(name) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "@/lib/utils") return { cn: (...values) => values.filter(Boolean).join(" "), ...imports[name] };
      if (name === "./canvas-node-icons") return canvasNodeIcons;
      return imports[name] ?? placeholders;
    },
    ...globals,
  }, { filename: path });
  return exports;
}

function descendants(node) {
  if (!node || typeof node !== "object") return [];
  let children = node.type === "LabeledField" && typeof node.props?.children === "function"
    ? node.props.children("test-field")
    : node.props?.children;
  if (node.type === "CanvasNodeInputContent") children = [node.props.header, children, node.props.feedback, node.props.toolbar];
  if (node.type === "CanvasNodeInputToolbar") children = [node.props.upload, children, node.props.action];
  if (node.type === "CanvasNodeActionBar") children = [node.props.leading, children, node.props.trailing];
  return [node, ...[children].flat(Infinity).flatMap(descendants)];
}

function event(target, currentTarget = target, key = "ArrowDown") {
  return { target, currentTarget, key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("Agent recovery checks saved tasks silently and keeps live progress and retry actions available", () => {
  let snapshot = { run: null, loading: true, action: "idle", error: "" };
  let retries = 0, opened = 0;
  const { AgentExecutionRecovery } = loadSource("../src/components/agent/agent-execution-recovery.tsx", {
    "./use-agent-execution": { useAgentExecution: () => ({ ...snapshot, refresh: () => retries++, continueRun: () => opened++ }) },
  });
  const props = { domain: "video_contract", busy: false, onResult() {} };
  assert.equal(AgentExecutionRecovery(props), null);
  snapshot = { ...snapshot, loading: false };
  assert.equal(AgentExecutionRecovery(props), null);
  snapshot = { ...snapshot, error: "网络中断" };
  descendants(AgentExecutionRecovery(props)).find(node => node.type === "Button").props.onClick();
  assert.equal(retries, 1);
  snapshot = { ...snapshot, error: "", loading: true };
  assert.equal(AgentExecutionRecovery({ ...props, busy: true }), null);
  assert.ok(descendants(AgentExecutionRecovery({ ...props, busy: true, activeID: "submitted" })).some(node => node.type === "LoadingState"));
  const events = [{ stage: "generating", message: "正在处理任务" }];
  snapshot = { ...snapshot, loading: false, run: { id: "saved", status: "running", events } };
  const description = () => descendants(AgentExecutionRecovery(props)).find(node => node.type === "RunStatus").props.description;
  assert.equal(description(), "正在处理任务");
  snapshot.run.status = "success";
  assert.equal(description(), undefined);
  const recovered = AgentExecutionRecovery(props);
  assert.equal(recovered.props["data-agent-execution-recovery"], true);
  descendants(recovered).find(node => node.type === "Button" && node.props.onClick).props.onClick();
  assert.equal(opened, 1);
  snapshot.run.status = "interrupted";
  assert.equal(description(), undefined);
  snapshot.run.error = "执行超时";
  assert.equal(description(), "执行超时");
});

test("text node opens a read-only full result and copies the exact content", () => {
  const state = hooks();
  const { CanvasTextNode } = loadSource("../src/app/canvas/canvas-text-node.tsx", { react: state.react });
  const props = { node: { title: "文本结果", prompt: " 第一行\n第二行 " }, onRetry() {} };
  const render = () => state.render(CanvasTextNode, props);
  let tree = render();
  const nodes = descendants(tree);
  assert.equal(nodes.find(node => node.type === "CodeBlockCopyButton").props.value, props.node.prompt);
  assert.equal(nodes.some(node => node.props?.contentEditable || node.type === "textarea"), false);
  assert.equal(nodes.find(node => node.type === "Dialog").props.open, false);
  nodes.find(node => node.props?.["aria-label"] === "打开文本节点").props.onClick();
  tree = render();
  assert.equal(descendants(tree).find(node => node.type === "Dialog").props.open, true);
  assert.equal(descendants(tree).find(node => node.props?.["aria-label"] === "复制全文").props.value, props.node.prompt);
  descendants(tree).find(node => node.type === "Dialog").props.onOpenChange(false);
  tree = render();
  let stopped = false;
  descendants(tree).find(node => node.props?.onDoubleClick).props.onDoubleClick({ stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(descendants(render()).find(node => node.type === "Dialog").props.open, true);
});

test("a simple text result click opens its input without interrupting selection or scrollbar use", () => {
  const state = hooks();
  let selectionCollapsed = true, opened = 0;
  class Target { constructor(scrollbar = false) { this.scrollbar = scrollbar; } closest() { return this.scrollbar; } }
  const { CanvasTextNode } = loadSource("../src/app/canvas/canvas-text-node.tsx", { react: state.react }, { Element: Target, window: { getSelection: () => ({ isCollapsed: selectionCollapsed }) } });
  const tree = state.render(CanvasTextNode, { node: { prompt: "选中内容" }, onRetry() {}, onActivate() { opened++; } });
  const scroll = descendants(tree).find(node => node.type === "ScrollArea" && node.props.onClick);
  scroll.props.onClick({ target: new Target() });
  assert.equal(opened, 1);
  selectionCollapsed = false;
  scroll.props.onClick({ target: new Target() });
  assert.equal(opened, 1);
  selectionCollapsed = true;
  scroll.props.onClick({ target: new Target(true) });
  assert.equal(opened, 1);
});

test("node editor Escape keeps IME candidate cancellation inside the input", () => {
  const state = hooks();
  const { CanvasNodeEditor } = loadSource("../src/app/canvas/canvas-node-editor.tsx", { react: state.react });
  let closed = 0;
  const root = state.render(CanvasNodeEditor, { title: "文本", open: true, children: null, onClose: () => { closed++; } });
  const editor = descendants(root).find(node => node.type === "PromptInput");
  const currentTarget = { contains: () => true };
  for (const nativeEvent of [{ isComposing: true }, { keyCode: 229 }]) {
    editor.props.onKeyDown({ key: "Escape", target: {}, currentTarget, nativeEvent,
      preventDefault() { assert.fail("IME cancellation must keep its default behavior"); }, stopPropagation() {} });
  }
  assert.equal(closed, 0);
  editor.props.onKeyDown({ key: "Escape", target: {}, currentTarget, nativeEvent: {}, preventDefault() {}, stopPropagation() {} });
  assert.equal(closed, 1);
  descendants(root).find(node => node.type === "TooltipButton").props.onClick();
  const expanded = state.render(CanvasNodeEditor, { title: "文本", open: true, children: null, onClose() {} });
  const dialog = descendants(expanded).find(node => node.type === "DialogContent");
  for (const signal of [{ isComposing: true }, { keyCode: 229 }, {}]) {
    let prevented = false;
    dialog.props.onEscapeKeyDown({ ...signal, preventDefault() { prevented = true; } });
    assert.equal(prevented, Boolean(signal.isComposing || signal.keyCode === 229));
  }
});

class PanelDragSurface extends EventTarget {
  captured = new Set();
  style = {};
  offsetLeft = 100;
  offsetTop = 100;
  parentElement = null;
  offsetParent = null;
  closest() { return null; }
  contains() { return true; }
  getBoundingClientRect() { return { left: 100, top: 100, right: 400, bottom: 400, width: 300, height: 300 }; }
  setPointerCapture(id) { this.captured.add(id); }
  hasPointerCapture(id) { return this.captured.has(id); }
  releasePointerCapture(id) { this.captured.delete(id); }
}

test("floating Agent panel drag ignores other pointers until its initiating pointer finishes", () => {
  for (const other of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture"]) {
    const state = hooks(), surface = new PanelDragSurface(), body = { style: {} };
    const window = Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 800 });
    const { useCanvasAgentPanelDrag } = loadSource("../src/app/canvas/use-canvas-agent-panel-drag.ts", { react: state.react }, {
      Element: PanelDragSurface, HTMLElement: PanelDragSurface, getComputedStyle: () => ({ position: "fixed" }),
      window, document: { body }, AbortController,
      requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    });
    const panelRef = { current: surface };
    const Component = () => useCanvasAgentPanelDrag(panelRef, true);
    const pointer = id => ({ button: 0, isPrimary: id === 1, pointerId: id, clientX: 120, clientY: 120, target: surface, currentTarget: surface, preventDefault() {}, stopPropagation() {} });
    const drag = state.render(Component);
    drag.startDrag(pointer(1));
    assert.equal(state.render(Component).dragging, true);
    if (other === "pointerdown") drag.startDrag(pointer(2));
    else surface.dispatchEvent(Object.assign(new Event(other), { pointerId: 2 }));
    assert.equal(state.render(Component).dragging, true, other);
    assert.equal(surface.hasPointerCapture(1), true, other);
    surface.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1, clientX: 120, clientY: 120 }));
    assert.equal(state.render(Component).dragging, false);
    assert.equal(surface.hasPointerCapture(1), false);
    assert.notEqual(body.style.cursor, "grabbing");
  }
});

test("floating Agent panel commits release coordinates but keeps the last move on cancellation", () => {
  for (const ending of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) {
    const state = hooks(), surface = new PanelDragSurface(), body = { style: { cursor: "crosshair", userSelect: "text" } };
    const window = Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 800 });
    const frames = new Map();
    let frameID = 0;
    const { useCanvasAgentPanelDrag } = loadSource("../src/app/canvas/use-canvas-agent-panel-drag.ts", { react: state.react }, {
      Element: PanelDragSurface, HTMLElement: PanelDragSurface, getComputedStyle: () => ({ position: "fixed" }),
      window, document: { body }, AbortController,
      requestAnimationFrame: callback => { frames.set(++frameID, callback); return frameID; },
      cancelAnimationFrame: id => frames.delete(id),
    });
    const Component = () => useCanvasAgentPanelDrag({ current: surface }, true);
    const begin = () => state.render(Component).startDrag({
      button: 0, isPrimary: true, pointerId: 1, clientX: 120, clientY: 120,
      target: surface, currentTarget: surface, preventDefault() {}, stopPropagation() {},
    });
    const dispatch = (name, clientX, clientY) => (name === "blur" ? window : surface).dispatchEvent(
      Object.assign(new Event(name), { pointerId: 1, clientX, clientY }),
    );
    begin();
    dispatch("pointermove", 150, 160);
    assert.equal(frames.size, 1);
    dispatch(ending, 220, 240);
    const expected = ending === "pointerup" ? "100px 120px" : "30px 40px";
    assert.equal(state.render(Component).translate, expected, ending);
    assert.equal(surface.style.translate, expected, ending);
    assert.equal(frames.size, 0);
    assert.equal(state.render(Component).dragging, false);
    assert.equal(surface.hasPointerCapture(1), false);
    assert.equal(body.style.cursor, "crosshair");
    assert.equal(body.style.userSelect, "text");
    dispatch("pointermove", 500, 500);
    assert.equal(state.render(Component).translate, expected, "finished drags remove their listeners");
    begin();
    dispatch("pointerup", 2000, -2000);
    assert.equal(state.render(Component).translate, "600px -100px", "release coordinates obey the panel bounds even without a move");
  }
});

test("idle Codex approval skips dialog content and reopens with fresh answers", async () => {
  const state = hooks();
  const { useCanvasCodexApproval } = loadSource("../src/app/canvas/agent/use-canvas-codex-approval.tsx", { react: state.react });
  let current = state.render(useCanvasCodexApproval);
  for (let i = 0; i < 4; i++) {
    assert.equal(current.dialog, null);
    current = state.render(useCanvasCodexApproval);
  }
  const controller = new AbortController();
  const request = { title: "选择风格", questions: [{ id: "style", question: "风格", options: [] }] };
  const cancelled = current.ask(request, controller.signal);
  current = state.render(useCanvasCodexApproval);
  const staleCard = current.questionCard;
  assert.equal(current.dialog, null);
  controller.abort();
  assert.equal((await cancelled).accepted, false);
  current = state.render(useCanvasCodexApproval);
  assert.equal(current.dialog, null);
  const reopened = current.ask(request, new AbortController().signal);
  current = state.render(useCanvasCodexApproval);
  assert.notEqual(current.questionCard.key, staleCard.key);
  assert.equal(staleCard.props.onAnswer(["旧答案"]), false);
  assert.equal(current.questionCard.props.onAnswer(["新答案"]), true);
  const answer = await reopened;
  assert.equal(answer.accepted, true);
  assert.deepEqual({ ...answer.answers }, { style: "新答案" });
  assert.equal(state.render(useCanvasCodexApproval).dialog, null);
});

test("Codex operation approval uses Confirmation and settles only an explicit decision", async () => {
  for (const decision of ["确认", "拒绝", "关闭", "取消"]) {
    const state = hooks();
    const { useCanvasCodexApproval } = loadSource("../src/app/canvas/agent/use-canvas-codex-approval.tsx", { react: state.react });
    let current = state.render(useCanvasCodexApproval);
    const controller = new AbortController();
    const request = { title: "修改当前项目文件", description: "请核对文件变更后确认", details: "isolated file diff" };
    let settled = false;
    const result = current.ask(request, controller.signal).then(answer => { settled = true; return answer; });
    current = state.render(useCanvasCodexApproval);
    await flush();
    assert.equal(settled, false);
    const nodes = descendants(current.dialog);
    const confirmation = nodes.find(node => node.type === "Confirmation");
    assert.ok(confirmation, "Operation approval must use the shared Confirmation");
    assert.equal(confirmation.props.confirmation, true);
    assert.equal(confirmation.props.title, request.title);
    assert.ok(nodes.some(node => node.props?.children === request.description));
    assert.ok(nodes.some(node => node.type === "CodeBlockContent" && node.props.children === request.details));
    if (decision === "关闭") current.dialog.props.onOpenChange(false);
    else if (decision === "取消") controller.abort();
    else descendants(confirmation.props.actions).find(node => node.type === "Button" && node.props.children === decision).props.onClick();
    const answer = await result;
    assert.equal(answer.accepted, decision === "确认");
    if (answer.accepted) assert.deepEqual(Object.keys(answer.answers), []);
    current = state.render(useCanvasCodexApproval);
    assert.equal(current.dialog, null);
  }
});

test("Codex questions retain separate drafts and require every answer before confirmation", async () => {
  const state = hooks();
  const { useCanvasCodexApproval } = loadSource("../src/app/canvas/agent/use-canvas-codex-approval.tsx", { react: state.react });
  let current = state.render(useCanvasCodexApproval);
  let settled = false;
  const result = current.ask({ title: "补充创作要求", questions: [
    { id: "style", question: "选择风格", options: [{ label: "极简" }] },
    { id: "size", question: "选择尺寸", options: [{ label: "方形" }] },
  ] }, new AbortController().signal).then(answer => { settled = true; return answer; });
  current = state.render(useCanvasCodexApproval);
  assert.equal(current.dialog, null);
  const card = current.questionCard;
  assert.equal(card.type, "AgentQuestionCard");
  const editor = hooks();
  const { AgentQuestionCard } = loadSource("../src/components/agent/agent-question-card.tsx", { react: editor.react });
  const render = () => editor.render(AgentQuestionCard, card.props);
  const input = () => render().props.children.props;
  const button = name => descendants(input().actions).find(node => [node.props.children].flat().includes(name));
  const page = name => descendants(render().props.actions).find(node => node.props["aria-label"] === name);
  assert.equal(page("上一题").props.disabled, true);
  input().onChange("自定义风格");
  button("下一题").props.onClick();
  assert.equal(input().value, "");
  assert.equal(page("下一题").props.disabled, true);
  assert.equal(button("发送").props.disabled, true);
  input().onSelect("方形");
  assert.equal(input().value, "方形");
  await flush();
  assert.equal(settled, false, "a batch must remain editable until explicit confirmation");
  page("上一题").props.onClick();
  assert.equal(input().value, "自定义风格");
  input().onChange("水彩风格");
  page("下一题").props.onClick();
  assert.equal(input().value, "方形");
  button("发送").props.onClick();
  const answer = await result;
  assert.equal(answer.accepted, true);
  assert.deepEqual({ ...answer.answers }, { style: "水彩风格", size: "方形" });
});

test("question card never silently drops unanswered pages and only submits explicit skips", () => {
  const state = hooks();
  const { AgentQuestionCard } = loadSource("../src/components/agent/agent-question-card.tsx", { react: state.react });
  const questions = ["风格", "颜色", "主题"].map(question => ({ question, options: ["蓝色"] }));
  const sent = [];
  const render = () => state.render(AgentQuestionCard, { questions, submitOnSelect: true, onAnswer: answers => {
    sent.push(formatAgentAnswers(questions, answers));
    return true;
  } });
  const input = () => render().props.children.props;
  const press = label => descendants(input().actions).find(node => [node.props.children].flat().includes(label)).props.onClick();
  const next = () => descendants(render().props.actions).find(node => node.props["aria-label"] === "下一题").props.onClick();
  next();
  input().onSelect("蓝色");
  press("跳过");
  input().onChange("城市");
  press("补答第 1 题");
  assert.equal(input().value, "");
  input().onChange("水彩");
  next();
  press("撤销跳过");
  assert.equal(input().value, "蓝色");
  press("跳过");
  assert.equal(input().value, "城市");
  assert.deepEqual(sent, []);
  const send = descendants(input().actions).find(node => [node.props.children].flat().includes("发送")).props;
  send.onClick();
  send.onClick();
  assert.deepEqual(sent, ["风格\n水彩\n\n颜色\n已跳过\n\n主题\n城市"]);
});

function imageResultsHarness(resolveStorageObjectURL) {
  const state = hooks();
  const { ImageResults } = loadSource("../src/app/image/components/image-results.tsx", {
    react: { ...state.react, memo: component => component },
    "@/components/ui/message-scroller": { useMessageScroller: () => ({}) },
    "@/lib/image-options": imageOptions,
    "@/store/image-turn-progress": { imageTurnProgressKey },
    "@/services/api/storage": { resolveStorageObjectURL },
    "@/lib/generation-frame-aspect": generationFrameAspect,
    "@/store/image-conversations": { getEffectiveImageTurnStatus: turn => turn.status },
    "../studio-task-results": studioTaskResults,
  });
  return { state, ImageResults };
}

test("studio updates reuse resolved and pending files and retry failed lookups", async () => {
  const requests = [];
  let finish;
  const { state, ImageResults } = imageResultsHarness(async key => {
    requests.push(key);
    if (key === "server:a") return new Promise(resolve => { finish = resolve; });
    return requests.length === 2 ? "" : "/b.png";
  });
  const render = (...keys) => {
    const images = keys.map((storageKey, i) => ({ id: String(i), storageKey, status: "success" }));
    const turn = { id: "t", mode: "generate", prompt: "draw", status: "success", images, referenceImages: [], createdAt: "2026-12-14" };
    state.render(ImageResults, {
      conversationId: "c", selectedConversation: { id: "c", turns: [turn] },
      progressByTurnKey: {}, formatConversationTime: () => "",
    });
    for (const effect of state.effects) effect();
  };
  render("server:a", "server:a");
  render("server:a", "server:b");
  assert.deepEqual(requests, ["server:a", "server:b"]);
  finish("/a.png");
  await flush();
  render("server:a", "server:b");
  await flush();
  render("server:a", "server:b");
  assert.deepEqual(requests, ["server:a", "server:b", "server:b"]);
});

test("double-click opens the matching finished image without changing the selection", () => {
  const { state, ImageResults } = imageResultsHarness();
  const images = [
    { id: "first", status: "success", url: "/first.png" },
    { id: "preview", status: "error", url: "/preview.png" },
    { id: "last", status: "success", url: "/last.png" },
  ];
  const turn = { id: "turn", mode: "generate", prompt: "draw", status: "error", images, referenceImages: [], createdAt: "2026-12-14" };
  const opened = [];
  const render = () => descendants(state.render(ImageResults, {
    conversationId: "c", selectedConversation: { id: "c", turns: [turn] }, progressByTurnKey: {},
    formatConversationTime: () => "", onOpenLightbox: (items, index) => opened.push(items[index].id),
  }));
  const triggers = () => render().filter(node => node.type === "AttachmentTrigger");
  assert.equal(triggers()[1].props.draggable, false);
  assert.equal(triggers()[2].props.draggable, true);
  const payload = new Map();
  triggers()[2].props.onDragStart({ currentTarget: {}, dataTransfer: { setData: (key, value) => payload.set(key, value) } });
  assert.deepEqual([...payload], [[studioTaskResults.STUDIO_RESULT_DRAG_TYPE, "c:turn:last"]]);
  const click = detail => triggers()[2].props.onClick({ detail, currentTarget: { blur() {} } });
  assert.equal(triggers()[1].props.onDoubleClick, undefined);
  click(1);
  assert.deepEqual(opened, []);
  assert.equal(triggers()[2].props["aria-label"], "取消选择图片");
  click(1);
  click(2);
  triggers()[2].props.onDoubleClick();
  assert.deepEqual(opened, ["last"]);
  assert.equal(triggers()[2].props["aria-label"], "取消选择图片");
});

test("reference media attachments separate preview, removal and uploading states", () => {
  for (const kind of ["image", "video", "audio"]) {
    const state = hooks();
    let removed = 0;
    const { ReferenceMediaCard } = loadSource("../src/components/generation/reference-media-card.tsx", { react: state.react });
    const props = { kind, src: "/isolated-media", label: "参考资产", onRemove: () => removed++ };
    const find = (tree, type) => descendants(tree).find(node => node.type === type);
    let tree = state.render(ReferenceMediaCard, props);
    assert.equal(tree.type, "Attachment");
    assert.equal(tree.props.state, "done");
    find(tree, "AttachmentTrigger").props.onClick();
    tree = state.render(ReferenceMediaCard, props);
    assert.equal(find(tree, "Dialog").props.open, true);
    find(tree, "AttachmentAction").props.onClick();
    assert.equal(removed, 1);
    tree = state.render(ReferenceMediaCard, { ...props, removeDisabled: true });
    assert.equal(find(tree, "AttachmentAction").props.disabled, true);
    tree = state.render(ReferenceMediaCard, { ...props, uploading: true });
    assert.equal(tree.props.state, "uploading");
    assert.equal(tree.props["aria-busy"], true);
    assert.equal(find(tree, "AttachmentTrigger").props.disabled, true);
    assert.equal(find(tree, "AttachmentAction"), undefined);
    assert.ok(find(tree, "Spinner"));
  }
});

test("canvas node reference attachments preserve focus and remove only their own link", () => {
  const state = hooks();
  const focused = [], removed = [];
  const { CanvasNodeReferences } = loadSource("../src/app/canvas/canvas-node-references.tsx", {
    react: state.react,
    "./canvas-config-inputs": canvasConfigInputs,
  });
  const tree = state.render(CanvasNodeReferences, {
    inputs: [{ nodeID: "one", type: "image", title: "参考图", url: "/isolated.png" }, { nodeID: "two", type: "text", title: "文案", text: "创作要求" }],
    allInputs: [], onFocus: id => focused.push(id), onRemove: id => removed.push(id),
  });
  const list = descendants(tree).find(node => node.type === "SortableList");
  assert.ok(list);
  assert.deepEqual([...list.props.values], ["one", "two"]);
  const cards = list.props.children(list.props.values).flatMap(descendants);
  const triggers = cards.filter(node => node.type === "AttachmentTrigger");
  const key = event(null, null, "Enter");
  key.stopPropagation = () => {};
  triggers[0].props.onKeyDown(key);
  assert.equal(key.defaultPrevented, true);
  triggers[1].props.onDoubleClick({ preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(focused, ["one", "two"]);
  const remove = cards.filter(node => node.type === "AttachmentAction")[1];
  remove.props.onClick({ stopPropagation() {} });
  assert.deepEqual(removed, ["two"]);
  assert.deepEqual(focused, ["one", "two"], "removal must not activate the reference");
  const grouped = state.render(CanvasNodeReferences, {
    inputs: ["one", "two"].map(nodeID => ({ nodeID, type: "image", title: nodeID, groupID: "g", groupTitle: "素材" })),
    allInputs: [], onFocus: id => focused.push(id), onRemove: id => removed.push(id),
  });
  const groupedList = descendants(grouped).find(node => node.type === "SortableList");
  assert.ok(groupedList);
  assert.deepEqual([...groupedList.props.values], ["g"]);
  const actions = groupedList.props.children(groupedList.props.values).flatMap(descendants);
  actions.find(node => node.type === "AttachmentAction").props.onClick({ stopPropagation() {} });
  assert.deepEqual(removed, ["two", "g"]);
});

test("reference upload attachments retain file filtering, limits and the pending lock", async () => {
  const state = hooks();
  const notices = [], uploads = [];
  let finish;
  const { ReferenceFileUpload } = loadSource("../src/components/generation/reference-file-upload.tsx", {
    react: state.react,
    sonner: { toast: { error: message => notices.push(message), info: message => notices.push(message) } },
  });
  const props = { label: "上传参考图", hint: "PNG", accept: "image/png,.png", remaining: 1, onFiles: files => { uploads.push(files); return new Promise(resolve => { finish = resolve; }); } };
  const render = overrides => state.render(ReferenceFileUpload, { ...props, ...overrides });
  let tree = render();
  assert.equal(tree.type, "Attachment");
  assert.equal(tree.props.state, "idle");
  const input = descendants(tree).find(node => node.type === "input");
  const target = { files: [{ name: "one.png", type: "image/png" }, { name: "two.png", type: "image/png" }, { name: "bad.txt", type: "text/plain" }], value: "one.png" };
  input.props.onChange({ target });
  input.props.onChange({ target });
  assert.equal(target.value, "");
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].length, 1);
  assert.equal(notices.length, 2);
  tree = render();
  assert.equal(tree.props.state, "uploading");
  assert.equal(descendants(tree).find(node => node.type === "AttachmentTrigger").props.disabled, true);
  finish();
  await flush();
  assert.equal(render().props.state, "idle");
  assert.equal(render({ remaining: 0 }), null);
});

test("studio agent answers use shared input and keep drafts through failed single-flight submissions", async () => {
  const state = hooks();
  const requests = [];
  let settle, fail, resumed = 0, refreshed = 0;
  const run = { status: "waiting", events: [], updatedAt: "2026-11-09T00:00:00Z", result: { question: { text: "需要哪种风格？", callId: "question-1" } } };
  const editor = hooks();
  const card = loadSource("../src/components/agent/agent-question-card.tsx", { react: editor.react });
  const { StudioAgentProcess } = loadSource("../src/app/image/components/studio-agent-process.tsx", {
    react: state.react,
    "@/components/agent/agent-question-card": card,
    "@/lib/agent-questions": { formatAgentAnswers },
    "@/components/agent/use-agent-execution": { useAgentExecution: () => ({ run, refresh: () => refreshed++ }) },
    "@/lib/request": { httpRequest: (url, options) => {
      requests.push({ url, options });
      return new Promise((resolve, reject) => { settle = resolve; fail = () => reject(new Error("提交失败，请重试")); });
    } },
  }, { Error, TextEncoder });
  const render = () => {
    const tree = state.render(StudioAgentProcess, { runId: "run/1", needsResult: false, onResume: () => resumed++ });
    const question = descendants(tree).find(node => node.type === card.AgentQuestionCard);
    const input = editor.render(card.AgentQuestionCard, question.props).props.children.props;
    editor.effects.forEach(effect => effect());
    return { tree, input, send: descendants(input.actions).find(node => node.props["aria-busy"] !== undefined).props };
  };
  const submit = tree => tree.send.onClick();
  let tree = render();
  assert.equal(tree.input.maxLength, 12000);
  submit(tree);
  assert.equal(requests.length, 0, "empty answers cannot be submitted even through the form handler");
  tree.input.onChange("  水彩风格  ");
  tree = render();
  submit(tree);
  submit(tree);
  assert.equal(requests.length, 1, "duplicate submissions before a render share the same pending action");
  assert.equal(requests[0].url, "/api/agent-runs?id=run%2F1");
  assert.equal(requests[0].options.body.callId, "question-1");
  assert.equal(requests[0].options.body.answer, "水彩风格");
  tree = render();
  assert.equal(tree.input.disabled, true);
  assert.equal(tree.send.disabled, true);
  assert.equal(tree.send["aria-busy"], true);
  fail();
  await flush();
  render();
  tree = render();
  assert.equal(tree.input.value, "  水彩风格  ");
  assert.equal(tree.send.disabled, false);
  assert.ok(descendants(tree.tree).some(node => node.type === "AlertDescription" && node.props.children === "提交失败，请重试"));
  assert.equal(resumed, 0);
  submit(tree);
  assert.equal(requests.length, 2);
  settle();
  await flush();
  run.status = "running";
  assert.ok(!descendants(state.render(StudioAgentProcess, { runId: "run/1" })).some(node => node.type === card.AgentQuestionCard));
  assert.equal(resumed, 1);
  assert.equal(refreshed, 1);
});

test("studio agent resume without a question preserves its execution API and pending lock", async () => {
  const state = hooks();
  const calls = [];
  let settle, resumed = 0, refreshed = 0;
  const { StudioAgentProcess } = loadSource("../src/app/image/components/studio-agent-process.tsx", {
    react: state.react,
    "@/components/agent/use-agent-execution": { useAgentExecution: () => ({ run: { status: "interrupted", events: [] }, refresh: () => refreshed++ }) },
    "@/lib/agent-executions": { resumeAgentExecution: id => { calls.push(id); return new Promise(resolve => { settle = resolve; }); } },
  });
  const props = { runId: "interrupted-run", needsResult: false, onResume: () => resumed++ };
  const tree = state.render(StudioAgentProcess, props);
  const resume = descendants(tree).find(node => node.type === "Button" && node.props.children === "继续任务");
  resume.props.onClick();
  resume.props.onClick();
  assert.deepEqual(calls, ["interrupted-run"]);
  settle();
  await flush();
  assert.equal(resumed, 1);
  assert.equal(refreshed, 1);
  assert.ok(!descendants(state.render(StudioAgentProcess, props)).some(node => node.type === "PromptInput"));
});

test("studio process separates progress, assistant text and tool events without inventing completion", () => {
  const state = hooks();
  const run = { status: "running", updatedAt: "2026-11-10T00:00:00Z", events: [
    { stage: "retrying", message: "重试模型请求" },
    { stage: "assistant", message: "根据参考图继续制作" },
    { stage: "tool", tool: "get_history", message: "读取历史", status: "success" },
    { stage: "tool", tool: "set_generation_parameters", message: "调整参数", status: "running", input: { n: 2 } },
    { stage: "tool", tool: "generate_image", message: "生成图片", status: "error", output: "request failed" },
    { stage: "tool", tool: "get_generation_config", message: "查询配置" },
    { stage: "generating", message: "正在处理任务" },
  ] };
  const { StudioAgentProcess } = loadSource("../src/app/image/components/studio-agent-process.tsx", {
    react: state.react,
    "@/lib/image-options": imageOptions,
    "@/components/agent/use-agent-execution": { useAgentExecution: () => ({ run }) },
  });
  const render = () => descendants(state.render(StudioAgentProcess, { runId: "run", needsResult: false, onResume() {} }));
  let nodes = render();
  let tools = nodes.filter(node => node.type === "Tool");
  assert.deepEqual(tools.map(node => node.props.title), ["读取历史", "调整参数", "生成图片", "查询配置"]);
  assert.deepEqual(tools.map(node => node.props.state), ["output-available", "input-available", "output-error", "pending"]);
  assert.ok(nodes.some(node => node.type === "TraceTitle" && node.props.children === "重试模型请求"));
  assert.ok(nodes.some(node => node.type === "Message" && node.props.from === "assistant"));
  assert.ok(nodes.some(node => node.type === "MessageResponse" && node.props.children === "根据参考图继续制作"));
  assert.ok(nodes.some(node => node.type === "ToolDetails" && node.props.input?.n === 2));
  assert.ok(!nodes.some(node => node.props?.children === "正在处理任务"));
  run.status = "waiting";
  tools = render().filter(node => node.type === "Tool");
  assert.equal(tools[1].props.state, "pending");
  run.status = "cancelled";
  tools = render().filter(node => node.type === "Tool");
  assert.equal(tools[1].props.state, "output-denied");
  assert.equal(tools[1].props.statusLabel, "已停止");
  run.status = "interrupted";
  assert.equal(render().find(node => node.type === "Task").props.title, "执行中断");
  run.events.push({ stage: "tool", tool: "ask_user_question", status: "success" });
  nodes = render();
  assert.equal(nodes.find(node => node.type === "Task").props.title, "回答已保存，请继续任务");
  assert.ok(nodes.some(node => node.type === "Button" && node.props.children === "继续任务"));
});

test("studio summarizes changed parameters and adjacent waits without hiding failures or changing the step count", () => {
  const state = hooks();
  const wait = { stage: "tool", tool: "get_generation_task", message: "等待媒体任务完成", status: "success" };
  const run = { status: "error", events: [
    { stage: "tool", tool: "set_generation_parameters", status: "success", input: { size: "1536x640", quality: "high", output_format: "png", n: 1 } },
    { stage: "tool", tool: "set_generation_parameters", status: "success", input: { size: "1088x640" }, output: { size: "1088x640", n: 1 } },
    wait, { stage: "generating" }, wait,
    { ...wait, status: "error", output: "查询失败" },
    { stage: "tool", tool: "set_generation_parameters", status: "error", input: { n: 20 }, output: "超出限制" },
  ] };
  const { StudioAgentProcess } = loadSource("../src/app/image/components/studio-agent-process.tsx", {
    react: state.react,
    "@/lib/image-options": imageOptions,
    "@/components/agent/use-agent-execution": { useAgentExecution: () => ({ run }) },
  });
  const nodes = descendants(state.render(StudioAgentProcess, { runId: "run", video: false }));
  assert.equal(nodes.find(node => node.type === "Task").props.timing, "6 步");
  const tools = nodes.filter(node => node.type === "Tool");
  assert.deepEqual(tools.map(node => node.props.statusLabel), ["1536×640 · 高画质 · PNG · 1 张", "1088×640", "2 次", undefined, undefined]);
  assert.equal(tools[3].props.state, "output-error");
  assert.ok(nodes.some(node => node.type === "ToolDetails" && node.props.output === "查询失败"));
  run.events[0].input = { size: "9:16", image_resolution: "2k" };
  assert.equal(descendants(state.render(StudioAgentProcess, { runId: "run", video: false })).find(node => node.type === "Tool").props.statusLabel, "9:16 · 2K");
  run.events[0].input = { seconds: 8, resolution: "1080p", generate_audio: false };
  assert.equal(descendants(state.render(StudioAgentProcess, { runId: "run", video: true })).find(node => node.type === "Tool").props.statusLabel, "1080p · 8 秒 · 静音");
});

test("director workspace uses shared modal semantics and keeps the embedded session boundary", async () => {
  const state = hooks();
  const { CanvasDirector } = loadSource("../src/app/canvas/canvas-director.tsx", {
    react: state.react, "@/lib/director-cache": { prepareDirectorCache: async (project, node) => `canvas/${project}/${node}` },
  });
  let closed = 0;
  const render = () => state.render(CanvasDirector, { projectId: "one", nodeId: "director", panoramas: [], onClose: () => closed++ });
  assert.equal(descendants(render()).some(node => node.type === "iframe"), false);
  state.effects[0]();
  await flush();
  const root = render();
  assert.equal(root.type, "Dialog");
  root.props.onOpenChange(true);
  assert.equal(closed, 0);
  root.props.onOpenChange(false);
  assert.equal(closed, 1);
  const nodes = descendants(root);
  const content = nodes.find(node => node.type === "DialogContent");
  assert.ok(descendants(content).some(node => node.type === "DialogTitle"));
  assert.ok(descendants(content).some(node => node.type === "DialogDescription"));
  assert.equal(nodes.find(node => node.type === "iframe").props.src, "/director/index.html?instanceId=canvas%2Fone%2Fdirector");
});

test("command dialogs keep their accessible title and description inside the modal content", () => {
  const { CommandDialog } = loadSource("../src/components/ui/command.tsx");
  const root = CommandDialog({ title: "查找操作", description: "输入关键词查找操作", children: "commands" });
  const content = descendants(root).find(node => node.type === "DialogContent");
  assert.ok(descendants(content).some(node => node.type === "DialogTitle" && node.props.children === "查找操作"));
  assert.ok(descendants(content).some(node => node.type === "DialogDescription" && node.props.children === "输入关键词查找操作"));
});

function modelPickerFixture(props = {}) {
  const state = hooks();
  const notices = [];
  const { ModelPicker } = loadSource("../src/components/model-picker.tsx", {
    "@/components/model-change-context": { ModelDraftContext: { current: null }, ModelChangeContext: { current: notice => notices.push(notice.props.children) } },
    react: state.react,
    "@/lib/model-groups": { groupModelsByFamily: options => [{ name: "Models", options }] },
    "@/lib/model-call-methods": { configuredModelGroups: () => undefined },
    "@/lib/model-providers": { modelGroupProvider: () => undefined },
    "@/lib/use-model-prices": { useModelPrices: kind => kind ? model => "报价 " + model : undefined },
  });
  const changes = [], openings = [];
  const defaults = { label: "图片模型", value: "image-a", options: [" image-a ", "image-a", "", { value: "image-b", label: "模型 B" }], onValueChange: value => changes.push(value), onOpenChange: open => openings.push(open) };
  return { state, changes, openings, notices, render: (next = {}) => state.render(ModelPicker, { ...defaults, ...props, ...next }) };
}

test("model categories keep draft order and additions isolated until the shared save", async () => {
  const { createSettingsStore } = await import("../src/app/settings/store.ts");
  const { normalizeModelNames } = await import("../src/lib/api.ts");
  const { groupModelsByFamily } = await import("../src/lib/model-groups.ts");
  const store = createSettingsStore();
  const kinds = ["text", "image", "video", "audio"];
  store.getState().activateSession("model-categories");
  store.setState({ config: Object.fromEntries(kinds.flatMap(kind => [
    [`${kind}_models`, [`${kind}-a`, `${kind}-b`]],
    [`default_${kind}_model`, `${kind}-a`],
  ])) });
  const state = hooks();
  const { ModelConfigCard } = loadSource("../src/app/settings/components/model-config-card.tsx", {
    react: state.react,
    "../store": { useSettingsStore: select => select(store.getState()) },
    "@/lib/api": { normalizeModelNames },
    "@/lib/model-groups": { groupModelsByFamily },
    "@/lib/use-relay-token-preferences": { useRelayTokenPreferences: () => ({ tokenNames: Object.fromEntries(kinds.map(kind => [kind, []])) }) },
  });
  const render = () => descendants(state.render(ModelConfigCard, { session: { key: "model-categories" } }));
  const lists = () => render().filter(node => node.type.name === "GlobalModelList");
  const list = kind => lists().find(node => node.props.kind === kind).props;
  for (const kind of kinds) {
    const otherDrafts = lists().filter(node => node.props.kind !== kind).map(node => [node.props.kind, [...node.props.models]]);
    list(kind).onChange([`${kind}-b`, `${kind}-a`]);
    assert.deepEqual(list(kind).models, [`${kind}-b`, `${kind}-a`]);
    assert.equal(store.getState().config[`default_${kind}_model`], `${kind}-b`);
    list(kind).onAdd();
    const dialog = render().find(node => node.type.name === "AddModelDialog").props;
    assert.equal(dialog.open, true);
    assert.equal(dialog.initialKind, kind);
    dialog.onAdd(kind, [`${kind}-c`]);
    assert.deepEqual(list(kind).models, [`${kind}-b`, `${kind}-a`, `${kind}-c`]);
    const tab = render().find(node => node.type === "TabsTrigger" && node.props.value === kind);
    assert.equal(descendants(tab).find(node => node.type === "Badge").props.children, 3);
    for (const [otherKind, models] of otherDrafts) assert.deepEqual(list(otherKind).models, models);
  }
  list("audio").onClear();
  assert.deepEqual(list("audio").models, []);
  assert.equal(store.getState().config.default_audio_model, "");
  for (const kind of ["text", "image", "video"]) assert.deepEqual(list(kind).models, [`${kind}-b`, `${kind}-a`, `${kind}-c`]);
  for (const kind of kinds) assert.equal(typeof list(kind).onConfigure, "function");
});

test("shared AI model selection normalizes options without replacing unavailable values", () => {
  const fixture = modelPickerFixture();
  let tree = fixture.render();
  const closedNodes = descendants(tree);
  assert.equal(tree.type, "ModelSelector");
  assert.deepEqual(closedNodes.filter(node => node.type === "ModelSelectorItem"), []);
  assert.equal(closedNodes.find(node => node.type === "ModelSelectorName").props.children, "image-a");
  tree.props.onOpenChange(true);
  const nodes = descendants(fixture.render());
  assert.deepEqual(nodes.filter(node => node.type === "ModelSelectorItem").map(node => node.props.value), ["image-a", "image-b"]);
  assert.equal(nodes.find(node => node.type === "ModelSelectorItem").props["data-checked"], true);
  assert.equal(nodes.find(node => node.type === "Button").props.disabled, false);
  const empty = descendants(fixture.render({ options: [] }));
  assert.equal(empty.find(node => node.type === "Button").props.disabled, true);
  assert.equal(empty.find(node => node.type === "ModelSelectorName").props.children, "暂无可用模型");
  const missing = descendants(fixture.render({ value: "removed-model" }));
  assert.equal(missing.find(node => node.type === "ModelSelectorName").props.children, "选择模型");
  assert.equal(missing.some(node => node.type === "ModelSelectorItem" && node.props["data-checked"]), false);
  assert.deepEqual(fixture.changes, [], "rendering never silently changes the configured model");
});

test("choosing a model never publishes a notice before dispatch", () => {
  const fixture = modelPickerFixture({ priceKind: "image" });
  const select = value => {
    fixture.render().props.onOpenChange(true);
    descendants(fixture.render()).find(node => node.type === "ModelSelectorItem" && node.props.value === value).props.onSelect();
  };
  const commit = value => {
    fixture.render({ value });
    fixture.state.effects.forEach(effect => effect());
  };
  commit("image-a");
  select("image-a");
  commit("image-a");
  select("image-b");
  commit("image-a");
  commit("image-b");
  assert.deepEqual(fixture.notices, [], "loading, repeat picks, rejected changes and external updates are silent");
  select("image-b");
  commit("image-b");
  assert.deepEqual(fixture.notices, []);
});

test("AI model selection closes after selection and preserves disabled and dismissal boundaries", () => {
  const fixture = modelPickerFixture({ isModelDisabled: value => value === "image-a", priceKind: "image" });
  let tree = fixture.render();
  tree.props.onOpenChange(true);
  tree = fixture.render();
  assert.equal(tree.props.open, true);
  let items = descendants(tree).filter(node => node.type === "ModelSelectorItem");
  assert.equal(items.length, 2);
  items[0].props.onSelect();
  assert.deepEqual(fixture.changes, []);
  assert.equal(fixture.render().props.open, true);
  items[1].props.onSelect();
  assert.deepEqual(fixture.changes, ["image-b"]);
  assert.equal(fixture.render().props.open, false);
  assert.deepEqual(fixture.openings, [true, false]);
  tree = fixture.render({ disabled: true });
  tree.props.onOpenChange(true);
  items = descendants(tree).filter(node => node.type === "ModelSelectorItem");
  assert.deepEqual(items, []);
  assert.deepEqual(fixture.changes, ["image-b"]);
  assert.equal(fixture.render({ disabled: true }).props.open, false);
  tree = fixture.render();
  assert.ok(!descendants(tree).some(node => node.props?.children === "报价 image-b"));
  tree.props.onOpenChange(true);
  assert.ok(descendants(fixture.render()).some(node => node.props?.children === "报价 image-b"));
});

test("AI model selector keeps accessible naming and search in the anchored popover", () => {
  const { ModelSelectorContent } = loadSource("../src/components/ai-elements/model-selector.tsx");
  const tree = ModelSelectorContent({ title: "图片模型", children: "search and options" });
  const nodes = descendants(tree);
  assert.equal(tree.type, "PopoverContent");
  assert.equal(tree.props["aria-label"], "图片模型");
  assert.ok(nodes.some(node => node.type === "Command" && node.props.children === "search and options"));
});

test("AI suggestions return the original prompt once and respect disabled state", () => {
  const { Suggestion } = loadSource("../src/components/ai-elements/suggestion.tsx");
  const prompts = [];
  const props = { suggestion: "保留原始提示词", onClick: prompt => prompts.push(prompt) };
  const button = Suggestion(props);
  assert.equal(button.props.type, "button");
  assert.equal(button.props.children, props.suggestion);
  button.props.onClick();
  Suggestion({ ...props, disabled: true }).props.onClick();
  assert.deepEqual(prompts, [props.suggestion]);
});

test("agent asset menu hands focus to the selected action and keeps cancellation focus unchanged", () => {
  for (const action of ["upload", "assets"]) {
    const state = hooks();
    const { CanvasAgentAssetMenu } = loadSource("../src/app/canvas/canvas-agent-composer.tsx", { react: state.react });
    const calls = [];
    const root = state.render(CanvasAgentAssetMenu, { disabled: false, onUpload: () => calls.push("upload"), onOpenAssets: () => calls.push("assets") });
    const nodes = descendants(root);
    const content = nodes.find(node => node.type === "DropdownMenuContent");
    const cancelled = event();
    content.props.onCloseAutoFocus(cancelled);
    assert.equal(cancelled.defaultPrevented, false);
    const items = nodes.filter(node => node.type === "DropdownMenuItem");
    items[action === "upload" ? 0 : 1].props.onSelect();
    const selected = event();
    content.props.onCloseAutoFocus(selected);
    assert.equal(selected.defaultPrevented, true);
    assert.deepEqual(calls, [action]);
    root.props.onOpenChange(true);
    const reopened = event();
    content.props.onCloseAutoFocus(reopened);
    assert.equal(reopened.defaultPrevented, false);
  }
});

test("shared mention picker preserves the caret, rejects duplicate selection and lets outside focus move", () => {
  class Target { contains(target) { return target === this; } }
  const state = hooks();
  const { CanvasMentionMenu } = loadSource("../src/app/canvas/canvas-mention-menu.tsx", {
    react: state.react,
  }, { Node: Target });
  const boundary = {};
  const editor = new Target();
  editor.ownerDocument = { activeElement: editor };
  editor.closest = () => boundary;
  const anchor = { x: 25, y: 50 };
  const items = [{ id: "one" }, { id: "two" }];
  const selected = [], moved = [];
  let closed = 0;
  const root = state.render(CanvasMentionMenu, {
    editor, getAnchorRect: () => anchor, items, activeIndex: 1,
    getKey: item => item.id, renderItem: item => item.id,
    onSelect: item => selected.push(item), onClose: () => closed++,
    onActiveIndexChange: index => moved.push(index),
  });
  const nodes = descendants(root);
  const position = nodes.find(node => node.type === "PopoverAnchor").props.virtualRef.current;
  assert.equal(position.contextElement, editor);
  assert.equal(position.getBoundingClientRect(), anchor);
  const surface = nodes.find(node => node.type === "PopoverContent");
  assert.equal(surface.props.collisionBoundary, boundary);
  const pointer = { ...event(), stopPropagation() {} };
  surface.props.onPointerDown(pointer);
  assert.equal(pointer.defaultPrevented, true, "clicking options must preserve the editor selection");
  const inputInteraction = event(editor);
  surface.props.onInteractOutside(inputInteraction);
  assert.equal(inputInteraction.defaultPrevented, true, "typing in the anchor must not dismiss the picker");
  const outsideInteraction = event(new Target());
  surface.props.onInteractOutside(outsideInteraction);
  assert.equal(outsideInteraction.defaultPrevented, false);
  const closeFocus = event();
  surface.props.onCloseAutoFocus(closeFocus);
  assert.equal(closeFocus.defaultPrevented, true, "dismissal must not steal focus from a clicked outside control");
  const escape = event(editor, editor, "Escape");
  surface.props.onEscapeKeyDown(escape);
  assert.equal(escape.defaultPrevented, true, "the editor handles Escape before Radix can clear its state");
  editor.ownerDocument.activeElement = null;
  const menuEscape = event();
  surface.props.onEscapeKeyDown(menuEscape);
  assert.equal(menuEscape.defaultPrevented, false, "Escape outside the editor retains the primitive's dismissal");
  const command = nodes.find(node => node.type === "Command");
  assert.equal(command.props.shouldFilter, false, "retain the domain's candidate filtering");
  assert.equal(command.props.value, "two");
  command.props.onValueChange("one");
  command.props.onValueChange("missing");
  assert.deepEqual(moved, [0]);
  const option = nodes.filter(node => node.type === "CommandItem")[1];
  let scrolled = 0;
  option.props.ref.current = { scrollIntoView: () => scrolled++ };
  for (const effect of state.effects) effect();
  assert.equal(scrolled, 1, "keyboard selection stays visible without moving editor focus");
  option.props.onSelect();
  option.props.onSelect();
  assert.deepEqual(selected, [items[1]]);
  root.props.onOpenChange(true);
  root.props.onOpenChange(false);
  assert.equal(closed, 1);
});

test("resource mention keyboard navigation stays in the editor and respects IME", () => {
  const state = hooks();
  const { CanvasResourceMentionTextarea } = loadSource("../src/app/canvas/canvas-resource-mention-textarea.tsx", {
    react: state.react,
    "@/app/canvas/canvas-resource-mentions": {
      findCanvasResourceMention: () => ({ start: 0, query: "" }),
      filterCanvasResourceMentions: mention => mention ? [{ id: "reference", active: true }] : [],
    },
  });
  const props = { value: "@", references: [], onChange() {} };
  let input = descendants(state.render(CanvasResourceMentionTextarea, props)).find(node => node.type === "InputGroupTextarea");
  input.props.onChange({ target: { value: "@", selectionStart: 1 } });
  input = descendants(state.render(CanvasResourceMentionTextarea, props)).find(node => node.type === "InputGroupTextarea");
  for (const key of ["ArrowDown", "ArrowUp", "Escape"]) {
    let stopped = false;
    const pressed = { ...event({}, {}, key), nativeEvent: {}, stopPropagation() { stopped = true; } };
    input.props.onKeyDown(pressed);
    assert.equal(pressed.defaultPrevented, true);
    assert.equal(stopped, true, `${key} must not reach the enclosing canvas or dialog`);
  }
  const composing = { ...event({}, {}, "Enter"), nativeEvent: { isComposing: true } };
  input.props.onKeyDown(composing);
  assert.equal(composing.defaultPrevented, false);
});

test("returning to a mention editor cannot be dismissed by an earlier blur", () => {
  const state = hooks();
  const delayed = [];
  const { CanvasResourceMentionTextarea } = loadSource("../src/app/canvas/canvas-resource-mention-textarea.tsx", {
    react: state.react,
    "@/app/canvas/canvas-resource-mentions": {
      findCanvasResourceMention: () => ({ start: 0, query: "" }),
      filterCanvasResourceMentions: mention => mention ? [{ id: "reference", active: true }] : [],
    },
  }, { window: { setTimeout: callback => delayed.push(callback) } });
  const props = { value: "@", references: [], onChange() {} };
  const input = descendants(state.render(CanvasResourceMentionTextarea, props)).find(node => node.type === "InputGroupTextarea");
  input.props.ref({});
  input.props.onBlur({});
  input.props.onChange({ target: { value: "@", selectionStart: 1 } });
  for (const callback of delayed) callback();
  assert.equal(descendants(state.render(CanvasResourceMentionTextarea, props)).some(node => node.type === "CanvasMentionMenu"), true);
});

test("closing a composer mention cancels a pending caret update", () => {
  const state = hooks();
  const frames = new Map();
  let nextFrame = 0;
  const { CanvasConfigComposer } = loadSource("../src/app/canvas/canvas-config-composer.tsx", {
    react: state.react,
    "./use-contenteditable-reference-targets": { useContentEditableReferenceTargets: () => [] },
    "@/app/canvas/canvas-contenteditable": {
      serializeContentEditable: () => "@",
      contentEditableTextBeforeCaret: () => "@",
      getContentEditableMentionKeyAction: key => key === "Escape" ? { type: "close" } : null,
    },
    "@/app/canvas/canvas-config-inputs": canvasConfigInputs,
  }, {
    requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  const props = { node: { prompt: "@" }, inputs: [], referenceCandidates: [{ nodeID: "one", title: "测试" }], onComposerChange() {} };
  let nodes = descendants(state.render(CanvasConfigComposer, props));
  let editor = nodes.find(node => node.props?.contentEditable);
  editor.props.ref.current = {};
  editor.props.onInput();
  nodes = descendants(state.render(CanvasConfigComposer, props));
  editor = nodes.find(node => node.props?.contentEditable);
  editor.props.onKeyDown({ ...event({}, {}, "ArrowRight"), nativeEvent: {}, stopPropagation() {} });
  editor.props.onKeyDown({ ...event({}, {}, "Escape"), nativeEvent: {}, stopPropagation() {} });
  for (const callback of frames.values()) callback();
  assert.equal(descendants(state.render(CanvasConfigComposer, props)).some(node => node.type === "CanvasMentionMenu"), false);
});

test("config mention selection inserts a serialized token at the caret before connecting its node", () => {
  const state = hooks();
  const calls = [];
  const input = { nodeID: "image-one", type: "image", title: "参考图片" };
  const editor = { childNodes: [{ textContent: "前缀 " }, { textContent: " 后缀" }], contains: target => target === editor };
  const range = {
    commonAncestorContainer: editor,
    insertNode: fragment => editor.childNodes.splice(1, 0, ...fragment.childNodes),
    setStartAfter(node) { assert.equal(node.textContent, " "); },
    collapse(value) { assert.equal(value, true); },
  };
  const selection = { rangeCount: 1, getRangeAt: () => range, removeAllRanges() {}, addRange: next => assert.equal(next, range) };
  const { CanvasConfigComposer } = loadSource("../src/app/canvas/canvas-config-composer.tsx", {
    react: state.react,
    "./use-contenteditable-reference-targets": { useContentEditableReferenceTargets: () => [] },
    "@/app/canvas/canvas-contenteditable": {
      removeActiveContentEditableMention: () => calls.push("remove mention"),
      contentEditableTextBeforeCaret: () => "@图片",
      serializeContentEditable: (node, reference) => node.childNodes.map(child => child.textContent ?? reference(child)).join(""),
    },
    "@/app/canvas/canvas-config-inputs": canvasConfigInputs,
  }, {
    window: { getSelection: () => selection },
    document: {
      createElement: () => ({ tagName: "SPAN", dataset: {} }),
      createTextNode: textContent => ({ textContent }),
      createDocumentFragment: () => ({ childNodes: [], append(...nodes) { this.childNodes.push(...nodes); } }),
    },
  });
  const props = { node: { prompt: "前缀 @图片 后缀" }, inputs: [], referenceCandidates: [input], onComposerChange: value => calls.push(value), onReferenceSelect: id => calls.push(id) };
  let tree = state.render(CanvasConfigComposer, props);
  const inputElement = descendants(tree).find(node => node.props?.contentEditable);
  inputElement.props.ref.current = editor;
  inputElement.props.onInput();
  tree = state.render(CanvasConfigComposer, props);
  calls.length = 0;
  descendants(tree).find(node => node.type === "CanvasMentionMenu").props.onSelect(input);
  assert.deepEqual(calls, ["remove mention", "前缀 @[node:image-one]  后缀", "image-one"]);
  assert.equal(editor.childNodes[1].dataset.referenceNodeId, "image-one");
  assert.equal(editor.childNodes[1].contentEditable, "false");
});

test("Agent prompt placeholder hides while editing and returns after an empty blur", () => {
  const state = hooks();
  const { CanvasAgentPromptChipInput } = loadSource("../src/app/canvas/canvas-agent-prompt-chip-input.tsx", {
    react: state.react,
    "./use-contenteditable-reference-targets": { useContentEditableReferenceTargets: () => [] },
  });
  const props = { value: "", references: [], onChange() {}, placeholder: "Describe your task" };
  const render = () => state.render(CanvasAgentPromptChipInput, props);
  const placeholder = tree => descendants(tree).find(node => node.props?.children === props.placeholder);
  const editor = tree => descendants(tree).find(node => node.props?.contentEditable);
  let tree = render();
  assert.ok(placeholder(tree));
  editor(tree).props.onFocus();
  tree = render();
  assert.equal(placeholder(tree), undefined);
  editor(tree).props.onBlur();
  tree = render();
  assert.ok(placeholder(tree));
  props.value = "Keep this draft";
  assert.equal(placeholder(render()), undefined);
});

test("pending references neither duplicate committed tokens nor revive unavailable nodes", () => {
  const state = hooks();
  const layouts = [];
  const references = [
    { id: "image", nodeID: "image", kind: "image", label: "图片1", active: true },
    { id: "audio", nodeID: "audio", kind: "audio", label: "音频1", active: true },
    { id: "gone", nodeID: "gone", kind: "text", label: "文本1", active: false },
  ];
  const committed = { dataset: { refNodeId: "image" } };
  const nodes = [committed];
  const editor = { querySelectorAll: selector => selector.includes("data-pending-reference") ? [] : nodes };
  const { CanvasAgentPromptChipInput } = loadSource("../src/app/canvas/canvas-agent-prompt-chip-input.tsx", {
    react: { ...state.react, useLayoutEffect: (effect, dependencies) => layouts.push({ effect, dependencies }) },
    "./use-contenteditable-reference-targets": { useContentEditableReferenceTargets: () => [] },
    "@/app/canvas/canvas-contenteditable": { appendContentEditableInline: (_, ...children) => nodes.push(...children.filter(child => child.dataset)) },
  }, {
    document: { createElement: () => ({ dataset: {} }), createTextNode: textContent => ({ textContent }) },
  });
  const tree = state.render(CanvasAgentPromptChipInput, { value: "", references, pendingReferences: references, onChange() {} });
  descendants(tree).find(node => node.props?.contentEditable).props.ref.current = editor;
  layouts.find(item => item.dependencies[0] === references).effect();
  assert.deepEqual(nodes.map(node => node.dataset.refNodeId), ["image", "audio"]);
  assert.equal(nodes[1].dataset.pendingReference, "true");
});

test("unchanged pending references keep their editor nodes across unrelated renders", () => {
  const state = hooks();
  const layouts = [];
  const reference = { id: "image", nodeID: "image", kind: "image", label: "图片1", title: "参考图", active: true };
  const chip = { dataset: { refNodeId: "image", refLabel: "图片1", tooltip: "参考图", pendingReference: "true" }, remove() { throw new Error("unchanged chip was removed"); } };
  const editor = { querySelectorAll: () => [chip] };
  const { CanvasAgentPromptChipInput } = loadSource("../src/app/canvas/canvas-agent-prompt-chip-input.tsx", {
    react: { ...state.react, useLayoutEffect: (effect, dependencies) => layouts.push({ effect, dependencies }) },
    "./use-contenteditable-reference-targets": { useContentEditableReferenceTargets: () => [] },
  });
  const pending = [reference];
  const tree = state.render(CanvasAgentPromptChipInput, { value: "", references: [reference], pendingReferences: pending, onChange() {} });
  descendants(tree).find(node => node.props?.contentEditable).props.ref.current = editor;
  layouts.find(item => item.dependencies[0] === pending).effect();
  assert.equal(editor.querySelectorAll()[0], chip);
});

test("changed pending references replace stale labels and remove deselected chips", () => {
  const state = hooks();
  const layouts = [];
  const chips = [];
  const makeChip = dataset => ({ dataset, remove() { chips.splice(chips.indexOf(this), 1); } });
  chips.push(makeChip({ refNodeId: "image", refLabel: "旧标签", tooltip: "旧标题", pendingReference: "true" }));
  chips.push(makeChip({ refNodeId: "removed", refLabel: "文本", pendingReference: "true" }));
  const editor = { querySelectorAll: () => chips, scrollHeight: 10 };
  const reference = { id: "image", nodeID: "image", kind: "image", label: "新标签", title: "新标题", active: true };
  const pending = [reference];
  const { CanvasAgentPromptChipInput } = loadSource("../src/app/canvas/canvas-agent-prompt-chip-input.tsx", {
    react: { ...state.react, useLayoutEffect: (effect, dependencies) => layouts.push({ effect, dependencies }) },
    "./use-contenteditable-reference-targets": { useContentEditableReferenceTargets: () => [] },
    "@/app/canvas/canvas-contenteditable": { appendContentEditableInline: (_, ...nodes) => chips.push(...nodes.filter(node => node.dataset)) },
  }, {
    Node: { TEXT_NODE: 3 },
    document: { createElement: () => makeChip({}), createTextNode: textContent => ({ textContent }) },
  });
  const tree = state.render(CanvasAgentPromptChipInput, { value: "", references: [reference], pendingReferences: pending, onChange() {} });
  descendants(tree).find(node => node.props?.contentEditable).props.ref.current = editor;
  layouts.find(item => item.dependencies[0] === pending).effect();
  assert.deepEqual(chips.map(chip => ({ ...chip.dataset })), [{ refNodeId: "image", refLabel: "新标签", tooltip: "新标题", pendingReference: "true" }]);
});

test("reference portals follow editor token changes and release their observer on unmount", () => {
  const state = hooks();
  let update, cleanup, observed, mounted = false, disconnected = 0;
  const first = {}, second = {};
  let targets = [first];
  const editor = { querySelectorAll: selector => { assert.equal(selector, "[data-ref-node-id]"); return targets; } };
  const ref = { current: editor };
  const { useContentEditableReferenceTargets } = loadSource("../src/app/canvas/use-contenteditable-reference-targets.ts", {
    react: { ...state.react, useLayoutEffect: effect => { if (!mounted) { mounted = true; cleanup = effect(); } } },
  }, {
    MutationObserver: class {
      constructor(callback) { update = callback; }
      observe(target, options) { observed = { target, options }; }
      disconnect() { disconnected++; }
    },
  });
  const render = () => state.render(() => useContentEditableReferenceTargets(ref, "[data-ref-node-id]"));
  render();
  assert.equal(observed.target, editor);
  assert.equal(observed.options.childList, true);
  assert.equal(observed.options.subtree, true);
  let result = render();
  assert.equal(result[0], first);
  update();
  assert.equal(render(), result, "rendering controls inside a token must not cause a portal update loop");
  targets = [first, second]; update();
  result = render();
  assert.equal(result[1], second);
  targets = [second]; update();
  result = render();
  assert.equal(result.length, 1);
  assert.equal(result[0], second);
  targets = []; update();
  assert.equal(render().length, 0);
  cleanup();
  assert.equal(disconnected, 1);
});

test("attachment controls keep their keyboard actions out of the prompt submission handler", () => {
  const { CanvasAgentAttachmentChip } = loadSource("../src/app/canvas/canvas-agent-attachments.tsx");
  const calls = [];
  const tree = CanvasAgentAttachmentChip({ attachment: { id: "image", title: "图片1", type: "image", url: "/isolated.png" }, onPreview: url => calls.push(url) });
  let stopped = 0;
  tree.props.onKeyDown({ stopPropagation: () => stopped++ });
  const trigger = descendants(tree).find(node => node.type === "AttachmentTrigger");
  trigger.props.onClick({ stopPropagation: () => stopped++ });
  assert.equal(stopped, 2);
  assert.deepEqual(calls, ["/isolated.png"]);
});

test("shared sliders give every focusable thumb its accessible name, description and value text", () => {
  const { Slider } = loadSource("../src/components/ui/slider.tsx", {
    react: { useMemo: (create) => create() },
    "radix-ui": { Slider: { Root: "SliderRoot", Track: "SliderTrack", Range: "SliderRange", Thumb: "SliderThumb" } },
  });
  for (const value of [[2], [1, 3]]) {
    const root = Slider({ value, "aria-label": "视频时长", "aria-labelledby": "duration-label", "aria-describedby": "duration-hint", "aria-valuetext": "2 秒" });
    const thumbs = descendants(root).filter(node => node.type === "SliderThumb");
    assert.equal(thumbs.length, value.length);
    for (const thumb of thumbs) {
      assert.equal(thumb.props["aria-label"], "视频时长");
      assert.equal(thumb.props["aria-labelledby"], "duration-label");
      assert.equal(thumb.props["aria-describedby"], "duration-hint");
      assert.equal(thumb.props["aria-valuetext"], "2 秒");
    }
    assert.equal(root.props["aria-valuetext"], undefined, "value text belongs to the slider control, not its layout wrapper");
  }
});

test("canvas context actions preserve their focus origin before unmounting the selected menu", async () => {
  const state = hooks();
  const calls = [];
  const { CanvasRightClickMenu } = loadSource("../src/app/canvas/page.tsx", {
    react: { ...state.react, lazy: () => null },
    "@/app/canvas/canvas-node-specs": canvasNodeSpecs,
  }, {
    document: { getElementById: id => ({ focus: () => calls.push(["focus", id]) }) },
  }, "\nexport { CanvasRightClickMenu };\n");
  for (const type of ["canvas", "node"]) {
    calls.length = 0;
    const tree = state.render(CanvasRightClickMenu, {
      disabledModules: [],
      triggerID: "canvas-trigger",
      menu: { type },
      onClear: () => calls.push(["dialog", "clear"]),
      onInfo: () => calls.push(["dialog", "info"]),
      onClose() {},
    });
    const item = descendants(tree).find(node => node.type === "ContextMenuItem" && [node.props.children].flat().includes(type === "canvas" ? "清空当前画布" : "节点详情"));
    assert.ok(item);
    item.props.onSelect();
    assert.deepEqual(calls, [["focus", "canvas-trigger"], ["dialog", type === "canvas" ? "clear" : "info"]]);
  }
});

test("dialogs opened from a menu return focus to the persistent menu trigger", () => {
  class Target {
    isConnected = true;
    calls = 0;
    menu = null;
    closest() { return this.menu; }
    focus() { this.calls++; }
  }
  const state = hooks();
  const trigger = new Target(), item = new Target(), dialog = new Target();
  item.menu = { getAttribute: name => name === "aria-labelledby" ? "menu-trigger" : null };
  dialog.ownerDocument = { activeElement: item, body: {}, getElementById: id => id === "menu-trigger" ? trigger : null };
  const { DialogContent } = loadSource("../src/components/ui/dialog.tsx", {
    react: state.react,
    "@/lib/use-overlay-layer": { useOverlayLayer: () => 200, OverlayLayerProvider: "OverlayLayerProvider" },
    "radix-ui": { Dialog: { Content: "DialogPrimitive.Content", Close: "DialogPrimitive.Close" } },
  }, { HTMLElement: Target });
  const content = descendants(state.render(DialogContent)).find(node => node.type === "DialogPrimitive.Content");
  content.props.onOpenAutoFocus(event(dialog, dialog));
  item.isConnected = false;
  content.props.onCloseAutoFocus(event(dialog, dialog));
  assert.equal(trigger.calls, 1);
  assert.equal(item.calls, 0);
});

test("shared dialogs restore focus for controlled openings and respect caller focus ownership", () => {
  class FocusTarget {
    isConnected = true;
    calls = 0;
    closest() { return null; }
    focus() { this.calls++; }
  }
  for (const closePrevented of [false, true]) {
    for (const sourceKind of ["element", "disconnected", "body"]) {
      const state = hooks();
      const source = new FocusTarget();
      const connected = sourceKind !== "disconnected";
      source.isConnected = connected;
      const target = new FocusTarget();
      target.ownerDocument = { activeElement: source, body: sourceKind === "body" ? source : {} };
      const { DialogContent } = loadSource("../src/components/ui/dialog.tsx", {
        react: state.react,
        "@/lib/use-overlay-layer": { useOverlayLayer: () => 200, OverlayLayerProvider: "OverlayLayerProvider" },
        "radix-ui": { Dialog: { Content: "DialogPrimitive.Content", Close: "DialogPrimitive.Close" } },
      }, { HTMLElement: FocusTarget });
      let closeCalls = 0;
      const nodes = descendants(state.render(DialogContent, {
        onCloseAutoFocus: e => { closeCalls++; if (closePrevented) e.preventDefault(); },
      }));
      const content = nodes.find(node => node.type === "DialogPrimitive.Content");
      content.props.onOpenAutoFocus(event(target, target));
      assert.equal(target.calls, 1, "opening focuses the dialog surface");
      const close = event(target, target);
      content.props.onCloseAutoFocus(close);
      assert.equal(closeCalls, 1);
      const restored = sourceKind === "element" && !closePrevented;
      assert.equal(source.calls, restored ? 1 : 0);
      assert.equal(close.defaultPrevented, closePrevented || sourceKind === "element");
    }
  }
});

test("canvas video preview preserves keyboard activation of its nested controls", () => {
  const state = hooks();
  const { CanvasVideoPreview } = loadSource("../src/app/canvas/canvas-video-player.tsx", {
    react: state.react,
    "@/app/canvas/canvas-video-time": { formatCanvasVideoTime: () => "0:00" },
  });
  const nodes = descendants(state.render(CanvasVideoPreview, { src: "/test.mp4", title: "测试视频", onClose() {}, onDownload() {} }));
  const handlers = nodes.flatMap(node => [node.props?.onKeyDownCapture, node.props?.onKeyDown]).filter(Boolean);
  const button = {};
  for (const handler of handlers) {
    const key = { ...event(button, {}, " "), code: "Space", stopPropagation() {} };
    handler(key);
    assert.equal(key.defaultPrevented, false, "Space on a button or slider must keep its own behavior");
  }
});

test("canvas video preview closes once and keeps playback shortcuts on the media surface", () => {
  const state = hooks();
  const { CanvasVideoPreview } = loadSource("../src/app/canvas/canvas-video-player.tsx", {
    react: state.react,
    "@/app/canvas/canvas-video-time": { formatCanvasVideoTime: () => "0:00" },
  });
  let closed = 0, played = 0, paused = 0, downloaded = 0;
  const tree = state.render(CanvasVideoPreview, { src: "/test.mp4", title: "测试视频", onClose: () => closed++, onDownload: () => downloaded++ });
  const nodes = descendants(tree);
  assert.equal(tree.type, "Dialog");
  tree.props.onOpenChange(true);
  assert.equal(closed, 0);
  tree.props.onOpenChange(false);
  assert.equal(closed, 1);
  const video = { paused: true, play() { played++; }, pause() { paused++; } };
  nodes.find(node => node.type === "video").props.ref.current = video;
  const content = nodes.find(node => node.type === "DialogContent");
  for (const target of [content, video]) {
    const key = { ...event(target, content, " "), code: "Space", stopPropagation() {} };
    content.props.onKeyDown(key);
    assert.equal(key.defaultPrevented, true);
  }
  assert.equal(played, 2);
  video.paused = false;
  content.props.onKeyDown({ ...event(video, content, " "), code: "Space", stopPropagation() {} });
  assert.equal(paused, 1);
  nodes.find(node => node.props?.["aria-label"] === "下载视频").props.onClick();
  assert.equal(downloaded, 1);
});

test("canvas image parameter variants preserve model selection, visibility and count limits", () => {
  const changes = [];
  const { CanvasImageParameterPopover } = loadSource("../src/app/canvas/canvas-image-parameters.tsx", {
    "@/lib/image-options": imageOptions,
    "@/app/canvas/canvas-image-parameter-defaults": { defaultCanvasImageParameters: () => ({ generation_count: 1 }) },
    "@/lib/api": { imageOutputCountLimit: model => model === "limited" ? 1 : 15 },
  });
  const props = { node: { generation_model: " limited ", generation_count: 9 }, imageModel: "base", imageModels: [" limited ", "limited", "base", ""], onChange: patch => changes.push(patch) };
  const tree = CanvasImageParameterPopover(props);
  assert.equal(tree.type, "CanvasParameterPopover");
  const nodes = descendants(tree);
  const models = nodes.find(node => node.type === "ModelPicker");
  assert.equal(models.props.value, "limited");
  assert.deepEqual(Array.from(models.props.options), ["limited", "base"]);
  assert.equal(nodes.find(node => node.type === "ImageSettingsPanel").props.value.count, 1);
  models.props.onValueChange("base");
  assert.equal(changes[0].generation_model, "base");
  const expanded = descendants(CanvasImageParameterPopover({ ...props, expanded: true, showModel: false, showSize: false }));
  assert.equal(expanded.some(node => node.type === "CanvasParameterPopover" || node.type === "ModelPicker"), false);
  assert.equal(expanded.find(node => node.type === "ImageSettingsPanel").props.showSize, false);
  const unavailable = descendants(CanvasImageParameterPopover({ ...props, imageModels: [] })).find(node => node.type === "ModelPicker");
  assert.deepEqual(Array.from(unavailable.props.options), []);
});

test("canvas image parameter changes keep custom dimensions stable while typing", () => {
  const changes = [];
  const { CanvasImageParameterPopover } = loadSource("../src/app/canvas/canvas-image-parameters.tsx", {
    "@/lib/image-options": imageOptions,
    "@/app/canvas/canvas-image-parameter-defaults": { defaultCanvasImageParameters: () => ({ generation_count: 1 }) },
    "@/lib/api": { imageOutputCountLimit: () => 15, supportsImageOutputCompression },
  });
  const tree = CanvasImageParameterPopover({ node: { generation_output_format: "webp", generation_output_compression: 0, generation_size: "1000x800", generation_snap_to_multiple_16: true }, imageModel: "base", onChange: patch => changes.push(patch) });
  const settings = descendants(tree).find(node => node.type === "ImageSettingsPanel");
  settings.props.onChange({ mode: "custom", customWidth: "1001", customHeight: "801" });
  assert.equal(changes[0].generation_size, "1001x801");
  assert.equal(changes[0].generation_snap_to_multiple_16, true);
  settings.props.onChange({ mode: "auto" });
  assert.equal(changes[1].generation_size, "");
  assert.equal(changes[0].generation_output_compression, 0);
  settings.props.onChange({ outputFormat: "png" });
  assert.equal(changes[2].generation_output_compression, undefined);
});

test("canvas toolbars preserve media actions, disabled state and video overflow focus ownership", () => {
  for (const type of ["image", "video"]) {
    for (const busy of [false, true]) {
      const state = hooks();
      const calls = [];
      const { CanvasNodeQuickActions } = loadSource("../src/app/canvas/canvas-node-actions-panel.tsx", { react: state.react, "./canvas-node-specs": canvasNodeSpecs });
      const nodes = descendants(state.render(CanvasNodeQuickActions, {
        node: { type, url: "/fixture", prompt: "test" }, busy, uploading: false, imageEditingSupported: true,
        onImageOperation: action => calls.push(action), onMediaOperation: action => calls.push(action),
        onVideoEdit: () => calls.push("edit-video"),
        onToggleFreeResize() {}, onReversePrompt() {}, onUpload() {},
      }));
      if (type === "image") {
        const tools = nodes.find(node => node.type === "CanvasImageToolbar").props.tools;
        const split = tools.find(tool => tool.key === "split");
        assert.equal(split.disabled, busy);
        if (!busy) {
          split.onClick();
          assert.deepEqual(calls, ["split"]);
        }
        continue;
      }
      const edit = nodes.find(node => node.props?.["aria-label"] === "分段编辑");
      assert.equal(edit.props.disabled, busy);
      if (!busy) {
        edit.props.onClick();
        assert.equal(calls.pop(), "edit-video");
      }
      const items = nodes.filter(node => node.type === "DropdownMenuItem");
      assert.ok(items.length > 0);
      const action = items[0];
      assert.equal(action.props.disabled, busy);
      const content = nodes.find(node => node.type === "DropdownMenuContent");
      const dismiss = event({});
      content.props.onCloseAutoFocus(dismiss);
      assert.equal(dismiss.defaultPrevented, false, "ordinary dismissal restores trigger focus");
      if (!busy) {
        action.props.onSelect();
        assert.deepEqual(calls, ["frame-first"]);
        const selected = event({});
        content.props.onCloseAutoFocus(selected);
        assert.equal(selected.defaultPrevented, true, "a selected action keeps control of its new dialog");
      }
    }
  }
});

test("panorama initialization cancels a discarded mount before creating a viewer", () => {
  const state = hooks();
  const frames = new Map(), viewers = [];
  let frameID = 0;
  class Viewer {
    listeners = new Map();
    destroyed = 0;
    constructor(options) { this.container = options.container; viewers.push(this); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    removeEventListener(name) { this.listeners.delete(name); }
    destroy() { this.destroyed++; }
  }
  const { PanoramaSurface } = loadSource("../src/app/canvas/canvas-panorama-viewer.tsx", {
    react: state.react,
    "@photo-sphere-viewer/core": { SYSTEM: { load() {} }, Viewer },
  }, {
    requestAnimationFrame: callback => { frames.set(++frameID, callback); return frameID; },
    cancelAnimationFrame: id => frames.delete(id),
  }, "\nexport { PanoramaSurface };\n");
  const props = { src: "/panorama.png", alt: "全景", proxyGeneratedPanorama: false, viewerEntry: { setActive() {} } };
  const nodes = descendants(state.render(PanoramaSurface, props));
  const container = { querySelector: () => null, replaceChildren() {} };
  nodes.find(node => node.props?.ref).props.ref.current = container;
  const discard = state.effects[0]();
  assert.equal(viewers.length, 0, "setup must not start a request before a discarded mount can clean up");
  assert.equal(frames.size, 1);
  discard();
  assert.equal(frames.size, 0);
  state.render(PanoramaSurface, props);
  const cleanup = state.effects[0]();
  const callback = [...frames.values()][0];
  callback();
  assert.equal(viewers.length, 1);
  viewers[0].listeners.get("ready")();
  assert.equal(descendants(state.render(PanoramaSurface, props)).some(node => node.type === "LoadingState"), false);
  cleanup();
  assert.equal(viewers[0].destroyed, 1);
  assert.equal(viewers[0].listeners.size, 0);
});

test("desktop CSP permits only the current fixed Radix viewport stylesheet without enabling inline scripts or network connections", () => {
  const markup = renderToStaticMarkup(createElement(ScrollArea, {}, "Viewport"));
  const styles = [...markup.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(match => match[1]);
  assert.equal(styles.length, 1);
  const hash = createHash("sha256").update(styles[0]).digest("base64");
  const html = readFileSync(new URL("../src/desktop/index.html", import.meta.url), "utf8");
  assert.ok(html.includes(`style-src 'self' 'sha256-${hash}'`));
  assert.ok(html.includes("script-src 'self';"));
  assert.ok(html.includes("connect-src 'none';"));
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval/);
});

function desktopFixture(readSettings, connect) {
  const state = hooks();
  const { DesktopConnectionSettings } = loadSource("../src/desktop/settings.tsx", { react: state.react }, {
    Error,
    window: { desktopConnection: { settings: readSettings, connect }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) },
    document: { documentElement: { classList: { toggle() {} } } },
  });
  return { state, render: () => descendants(state.render(DesktopConnectionSettings)) };
}

const desktopSettings = { mode: "local", remoteURL: "https://canvas.example.test", needsPassword: true, dataDirectory: "C:/Users/test/AppData/chatgpt2api/runtime", statusMessage: "", development: false, connecting: false };

test("desktop connection fields follow local and remote mode without exposing hidden required inputs", async () => {
  const fixture = desktopFixture(async () => desktopSettings, () => Promise.resolve({ ok: true }));
  let nodes = fixture.render();
  assert.equal(nodes.find(node => node.props?.id === "connect").props.disabled, true);
  fixture.state.effects.forEach(effect => effect()); await flush();
  nodes = fixture.render();
  const password = nodes.find(node => node.type === "PasswordInput");
  assert.equal(password.props.required, true);
  assert.equal(password.props.minLength, 12);
  assert.equal(password.props.maxLength, 72);
  assert.equal(nodes.some(node => node.type === "Input" && node.props.type === "url"), false);
  nodes.find(node => node.type === "RadioGroup").props.onValueChange("remote");
  nodes = fixture.render();
  assert.equal(nodes.some(node => node.type === "PasswordInput"), false);
  const remote = nodes.find(node => node.type === "Input" && node.props.type === "url");
  assert.equal(remote.props.required, true);
  assert.equal(remote.props.value, desktopSettings.remoteURL);
});

test("desktop connection clears passwords, submits once and unlocks retry after a failure", async () => {
  let resolveConnect;
  const pending = new Promise(resolve => { resolveConnect = resolve; });
  const calls = [];
  const fixture = desktopFixture(async () => desktopSettings, input => { calls.push({ ...input }); return pending; });
  fixture.render(); fixture.state.effects.forEach(effect => effect()); await flush();
  let nodes = fixture.render();
  const password = { value: "isolated-test-password" };
  nodes.find(node => node.type === "PasswordInput").props.ref.current = password;
  const form = nodes.find(node => node.type === "form");
  form.props.onSubmit({ preventDefault() {} }); form.props.onSubmit({ preventDefault() {} });
  assert.equal(password.value, "");
  assert.deepEqual(calls, [{ mode: "local", remoteURL: "", adminPassword: "isolated-test-password" }]);
  nodes = fixture.render();
  assert.equal(nodes.find(node => node.type === "FieldSet").props.disabled, true);
  assert.equal(nodes.find(node => node.props?.id === "connect").props.disabled, true);
  resolveConnect({ ok: false, error: "受控连接失败" }); await flush();
  nodes = fixture.render();
  assert.equal(nodes.find(node => node.type === "FieldSet").props.disabled, false);
  assert.equal(nodes.find(node => node.type === "AlertDescription").props.children, "受控连接失败");
  assert.ok(nodes.find(node => node.props?.id === "connect").props.children.includes("重试连接"));
});

test("desktop settings read failure blocks connection until the settings retry succeeds", async () => {
  let calls = 0, reads = 0;
  const fixture = desktopFixture(async () => {
    if (++reads === 1) throw new Error("无法读取测试设置");
    return desktopSettings;
  }, async () => { calls++; return { ok: true }; });
  fixture.render(); fixture.state.effects.forEach(effect => effect()); await flush();
  let nodes = fixture.render();
  assert.equal(nodes.find(node => node.type === "AlertDescription").props.children, "无法读取测试设置");
  assert.equal(nodes.find(node => node.props?.id === "connect").props.disabled, true);
  nodes.find(node => node.type === "form").props.onSubmit({ preventDefault() {} });
  await flush(); assert.equal(calls, 0);
  nodes.find(node => node.type === "Button" && node.props.children?.includes("重试读取")).props.onClick();
  nodes = fixture.render();
  assert.equal(nodes.find(node => node.props?.id === "connect").props.disabled, true);
  fixture.state.effects.at(-1)(); await flush();
  nodes = fixture.render();
  assert.equal(reads, 2);
  assert.equal(nodes.find(node => node.props?.id === "connect").props.disabled, false);
  assert.equal(nodes.some(node => node.type === "AlertDescription"), false);
});

test("shared confirmations preserve content, busy dismissal and independent confirmation disabling", () => {
  const { ConfirmDialog } = loadSource("../src/components/ui/confirm-dialog.tsx");
  for (const busy of [false, true]) {
    for (const confirmDisabled of [false, true]) {
      const changes = [], confirmations = [];
      const content = { type: "Checkbox", props: { checked: true } };
      const tree = ConfirmDialog({
        open: true, title: "确认清理", description: "保留运行中任务", busy, confirmDisabled,
        confirmLabel: "仅清理记录", children: content,
        onOpenChange: value => changes.push(value), onConfirm: () => confirmations.push(true),
      });
      const nodes = descendants(tree);
      const body = nodes.find(node => node.type === "ScrollArea");
      assert.ok(descendants(body).some(node => node.type === "DialogTitle" && node.props.children === "确认清理"));
      assert.ok(descendants(body).some(node => node.type === "DialogDescription" && node.props.children === "保留运行中任务"));
      assert.ok(descendants(body).includes(content), "optional confirmation controls remain in the scrollable body");
      assert.equal(descendants(body).some(node => node.type === "DialogFooter"), false, "actions remain outside the scrolling body");
      assert.ok(nodes.includes(content));
      const buttons = nodes.filter(node => node.type === "Button");
      const confirm = buttons.at(-1), cancel = buttons[0];
      assert.equal(confirm.props.disabled, busy || confirmDisabled);
      assert.equal(cancel.props.disabled, busy);
      tree.props.onOpenChange(false);
      assert.deepEqual(changes, busy ? [] : [false]);
      if (!busy) cancel.props.onClick();
      if (!confirm.props.disabled) confirm.props.onClick();
      assert.deepEqual(confirmations, busy || confirmDisabled ? [] : [true]);
      assert.equal(nodes.filter(node => node.type === "Spinner").length, busy ? 1 : 0);
    }
  }
});

test("canvas project deletion uses shared confirmation while name edits retain validation", () => {
  const state = hooks(), changes = [];
  const { CanvasProjectDialog } = loadSource("../src/app/canvas/canvas-project-dialog.tsx", { react: state.react });
  const props = { open: true, mode: "delete", title: "品牌视觉", onOpenChange: () => {}, onConfirm: value => changes.push(value) };
  const confirmation = state.render(CanvasProjectDialog, props);
  assert.equal(confirmation.type, "ConfirmDialog");
  assert.equal(confirmation.props.destructive, true);
  assert.ok(confirmation.props.description.includes("品牌视觉"));
  confirmation.props.onConfirm();
  assert.deepEqual(changes, [undefined]);
  const edit = descendants(state.render(CanvasProjectDialog, { ...props, mode: "rename" }));
  const input = edit.find(node => node.type === "Input");
  input.props.onChange({ target: { value: "   " } });
  let submit = descendants(state.render(CanvasProjectDialog, { ...props, mode: "rename" })).find(node => node.type === "Button" && node.props.children === "保存");
  assert.equal(submit.props.disabled, true);
  input.props.onChange({ target: { value: "  新标题  " } });
  submit = descendants(state.render(CanvasProjectDialog, { ...props, mode: "rename" })).find(node => node.type === "Button" && node.props.children === "保存");
  assert.equal(submit.props.disabled, false);
  submit.props.onClick();
  assert.deepEqual(changes, [undefined, "新标题"]);
});

test("closed canvas project and engine dialogs skip forms while reopening and focus handoff still work", () => {
  const projectState = hooks(), confirmed = [];
  const { CanvasProjectDialog } = loadSource("../src/app/canvas/canvas-project-dialog.tsx", { react: projectState.react });
  const projectProps = { open: false, mode: "rename", title: "原画布", onOpenChange() {}, onConfirm: value => confirmed.push(value) };
  assert.equal(projectState.render(CanvasProjectDialog, projectProps), null);
  const renderProject = props => descendants(projectState.render(CanvasProjectDialog, props));
  renderProject({ ...projectProps, open: true });
  projectState.effects.forEach(effect => effect());
  let tree = renderProject({ ...projectProps, open: true });
  tree.find(node => node.type === "Input").props.onChange({ target: { value: "未提交草稿" } });
  assert.equal(projectState.render(CanvasProjectDialog, projectProps), null);
  renderProject({ ...projectProps, open: true, title: "外部新标题" });
  projectState.effects.forEach(effect => effect());
  tree = renderProject({ ...projectProps, open: true, title: "外部新标题" });
  assert.equal(tree.find(node => node.type === "Input").props.value, "外部新标题");
  tree.find(node => node.type === "Button" && node.props.children === "保存").props.onClick();
  assert.deepEqual(confirmed, ["外部新标题"]);
  assert.equal(projectState.render(CanvasProjectDialog, { ...projectProps, mode: "delete" }), null);

  const engineState = hooks(), modes = [];
  let configured = 0, focusPrevented = 0;
  const { CanvasAgentEnginePicker } = loadSource("../src/app/canvas/canvas-agent-engine-picker.tsx", { react: engineState.react });
  const engineProps = { mode: "native", disabled: false, connected: false, connecting: false, error: false, onModeChange: value => modes.push(value), onConfigure: () => configured++ };
  const renderEngine = props => descendants(engineState.render(CanvasAgentEnginePicker, props));
  tree = renderEngine(engineProps);
  assert.equal(tree.some(node => node.type === "ScrollArea"), false);
  tree.find(node => node.type === "Popover").props.onOpenChange(true);
  tree = renderEngine(engineProps);
  tree.filter(node => node.type === "Toggle")[1].props.onClick();
  assert.deepEqual(modes, ["codex"]);
  tree = renderEngine({ ...engineProps, mode: "codex", disabled: true, connecting: true });
  assert.ok(tree.filter(node => node.type === "Toggle").every(node => node.props.disabled));
  assert.ok(tree.some(node => node.type === "Spinner"));
  tree = renderEngine({ ...engineProps, mode: "codex", connected: true });
  tree.find(node => node.type === "Button" && node.props.variant === "secondary").props.onClick();
  assert.equal(configured, 0);
  tree = renderEngine({ ...engineProps, mode: "codex", connected: true });
  assert.equal(tree.some(node => node.type === "ScrollArea"), false);
  const afterClose = tree.find(node => node.type === "PopoverContent").props.onCloseAutoFocus;
  afterClose({ preventDefault() { focusPrevented++; } });
  afterClose({ preventDefault() { focusPrevented++; } });
  assert.equal(configured, 1);assert.equal(focusPrevented, 1);
  tree.find(node => node.type === "Popover").props.onOpenChange(true);
  tree = renderEngine({ ...engineProps, mode: "codex", error: true });
  assert.ok(tree.some(node => node.type === "Badge" && node.props.variant === "destructive"));
});

test("image ratios and resolution are independent and expose each supported ratio only once", () => {
  const { ImageSizePresetControls } = loadSource("../src/components/generation/image-size-preset-controls.tsx", {
    "@/lib/image-options": imageOptions,
  });
  let value = { mode: "ratio", aspectRatio: "16:9", resolution: "4k" };
  const render = (disabled = false, nativeRatio = false) => descendants(ImageSizePresetControls({
    value, ratios: imageOptions.REFERENCE_IMAGE_ASPECT_RATIOS, resolutions: ["1080p", "2k", "4k"], disabled, nativeRatio, upscale: false,
    onChange: patch => { value = { ...value, ...patch }; },
  }));
  for (const disabled of [false, true]) {
    const ratios = render(disabled).filter(item => item.type === "AspectRatioOptionButton");
    assert.deepEqual(ratios.map(item => item.props.ratio), ["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"]);
    assert.equal(ratios.filter(item => item.props.active).length, 1);
    assert.equal(ratios.find(item => item.props.active).props.ratio, "16:9");
    assert.ok(ratios.every(item => item.props.disabled === disabled));
    assert.equal(render(disabled).find(item => item.type === "ToggleGroup").props.disabled, disabled);
  }
  render().find(item => item.props.ratio === "9:16").props.onClick();
  assert.equal(imageOptions.buildImageSize(value), "2160x3840");
  render().find(item => item.type === "ToggleGroup").props.onValueChange("2k");
  assert.equal(imageOptions.buildImageSize(value), "1152x2048");
  render().find(item => item.type === "ToggleGroup").props.onValueChange("auto");
  assert.equal(imageOptions.buildImageSize(value), "1080x1920");
  render().find(item => item.type === "Toggle").props.onClick();
  assert.equal(value.mode, "auto");
  render(false, true).find(item => item.type === "ToggleGroup").props.onValueChange("2k");
  assert.equal(value.aspectRatio, "");
  assert.equal(value.resolution, "2k");
  assert.equal(value.mode, "ratio");
});

test("shared field labels target unique controls and exclude their editable values", () => {
  const render = (value) => renderToStaticMarkup(createElement("div", null,
    ...["Name", "Instructions"].map((label) => createElement(LabeledField, { label, key: label, meta: "0/200" },
      (id) => createElement("textarea", { id, defaultValue: value }),
    )),
  ));
  for (const value of ["", "A long edited value"]) {
    const markup = render(value);
    const labels = [...markup.matchAll(/<label\b[^>]*for="([^"]+)"[^>]*>([^<]+)<\/label>/g)];
    assert.deepEqual(labels.map((match) => match[2]), ["Name", "Instructions"]);
    assert.equal(new Set(labels.map((match) => match[1])).size, 2);
    assert.equal((markup.match(/0\/200/g) || []).length, 2);
    for (const match of labels) assert.ok(markup.includes(`<textarea id="${match[1]}">`));
  }
});

function sortableFixture(values = ["first", "second", "third"], disabled = false) {
  const state = hooks();
  const contexts = [];
  const orders = [];
  const starts = [];
  const components = loadSource("../src/components/sortable-list.tsx", {
    react: {
      ...state.react,
      createContext: () => {
        const context = { Provider: Symbol("provider"), current: null };
        contexts.push(context);
        return context;
      },
      useContext: (context) => context.current,
    },
    "motion/react": {
      Reorder: { Group: "group", Item: "item" },
      useDragControls: () => ({ start: (pointer) => starts.push(pointer) }),
      useReducedMotion: () => false,
    },
  });
  const listProps = { values, disabled, onReorder: (next) => orders.push([...next]), children: (order) => order };
  const list = state.render(components.SortableList, listProps);
  contexts[0].current = list.props.value;
  const item = state.render(components.SortableItem, { value: "second", label: "Second" });
  contexts[1].current = item.props.value;
  return { ...components, state, contexts, listProps, list: list.props.children, item: item.props.children, orders, starts };
}

test("sorting previews stay inside the list until one final drop commit", () => {
  const fixture = sortableFixture();
  fixture.item.props.onDragStart();
  fixture.list.props.onReorder(["second", "first", "third"]);
  let tree = fixture.state.render(fixture.SortableList, fixture.listProps);
  fixture.contexts[0].current = tree.props.value;
  assert.deepEqual(Array.from(tree.props.children.props.values), ["second", "first", "third"]);
  assert.deepEqual(Array.from(tree.props.children.props.children), ["second", "first", "third"]);
  assert.deepEqual(fixture.orders, []);
  tree.props.children.props.onReorder(["first", "third", "second"]);
  fixture.item.props.onDragEnd({ type: "pointerup" });
  fixture.item.props.onDragEnd({ type: "pointerup" });
  assert.deepEqual(fixture.orders, [["first", "third", "second"]]);
});

test("cancelled pointer sorting restores the original order without persisting a preview", () => {
  const fixture = sortableFixture();
  fixture.item.props.onDragStart();
  fixture.list.props.onReorder(["second", "first", "third"]);
  let tree = fixture.state.render(fixture.SortableList, fixture.listProps);
  fixture.contexts[0].current = tree.props.value;
  fixture.item.props.onDragEnd({ type: "pointercancel" });
  tree = fixture.state.render(fixture.SortableList, fixture.listProps);
  assert.deepEqual(Array.from(tree.props.children.props.values), ["first", "second", "third"]);
  assert.deepEqual(fixture.orders, []);
  tree.props.value.beginDrag();
  tree.props.children.props.onReorder(["third", "first", "second"]);
  tree.props.value.endDrag();
  assert.deepEqual(fixture.orders, [["third", "first", "second"]], "a new drag still commits after cancellation");
});

test("sorting does not commit a round trip or an obsolete external order", () => {
  for (const mode of ["round-trip", "external-change", "disabled"]) {
    const fixture = sortableFixture();
    fixture.item.props.onDragStart();
    fixture.list.props.onReorder(["second", "first", "third"]);
    if (mode === "round-trip") fixture.list.props.onReorder(["first", "second", "third"]);
    const props = { ...fixture.listProps,
      values: mode === "external-change" ? ["third", "first"] : fixture.listProps.values,
      disabled: mode === "disabled",
    };
    const tree = fixture.state.render(fixture.SortableList, props);
    fixture.contexts[0].current = tree.props.value;
    if (mode === "external-change") tree.props.children.props.onReorder(["second", "third", "first"]);
    fixture.contexts[0].current.endDrag();
    assert.deepEqual(fixture.orders, [], mode);
    if (mode === "external-change") assert.deepEqual(Array.from(tree.props.children.props.values), ["third", "first"]);
  }
});

test("shared sorting moves the same item by keyboard without changing other values", () => {
  for (const [key, expected] of [
    ["ArrowUp", ["second", "first", "third"]],
    ["ArrowDown", ["first", "third", "second"]],
    ["Home", ["second", "first", "third"]],
    ["End", ["first", "third", "second"]],
  ]) {
    const fixture = sortableFixture();
    const handle = fixture.state.render(fixture.SortableHandle);
    const input = event(null, null, key);
    handle.props.onKeyDown(input);
    assert.equal(input.defaultPrevented, true);
    assert.deepEqual(fixture.orders, [expected]);
  }
  const boundary = sortableFixture(["second", "third"]);
  boundary.contexts[1].current.onKeyDown(event(null, null, "ArrowUp"));
  boundary.contexts[1].current.onKeyDown(event(null, null, "Tab"));
  assert.deepEqual(boundary.orders, []);
});

test("disabled sorting rejects pointer, keyboard, and motion reorder callbacks", () => {
  const fixture = sortableFixture(undefined, true);
  const handle = fixture.state.render(fixture.SortableHandle);
  handle.props.onPointerDown({ button: 0 });
  handle.props.onKeyDown(event(null, null, "ArrowDown"));
  fixture.list.props.onReorder(["third", "second", "first"]);
  assert.equal(handle.props.disabled, true);
  assert.equal(fixture.item.props.drag, false);
  assert.deepEqual(fixture.starts, []);
  assert.deepEqual(fixture.orders, []);
});

test("sorting handles start only primary drags and navigation remains clickable after a drag", () => {
  const fixture = sortableFixture();
  const handle = fixture.state.render(fixture.SortableHandle);
  handle.props.onPointerDown({ button: 2 });
  handle.props.onPointerDown({ button: 0, pointerType: "touch" });
  assert.equal(fixture.starts.length, 1);
  assert.equal(fixture.starts[0].pointerType, "touch");
  fixture.item.props.onDragStart();
  const click = { ...event(), detail: 1, stopped: false, stopPropagation() { this.stopped = true; } };
  fixture.item.props.onClickCapture(click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(click.stopped, true);
  const keyboardClick = { ...click, detail: 0, defaultPrevented: false };
  fixture.item.props.onClickCapture(keyboardClick);
  assert.equal(keyboardClick.defaultPrevented, false);
  fixture.item.props.onPointerDownCapture();
  const laterClick = { ...click, defaultPrevented: false };
  fixture.item.props.onClickCapture(laterClick);
  assert.equal(laterClick.defaultPrevented, false);
});

test("select trigger closes once without a following touch click reopening it", () => {
  for (const pointerType of ["mouse", "touch", "pen"]) {
    const state = hooks();
    const changes = [];
    const context = { open: true, setOpen(value) { context.open = value; changes.push(value); } };
    const react = { ...state.react, createContext: () => ({}), useContext: () => context };
    const { SelectTrigger } = loadSource("../src/components/ui/select.tsx", { react });
    const trigger = state.render(SelectTrigger);
    assert.match(trigger.props.className, /pointer-events-auto/);
    const down = { ...event(), button: 0, ctrlKey: false, pointerType };
    trigger.props.onPointerDown(down);
    assert.equal(down.defaultPrevented, true);
    assert.deepEqual(changes, [false]);
    const closed = state.render(SelectTrigger);
    const click = event();
    closed.props.onClick(click);
    assert.equal(click.defaultPrevented, true, "Radix click-to-open must not run after closing");
    assert.doesNotMatch(closed.props.className, /pointer-events-auto/);
    const nextDown = { ...event(), button: 0, ctrlKey: false, pointerType };
    closed.props.onPointerDown(nextDown);
    const nextClick = event();
    closed.props.onClick(nextClick);
    assert.equal(nextDown.defaultPrevented, false);
    assert.equal(nextClick.defaultPrevented, false, "a later interaction can open normally");
  }
});

test("select trigger respects disabled state, consumer cancellation, and modified clicks", () => {
  for (const mode of ["disabled", "cancelled", "right", "control"]) {
    const state = hooks();
    const changes = [];
    const react = { ...state.react, createContext: () => ({}), useContext: () => ({ open: true, setOpen: (value) => changes.push(value) }) };
    const { SelectTrigger } = loadSource("../src/components/ui/select.tsx", { react });
    const trigger = state.render(SelectTrigger, { disabled: mode === "disabled", onPointerDown: (e) => { if (mode === "cancelled") e.preventDefault(); } });
    trigger.props.onPointerDown({ ...event(), button: mode === "right" ? 2 : 0, ctrlKey: mode === "control" });
    assert.deepEqual(changes, [], mode);
  }
});

test("applying library prompts navigates only after the handoff is saved", () => {
  for (const failure of [null, "SecurityError", "QuotaExceededError"]) {
    const state = hooks();
    const session = { key: "session-a", role: "user" };
    const navigations = [];
    const errors = [];
    const values = new Map();
    const browser = {
      get sessionStorage() {
        if (failure === "SecurityError") throw new DOMException("Storage access denied", failure);
        return {
          setItem(key, value) {
            if (failure === "QuotaExceededError") throw new DOMException("Storage is full", failure);
            values.set(key, value);
          },
          getItem: (key) => values.get(key) ?? null,
          removeItem: (key) => values.delete(key),
        };
      },
    };
    const handoff = loadSource("../src/app/prompt-library/prompt-handoff.ts", {}, { window: browser });
    const { default: PromptLibraryPage } = loadSource("../src/app/prompt-library/page.tsx", {
      react: state.react,
      "react-router-dom": { useNavigate: () => (path) => navigations.push(path), useSearchParams: () => [new URLSearchParams()] },
      "@/lib/use-auth-guard": { useAuthGuard: () => ({ isCheckingAuth: false, session }) },
      "@/lib/use-auth-session-revision": { useAuthSessionRevision: () => 0 },
      "@/lib/session": { getCachedAuthSession: () => session },
      "@/app/prompt-library/prompt-handoff": handoff,
      sonner: { toast: { error: (message) => errors.push(message) } },
    });
    const content = state.render(PromptLibraryPage);
    const market = state.render(content.type, content.props);
    market.props.onApplyPrompt({ prompt: "Draw a product", referenceImageUrls: [] });
    assert.deepEqual(navigations, failure ? [] : ["/studio"], failure ?? "available storage");
    assert.equal(errors.length, failure ? 1 : 0);
    assert.equal(handoff.consumePromptForWorkbench(session.key)?.prompt, failure ? undefined : "Draw a product");
  }
});

class KeyboardTarget {
  constructor(control = false, editable = false) { this.control = control; this.isContentEditable = editable; }
  closest() { return this.control ? this : null; }
}

test("native scroll containers leave keyboard scrolling to the browser", () => {
  for (const mode of ["input", "editable", "cancelled", "consumer", "plain"]) {
    const state = hooks();
    const { ScrollArea } = loadSource("../src/components/ui/scroll-area.tsx", { react: state.react, "radix-ui": { ScrollArea: { Root: "div", Viewport: "div", Corner: "div", ScrollAreaScrollbar: "div", ScrollAreaThumb: "div" } } }, { HTMLElement: KeyboardTarget, Element: KeyboardTarget });
    let consumerCalls = 0;
    const root = state.render(ScrollArea, { onKeyDown(e) { consumerCalls++; if (mode === "consumer") e.preventDefault(); } });
    const viewport = root.props.children.find((item) => item?.props?.["data-slot"] === "scroll-area-viewport");
    assert.equal(viewport.props["data-slot"], "scroll-area-viewport");
    const target = new KeyboardTarget(mode === "input", mode === "editable");
    const e = event(target);
    if (mode === "cancelled") e.preventDefault();
    root.props.onKeyDown(e);
    assert.equal(e.defaultPrevented, mode === "cancelled" || mode === "consumer", mode);
    assert.equal(consumerCalls, 1, mode);
  }
});

test("read-only number inputs cannot be changed with step controls", () => {
  const state = hooks();
  const { NumberInput } = loadSource("../src/components/ui/number-input.tsx", { react: state.react, "./input-group": { InputGroup: "div", InputGroupInput: "input" } });
  const changes = [];
  const tree = state.render(NumberInput, { value: 2, readOnly: true, onValueChange: (value) => changes.push(value) });
  const input = descendants(tree).find((item) => item.type === "input");
  let steps = 0;
  input.props.ref({ value: "3", readOnly: true, focus() {}, stepUp() { steps++; }, stepDown() { steps++; } });
  const buttons = descendants(tree).filter((item) => item.props?.tooltip);
  assert.equal(buttons.length, 2);
  for (const button of buttons) {
    button.props.onClick();
    assert.equal(button.props.disabled, true);
  }
  assert.equal(steps, 0);
  assert.equal(changes.length, 0);
});

test("multi-select preserves keyboard activation of nested remove buttons", () => {
  const state = hooks();
  const { MultiSelect } = loadSource("../src/components/ui/multi-select.tsx", { react: state.react });
  const tree = state.render(MultiSelect, { value: ["one"], options: [{ value: "one", label: "One" }], onValueChange() {} });
  const trigger = descendants(tree).find((item) => item.props?.role === "combobox");
  const nestedButton = {};
  for (const key of ["Enter", " "]) {
    const e = event(nestedButton, trigger, key);
    trigger.props.onKeyDown(e);
    assert.equal(e.defaultPrevented, false, key);
  }
  const e = event(trigger, trigger, "Enter");
  trigger.props.onKeyDown(e);
  assert.equal(e.defaultPrevented, true);
});

test("multi-select actions keep keyboard activation separate from option selection", () => {
  for (const disabled of [false, true]) {
    const state = hooks();
    const { MultiSelect } = loadSource("../src/components/ui/multi-select.tsx", { react: state.react });
    const changes = [];
    const items = [{ value: "one", label: "One" }, { value: "two", label: "Two", action: "Edit" }];
    const tree = state.render(MultiSelect, {
      value: ["one"],
      disabled,
      options: items,
      onValueChange: (value) => changes.push(Array.from(value)),
    });
    assert.equal(tree.props.multiple, true);
    assert.equal(tree.props.disabled, disabled);
    const list = descendants(tree).find((item) => item.type === "ComboboxList");
    const option = list.props.children(items[1]);
    assert.equal(option.type, "ComboboxItem");
    assert.equal(option.props.disabled, disabled);
    const actions = descendants(option).find((item) => item.props?.onPointerDown && item.props?.onKeyDown);
    for (const key of ["Enter", " ", "Escape"]) {
      let stopped = false;
      const e = { ...event(actions, actions, key), stopPropagation() { stopped = true; } };
      actions.props.onKeyDown(e);
      assert.equal(stopped, key !== "Escape", key);
      assert.equal(e.defaultPrevented, false, "nested button must retain native activation");
    }
    for (const handler of ["onFocus", "onPointerDown", "onMouseDown", "onClick"]) {
      let stopped = false;
      actions.props[handler]({ stopPropagation() { stopped = true; } });
      assert.equal(stopped, true, handler);
    }
    assert.deepEqual(changes, []);
    tree.props.onValueChange(items);
    tree.props.onValueChange([]);
    assert.deepEqual(changes, disabled ? [] : [["one", "two"], []]);
  }
});

test("multi-select preserves selection order and rejects removal while disabled", () => {
  for (const disabled of [false, true]) {
    const state = hooks();
    const { MultiSelect } = loadSource("../src/components/ui/multi-select.tsx", { react: state.react });
    const changes = [];
    const options = [{ value: "one", label: "One" }, { value: "two", label: "Two" }];
    const props = { value: ["two", "stale", "one", "two"], options, disabled: false,
      onValueChange: (value) => changes.push(Array.from(value)) };
    let tree = state.render(MultiSelect, props);
    assert.deepEqual(Array.from(tree.props.value, (option) => option.value), ["two", "one"]);
    tree.props.onOpenChange(true);
    tree = state.render(MultiSelect, { ...props, disabled });
    for (const effect of state.effects) effect();
    tree = state.render(MultiSelect, { ...props, disabled });
    assert.equal(tree.props.open, !disabled);
    tree.props.onOpenChange(true);
    const removeButton = descendants(tree).find((item) => item.props?.["aria-label"] === "移除 Two");
    assert.equal(removeButton.props.disabled, disabled);
    for (const key of ["Enter", " "]) {
      let stopped = false;
      const e = { ...event(removeButton, removeButton, key), stopPropagation() { stopped = true; } };
      removeButton.props.onKeyDown(e);
      assert.equal(stopped, true);
      assert.equal(e.defaultPrevented, false);
    }
    removeButton.props.onClick({ preventDefault() {}, stopPropagation() {} });
    tree = state.render(MultiSelect, { ...props, disabled });
    assert.equal(tree.props.open, !disabled);
    assert.deepEqual(changes, disabled ? [] : [["one"]]);
  }
});

test("queue refreshes cannot delete histories after unmount or supersession", async () => {
  for (const staleKind of ["unmount", "superseded", "current"]) {
    const state = hooks();
    const requests = [];
    const deletions = [];
    const listeners = new Map();
    const { useImageConversationsForQueue } = loadSource("../src/components/image-task-queue.tsx", {
      react: state.react,
      "@/lib/image-conversation-source": { isWorkflowImageConversation: () => true },
      "@/store/image-conversations": {
        loadImageConversationHistoryWindow() { const request = Promise.withResolvers(); requests.push(request); return request.promise; },
        mergeImageConversationItems: (first, active) => [...first, ...active],
        deleteImageConversation: async (id) => { deletions.push(id); },
      },
    }, { window: { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener() {} } }, "\nexport { useImageConversationsForQueue };\n");
    state.render(useImageConversationsForQueue);
    const cleanup = state.effects[0]();
    if (staleKind === "unmount") cleanup();
    if (staleKind === "superseded") listeners.get("focus")();
    requests[0].resolve({ firstPage: { items: [{ id: "workflow-history" }] }, activePage: { items: [] } });
    await flush();
    assert.deepEqual(deletions, staleKind === "current" ? ["workflow-history"] : [], staleKind);
    cleanup();
  }
});

test("login image fallback stops retrying when the fallback itself fails", () => {
  const state = hooks();
  const { useLoginPageImageState } = loadSource("../src/components/use-login-page-image-state.ts", {
    react: state.react,
    "@/lib/app-meta": { DEFAULT_LOGIN_PAGE_IMAGE: "/fallback.svg", resolveLoginPageImageSrc: (value) => value || "/fallback.svg" },
    "@/lib/login-page-image-layout": { normalizeLoginPageImageMode: (value) => value, normalizeLoginPageImageTransform: (value) => value, getLoginPageImageLayout: () => null },
  });
  let retries = 0;
  const target = { get src() { return "https://app.example/fallback.svg"; }, set src(_) { retries++; } };
  const props = { src: "/custom.png", mode: "contain", zoom: 1, positionX: 50, positionY: 50 };
  let result = state.render(useLoginPageImageState, props);
  result.onImageError({ currentTarget: target });
  result = state.render(useLoginPageImageState, props);
  assert.equal(result.currentSrc, "/fallback.svg");
  result.onImageError({ currentTarget: target });
  assert.equal(retries, 0, "React should own src changes; a failed fallback must not be assigned repeatedly");
});

test("announcement effect replay starts a fresh load and applies its response", async () => {
  const state = hooks();
  const requests = [];
  const lifecycle = loadSource("../src/lib/announcement-lifecycle.ts");
  const mutations = loadSource("../src/lib/scoped-mutation-lifecycle.ts");
  const { AnnouncementCenter } = loadSource("../src/components/announcement-center.tsx", {
    react: state.react,
    "@/lib/announcement-lifecycle": lifecycle,
    "@/lib/scoped-mutation-lifecycle": mutations,
    "@/lib/api": {
      fetchAnnouncements() { const request = Promise.withResolvers(); requests.push(request); return request.promise; },
      fetchAnnouncementPreferences: async () => ({ preferences: { seen_versions: [], permanent_versions: [], snoozed_dates: {} } }),
    },
  }, { window: { addEventListener() {}, removeEventListener() {}, setInterval() { return 1; }, clearInterval() {} }, document: { addEventListener() {}, removeEventListener() {} } });
  state.render(AnnouncementCenter, { sessionKey: "session-a" });
  const setup = state.effects[0];
  setup()();
  const cleanup = setup();
  assert.equal(requests.length, 2, "replayed effect reused a load invalidated by cleanup");
  requests[0].resolve({ items: [{ id: "old", updated_at: "1", title: "old" }] });
  requests[1].resolve({ items: [{ id: "new", updated_at: "2", title: "new" }] });
  await flush();
  const tree = state.render(AnnouncementCenter, { sessionKey: "session-a" });
  const serialized = JSON.stringify(tree);
  assert.ok(serialized.includes('"new"'));
  assert.ok(!serialized.includes('"old"'));
  cleanup();
});

test("conversation search restores the full list when it closes", () => {
  const state = hooks();
  const { ImageSidebar } = loadSource("../src/app/image/components/image-sidebar.tsx", {
    react: state.react,
    "@/lib/use-app-meta": { useAppMeta: () => ({ app_title: "Test" }) },
    "@/lib/app-meta": { resolveSiteIconSrc },
    "@/app/image/use-history-download": { useHistoryDownload: () => ({ selecting: false, busy: false, selected: new Set() }) },
    "@/store/image-conversations": { getImageConversationStats: () => ({ running: 0, queued: 0 }), isImageConversationHistorySummaryOnly: () => false },
  });
  const props = { pinnedIds: [], unreadIds: [], conversations: [{ id: "a", title: "Alpha", turns: [] }, { id: "b", title: "Beta", turns: [] }] };
  const render = () => descendants(state.render(ImageSidebar, props));
  const conversations = (nodes) => nodes.filter((node) => node.type === "Button" && Object.hasOwn(node.props, "aria-current"));
  let nodes = render();
  assert.equal(conversations(nodes).length, 2);
  nodes.find((node) => node.props?.["aria-label"] === "搜索会话").props.onClick();
  nodes = render();
  nodes.find((node) => node.type === "SearchInput").props.onValueChange("alpha");
  nodes = render();
  assert.equal(conversations(nodes).length, 1);
  nodes.find((node) => node.props?.["aria-label"] === "搜索会话").props.onClick();
  nodes = render();
  assert.equal(conversations(nodes).length, 2);
  assert.equal(nodes.some((node) => node.type === "SearchInput"), false);
});

test("motion projects remain usable when tab storage cannot be read or written", async () => {
  for (const blocked of [true, false]) {
    const state = hooks();
    const { Workspace } = loadSource("../src/app/motion/workspace.tsx", {
      react: state.react,
      "react-router-dom": { useLocation: () => ({}) },
      "@/lib/api": {
        fetchModelConfig: async () => ({ config: { text_models: [] } }),
        fetchImageGenerationPreferences: async () => ({ preferences: {} }),
      },
      "@/lib/model-config-selection": { resolveConfiguredModel: () => "" },
      "@/services/api/image-conversations": { fetchImageConversationHistoryPage: async () => ({ items: [] }) },
    }, {
      AbortController,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      sessionStorage: {
        getItem() { if (blocked) throw new Error("storage denied"); return "saved"; },
        setItem() { throw new Error("storage full"); },
      },
    });
    const nodes = () => descendants(state.render(Workspace, { sessionKey: "test" }));
    const render = () => nodes().find(node => node.type?.name === "ProjectEditor");
    render();
    for (const effect of state.effects) effect();
    await flush();
    const editor = render();
    assert.equal(editor.props.id, blocked ? "" : "saved");
    editor.props.onSaved({ id: "next", title: "Test" });
    editor.props.newProject();
    assert.equal(render().props.id, "");
    const panel = () => nodes().find(node => node.type === "aside");
    const dialog = () => nodes().find(node => node.type === "Dialog");
    assert.equal(panel().props.inert, false);
    render().props.toggleSidebar();
    assert.equal(panel().props.inert, true);
    assert.equal(panel().props["aria-hidden"], true);
    render().props.openProjects();
    assert.equal(dialog().props.open, true);
    descendants(dialog()).find(node => node.props["data-item-action"]).props.onClick();
    assert.equal(dialog().props.open, false);
    assert.equal(render().props.id, "next");
    render().props.openProjects();
    assert.ok(descendants(dialog()).some(node => node.props["aria-current"] === true));
    descendants(dialog()).find(node => node.type === "Button" && node.props.children.includes("新建项目")).props.onClick();
    assert.equal(render().props.id, "");
    assert.equal(dialog().props.open, false);
    assert.equal(render().props.sidebar, false);
    render().props.toggleSidebar();
    assert.equal(panel().props.inert, false);
  }
});

test("login renders without initializing authenticated workspace consumers", () => {
  const state = hooks();
  let path = "/login";
  const { AppShell } = loadSource("../src/app/app-shell.tsx", {
    react: { ...state.react, lazy },
    "react-router-dom": { useMatch: pattern => pattern === path ? {} : null },
    "@/lib/deprecated-browser-persistence": { purgeDeprecatedBrowserPersistence() {} },
  });
  const components = () => descendants(state.render(AppShell)).map(node => node.type);
  const routes = () => descendants(state.render(AppShell)).find(node => node.type === "AnimatedRoutes");
  assert.equal(routes().props.initial, true);
  assert.ok(!components().includes("RelayTokenPreferencesProvider"));
  state.effects.forEach(effect => effect());
  path = "/studio";
  assert.ok(components().includes("RelayTokenPreferencesProvider"));
  assert.equal(routes().props.initial, false);
  path = "/canvas/:projectID";
  assert.equal(routes().props.initial, false);
  path = "/login";
  assert.equal(routes().props.initial, false);
});

test("concurrent site metadata consumers share a request until the settings change", async () => {
  const pending = [];
  const { fetchAppMeta, dispatchAppMetaUpdated } = loadSource("../src/lib/app-meta.ts", {
    "@/lib/expiring-request-cache": { createExpiringRequestCache },
    "@/lib/request": { httpRequest: () => new Promise(resolve => pending.push(resolve)) },
    "./login-page-image-layout": {
      LOGIN_PAGE_IMAGE_DEFAULT_TRANSFORM: {},
      normalizeLoginPageImageMode: () => "contain",
      normalizeLoginPageImageTransform: () => ({}),
    },
  }, { window: new EventTarget(), CustomEvent });
  const first = fetchAppMeta();
  const second = fetchAppMeta();
  assert.equal(pending.length, 1);
  dispatchAppMetaUpdated({ app_title: "new" });
  const next = fetchAppMeta();
  assert.equal(pending.length, 2);
  pending[0]({ app_title: "old" });
  pending[1]({ app_title: "new" });
  assert.deepEqual((await Promise.all([first, second, next])).map(meta => meta.app_title), ["old", "old", "new"]);
});

test("mobile navigation closes after choosing an allowed destination", () => {
  const state = hooks();
  const { TopNav } = loadSource("../src/components/top-nav.tsx", {
    react: state.react,
    "react-router-dom": { useLocation: () => ({ pathname: "/studio" }), useNavigate: () => () => {} },
    "@/lib/session": { getCachedAuthSession: () => ({ key: "session", role: "user" }) },
    "@/lib/auth-session": { canAccessPath: (_, path) => path === "/studio", AUTH_SESSION_CHANGE_EVENT: "session-change" },
    "@/lib/use-app-meta": { useAppMeta: () => ({ app_title: "Test" }) },
    "@/lib/app-meta": { resolveSiteIconSrc: () => "/icon.svg" },
  });
  const render = () => descendants(state.render(TopNav, { onPreloadRoute() {} }));
  let nodes = render();
  nodes.find((node) => node.type === "Popover").props.onOpenChange(true);
  nodes = render();
  assert.equal(nodes.find((node) => node.type === "Popover").props.open, true);
  const destinations = nodes.filter((node) => node.type?.name === "NavPill");
  assert.ok(destinations.every((node) => node.props.item.href === "/studio"));
  destinations.find((node) => node.props.onNavigate).props.onNavigate();
  assert.equal(render().find((node) => node.type === "Popover").props.open, false);
});

test("navigation widgets have distinct stable keys and remount when the active session changes", () => {
  const state = hooks();
  let session = { key: "session-a", role: "user" };
  const listeners = new Map();
  const { TopNav } = loadSource("../src/components/top-nav.tsx", {
    react: state.react,
    "@/lib/use-active-navigation": loadSource("../src/lib/use-active-navigation.ts", { react: state.react }),
    "react-router-dom": { useLocation: () => ({ pathname: "/assets" }), useNavigate: () => () => {} },
    "@/lib/session": { getCachedAuthSession: () => session },
    "@/lib/auth-session": { canAccessPath: () => true, AUTH_SESSION_CHANGE_EVENT: "session-change" },
    "@/lib/use-app-meta": { useAppMeta: () => ({ app_title: "Test" }) },
    "@/lib/app-meta": { resolveSiteIconSrc: () => "/icon.svg" },
    "@/lib/theme": { getPreferredColorTheme: () => "light" },
  }, { window: { addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener() {} } });
  const widgets = (tree) => descendants(tree).filter((item) => item.type === "ImageTaskQueue" || item.type === "AnnouncementCenter");
  const initialTree = state.render(TopNav);
  const initialRail = descendants(initialTree).find(node => node.type?.name === "NavigationRail");
  const initialWidgets = widgets(initialTree);
  assert.equal(initialWidgets.length, 2);
  assert.ok(initialWidgets.every((item) => typeof item.key === "string" && item.key.length > 0));
  assert.equal(new Set(initialWidgets.map((item) => item.key)).size, 2);
  const cleanup = state.effects[1]();
  const sameSessionWidgets = widgets(state.render(TopNav));
  assert.deepEqual(sameSessionWidgets.map((item) => item.key), initialWidgets.map((item) => item.key));
  session = { key: "session-b", role: "user" };
  listeners.get("session-change")();
  const nextTree = state.render(TopNav);
  const nextRail = descendants(nextTree).find(node => node.type?.name === "NavigationRail");
  assert.notEqual(nextRail.key, initialRail.key);
  const nextWidgets = widgets(nextTree);
  assert.equal(nextWidgets.length, 2);
  assert.equal(new Set(nextWidgets.map((item) => item.key)).size, 2);
  for (const widget of nextWidgets) {
    assert.notEqual(widget.key, initialWidgets.find((item) => item.type === widget.type).key);
  }
  cleanup();
});

test("opening queued work still navigates when browser storage is unavailable", () => {
  const state = hooks();
  let firstState = true;
  const navigations = [];
  const events = [];
  const store = loadSource("../src/store/image-conversations.ts", {
    "@/lib/session": { getCachedAuthSession: () => ({key: "account-a"}) },
    "@/lib/browser-preferences": loadSource("../src/lib/browser-preferences.ts", {}, { window: { get localStorage() { throw new Error("blocked"); } } }),
    "@/store/image-conversation-session-scope": loadSource("../src/store/image-conversation-session-scope.ts"),
  }, {
    window: { addEventListener() {}, localStorage: { setItem() { throw new Error("storage denied"); } }, dispatchEvent: (e) => events.push(e) },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
  });
  const { ImageTaskQueue } = loadSource("../src/components/image-task-queue.tsx", {
    react: { ...state.react, useState(initial) {
      if (firstState) {
        firstState = false;
        return state.react.useState([{ id: "conversation", title: "Work", turns: [{ id: "turn", images: [], createdAt: "2026-01-01", count: 1 }] }]);
      }
      return state.react.useState(initial);
    } },
    "react-router-dom": { useNavigate: () => (path) => navigations.push(path) },
    "@/lib/use-now": { useNow: () => 0 },
    "@/components/ui/status-tone": {
      statusToneClasses: Object.fromEntries(["info", "success", "warning", "danger"].map((tone) => [tone, Object.fromEntries(["chip", "soft", "panel", "text", "dot", "bar", "trigger"].map((key) => [key, `${tone}-${key}`]))])),
    },
    "@/store/image-conversations": {
      getEffectiveImageTurnStatus: () => "queued",
      getImageTurnLoadingCounts: () => ({ queued: 1, running: 0 }),
      requestStudioConversation: store.requestStudioConversation,
    },
    "@/store/image-turn-progress": { getImageTurnProgressSnapshot: () => ({}) },
    "@/store/canvas-task-queue": { getCanvasTaskQueueSnapshot: () => [] },
  });
  const tree = state.render(ImageTaskQueue);
  const queuedItem = descendants(tree).find((item) => item.type?.name === "QueueItem");
  queuedItem.props.onOpenConversation("conversation");
  assert.deepEqual(navigations, ["/studio"]);
  assert.equal(events[0].type, store.IMAGE_ACTIVE_CONVERSATION_REQUEST_EVENT);
  assert.equal(events[0].detail.conversationId, "conversation");
});

test("recent creation tasks distinguish success, failure and cancellation through shared status", () => {
  const opened = [];
  const { CompletionItem } = loadSource("../src/components/image-task-queue.tsx", {}, {}, "\nexport { CompletionItem };\n");
  for (const [finalStatus, expected] of [["success", "success"], ["message", "success"], ["error", "error"], ["cancelled", "cancelled"]]) {
    const tree = CompletionItem({ item: {
      conversationId: "isolated-conversation", conversationTitle: "隔离任务",
      turn: { prompt: "隔离提示词", error: finalStatus === "error" ? "隔离生成失败" : "" },
      finalStatus, totalCount: 2, completedCount: finalStatus === "success" ? 2 : 0,
      failedCount: finalStatus === "error" ? 2 : 0, cancelledCount: finalStatus === "cancelled" ? 2 : 0,
    }, onOpenConversation: id => opened.push(id) });
    const nodes = descendants(tree);
    const status = nodes.find(node => node.type === "RunStatus");
    assert.ok(status, "Terminal tasks must use the shared status presentation");
    assert.equal(status.props.status, expected);
    assert.equal(status.props.title, "隔离任务");
    if (finalStatus === "error") assert.match(JSON.stringify(nodes), /隔离生成失败/);
    tree.props.onClick();
  }
  assert.deepEqual(opened, Array(4).fill("isolated-conversation"));
});

test("canvas queue tasks preserve terminal status, progress and navigation", () => {
  const opened = [];
  const { CanvasQueueItem } = loadSource("../src/components/image-task-queue.tsx", {
    "@/lib/utils": { formatElapsedClock: seconds => `${seconds}s` },
  }, {}, "\nexport { CanvasQueueItem };\n");
  for (const [status, expected] of [["generating", "running"], ["success", "success"], ["error", "error"], ["cancelled", "cancelled"]]) {
    const tree = CanvasQueueItem({ item: {
      canvasID: "isolated-canvas", canvasTitle: "隔离画布", type: "video", title: "隔离视频",
      prompt: "隔离提示词", model: "isolated-model", status, totalCount: 2, completedCount: 1,
      failedCount: status === "error" ? 1 : 0, progress: 50, error: status === "error" ? "隔离保存失败" : "",
      startedAt: 1000, completedAt: status === "generating" ? undefined : 12000,
    }, now: 13000, onOpenCanvas: id => opened.push(id) });
    const nodes = descendants(tree);
    const presentation = nodes.find(node => node.type === "RunStatus");
    assert.ok(presentation, "Canvas tasks must use the shared status presentation");
    assert.equal(presentation.props.status, expected);
    assert.equal(presentation.props.title, "隔离视频");
    const progress = nodes.find(node => node.type === "GenerationProgress");
    assert.equal(progress.props.progress, 50);
    assert.match(JSON.stringify(nodes), /隔离画布/);
    assert.match(JSON.stringify(nodes), /isolated-model/);
    if (status === "error") assert.match(JSON.stringify(nodes), /隔离保存失败/);
    tree.props.onClick();
  }
  assert.deepEqual(opened, Array(4).fill("isolated-canvas"));
});

test("creation queue tasks keep waiting distinct from running and preserve counts", () => {
  const opened = [];
  const { QueueItem } = loadSource("../src/components/image-task-queue.tsx", {
    react: hooks().react,
    "@/lib/utils": { formatElapsedClock: seconds => `${seconds}s` },
    "@/lib/image-options": { isHighResolutionImageSize: () => false },
    "@/store/image-conversations": { getEffectiveImageTurnStatus: turn => turn.status },
    "@/store/image-turn-progress": { getImageTurnProgressSnapshot: () => ({}), imageTurnProgressKey: () => "isolated", imageTurnStartedAtTimestamp: () => 0 },
  }, {}, "\nexport { QueueItem };\n");
  for (const [status, expected] of [["queued", "waiting"], ["generating", "running"]]) {
    const tree = QueueItem({ item: {
      conversationId: "isolated-conversation", conversationTitle: "隔离视频任务",
      turn: { id: "turn", status, mode: "video", model: "isolated-model", prompt: "隔离提示词", size: "16:9", createdAt: "2026-11-10T00:00:00Z" },
      totalCount: 2, completedCount: 1, failedCount: 0, cancelledCount: 0,
      queuedCount: status === "queued" ? 1 : 0, runningCount: status === "generating" ? 1 : 0,
    }, now: 0, onOpenConversation: id => opened.push(id) });
    const nodes = descendants(tree);
    const presentation = nodes.find(node => node.type === "RunStatus");
    assert.ok(presentation, "Queued and active tasks must use shared status");
    assert.equal(presentation.props.status, expected);
    assert.equal(nodes.find(node => node.type === "GenerationProgress").props.progress, 50);
    assert.match(JSON.stringify(nodes), /1\/2/);
    tree.props.onClick();
  }
  assert.deepEqual(opened, Array(2).fill("isolated-conversation"));
});

test("queue toolbar never presents failed or stopped work as successful", () => {
  for (const status of ["success", "error", "cancelled"]) {
    const state = hooks();
    const { ImageTaskQueue } = loadSource("../src/components/image-task-queue.tsx", {
      react: state.react,
      "react-router-dom": { useNavigate: () => () => {} },
      "@/lib/use-now": { useNow: () => 0 },
      "@/store/image-turn-progress": { getImageTurnProgressSnapshot: () => ({}) },
      "@/store/canvas-task-queue": { getCanvasTaskQueueSnapshot: () => [{ id: "isolated", status }] },
    });
    const trigger = descendants(state.render(ImageTaskQueue)).find(node => node.type === "Button" && node.props["aria-label"]);
    assert.equal(trigger.props["aria-label"], "查看刚结束的任务");
    assert.equal(descendants(trigger).some(node => node.type === "Spinner" || node.type === "CheckCircle2"), false);
    assert.equal(descendants(trigger).some(node => node.type === "ClipboardTextIcon"), true);
  }
});

test("queue toolbar distinguishes queued work from work that has started", () => {
  for (const status of ["queued", "generating"]) {
    const state = hooks();
    let firstState = true;
    const ticks = [];
    const { ImageTaskQueue } = loadSource("../src/components/image-task-queue.tsx", {
      react: { ...state.react, useState(initial) {
        if (firstState) {
          firstState = false;
          return state.react.useState([{ id: "isolated-conversation", turns: [{ id: "turn", createdAt: "2026-11-10", count: 1, images: [] }] }]);
        }
        return state.react.useState(initial);
      } },
      "react-router-dom": { useNavigate: () => () => {} },
      "@/lib/use-now": { useNow: enabled => ticks.push(enabled) },
      "@/store/image-conversations": {
        getEffectiveImageTurnStatus: () => status,
        getImageTurnLoadingCounts: () => ({ queued: status === "queued" ? 1 : 0, running: status === "generating" ? 1 : 0 }),
      },
      "@/store/image-turn-progress": { getImageTurnProgressSnapshot: () => ({}) },
      "@/store/canvas-task-queue": { getCanvasTaskQueueSnapshot: () => [] },
    });
    const tree = state.render(ImageTaskQueue);
    const trigger = descendants(tree).find(node => node.type === "Button" && node.props["aria-label"]);
    const nodes = descendants(trigger);
    assert.equal(nodes.some(node => node.type === "Spinner"), status === "generating");
    assert.equal(nodes.some(node => node.type === "ClockIcon"), status === "queued");
    tree.props.onOpenChange(true);
    state.render(ImageTaskQueue);
    tree.props.onOpenChange(false);
    state.render(ImageTaskQueue);
    assert.deepEqual(ticks, [false, status === "generating", false]);
  }
});

test("navigation keeps the session and reports a failed logout until the server confirms it", async () => {
  const state = hooks();
  const actions = [];
  const session = { key: "session", role: "user" };
  let success = false;
  const { TopNav } = loadSource("../src/components/top-nav.tsx", {
    react: state.react,
    "react-router-dom": { useLocation: () => ({ pathname: "/studio" }), useNavigate: () => path => actions.push(path) },
    "@/lib/session": { getCachedAuthSession: () => session, clearVerifiedAuthSession: () => actions.push("clear") },
    "@/lib/api": { logout: async () => {
      if (!success) throw new Error("network unavailable");
      return { ok: true };
    } },
    "@/lib/auth-session": { canAccessPath: () => true },
    "@/lib/use-app-meta": { useAppMeta: () => ({ app_title: "Test" }) },
    "@/lib/app-meta": { resolveSiteIconSrc: () => "/icon.svg" },
    sonner: { toast: { error: () => actions.push("error") } },
  });
  const logout = () => descendants(state.render(TopNav)).find(node => node.props?.onLogout).props.onLogout();
  await logout();
  assert.deepEqual(actions, ["error"]);
  success = true;
  await logout();
  assert.deepEqual(actions, ["error", "clear", "/login"]);
});

test("navigation session verification handles network rejection", async () => {
  const state = hooks();
  let attempts = 0;
  const { TopNav } = loadSource("../src/components/top-nav.tsx", {
    react: state.react,
    "@/lib/use-active-navigation": loadSource("../src/lib/use-active-navigation.ts", { react: state.react }),
    "react-router-dom": { useLocation: () => ({ pathname: "/studio" }), useNavigate: () => () => {} },
    "@/lib/session": {
      getCachedAuthSession: () => null,
      async getVerifiedAuthSession() { attempts++; throw new Error("network unavailable"); },
    },
    "@/lib/use-app-meta": { useAppMeta: () => ({}) },
    "@/lib/theme": { getPreferredColorTheme: () => "light" },
  });
  state.render(TopNav);
  const cleanup = state.effects[0]();
  await flush();
  assert.equal(attempts, 1);
  cleanup();
});

test("management navigation opens on hover, stays open across the gap, and closes after leaving", () => {
  const state = hooks();
  const pending = new Map();
  let timer = 0;
  const { ManagementNavigationMenu } = loadSource("../src/components/top-nav.tsx", { react: state.react }, {
    window: { setTimeout: callback => { pending.set(++timer, callback); return timer; }, clearTimeout: id => pending.delete(id) },
    requestAnimationFrame: callback => callback(),
  }, "\nexports.ManagementNavigationMenu = ManagementNavigationMenu;");
  const props = { items: [{ href: "/users", label: "用户管理", icon: "svg" }], pathname: "/studio", pinnedPaths: [], onPreloadRoute() {}, onTogglePin() {} };
  const render = () => descendants(state.render(ManagementNavigationMenu, props));
  let nodes = render();
  const trigger = () => nodes.find(node => node.props?.["aria-label"] === "管理中心" && node.type === "Button");
  trigger().props.onPointerEnter({ pointerType: "mouse" });
  nodes = render();
  assert.equal(nodes.find(node => node.type === "Popover").props.open, true);
  trigger().props.onPointerLeave({ pointerType: "mouse" });
  assert.equal(pending.size, 1);
  nodes.find(node => node.type === "PopoverContent").props.onPointerEnter();
  assert.equal(pending.size, 0);
  nodes.find(node => node.type === "PopoverContent").props.onPointerLeave({ pointerType: "mouse" });
  [...pending.values()][0]();
  nodes = render();
  assert.equal(nodes.find(node => node.type === "Popover").props.open, false);
});

test("management navigation supports touch and keyboard and pinning never follows its link", () => {
  const state = hooks();
  const toggled = [];
  let timers = 0;
  const { ManagementNavigationMenu } = loadSource("../src/components/top-nav.tsx", { react: state.react }, {
    window: { setTimeout: () => { timers++; return 1; }, clearTimeout() {} }, requestAnimationFrame: callback => callback(),
  }, "\nexports.ManagementNavigationMenu = ManagementNavigationMenu;");
  const props = { items: [{ href: "/users", label: "用户管理", icon: "svg" }], pathname: "/studio", pinnedPaths: [], onPreloadRoute() {}, onTogglePin: path => toggled.push(path) };
  const render = () => descendants(state.render(ManagementNavigationMenu, props));
  let nodes = render();
  let trigger = nodes.find(node => node.props?.["aria-label"] === "管理中心" && node.type === "Button");
  trigger.props.onPointerEnter({ pointerType: "touch" });
  assert.equal(render().find(node => node.type === "Popover").props.open, false);
  trigger.props.onClick({ preventDefault() {} });
  trigger.props.onPointerLeave({ pointerType: "touch" });
  assert.equal(timers, 0);
  nodes = render();
  assert.equal(nodes.find(node => node.type === "Popover").props.open, true);
  nodes.find(node => node.props?.["aria-label"] === "置顶用户管理").props.onClick();
  assert.deepEqual(toggled, ["/users"]);
  assert.equal(render().find(node => node.type === "Popover").props.open, true);
  props.pinnedPaths = ["/users"];
  nodes = render();
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "取消置顶用户管理").props["aria-pressed"], true);
  nodes.find(node => node.type === "Popover").props.onOpenChange(false);
  nodes = render();
  trigger = nodes.find(node => node.props?.["aria-label"] === "管理中心" && node.type === "Button");
  let prevented = false;
  trigger.props.onKeyDown({ key: "ArrowRight", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(render().find(node => node.type === "Popover").props.open, true);
});

test("only management entries can be pinned while creation and resource links stay permanent", () => {
  const state = hooks();
  const writes = [];
  const { NavigationRail } = loadSource("../src/components/top-nav.tsx", {
    react: state.react,
    "@/lib/navigation-pins": { readNavigationPins: (_, available) => { assert.deepEqual([...available], ["/users", "/logs"]); return []; }, writeNavigationPins: (scope, paths) => writes.push({ scope, paths: [...paths] }) },
  }, {}, "\nexports.NavigationRail = NavigationRail;");
  const props = { scope: "account-a", pathname: "/studio", onPreloadRoute() {}, items: [
    { href: "/studio", group: "creation", label: "创作台" },
    { href: "/canvas", group: "creation", label: "无限画布" },
    { href: "/workflows", group: "creation", label: "工作流" },
    { href: "/prompt-library", group: "resources", label: "素材库" },
    { href: "/assets", group: "resources", label: "我的资产" },
    { href: "/users", group: "management", label: "用户管理" },
    { href: "/logs", group: "management", label: "日志管理" },
  ] };
  const render = () => descendants(state.render(NavigationRail, props));
  const links = () => render().flatMap(node => node.type === "SortableList"
    ? descendants({ props: { children: node.props.children(node.props.values) } })
    : [node]).filter(node => node.type?.name === "NavPill").map(node => node.props.item.href);
  const fixed = ["/studio", "/canvas", "/workflows", "/prompt-library", "/assets"];
  assert.deepEqual(links(), fixed);
  const menu = render().find(node => node.type?.name === "ManagementNavigationMenu");
  assert.deepEqual(menu.props.items.map(item => item.href), ["/users", "/logs"]);
  menu.props.onTogglePin("/users");
  assert.deepEqual(links(), [...fixed, "/users"]);
  render().find(node => node.type?.name === "ManagementNavigationMenu").props.onTogglePin("/logs");
  assert.deepEqual(links(), [...fixed, "/logs", "/users"]);
  render().find(node => node.type?.name === "ManagementNavigationMenu").props.onTogglePin("/users");
  assert.deepEqual(links(), [...fixed, "/logs"]);
  assert.deepEqual(writes, [{ scope: "account-a", paths: ["/users"] }, { scope: "account-a", paths: ["/logs", "/users"] }, { scope: "account-a", paths: ["/logs"] }]);
});


test("Agent creation modes expose a single selection and map to the existing execution flags", () => {
  const state = hooks(), writes = [];
  const { CanvasAgentModePicker } = loadSource("../src/app/canvas/canvas-agent-composer.tsx", { react: state.react });
  let config = { readOnly: false, autoGenerateMedia: false };
  const render = (disabled = false) => descendants(state.render(CanvasAgentModePicker, { ...config, disabled, onChange: patch => { writes.push(patch); config = patch; } }));
  let nodes = render();
  assert.equal(nodes.find(node => node.type === "InputGroupButton").props["aria-label"], "Agent 模式：确认后生成");
  const choose = value => render().find(node => node.type === "DropdownMenuRadioGroup").props.onValueChange(value);
  choose("analyze");
  assert.deepEqual(config, { readOnly: true, autoGenerateMedia: false });
  assert.equal(render().find(node => node.type === "InputGroupButton").props["aria-label"], "Agent 模式：仅分析");
  choose("auto");
  assert.deepEqual(config, { readOnly: false, autoGenerateMedia: true });
  choose("confirm");
  assert.deepEqual(config, { readOnly: false, autoGenerateMedia: false });
  const count = writes.length;
  choose("confirm"); choose("invalid");
  nodes = render(true);
  nodes.find(node => node.type === "DropdownMenuRadioGroup").props.onValueChange("auto");
  assert.equal(writes.length, count);
  assert.equal(nodes.find(node => node.type === "InputGroupButton").props.disabled, true);
  assert.ok(nodes.filter(node => node.type === "DropdownMenuRadioItem").every(node => node.props.disabled));
  render().find(node => node.type === "DropdownMenu").props.onOpenChange(true);
  assert.equal(render().find(node => node.type === "DropdownMenu").props.open, true);
  render(true); state.effects.forEach(effect => effect());
  assert.equal(render().find(node => node.type === "DropdownMenu").props.open, false, "Finishing a run cannot reopen a mode menu");
});

test("Codex media settings preserve automatic generation without protocol controls", () => {
  const state = hooks();
  const { CanvasAgentRunSettings } = loadSource("../src/app/canvas/canvas-agent-run-settings.tsx", { react: state.react });
  let config = { autoGenerateMedia: false };
  const render = (busy = false) => descendants(state.render(CanvasAgentRunSettings, { config, busy, onChange: patch => { config = { ...config, ...patch }; } }));
  render().find(node => node.props?.["aria-label"] === "媒体生成设置").props.onClick();
  const nodes = render();
  nodes.find(node => node.type === "Switch").props.onCheckedChange(true);
  assert.equal(config.autoGenerateMedia, true);
  assert.equal(nodes.some(node => node.type === "ModelCallMethodSelector" || node.type === "Input" || node.type === "Select"), false);
  render(true); state.effects.forEach(effect => effect());
  assert.equal(render().some(node => node.type === "DialogContent"), false);
});

test("closed prompt dialogs skip their content and preserve filters when reopened", () => {
  const state = hooks();
  const sources = [{ id: "alpha-source", label: "摄影", enabled: true }];
  const { ImagePromptMarket } = loadSource("../src/app/image/components/image-prompt-market.tsx", {
    react: state.react,
    "@/app/image/banana-prompts": { DEFAULT_PROMPT_MARKET_SOURCES: sources, preparePromptMarketEntries: items => items, searchPromptMarketEntries: items => items },
    "@/app/image/prompt-favorites": { promptFavoriteToBananaPrompt: item => item },
    "@/app/image/prompt-favorite-request-lifecycle": { PromptFavoriteRequestLifecycle: class {} },
  });
  const render = (open, presentation = "dialog") => descendants(state.render(ImagePromptMarket, { open, presentation, onOpenChange() {}, onApplyPrompt() {} }));
  let nodes = render(false);
  assert.equal(nodes.filter(node => node.type === "DialogContent").length, 0);
  assert.equal(nodes.filter(node => node.type === "Combobox").length, 0);
  nodes = render(true);
  nodes.find(node => node.type === "Combobox").props.onValueChange(sources[0]);
  const search = nodes.find(node => node.type === "SearchInput" && node.props.value === "");
  assert.ok(search);
  search.props.onValueChange("雨夜");
  const favorites = (elements) => elements.find(node => node.props["aria-label"] === "提示词收藏筛选");
  assert.equal(favorites(nodes).props.value, "all");
  favorites(nodes).props.onValueChange("favorites");
  favorites(render(true)).props.onValueChange("");
  nodes = render(false);
  assert.equal(nodes.filter(node => node.type === "DialogContent").length, 0);
  nodes = render(true);
  assert.equal(favorites(nodes).props.value, "favorites");
  assert.equal(nodes.find(node => node.type === "Combobox").props.value.id, "alpha-source");
  assert.ok(nodes.some(node => node.type === "SearchInput" && node.props.value === "雨夜"));
  assert.ok(render(false, "page").some(node => node.props?.["aria-label"] === "素材库"));
});

test("prompt category selection uses shared list navigation and searches both names and IDs", () => {
  const state = hooks();
  const sources = [{ id: "alpha-source", label: "摄影", enabled: true }, { id: "beta-source", label: "插画", enabled: true }];
  const { ImagePromptMarket } = loadSource("../src/app/image/components/image-prompt-market.tsx", {
    react: state.react,
    "@/app/image/banana-prompts": { DEFAULT_PROMPT_MARKET_SOURCES: sources, preparePromptMarketEntries: items => items, searchPromptMarketEntries: items => items },
    "@/app/image/prompt-favorites": { promptFavoriteToBananaPrompt: item => item },
    "@/app/image/prompt-favorite-request-lifecycle": { PromptFavoriteRequestLifecycle: class {} },
  });
  const render = () => descendants(state.render(ImagePromptMarket, { open: true, presentation: "page", onOpenChange() {}, onApplyPrompt() {} }));
  let nodes = render();
  let select = nodes.find(node => node.type === "Combobox");
  assert.equal(select.props.value.id, "all");
  assert.equal(select.props.filter(sources[0], " ALPHA "), true);
  assert.equal(select.props.filter(sources[0], "摄影"), true);
  assert.equal(select.props.filter(sources[0], "插画"), false);
  select.props.onValueChange(sources[1]);
  nodes = render();
  select = nodes.find(node => node.type === "Combobox");
  assert.equal(select.props.value.id, "beta-source");
  assert.equal(select.props.itemToStringLabel(sources[1]), "插画");
  assert.equal(select.props.isItemEqualToValue(sources[1], { ...sources[1] }), true);
  select.props.onValueChange(null);
  assert.equal(render().find(node => node.type === "Combobox").props.value.id, "beta-source");
  const option = nodes.find(node => node.type === "ComboboxList").props.children(sources[0]);
  assert.equal(option.type, "ComboboxItem");
  assert.equal(option.props.value, sources[0]);
});

test("workflow history opens and copies through separate native button controls", async () => {
  const state = hooks();
  const opened = [], copied = [];
  const { CodeBlockCopyButton } = loadSource("../src/components/ui/code-block.tsx", {
    react: state.react,
    "class-variance-authority": { cva: () => () => "" },
    "@/lib/clipboard-text": { copyClipboardText: async value => copied.push(value) },
  });
  const { WorkflowTaskRow } = loadSource("../src/app/workflows/workflow-task-dialogs.tsx", {
    "@/components/ui/code-block": { CodeBlockCopyButton },
    "@/lib/use-now": { useNow: () => 1000 },
  });
  const tree = WorkflowTaskRow({ task: { workflow_name: "样例工作流", prompt: "测试提示词", images: [], status: "success", started_at: 0, ended_at: 1000, count: 1 }, now: 1000, onOpen: () => opened.push(true) });
  const nodes = descendants(tree);
  const open = nodes.find(node => node.type === "Button" && node.props["aria-label"] === "查看任务：样例工作流");
  const copy = nodes.find(node => node.type === CodeBlockCopyButton && node.props["aria-label"] === "复制提示词");
  assert.ok(copy, "Task prompt copying must use the shared copy control");
  assert.equal(open.props.type, "button");
  assert.equal(copy.props.type, "button");
  assert.equal(descendants(open).includes(copy), false);
  assert.equal(nodes.some(node => node.props?.role === "button"), false);
  const copyButton = descendants(state.render(CodeBlockCopyButton, copy.props)).find(node => node.type === "Button");
  copyButton.props.onClick(event(null));
  await flush();
  assert.deepEqual(copied, ["测试提示词"]);
  assert.deepEqual(opened, []);
  open.props.onClick();
  assert.deepEqual(opened, [true]);
});

test("script reference and asset dialog upload controls preserve repeated file selection", () => {
  for (const kind of ["reference", "asset"]) {
    const state = hooks();
    const uploaded = [];
    let closed = 0;
    const exports = kind === "reference"
      ? loadSource("../src/app/canvas/canvas-script-node.tsx", { react: state.react })
      : loadSource("../src/app/canvas/canvas-script-assets.tsx", {
        react: state.react,
        "@/lib/use-my-assets": { useMyAssets: () => ({ assets: [], loading: false }) },
      });
    const render = disabled => descendants(state.render(kind === "reference" ? exports.CanvasScriptPromptPanel : exports.ScriptAssetImageDialog,
      kind === "reference"
        ? { node: {}, references: [], models: [], defaultModel: "", running: disabled, onUploadReference: file => uploaded.push(file) }
        : { asset: { id: "hero", name: "主角", description: "红色雨衣" }, nodes: [], initialTab: "canvas", scope: "isolated", imageDefaults: {}, imageModels: [], imageModel: "", disabled, onUpload: file => uploaded.push(file), onClose: () => closed++ }));
    const nodes = render(false);
    const input = nodes.find(node => node.type === "input");
    const label = kind === "reference" ? "上传脚本参考图" : "上传资产图片";
    const buttonType = kind === "reference" ? "Button" : "FileUploadButton";
    const button = nodes.find(node => node.type === buttonType && (kind === "asset" || node.props["aria-label"] === label));
    let picks = 0;
    input.props.ref.current = { click: () => picks++ };
    button.props.onClick();
    assert.equal(picks, 1);
    assert.equal(button.props.disabled, false);
    assert.equal(input.props.hidden, true);
    const file = { name: "reference.png" };
    const selection = { target: { files: [file], value: "reference.png" } };
    input.props.onChange(selection);
    assert.equal(selection.target.value, "");
    input.props.onChange({ target: { files: [file], value: "reference.png" } });
    input.props.onChange({ target: { files: [], value: "" } });
    assert.deepEqual(uploaded, [file, file]);
    assert.equal(closed, kind === "asset" ? 2 : 0);
    for (const node of render(true).filter(node => node.type === "input" || node.type === "FileUploadButton" || node.type === "Button" && node.props["aria-label"] === label)) assert.equal(node.props.disabled, true);
  }
});

test("script asset cards open the shared image picker and lock while generating", () => {
  const state = hooks();
  let loadingImage = false;
  let choices = 0;
  const { ScriptAssetCard } = loadSource("../src/app/canvas/canvas-script-assets.tsx", {
    react: state.react,
    "./canvas-script": { scriptAssetImage: () => loadingImage ? { generation_status: "loading" } : undefined },
  });
  const render = disabled => descendants(state.render(ScriptAssetCard, { asset: { name: "主角" }, nodes: [], disabled, onChoose: () => choices++ }));
  const button = render(false).find(node => node.type === "Button" && node.props["aria-label"] === "选择主角图片");
  assert.equal(button.props.disabled, false);
  button.props.onClick();
  assert.equal(choices, 1);
  assert.equal(render(false).some(node => node.type === "input"), false);
  for (const disabled of [false, true]) {
    loadingImage = !disabled;
    const controls = render(disabled).filter(node => node.type === "Button");
    assert.equal(controls.length, 2);
    assert.equal(controls[0].props.disabled, true);
    assert.notEqual(controls[1].props.disabled, true);
  }
});

test("conversation rows keep pin and menu actions independent from opening a conversation", () => {
  const state = hooks();
  const opened = [], pinned = [], renamed = [], deleted = [];
  const { ImageSidebar } = loadSource("../src/app/image/components/image-sidebar.tsx", {
    react: state.react,
    "@/lib/use-app-meta": { useAppMeta: () => ({ app_title: "Test" }) },
    "@/lib/app-meta": { resolveSiteIconSrc },
    "@/app/image/use-history-download": { useHistoryDownload: () => ({ selecting: false, busy: false, selected: new Set() }) },
    "@/store/image-conversations": { getImageConversationStats: (item) => ({ running: item.id === "b" ? 1 : 0, queued: 0 }) },
  });
  const nodes = descendants(state.render(ImageSidebar, {
    conversations: [{ id: "a", title: "Alpha" }, { id: "b", title: "Beta" }],
    pinnedIds: ["b"], unreadIds: ["a"], selectedConversationId: null,
    onSelectConversation: id => opened.push(id), onTogglePin: id => pinned.push(id),
    onRenameConversation: id => renamed.push(id), onDeleteConversation: id => deleted.push(id),
  }));
  assert.deepEqual(nodes.filter(node => node.props?.["data-conversation-id"]).map(node => node.props["data-conversation-id"]), ["b", "a"]);
  assert.equal(nodes.filter(node => node.type === "Spinner").length, 1);
  assert.equal(nodes.filter(node => node.props?.["aria-label"] === "任务已完成，未查看").length, 1);
  nodes.find(node => node.props?.["aria-label"] === "取消置顶会话：Beta").props.onClick();
  const menus = descendants(nodes.find(node => node.props?.["data-conversation-id"] === "b")).filter(node => node.type === "DropdownMenuItem");
  menus[0].props.onSelect();
  menus[1].props.onSelect();
  menus[2].props.onSelect();
  assert.deepEqual(opened, []);
  assert.deepEqual(pinned, ["b", "b"]);
  assert.deepEqual(renamed, ["b"]);
  assert.deepEqual(deleted, ["b"]);
  nodes.find(node => node.type === "Button" && Object.hasOwn(node.props, "aria-current")).props.onClick();
  assert.deepEqual(opened, ["b"]);
});

test("studio sidebar persists pins by account and only marks newly finished conversations unread", () => {
  const state = hooks();
  const storage = new Map();
  const browserStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
  const { useStudioSidebar, readStudioSidebarPreferences } = loadSource("../src/app/image/use-studio-sidebar.ts", {
    "@/lib/browser-preferences": loadSource("../src/lib/browser-preferences.ts", {}, { window: { localStorage: browserStorage } }),
    react: state.react,
    "@/store/image-conversations": { getImageConversationStats: item => ({ running: item.running || 0, queued: item.queued || 0 }) },
  });
  let items = [{ id: "a", running: 1 }, { id: "b", queued: 1 }, { id: "old" }];
  const render = (selected = null, ready = true) => state.render(() => useStudioSidebar("account-a", items, selected, ready));
  const runEffects = () => state.effects.forEach(effect => effect());
  let result = render(); runEffects();
  assert.deepEqual(Array.from(result.unreadIds), []);
  result.togglePin("b");
  result = render(); runEffects();
  assert.deepEqual(Array.from(readStudioSidebarPreferences("account-a").pinnedIds), ["b"]);
  assert.deepEqual(Array.from(readStudioSidebarPreferences("account-b").pinnedIds), []);
  items = [{ id: "a" }, { id: "b", running: 1 }, { id: "old" }];
  render(null, false); runEffects();
  render(); runEffects();
  result = render(); runEffects();
  assert.deepEqual(Array.from(result.unreadIds), ["a"]);
  render("a"); runEffects();
  result = render("a"); runEffects();
  assert.deepEqual(Array.from(result.unreadIds), []);
  items = [{ id: "a" }, { id: "b" }, { id: "old" }];
  render("a"); runEffects();
  result = render("a"); runEffects();
  assert.deepEqual(Array.from(result.unreadIds), ["b"]);
  assert.deepEqual(Array.from(readStudioSidebarPreferences("account-a").unreadIds), ["b"]);
  result.togglePin("b");
  result = render();
  assert.deepEqual(Array.from(result.pinnedIds), []);
});

test("studio sidebar tolerates malformed preferences and does not mark removed work completed", () => {
  const state = hooks();
  const browserStorage = { getItem: () => "invalid", setItem() { throw new Error("blocked"); } };
  const { useStudioSidebar, readStudioSidebarPreferences } = loadSource("../src/app/image/use-studio-sidebar.ts", {
    "@/lib/browser-preferences": loadSource("../src/lib/browser-preferences.ts", {}, { window: { localStorage: browserStorage } }),
    react: state.react,
    "@/store/image-conversations": { getImageConversationStats: item => ({ running: item.running || 0, queued: 0 }) },
  });
  assert.deepEqual(Array.from(readStudioSidebarPreferences("a").pinnedIds), []);
  state.render(() => useStudioSidebar("a", [{ id: "deleted", running: 1 }], null, true));
  state.effects.forEach(effect => effect());
  state.render(() => useStudioSidebar("a", [], null, true));
  state.effects.forEach(effect => effect());
  const result = state.render(() => useStudioSidebar("a", [], null, true));
  assert.deepEqual(Array.from(result.unreadIds), []);
});


test("conversation batch selection uses the filtered list and never opens a selected conversation", () => {
  const state = hooks();
  const opened = [];
  let cleared = 0, downloads = 0, cancelled = 0;
  const batch = {
    selecting: false, selected: new Set(), busy: false,
    setSelecting(value) { this.selecting = value; },
    setSelected(value) { this.selected = typeof value === "function" ? value(this.selected) : value; },
    toggle(id) { if (this.selected.has(id)) this.selected.delete(id); else this.selected.add(id); },
    download() { downloads++; }, cancel() { cancelled++; },
  };
  const { ImageSidebar } = loadSource("../src/app/image/components/image-sidebar.tsx", {
    react: state.react,
    "@/lib/use-app-meta": { useAppMeta: () => ({ app_title: "Test" }) },
    "@/lib/app-meta": { resolveSiteIconSrc },
    "@/app/image/use-history-download": { useHistoryDownload: () => batch },
    "@/store/image-conversations": { getImageConversationStats: () => ({ running: 0, queued: 0 }) },
  });
  const props = {
    conversations: [{ id: "a", title: "Alpha" }, { id: "b", title: "Beta" }],
    pinnedIds: [], unreadIds: [], onSelectConversation: id => opened.push(id), onClearHistory: () => { cleared++; },
  };
  const render = () => descendants(state.render(ImageSidebar, props));
  let nodes = render();
  nodes.find(node => node.type === "DropdownMenuItem" && node.props.variant === "destructive").props.onSelect();
  assert.equal(cleared, 1);
  nodes.find(node => node.type === "DropdownMenuItem" && !node.props.variant).props.onSelect();
  nodes = render();
  assert.equal(batch.selecting, true);
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "下载所选会话").props.disabled, true);
  const row = descendants(nodes.find(node => node.props?.["data-conversation-id"] === "a"));
  row.find(node => node.type === "Button").props.onClick();
  assert.deepEqual(opened, []);
  assert.deepEqual([...batch.selected], ["a"]);
  nodes.find(node => node.props?.["aria-label"] === "搜索会话").props.onClick();
  nodes = render();
  nodes.find(node => node.type === "SearchInput").props.onValueChange("Beta");
  nodes = render();
  nodes.find(node => node.props?.["aria-label"] === "全选当前列表").props.onCheckedChange(true);
  assert.deepEqual([...batch.selected], ["a", "b"]);
  nodes = render();
  nodes.find(node => node.props?.["aria-label"] === "全选当前列表").props.onCheckedChange(false);
  assert.deepEqual([...batch.selected], ["a"]);
  nodes = render();
  nodes.find(node => node.props?.["aria-label"] === "下载所选会话").props.onClick();
  assert.equal(downloads, 1);
  batch.busy = true;
  nodes = render();
  assert.equal(nodes.find(node => node.type === "Button" && Object.hasOwn(node.props, "aria-current")).props.disabled, true);
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "下载所选会话").props.disabled, true);
  nodes.find(node => node.props?.["aria-label"] === "取消下载").props.onClick();
  assert.equal(cancelled, 1);
  batch.busy = false;
  nodes = render();
  nodes.find(node => node.props?.["aria-label"] === "退出选择").props.onClick();
  assert.equal(batch.selecting, false);
  assert.equal(batch.selected.size, 0);
});

test("notification panels follow the navigation placement when the viewport changes", () => {
  const state = hooks();
  const listeners = new Map();
  const query = {
    matches: false,
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: name => listeners.delete(name),
  };
  const { TopNav } = loadSource("../src/components/top-nav.tsx", {
    react: state.react,
    "react-router-dom": { useLocation: () => ({ pathname: "/studio" }), useNavigate: () => () => {} },
    "@/lib/session": { getCachedAuthSession: () => ({ key: "session", role: "admin" }) },
    "@/lib/auth-session": { canAccessPath: () => true },
    "@/lib/use-app-meta": { useAppMeta: () => ({ app_title: "Test" }) },
    "@/lib/app-meta": { resolveSiteIconSrc: () => "/icon.svg" },
  }, { window: { matchMedia: () => query } });
  const widgets = tree => descendants(tree).filter(node => node.type === "ImageTaskQueue" || node.type === "AnnouncementCenter");
  state.render(TopNav);
  const cleanup = state.effects.at(-1)();
  assert.deepEqual(widgets(state.render(TopNav)).map(node => node.props.side), ["bottom", "bottom"]);
  query.matches = true;
  listeners.get("change")();
  assert.deepEqual(widgets(state.render(TopNav)).map(node => node.props.side), ["right", "right"]);
  cleanup();
  assert.equal(listeners.size, 0);
});

test("settings search matches categories and keywords without changing the active destination", () => {
  const state = hooks();
  const { SectionNavigation } = loadSource("../src/components/section-navigation.tsx", { react: state.react, "@/lib/use-active-navigation": { useActiveNavigation: () => ({ current: null }) } });
  const props = { title: "设置中心", activeId: "account", items: [
    { id: "account", label: "账户信息", group: "个人设置", keywords: "余额", href: "/profile#account", icon: "svg" },
    { id: "keys", label: "API 密钥", group: "个人设置", keywords: "Key 自定义接口", href: "/profile#keys", icon: "svg" },
    { id: "config", label: "站点与运行", group: "系统管理", keywords: "数据库", href: "/settings#config", icon: "svg" },
  ] };
  const render = () => descendants(state.render(SectionNavigation, props));
  let nodes = render();
  assert.equal(nodes.filter(node => node.type === "Link").length, 3);
  nodes.find(node => node.type === "SearchInput").props.onValueChange("设置中心");
  nodes = render();
  assert.equal(nodes.filter(node => node.type === "Link").length, 3);
  nodes.find(node => node.type === "SearchInput").props.onValueChange("key");
  nodes = render();
  assert.deepEqual(nodes.filter(node => node.type === "Link").map(node => node.props.to), ["/profile#keys"]);
  nodes.find(node => node.type === "SearchInput").props.onValueChange("系统");
  nodes = render();
  assert.deepEqual(nodes.filter(node => node.type === "Link").map(node => node.props.to), ["/settings#config"]);
  nodes.find(node => node.type === "SearchInput").props.onValueChange("no-match");
  nodes = render();
  const empty = nodes.find(node => node.type === "EmptyState");
  assert.ok(empty);
  empty.props.action.props.onClick();
  nodes = render();
  assert.equal(nodes.find(node => node.type === "Link" && node.props["aria-current"] === "page").props.to, "/profile#account");
  nodes.find(node => node.props?.["aria-label"] === "展开设置分类").props.onClick();
  nodes = render();
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "展开设置分类").props["aria-expanded"], true);
  nodes.find(node => node.type === "Link").props.onClick();
  assert.equal(render().find(node => node.props?.["aria-label"] === "展开设置分类").props["aria-expanded"], false);
});

test("appearance settings use the existing theme state and ignore an empty toggle selection", () => {
  const calls = [];
  const { AppearanceSettings } = loadSource("../src/app/profile/appearance-settings.tsx", {
    "@/lib/use-color-theme": { useColorTheme: () => "light" },
    "@/lib/theme": { applyColorTheme: value => calls.push(["apply", value]), saveColorTheme: value => calls.push(["save", value]) },
  });
  const group = descendants(AppearanceSettings()).find(node => node.type === "ToggleGroup");
  assert.equal(group.props.value, "light");
  group.props.onValueChange("");
  assert.deepEqual(calls, []);
  group.props.onValueChange("dark");
  assert.deepEqual(calls, [["apply", "dark"], ["save", "dark"]]);
});


test("navigation highlights the active route and fills its icon", () => {
  const { NavPill } = loadSource("../src/components/top-nav.tsx", {}, {}, "\nexport { NavPill };\n");
  const item = { href: "/canvas", label: "无限画布", icon: "canvas" };
  for (const [pathname, active] of [["/canvas", true], ["/canvas/project", true], ["/studio", false]]) {
    const nodes = descendants(NavPill({ item, pathname, compact: true, onPreloadRoute() {} }));
    assert.equal(nodes.find(node => node.type === "Button").props.variant, active ? "secondary" : "ghost");
    assert.equal(nodes.find(node => node.type === "NavigationIcon").props.active, active);
    assert.equal(nodes.find(node => node.type === "NavigationIcon").props.name, "canvas");
  }
});

test("navigation icons switch from outline to solid when active", () => {
  const { NavigationIcon } = loadSource("../src/components/navigation-icon.tsx");
  for (const name of ["home", "canvas", "workflow", "material", "asset", "users", "shield", "logs", "settings"]) {
    const outline = NavigationIcon({ name, className: "icon-size" });
    const solid = NavigationIcon({ name, active: true, className: "icon-size" });
    assert.ok(outline.type);
    assert.equal(outline.type, solid.type);
    assert.equal(outline.props.weight, "regular");
    assert.equal(solid.props.weight, "fill");
    assert.equal(outline.props.className, solid.props.className);
    assert.equal(solid.props["aria-hidden"], "true");
  }
});

test("the account menu contains account actions while theme switching stays independent", () => {
  const state = hooks();
  const { AccountMenu } = loadSource("../src/components/top-nav.tsx", {
    react: state.react,
    "@/lib/session": { displaySubjectId: () => "admin" },
  }, {}, "\nexport { AccountMenu };\n");
  const nodes = descendants(state.render(AccountMenu, { session: { name: "Admin", role: "admin" }, roleLabel: "管理员", pathname: "/studio", onPreloadRoute() {}, onLogout() {} }));
  assert.equal(nodes.filter(node => node.type === "ThemeToggle").length, 0);
  assert.ok(nodes.find(node => node.type === "Link" && node.props.to === "/profile"));
});

test("library sidebar preserves desktop collapse and mobile filtering across viewport changes", () => {
  for (const desktop of [false, true]) {
    const state = hooks();
    let resize;
    const query = { matches: desktop, addEventListener: (_, listener) => { resize = listener; }, removeEventListener() {} };
    class Target {
      constructor(filter) { this.filter = filter; }
      closest(selector) { return selector === "[data-library-filter]" && this.filter ? this : null; }
    }
    const { LibraryWorkspace } = loadSource("../src/components/library-workspace.tsx", { react: { ...state.react, useId: () => "library-sidebar" } }, { Element: Target, window: { matchMedia: () => query } });
    const render = () => state.render(LibraryWorkspace, { title: "工作流", sidebar: "categories", children: toggle => toggle });
    const toggle = tree => descendants(tree).find(node => node.props?.["aria-expanded"] !== undefined);
    const aside = tree => descendants(tree).find(node => node.type === "aside");
    let tree = render();
    state.effects.forEach(effect => effect());
    assert.equal(toggle(tree).props["aria-expanded"], desktop);
    assert.equal(toggle(tree).props["aria-controls"], aside(tree).props.id);
    if (desktop) {
      toggle(tree).props.onClick();
      tree = render();
      assert.equal(toggle(tree).props["aria-expanded"], false);
      assert.equal(aside(tree).props.inert, true);
    }
    toggle(tree).props.onClick();
    tree = render();
    assert.equal(toggle(tree).props["aria-expanded"], true);
    const sidebar = descendants(tree).find(node => node.type === "div" && node.props?.onClick);
    sidebar.props.onClick({ target: new Target(false) });
    assert.equal(toggle(render()).props["aria-expanded"], true);
    sidebar.props.onClick({ target: new Target(true) });
    assert.equal(toggle(render()).props["aria-expanded"], desktop, "only mobile filter selection dismisses the panel");
    if (desktop) {
      tree = render();toggle(tree).props.onClick();
      query.matches = false;resize();
      assert.equal(toggle(render()).props["aria-expanded"], false);
      query.matches = true;resize();
      assert.equal(toggle(render()).props["aria-expanded"], false, "resizing retains the desktop collapse preference");
    }
  }
});

test("library sidebar animates position without resizing content and cancels interrupted motion", () => {
  for (const reducedMotion of [false, true]) {
    const state = hooks();
    const effects = [];
    const animations = [];
    let left = 248;
    const content = {
      getBoundingClientRect: () => ({ left }),
      animate(keyframes) {
        const animation = { keyframes, cancelled: false, cancel() { this.cancelled = true; } };
        animations.push(animation);
        return animation;
      },
    };
    const { LibraryWorkspace } = loadSource("../src/components/library-workspace.tsx", {
      react: { ...state.react, useId: () => "sidebar", useLayoutEffect: effect => effects.push(effect) },
    }, { window: { matchMedia: query => ({ matches: query.includes("reduced-motion") ? reducedMotion : true }) } });
    const render = () => state.render(LibraryWorkspace, { title: "工作流", children: toggle => toggle });
    let tree = render();
    tree.props.children.at(-1).props.ref.current = content;
    effects.at(-1)();
    const toggle = tree => descendants(tree).find(node => node.props?.["aria-expanded"] !== undefined);
    toggle(tree).props.onClick();
    left = 0;
    tree = render();
    const cleanup = effects.at(-1)();
    assert.equal(animations.length, reducedMotion ? 0 : 1);
    if (reducedMotion) continue;
    assert.equal(animations[0].keyframes[0].transform, "translateX(248px)");
    assert.ok(animations[0].keyframes.every(frame => Object.keys(frame).join() === "transform"));
    left = 80;
    toggle(tree).props.onClick();
    cleanup();
    assert.equal(animations[0].cancelled, true);
    left = 248;
    render();
    effects.at(-1)();
    assert.equal(animations[1].keyframes[0].transform, "translateX(-168px)", "resume from the current visual position");
  }
});

test("workflow cards open the runner from the name and protect read-only entries", () => {
  const { WorkflowCard } = loadSource("../src/app/workflows/creative-workflow-workspace.tsx", {}, {}, "\nexport { WorkflowCard };");
  const calls = [];
  const actions = Object.fromEntries(["onRun", "onEdit", "onCopy", "onDelete"].map(name => [name, () => calls.push(name)]));
  for (const editable of [true, false]) {
    calls.length = 0;
    const workflow = { name: "海报", description: "海报模板", mode: "single_image", scope: "public", variables: [], template_references: [], editable };
    const nodes = descendants(WorkflowCard({ workflow, ...actions }));
    nodes.find(node => node.props?.["aria-label"] === "运行工作流：海报").props.onClick();
    assert.deepEqual(calls, ["onRun"]);
    const controls = nodes.filter(node => node.type === "TooltipButton");
    assert.deepEqual(controls.map(node => node.props.tooltip), editable ? ["编辑", "复制", "删除"] : ["复制"]);
    controls.forEach(node => node.props.onClick());
    assert.deepEqual(calls, editable ? ["onRun", "onEdit", "onCopy", "onDelete"] : ["onRun", "onCopy"]);
  }
});

test("workflow list passes the selected workflow to actions and protects shared entries", () => {
  const { WorkflowList } = loadSource("../src/app/workflows/workflow-list.tsx");
  const own = { id: "own", name: "自己的工作流", editable: true, scope: "private" };
  const shared = { id: "shared", name: "共享工作流", editable: false, scope: "public" };
  const calls = [];
  const callbacks = Object.fromEntries(["onRun", "onEdit", "onCopy", "onDelete"].map(action => [action, workflow => calls.push([action, workflow.id])]));
  const rows = descendants(WorkflowList({ items: [own, shared], ...callbacks })).filter(node => node.type === "TableRow" && node.key);
  const ownNodes = descendants(rows[0]);
  ownNodes.find(node => node.props?.["aria-label"] === "运行工作流：自己的工作流").props.onClick();
  const ownActions = ownNodes.filter(node => node.type === "DropdownMenuItem");
  assert.equal(ownActions.length, 3);
  ownActions.forEach(node => node.props.onSelect());
  const sharedActions = descendants(rows[1]).filter(node => node.type === "DropdownMenuItem");
  assert.equal(sharedActions.length, 1);
  sharedActions[0].props.onSelect();
  assert.deepEqual(calls, [["onRun", "own"], ["onEdit", "own"], ["onCopy", "own"], ["onDelete", "own"], ["onCopy", "shared"]]);
});

test("asset list preserves selection and only exposes allowed mutations", () => {
  const { AssetListRow } = loadSource("../src/app/assets/asset-display.tsx", { "@/app/assets/asset-library": { formatAssetCreatedTime: value => value } });
  for (const kind of ["text", "image"]) {
    const calls = [];
    const props = { asset: { id: "one", title: "资产", kind, createdAt: "today" }, onOpen: () => calls.push("open"), onCopy: () => calls.push("copy"), onDownload: () => calls.push("download"), onSelectedChange: value => calls.push(value) };
    const nodes = descendants(AssetListRow(props));
    nodes.find(node => node.type === "Checkbox").props.onCheckedChange(true);
    nodes.find(node => node.props?.["aria-label"] === "查看资产 资产").props.onClick();
    const menu = nodes.filter(node => node.type === "DropdownMenuItem");
    assert.equal(menu.length, 2);
    menu[1].props.onSelect();
    assert.deepEqual(calls, [true, "open", kind === "text" ? "copy" : "download"]);
    const editable = descendants(AssetListRow({ ...props, selected: true, onEdit: () => calls.push("edit"), onDelete: () => calls.push("delete") }));
    const editableMenu = editable.filter(node => node.type === "DropdownMenuItem");
    assert.equal(editableMenu.length, 4);
    editableMenu[2].props.onSelect();
    editableMenu[3].props.onSelect();
    assert.deepEqual(calls.slice(-2), ["edit", "delete"]);
  }
});

test("asset card selection and compact actions stay independent and respect available permissions", async () => {
  const state = hooks();
  const copyState = hooks();
  const copied = [];
  const { CodeBlockCopyButton } = loadSource("../src/components/ui/code-block.tsx", {
    react: copyState.react,
    "class-variance-authority": { cva: () => () => "" },
    "@/lib/clipboard-text": { copyClipboardText: async text => copied.push(text) },
  });
  const { AssetCard } = loadSource("../src/app/assets/asset-display.tsx", {
    react: state.react,
    "@/app/assets/asset-library": { assetModel: () => "complete-model-name", formatAssetCreatedTime: value => value },
    "@/components/ui/code-block": { CodeBlockCopyButton },
  });
  for (const kind of ["image", "text"]) {
    const calls = [];
    const props = {
      asset: { id: "one", title: "资产", kind, content: "资产完整文本", createdAt: "today", visibility: "private", owned: true, source: "创作台" },
      onOpen: () => calls.push("open"), onDownload: () => calls.push("download"),
      onSelectedChange: value => calls.push(value),
    };
    let nodes = descendants(state.render(AssetCard, props));
    nodes.find(node => node.type === "Checkbox").props.onCheckedChange(true);
    assert.deepEqual(calls, [true]);
    const action = label => nodes.find(node => node.type === "Button" && node.props["aria-label"] === label);
    if (kind === "text") {
      const copy = nodes.find(node => node.type === CodeBlockCopyButton);
      assert.equal(copy.props.value, props.asset.content);
      descendants(copyState.render(CodeBlockCopyButton, copy.props)).find(node => node.type === "Button").props.onClick(event(null));
      await flush();
      assert.deepEqual(copied, [props.asset.content]);
      assert.deepEqual(calls, [true]);
    } else {
      action("下载资产").props.onClick();
    }
    assert.equal(action("编辑资产"), undefined);
    assert.equal(action("删除资产"), undefined);
    nodes = descendants(state.render(AssetCard, { ...props, onEdit: () => calls.push("edit"), onDelete: () => calls.push("delete") }));
    action("编辑资产").props.onClick();
    action("删除资产").props.onClick();
    action("查看资产 资产").props.onClick();
    assert.deepEqual(calls, [true, ...(kind === "text" ? [] : ["download"]), "edit", "delete", "open"]);
    const model = nodes.find(node => node.props?.["data-asset-model"] !== undefined);
    assert.ok(descendants(model).some(node => node.props?.children === "complete-model-name"));
  }
});

test("tag creation snapshots selected assets and preserves removal from the current tag", async () => {
  const state = hooks();
  const mutations = [];
  const changes = [];
  const { AssetGroupMenu } = loadSource("../src/app/assets/asset-groups.tsx", {
    react: state.react,
    sonner: { toast: { success() {} } },
    "@/lib/my-assets-core": { createMyAssetId: () => "new-tag" },
  });
  const props = { state: { groups: [{ id: "tag", name: "品牌", assetKeys: ["self:a"] }], loading: false, busy: false, error: "", mutate: async (method, body) => { mutations.push([method, body]); return true; } }, filter: "tag", onFilterChange: value => changes.push(value), selectedKeys: ["self:a"], availableKeys: new Set(["self:a"]) };
  props.state.rows = assetGroupRows(props.state.groups);
  const render = (extra = {}) => state.render(AssetGroupMenu, { ...props, ...extra });
  let tree = render();
  descendants(tree).find(node => node.type === "Button" && node.props.children?.includes("新建标签")).props.onClick();
  tree = render({ selectedKeys: ["self:b"] });
  descendants(tree).find(node => node.type === "Input").props.onChange({ target: { value: "新标签" } });
  tree = render({ selectedKeys: ["self:b"] });
  descendants(tree).find(node => node.type === "form").props.onSubmit({ preventDefault() {} });
  await flush();
  assert.equal(mutations[0][0], "POST");
  assert.equal(JSON.stringify(mutations[0][1]), JSON.stringify({ id: "new-tag", name: "新标签", add: ["self:a"] }));
  assert.deepEqual(changes, ["new-tag"]);
  tree = render();
  const action = descendants(tree).find(node => node.type === "Button" && node.props.children?.includes("移出当前标签"));
  assert.ok(action);
  action.props.onClick();
  await flush();
  assert.equal(mutations.at(-1)[0], "PATCH");
  assert.equal(JSON.stringify(mutations.at(-1)[1]), JSON.stringify({ id: "tag", remove: ["self:a"] }));
});

test("bulk tag actions are directly available and preserve addition, disabled states, and retry", async () => {
  const state = hooks();
  const mutations = [];
  let retries = 0;
  const { AssetGroupMenu } = loadSource("../src/app/assets/asset-groups.tsx", {
    react: state.react,
    sonner: { toast: { success() {} } },
  });
  const props = {
    state: {
      groups: [{ id: "tag", name: "品牌", assetKeys: ["self:a"] }],
      loading: false, busy: false, error: "",
      mutate: async (method, body) => { mutations.push([method, JSON.parse(JSON.stringify(body))]); return true; },
      reload: () => retries++,
    },
    filter: "tag", onFilterChange() {}, selectedKeys: ["self:a", "self:b"], availableKeys: new Set(["self:a", "self:b"]),
  };
  props.state.rows = assetGroupRows(props.state.groups);
  const render = (extra = {}) => descendants(state.render(AssetGroupMenu, { ...props, ...extra }));
  const button = (nodes, label) => nodes.find(node => node.type === "Button" && node.props.children?.includes(label));
  const nodes = render();
  assert.ok(button(nodes, "新建标签"));
  assert.equal(button(nodes, "添加到标签").props.disabled, false);
  assert.equal(nodes.some(node => node.props?.["aria-label"] === "所选资产标签操作"), false);
  nodes.find(node => node.type === "DropdownMenuItem").props.onSelect();
  await flush();
  assert.deepEqual(mutations, [["PATCH", { id: "tag", add: ["self:a", "self:b"] }]]);
  for (const change of [{ loading: true }, { busy: true }, { error: "unavailable" }]) {
    const disabled = render({ state: { ...props.state, ...change } });
    for (const label of ["新建标签", "添加到标签", "移出当前标签"]) assert.equal(button(disabled, label).props.disabled, true);
    assert.equal(disabled.find(node => node.type === "DropdownMenuItem").props.disabled, true);
  }
  const failed = render({ state: { ...props.state, error: "unavailable" } });
  button(failed, "重试读取标签").props.onClick();
  assert.equal(retries, 1);
  assert.equal(button(render({ state: { ...props.state, groups: [], rows: [] } }), "添加到标签").props.disabled, true);
  assert.equal(button(render({ selectedKeys: ["self:b"] }), "移出当前标签").props.disabled, true);
  assert.equal(button(render({ filter: "all" }), "移出当前标签"), undefined);
  const sidebar = render({ selectedKeys: [] });
  assert.ok(sidebar.find(node => node.props?.["aria-label"] === "新建标签"));
  assert.equal(sidebar.some(node => node.type === "DropdownMenuItem"), false);
});

test("tag row menus rename and delete only their own tag while preserving the active filter", async () => {
  for (const filter of ["all", "one", "two"]) {
    for (const operation of ["rename", "delete"]) {
      const state = hooks();
      const mutations = [], changes = [];
      const { AssetGroupMenu } = loadSource("../src/app/assets/asset-groups.tsx", {
        react: state.react, sonner: { toast: { success() {} } },
      });
      const groups = [{ id: "one", name: "标签1", assetKeys: ["self:a"] }, { id: "two", name: "标签2", assetKeys: ["self:b"] }];
      const props = {
        state: { groups, loading: false, busy: false, error: "", mutate: async (method, body) => { mutations.push([method, JSON.parse(JSON.stringify(body))]); return true; } },
        filter, onFilterChange: value => changes.push(value), selectedKeys: [], availableKeys: new Set(), group: groups[1],
      };
      props.state.rows = assetGroupRows(groups);
      const render = (extra = {}) => descendants(state.render(AssetGroupMenu, { ...props, ...extra }));
      let nodes = render();
      assert.ok(nodes.find(node => node.props?.["aria-label"] === "标签“标签2”的操作"));
      nodes.find(node => node.type === "DropdownMenuItem" && node.props.children.includes(operation === "delete" ? "删除标签" : "编辑标签")).props.onSelect();
      nodes = render({ filter: "one" });
      assert.deepEqual(mutations, [], "opening an action does not mutate tags");
      if (operation === "delete") {
        const confirmation = nodes.find(node => node.type === "ConfirmDialog");
        assert.equal(confirmation.props.open, true);
        assert.equal(confirmation.props.title, "删除标签“标签2”？");
        assert.match(confirmation.props.description, /所有资产和其他标签都会保留/);
        confirmation.props.onOpenChange(false);
        assert.deepEqual(mutations, [], "cancel never deletes tags");
        nodes = render();
        nodes.find(node => node.type === "DropdownMenuItem" && node.props.children.includes("删除标签")).props.onSelect();
        render().find(node => node.type === "ConfirmDialog").props.onConfirm();
      } else {
        const input = nodes.find(node => node.type === "Input");
        assert.equal(input.props.value, "标签2");
        input.props.onChange({ target: { value: "新名称" } });
        render().find(node => node.type === "form").props.onSubmit({ preventDefault() {} });
      }
      await flush();
      assert.deepEqual(mutations, [[operation === "delete" ? "DELETE" : "PATCH", operation === "delete" ? { id: "two" } : { id: "two", name: "新名称" }]]);
      assert.deepEqual(changes, operation === "delete" && filter === "two" ? ["all"] : []);
    }
  }
});

test("workflow attachments preserve reference order, movement bounds, removal and original links", () => {
  const { WorkflowReferenceGrid } = loadSource("../src/app/workflows/workflow-reference-grid.tsx");
  const references = [{ id: "first", name: "first.png", url: "/first.png" }, { id: "last", name: "last.png", url: "/last.png" }];
  const moves = [], removed = [];
  const props = { references, className: "grid-cols-2", onMove: (...args) => moves.push(args), onRemove: id => removed.push(id) };
  const tree = WorkflowReferenceGrid(props);
  assert.equal(tree.type, "AttachmentGroup");
  const actions = descendants(tree).filter(node => node.type === "AttachmentAction");
  const byName = name => actions.find(node => node.props["aria-label"] === name);
  assert.equal(byName("前移 first.png").props.disabled, true);
  assert.equal(byName("后移 last.png").props.disabled, true);
  byName("后移 first.png").props.onClick();
  byName("移除参考图 last.png").props.onClick();
  assert.deepEqual(moves, [["first", 1]]);
  assert.deepEqual(removed, ["last"]);
  assert.ok(descendants(WorkflowReferenceGrid({ ...props, disabled: true })).filter(node => node.type === "AttachmentAction").every(node => node.props.disabled));
  const readonly = WorkflowReferenceGrid({ references, className: "grid-cols-4", openOriginal: true });
  assert.equal(descendants(readonly).filter(node => node.type === "AttachmentAction").length, 0);
  const links = descendants(readonly).filter(node => node.type === "a");
  assert.deepEqual(links.map(node => node.props.href), references.map(ref => ref.url));
  assert.ok(links.every(node => node.props.target === "_blank" && node.props.rel === "noreferrer"));
});

test("test results represent only completed dry-run checks and retain their full labels", () => {
  const { TestResults } = loadSource("../src/components/ai-elements/test-results.tsx");
  const checks = ["创建请求符合契约", "查询响应解析通过"];
  const tree = TestResults({ checks, label: "插件干跑检查结果" });
  assert.equal(tree.props["aria-label"], "插件干跑检查结果");
  const titles = descendants(tree).filter(node => node.type === "TraceTitle").map(node => node.props.children);
  assert.ok(checks.every(check => titles.includes(check)));
  assert.ok(descendants(tree).some(node => node.type === "TraceCollapsibleTrigger"));
  assert.equal(descendants(tree).filter(node => node.type === "TraceLine" && node.props.status).length, 0);
});

test("code block copying reports failures, supports text actions and respects cancelled clicks", async () => {
  const state = hooks();
  const copied = [], errors = [];
  let reject = false;
  const { CodeBlockCopyButton } = loadSource("../src/components/ui/code-block.tsx", {
    react: state.react,
    "class-variance-authority": { cva: () => () => "" },
    "@/lib/clipboard-text": { copyClipboardText: async text => { if (reject) throw new Error("剪贴板被拒绝"); copied.push(text); } },
    sonner: { toast: { error: text => errors.push(text) } },
  });
  const props = { value: "node canvas-agent/server.mjs", children: "复制源码" };
  let tree = state.render(CodeBlockCopyButton, props);
  let button = descendants(tree).find(node => node.type === "Button");
  assert.ok(button.props.children.includes("复制源码"));
  assert.equal(button.props["aria-label"], undefined, "Text actions must keep their visible accessible name");
  button.props.onClick(event(null));
  await flush();
  assert.deepEqual(copied, [props.value]);
  tree = state.render(CodeBlockCopyButton, props);
  assert.equal(descendants(tree).find(node => node.type === "Button").props["data-copied"], true);
  reject = true;
  button.props.onClick(event(null));
  await flush();
  assert.deepEqual(errors, ["剪贴板被拒绝"]);
  tree = state.render(CodeBlockCopyButton, { ...props, onClick: click => click.preventDefault() });
  descendants(tree).find(node => node.type === "Button").props.onClick(event(null));
  await flush();
  assert.equal(errors.length, 1);
});

test("copy feedback applies only to the copied value, including delayed writes", async () => {
  for (const delayed of [false, true]) {
    const state = hooks();
    let finish;
    const { CodeBlockCopyButton } = loadSource("../src/components/ui/code-block.tsx", {
      react: state.react,
      "class-variance-authority": { cva: () => () => "" },
      "@/lib/clipboard-text": { copyClipboardText: () => delayed ? new Promise(resolve => { finish = resolve; }) : Promise.resolve() },
    });
    const render = value => descendants(state.render(CodeBlockCopyButton, { value })).find(node => node.type === "Button");
    const button = render("原提示词");
    assert.equal(button.props.type, "button", "Copying must never submit a surrounding form");
    button.props.onClick(event(null));
    if (!delayed) {
      await flush();
      assert.equal(render("原提示词").props["data-copied"], true);
    }
    assert.notEqual(render("修改后的提示词").props["data-copied"], true);
    if (delayed) {
      finish();
      await flush();
      assert.notEqual(render("修改后的提示词").props["data-copied"], true);
    }
  }
});

test("canvas conversation memoization refreshes attachments, checkpoints and action handlers", () => {
  const comparisons = [];
  loadSource("../src/app/canvas/canvas-agent-conversation.tsx", {
    "./canvas-document-equality": { canvasDocumentValuesEqual },
    react: { lazy, memo: (component, compare) => { if (compare) comparisons.push(compare); return component; } },
  });
  const compare = comparisons[0];
  assert.equal(typeof compare, "function");
  const request = { id: "request", role: "user", text: "参考资产", references: [{ id: "asset", type: "image", url: "/image", title: "参考图" }] };
  const props = { task: { id: "request", request, replies: [] }, runStatus: "running" };
  assert.equal(compare(props, props), true);
  const withRequest = patch => ({ ...props, task: { ...props.task, request: { ...request, ...patch } } });
  assert.equal(compare(props, withRequest({ references: [{ ...request.references[0], source: "attachment" }] })), false);
  assert.equal(compare(props, withRequest({ agentStateBefore: { phase: "intake" } })), false);
  for (const name of ["onEdit", "onRetry", "onSaveEdit", "onCancelEdit", "onResume", "onChooseMedia", "handleFocusNode", "components", "renderText"]) {
    assert.equal(compare(props, { ...props, [name]: () => {} }), false, name);
  }
  assert.equal(compare(props, { ...props, runStatus: "success" }), false);
});

test("canvas node updates skip plain history but refresh node chips, workflows and movie summaries", () => {
  let compare;
  loadSource("../src/app/canvas/canvas-agent-conversation.tsx", {
    "./canvas-document-equality": { canvasDocumentValuesEqual },
    react: { lazy, memo: (component, comparator) => { if (comparator) compare = comparator; return component; } },
    "./agent/canvas-agent-presentation": { canvasAgentOperationContext: entry => ({ nodeId: entry.nodeId || entry.tool?.input?.nodeId || entry.tool?.output?.node?.id }) },
  });
  const reply = { id: "reply", role: "assistant", text: "已读取", status: "success" };
  const initial = { task: { id: "task", replies: [reply] }, inheritedIDs: new Set(), nodes: [{ id: "node", title: "旧名称" }], displayTraces: new Map(), timings: new Map(), components: {}, renderText() {} };
  const next = { ...initial, nodes: [{ id: "node", title: "新名称" }], components: {}, renderText() {} };
  assert.equal(compare(initial, next), true);
  assert.equal(compare(initial, { ...next, inheritedIDs: new Set([reply.id]) }), false);
  const reviewed = { ...initial.task, replies: [{ ...reply, generationReviews: [{ id: "review", choice: "generate", items: [{ node: { id: "node", type: "image" } }] }] }] };
  assert.equal(compare({ ...initial, task: reviewed }, { ...next, task: reviewed }), false);
  const delivered = { ...initial.task, replies: [{ ...reply, deliverableNodeIds: ["node"] }] };
  assert.equal(compare({ ...initial, task: delivered }, { ...next, task: delivered }), false);
  for (const text of ["查看 `node`", "参考 ```node``` 节点"]) {
    const task = { ...initial.task, replies: [{ ...reply, text }] };
    assert.equal(compare({ ...initial, task }, { ...next, task }), false);
  }
  for (const entry of [
    { type: "text", text: "生成了 `node`" },
    { type: "operation", nodeId: "node" },
    { type: "operation", tool: { input: { nodeId: "node" } } },
    { type: "operation", tool: { output: { node: { id: "node" } } } },
    { type: "operation", tool: { name: "run_canvas_workflow" } },
    { type: "operation", tool: { name: "merge_script_videos" } },
  ]) {
    const displayTraces = new Map([[reply.id, [entry]]]);
    assert.equal(compare({ ...initial, displayTraces }, { ...next, displayTraces }), false);
  }
});

test("Agent run snapshot updates skip historical tasks and refresh only the affected task status", () => {
  const state = hooks();
  let compare, serializedResults = 0;
  const tasks = Array.from({ length: 100 }, (_, index) => ({ id: `task-${index}`, request: { id: `user-${index}`, role: "user", text: "请求" }, replies: [{ id: `reply-${index}`, role: "assistant", text: "回复", status: "success" }] }));
  const { CanvasAgentConversationContent } = loadSource("../src/app/canvas/canvas-agent-conversation.tsx", {
    "./canvas-document-equality": { canvasDocumentValuesEqual },
    react: { lazy, ...state.react, memo: (component, comparator) => { if (comparator) compare = comparator; return component; } },
    "@/lib/use-stable-callback": { useStableCallback: callback => callback },
    "./agent/canvas-agent-generation-review": { canvasAgentGenerationSources },
    "./agent/canvas-agent-task-groups": { canvasAgentTaskGroups: () => tasks },
    "./agent/canvas-agent-timing": { canvasAgentTaskTimings: () => new Map() },
    "./agent/canvas-agent-presentation": {
      canvasAgentTraceIndex: () => ({}), canvasAgentDisplayTraces: () => [],
      canvasAgentResponsePresentation: () => ({ reasoning: [], sources: [] }), canvasAgentLatestTracePlan: () => undefined,
    },
    "./agent/canvas-agent-message-links": { canvasAgentProtocolUserMessageIndex: () => -1 },
  }, {}, "\nexport { CanvasAgentConversationContent };\n");
  const props = { messages: tasks.flatMap(task => [task.request, ...task.replies]), nodes: [], busy: true, editDisabled: true, onRetry() {}, onEdit() {} };
  const run = { id: "run", assistantId: "reply-99", status: "running", updatedAt: "initial", toolResult: { toJSON() { serializedResults++; return { nodes: [] }; } } };
  const render = run => descendants(state.render(CanvasAgentConversationContent, { ...props, run })).filter(node => node.type?.name === "CanvasAgentTaskItem").map(node => node.props);
  const initial = render(run);
  assert.equal(initial.length, 20);
  assert.equal(initial[0].task.id, "task-80");
  const tick = render({ ...run, updatedAt: "next snapshot" });
  const ended = render({ ...run, status: "error", updatedAt: "finished" });
  const withRun = (previous, current) => ({ ...previous, run: current.run, runStatus: current.runStatus });
  assert.equal(initial.filter((previous, index) => !compare(previous, withRun(previous, tick[index]))).length, 0, "snapshot timestamps do not affect task rendering");
  assert.deepEqual(initial.flatMap((previous, index) => compare(previous, withRun(previous, ended[index])) ? [] : [index]), [19], "only the matching task must refresh when its status changes");
  assert.equal(serializedResults, 0, "rendering must not serialize the full tool result");
  const control = (label) => descendants(state.render(CanvasAgentConversationContent, { ...props, run })).find(node => node.props?.children === label);
  for (const start of [60, 40, 20, 0]) {
    const earlier = control("更早回合");
    assert.ok(earlier, "earlier history remains available");
    earlier.props.onClick();
    const loaded = render(run);
    assert.equal(loaded.length, 20);
    assert.equal(loaded[0].task.id, `task-${start}`);
  }
  assert.equal(control("更早回合"), undefined);
  control("后续回合").props.onClick();
  assert.equal(render(run)[0].task.id, "task-20");
  control("回到最新").props.onClick();
  assert.equal(render(run)[0].task.id, "task-80");
  assert.equal(tasks.length, 100, "pagination must not truncate saved history");
  const jumpState = hooks();
  const jumped = descendants(jumpState.render(CanvasAgentConversationContent, { ...props, run, targetMessageID: "reply-9" }))
    .filter(node => node.type?.name === "CanvasAgentTaskItem").map(node => node.props);
  assert.equal(jumped.length, 20);
  assert.equal(jumped[0].task.id, "task-4");
  assert.equal(jumped[5].targetMessage.id, "reply-9");
  assert.equal(jumped[6].targetMessage, undefined);
});

test("canvas message copies preserve edit, retry and message visibility rules", () => {
  const edited = [], retried = [];
  const { CanvasAgentTaskItem } = loadSource("../src/app/canvas/canvas-agent-conversation.tsx", {
    react: { lazy, memo: component => component, useCallback: callback => callback, useMemo: create => create() },
    "./agent/canvas-agent-run-state": { canvasAgentMessageRunStatus: message => message.status, canvasAgentResultStatusUnknown: message => message?.text.startsWith("执行状态待核实：") === true },
  }, {}, "\nexport { CanvasAgentTaskItem };\n");
  const request = { id: "request", role: "user", text: "原始消息" };
  const props = {
    task: { id: "task", request, replies: [] }, inheritedIDs: new Set(), nodes: [], busy: false, editDisabled: false,
    protocolPresentation: { sources: [], reasoning: [] }, timings: new Map(), displayTraces: new Map(),
    onEdit: message => edited.push(message), onRetry: message => retried.push(message),
  };
  const render = patch => descendants(CanvasAgentTaskItem({ ...props, ...patch }));
  let nodes = render();
  let copy = nodes.find(node => node.type === "CodeBlockCopyButton");
  assert.equal(copy.props.value, request.text);
  nodes.find(node => node.props?.["aria-label"] === "编辑消息").props.onClick();
  assert.deepEqual(edited, [request]);
  assert.deepEqual(retried, []);
  const branched = [];
  render({ onBranch: message => branched.push(message) }).find(node => node.props?.["aria-label"] === "从这里分支").props.onClick();
  assert.deepEqual(branched, [request]);
  assert.equal(render({ editDisabled: true }).find(node => node.props?.["aria-label"] === "编辑消息").props.disabled, true);
  for (const patch of [
    { editingMessageID: request.id, onSaveEdit() {}, onCancelEdit() {} },
    { task: { ...props.task, request: { ...request, status: "running" } } },
    { task: { ...props.task, request: { ...request, text: "" } } },
    { task: { ...props.task, request: { ...request, questionAnswerFor: "question" } } },
  ]) assert.equal(render(patch).some(node => node.type === "CodeBlockCopyButton"), false);
  const reply = { id: "reply", role: "assistant", text: "最终回答", status: "success" };
  nodes = render({ task: { ...props.task, request: undefined, replies: [reply] }, latestAssistantID: reply.id });
  copy = nodes.find(node => node.type === "CodeBlockCopyButton");
  assert.equal(copy.props.value, reply.text);
  nodes.find(node => node.props?.["aria-label"] === "重试").props.onClick();
  assert.equal(retried[0].id, reply.id);
  assert.equal(nodes.some(node => node.props?.["aria-label"] === "编辑消息"), false);
  const hidden = render({ task: { ...props.task, request: undefined, replies: [reply] }, latestAssistantID: reply.id, pendingQuestion: reply.text });
  assert.equal(hidden.some(node => node.type === "CodeBlockCopyButton"), false);
  for (const editDisabled of [false, true]) {
    const checkpoint = render({ task: { ...props.task, request: { ...request, agentStateBefore: { phase: "intake" } }, replies: [reply] }, editDisabled }).find(node => node.type === "Checkpoint");
    assert.equal(checkpoint.props.disabled, editDisabled, "Checkpoints must follow the same edit restrictions as message actions");
  }
});

test("workflow history bounds mounted rows and keeps cleanup counts independent of page and filter", () => {
  const state = hooks();
  const { WorkflowTaskHistoryDialog } = loadSource("../src/app/workflows/workflow-task-dialogs.tsx", { react: state.react });
  const tasks = Array.from({ length: 30 }, (_, index) => ({
    id: `task-${index}`, status: index < 17 ? "success" : index < 25 ? "failed" : "running", images: [],
  }));
  let query = { page: 1, pageSize: 12, status: "all" };
  const render = (open = true) => {
    const filtered = tasks.filter(task => query.status === "all" || task.status === query.status);
    return descendants(state.render(WorkflowTaskHistoryDialog, {
      open, tasks: filtered.slice((query.page - 1) * 12, query.page * 12), localTasks: [], query,
      counts: { all: 30, running: 5, success: 17, failed: 8 }, page: query.page, total: filtered.length,
      onQueryChange(next) { query = next; }, onClose() {},
    }));
  };
  const rows = (nodes) => nodes.filter((node) => node.type?.name === "WorkflowTaskRow");
  const pager = (nodes) => nodes.find((node) => node.type === "ManagementPagination");
  assert.equal(rows(render(false)).length, 0);
  let nodes = render();
  assert.equal(rows(nodes).length, 12);
  assert.equal(pager(nodes).props.totalItems, 30);
  pager(nodes).props.onPageChange(3);
  nodes = render();
  assert.equal(rows(nodes)[0].props.task.id, "task-24");
  assert.equal(rows(nodes).length, 6);
  nodes.find((node) => node.type === "ToggleGroup").props.onValueChange("failed");
  nodes = render();
  assert.deepEqual(query, { page: 1, pageSize: 12, status: "failed" });
  assert.deepEqual(rows(nodes).map((row) => row.props.task.id), tasks.slice(17, 25).map((task) => task.id));
  assert.ok(descendants(nodes.find((node) => node.type === "ConfirmDialog").props.description).length);
  const description = nodes.find((node) => node.type === "ConfirmDialog").props.description;
  assert.ok(description.props.children.includes(25));
});

test("series runner discloses automatic image generation before starting a batch", () => {
  const state = hooks();
  const { WorkflowRunner } = loadSource("../src/app/workflows/workflow-runner.tsx", {
    react: state.react,
    "@/lib/model-config-selection": { resolveConfiguredModel: () => "image" },
    "@/app/workflows/workflow-runtime": { isWorkflowModelConfigured: () => true, resolveWorkflowTextModel: () => "text", workflowSeriesTargetCount: () => 3 },
    "@/lib/api": { imageReferenceImageLimit: () => 5 },
    "@/lib/image-options": { buildImageSize: () => "auto" },
    "./workflow-image-parameters": { generationQualityLabel, workflowImageSettings: () => ({ count: 1 }) },
  });
  function render(review, loading = false) {
    return descendants(state.render(WorkflowRunner, {
      workflow: {
        mode: "multi_image_series", config: {}, variables: [], template_references: [],
        series_config: { review_required: review, target_count: "3" },
      },
      preferences: {}, references: [], drafts: [], draftLoading: loading,
    }));
  }
  const status = nodes => nodes.find(node => node.props?.role === "status").props.children;
  const submit = nodes => nodes.filter(node => node.type === "Button").at(-1).props.children.join("");
  assert.match(submit(render(false)), /生成 3 张图片/);
  assert.match(status(render(false, true)), /自动生成/);
  assert.match(submit(render(true)), /生成提示词/);
  assert.match(status(render(true, true)), /审核/);
});

test("workflow prompt copies follow image selection and draft edits", () => {
  const state = hooks();
  const changed = [];
  const { WorkflowTaskDialog } = loadSource("../src/app/workflows/workflow-task-dialogs.tsx", {
    react: state.react,
    "@/lib/use-now": { useNow: () => 1000 },
    "./workflow-image-parameters": { generationQualityLabel },
  });
  const { SeriesDraftCard } = loadSource("../src/app/workflows/workflow-runner.tsx");
  const task = {
    id: "task", workflow_name: "隔离工作流", status: "success", started_at: 0, ended_at: 1000,
    prompt: "批次提示词", inputs: {}, references: [], config: {}, execution: {}, backend_task_ids: [], count: 3,
    images: [{ url: "/first", prompt: "第一张提示词" }, { url: "/second", prompt: "第二张提示词" }, { url: "/third" }],
  };
  const render = patch => descendants(state.render(WorkflowTaskDialog, { task: { ...task, ...patch }, now: 1000, onClose() {} }));
  let nodes = render();
  const copy = items => items.find(node => node.type === "CodeBlockCopyButton");
  assert.equal(copy(nodes).props.value, "第一张提示词");
  nodes.find(node => node.props?.["aria-label"] === "查看第 2 张结果").props.onClick();
  nodes = render();
  assert.equal(copy(nodes).props.value, "第二张提示词");
  nodes.find(node => node.props?.["aria-label"] === "查看第 3 张结果").props.onClick();
  assert.equal(copy(render()).props.value, task.prompt);
  assert.equal(copy(render({ images: [], prompt: "" })).props.disabled, true);
  const draft = { id: "draft", title: "第一张", prompt: "草稿提示词", status: "success" };
  const props = { draft, index: 0, first: true, last: true, onChange: patch => changed.push(patch) };
  nodes = descendants(SeriesDraftCard(props));
  assert.equal(copy(nodes).props.value, draft.prompt);
  nodes.find(node => node.type === "InputGroupTextarea").props.onChange({ target: { value: "修改后的草稿" } });
  assert.deepEqual(changed, [{ prompt: "修改后的草稿", status: "draft" }]);
  assert.equal(copy(descendants(SeriesDraftCard({ ...props, draft: { ...draft, ...changed[0] } }))).props.value, "修改后的草稿");
});

test("channel instruction copies retain the current endpoint, models and protocol example", () => {
  const state = hooks();
  const { ChannelParameterEditor } = loadSource("../src/components/channel-parameter-editor.tsx", { react: state.react });
  const render = props => descendants(state.render(ChannelParameterEditor, { value: "", onChange() {}, ...props }));
  for (const kind of ["image", "video", "audio"]) {
    const copy = render({ kind, baseURL: "https://isolated.example", models: ["isolated-model"] }).find(node => node.type === "CodeBlockCopyButton");
    assert.ok(copy.props.value.startsWith("Base URL：https://isolated.example\n模型列表：isolated-model\n"));
    assert.ok(copy.props.value.includes('"isolated-model": {'));
    assert.ok(copy.props.value.includes(kind === "audio" ? "/audio/speech" : kind === "video" ? "/videos" : "/images/generations"));
    assert.equal(copy.props.children, "复制说明");
  }
  const next = render({ baseURL: "https://changed.example", models: [] }).find(node => node.type === "CodeBlockCopyButton");
  assert.ok(next.props.value.startsWith("Base URL：https://changed.example\n模型列表：请填写实际模型名称\n"));
});

test("image details keep the full prompt out of a duplicate title and zoom the displayed image", () => {
  const state = hooks();
  const prompt = "生成一张横幅\n保留标题与留白";
  const { AssetPreview } = loadSource("../src/app/assets/asset-display.tsx", {
    react: state.react,
    "@/app/assets/asset-library": { assetPrompt: () => prompt, assetModel: () => "", formatAssetCreatedTime: value => value },
    "@/app/assets/asset-media": { assetMediaSummary: () => "1536 × 640" },
  });
  const render = title => descendants(state.render(AssetPreview, {
    asset: { id: "banner", title, kind: "image", tags: [], url: "/banner.png", coverUrl: "/thumb.png" },
    onClose() {}, onDownload() {},
  }));
  const nodes = render(prompt);
  assert.equal(nodes.some(node => node.type === "OverflowMarqueeText"), false);
  assert.equal(nodes.find(node => node.type === "Textarea").props.value, prompt);
  const trigger = {};
  nodes.find(node => node.props?.["aria-label"] === "放大查看图片").props.onClick({ currentTarget: trigger });
  const zoom = render(prompt).find(node => node.type === "ImageLightbox");
  assert.equal(zoom.props.images[0].src, "/banner.png");
  assert.equal(zoom.props.returnFocus, trigger);
  zoom.props.onOpenChange(false);
  const named = render("首图");
  assert.equal(named.some(node => node.type === "ImageLightbox"), false);
  assert.equal(named.find(node => node.type === "OverflowMarqueeText").props.text, "首图");
});

test("text asset preview copying follows the displayed asset content", () => {
  const state = hooks();
  const { AssetPreview } = loadSource("../src/app/assets/asset-display.tsx", {
    react: state.react,
    "@/app/assets/asset-library": { assetPrompt: () => "", assetModel: () => "", formatAssetCreatedTime: value => value },
    "@/app/assets/asset-media": { assetMediaSummary: () => "文本资产" },
  });
  const asset = { id: "isolated", title: "文本资产", kind: "text", tags: [], content: "完整文本\n第二行" };
  const render = content => descendants(state.render(AssetPreview, { asset: { ...asset, content }, onClose() {}, onDownload() {} }));
  const copy = render(asset.content).find(node => node.type === "CodeBlockCopyButton");
  assert.equal(copy.props.value, asset.content);
  assert.equal(copy.props.children, "复制文本");
  assert.equal(copy.props.variant, "outline");
  assert.equal(copy.props.size, "default");
  assert.equal(render("切换后的资产文本").find(node => node.type === "CodeBlockCopyButton").props.value, "切换后的资产文本");
});

test("prompt source row and detail copies retain their own prompt text", async () => {
  const state = hooks();
  const prompts = [
    { id: "one", title: "第一条", prompt: "第一条提示词\n完整内容", tags: [] },
    { id: "two", title: "第二条", prompt: "第二条提示词", tags: [] },
  ];
  const { PromptSourceContentDialog } = loadSource("../src/app/settings/components/prompt-source-content-dialog.tsx", { react: state.react });
  const props = { source: { id: "isolated", label: "隔离来源" }, open: true, onOpenChange() {}, onPull: async () => ({ ok: true, prompts }) };
  const render = () => descendants(state.render(PromptSourceContentDialog, props));
  render();
  state.effects.forEach(effect => effect());
  await flush();
  let nodes = render();
  assert.deepEqual(nodes.filter(node => node.type === "CodeBlockCopyButton").map(node => node.props.value), prompts.map(prompt => prompt.prompt));
  nodes.filter(node => node.type === "Button" && node.props.children === "详情")[1].props.onClick();
  nodes = render();
  const detailCopy = nodes.find(node => node.type === "CodeBlockCopyButton" && node.props.children === "复制提示词");
  assert.equal(detailCopy.props.value, prompts[1].prompt);
  assert.equal(detailCopy.props.variant, "default");
  assert.equal(detailCopy.props.size, "default");
});

test("canvas connection and share copies use the current session and generated link", async () => {
  const state = hooks();
  const { CanvasCodexConnect } = loadSource("../src/app/canvas/canvas-codex-connect.tsx", { react: state.react }, { window: { location: { origin: "https://isolated.example" } } });
  const props = { agent: { models: [], model: "isolated", connected: true, sessionId: "first-session" }, open: true, onOpenChange() {} };
  const render = sessionId => descendants(state.render(CanvasCodexConnect, { ...props, agent: { ...props.agent, sessionId } }));
  assert.equal(render("first-session").find(node => node.type === "CodeBlockCopyButton").props.value, "first-session");
  assert.equal(render("next-session").find(node => node.type === "CodeBlockCopyButton").props.value, "next-session");
  const shareState = hooks();
  const changed = [];
  const { CanvasShareDialog } = loadSource("../src/app/canvas/canvas-share-dialog.tsx", {
    react: shareState.react,
    "@/services/api/canvas": { fetchCanvasShare: async () => ({ token: "isolated-share" }) },
  }, { window: { location: { origin: "https://isolated.example" } } });
  const shareProps = { projectID: "isolated", onShareChange: value => changed.push(value), beforeShare: async () => true, onClose() {} };
  shareState.render(CanvasShareDialog, shareProps);
  shareState.effects.forEach(effect => effect());
  await flush();
  const copy = descendants(shareState.render(CanvasShareDialog, shareProps)).find(node => node.type === "CodeBlockCopyButton");
  assert.equal(copy.props.value, "https://isolated.example/share/canvas/isolated-share");
  assert.equal(copy.props.variant, "default");
  assert.equal(copy.props.size, "default");
  assert.deepEqual(changed, [true]);
});

test("system Skill attachment removal preserves other files and locks while reading", async () => {
  const state = hooks();
  const { SkillManager } = loadSource("../src/app/canvas/canvas-agent-skill-picker.tsx", {
    react: state.react,
    "@/lib/session": { getCachedAuthSession: () => ({ key: "isolated", role: "admin" }) },
  }, { TextEncoder }, "\nexport { SkillManager };\n");
  const props = { open: true, onClose() {} };
  let tree = state.render(SkillManager, props);
  descendants(tree).find(node => node.type === "Toggle" && node.props.children === "系统").props.onClick();
  tree = state.render(SkillManager, props);
  descendants(tree).find(node => node.type === "Button" && node.props.children?.includes("新建")).props.onClick();
  tree = state.render(SkillManager, props);
  const fileInput = descendants(tree).find(node => node.type === "input" && node.props.multiple);
  const files = [{ name: "one.md", size: 4, text: async () => "one" }, { name: "two.txt", size: 4, text: async () => "two" }];
  fileInput.props.onChange({ target: { files, value: "" } });
  await flush();
  tree = state.render(SkillManager, props);
  let actions = descendants(tree).filter(node => node.type === "AttachmentAction");
  assert.equal(actions.length, 2);
  actions[0].props.onClick();
  tree = state.render(SkillManager, props);
  actions = descendants(tree).filter(node => node.type === "AttachmentAction");
  assert.deepEqual(actions.map(node => node.props["aria-label"]), ["移除 references/two.txt"]);
  let finish;
  fileInput.props.onChange({ target: { files: [{ name: "pending.md", size: 1, text: () => new Promise(resolve => { finish = resolve; }) }], value: "" } });
  tree = state.render(SkillManager, props);
  assert.ok(descendants(tree).filter(node => node.type === "AttachmentAction").every(node => node.props.disabled));
  finish("pending");
  await flush();
});

test("public reference URL attachments preserve validation, limits, removal and disabled state", () => {
  const state = hooks();
  const changed = [];
  const { PublicReferenceURLList } = loadSource("../src/app/image/components/image-composer.tsx", {
    react: state.react,
    "@/lib/public-reference-url": { isPublicReferenceURL: value => value.startsWith("https://") },
  }, {}, "\nexport { PublicReferenceURLList };\n");
  const props = { label: "参考视频", values: ["https://example.org/one.mp4", "https://example.org/two.mp4"], max: 3, onChange: values => changed.push(values) };
  let tree = state.render(PublicReferenceURLList, props);
  const actions = descendants(tree).filter(node => node.type === "AttachmentAction");
  assert.equal(actions.length, 2);
  actions[0].props.onClick();
  assert.deepEqual(changed, [[props.values[1]]]);
  tree = state.render(PublicReferenceURLList, { ...props, disabled: true });
  assert.ok(descendants(tree).filter(node => node.type === "AttachmentAction").every(node => node.props.disabled));
  tree = state.render(PublicReferenceURLList, { ...props, showValues: false });
  assert.equal(descendants(tree).filter(node => node.type === "Attachment").length, 0);
  descendants(tree).find(node => node.type === "InputGroupInput").props.onChange({ target: { value: "https://example.org/new.mp4" } });
  tree = state.render(PublicReferenceURLList, props);
  descendants(tree).find(node => node.type === "TooltipButton").props.onClick();
  assert.deepEqual(changed[1], [...props.values, "https://example.org/new.mp4"]);
});


test("contract document attachments select and repeat files, expose metadata and disable both actions", () => {
  const state = hooks();
  const changes = [];
  const { VideoContractDocumentUpload } = loadSource("../src/app/settings/components/video-contract-document-upload.tsx", { react: state.react });
  const props = { file: null, disabled: false, onChange: file => changes.push(file) };
  let tree = state.render(VideoContractDocumentUpload, props);
  let nodes = descendants(tree);
  assert.equal(nodes.find(node => node.type === "Attachment").props.state, "idle");
  const input = nodes.find(node => node.type === "input");
  let picks = 0;
  input.props.ref.current = { click() { picks++; } };
  nodes.find(node => node.type === "AttachmentTrigger").props.onClick();
  const file = { name: "视频接口.md", size: 2048 };
  const target = { files: [file], value: "document.md" };
  input.props.onChange({ target });
  assert.equal(target.value, "");
  input.props.onChange({ target: { files: [file], value: "document.md" } });
  assert.deepEqual(changes, [file, file]);
  tree = state.render(VideoContractDocumentUpload, { ...props, file });
  nodes = descendants(tree);
  assert.equal(nodes.find(node => node.type === "AttachmentTitle").props.children, file.name);
  assert.match(nodes.find(node => node.type === "AttachmentDescription").props.children, /2 KB/);
  nodes.find(node => node.type === "AttachmentAction" && node.props["aria-label"] === "更换文档").props.onClick();
  assert.equal(picks, 2);
  nodes.find(node => node.type === "AttachmentAction" && node.props["aria-label"] === "移除文档").props.onClick();
  assert.equal(changes.at(-1), null);
  tree = state.render(VideoContractDocumentUpload, { ...props, file, disabled: true });
  assert.ok(descendants(tree).filter(node => ["AttachmentAction", "input"].includes(node.type)).every(node => node.props.disabled));
});

test("contract material previews use disabled upload controls and preserve rule visibility and limits", () => {
  const hidden = new Set();
  const { ContractReferenceMaterialPreview } = loadSource("../src/app/settings/components/video-model-contracts-card.tsx", {
    "@/lib/video-model-contracts": { videoContractUIState: () => ({ hidden }) },
  }, {}, "\nexport { ContractReferenceMaterialPreview };\n");
  const contract = { capability: { first_frame_image_limit: 2, references: { image: 3, video: 2, audio: 1, total: 6 } } };
  const render = () => descendants(ContractReferenceMaterialPreview({ contract, ruleValues: {} }));
  let uploads = render().filter(node => node.type === "ReferenceFileUpload");
  assert.deepEqual(uploads.map(node => node.props.label), ["上传首帧", "上传尾帧", "上传参考图", "上传参考视频", "上传参考音频"]);
  assert.deepEqual(uploads.map(node => node.props.remaining ?? 1), [1, 1, 3, 2, 1]);
  assert.ok(uploads.every(node => node.props.disabled));
  hidden.add("last_frame");
  hidden.add("reference_video");
  uploads = render().filter(node => node.type === "ReferenceFileUpload");
  assert.deepEqual(uploads.map(node => node.props.label), ["上传首帧", "上传参考图", "上传参考音频"]);
  contract.capability = { first_frame_image_limit: 0, references: { image: 0, video: 0, audio: 0, total: 0 } };
  assert.equal(ContractReferenceMaterialPreview({ contract, ruleValues: {} }), null);
});

test("prompt source health distinguishes pending, healthy, failed and unchecked results", () => {
  for (const [status, variant, label] of [["idle", "secondary", "尚未检查"], ["pulling", "secondary", "检查中"], ["success", "default", "正常"], ["error", "destructive", "失败"]]) {
    const state = hooks();
    const source = { id: "source", label: "Example", url: "https://example.test/prompts.json", enabled: true };
    const { PromptSourcesCard } = loadSource("../src/app/settings/components/prompt-sources-card.tsx", {
      react: state.react,
      "../store": { useSettingsStore: select => select({ config: { prompt_sources: [source] } }) },
      "@/app/image/banana-prompts": { normalizePromptMarketSources: sources => sources },
      "./use-prompt-source-pulls": { usePromptSourcePulls: () => ({ states: { source: { status } }, isPullingAll: false }) },
    });
    const badge = descendants(state.render(PromptSourcesCard)).find(node => node.type === "Badge" && node.props.children === label);
    assert.ok(badge, `Missing ${status} feedback`);
    assert.equal(badge.props.variant, variant);
  }
});

test("user actions forward the original account and lock every action while pending", () => {
  const { ManagedUserActions } = loadSource("../src/app/users/page.tsx", { react: { memo: component => component } }, {}, "\nexport { ManagedUserActions };");
  const user = { id: "account", enabled: true };
  const calls = [];
  const props = { user, isPending: false, onRole: value => calls.push(["role", value]), onToggle: value => calls.push(["toggle", value]), onDelete: value => calls.push(["delete", value]) };
  const buttons = descendants(ManagedUserActions(props)).filter(node => node.type === "Button");
  buttons.forEach(button => button.props.onClick());
  assert.deepEqual(calls.map(([action]) => action), ["role", "toggle", "delete"]);
  assert.ok(calls.every(([, value]) => value === user));
  assert.ok(descendants(ManagedUserActions({ ...props, isPending: true })).filter(node => node.type === "Button").every(node => node.props.disabled));
});

test("canvas closed overlays skip content work and retain reopen and action behavior", () => {
  const source = sourceFile("../src/app/canvas/page.tsx");
  const overlays = [];
  function visit(node) {
    if (ts.isJsxElement(node) && ["Dialog", "DropdownMenu", "Popover"].includes(node.openingElement.tagName.getText(source))) overlays.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  let projectReads = 0, nodeReads = 0;
  const calls = [];
  const state = {
    nodeInfo: null, shortcutsOpen: false, pendingPanoramaImport: null, stopTargetNodeID: "", stoppingPromptOptimization: false, clearConfirmationOpen: false,
    canvasMenuOpen: false, projectMenuOpen: false, logicalNodes: [{ id: "script" }], title: "画布", background: "dots",
    documentRef: { current: { id: "current" } }, historyRef: { current: [1] }, redoRef: { current: [] },
    get projects() { projectReads++; return [{ id: "current", title: "画布", node_count: 1 }]; },
    nodes: [{ id: "script", type: "script" }], nodesRef: { get current() { nodeReads++; return state.nodes; } },
    setNodeInfoID: () => { state.nodeInfo = null; }, setShortcutsOpen: value => { state.shortcutsOpen = value; },
    setPendingPanoramaImport: value => { state.pendingPanoramaImport = value; }, setStopTargetNodeID: value => { state.stopTargetNodeID = value; },
    setClearConfirmationOpen: value => { state.clearConfirmationOpen = value; }, setCanvasMenuOpen: value => { state.canvasMenuOpen = value; },
    setProjectMenuOpen: value => { state.projectMenuOpen = value; }, setProjectDialog() {},
    finishPanoramaImport: value => calls.push(["import", value]), confirmStopGeneration: () => calls.push(["stop"]),
    resetCanvas: () => calls.push(["clear"]), navigate() {}, runProject: value => calls.push(["activate", value]),
    canvasConfigInputs: () => [], connections: [], requestCanvasImageUpload() {}, exportImage() {}, exportProjectArchive() {}, undo() {}, redo() {},
    importRef: { current: null }, pushHistory() {}, backgroundRef: { current: "dots" }, setBackground() {},
  };
  function render(expression) {
    const overlay = overlays.find(node => node.openingElement.attributes.properties.some(attr => ts.isJsxAttribute(attr) && attr.name.text === "open" && attr.initializer?.getText(source) === `{${expression}}`));
    assert.ok(overlay, expression);
    const text = overlay.getText(source);
    const tags = Object.fromEntries([...text.matchAll(/<([A-Z]\w*)\b/g)].map(match => [match[1], match[1]]));
    const code = ts.transpileModule(`const render = () => (${text});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: "jsx" } }).outputText;
    const jsx = (type, props, ...children) => ({ type, props: { ...props, children } });
    return new Function("state", "jsx", ...Object.keys(tags), `with(state) { ${code}; return render(); }`)(state, jsx, ...Object.values(tags));
  }
  const cases = [
    ["Boolean(nodeInfo)", "nodeInfo", state.nodes[0], "DialogContent"], ["shortcutsOpen", "shortcutsOpen", true, "DialogContent"],
    ["Boolean(pendingPanoramaImport)", "pendingPanoramaImport", {}, "DialogContent"], ["Boolean(stopTargetNodeID)", "stopTargetNodeID", "script", "DialogContent"],
    ["clearConfirmationOpen", "clearConfirmationOpen", true, "DialogContent"], ["canvasMenuOpen", "canvasMenuOpen", true, "DropdownMenuContent"],
    ["projectMenuOpen", "projectMenuOpen", true, "PopoverContent"],
  ];
  for (const [expression, key, value, type] of cases) {
    assert.equal(descendants(render(expression)).some(node => node.type === type), false, `${key} closed body`);
    state[key] = value;
    assert.ok(descendants(render(expression)).some(node => node.type === type));
    render(expression).props.onOpenChange(false);
    assert.equal(descendants(render(expression)).some(node => node.type === type), false);
    state[key] = value;
    assert.ok(descendants(render(expression)).some(node => node.type === type), `${key} reopens`);
    render(expression).props.onOpenChange(false);
  }
  projectReads = nodeReads = 0;
  cases.forEach(([expression]) => render(expression));
  assert.equal(projectReads, 0); assert.equal(nodeReads, 0);
  state.stopTargetNodeID = "script";
  let nodes = descendants(render("Boolean(stopTargetNodeID)"));
  assert.ok(nodes.some(node => node.type === "DialogDescription" && node.props.children.join("").includes("脚本及其资产")));
  nodes.find(node => node.type === "Button" && node.props.children[0] === "停止").props.onClick();
  nodes.find(node => node.type === "Button" && node.props.children[0] === "继续生成").props.onClick();
  assert.equal(state.stopTargetNodeID, "");
  state.stopTargetNodeID = "video";
  state.stoppingPromptOptimization = true;
  nodes = descendants(render("Boolean(stopTargetNodeID)"));
  assert.ok(nodes.some(node => node.type === "DialogTitle" && node.props.children[0] === "停止优化？"));
  nodes.find(node => node.type === "Button" && node.props.children[0] === "继续优化").props.onClick();
  assert.equal(state.stopTargetNodeID, "");
  state.clearConfirmationOpen = true;
  descendants(render("clearConfirmationOpen")).find(node => node.type === "Button" && node.props.children[0] === "清空").props.onClick();
  state.pendingPanoramaImport = {};
  nodes = descendants(render("Boolean(pendingPanoramaImport)"));
  nodes.find(node => node.type === "Button" && node.props.children[0] === "作为普通图片导入").props.onClick();
  nodes.find(node => node.type === "Button" && node.props.children[0] === "作为全景图导入").props.onClick();
  state.projectMenuOpen = true;
  descendants(render("projectMenuOpen")).find(node => node.type === "ToggleGroup" && node.props["aria-label"] === "选择画布项目").props.onValueChange("another");
  assert.deepEqual(calls, [["stop"], ["clear"], ["import", "image"], ["import", "panorama"], ["activate", { action: "activate", project_id: "another" }]]);
});

test("closed Agent media and context menus do not build hidden forms and reopen with current data", () => {
  const mediaState = hooks();
  const { CanvasAgentMediaModelPicker } = loadSource("../src/app/canvas/canvas-agent-media-model-picker.tsx", { react: mediaState.react });
  const changes=[];
  const models={image:{value:'image-one',options:['image-one'],onChange:value=>changes.push(['image',value])},video:{value:'video-one',options:['video-one'],onChange:value=>changes.push(['video',value])}};
  const renderMedia=()=>descendants(mediaState.render(CanvasAgentMediaModelPicker,{models,disabled:false}));
  assert.equal(renderMedia().some(node=>node.type==='PopoverContent'),false);
  renderMedia().find(node=>node.type==='Popover').props.onOpenChange(true);
  let nodes=renderMedia();
  assert.ok(nodes.some(node=>node.type==='PopoverContent'));
  nodes.find(node=>node.type==='ModelPicker'&&node.props.label==='图片模型').props.onValueChange('image-two');
  nodes.find(node=>node.type==='Popover').props.onOpenChange(false);
  models.image.value='image-two';
  assert.equal(renderMedia().some(node=>node.type==='ModelPicker'),false);
  renderMedia().find(node=>node.type==='Popover').props.onOpenChange(true);
  assert.equal(renderMedia().find(node=>node.type==='ModelPicker'&&node.props.label==='图片模型').props.value,'image-two');
  assert.deepEqual(changes,[['image','image-two']]);

  const contextState=hooks();
  const { Context }=loadSource('../src/components/ai-elements/context.tsx',{react:contextState.react});
  let rowReads=0;
  const rows=[{get label(){rowReads++;return '当前模型';},value:'text-one'}];
  const props={tokens:125,limit:1000,rows};
  const renderContext=()=>descendants(contextState.render(Context,props));
  nodes=renderContext();assert.equal(nodes.some(node=>node.type==='HoverCardContent'),false);assert.equal(rowReads,0);
  nodes.find(node=>node.props?.['aria-label']==='查看上下文').props.onClick();
  nodes=renderContext();assert.ok(nodes.some(node=>node.type==='HoverCardContent'));assert.ok(rowReads>0);
  nodes.find(node=>node.type==='HoverCard').props.onOpenChange(false);
  rowReads=0;props.tokens=250;rows[0].value='text-two';
  assert.equal(renderContext().some(node=>node.type==='HoverCardContent'),false);assert.equal(rowReads,0);
  renderContext().find(node=>node.type==='HoverCard').props.onOpenChange(true);
  nodes=renderContext();assert.ok(nodes.some(node=>node.props?.children==='text-two'));
  assert.ok(nodes.some(node=>node.props?.['aria-valuenow']===25));
  const actions = { type: "Button", props: { children: "整理上下文" } };
  const actionProps = { ...props, actions };
  const renderActions = () => descendants(contextState.render(Context, actionProps));
  renderActions().find(node => node.type === "Popover").props.onOpenChange(false);
  assert.equal(renderActions().some(node => node.type === "PopoverContent"), false);
  renderActions().find(node => node.type === "Popover").props.onOpenChange(true);
  assert.ok(renderActions().some(node => node.props?.children === "整理上下文"));
});

test("canvas hidden side panel skips node changes but refreshes on reopen and account change", () => {
  let compare;
  const {CanvasSidePanel}=loadSource('../src/app/canvas/canvas-side-panel.tsx',{
    react:{...hooks().react,memo:(component,comparator)=>{if(comparator)compare=comparator;return component;}},
    '@/lib/use-stable-callback':{useStableCallback:handler=>handler},
  });
  const props={sessionKey:'account',open:false,nodes:[],selectedNodeIDs:new Set(),width:300,tab:'canvas',generationResults:[],onOpenChange(){},onWidthChange(){},onTabChange(){},onFocusNode(){},onInsertResult(){},onOpenAssets(){},onInsertPrompt(){}};
  CanvasSidePanel(props);
  assert.equal(typeof compare,'function');
  const next={...props,nodes:[{id:'new'}],selectedNodeIDs:new Set(['new']),generationResults:[{id:'new-image'}]};
  assert.equal(compare(props,next),true);
  assert.equal(compare(props,{...next,sessionKey:'another-account'}),false);
  assert.equal(compare(props,{...next,open:true}),false);
  const open={...next,open:true};assert.equal(compare(open,open),true);
  for(const [key,value] of Object.entries({nodes:[],selectedNodeIDs:new Set(),width:340,tab:'assets',generationResults:[]}))assert.equal(compare(open,{...open,[key]:value}),false,key);
  assert.equal(compare(open,{...open,open:false}),false);
});

test("Skill menus skip closed lists and retain selected skills and manager draft state", async () => {
  const state=hooks();let selectedIds=[];
  const items=[{id:'photo',name:'摄影',description:'镜头规则',enabled:true,scope:'system'}];
  const imports={react:state.react,'@/lib/session':{getCachedAuthSession:()=>({key:'isolated',role:'admin'})},'@/services/api/agent-skills':{fetchAgentSkills:async()=>({items})}};
  const {SkillPicker}=loadSource('../src/app/canvas/canvas-agent-skill-picker.tsx',imports,{AbortController},'\nexport { SkillPicker };\n');
  const render=()=>descendants(state.render(SkillPicker,{selectedIds,onChange:ids=>{selectedIds=ids;}}));
  let nodes=render();assert.equal(nodes.some(node=>node.type==='PopoverContent'),false);
  const cleanup=state.effects.map(effect=>effect());await flush();
  render().find(node=>node.type==='Popover').props.onOpenChange(true);
  nodes=render();nodes.find(node=>node.type==='Toggle').props.onClick();assert.deepEqual(selectedIds,['photo']);
  nodes.find(node=>node.type==='Popover').props.onOpenChange(false);
  assert.equal(render().some(node=>node.type==='Toggle'),false);
  render().find(node=>node.type==='Popover').props.onOpenChange(true);
  nodes=render();assert.equal(nodes.find(node=>node.type==='Toggle').props.pressed,true);
  nodes.find(node=>node.type==='Button'&&node.props.children?.includes('管理')).props.onClick();
  nodes=render();assert.equal(nodes.some(node=>node.type==='PopoverContent'),false);
  assert.equal(nodes.find(node=>node.type?.name==='SkillManager').props.open,true);
  cleanup.forEach(stop=>stop?.());

  const managerState=hooks();
  const {SkillManager}=loadSource('../src/app/canvas/canvas-agent-skill-picker.tsx',{react:managerState.react,'@/lib/session':imports['@/lib/session']},{TextEncoder},'\nexport { SkillManager };\n');
  const props={open:false,onClose(){}};
  const renderManager=()=>descendants(managerState.render(SkillManager,props));
  assert.equal(renderManager().some(node=>node.type==='DialogContent'),false);
  props.open=true;
  renderManager().find(node=>node.type==='Button'&&node.props.children?.includes('新建')).props.onClick();
  renderManager().find(node=>node.type==='Input'&&node.props.maxLength===80).props.onChange({target:{value:'未保存规则'}});
  props.open=false;assert.equal(renderManager().some(node=>node.type==='Input'),false);
  props.open=true;assert.equal(renderManager().find(node=>node.type==='Input'&&node.props.maxLength===80).props.value,'未保存规则');
});

test("prompt frame measures content and resize changes without resetting listeners on unrelated renders", () => {
  const slots = [], pending = [], frames = new Map(), listeners = new Map();
  let cursor = 0, measureCount = 0, height = 80, textHeight = 120, observed = 0, disconnected = 0, frameID = 0, resize;
  const viewport = { scrollTop: 37 };
  const textarea = {
    get scrollHeight() { return textHeight; },
    style: { set height(value) { this.measuredHeight = value; viewport.scrollTop = 0; } },
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type, handler) { assert.equal(listeners.get(type), handler); listeners.delete(type); },
  };
  const frame = {
    get clientHeight() { measureCount++; return height; },
    querySelector(selector) { return selector === 'textarea' ? textarea : viewport; },
  };
  const same = (left, right) => Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])));
  const react = {
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useCallback(callback, deps) { const index=cursor++;if(!same(slots[index]?.deps,deps)) slots[index]={deps,callback};return slots[index].callback; },
    useLayoutEffect(effect, deps) { const index=cursor++;if(!same(slots[index]?.deps,deps)){const previous=slots[index];slots[index]={deps};pending.push(()=>{previous?.cleanup?.();slots[index].cleanup=effect();});} },
  };
  const { PromptTextareaFrame } = loadSource('../src/components/generation/prompt-textarea-frame.tsx', { react }, {
    ResizeObserver: class { constructor(handler) { resize=handler; } observe(target) { assert.equal(target,frame);observed++; } disconnect() { disconnected++; } },
    requestAnimationFrame: handler => { frames.set(++frameID,handler);return frameID; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  const render = value => { cursor=0;const tree=PromptTextareaFrame({value,children:{type:'editor',props:{value}}});tree.props.ref.current=frame;while(pending.length) pending.shift()(); };
  const flushFrames = () => { for(const [id,handler] of frames){frames.delete(id);handler();} };
  render('short');
  assert.equal(textarea.style.measuredHeight,'120px');assert.equal(viewport.scrollTop,37);assert.equal(observed,1);
  const initialMeasures=measureCount;
  for(let index=0;index<4;index++) render('short');
  assert.equal(measureCount,initialMeasures,'Unchanged content must not force layout after a parent render');
  assert.equal(observed,1);assert.equal(disconnected,0);
  textHeight=640;viewport.scrollTop=240;render('long controlled replacement');
  assert.equal(textarea.style.measuredHeight,'640px');assert.equal(viewport.scrollTop,240);
  textHeight=90;listeners.get('input')();listeners.get('input')();assert.equal(frames.size,1);flushFrames();
  assert.equal(textarea.style.measuredHeight,'90px');assert.equal(viewport.scrollTop,240);
  height=200;resize();flushFrames();assert.equal(textarea.style.measuredHeight,'200px');
  listeners.get('input')();for(const slot of slots)slot?.cleanup?.();
  assert.equal(listeners.size,0);assert.equal(frames.size,0);assert.equal(disconnected,1);
});

test("illustrated library empty states keep the heading and action accessible outside decorative media", () => {
  const { EmptyState } = loadSource("../src/components/ui/empty-state.tsx");
  const action = { type: "button", props: { children: "清除筛选" } };
  const media = { type: "LibraryIllustration", props: {} };
  const nodes = descendants(EmptyState({ title: "没有匹配的工作流", headingLevel: 2, media, action }));
  const decoration = nodes.find(node => node.type === "EmptyMedia");
  assert.equal(decoration.props["aria-hidden"], "true");
  assert.equal(decoration.props.children, media);
  const heading = nodes.find(node => node.props.role === "heading");
  assert.equal(heading.props["aria-level"], 2);
  assert.equal(heading.props.children, "没有匹配的工作流");
  assert.equal(nodes.find(node => node.type === "EmptyContent").props.children, action);
});

test("only startup shows the full animation and consecutive loading steps share one delay", async () => {
  const { LoadingState } = loadSource("../src/components/ui/loading-state.tsx");
  const timers = new Map();
  let now = 0;
  let nextID = 0;
  let state = hooks();
  let scope;
  const { PageLoadingScope, PageLoading, ContentLoading } = loadSource("../src/components/page-loading.tsx", {
    react: {
      createContext: () => "LoadingContext",
      useContext: () => scope,
      useRef: initial => state.react.useRef(initial),
      useState: initial => state.react.useState(initial),
      useLayoutEffect: effect => state.react.useEffect(effect),
    },
    "@/components/ui/loading-state": { LoadingState },
  }, {
    performance: { now: () => now },
    queueMicrotask,
    window: {
      setTimeout(callback, delay) {
        timers.set(++nextID, { callback, deadline: now + delay });
        return nextID;
      },
      clearTimeout(id) { timers.delete(id); },
    },
  });
  const route = initial => {
    state = hooks();
    scope = state.render(PageLoadingScope, { initial }).props.value;
  };
  const mount = (label, component = PageLoading) => {
    state = hooks();
    const pending = state.render(component, { label });
    assert.equal(pending.props["aria-hidden"], "true");
    assert.equal(pending.props.role, undefined);
    assert.equal(pending.props.children, undefined);
    return state.effects[0]();
  };
  route(true);
  const cancel = mount("正在加载页面");
  now = 50;
  cancel();
  await Promise.resolve();
  assert.equal(timers.size, 0);

  route(true);
  const routeStartedAt = now;
  const finishRoute = mount("正在加载页面");
  now += 200;
  finishRoute();
  const finishAuth = mount("正在验证登录状态");
  await Promise.resolve();
  assert.equal(timers.size, 1);
  const [timer] = timers.values();
  assert.equal(timer.deadline - routeStartedAt, 300);
  now = timer.deadline;
  timer.callback();
  const auth = state.render(PageLoading, { label: "正在验证登录状态" });
  const initial = descendants(auth.type(auth.props));
  assert.ok(initial.some(node => node.type === "GenerationDots" && node.props.active));
  assert.ok(!initial.some(node => node.type === "Spinner" || node.type === "img"));
  finishAuth();

  const finishData = mount("正在加载画布", ContentLoading);
  assert.equal(timers.size, 0);
  const content = state.render(ContentLoading, { label: "正在加载画布" });
  const nodes = descendants(content.type(content.props));
  assert.equal(nodes.filter(node => node.props.role === "status").length, 1);
  assert.equal(nodes[0].props["aria-label"], "正在加载画布");
  assert.ok(nodes.some(node => node.type === "Spinner"));
  assert.ok(!nodes.some(node => node.type === "GenerationDots" || node.type === "Progress"));
  const skeleton = { type: "Skeleton", props: {} };
  const grid = state.render(ContentLoading, { label: "正在同步资产", children: skeleton });
  assert.equal(grid.props.role, "status");
  assert.ok(descendants(grid).includes(skeleton));
  finishData();
  await Promise.resolve();

  for (const step of ["正在重新加载", "正在加载其他页面", "正在返回原页面"]) {
    if (step !== "正在重新加载") route(false);
    const finish = mount(step);
    const [scheduled] = timers.values();
    assert.equal(scheduled.deadline - now, 300);
    now = scheduled.deadline;
    scheduled.callback();
    const page = state.render(PageLoading, { label: step });
    const navigation = descendants(page.type(page.props));
    assert.ok(navigation.some(node => node.type === "Progress" && node.props.value === null));
    assert.ok(!navigation.some(node => node.type === "GenerationDots"));
    finish();
    await Promise.resolve();
    assert.equal(timers.size, 0);
  }
});

test("compact loading keeps its spinner decorative", () => {
  const { LoadingState } = loadSource("../src/components/ui/loading-state.tsx");
  const compact = descendants(LoadingState({ compact: true, label: "正在读取" }));
  assert.equal(compact.find(node => node.type === "Spinner").props["aria-hidden"], "true");
});

test("global notifications supply the same icon family for every status and close action", () => {
  const { ErrorIndicator } = loadSource("../src/components/error-alert.tsx");
  const { default: App } = loadSource("../src/App.tsx", {
    "@/components/error-alert": { ErrorIndicator },
    "react-dom": { createPortal: child => child },
    "@/lib/use-color-theme": { useColorTheme: () => "dark" },
    "@/lib/overlay-layers": { OVERLAY_LAYER: { notification: 10 } },
  }, { document: { body: {} } });
  const toaster = descendants(App()).find(node => node.type === "Toaster");
  assert.deepEqual(Object.keys(toaster.props.icons).sort(), ["close", "error", "info", "loading", "success", "warning"]);
  assert.equal(toaster.props.icons.success.type, "CheckCircleIcon");
  assert.equal(toaster.props.icons.error.type, ErrorIndicator);
  assert.ok(descendants(ErrorIndicator()).some(node => node.type === "WarningCircleIcon"));
  assert.equal(toaster.props.toastOptions.closeButtonAriaLabel, "关闭提示");
  assert.equal(toaster.props.icons.loading.type, "Spinner");
  assert.equal(toaster.props.icons.close.type, "XIcon");
  assert.equal(toaster.props.closeButton, true);
  assert.equal(toaster.props.theme, "dark");
});

function generationReviewFixture(onPersist = async () => {}) {
  const state = hooks(), changed = [], answered = [];
  const context = (_id, _nodes, _connections, prompt) => ({ prompt, referenceImageURLs: [], referenceVideoURLs: [], referenceAudioURLs: [], firstFrameURL: null, lastFrameURL: null });
  const { CanvasAgentGenerationReview } = loadSource("../src/app/canvas/canvas-agent-generation-review.tsx", {
    react: state.react,
    "@/lib/use-relay-token-preferences": { useRelayTokenPreferences: () => ({ tokenNameForModel: () => "fixture" }) },
    "./canvas-generation-context": { buildCanvasGenerationContext: context, canvasGenerationReferenceImageURLs: () => [], canvasVideoGenerationReferences: () => ({ referenceImageURLs: [] }) },
    "./canvas-audio": { canvasAudioReferences: () => [] },
    "@/lib/video-model-capabilities": { supportsVideoFrameReferences: () => false },
  }, { window: new EventTarget(), Error });
  let props = {
    nodeIDs: ["poster"], nodes: [{ id: "poster", type: "image", title: "海报", prompt: "原始提示词", generation_model: "image-a", generation_status: "idle" }], connections: [],
    mediaModels: { image: { options: ["image-a", "image-b"] }, video: { options: [] } }, audioModels: [], generation: { imageModel: "image-a" }, busy: false,
    onChange: (id, patch) => { changed.push({ id, patch }); props = { ...props, nodes: props.nodes.map(node => node.id === id ? { ...node, ...patch } : node) }; },
    onPersist, onAnswer: (generate, nodes) => { answered.push({ generate, nodes }); return true; },
  };
  const render = patch => { props = { ...props, ...patch }; return state.render(CanvasAgentGenerationReview, props); };
  const button = (tree, label) => descendants(tree).find(node => node.type === "Button" && node.props.children === label);
  return { state, render, button, answered, changed, props: () => props };
}

const flushReviewPromises = () => new Promise(resolve => setImmediate(resolve));

test("generation review edits the real nodes, saves once, and keeps edits after a failed save", async () => {
  let rejectSave, saves = 0;
  const f = generationReviewFixture(() => { saves++; return new Promise((_, reject) => { rejectSave = reject; }); });
  let tree = f.render();
  descendants(tree).find(node => node.type === "InputGroupTextarea").props.onChange({ target: { value: "修改后的提示词" } });
  tree = f.render();
  descendants(tree).find(node => node.type === "ModelPicker").props.onValueChange("image-b");
  tree = f.render();
  descendants(tree).find(node => node.type === "CanvasImageParameterPopover").props.onChange({ generation_count: 2 });
  tree = f.render();
  f.button(tree, "确认并生成").props.onClick();
  f.button(tree, "确认并生成").props.onClick();
  assert.equal(saves, 1);
  assert.equal(f.button(f.render(), "暂不生成").props.disabled, true);
  rejectSave(new Error("保存失败"));
  await flushReviewPromises();
  tree = f.render();
  assert.equal(f.answered.length, 0);
  assert.equal(descendants(tree).find(node => node.type === "AlertDescription").props.children, "保存失败");
  assert.equal(descendants(tree).find(node => node.type === "InputGroupTextarea").props.value, "修改后的提示词");
  tree = f.render({ onPersist: async () => { saves++; } });
  f.button(tree, "确认并生成").props.onClick();
  await flushReviewPromises();
  assert.equal(saves, 2);
  assert.equal(f.answered.length, 1);
  assert.equal(f.answered[0].generate, true);
  assert.equal(f.answered[0].nodes[0].prompt, "修改后的提示词");
  assert.equal(f.answered[0].nodes[0].generation_model, "image-b");
  assert.equal(f.answered[0].nodes[0].generation_count, 2);
});

test("generation review cannot approve changed or deleted content while a save is pending", async () => {
  for (const change of ["prompt", "delete", "reference"]) {
    let finish;
    const f = generationReviewFixture(() => new Promise(resolve => { finish = resolve; }));
    const tree = f.render();
    f.button(tree, "确认并生成").props.onClick();
    if (change === "delete") f.render({ nodes: [] });
    else if (change === "reference") f.render({ nodes: f.props().nodes.map(node => ({ ...node, generation_reference_urls: ["/new.png"] })) });
    else f.render({ nodes: f.props().nodes.map(node => ({ ...node, prompt: "其他操作修改" })) });
    finish();
    await flushReviewPromises();
    assert.equal(f.answered.length, 0, change);
    assert.match(descendants(f.render()).filter(node => node.type === "AlertDescription").map(node => node.props.children).join(" "), /已变化/);
  }
});

test("generation review cancels late approval after leaving the card and defers without authorizing generation", async () => {
  let finish;
  const f = generationReviewFixture(() => new Promise(resolve => { finish = resolve; }));
  let tree = f.render();
  const cleanup = f.state.effects[0]();
  f.button(tree, "确认并生成").props.onClick();
  cleanup(); finish();
  await flushReviewPromises();
  assert.equal(f.answered.length, 0);
  const deferred = generationReviewFixture();
  tree = deferred.render();
  deferred.button(tree, "暂不生成").props.onClick();
  await flushReviewPromises();
  assert.equal(deferred.answered.length, 1);
  assert.equal(deferred.answered[0].generate, false);
});

test("Codex generation review uses the inline card and rejects stale or aborted confirmation", async () => {
  const state = hooks();
  const { useCanvasCodexApproval } = loadSource("../src/app/canvas/agent/use-canvas-codex-approval.tsx", { react: state.react });
  let current = state.render(useCanvasCodexApproval);
  const first = current.ask({ title: "审核", generationNodeIDs: ["a"] }, new AbortController().signal);
  current = state.render(useCanvasCodexApproval);
  const oldRequest = current.generationReview;
  assert.equal(current.dialog, null);
  assert.deepEqual([...oldRequest.generationNodeIDs], ["a"]);
  const controller = new AbortController();
  const second = current.ask({ title: "新的审核", generationNodeIDs: ["b"] }, controller.signal);
  assert.equal((await first).accepted, false);
  current = state.render(useCanvasCodexApproval);
  assert.equal(current.answerGeneration(oldRequest, { accepted: true }), false);
  controller.abort();
  assert.equal((await second).accepted, false);
  assert.equal(state.render(useCanvasCodexApproval).generationReview, null);
  const third = current.ask({ title: "审核修改后的内容", generationNodeIDs: ["c"] }, new AbortController().signal);
  current = state.render(useCanvasCodexApproval);
  assert.equal(current.answerGeneration(current.generationReview, { accepted: true, reviewedNodes: [{ id: "c", prompt: "新的提示词" }] }), true);
  assert.equal((await third).reviewedNodes[0].prompt, "新的提示词");
});

test("prompt candidates quote the selected content without triggering a run", () => {
  const state = hooks(), quoted = [];
  const item = { id: "favorite:one", title: "海盐海报", prompt: "保留原文", category: "海报", source: "已收藏 · 海报集", tags: ["香氛"] };
  const { CanvasAgentPromptSearch } = loadSource("../src/app/canvas/canvas-agent-prompt-search.tsx", {
    react: state.react,
    "./agent/canvas-agent-prompt-search": { canvasAgentPromptCandidates: () => [item] },
  });
  const searchTree = state.render(CanvasAgentPromptSearch, { entry: { id: "search", status: "success", tool: { name: "search_prompts", input: { keyword: "海盐", category: "海报" }, output: { total: 1, items: [item] } } }, onUsePrompt: text => quoted.push(text) });
  const candidate = descendants(searchTree).find(node => node.type?.name === "PromptCandidate");
  const tree = state.render(candidate.type, candidate.props);
  const quote = descendants(tree).find(node => node.type === "Button" && node.props.children === "引用到输入框");
  quote.props.onClick();
  assert.deepEqual(quoted, ["提示词参考：海盐海报\n来源：已收藏 · 海报集\n\n保留原文"]);
  assert.equal(descendants(tree).find(node => node.type === "CodeBlockCopyButton").props.value, "保留原文");
  item.truncated = true;
  const partial = state.render(CanvasAgentPromptSearch, { entry: { id: "search", status: "success", tool: { name: "search_prompts", input: {}, output: {} } }, onUsePrompt: text => quoted.push(text) });
  const partialCandidate = descendants(partial).find(node => node.type?.name === "PromptCandidate");
  descendants(state.render(partialCandidate.type, partialCandidate.props)).find(node => node.type === "Button" && node.props.children === "引用到输入框").props.onClick();
  assert.match(quoted[1], /提示词参考（节选）/);
});

test("generation result previews use the recorded task and disable locating a removed node", () => {
  const state = hooks(), focused = [];
  const { CanvasAgentGenerationResults } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", {
    react: { ...state.react, lazy: () => "MediaVideoPlayer" },
    "./agent/canvas-agent-generation-review": {
      canvasAgentReviewedSlots: () => [], canvasAgentMediaInfo: () => "", canvasAgentGenerationSummary: () => "", canvasAgentGenerationTime: () => undefined, canvasAgentResultNeedsVerification: () => false,
      canvasAgentReviewedStatus: () => "已完成",
      canvasAgentReviewedResult: item => item.result,
      canvasAgentReviewedOutputs: item => [item.result],
    },
  });
  const node = { id: "poster", type: "image", title: "确认的海报", prompt: "原始提示词" };
  const review = { id: "review", choice: "generate", items: [{ node, result: { ...node, task_id: "first", generation_status: "success", url: "/first.png" } }] };
  const props = { review, nodes: [{ ...node, task_id: "second", url: "/second.png" }], onFocusNode: id => focused.push(id) };
  let tree = state.render(CanvasAgentGenerationResults, props);
  assert.equal(descendants(tree).find(node => node.type?.name === "CanvasAgentResultMedia").props.node.url, "/first.png");
  descendants(tree).find(node => node.type === "Button" && node.props.children === "定位").props.onClick();
  assert.deepEqual(focused, ["poster"]);
  tree = state.render(CanvasAgentGenerationResults, { ...props, nodes: [] });
  assert.equal(descendants(tree).find(node => node.type === "Button" && node.props.children === "定位").props.disabled, true);
  tree = state.render(CanvasAgentGenerationResults, { ...props, review: { ...review, choice: "defer" } });
  assert.equal(descendants(tree).some(node => node.type?.name === "CanvasAgentResultMedia"), false);
});

test("batch download snapshots only recorded outputs, prevents duplicate clicks and permits retry after failure", async () => {
  const state = hooks(), calls = [], errors = [];
  let rejectDownload;
  const { CanvasAgentGenerationResults } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", {
    react: { ...state.react, lazy: () => "MediaVideoPlayer" },
    "./agent/canvas-agent-generation-review": {
      canvasAgentReviewedSlots: () => [], canvasAgentGenerationSummary: () => "", canvasAgentGenerationTime: () => undefined, canvasAgentResultNeedsVerification: () => false,
      canvasAgentReviewedStatus: () => "部分完成", canvasAgentReviewedResult: item => item.result, canvasAgentReviewedOutputs: item => item.outputs,
    },
    "./canvas-media-download": { downloadCanvasDeliverables(ids, nodes, name) { calls.push({ ids, nodes, name }); return new Promise((_, reject) => { rejectDownload = reject; }); } },
    sonner: { toast: { error: message => errors.push(message) } },
  }, { structuredClone, Error });
  const original = { id: "poster", type: "image", title: "海报", task_id: "old", url: "/old.png", generation_status: "success" };
  const other = { ...original, id: "second", url: "/second.png" };
  const review = { id: "review", choice: "generate", items: [{ node: original, result: original, outputs: [original, other] }] };
  const props = { review, nodes: [{ ...original, task_id: "new", url: "/replacement.png" }] };
  const button = tree => descendants(tree).find(item => item.type === "Button" && [item.props.children].flat().includes("下载本批成品（2）"));
  let tree = state.render(CanvasAgentGenerationResults, props);
  button(tree).props.onClick(); button(tree).props.onClick();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].ids, ["poster", "second"]);
  assert.equal(calls[0].name, "本批成品.zip");
  assert.equal(calls[0].nodes[0].url, "/old.png");
  original.url = "/changed-during-download.png";
  assert.equal(calls[0].nodes[0].url, "/old.png");
  rejectDownload(new Error("下载中断")); await flushReviewPromises();
  assert.deepEqual(errors, ["下载中断"]);
  tree = state.render(CanvasAgentGenerationResults, props);
  assert.equal(button(tree).props.disabled, false);
  button(tree).props.onClick();
  assert.equal(calls.length, 2);
  rejectDownload(new Error("cancelled")); await flushReviewPromises();
});

test("result actions download the recorded media once, keep retry after failure, and reference without generating", async () => {
  let resolveDownload, rejectDownload;
  const downloads = [], references = [], errors = [];
  const state = hooks();
  const { CanvasAgentResultMedia } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", {
    react: { ...state.react, lazy: () => "MediaVideoPlayer" },
    "./agent/canvas-agent-generation-review": { canvasAgentMediaInfo: () => "" },
    "./canvas-media-download": { downloadCanvasNodeMedia: node => { downloads.push(node); return new Promise((resolve, reject) => { resolveDownload = resolve; rejectDownload = reject; }); } },
    sonner: { toast: { error: message => errors.push(message) } },
  }, { Error }, "\nexport { CanvasAgentResultMedia };\n");
  const node = { id: "image", type: "image", title: "成品", task_id: "original", url: "/original.png", generation_status: "success" };
  const props = { node, label: "成品", active: true, disabled: false, onPreview() {}, onAddReference: item => references.push(item) };
  const button = (tree, text) => descendants(tree).find(item => item.type === "Button" && [item.props.children].flat().includes(text));
  let tree = state.render(CanvasAgentResultMedia, props);
  button(tree, "加入参考").props.onClick();
  assert.equal(references[0], node);
  assert.equal(downloads.length, 0);
  button(tree, "下载").props.onClick(); button(tree, "下载").props.onClick();
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].url, "/original.png");
  assert.equal(button(state.render(CanvasAgentResultMedia, props), "下载中…").props.disabled, true);
  rejectDownload(new Error("网络中断")); await flushReviewPromises();
  assert.deepEqual(errors, ["网络中断"]);
  tree = state.render(CanvasAgentResultMedia, props);
  button(tree, "下载").props.onClick();
  resolveDownload(); await flushReviewPromises();
  assert.equal(downloads.length, 2);
  tree = state.render(CanvasAgentResultMedia, { ...props, disabled: true });
  assert.equal(button(tree, "加入参考").props.disabled, true);
});

test("result cards reuse approved prompts and preview all images in their original order", () => {
  const state = hooks(), reused = [];
  const { CanvasAgentGenerationResults } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", {
    react: { ...state.react, lazy: () => "MediaVideoPlayer" },
    "./agent/canvas-agent-generation-review": {
      canvasAgentReviewedSlots: () => [], canvasAgentMediaInfo: () => "", canvasAgentGenerationSummary: () => "", canvasAgentGenerationTime: () => undefined, canvasAgentResultNeedsVerification: () => false,
      canvasAgentReviewedStatus: () => "已完成", canvasAgentReviewedResult: item => item.result,
      canvasAgentReviewedOutputs: item => [item.result, ...(item.outputs || [])],
    },
  });
  const node = { id: "one", type: "image", title: "图片", prompt: "确认时的提示词" };
  const review = { id: "review", choice: "generate", items: [{ node, result: { ...node, url: "/one.png" }, outputs: [{ ...node, id: "two", url: "/two.png" }] }] };
  const props = { review, nodes: [], active: true, onReusePrompt: prompt => reused.push(prompt) };
  let tree = state.render(CanvasAgentGenerationResults, props);
  descendants(tree).find(item => item.type === "Button" && [item.props.children].flat().includes("复用提示词")).props.onClick();
  assert.deepEqual(reused, ["确认时的提示词"]);
  const thumbs = descendants(tree).filter(item => item.type?.name === "CanvasAgentResultMedia");
  thumbs[1].props.onPreview();
  tree = state.render(CanvasAgentGenerationResults, props);
  let lightbox = descendants(tree).find(item => item.type === "ImageLightbox");
  assert.deepEqual(Array.from(lightbox.props.images, item => item.src), ["/one.png", "/two.png"]);
  assert.equal(lightbox.props.currentIndex, 1);
  lightbox.props.onIndexChange(0);
  tree = state.render(CanvasAgentGenerationResults, props);
  lightbox = descendants(tree).find(item => item.type === "ImageLightbox");
  assert.equal(lightbox.props.currentIndex, 0);
  tree = state.render(CanvasAgentGenerationResults, { ...props, active: false });
  assert.equal(descendants(tree).some(item => item.type === "ImageLightbox"), false);
});

test("reference gallery skips non-image attachments and keeps selection by attachment identity", () => {
  const state = hooks();
  const { CanvasAgentAttachments } = loadSource("../src/app/canvas/canvas-agent-attachments.tsx", { react: state.react });
  const images = [{ id: "one", type: "image", title: "参考一", url: "/one.png" }, { id: "audio", type: "audio", title: "声音", url: "/one.mp3" }, { id: "two", type: "image", title: "参考二", dataUrl: "/two.png" }];
  const props = { attachments: images };
  let tree = state.render(CanvasAgentAttachments, props);
  descendants(tree).filter(node => node.type?.name === "CanvasAgentAttachmentChip")[2].props.onPreview("/two.png");
  tree = state.render(CanvasAgentAttachments, props);
  let lightbox = descendants(tree).find(node => node.type === "ImageLightbox");
  assert.equal(lightbox.props.images.length, 2);
  assert.equal(lightbox.props.currentIndex, 1);
  tree = state.render(CanvasAgentAttachments, { attachments: images.slice(1) });
  lightbox = descendants(tree).find(node => node.type === "ImageLightbox");
  assert.equal(lightbox.props.currentIndex, 0);
  tree = state.render(CanvasAgentAttachments, { attachments: images.slice(0, 1) });
  assert.equal(descendants(tree).some(node => node.type === "ImageLightbox"), false);
  state.effects.forEach(effect => effect());
  tree = state.render(CanvasAgentAttachments, { attachments: images });
  assert.equal(descendants(tree).some(node => node.type === "ImageLightbox"), false, "Restoring a removed attachment cannot reopen its preview");
  descendants(tree).filter(node => node.type?.name === "CanvasAgentAttachmentChip")[0].props.onPreview();
  tree = state.render(CanvasAgentAttachments, { attachments: images, active: false });
  assert.equal(descendants(tree).some(node => node.type === "ImageLightbox"), false);
  state.effects.forEach(effect => effect());
  tree = state.render(CanvasAgentAttachments, { attachments: images, active: true });
  assert.equal(descendants(tree).some(node => node.type === "ImageLightbox"), false, "Opening the panel cannot reopen its old preview");
});

test("inline audio and video players mount only while their Agent panel is active", () => {
  for (const kind of ["video", "audio"]) {
    const state = hooks();
    const { CanvasAgentResultMedia } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", { react: { ...state.react, lazy: () => "MediaVideoPlayer" }, "./agent/canvas-agent-generation-review": { canvasAgentMediaInfo: () => "" } }, {}, "\nexport { CanvasAgentResultMedia };\n");
    const props = { node: { id: kind, type: kind, url: `/media.${kind === "audio" ? "mp3" : "mp4"}` }, label: kind, active: true };
    let tree = state.render(CanvasAgentResultMedia, props);
    assert.equal(descendants(tree).some(item => item.type === (kind === "audio" ? "audio" : "MediaVideoPlayer")), true);
    tree = state.render(CanvasAgentResultMedia, { ...props, active: false });
    assert.equal(descendants(tree).some(item => item.type === "audio" || item.type === "MediaVideoPlayer"), false);
  }
});

test("adding result references deduplicates repeated actions and preserves existing draft attachments", () => {
  const state = hooks();
  const { useCanvasAgentAttachments } = loadSource("../src/app/canvas/use-canvas-agent-attachments.ts", { react: state.react });
  const render = () => state.render(useCanvasAgentAttachments, "session");
  const reference = { id: "first", type: "image", url: "/first.png", storageKey: "stored-first" };
  render().addReference(reference); render().addReference(reference);
  render().addReference({ ...reference, id: "second-click" });
  render().addReference({ id: "other", type: "image", url: "/other.png" });
  assert.deepEqual(Array.from(render().attachments, item => item.url), ["/first.png", "/other.png"]);
});

test("inline media cleanup pauses playback even after the DOM element has been removed", () => {
  const state = hooks();
  class Media { paused = 0; pause() { this.paused++; } }
  const { CanvasAgentResultMedia } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", {
    react: { ...state.react, lazy: () => "MediaVideoPlayer" },
    "./agent/canvas-agent-generation-review": { canvasAgentMediaInfo: () => "" },
  }, { HTMLMediaElement: Media }, "\nexport { CanvasAgentResultMedia };\n");
  const tree = state.render(CanvasAgentResultMedia, { node: { id: "audio", type: "audio", url: "/audio.wav" }, label: "配音", active: true });
  const cleanups = state.effects.map(effect => effect()).filter(cleanup => typeof cleanup === "function");
  const media = new Media();
  tree.props.onPlayCapture({ target: media });
  cleanups.forEach(cleanup => cleanup());
  assert.equal(media.paused, 1);
  cleanups.forEach(cleanup => cleanup());
  assert.equal(media.paused, 1);
});

test("result metadata reads cached media on mount and observes later native metadata events", () => {
  const state = hooks();
  class Media { static HAVE_METADATA = 1; readyState = 4; duration = 4; }
  class Video extends Media {}
  class Image {}
  const { CanvasAgentResultMedia } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", {
    react: { ...state.react, lazy: () => "MediaVideoPlayer" },
    "./agent/canvas-agent-generation-review": { canvasAgentMediaInfo: (_, measured) => measured ? `${measured.duration} 秒` : "" },
  }, { HTMLMediaElement: Media, HTMLVideoElement: Video, HTMLImageElement: Image, MutationObserver: class { observe() {} disconnect() {} } }, "\nexport { CanvasAgentResultMedia };\n");
  const props = { node: { id: "audio", type: "audio", url: "/audio.wav" }, label: "配音", active: true };
  const tree = state.render(CanvasAgentResultMedia, props);
  const media = new Media(), listeners = new Map();
  tree.props.ref.current = {
    querySelector: () => media,
    addEventListener(name, listener, capture) { assert.equal(capture, true); listeners.set(name, listener); },
    removeEventListener(name) { listeners.delete(name); },
  };
  const cleanups = state.effects.map(effect => effect()).filter(cleanup => typeof cleanup === "function");
  const info = () => descendants(state.render(CanvasAgentResultMedia, props)).find(node => "data-agent-media-info" in (node.props || {})).props.children;
  assert.equal(info(), "4 秒");
  media.duration = 7;
  listeners.get("loadedmetadata")({ target: media });
  assert.equal(info(), "7 秒");
  cleanups.forEach(cleanup => cleanup());
  assert.equal(listeners.size, 0);
});

test("saving a historical result preserves its media identity, deduplicates assets and never stores generation time as media duration", async () => {
  const assets = [], saved = [];
  const { saveCanvasNodeAsset } = loadSource("../src/app/canvas/canvas-node-asset.ts", {
    "@/lib/my-assets": { fetchMyAssets: async () => assets, createMyAsset: value => value, upsertMyAsset: async value => { saved.push(value); assets.push(value); } },
    "./canvas-node-info": { canvasNodeFallbackTitle: () => "成品" },
  }, { Error });
  const node = { id: "task:output:0", type: "image", title: "原成品", url: "/original.png", storage_key: "stored-original", mime_type: "image/png", natural_width: 1024, natural_height: 768, bytes: 2048, duration_ms: 99999 };
  assert.equal(await saveCanvasNodeAsset(node, "account", "project"), true);
  assert.equal(saved[0].url, "/original.png");
  assert.equal(saved[0].storageKey, "stored-original");
  assert.equal(saved[0].width, 1024);
  assert.equal(saved[0].durationMs, undefined);
  assert.equal(saved[0].visibility, "private");
  assert.equal(await saveCanvasNodeAsset(node, "account", "project"), false);
  assert.equal(saved.length, 1);
  await saveCanvasNodeAsset({ ...node, type: "video", url: "/clip.mp4", media_metadata: { width: 1920, height: 1080, duration_ms: 4200 } }, "account", "project");
  assert.equal(saved[1].durationMs, 4200);
  assert.equal(saved[1].width, 1920);
});

test("result asset action suppresses duplicate clicks and remains available after a failed save", async () => {
  const state = hooks();
  let calls = 0, reject;
  const errors = [];
  const { CanvasAgentResultMedia } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", {
    react: { ...state.react, lazy: () => "MediaVideoPlayer" },
    "./agent/canvas-agent-generation-review": { canvasAgentMediaInfo: () => "" },
    sonner: { toast: { error: error => errors.push(error) } },
  }, { Error }, "\nexport { CanvasAgentResultMedia };\n");
  const node = { id: "original", type: "image", url: "/original.png" };
  const props = { node, label: "原成品", active: true, onSaveResult: async received => { assert.equal(received, node); calls++; return new Promise((_, fail) => { reject = fail; }); } };
  const tree = state.render(CanvasAgentResultMedia, props);
  const save = descendants(tree).find(node => node.type === "Button" && node.props.children?.includes("存入资产"));
  save.props.onClick(); save.props.onClick();
  assert.equal(calls, 1);
  reject(new Error("save failed"));
  await flush();
  assert.deepEqual(errors, ["save failed"]);
  const next = descendants(state.render(CanvasAgentResultMedia, props)).find(node => node.type === "Button" && node.props.children?.includes("存入资产"));
  assert.equal(next.props.disabled, undefined);
});

test("Agent panel resizing clamps width, uses release coordinates and isolates pointer cancellation", () => {
  for (const end of ["pointerup", "pointercancel", "blur"]) {
    const state = hooks(), window = Object.assign(new EventTarget(), { innerWidth: 1200 });
    const frames = new Map(), widths = [];
    const panel = { getBoundingClientRect: () => ({ width: 500, right: 1100 }), parentElement: { getBoundingClientRect: () => ({ left: 0 }) } };
    const { useCanvasAgentPanelResize } = loadSource("../src/app/canvas/use-canvas-agent-panel-resize.ts", { react: state.react }, {
      window, requestAnimationFrame: callback => { frames.set(1, callback); return 1; }, cancelAnimationFrame: id => frames.delete(id),
    });
    const render = () => state.render(() => useCanvasAgentPanelResize({ current: panel }, 500, value => widths.push(value), true));
    render().start({ button: 0, isPrimary: true, pointerId: 1, clientX: 600, preventDefault() {}, stopPropagation() {} });
    const dispatch = (name, pointerId, clientX) => window.dispatchEvent(Object.assign(new Event(name), { pointerId, clientX }));
    dispatch("pointermove", 2, 0);
    dispatch("pointerup", 2, 0);
    assert.equal(render().resizing, true);
    dispatch("pointermove", 1, 550);
    dispatch("pointermove", 1, 500);
    assert.equal(frames.size, 1);
    dispatch(end, 1, 350);
    assert.equal(widths.at(-1), end === "pointerup" ? 750 : 600);
    assert.equal(render().resizing, false);
    assert.equal(frames.size, 0);
    const count = widths.length;
    dispatch("pointermove", 1, 0);
    assert.equal(widths.length, count);
    const key = key => ({ key, preventDefault() {}, stopPropagation() {} });
    render().keyDown(key("End")); assert.equal(widths.at(-1), 760);
    render().keyDown(key("Home")); assert.equal(widths.at(-1), 320);
    window.innerWidth = 390;
    render().start({ button: 0, isPrimary: true, pointerId: 1, clientX: 200, preventDefault() {}, stopPropagation() {} });
    assert.equal(render().resizing, false);
  }
});

test("disposing a panel resize cancels pending width writes and removes pointer listeners", () => {
  const state = hooks(), window = Object.assign(new EventTarget(), { innerWidth: 1200 });
  const frames = new Map(), widths = [];
  const { useCanvasAgentPanelResize } = loadSource("../src/app/canvas/use-canvas-agent-panel-resize.ts", { react: state.react }, {
    window, requestAnimationFrame: callback => { frames.set(1, callback); return 1; }, cancelAnimationFrame: id => frames.delete(id),
  });
  const panel = { getBoundingClientRect: () => ({ width: 500, right: 1000 }) };
  const resize = state.render(() => useCanvasAgentPanelResize({ current: panel }, 500, value => widths.push(value), true));
  const cleanup = state.effects[0]();
  resize.start({ button: 0, isPrimary: true, pointerId: 1, clientX: 500, preventDefault() {}, stopPropagation() {} });
  window.dispatchEvent(Object.assign(new Event("pointermove"), { pointerId: 1, clientX: 400 }));
  assert.equal(frames.size, 1);
  cleanup();
  assert.equal(frames.size, 0);
  window.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1, clientX: 300 }));
  assert.deepEqual(widths, []);
});

test("combined model and reasoning picker remembers each model and locks unavailable choices", () => {
  const state = hooks();
  const notices = [];
  const { ReasoningEffortPicker } = loadSource("../src/components/reasoning-effort-picker.tsx", { react: state.react, "@/components/model-change-context": { ModelChangeContext: { current: notice => notices.push(notice.props.children) } }, "@/lib/reasoning-effort": reasoningEffort });
  const { CanvasAgentReasoningPicker } = loadSource("../src/app/canvas/canvas-agent-reasoning-picker.tsx", { react: state.react, "@/lib/reasoning-effort": reasoningEffort, "./agent/canvas-agent-model-settings": agentModelSettings });
  let config = { modelSettings: { "gpt-6.1-sol": { reasoningEffort: "high" } } };
  const models = [{ value: "gpt-6.1-sol", label: "gpt-6.1-sol" }, { value: "custom-model", label: "custom-model" }];
  const changes = [];
  const render = (model = "gpt-6.1-sol", disabled = false) => {
    const picker = CanvasAgentReasoningPicker({ canvasEfforts: { "gpt-6.1-sol": ["low", "medium", "high"] }, preference: "medium", config, model, models, disabled, onModelChange: value => changes.push(value), onChange: patch => { config = { ...config, ...patch }; } });
    return descendants(state.render(ReasoningEffortPicker, picker.props));
  };
  let nodes = render();
  assert.equal(nodes.find(node => node.type === "Slider").props["aria-valuetext"], "高");
  nodes.find(node => node.type === "Slider").props.onValueChange([0]);
  assert.equal(config.modelSettings["gpt-6.1-sol"].reasoningEffort, "low");
  nodes.find(node => node.type === "ModelPicker").props.onValueChange("custom-model");
  assert.deepEqual(changes, ["custom-model"]);
  nodes = render("custom-model");
  assert.equal(nodes.some(node => node.type === "Slider"), false);
  assert.equal(nodes.find(node => node.type === "InputGroupButton").props.disabled, false);
  assert.equal(config.modelSettings["custom-model"], undefined);
  nodes = render("gpt-6.1-sol", true);
  nodes.find(node => node.type === "Slider").props.onValueChange([2]);
  assert.equal(config.modelSettings["gpt-6.1-sol"].reasoningEffort, "low");
  nodes = render();
  assert.equal(nodes.some(node => node.props?.children === "自动"), false);
  nodes.find(node => node.type === "Button" && node.props.children === "中").props.onClick();
  assert.equal(config.modelSettings["gpt-6.1-sol"].reasoningEffort, "medium");
  assert.equal(render().find(node => node.type === "Slider").props["aria-valuetext"], "中");
  assert.deepEqual(notices, ["推理强度已从 低 调整为 中"]);
  assert.equal(nodes.some(node => node.props?.["aria-label"] === "恢复自动思考"), false);
});

test("explicit reasoning choices keep server-provided levels and never add an automatic option", () => {
  const state = hooks();
  const notices = [];
  const { ReasoningEffortPicker } = loadSource("../src/components/reasoning-effort-picker.tsx", { react: state.react, "@/components/model-change-context": { ModelChangeContext: { current: notice => notices.push(notice.props.children) } }, "@/lib/reasoning-effort": reasoningEffort });
  const values = [];
  const choice = { options: ["minimal", "high", "xhigh"], value: "high", onChange: level => values.push(level) };
  const nodes = descendants(state.render(ReasoningEffortPicker, {
    label: "Codex 模型", model: "m", selection: { models: [{ value: "m", label: "测试模型" }], onModelChange() {} }, choice,
  }));
  assert.equal(nodes.find(node => node.type === "InputGroupButton").props["aria-label"], "模型与思考强度：测试模型，高");
  const buttons = nodes.filter(node => node.type === "Button");
  assert.deepEqual(buttons.map(item => item.props.children), ["极低", "高", "超高"]);
  const slider = nodes.find(node => node.type === "Slider");
  assert.equal(slider.props["aria-valuetext"], "高");
  slider.props.onValueChange([0]);
  buttons.at(-1).props.onClick();
  assert.deepEqual(values, ["minimal", "xhigh"]);
  assert.deepEqual(notices, ["推理强度已从 高 调整为 超高"]);
});

test("Agent context budget validates changes, saves presets and blocks edits during execution", () => {
  const state = hooks();
  const { CanvasAgentContextBudget } = loadSource("../src/app/canvas/canvas-agent-context-budget.tsx", {
    react: state.react, "./agent/canvas-agent-memory": agentMemory,
  });
  let value = 128000;
  let autoCompact = true;
  const writes = [];
  const render = (disabled = false) => descendants(state.render(CanvasAgentContextBudget, { value, disabled, autoCompact, onAutoCompactChange: next => { autoCompact = next; }, onChange: next => { writes.push(next); value = next; } }));
  let nodes = render();
  for (const invalid of ["", "1", "1.5", "-1", "100000000"]) {
    nodes.find(node => node.type === "Input").props.onChange({ target: { value: invalid } });
    nodes = render();
    assert.equal(nodes.find(node => node.type === "Button" && node.props.children === "保存预算").props.disabled, true);
    assert.ok(nodes.some(node => node.props?.role === "alert"));
  }
  assert.deepEqual(writes, []);
  nodes.find(node => node.type === "Input").props.onChange({ target: { value: "64000" } });
  nodes = render();
  assert.equal(nodes.find(node => node.type === "Button" && node.props.children === "保存预算").props.disabled, false);
  nodes.find(node => node.type === "Button" && node.props.children === "保存预算").props.onClick();
  assert.deepEqual(writes, [64000]);
  render(); nodes = render();
  assert.equal(nodes.find(node => node.type === "Input").props.value, "64000");
  assert.ok(nodes.some(node => node.type === "p" && JSON.stringify(node.props.children).includes("51,200")));
  nodes.find(node => node.type === "Button" && Array.isArray(node.props.children) && node.props.children[0] === 32).props.onClick();
  assert.equal(value, 32000);
  render(); nodes = render(true);
  assert.ok(nodes.filter(node => ["Input", "Button"].includes(node.type)).every(node => node.props.disabled));
  nodes = render();
  nodes.find(node => node.type === "Button" && node.props.children === "恢复默认").props.onClick();
  assert.equal(value, agentMemory.DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS);
  render().find(node => node.type === "Switch").props.onCheckedChange(false);
  assert.equal(autoCompact, false);
  assert.equal(render(true).find(node => node.type === "Switch").props.disabled, true);
});

test("image reload aborts on source change and late pixels cannot replace the next image", async () => {
  const state = hooks(), reloads = [], released = [], revoked = [];
  let completeReload;
  const { AuthenticatedImage } = loadSource("../src/components/authenticated-image.tsx", {
    react: state.react,
    "@/lib/authenticated-image": {
      resolveImageRequestURL: src => src,
      shouldUseAuthenticatedImageFallback: () => true,
      retainCachedAuthenticatedImage: () => null,
      releaseCachedAuthenticatedImage: key => released.push(key),
      fetchCachedAuthenticatedImage: async src => ({ key: src, objectURL: `blob:${src}` }),
      fetchAuthenticatedImageBlob: (src, signal, reload) => {
        reloads.push({ src, signal, reload });
        return new Promise(resolve => { completeReload = resolve; });
      },
    },
  }, { AbortController, URL: { createObjectURL: () => "blob:reloaded", revokeObjectURL: value => revoked.push(value) } });
  const render = src => descendants(state.render(AuthenticatedImage, { src, alt: "Result", retryable: true }));
  let nodes = render("/images/first.png");
  let cleanup = state.effects.at(-1)();
  await flush();
  nodes = render("/images/first.png");
  nodes.find(node => node.type === "img").props.onError({});
  nodes = render("/images/first.png");
  nodes.find(node => node.type === "Button").props.onClick({ preventDefault() {}, stopPropagation() {} });
  render("/images/first.png");
  cleanup();
  cleanup = state.effects.at(-1)();
  assert.equal(reloads.length, 1);
  assert.equal(reloads[0].reload, true);
  assert.equal(reloads[0].signal.aborted, false);
  render("/images/next.png");
  cleanup();
  const nextCleanup = state.effects.at(-1)();
  assert.equal(reloads[0].signal.aborted, true);
  completeReload(new Blob(["late pixels"]));
  await flush();
  nodes = render("/images/next.png");
  assert.equal(nodes.find(node => node.type === "img").props.src, "blob:/images/next.png");
  assert.equal(reloads.length, 1, "Changing the image restores normal cache behavior");
  assert.deepEqual(revoked, [], "A cancelled response cannot create a temporary object URL");
  nextCleanup();
  assert.deepEqual(released, ["/images/first.png", "/images/next.png"]);
});

test("Agent usage summary hides absent metrics and renders reported zero values", async () => {
  const state = hooks();
  const diagnostics = await import("../src/app/canvas/agent/canvas-agent-diagnostics.ts");
  const { CanvasAgentUsage } = loadSource("../src/app/canvas/canvas-agent-usage.tsx", { react: state.react, "./agent/canvas-agent-diagnostics": diagnostics });
  assert.equal(state.render(CanvasAgentUsage, { replies: [] }), null);
  const nodes = descendants(state.render(CanvasAgentUsage, { replies: [{ modelAttempts: [{ runId: "run", requestId: "req", attempt: 1, usage: { input_tokens: 0, output_tokens: 0 } }] }] }));
  assert.ok(nodes.some(node => node.props?.["aria-label"] === "输入 0 Token"));
  assert.ok(nodes.some(node => node.props?.["aria-label"] === "输出 0 Token"));
  assert.equal(nodes.some(node => node.props?.["aria-label"]?.startsWith("缓存命中率")), false);
});

test("prompt expansion renders one copy and preserves full copy/reference content", () => {
  const state = hooks(), quoted = [];
  const { PromptCandidate } = loadSource("../src/app/canvas/canvas-agent-prompt-search.tsx", { react: state.react }, {}, "\nexport { PromptCandidate };\n");
  const item = { id:"one",title:"海报",prompt:"第一行\n第二行\n第三行",source:"我的素材",category:"",tags:[] };
  const render = () => descendants(state.render(PromptCandidate, { item, onUsePrompt:value=>quoted.push(value) }));
  let nodes = render();
  assert.equal(nodes.filter(node=>node.type === "p" && node.props.children === item.prompt).length,1);
  assert.equal(nodes.some(node=>node.type === "CollapsibleContent"),false);
  nodes.find(node=>node.type === "Collapsible").props.onOpenChange(true);
  nodes = render();
  assert.equal(nodes.filter(node=>node.type === "p" && node.props.children === item.prompt).length,1);
  assert.equal(nodes.find(node=>node.type === "CodeBlockCopyButton").props.value,item.prompt);
  nodes.find(node=>node.type === "Button" && node.props.children === "引用到输入框").props.onClick();
  assert.ok(quoted[0].endsWith(item.prompt));
  nodes.find(node=>node.type === "Collapsible").props.onOpenChange(false);
  assert.equal(render().some(node=>node.type === "CollapsibleContent"),false);
});

test("Agent result thumbnails preserve original download/reference identity", () => {
  const state = hooks(), downloads = [], references = [];
  const { CanvasAgentResultMedia } = loadSource("../src/app/canvas/canvas-agent-generation-results.tsx", {
    react: { ...state.react, lazy: () => "MediaVideoPlayer" },
    "./agent/canvas-agent-generation-review": { canvasAgentMediaInfo: () => "" },
    "./canvas-media-download": { downloadCanvasNodeMedia: async node => downloads.push(node) },
  }, {}, "\nexport { CanvasAgentResultMedia };\n");
  const node = { id:"original",type:"image",url:"/images/original.png",thumbnail_url:"/image-thumbnails/original.jpg",natural_width:4096,natural_height:4096 };
  const nodes = descendants(state.render(CanvasAgentResultMedia, { node,label:"成品",active:true,disabled:false,onAddReference:value=>references.push(value),onPreview(){} }));
  const image = nodes.find(item=>item.type === "AuthenticatedImage");
  assert.equal(image.props.src,node.thumbnail_url);
  assert.equal(image.props.loading,"lazy");
  nodes.find(item=>item.type === "Button" && [item.props.children].flat().includes("下载")).props.onClick();
  nodes.find(item=>item.type === "Button" && [item.props.children].flat().includes("加入参考")).props.onClick();
  assert.equal(downloads[0],node);
  assert.equal(references[0],node);
});

test("session usage includes unmounted history, deduplicates requests and excludes a misleading aggregate speed", async () => {
  const state = hooks();
  const diagnostics = await import("../src/app/canvas/agent/canvas-agent-diagnostics.ts");
  const { CanvasAgentUsage } = loadSource("../src/app/canvas/canvas-agent-usage.tsx", { react:state.react,"./agent/canvas-agent-diagnostics":diagnostics });
  const earlier = { runId:"r1",requestId:"old",attempt:1,status:"success",purpose:"turn",outputDurationMs:1000,usage:{input_tokens:100,output_tokens:20,cache_read_tokens:50} };
  const recent = { ...earlier,requestId:"new",usage:{input_tokens:200,output_tokens:40,cache_read_tokens:50} };
  const nodes = descendants(state.render(CanvasAgentUsage, {scope:"session",inherited:true,replies:[{modelAttempts:[earlier]},{modelAttempts:[earlier,recent]}]}));
  assert.ok(nodes.some(node=>node.props?.["aria-label"] === "当前对话累计用量"));
  assert.ok(nodes.some(node=>node.props?.["aria-label"] === "输入 300 Token"));
  assert.ok(nodes.some(node=>node.props?.["aria-label"] === "输出 60 Token"));
  assert.equal(nodes.some(node=>node.props?.["aria-label"]?.startsWith("输出速度")),false);
  assert.ok(nodes.some(node=>node.type === "TooltipHint" && node.props.content.includes("分支继承")));
});


test("history timestamps use the reported update and omit missing or invalid dates", () => {
  const state = hooks();
  const { CanvasHistoryStats } = loadSource("../src/app/canvas/canvas-agent-panel.tsx", {
    react: { ...state.react, lazy, memo: component => component },
    "./agent/canvas-agent-history": { canvasAgentHistoryStatsLabel: () => "3 轮" },
  }, {}, "\nexport { CanvasHistoryStats };\n");
  const timestamp = "2026-12-02T09:14:00Z";
  const nodes = descendants(state.render(CanvasHistoryStats, { summary: { updated_at: timestamp } }));
  assert.equal(nodes.find(node => node.type === "time").props.dateTime, timestamp);
  for (const updated_at of [undefined, "invalid"]) {
    assert.equal(descendants(state.render(CanvasHistoryStats, { summary: { updated_at } })).some(node => node.type === "time"), false);
  }
});

test("message markdown defaults to settled and forwards explicit streaming state", () => {
  const state = hooks();
  const { MessageResponse } = loadSource("../src/components/ai-elements/message.tsx", { react: { ...state.react, memo: component => component } });
  for (const isAnimating of [undefined, true, false]) {
    const rendered = state.render(MessageResponse, { children: "正在输出 **内容", ...(isAnimating === undefined ? {} : { isAnimating }) });
    assert.equal(rendered.props.isAnimating, isAnimating === true);
  }
});

test("execution text animates only the identified streaming entry", () => {
  const state = hooks();
  const { CanvasAgentExecutionTrace } = loadSource("../src/app/canvas/canvas-agent-execution-trace.tsx", {
    react: { ...state.react, memo: component => component },
    "./agent/canvas-agent-operation-groups": { canvasAgentOperationGroups: entries => entries },
  });
  const entries = [{ id: "past", type: "text", text: "之前的说明" }, { id: "live", type: "text", text: "正在回复" }];
  for (const streamingTextID of ["live", undefined]) {
    const calls = [];
    state.render(CanvasAgentExecutionTrace, { entries, nodes: [], running: Boolean(streamingTextID), streamingTextID, renderText: (text, streaming) => calls.push([text, streaming]) });
    assert.deepEqual(calls, [["之前的说明", false], ["正在回复", streamingTextID === "live"]]);
  }
});

test("only the current visible running reply animates and model completion ends streaming", async () => {
  const state = hooks();
  const runState = await import("../src/app/canvas/agent/canvas-agent-run-state.ts");
  const presentation = await import("../src/app/canvas/agent/canvas-agent-presentation.ts");
  const { CanvasAgentTaskItem } = loadSource("../src/app/canvas/canvas-agent-conversation.tsx", {
    react: { ...state.react, lazy, memo: component => component },
    "./agent/canvas-agent-run-state": runState,
    "./agent/canvas-agent-presentation": presentation,
  }, {}, "\nexport { CanvasAgentTaskItem };\n");
  const reply = { id: "reply", role: "assistant", text: "正在输出", status: "running" };
  const props = { task: { id: "task", replies: [reply] }, latestAssistantID: reply.id, inheritedIDs: new Set(), nodes: [], busy: true, editDisabled: true, protocolPresentation: { sources: [], reasoning: [] }, timings: new Map(), displayTraces: new Map(), renderText: (text, streaming) => ({ type: "rendered-text", props: { text, streaming } }) };
  const render = patch => descendants(state.render(CanvasAgentTaskItem, { ...props, ...patch }));
  assert.equal(render().find(node => node.type === "rendered-text").props.streaming, true);
  for (const patch of [{ active: false }, { latestAssistantID: "another" }, { run: { assistantId: reply.id, status: "success" } }, { run: { assistantId: reply.id, status: "cancelled" } }, { run: { assistantId: reply.id, status: "error" } }, { run: { assistantId: reply.id, status: "waiting" } }, { run: { assistantId: reply.id, status: "interrupted" } }]) {
    assert.equal(render(patch).some(node => node.props?.streaming === true || node.props?.isAnimating === true), false);
  }
  const completedModel = { ...reply, modelAttempts: [{ purpose: "turn", status: "success" }] };
  assert.equal(render({ task: { ...props.task, replies: [completedModel] } }).find(node => node.type === "rendered-text").props.streaming, false);
  const trace = [{ id: "text", type: "text", text: reply.text }, { id: "tool", type: "operation", kind: "read", label: "读取画布", status: "running" }];
  const duringTool = render({ displayTraces: new Map([[reply.id, trace]]), task: { ...props.task, replies: [{ ...reply, trace }] } });
  assert.equal(duringTool.find(node => node.type === "CanvasAgentExecutionTrace").props.streamingTextID, undefined);
  const nativeReply = { ...reply, text: "工具完成后的新回复", trace, modelAttempts: [{ purpose: "turn", status: "running" }] };
  const nativeText = render({ displayTraces: new Map([[reply.id, trace]]), task: { ...props.task, replies: [nativeReply] } });
  assert.equal(nativeText.find(node => node.type === "rendered-text").props.streaming, true);
  assert.equal(nativeText.find(node => node.type === "CanvasAgentExecutionTrace").props.streamingTextID, undefined);
  const duringText = render({ displayTraces: new Map([[reply.id, trace.slice(0, 1)]]), task: { ...props.task, replies: [{ ...reply, trace: trace.slice(0, 1) }] } });
  assert.equal(duringText.find(node => node.type === "CanvasAgentExecutionTrace").props.streamingTextID, "text");
});

test("Agent references and node links show the same icon as their canvas node when no thumbnail is available", () => {
  const { CanvasAgentAttachmentChip } = loadSource("../src/app/canvas/canvas-agent-attachments.tsx");
  const { CanvasAgentNodeChip } = loadSource("../src/app/canvas/canvas-agent-node-chip.tsx");
  for (const [type, { icon }] of Object.entries(canvasNodeIcons.nodeMeta)) {
    const node = { id: "reference", type, title: "素材" };
    const attachment = CanvasAgentAttachmentChip({ attachment: node });
    const link = CanvasAgentNodeChip({ node });
    assert.ok(descendants(attachment).some(item => item.type === icon), type);
    assert.ok(descendants(link).some(item => item.type === icon), type);
  }
});

test("attachment chips display lazy thumbnails while previewing the original", () => {
  const state = hooks(), previews = [];
  const { CanvasAgentAttachmentChip } = loadSource("../src/app/canvas/canvas-agent-attachments.tsx", { react: state.react });
  const attachment = { id: "photo", type: "image", title: "参考图片", url: "/original.png", thumbnailUrl: "/thumb.jpg" };
  const render = item => descendants(state.render(CanvasAgentAttachmentChip, { attachment: item, onPreview: url => previews.push(url) }));
  const nodes = render(attachment);
  assert.equal(nodes.find(node => node.type === "AuthenticatedImage").props.src, "/thumb.jpg");
  assert.equal(nodes.find(node => node.type === "AuthenticatedImage").props.loading, "lazy");
  nodes.find(node => node.type === "AttachmentTrigger").props.onClick({ stopPropagation() {}, currentTarget: {} });
  assert.deepEqual(previews, ["/original.png"]);
  assert.equal(render({ ...attachment, thumbnailUrl: undefined }).find(node => node.type === "AuthenticatedImage").props.src, "/original.png");
});

test("Agent composer pastes all images as one ordered batch without swallowing normal text", () => {
  const state = hooks(), batches = [];
  const { CanvasAgentPromptChipInput } = loadSource("../src/app/canvas/canvas-agent-prompt-chip-input.tsx", {
    react: state.react,
    "./use-contenteditable-reference-targets": { useContentEditableReferenceTargets: () => [] },
  });
  const props = { value: "保留原草稿", references: [], onChange() {}, onPasteImages: files => batches.push(files) };
  const handler = () => descendants(state.render(CanvasAgentPromptChipInput, props)).find(node => node.props?.contentEditable).props.onPaste;
  const first = { name: "first.png", type: "image/png" }, second = { name: "second.jpg", type: "image/jpeg" };
  let prevented = 0, stopped = 0;
  handler()({ clipboardData: { files: [first, { type: "text/plain" }, second], getData: () => "ignored clipboard text" }, preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0], [first, second]);
  assert.equal(prevented, 1); assert.equal(stopped, 1);
  handler()({ clipboardData: { files: [{ type: "text/plain" }], getData: () => "" }, preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
  assert.equal(batches.length, 1);
  assert.equal(prevented, 1);
});

test("failed submission matching follows draft contents, scope and the original tail messages", () => {
  const state = hooks();
  const { matchingFailedSubmission } = loadSource("../src/app/canvas/canvas-agent-panel.tsx", {
    react: { ...state.react, lazy, memo: component => component },
    "./canvas-document-equality": { canvasDocumentValuesEqual },
  }, {}, "\nexport { matchingFailedSubmission };\n");
  const draft = { text: "同一草稿", references: [{ id: "image", url: "/original.png" }], nodes: [], engine: "native" };
  const failed = { accountKey: "account", canvasID: "canvas", sessionID: "session", userID: "user", assistantID: "assistant", draft };
  const request = { accountKey: failed.accountKey, canvasID: failed.canvasID, sessionID: failed.sessionID, draft: structuredClone(draft) };
  const messages = [{ id: "user", role: "user", text: draft.text }, { id: "assistant", role: "assistant", text: "保存失败" }];
  assert.equal(matchingFailedSubmission(failed, request, messages), failed);
  for (const patch of [{ accountKey: "another" }, { canvasID: "another" }, { sessionID: "another" }, { draft: { ...draft, text: "已修改" } }, { draft: { ...draft, references: [] } }, { draft: { ...draft, engine: "codex" } }]) {
    assert.equal(matchingFailedSubmission(failed, { ...request, ...patch }, messages), undefined);
  }
  assert.equal(matchingFailedSubmission(failed, request, [...messages, { id: "new" }]), undefined);
  assert.equal(matchingFailedSubmission(null, request, messages), undefined);
});

test("context ring exposes valid percentages accessibly without a redundant text label", () => {
  const state = hooks();
  const { Context } = loadSource("../src/components/ai-elements/context.tsx", { react: state.react });
  const render = props => descendants(state.render(Context, { rows: [], ...props }));
  for (const [tokens, expected] of [[0, "0%"], [755, "75.5%"], [1250, "125%"]]) {
    const nodes = render({ tokens, limit: 1000 });
    const button = nodes.find(node => node.props?.["aria-label"] === "查看上下文");
    assert.equal(descendants(button).some(node => node.type === "span"), false);
    assert.equal(nodes.find(node => node.props?.role === "progressbar").props["aria-valuetext"], expected);
    assert.equal(nodes.find(node => node.props?.role === "progressbar").props["aria-valuenow"], Math.min(tokens / 10, 100));
  }
  for (const props of [{}, { tokens: 0 }, { tokens: 20, limit: 0 }, { tokens: NaN, limit: 1000 }, { tokens: -1, limit: 1000 }, { tokens: 30, limit: Infinity }, { tokens: 30, limit: 100, error: "估算失败" }]) {
    assert.equal(render(props).some(node => node.type === "span" && [node.props.children].flat().join("").endsWith("%")), false);
  }
});

test("Agent markdown requests compact code controls while other message callers keep their defaults", () => {
  const state = hooks();
  const { AssistantMarkdown } = loadSource("../src/app/canvas/canvas-agent-conversation.tsx", { react: { ...state.react, lazy, memo: component => component } }, {}, "\nexport { AssistantMarkdown };\n");
  const agent = state.render(AssistantMarkdown, { children: "```js\nconst answer = 42;\n```", isAnimating: true });
  assert.equal(agent.props.lineNumbers, false);
  assert.equal(agent.props.controls.code.copy, true);
  assert.equal(agent.props.controls.code.download, false);
  assert.equal(agent.props.controls.table, undefined);
  assert.equal(agent.props.isAnimating, true);
  const { MessageResponse } = loadSource("../src/components/ai-elements/message.tsx", { react: { ...state.react, memo: component => component } });
  const forwarded = state.render(MessageResponse, agent.props);
  assert.equal(forwarded.props.lineNumbers, false);
  assert.equal(forwarded.props.controls, agent.props.controls);
  const regular = state.render(MessageResponse, { children: "normal reply" });
  assert.equal(regular.props.controls, undefined);
  assert.equal(regular.props.lineNumbers, undefined);
});



test("compact usage exposes exact counts and details through accessible icon metrics", async () => {
  const state = hooks();
  const diagnostics = await import("../src/app/canvas/agent/canvas-agent-diagnostics.ts");
  const { CanvasAgentUsage } = loadSource("../src/app/canvas/canvas-agent-usage.tsx", { react: state.react, "./agent/canvas-agent-diagnostics": diagnostics });
  const replies = [{ modelAttempts: [{ runId: "run", requestId: "req", attempt: 1, purpose: "turn", status: "success", outputDurationMs: 1000, usage: { input_tokens: 565945, output_tokens: 1381, reasoning_tokens: 0, cache_read_tokens: 435212 } }] }];
  const nodes = descendants(state.render(CanvasAgentUsage, { replies }));
  const metrics = nodes.filter(node => node.type === "span" && node.props["aria-label"]);
  assert.equal(metrics.length, 5);
  assert.equal(metrics[0].props["aria-label"], "输入 565945 Token");
  assert.ok(metrics.every(node => node.props.tabIndex === 0));
  assert.ok(nodes.some(node => node.type === "span" && node.props.children === "565.9K"));
  assert.ok(nodes.some(node => node.type === "TooltipHint" && node.props.content.includes("输入 565945 Token")));
  assert.equal(nodes.some(node => node.type === "span" && node.props.children === "本轮用量"), false);
});

test("video studio keeps shots static until the current render has a saved video", async () => {
  const state = hooks();
  const frames = await import("../src/app/motion/motion-frame.tsx");
  const hasExport = nodes => nodes.some(n => n.type === "Button" && n.props["aria-label"] === "导出视频");
  const { Storyboard } = loadSource("../src/app/motion/storyboard.tsx", {
    react: { ...state.react, lazy: (await import("react")).lazy },
    "@/lib/motion": await import("../src/lib/motion.ts"),
    "./motion-frame": frames,
    "./project": await import("../src/app/motion/project.ts"),
  });
  const plan = {
    size: "16:9", resolution: "720p", seconds: 15, audio: false,
    options: { fps: 30, count: 2, bpm: 120, scenes: [{ title: "起点", shape: "wave" }, { title: "终点", shape: "rings" }] },
  };
  const video = { url: "/videos/saved.mp4" };
  const { projectFlow } = await import("../src/app/motion/project.ts");
  const render = (stage, progress, asset, queued = false) => descendants(state.render(Storyboard, {
    flow: projectFlow({ stage, plan, video: asset }, "rendering", 0, progress, queued, false), events: [], shot: 0, tab: "video",
    project: { stage, plan, video: asset }, progress, queued, disabled: stage === "rendering",
  }));
  for (const args of [["review", 0], ["rendering", 0, undefined, true], ["rendering", 55],
    ["rendering", 100, video], ["cancelled", 55], ["failed", 100], ["complete", 100, { url: "" }]]) {
    const nodes = render(...args);
    assert.equal(nodes.some(n => ["MediaVideoPlayer", "MotionPreview"].includes(n.type)), false, args.join());
    assert.equal(hasExport(nodes), false);
    assert.equal(nodes.some(n => n.props["aria-label"]?.includes("秒开始")), false);
    assert.ok(nodes.filter(n => n.type === frames.Frame && !n.props.preview).length >= 2);
    if (args[0] === "rendering") {
      const status = nodes.find(n => n.props.role === "status");
      const expectedStatus = args[3] ? "任务排队中" : `渲染中 · ${args[1]}%`;
      assert.ok(descendants(status).some(node => node.props.children === expectedStatus));
    }
  }
  const complete = render("complete", 0, video);
  assert.equal(complete.find(n => n.type === "MediaVideoPlayer").props.src, video.url);
  assert.ok(hasExport(complete));
  assert.ok(complete.some(n => n.props["aria-label"]?.includes("秒开始")));
});

test("production shows live activity once and keeps previous rounds in history", async () => {
  const state = hooks();
  const motion = await import("../src/lib/motion.ts");
  const projectModule = await import("../src/app/motion/project.ts");
  const { Storyboard } = loadSource("../src/app/motion/storyboard.tsx", {
    react: { ...state.react, lazy }, "@/lib/motion": motion, "./project": projectModule,
  });
  const activityState = hooks();
  const { ProductionActivity } = loadSource("../src/app/motion/production-activity.tsx", {
    react: activityState.react,
    "@/lib/motion": motion, "motion/react": { useReducedMotion: () => true, motion: { div: "div" } },
  });
  const brief = { size: "16:9", resolution: "1080p", seconds: 10, fps: 60, audio: false,
    shots: [{ start: 0, chapter: "第一幕" }, { start: 4, chapter: "第二幕" }] };
  const frames = [{ image: "a", time: 1 }, { image: "b", time: 3 }];
  const events = [{ phase: "authoring", detail: "编排动作" }];
  const jumps = [];
  const render = (stage = "rendering", queued = false, renderSample) => {
    const project = { stage, brief, events };
    const flow = projectModule.projectFlow(project, events.at(-1).phase, frames.length, 0, queued, false, 2, "", 1);
    const nodes = descendants(state.render(Storyboard, {
      project, flow, events, frames, renderSample, tab: "process", shot: 0, navigate: (...args) => jumps.push(args),
    }));
    const live = nodes.find(n => n.type === "ProductionActivity");
    return {
      activity: live && live.props.detail,
      views: live ? descendants(activityState.render(ProductionActivity, live.props)) : [],
      log: nodes.filter(n => n.type === "TraceDescription").map(n => n.props.children),
      history: nodes.some(n => n.props["aria-label"] === "制作记录"),
    };
  };
  const writing = render();
  assert.equal(writing.activity, events[0].detail);
  assert.equal(writing.history, false);
  assert.equal(writing.views.find(n => n.type === "ProductionVisual").props.shot, 2);
  const segment = writing.views.find(n => n.props["aria-label"] === "定位分镜，第一幕");
  assert.equal(segment.props.onPointerEnter, undefined);
  assert.equal(segment.props.onFocus, undefined);
  // The action marker is one third into shot 2, from 4s to 10s.
  assert.ok(writing.views.some(n => n.props.animate?.left === "60%"));
  segment.props.onClick();
  assert.deepEqual(jumps.pop(), ["plan", 0, "shots"]);
  assert.equal(render("rendering", true).activity, undefined);
  writing.views.find(n => n.props["aria-label"]?.startsWith("查看第 2 镜")).props.onClick();
  assert.deepEqual(jumps.pop(), ["plan", 1, "shots"]);
  events.push({ phase: "checking", detail: "第 1 版" });
  const checking = render();
  assert.deepEqual(checking.log, [events[0].detail]);
  const previews = view => view.views.filter(n => n.type === "img").map(n => n.props.src);
  assert.deepEqual(previews(checking), ["b"]);
  const tile = view => view.views.find(n => n.props["aria-label"]?.startsWith("查看关键帧，第 2 镜"));
  assert.equal(tile(checking).props.disabled, true);
  assert.equal(checking.views.find(n => n.props["aria-current"] === "step").props["aria-label"].startsWith("查看第 2 镜"), true);
  frames.push({ image: "c", time: 5 }, { image: "d", time: 9 });
  assert.deepEqual(previews(render()), ["b", "d"]);
  events.push({ phase: "reviewing", detail: "4 张抽帧" });
  assert.deepEqual(previews(render("rendering", true)), ["b", "d"]);
  assert.deepEqual(previews(render()), ["b", "d"]);
  assert.equal(tile(render()).props.disabled, false);
  tile(render()).props.onClick();
  assert.deepEqual(jumps.pop(), ["video", 1, "shots"]);
  render().views.find(n => n.props["aria-label"]?.startsWith("查看第 2 镜")).props.onClick();
  assert.deepEqual(jumps.pop(), ["video", 1, "shots"]);
  events.push({ phase: "repairing", detail: "局部修改", result: "审片需修改", note: "第 2 镜字幕越界", shot: 2 });
  const repair = render();
  assert.deepEqual(previews(repair), ["d"]);
  assert.ok(repair.views.some(n => n.props.children === "第 2 镜字幕越界"));
  assert.deepEqual(previews(render("rendering", true)), []);
  events.at(-1).result = "已修改";
  assert.deepEqual(render("failed").log, events.map(e => e.detail));
  events.push({ phase: "checking" }, { phase: "reviewing" });
  assert.ok(render().views.some(n => n.props["aria-label"] === "第 2 镜已修改"));
  events.at(-1).result = "审片通过";
  events.push({ phase: "rendering", version: "第 2 版" });
  // Keep the contact sheet in place until the browser delivers its first encoded frame.
  assert.ok(tile(render()));
  const rendering = render("rendering", false, { frame: 280, image: "encoded" });
  assert.equal(tile(rendering), undefined);
  assert.ok(!rendering.views.some(n => n.props.children === "审片通过" || n.props.children === "第 2 版"));
  assert.equal(rendering.views.find(n => n.props.alt === "渲染预览，第 280 帧")?.props.src, "encoded");
});

test("studio expands the selected script only in the plan and seeks from visual previews", async () => {
  const state = hooks();
  const projectModule = await import("../src/app/motion/project.ts");
  const { Storyboard } = loadSource("../src/app/motion/storyboard.tsx", {
    react: { ...state.react, lazy },
    "@/lib/motion": await import("../src/lib/motion.ts"),
    "./project": projectModule,
  });
  const brief = { size: "16:9", resolution: "1080p", seconds: 10, fps: 60, audio: true,
    shots: [{ start: 0, chapter: "准备", description: "准备开始" }, { start: 5, chapter: "结束", description: "倒计时结束。数字变成对勾，停留两秒。" }] };
  const frames = [1, 4, 6, 9].map(time => ({ image: String(time), time }));
  const project = { stage: "complete", video: { url: "/test.mp4" }, brief, artifact: { frames, review: "画面完整", passes: 1 } };
  const flow = projectModule.projectFlow(project, "", frames.length, 100, false, false);
  const jumps = [];
  const render = tab => descendants(state.render(Storyboard, {
    project, flow, events: [], tab, shot: 1, navigate: (...args) => jumps.push(args),
  }));
  const second = nodes => nodes.find(node => node.props["aria-label"]?.startsWith("第 2 镜"));
  const plan = render("plan");
  assert.equal(plan.some(node => node.type === "img"), false);
  const script = brief.shots[1].description;
  const hasScript = nodes => nodes.some(node => node.props.children === script);
  assert.ok(plan.some(node => node.props.children === "倒计时结束。"));
  assert.equal(hasScript(plan), false);
  second(plan).props.onClick();
  assert.equal(hasScript(render("plan")), true);
  assert.equal(second(render("plan")).props["aria-expanded"], true);
  assert.deepEqual(jumps.pop(), ["plan", 1, "shots"]);
  const process = render("process");
  assert.equal(hasScript(process), false);
  assert.equal(process.some(node => node.props.children === "倒计时结束。"), false);
  assert.deepEqual(process.filter(n => n.type === "img").map(n => n.props.src), ["1","4","6","9"]);
  second(process).props.onClick();
  assert.deepEqual(jumps.pop(), ["video", 1, "shots"]);
  const video = render("video");
  assert.equal(video.some(n => n.props["aria-label"] === "分镜脚本"), false);
  assert.equal(hasScript(video), false);
  assert.equal(video.some(node => node.props.children === "倒计时结束。"), false);
  assert.deepEqual(video.filter(n => n.type === "img").map(n => n.props.src), ["4", "9"]);
  assert.equal(second(video).props["aria-current"], "step");
});

test("asset list cancellation applies before starting a request, while sharing it, and on cache hits", async () => {
  const pending = [];
  const { fetchMyAssets } = loadSource("../src/lib/my-assets.ts", {
    "@/lib/request": { httpRequest: () => new Promise(resolve => pending.push(resolve)) },
    "@/lib/my-assets-core": { normalizeMyAssets: items => items },
  });
  const controller = new AbortController();
  const aborted = AbortSignal.abort();
  await assert.rejects(fetchMyAssets("account", aborted), { name: "AbortError" });
  assert.equal(pending.length, 0);
  const first = fetchMyAssets("account", controller.signal);
  const second = fetchMyAssets("account");
  controller.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(pending.length, 1);
  pending[0]({ items: ["saved"] });
  assert.deepEqual(await second, ["saved"]);
  await assert.rejects(fetchMyAssets("account", aborted), { name: "AbortError" });
});

test("canvas deliverables validate the whole selection before fetching and stop at the zip limit", async () => {
  const reads = [], downloads = [];
  const { downloadCanvasDeliverables } = loadSource("../src/app/canvas/canvas-media-download.ts", {
    "@/lib/authenticated-image": {
      async fetchAuthenticatedImageBlob(url) {
        reads.push(url);
        return new Blob(["abc"], { type: "video/quicktime; codecs=avc1" });
      },
    },
    "@/services/api/storage": { resolveStorageObjectURL: async (_, url) => url },
    "@/lib/zip": { MAX_ZIP_BYTES: 5, MAX_ZIP_ENTRIES: 3, createZip: assert.fail },
  }, {
    Blob, URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
    document: { createElement: () => ({ click() { downloads.push(this.download); } }) },
    window: { setTimeout: callback => callback() },
  });
  const nodes = ["one", "two", "three"].map(id => ({ id, title: id, type: "video", url: id }));
  await assert.rejects(downloadCanvasDeliverables(["one", "gone"], nodes), /移除/);
  assert.deepEqual(reads, []);
  await assert.rejects(downloadCanvasDeliverables(["one", "two", "three"], nodes), /1 GiB/);
  assert.deepEqual(reads, ["one", "two"]);
  await downloadCanvasDeliverables(["one", "one"], nodes);
  assert.deepEqual(downloads, ["one.mov"]);
});

test("motion pagination shares pending work and ignores late pages after deletion or unmount", async () => {
  const state = hooks();
  const pages = [];
  const messages = [];
  const project = { id: "one", title: "Project" };
  const { Workspace } = loadSource("../src/app/motion/workspace.tsx", {
    react: state.react,
    "react-router-dom": { useLocation: () => ({}) },
    sonner: { toast: { error: value => messages.push(value) } },
    "@/lib/api": {
      fetchModelConfig: async () => ({ config: { text_models: [] } }),
      fetchImageGenerationPreferences: async () => ({ preferences: {} }),
    },
    "@/lib/model-config-selection": { resolveConfiguredModel: () => "" },
    "@/services/api/image-conversations": {
      fetchImageConversationHistoryPage: async ({ cursor, signal }) => cursor
        ? new Promise((resolve, reject) => pages.push({ resolve, reject, cursor, signal }))
        : { items: [project], next_cursor: "second" },
      deleteImageConversationHistoryItem: async () => ({ removed: true }),
    },
  }, {
    AbortController,
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    sessionStorage: { getItem: () => "" },
  });
  const render = () => descendants(state.render(Workspace, { sessionKey: "test" }));
  const more = () => render().find(node => node.type === "Button" && node.props.size === "sm").props;
  render();
  const cleanups = state.effects.map(effect => effect());
  await flush();
  const click = more().onClick;
  click();
  click();
  assert.equal(pages.length, 1);
  assert.equal(more().disabled, true);
  render().find(node => node.props.tooltip === "删除项目").props.onClick();
  render().find(node => node.type === "ConfirmDialog").props.onConfirm();
  await flush();
  assert.equal(pages[0].signal.aborted, true);
  pages[0].resolve({ items: [project], next_cursor: "wrong" });
  await flush();
  render().find(node => node.type?.name === "ProjectEditor").props.openProjects();
  assert.equal(render().some(node => node.props.tooltip === "删除项目"), false);
  more().onClick();
  assert.equal(pages[1].cursor, "second");
  pages[1].reject(new Error("try again"));
  await flush();
  assert.equal(messages.length, 1);
  assert.equal(more().disabled, false);
  more().onClick();
  cleanups.forEach(cleanup => cleanup?.());
  assert.equal(pages[2].signal.aborted, true);
  pages[2].reject(new Error("disconnected"));
  await flush();
  assert.equal(messages.length, 1);
});

test("log levels agree with server filters and a single selected day has a closed range", () => {
  const { logLevel, normalizeFilters } = loadSource("../src/app/logs/page.tsx", {}, {}, "\nexport { logLevel, normalizeFilters };");
  assert.equal(logLevel({ detail: { status: 404 } }), "warning");
  assert.equal(logLevel({ detail: { status: "503" } }), "warning");
  assert.equal(logLevel({ detail: { status: 200, outcome: "failed" } }), "warning");
  assert.equal(logLevel({ detail: { status: 500, outcome: "success" } }), "info");
  assert.equal(logLevel({ detail: { status: 400, log_level: " ERROR " } }), "error");
  assert.equal(normalizeFilters({ start_date: "2026-01-03" }).end_date, "2026-01-03");
  assert.equal(normalizeFilters({ start_date: "2026-01-03", end_date: "2026-01-07" }).end_date, "2026-01-07");
  assert.equal(normalizeFilters({}).end_date, "");
});

test("usage chart labels preserve server calendar days west of UTC", () => {
  const { formatUsageDate } = loadSource("../src/app/users/page.tsx", {
    react: { memo: component => component },
  }, {
    Intl: {
      NumberFormat: Intl.NumberFormat,
      DateTimeFormat: class extends Intl.DateTimeFormat {
        constructor(locale, options) { super(locale, { timeZone: "America/Los_Angeles", ...options }); }
      },
    },
  }, "\nexport { formatUsageDate };");
  const expected = new Intl.DateTimeFormat("zh-CN", { timeZone: "UTC", day: "2-digit", month: "2-digit" });
  assert.equal(formatUsageDate("2026-01-01"), expected.format(new Date("2026-01-01")));
});

test("canvas composer keeps references mounted on media updates and refreshes text tooltips", () => {
  const state = hooks();
  const { CanvasConfigComposer } = loadSource("../src/app/canvas/canvas-config-composer.tsx", {
    react: state.react,
    "./use-contenteditable-reference-targets": { useContentEditableReferenceTargets: () => [] },
    "@/app/canvas/canvas-config-inputs": canvasConfigInputs,
  }, { document: { createElement: () => ({ dataset: {} }) } });
  const editor = { chips: [], append(chip) { this.chips.push(chip); }, set textContent(_) { this.chips = []; } };
  function render(text, url) {
    const inputs = [{ nodeID: "one", type: "image", url }, { nodeID: "two", type: "text", text }];
    const tree = state.render(CanvasConfigComposer, { node: { prompt: "@[node:one]@[node:two]" }, inputs, referenceCandidates: [] });
    descendants(tree).find(node => node.props?.contentEditable).props.ref.current = editor;
    state.effects.forEach(effect => effect());
  }
  render("before", "/one");
  const first = editor.chips[0];
  render("before", "/new");
  assert.equal(editor.chips[0], first);
  render("after", "/new");
  assert.equal(editor.chips[1].dataset.tooltip, "after");
});

test("shared canvas polling pauses in the background, refreshes once on return and releases its timer", async () => {
  const state = hooks();
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const timers = new Set();
  const requests = [];
  const { default: SharedCanvas } = loadSource("../src/app/canvas/shared-page.tsx", {
    react: { ...state.react, memo: component => component },
    "react-router-dom": { useParams: () => ({ token: "fixture" }) },
    "@/app/canvas/canvas-viewport": { canvasGridMetrics: () => ({}) },
    "./canvas-document-equality": { canvasDocumentValuesEqual },
    "@/services/api/canvas": { fetchSharedCanvas: () => new Promise(resolve => requests.push(resolve)) },
  }, { AbortController, window: {
    document, setTimeout: callback => { timers.add(callback); return callback; }, clearTimeout: callback => timers.delete(callback),
  } });
  state.render(SharedCanvas);
  const cleanup = state.effects[0]();
  const change = visibility => {
    document.visibilityState = visibility;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  assert.equal(requests.length, 1);
  change("hidden");
  requests[0]({ document: { id: "a", nodes: [], connections: [] } });
  await flush();
  assert.equal(timers.size, 0);
  change("visible");
  change("hidden");
  change("visible");
  assert.equal(requests.length, 2);
  requests[1]({ document: { id: "a", nodes: [], connections: [] } });
  await flush();
  assert.equal(timers.size, 1);
  change("hidden");
  assert.equal(timers.size, 0);
  cleanup();
  change("visible");
  assert.equal(requests.length, 2);
});

test("motion browser reviews the repaired source before encoding, persists approval and resumes without new model calls", async () => {
  const { directorReply } = await import("../src/app/motion/project.ts");
  const brief = {
    title: "光", concept: "日出", direction: "金色", summary: "照亮海面", seconds: 3, audio: false,
    fps: 24, size: "16:9", resolution: "720p", shots: [{ start: 0, chapter: "日出", description: "太阳升起" }],
  };
  const project = { ...directorReply({ id: "film", taskId: "plan", revision: 1, turns: [] }, JSON.stringify(brief)),
    model: "text", taskId: "make", stage: "rendering", renderer: "hyperframes", prompt: "日出" };
  const requests = [], saves = [], encoded = [], uploads = [];
  const frames = [{ time: 0.5, image: "early" }, { time: 2.5, image: "late" }];
  let closed = 0;
  let encodeError = true;
  const subscriptions = [], liveStages = [];
  async function run(active) {
    const state = hooks();
    const { useVideoProject } = loadSource("../src/app/motion/use-video-project.ts", {
      "@/lib/model-changes": await import("../src/lib/model-changes.ts"),
      "@/lib/use-stable-callback": { useStableCallback: callback => callback },
      react: state.react, "./project": await import("../src/app/motion/project.ts"),
      "@/lib/session": { getCachedAuthSession: () => ({ key: "session" }) },
      "@/lib/motion": await import("../src/lib/motion.ts"),
      "@/services/api/image-conversations": {
        fetchImageConversationHistoryItem: async () => ({ item: active }),
        mergeImageConversationHistory: async ([item]) => saves.push(item),
      },
      "@/lib/api": {
        createVideoGenerationTask: async input => {
          requests.push(input);
          return { id: input.clientTaskId, status: "running" };
        },
      },
      "@/lib/creation-task-events": {
        waitForCreationTask: async (id, { onProgress, timeoutMs }) => {
          subscriptions.push(id);
          const input = requests.at(-1);
          assert.equal(timeoutMs, null);
          assert.equal(id, input.clientTaskId);
          if (id === "make") {
            for (const [motion_shot, motion_step] of [[7, 2], [7, 1], [1, 0], [0, 0]]) {
              onProgress({ id, status: "running", upstream_status: "authoring", data: [{ motion_shot, motion_step }] });
            }
            assert.equal(render().workingShot, 7);
            assert.equal(render().writingStep, 2);
          }
          if (input.production.inspection?.feedback) {
            onProgress({ id, status: "running", upstream_status: "repairing" });
            onProgress({ id, status: "running", upstream_status: "reviewing" });
            liveStages.push(render().phase);
            assert.equal(render().workingShot, undefined);
            assert.equal(render().writingStep, 0);
            assert.equal(render().events.at(-1).result, "检查未通过");
            assert.match(render().events.at(-1).note, /missing draw/);
          }
          if (active.taskId === "revisions") {
            const pass = subscriptions.length - 1;
            const inspection = input.production.inspection;
            const review = inspection?.final ? "终审通过" : "";
            onProgress({ id, status: "running", upstream_status: pass ? "reviewing" : "authoring" });
            if (pass && !review) {
              onProgress({ id, status: "running", upstream_status: "repairing", data: [{
                motion_shot: 1, motion_note: "第 1 镜优化转场", motion_activity: "局部修改 main.js",
              }] });
              onProgress({ id, status: "running", upstream_status: "repairing" });
              const repairing = render();
              assert.equal(repairing.workingShot, 1);
              assert.equal(repairing.events.at(-1).version, "第 " + pass + " 版");
              assert.equal(repairing.events.at(-1).result, "审片需修改");
              assert.equal(repairing.events.at(-1).note, "第 1 镜优化转场");
            }
            const files = { "main.js": review ? input.production.files["main.js"] : "cut-" + pass };
            const revisions = pass && !review ? [{ state: "pending", files: ["main.js"], note: "优化转场" }] : [];
            return { id, status: "success", data: [{ motion_artifact: { files, review, revisions } }] };
          }
          const files = { "main.js": requests.length === 1 ? "broken" : "fixed" };
          const review = input.production.inspection?.frames ? "通过" : "";
          return { id: input.clientTaskId, status: "success", data: [{ motion_artifact: { files, review } }] };
        },
      },
      "./browser-render": { prepareBrowser: async () => ({
        open: async source => ({ source, close: () => closed++ }),
        inspect: async (film, progress) => {
          progress(1, []);
          liveStages.push(render().phase);
          if (film.source.files["main.js"] === "broken") throw new Error("missing draw");
          const source = film.source.files["main.js"];
          if (source.startsWith("cut-")) return { frames: frames.map(f => ({ ...f, image: source })), cuts: "sheet" };
          return { frames, cuts: "sheet" };
        },
        encode: async film => {
          encoded.push(film.source.review);
          if (encodeError) throw new Error("encoder stopped");
          return new Blob(["test"]);
        },
      }) },
      "@/services/file-storage": {
        uploadMediaBlob: async blob => {
          uploads.push(await blob.text());
          return { storageKey: "server:result", url: "/stored" };
        },
      },
      "@/services/generation-result-storage": {
        ensureGeneratedMediaAsset: async (_, item) => assert.equal(item.storageKey, "server:result"),
      },
    }, { AbortController, DOMException, URL, Blob });
    const render = () => state.render(() => useVideoProject("film", "session", () => {}));
    render();
    const dispose = state.effects[0]();
    await flush();
    render();
    const cleanup = state.effects[1]();
    await flush();
    await flush();
    cleanup();
    dispose();
  }
  await run(project);
  assert.deepEqual(requests.map(r => r.clientTaskId), ["make", "make-1", "make-2"]);
  assert.match(requests[1].production.inspection.feedback, /missing draw/);
  assert.deepEqual(liveStages, ["authoring", "repairing", "repairing"]);
  assert.equal(requests[2].production.files["main.js"], "fixed");
  assert.equal(requests[2].production.inspection.frames, frames);
  assert.deepEqual(encoded, ["通过"]);
  assert.deepEqual(saves.map(s => s.stage), ["rendering", "failed"]);
  assert.equal(saves[0].artifact.passes, 2);
  assert.equal(saves[1].failedPhase, "rendering");
  assert.equal(closed, 3);
  encodeError = false;
  await run(saves[0]);
  assert.equal(requests.length, 3);
  assert.equal(saves.at(-1).stage, "complete");
  assert.equal(saves.at(-1).video.url, "/stored");
  assert.equal(saves.at(-1).video.storageKey, "server:result");
  assert.equal(closed, 4);
  assert.deepEqual(uploads, ["test"]);

  requests.length = subscriptions.length = 0;
  await run({ ...project, taskId: "revisions" });
  assert.deepEqual(subscriptions, ["revisions", "revisions-1", "revisions-2", "revisions-3", "revisions-4", "revisions-5"]);
  for (const [index, request] of requests.slice(1).entries()) {
    const { inspection, files } = request.production;
    assert.equal(Boolean(inspection.final), index === 4);
    assert.equal(files["main.js"], "cut-" + index);
    assert.equal(inspection.frames[0].image, files["main.js"]);
  }
  const done = saves.at(-1);
  assert.equal(done.stage, "complete");
  assert.equal(done.artifact.passes, 5);
  assert.equal(done.events.filter(e => e.result === "已修改" && e.detail === "main.js" && e.shot === 1).length, 4);
  assert.equal(done.events.filter(e => e.result === "审片通过").length, 1);
  assert.equal(done.artifact.files["main.js"], "cut-4");
  assert.equal(done.artifact.frames[0].image, "cut-4");
  assert.deepEqual(Array.from(done.artifact.revisions, r => r.state), Array(4).fill("checked"));
  assert.deepEqual(encoded, ["通过", "通过", "终审通过"]);
});
