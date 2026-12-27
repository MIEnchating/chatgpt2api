import { evaluateExpression, sourceFile, sourceHandler } from "./source-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { recoverConversationHistory } from "../src/app/image/studio-history-recovery.ts";
import { mergeImageConversationItems } from "../src/store/image-conversations.ts";
import { imageConversationHasActiveTurn, mergeImageConversationSnapshot, nextImageConversationRevision } from "../src/lib/image-task-state.ts";
import { isGPTImage2, googleImageCapabilities } from "../src/lib/image-model-capabilities.ts";
import { usesNativeGeminiImageConversation } from "../src/lib/gemini-image-conversation.ts";
import { resolveConfiguredModel } from "../src/lib/model-config-selection.ts";
import { relayTokenRouteForModel } from "../src/lib/relay-token-selection.ts";
import { videoTurnFieldsFromNormalizedRequest } from "../src/app/image/video-task-state.ts";
import { videoWorkbenchDisplaySeconds } from "../src/lib/video-model-capabilities.ts";

const source = sourceFile("../src/app/image/page.tsx");
const store = sourceFile("../src/store/image-conversations.ts");
const writes = sourceFile("../src/app/image/studio-conversation-writes.ts");
const isSummary = item => item?.historySummaryOnly === true;
function findNode(file, predicate) {
  let found;
  function visit(node) {
    if (predicate(node)) found = node;
    ts.forEachChild(node, visit);
  }
  visit(file);
  assert.ok(found, "Source callback must exist");
  return found;
}
function submit(context) {
  const node = findNode(source, node => ts.isVariableDeclaration(node) && node.name.getText(source) === "handleSubmit");
  const editing = findNode(source, node => ts.isVariableDeclaration(node) && node.name.getText(source) === "editingResult");
  const editingResult = evaluateExpression(editing.initializer.getText(source), context);
  return evaluateExpression(node.initializer.getText(source), { editingResult, videoWorkbenchDisplaySeconds, googleImageCapabilities, usesNativeGeminiImageConversation, ...context });
}
const settle = () => new Promise(resolve => setImmediate(resolve));

function conversationWriter(items, saveImageConversation) {
  const state = {
    conversations: { current: items }, active: { current: true }, pending: { current: 0 }, destructiveEpoch: { current: 0 },
    deletedIDs: { current: new Set() }, chains: new Map(), reservations: new Map(),
    onCommit: (items) => { state.conversations.current = items; },
    onFinish: () => { state.pending.current--; }, onSaveError: () => assert.fail("No save failed"),
  };
  const declaration = findNode(writes, (node) => ts.isFunctionDeclaration(node) && node.name?.text === "writeStudioConversation");
  const compareDeclaration = findNode(store, (node) => ts.isFunctionDeclaration(node) && node.name?.text === "compareImageConversations");
  const write = evaluateExpression(declaration.getText(writes).replace(/^export\s+/, ""), {
    nextImageConversationRevision, mergeImageConversationSnapshot,
    compareImageConversations: evaluateExpression(compareDeclaration.getText(store).replace(/^export\s+/, ""), {}),
    saveImageConversation,
  });
  return { state, write };
}

test("background progress, completion and renaming preserve order through reload until a new message", async () => {
  const older = { ...complete(), revision: 1, updatedAt: "2026-01-01T00:00:00.000Z" };
  const newer = { ...older, id: "newer", updatedAt: "2026-01-02T00:00:00.000Z" };
  const stored = new Map([[newer.id, newer], [older.id, older]]);
  const { state, write } = conversationWriter([...stored.values()], async item => {
    stored.set(item.id, item);
    return item;
  });
  const ids = () => state.conversations.current.map(item => item.id);
  for (const [status, persist] of [["generating", false], ["success", true]]) {
    await write(state, older.id, current => ({
      ...current, turns: current.turns.map(turn => ({ ...turn, status })),
    }), { persist });
    assert.deepEqual(ids(), [newer.id, older.id]);
  }
  await write(state, older.id, current => ({ ...current, title: "renamed" }), { persist: "durable" });
  assert.equal(stored.get(older.id).title, "renamed");
  assert.equal(stored.get(older.id).updatedAt, older.updatedAt);
  state.conversations.current = mergeImageConversationItems([...stored.values()]);
  assert.deepEqual(ids(), [newer.id, older.id]);

  const fixture = submissionFixture(stored.get(older.id));
  fixture.context.conversationsRef = state.conversations;
  fixture.context.updateConversation = write.bind(null, state);
  await submit(fixture.context)();
  assert.deepEqual(fixture.errors, []);
  assert.deepEqual(ids(), [older.id, newer.id]);
  const sent = stored.get(older.id);
  assert.equal(sent.updatedAt, sent.turns.at(-1).createdAt);
  assert.equal(mergeImageConversationItems([...stored.values()])[0].id, older.id);
});

test("history recovery persists task errors without changing the last send time", async () => {
  const conversation = { id: "interrupted", revision: 5, updatedAt: "2026-01-01T00:00:00.000Z",
    turns: [{ id: "turn", status: "generating", images: [{ id: "slot", status: "loading" }] }] };
  const { items, saves } = await recoverConversationHistory([conversation], {}, "test");
  assert.equal(saves[0].revision, 6);
  assert.equal(saves[0].turns[0].status, "error");
  assert.equal(saves[0].updatedAt, conversation.updatedAt);
  assert.equal(items[0].updatedAt, conversation.updatedAt);
});

test("durable conversation writes serialize per conversation and discard queued writes after clearing", async () => {
  const a = { id: "a", title: "initial", revision: 1, updatedAt: "2026-01-01T00:00:00Z", turns: [] };
  const b = { ...a, id: "b" };
  const receipt = Promise.withResolvers();
  const requests = [];
  const { state, write } = conversationWriter([b, a], async (item) => {
    requests.push(item);
    if (item.id === "a") await receipt.promise;
    return item;
  });
  const pending = write(state, "a", current => ({ ...current, title: "waiting" }), { persist: "durable" });
  const queued = write(state, "a", () => assert.fail("Old mutation must not run"), { persist: "durable" });
  await write(state, "b", current => ({ ...current, title: "other" }), { persist: "durable" });
  assert.deepEqual(requests.map(({ id, revision }) => [id, revision]), [["a", 2], ["b", 2]]);
  assert.equal(state.conversations.current.find(item => item.id === "a").title, "initial");
  state.destructiveEpoch.current++;
  state.conversations.current = [];
  receipt.resolve();
  assert.equal(await pending, null);
  assert.equal(await queued, null);
  assert.deepEqual(state.conversations.current, []);
  assert.equal(state.chains.size, 0);
  assert.equal(state.pending.current, 0);
});

function submissionFixture(conversation) {
  const errors = [], queued = [], selected = [];
  let cleared = 0, id = 0;
  const snapshot = { selectedConversationId: conversation?.id ?? null, imagePrompt: "next request" };
  const context = {
    isGPTImage2, additionalModels: [],
    selectedConversationId: snapshot.selectedConversationId, isLoadingHistory: false, historyError: "",
    conversationsRef: { current: conversation ? [conversation] : [] },
    imageConversationHasActiveTurn, isImageConversationHistorySummaryOnly: isSummary,
    isSubmitDispatchingRef: { current: false }, setIsSubmitDispatching: () => {},
    referenceUploadPendingCountRef: { current: 0 }, videoFrameUploadsRef: { current: new Map() },
    videoReferenceUploadPendingCountRef: { current: 0 }, audioReferenceUploadPendingCountRef: { current: 0 },
    composerMode: "image", imagePrompt: snapshot.imagePrompt, imageModel: "new-model",
    imageOptions: {},
    turnModelDrafts: { current: new Map() }, modelDraft: {}, currentWorkbench: { current: undefined }, agentChoice: { value: "high" }, smartContextEnabled: false, contextTextModel: "vision-text", contextTextModels: ["vision-text"],
    imageCreationModelOptions: [{ value: "new-model" }], defaultImageModel: "new-model", requireRelayToken: () => true,
    referenceImages: [], videoFirstFrameURL: "", videoLastFrameURL: "", videoReferenceImageURLs: [], videoReferenceVideoURLs: [], videoReferenceAudioURLs: [], videoSeconds: "4",
    absoluteReferenceURL: value => value, cleanReferenceURLs: value => value,
    videoRequiresMultimodalReferenceMode: () => false, supportsVideoMultimodalReferences: () => false,
    imageConversationReferenceLimitMessage: () => "", imageWorkbenchReferenceImageLimit: () => 10,
    composerSubmissionStateRef: { current: snapshot },
    getComposerConversationMode: () => "generate", imageWorkbenchAcceptsReferenceImages: () => true, normalizeRequestedImageCount: Number, imageCount: "1",
    imageSizeMode: "auto", imageAspectRatio: "1:1", imageResolution: "1k", imageCustomRatio: "", imageCustomWidth: "", imageCustomHeight: "", imageSnapToMultiple16: true, imageQuality: "auto",
    buildEffectiveImageSizeRequest: () => ({ selection: { mode: "auto" }, size: "1024x1024" }),
    isInvalidCustomRatioSelection: () => false, customImageSizeChanged: () => false,
    applyNormalizedCustomImageSize: value => value, serializeImageSizeSelection: value => value,
    imageOutputFormat: "png", imageOutputFormatForModel: () => undefined, imageQualityForRequest: () => "auto",
    imageStreamEnabled: false, imageAPIMode: "images", imageGenerationPreferences: {}, imageResponseFormatB64JSON: false, imageCodexCLICompatibility: false,
    activeRelayTokenKind: "image", nextTokenNameForModel: (_kind, model) => `key-${model}`, defaultImageVisibility: "private",
    createId: () => `new-${++id}`, imageTaskBatchId: (id, index) => `${id}-${index}`, usesReferenceImages: () => false,
    buildConversationTitle: value => value, updateTurnProgress: () => {}, clearTurnProgress: () => {},
    setSelectedConversationId: value => selected.push(value), clearComposerInputs: () => cleared++,
    runConversationQueue: value => queued.push(value), pageActiveRef: { current: true }, formatCreationTaskError: String,
    toast: { error: message => errors.push(message) },
  };
  context.updateConversation = async (_id, update) => {
    const next = update(context.conversationsRef.current[0] ?? null);
    context.conversationsRef.current = [next];
    return next;
  };
  return { context, errors, queued, selected, get cleared() { return cleared; } };
}
const complete = () => ({ id: "conversation", turns: [{ id: "first", model: "old-model", status: "success", images: [{ status: "success" }] }] });

test("direct generation never requires a text model or text key", async () => {
  const fixture = submissionFixture(complete());
  fixture.context.contextTextModels = [];
  fixture.context.contextTextModel = "";
  const kinds = [];
  fixture.context.requireRelayToken = kind => { kinds.push(kind); return kind === "image"; };
  await submit(fixture.context)();
  assert.deepEqual(fixture.errors, []);
  assert.deepEqual(kinds, ["image"]);
  assert.equal(fixture.context.conversationsRef.current[0].turns.at(-1).promptContext, undefined);
  assert.equal(fixture.queued.length, 1);
});

test("Google native conversation ignores the global smart switch without requiring text credentials", async () => {
  const fixture = submissionFixture(complete());
  Object.assign(fixture.context, {
    imageModel: "gemini-nano-banana-3", imageCreationModelOptions: [{ value: "gemini-nano-banana-3" }],
    smartContextEnabled: true, contextTextModels: [], contextTextModel: "",
  });
  const kinds = [];
  fixture.context.requireRelayToken = kind => { kinds.push(kind); return kind === "image"; };
  await submit(fixture.context)();
  assert.deepEqual(fixture.errors, []);
  assert.deepEqual(kinds, ["image"]);
  assert.equal(fixture.context.conversationsRef.current[0].turns.at(-1).studioAgent, undefined);
  assert.equal(fixture.queued.length, 1);
});

test("smart generation honors the chosen model and effort while using the configured text key", async () => {
  const read = sourceHandler.bind(null, "../src/app/image/page.tsx");
  for (const [supported, selectedContextModel, expectedModel] of [
    [["site", "personal", "other"], "other", "other"],
    [["site", "personal"], "", "personal"],
    [["site", "other"], "unavailable", "site"],
    [["other"], "", "other"],
    [[], "", null],
  ]) {
    const fixture = submissionFixture(complete());
    const context = fixture.context;
    const models = { textKey: supported, imageKey: [context.imageModel] };
    const routeForModel = (kind, model) => relayTokenRouteForModel([kind + "Key"], model, models, [], true);
    Object.assign(context, {
      configuredTextModels: ["unavailable", "site", "personal", "other"], selectedContextModel, defaultTextModel: "site", smartContextEnabled: true,
      imageGenerationPreferences: { default_text_model: "personal" }, routeForModel, resolveConfiguredModel,
      agentChoice: { value: selectedContextModel === "other" ? "low" : undefined },
      refreshTokenModels() {}, setRelayTokenDialogKind: () => assert.fail("Unexpected key dialog"),
      nextTokenNameForModel: (kind, model) => routeForModel(kind, model).tokenName,
      toast: { error: value => fixture.errors.push(value), info() {} },
    });
    context.contextTextModels = read("contextTextModels", context)();
    context.contextTextModel = read("contextTextModel", context);
    context.requireRelayToken = read("requireRelayToken", context);
    await submit(context)();
    if (!expectedModel) {
      assert.equal(fixture.queued.length, 0);
      continue;
    }
    const agent = context.conversationsRef.current[0].turns.at(-1).studioAgent;
    assert.equal(agent.model, expectedModel);
    assert.equal(agent.tokenName, "textKey");
    assert.equal(agent.reasoningEffort, selectedContextModel === "other" ? "low" : undefined);
  }
});

test("smart generation saves its model and execution ID before queueing", async () => {
  const fixture = submissionFixture(complete());
  fixture.context.smartContextEnabled = true;
  const kinds = [];
  fixture.context.requireRelayToken = kind => { kinds.push(kind); return true; };
  await submit(fixture.context)();
  assert.deepEqual(fixture.errors, []);
  const turn = fixture.context.conversationsRef.current[0].turns.at(-1);
  assert.deepEqual(kinds, ["image", "text"]);
  assert.equal(turn.prompt, "next request");
  assert.deepEqual(turn.studioAgent, { model: "vision-text", reasoningEffort: "high", tokenName: "key-vision-text", runId: `${turn.id}-agent` });
  assert.equal(fixture.queued.length, 1);
});

for (const missing of ["model", "key"]) {
  test(`smart context refuses generation when its text ${missing} is missing`, async () => {
    const fixture = submissionFixture(complete());
    fixture.context.smartContextEnabled = true;
    if (missing === "model") fixture.context.contextTextModels = [];
    else fixture.context.requireRelayToken = kind => kind === "image";
    await submit(fixture.context)();
    assert.equal(fixture.queued.length, 0);
    assert.equal(fixture.context.conversationsRef.current[0].turns.length, 1);
  });
}

for (const status of ["queued", "generating"]) {
  test(`submit refuses a second request while the same conversation is ${status}`, async () => {
    const conversation = complete();
    conversation.turns[0].status = status;
    const fixture = submissionFixture(conversation);
    await submit(fixture.context)();
    assert.match(fixture.errors[0], /等待完成/);
    assert.equal(fixture.queued.length, 0);
    assert.equal(conversation.turns.length, 1);
  });
}
for (const state of ["missing", "summary", "history-loading"]) {
  test(`submit refuses incomplete conversation state: ${state}`, async () => {
    const fixture = submissionFixture(state === "summary" ? { id: "conversation", historySummaryOnly: true, turns: [] } : null);
    fixture.context.selectedConversationId = "conversation";
    fixture.context.isLoadingHistory = state === "history-loading";
    await submit(fixture.context)();
    assert.match(fixture.errors[0], /详情/);
    assert.deepEqual(fixture.queued, []);
  });
}
test("a failed initial history read does not queue a generation", async () => {
  const fixture = submissionFixture();
  fixture.context.historyError = "读取历史失败";
  await submit(fixture.context)();
  assert.deepEqual(fixture.errors, ["请先重试读取创作历史"]);
  assert.deepEqual(fixture.queued, []);
});
test("edits of a delivered image queue without replacing the active turn", async () => {
  const conversation = complete();
  const original = conversation.turns[0];
  original.status = "generating";
  original.images.push({ id: "pending", status: "loading" });
  const fixture = submissionFixture(conversation);
  const referenceImages = [{ name: "first.png", dataUrl: "/conversation-assets/first.png", source: "conversation" }];
  Object.assign(fixture.context, { referenceImages, getComposerConversationMode: () => "edit", usesReferenceImages: () => true });
  await submit(fixture.context)();
  assert.deepEqual(fixture.errors, []);
  const turns = fixture.context.conversationsRef.current[0].turns;
  assert.equal(turns[0], original);
  assert.equal(turns[1].status, "queued");
  assert.deepEqual(turns[1].referenceImages, referenceImages);
});

test("after completion, switching model appends a new turn and keeps the first result", async () => {
  const fixture = submissionFixture(complete());
  await submit(fixture.context)();
  assert.deepEqual(fixture.errors, []);
  const turns = fixture.context.conversationsRef.current[0].turns;
  assert.equal(turns.length, 2);
  assert.equal(turns[0].model, "old-model");
  assert.equal(turns[1].model, "new-model");
  assert.equal(turns[1].tokenName, "key-new-model");
  assert.deepEqual(fixture.queued, ["conversation"]);
  assert.equal(fixture.cleared, 1);
});
test("the serialized save rechecks busy state before appending", async () => {
  const fixture = submissionFixture(complete());
  const save = fixture.context.updateConversation;
  fixture.context.updateConversation = async (...args) => {
    fixture.context.conversationsRef.current[0].turns[0].status = "generating";
    return save(...args);
  };
  await submit(fixture.context)();
  assert.match(fixture.errors[0], /会话正在/);
  assert.equal(fixture.context.conversationsRef.current[0].turns.length, 1);
  assert.deepEqual(fixture.queued, []);
  assert.equal(fixture.context.isSubmitDispatchingRef.current, false);
});
for (const change of ["new-draft", "edited-prompt"]) {
  test(`a pending save cannot clear the composer after ${change}`, async () => {
    const fixture = submissionFixture(complete());
    const saved = Promise.withResolvers();
    const save = fixture.context.updateConversation;
    fixture.context.updateConversation = async (...args) => { await saved.promise; return save(...args); };
    const pending = submit(fixture.context)();
    fixture.context.composerSubmissionStateRef.current = change === "new-draft"
      ? { selectedConversationId: null, imagePrompt: "another draft" }
      : { selectedConversationId: "conversation", imagePrompt: "edited during save" };
    saved.resolve();
    await pending;
    assert.deepEqual(fixture.errors, []);
    assert.equal(fixture.cleared, 0);
    assert.deepEqual(fixture.selected, []);
    assert.deepEqual(fixture.queued, ["conversation"]);
  });
}

const detailEffect = findNode(source, node => ts.isCallExpression(node) && node.expression.getText(source) === "useEffect"
  && node.arguments[0]?.getText(source).includes("void getImageConversation(conversationID)"));
function detailFixture() {
  const requests = new Map(), calls = [], selected = [];
  const state = { error: "", id: null };
  const context = {
    selectedConversationId: "a", selectedConversationNeedsDetail: true, isLoadingHistory: false, conversationDetailRetryVersion: 0,
    deletedConversationIdsRef: { current: new Set() }, pageActiveRef: { current: true },
    conversationsRef: { current: [{ id: "a", turns: [], historySummaryOnly: true, revision: 1 }] },
    setConversationDetailId: value => { state.id = value; }, setConversationDetailError: value => { state.error = value; },
    setSelectedConversationId: value => selected.push(value), setConversations: value => { context.conversationsRef.current = value; },
    getImageConversation: id => {
      calls.push(id);
      if (!requests.has(id)) requests.set(id, Promise.withResolvers());
      return requests.get(id).promise;
    },
    mergeImageConversationItems: (current, incoming) => {
      const map = new Map(current.map(item => [item.id, item]));
      for (const item of incoming) map.set(item.id, map.has(item.id) ? mergeImageConversationSnapshot(map.get(item.id), item) : item);
      return [...map.values()];
    },
    isImageConversationHistorySummaryOnly: isSummary,
    pickFallbackConversationId: items => items[0]?.id ?? null,
    shouldFallbackToImageConversationHistoryDetail: status => status === 404 || status === 410,
  };
  let previous, cleanup;
  return {
    context, state, requests, calls, selected,
    render() {
      const deps = evaluateExpression(detailEffect.arguments[1].getText(source), context);
      if (!previous || deps.some((value, i) => !Object.is(value, previous[i]))) {
        cleanup?.();
        cleanup = evaluateExpression(detailEffect.arguments[0].getText(source), context)();
        previous = deps;
      }
    },
  };
}
test("unrelated history refresh does not cancel a pending detail request", async () => {
  const fixture = detailFixture();
  fixture.render();
  fixture.context.conversationsRef.current = [...fixture.context.conversationsRef.current, { id: "b", turns: [] }];
  fixture.render();
  fixture.requests.get("a").resolve({ id: "a", turns: [], revision: 1 });
  await settle();
  assert.equal(fixture.context.conversationsRef.current.find(item => item.id === "a").historySummaryOnly, undefined);
  assert.deepEqual(fixture.calls, ["a"]);
});
test("switching A to B to A applies the shared pending request to the current selection", async () => {
  const fixture = detailFixture();
  fixture.render();
  fixture.context.selectedConversationId = "b";
  fixture.render();
  fixture.context.selectedConversationId = "a";
  fixture.render();
  fixture.requests.get("a").resolve({ id: "a", turns: [{ id: "first", images: [] }], revision: 1 });
  fixture.requests.get("b").resolve({ id: "b", turns: [], revision: 1 });
  await settle();
  assert.equal(fixture.context.conversationsRef.current[0].turns[0].id, "first");
  assert.equal(fixture.context.conversationsRef.current.some(item => item.id === "b"), false);
});
test("detail failure becomes a retryable error and a retry can load the conversation", async () => {
  const fixture = detailFixture();
  fixture.render();
  fixture.requests.get("a").reject(new Error("network unavailable"));
  await settle();
  assert.equal(fixture.state.error, "network unavailable");
  fixture.requests.delete("a");
  fixture.context.conversationDetailRetryVersion++;
  fixture.render();
  assert.equal(fixture.state.error, "");
  fixture.requests.get("a").resolve({ id: "a", turns: [], revision: 1 });
  await settle();
  assert.equal(fixture.context.conversationsRef.current[0].historySummaryOnly, undefined);
});
test("an outdated detail response reports retry instead of leaving an endless loader", async () => {
  const fixture = detailFixture();
  fixture.context.conversationsRef.current[0].revision = 2;
  fixture.render();
  fixture.requests.get("a").resolve({ id: "a", turns: [], revision: 1 });
  await settle();
  assert.match(fixture.state.error, /重试/);
});
test("a missing detail chooses another conversation rather than the same summary", async () => {
  const fixture = detailFixture();
  fixture.render();
  fixture.requests.get("a").resolve(null);
  await settle();
  assert.deepEqual(fixture.selected, [null]);
});
for (const name of ["saveImageConversation", "saveImageConversationCoalesced"]) {
  test(`${name} rejects a summary before touching persistence`, async () => {
    const node = findNode(store, node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    const save = evaluateExpression(node.getText(store).replace(/^export\s+/, ""), {
      isImageConversationHistorySummaryOnly: isSummary,
      getCurrentImageConversationScopeState: () => assert.fail("Summary must never reach persistence"),
    });
    await assert.rejects(save({ id: "a", turns: [], historySummaryOnly: true }), /incomplete/);
  });
}


function renameFixture(conversation) {
  const errors = [], writes = [], busy = [];
  const context = {
    renameTitle: "  New title  ", renameBusy: false, renamingConversation: { id: conversation.id },
    conversationsRef: { current: [conversation] }, isImageConversationHistorySummaryOnly: isSummary,
    pageActiveRef: { current: true }, setRenameBusy: value => busy.push(value), setRenameError: value => errors.push(value),
    setRenamingConversation: value => { context.dialog = value; }, assertPageSessionCurrent() {},
    getImageConversation: async () => { throw new Error("detail unavailable"); },
    updateConversation: async (id, update, options) => {
      const next = update(context.conversationsRef.current.find(item => item.id === id));
      writes.push({ id, next, options }); return next;
    },
  };
  const node = findNode(source, node => ts.isFunctionDeclaration(node) && node.name?.text === "handleRenameConversation");
  return { context, errors, writes, busy, run: () => evaluateExpression(node.getText(source).replace("async function handleRenameConversation", "async function"), context)() };
}

test("renaming uses a durable save and preserves the latest conversation turns", async () => {
  const conversation = { ...complete(), title: "Old", revision: 4 };
  const fixture = renameFixture(conversation);
  fixture.context.conversationsRef.current = [{ ...conversation, turns: [...conversation.turns, { id: "second" }] }];
  await fixture.run();
  assert.equal(fixture.writes[0].next.title, "New title");
  assert.equal(fixture.writes[0].next.turns.length, 2);
  assert.deepEqual(fixture.writes[0].options, { persist: "durable" });
  assert.equal(fixture.context.dialog, null);
});

test("renaming a history summary loads full turns before saving", async () => {
  const summary = { id: "conversation", revision: 3, historySummaryOnly: true, turns: [] };
  const fixture = renameFixture(summary);
  const detail = { ...complete(), revision: 3 };
  fixture.context.getImageConversation = async () => detail;
  await fixture.run();
  assert.equal(fixture.writes[0].next.turns.length, 1);
  assert.equal(fixture.writes[0].next.historySummaryOnly, undefined);
});

for (const failure of ["load", "newer-summary", "save", "session-changed"]) {
  test(`renaming keeps the dialog open and reports ${failure} errors`, async () => {
    const summary = { id: "conversation", revision: 4, historySummaryOnly: true, turns: [] };
    const fixture = renameFixture(failure === "save" ? complete() : summary);
    if (failure !== "load") fixture.context.getImageConversation = async () => ({ ...complete(), revision: failure === "newer-summary" ? 3 : 4 });
    if (failure === "save") fixture.context.updateConversation = async () => { throw new Error("save rejected"); };
    if (failure === "session-changed") fixture.context.assertPageSessionCurrent = () => { throw new Error("session changed"); };
    await fixture.run();
    assert.ok(fixture.errors.at(-1));
    assert.equal(fixture.context.dialog, undefined);
    assert.deepEqual(fixture.busy, [true, false]);
    assert.equal(fixture.writes.length, 0);
  });
}


test("video always validates required materials and submits directly with only a video key", async () => {
  const fixture = submissionFixture(complete());
  Object.assign(fixture.context, {
    composerMode: "video", smartContextEnabled: true, videoModel: "image-to-video",
    setImagePrompt: () => {}, replaceReferenceImages: () => {}, setVideoFirstFrameURL: () => {}, setVideoLastFrameURL: () => {}, setVideoReferenceImageURLs: () => {}, setVideoReferenceVideoURLs: () => {}, setVideoReferenceAudioURLs: () => {}, videoReferenceAudioURLsRef: { current: [] },
    videoModelOptions: [{ value: "image-to-video" }], videoTaskCount: "1", videoSize: "16:9",
    videoDraft: false, videoResolution: "720p", videoGenerateAudio: false, videoWatermark: false, videoParameters: { seed: 0 },
    videoRequiresReferenceImage: () => true, videoRequiresReferenceVideo: () => true, videoRequiresReferenceAudio: () => true,
    videoWorkbenchReferenceLimitError: () => "", videoReferenceImageLimit: () => 2,
    activeRelayTokenKind: "video", contextTextModels: [], videoModelRequiresHTTPSReferences: () => false,
    requireRelayToken: kind => { assert.equal(kind, "video"); return true; },
    videoReferenceCombinationError: () => "", videoTurnFieldsFromNormalizedRequest,
    normalizeVideoRequest: input => ({ ...input, seconds: 6 }),
    getComposerConversationMode: () => "video",
  });
  await submit(fixture.context)();
  assert.match(fixture.errors.pop(), /参考图/);
  assert.equal(fixture.queued.length, 0);
  fixture.context.videoRequiresReferenceImage = () => false;
  await submit(fixture.context)();
  assert.match(fixture.errors.pop(), /参考视频/);
  fixture.context.videoRequiresReferenceVideo = () => false;
  await submit(fixture.context)();
  assert.match(fixture.errors.pop(), /参考音频/);
  fixture.context.videoRequiresReferenceAudio = () => false;
  await submit(fixture.context)();
  assert.deepEqual(fixture.errors, []);
  const turn = fixture.context.conversationsRef.current[0].turns.at(-1);
  assert.equal(turn.mode, "video");
  assert.equal(turn.studioAgent, undefined);
  assert.equal(turn.videoSeconds, 6);
  assert.equal(turn.tokenName, "key-image-to-video");
  assert.equal(turn.videoGenerateAudio, false); assert.deepEqual(turn.videoParameters, { seed: 0 });
  assert.equal(fixture.queued.length, 1);
});

test("one comparison turn interleaves selected models and charges only the requested count", async () => {
  const { context, errors } = submissionFixture(complete());
  context.additionalModels = ["second"];
  context.imageCreationModelOptions.push({ value: "second" });
  context.imageCount = "8";
  context.smartContextEnabled = true;
  context.comparisonImageTarget = (turn, model, tokenName) => ({ model, tokenName, size: turn.size });
  await submit(context)();
  assert.match(errors.pop(), /15/);
  context.imageCount = "2";
  await submit(context)();
  assert.deepEqual(errors, []);
  const turn = context.conversationsRef.current[0].turns.at(-1);
  assert.equal(turn.studioAgent.model, "vision-text");
  assert.equal(turn.count, 4);
  assert.deepEqual(turn.imageTargets.map(target => target.tokenName), ["key-new-model", "key-second"]);
  assert.deepEqual(turn.images.map(image => image.model), ["new-model", "second", "new-model", "second"]);
  assert.equal(new Set(turn.images.map(image => image.taskId)).size, 4);
});
