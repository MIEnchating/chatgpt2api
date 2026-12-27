import { sourceFile, sourceHandler } from "./source-fixtures.mjs";
import { comparisonRetryTurn, reusedImageSettings, reusedVideoSettings } from "../src/app/image/studio-reuse.ts";
import { ReusedWorkbenchSettings } from "../src/lib/workbench-preferences.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { canDispatchImageTurn, imageConversationHasActiveTurn } from "../src/lib/image-task-state.ts";
import { imageSelectionKey, isStoredVideo, storedImageVisibilityPath } from "../src/app/image/studio-task-results.ts";
import { studioRetryRoute } from "../src/app/image/video-task-state.ts";

const source = sourceFile("../src/app/image/page.tsx");

// Execute the real callback body with controlled state and API boundaries.
const callback = sourceHandler.bind(null, "../src/app/image/page.tsx");

test("reusing the original prompt replaces the draft references without submitting a turn", () => {
  const references = [{ name: "one", source: "upload" }, { name: "two", source: "conversation" }];
  const draft = { prompt: "old", references: [] };
  const pending = { current: 0 };
  const errors = [];
  const reuse = callback("handleReusePrompt", {
    referenceUploadPendingCountRef: pending, videoFrameUploadsRef: { current: new Map() },
    videoReferenceUploadPendingCountRef: { current: 0 }, audioReferenceUploadPendingCountRef: { current: 0 },
    promptApplyRequestIdRef: { current: 0 }, textareaRef: { current: null },
    workbenchPreferencesReady:true, workbenchBaselinePendingRef:{current:false}, imageModel: "current", imageModelSettingsRef: { current: { current: {} } }, reusedImageRef: { current: null },
    restoreImageSizeSelection: () => ({mode:"auto", resolution:"auto"}), reusedImageSettings, ReusedWorkbenchSettings,
    applyImageWorkbenchSettings: value => assert.equal(value.image_count, 1),
    setComposerMode: mode => assert.equal(mode, "image"),
    setImagePrompt: value => { draft.prompt = value; }, replaceReferenceImages: value => { draft.references = value; },
    toast: { error: message => errors.push(message) },
  });
  reuse({ prompt: "original", promptContext: { preparedPrompt: "optimized" }, mode: "edit", referenceImages: references });
  assert.deepEqual(draft, { prompt: "original", references });
  pending.current = 1;
  reuse({ prompt: "busy", mode: "generate", referenceImages: [] });
  assert.deepEqual(draft, { prompt: "original", references });
  assert.equal(errors.length, 1);
  pending.current = 0;
  reuse({ prompt: "text only", mode: "generate", referenceImages: [] });
  assert.deepEqual(draft, { prompt: "text only", references: [] });
});

test("dropping a result requires a finished item of the displayed conversation and a usable media source", () => {
  const ready = { id: "done", status: "success", url: "/original.png" };
  const displayedConversation = { id: "current", turns: [{ id: "turn", images: [
    { id: "preview", status: "error", url: "/preview.png" }, { id: "pending", status: "loading" },
    { id: "video", status: "success", mediaType: "video" }, ready,
  ] }] };
  const added = [];
  const drop = callback("handleResultDrop", { displayedConversation, imageSelectionKey, isStoredVideo, handleContinueEdit: image => added.push(image) });
  for (const key of ["other:turn:done", "current:turn:preview", "current:turn:pending", "current:turn:video", "https://example.test/file.png"]) drop(key);
  assert.deepEqual(added, []);
  drop("current:turn:done");
  assert.deepEqual(added, [ready]);
});

test("video references reserve a slot during reads and skip uploads when the draft changes", async () => {
  const epoch = { current: 0 }, pending = { current: 0 }, errors = [];
  let release;
  const read = new Promise(resolve => { release = resolve; });
  const add = callback("handleVideoReferenceFileChange", {
    referenceUploadEpochRef: epoch, pageActiveRef: { current: true }, videoReferenceUploadPendingCountRef: pending,
    videoModel: "fixture", videoWorkbenchReferenceLimitError: (_, images, count) => count > 1 ? "full" : "",
    referenceImagesRef: { current: [] }, referenceUploadPendingCountRef: { current: 0 }, audioReferenceUploadPendingCountRef: { current: 0 },
    videoReferenceVideoURLs: [], videoReferenceImageURLs: [], videoReferenceAudioURLsRef: { current: [] },
    setVideoReferenceUploading: () => {}, resolveMediaURL: () => read, toast: { error: message => errors.push(message) },
    uploadVideoReference: () => assert.fail("stale video upload"), setVideoReferenceVideoURLs: () => assert.fail("stale reference"),
  });
  const image = { id: "done", status: "success", storageKey: "server:fixture" };
  const first = add(image);
  await add(image);
  assert.equal(pending.current, 1);
  assert.deepEqual(errors, ["full"]);
  epoch.current++;
  release("/fixture.mp4");
  await first;
  assert.deepEqual(errors, ["full"]);
});

test("early Agent images keep the queue active and ignore duplicates and late deliveries", () => {
  const pending = { id: "slot", taskId: "queue-task", status: "loading" };
  const ready = { id: "second-0", taskId: "second", status: "success", url: "/images/result.png" };
  let conversation = { id: "c", turns: [{ id: "turn", studioAgent: { runId: "run" }, status: "queued", images: [pending] }] };
  const deliver = callback("handleAgentImageReady", {
    updateConversation: async (_, update) => { conversation = update(conversation); },
  });
  deliver("c", "turn", "previous-run", ready);
  assert.deepEqual(conversation.turns[0].images, [pending]);
  deliver("c", "turn", "run", ready);
  deliver("c", "turn", "run", ready);
  assert.deepEqual(conversation.turns[0].images, [pending, ready]);
  assert.equal(canDispatchImageTurn({
    conversation, turnId: "turn", taskIds: ["queue-task"], pageActive: true, sessionCurrent: true,
    conversationDeleted: false, turnCancelled: false,
  }), true);
  conversation.turns[0].status = "cancelled";
  deliver("c", "turn", "run", { ...ready, id: "first-0", taskId: "first" });
  assert.deepEqual(conversation.turns[0].images, [pending, ready]);
});

test("finishing an Agent run during publication keeps the change on the right image", async () => {
  const first = { id: "first-0", status: "success", url: "/images/first.png", visibility: "private" };
  const second = { id: "second-0", status: "success", url: "/images/second.png", visibility: "private" };
  let conversation = { id: "c", turns: [{ id: "turn", images: [{ id: "pending", status: "loading" }, second] }] };
  const publish = callback("handleImageVisibilityChange", {
    conversationsRef: { current: [conversation] }, storedImageVisibilityPath,
    publishImageTarget: { conversationId: "c", turnId: "turn", imageId: second.id },
    visibilityMutatingImageKey: "", setVisibilityMutatingImageKey() {},
    updateManagedImageVisibility: async path => {
      assert.equal(path, "second.png");
      conversation = { id: "c", turns: [{ id: "turn", images: [second, first] }] };
      return { item: { path, visibility: "public" } };
    },
    updateConversation: async (_, update) => { conversation = update(conversation); },
    toast: { success() {}, error: assert.fail },
  });
  await publish("c", "turn", second.id, "public");
  assert.deepEqual(conversation.turns[0].images, [{ ...second, path: "second.png", visibility: "public" }, first]);
});

function turnContext() {
  const turn = { id: "turn", model: "old-model", mode: "generate", prompt: "draw", count: 1, referenceImages: [], images: [{ id: "slot", taskId: "old-task", storageKey: "old-output", status: "error" }] };
  const conversation = { id: "conversation", turns: [turn] };
  const messages = [];
  let saved;
  return {
    get saved() { return saved; }, messages,
    context: {
      conversationsRef: { current: [conversation] }, queueingTurnIdsRef: { current: new Set() },
      retryingImageIdsRef: { current: new Set() }, pageActiveRef: { current: true },
      isTurnInProgress: () => false, isConfiguredCreationModel: () => true, studioRetryRoute,
      imageConversationHasActiveTurn, isImageConversationHistorySummaryOnly: item => item?.historySummaryOnly === true,
      requireRelayToken: () => true, relayTokenNameForKind: (_kind, model) => `key-for-${model}`,
      imageModel: "new-model", videoModel: "video-model", imageTurnReferenceValidationError: () => "",
      imageTurnProgressKey: (a, b) => `${a}:${b}`, createId: () => "new-id", imageTaskBatchId: (id, i) => `${id}-${i}`,
      deriveTurnStatus: () => ({ status: "queued" }),
      updateConversation: async (_id, update) => { saved = update(conversation); return saved; },
      runConversationQueue: () => {}, formatCreationTaskError: String,
      toast: { error: value => messages.push(value), success: () => {}, message: () => {} },
    },
  };
}

for (const useSmartContext of [undefined, false, true]) {
test(`editing a turn routes its model and supports switching off smart context (${useSmartContext})`, async () => {
  const fixture = turnContext();
  if (useSmartContext !== undefined) fixture.context.conversationsRef.current[0].turns[0].promptContext = {
    model: "vision-text", tokenName: "text-key", taskId: "previous-text-task", preparedPrompt: "old optimized prompt",
  };
  const selection = { mode: "auto" };
  const handler = callback("handleSaveEditingTurn", {
    ...fixture.context,
    editingTurnDraft: { conversationId: "conversation", turnId: "turn", prompt: "new prompt", model: "new-model", mode: "generate", referenceImages: [], count: "1", useSmartContext },
    editReferenceUploadPendingCountRef: { current: 0 }, editFileInputRef: { current: null },
    getComposerConversationMode: () => "generate", usesReferenceImages: () => false,
    imageWorkbenchAcceptsReferenceImages: () => true, imageConversationReferenceLimitMessage: () => "", imageWorkbenchReferenceImageLimit: () => 10,
    normalizeRequestedImageCount: Number, buildEffectiveImageSizeRequest: () => ({ selection, size: "" }),
    isInvalidCustomRatioSelection: () => false, customImageSizeChanged: () => false,
    applyNormalizedCustomImageSize: value => value, serializeImageSizeSelection: value => value,
    imageOutputFormatForModel: () => undefined, imageQualityForRequest: () => "auto", supportsStructuredImageParameters: () => false,
    buildConversationTitle: value => value, setEditingTurnDraft: () => {}, imageSnapToMultiple16: true,
  });
  await handler(true);
  assert.deepEqual(fixture.messages, []);
  assert.equal(fixture.saved.turns[0].model, "new-model");
  assert.equal(fixture.saved.turns[0].tokenName, "key-for-new-model");
  const context = fixture.saved.turns[0].promptContext;
  if (useSmartContext) {
    assert.equal(context.model, "vision-text");
    assert.notEqual(context.taskId, "previous-text-task");
    assert.equal(context.preparedPrompt, undefined);
  } else assert.equal(context, undefined);
});
}

test("retrying one failed slot removes its previous output storage key", async () => {
  const fixture = turnContext();
  await callback("handleRetryImage", fixture.context)("conversation", "turn", 0);
  assert.deepEqual(fixture.messages, []);
  const slot = fixture.saved.turns[0].images[0];
  assert.notEqual(slot.taskId, "old-task");
  assert.equal(slot.storageKey, undefined);
});

for (const name of ["handleVideoFrameFileChange", "handleVideoReferenceFileChange"]) {
  test(`${name} ignores upload completion after the draft is replaced`, async () => {
    let release;
    const upload = new Promise(resolve => { release = resolve; });
    const outputs = [];
    const epoch = { current: 0 };
    const context = {
      referenceUploadEpochRef: epoch, pageActiveRef: { current: true },
      videoFrameUploadsRef: { current: new Map() }, videoReferenceUploadPendingCountRef: { current: 0 },
      videoModel: "fixture", videoWorkbenchReferenceLimitError: () => "", referenceImagesRef: { current: [] },
      referenceUploadPendingCountRef: { current: 0 }, audioReferenceUploadPendingCountRef: { current: 0 },
      videoReferenceVideoURLs: [], videoReferenceImageURLs: [], videoReferenceAudioURLsRef: { current: [] },
      session: { key: "session-a" }, getCachedAuthSession: () => ({ key: "session-a" }),
      setVideoFrameUploading: () => {}, setVideoReferenceUploading: () => {},
      uploadVideoImageReference: () => upload, uploadVideoReference: () => upload,
      setVideoFirstFrameURL: value => outputs.push(value), setVideoLastFrameURL: value => outputs.push(value),
      setVideoReferenceVideoURLs: update => outputs.push(update([])),
      toast: { error: () => {}, success: () => {} },
    };
    const handler = callback(name, context);
    const pending = name === "handleVideoFrameFileChange"
      ? handler("first", { type: "image/png", name: "frame.png", size: 10 })
      : handler({ type: "video/mp4", name: "ref.mp4", size: 10 });
    epoch.current++;
    release({ url: "https://example.test/old-draft" });
    await pending;
    assert.deepEqual(outputs, []);
  });
}

for (const stage of ["inspection", "upload"]) {
  test(`audio reference ignores a replaced draft during ${stage}`, async () => {
    let release;
    const deferred = new Promise(resolve => { release = resolve; });
    const epoch = { current: 0 };
    const outputs = [];
    let uploadCount = 0;
    const metadata = { durationMs: 1000 };
    const handler = callback("handleAudioReferenceFileChange", {
      referenceUploadEpochRef: epoch, pageActiveRef: { current: true },
      audioReferenceUploadPendingCountRef: { current: 0 },
      inspectAudioReferenceFile: () => stage === "inspection" ? deferred : Promise.resolve(metadata),
      videoReferenceAudioURLs: [], audioReferenceMetadataRef: { current: new Map() },
      videoReferenceAudioURLsRef: { current: [] },
      pendingAudioReferenceDurationMsRef: { current: 0 }, audioReferenceMetadataError: () => "",
      setAudioReferenceUploading: () => {},
      uploadAudioReference: () => { uploadCount++; return deferred; },
      setVideoReferenceAudioURLs: update => outputs.push(update([])),
      toast: { error: () => {}, success: () => {} },
    });
    const pending = handler({ type: "audio/mpeg", name: "ref.mp3", size: 10 });
    await Promise.resolve();
    epoch.current++;
    release(stage === "inspection" ? metadata : { url: "https://example.test/old-audio" });
    await pending;
    assert.deepEqual(outputs, []);
    assert.equal(uploadCount, stage === "inspection" ? 0 : 1);
  });
}

test("IME confirmation does not submit a generation request", () => {
  const composer = sourceFile("../src/app/image/components/image-composer.tsx");
  let expression;
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(composer) === "InputGroupTextarea") {
      const attribute = node.attributes.properties.find(prop => prop.name?.getText(composer) === "onKeyDown");
      expression = attribute.initializer.expression.getText(composer);
    }
    ts.forEachChild(node, visit);
  }
  visit(composer);
  let submitted = 0;
  let prevented = 0;
  const compiled = ts.transpile(`const handler = ${expression};`, { target: ts.ScriptTarget.ES2022 });
  const handler = new Function("activeModelAvailable", "submitDisabled", "onSubmit", `${compiled}\nreturn handler;`)(true, false, () => submitted++);
  const event = { key: "Enter", shiftKey: false, nativeEvent: { isComposing: true }, preventDefault: () => prevented++ };
  handler(event);
  assert.equal(submitted, 0);
  assert.equal(prevented, 0);
  handler({ ...event, nativeEvent: { isComposing: false, keyCode: 229 } });
  assert.equal(submitted, 0);
  assert.equal(prevented, 0);
  handler({ ...event, nativeEvent: { isComposing: false } });
  assert.equal(submitted, 1);
  assert.equal(prevented, 1);
  const blocked = new Function("activeModelAvailable", "submitDisabled", "onSubmit", `${compiled}\nreturn handler;`)(true, true, () => submitted++);
  blocked({ ...event, nativeEvent: { isComposing: false } });
  assert.equal(submitted, 1);
});

test(`handleRetryImage refuses to queue an old result while another turn is generating`, async () => {
  const fixture = turnContext();
  fixture.context.conversationsRef.current[0].turns.push({ id: "other", status: "generating", images: [{ status: "loading" }] });
  await callback("handleRetryImage", fixture.context)("conversation", "turn", 0);
  assert.match(fixture.messages[0], /当前会话正在生成/);
  assert.equal(fixture.saved, undefined);
});

test("top media tabs change the composer in place and retain reference upload guards", () => {
  let tabs;
  function visit(node) {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(source) === "Tabs") tabs = node;
    ts.forEachChild(node, visit);
  }
  visit(source);
  const value = tabs.attributes.properties.find(prop => prop.name?.getText(source) === "value");
  assert.equal(value.initializer.expression.getText(source), "composerMode");
  const change = tabs.attributes.properties.find(prop => prop.name?.getText(source) === "onValueChange");
  const compiled = ts.transpile(`const change = ${change.initializer.expression.getText(source)};`, { target: ts.ScriptTarget.ES2022 });
  for (const scenario of [
    { mode: "image", pending: 0, references: [], accepts: true, blocked: false },
    { mode: "video", pending: 0, references: [], accepts: true, blocked: false },
    { mode: "video", pending: 1, references: [], accepts: true, blocked: true },
    { mode: "image", pending: 0, references: [{}], accepts: false, blocked: true },
  ]) {
    const changes = [], errors = [];
    const handler = callback("handleComposerModeChange", {
      referenceUploadPendingCountRef: { current: scenario.pending }, referenceImagesRef: { current: scenario.references },
      imageModel: "image-model", imageWorkbenchAcceptsReferenceImages: () => scenario.accepts,
      setComposerMode: mode => changes.push(mode), toast: { error: message => errors.push(message) },
    });
    const onChange = new Function("handleComposerModeChange", `${compiled}\nreturn change;`)(handler);
    onChange(scenario.mode);
    assert.deepEqual(changes, scenario.blocked ? [] : [scenario.mode]);
    assert.equal(errors.length, scenario.blocked ? 1 : 0);
    onChange("unknown");
    assert.equal(changes.length, scenario.blocked ? 0 : 1);
  }
});

function syncConversationComposerMode(context) {
  let expression;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "useLayoutEffect"
      && node.arguments[0]?.getText(source).includes("setWorkbenchOwner(selectedConversationId)")) {
      expression = node.arguments[0].getText(source);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(expression, "Missing conversation composer mode restoration");
  const compiled = ts.transpile(`const sync = ${expression};`, { target: ts.ScriptTarget.ES2022 });
  const scope = {
    ...context, workbenchOwner: context.owner, setWorkbenchOwner: id => { context.owner = id; },
    selectedConversation: context.selectedConversationId ? { turns: [], composerMode: context.selectedConversationComposerMode } : null,
    conversationComposerMode: item => item.composerMode,
    imageGenerationPreferences: { workbench: { composer_mode: "image" } },
    imageCreationModelOptions: [], videoModelOptions: [], defaultImageModel: "", resolveConfiguredModel() {}, resolveConfiguredVideoModel() {},
    reusedImageRef: {}, reusedVideoRef: {}, imageModelSettingsRef: {}, videoModelSettingsRef: {}, workbenchBaselinePendingRef: {},
    setImageModel() {}, setAdditionalModels() {}, setVideoModel() {}, imageWorkbenchSettings() {}, videoWorkbenchSettings() {}, applyImageWorkbenchSettings() {},
    applyVideoWorkbenchSettings() {}, setVideoDraft() {}, setSmartContextEnabled() {}, setSelectedContextModel() {}, setReasoning() {}, setModelChanges() {},
  };
  new Function(...Object.keys(scope), `${compiled}\nsync();`)(...Object.values(scope));
}

test("queued conversation saves cannot revert the latest media tab selection", () => {
  let mode = "image";
  const context = {
    owner: null,
    workbenchPreferencesReady: true,
    selectedConversationId: "conversation-a",
    selectedConversationNeedsDetail: false,
    selectedConversationComposerMode: "image",
    setComposerMode: value => { mode = value; },
  };
  syncConversationComposerMode(context);
  mode = "video";
  // Earlier clicks finish saving after the user has already chosen video.
  for (const savedMode of ["image", "video", "image", "video"]) {
    context.selectedConversationComposerMode = savedMode;
    syncConversationComposerMode(context);
    assert.equal(mode, "video");
  }
  context.selectedConversationId = "conversation-b";
  context.selectedConversationComposerMode = "image";
  syncConversationComposerMode(context);
  assert.equal(mode, "image");
  context.selectedConversationId = null;
  syncConversationComposerMode(context);
  mode = "video";
  context.selectedConversationId = "conversation-b";
  syncConversationComposerMode(context);
  assert.equal(mode, "image");
});

test("conversation media mode restores after preferences and detail are ready", () => {
  let mode = "image";
  const context = {
    owner: null,
    workbenchPreferencesReady: false,
    selectedConversationId: "conversation-a",
    selectedConversationNeedsDetail: true,
    selectedConversationComposerMode: "video",
    setComposerMode: value => { mode = value; },
  };
  syncConversationComposerMode(context);
  assert.equal(mode, "image");
  context.workbenchPreferencesReady = true;
  syncConversationComposerMode(context);
  assert.equal(mode, "image");
  context.selectedConversationNeedsDetail = false;
  syncConversationComposerMode(context);
  assert.equal(mode, "video");
});

test("reuse carries only supported output controls to the selected image model and isolates its preferences", () => {
  const size = {mode:"ratio", aspectRatio:"16:9", resolution:"2k"};
  const turn = {model:"previous", referenceImages:[], count:3, quality:"high", outputFormat:"webp", outputCompression:0};
  const saved = {image_count:1, image_quality:"low", image_resolution:"auto", image_aspect_ratio:"1:1"};
  const draft = reusedImageSettings(turn, "gpt-image-2", size, saved);
  assert.deepEqual([draft.image_count,draft.image_quality,draft.image_resolution,draft.image_aspect_ratio,draft.image_output_format,draft.image_output_compression], [3,"high","2k","16:9","webp","0"]);
  const temporary = new ReusedWorkbenchSettings("gpt-image-2");
  assert.equal(temporary.preferences(draft, saved).image_count, 1);
  const edited = temporary.preferences({...draft,image_count:2}, saved);
  assert.deepEqual([edited.image_count,edited.image_quality,edited.image_resolution],[2,"low","auto"]);
  const other = reusedImageSettings({...turn,outputFormat:"gif"}, "gpt-image-2", size, saved);
  assert.equal(other.image_output_format,"png");
  assert.throws(()=>reusedImageSettings({...turn,referenceImages:Array(99).fill({})},"gpt-image-2",size,saved),/参考图/);
});

test("reuse validates video settings against the selected contract", async () => {
  const {activeVideoModelContracts, installVideoModelContracts} = await import("../src/lib/video-model-contracts.ts");
  const previous = activeVideoModelContracts();
  const contract = JSON.parse(readFileSync(new URL("../../internal/protocol/video_model_contracts.json",import.meta.url))).contracts[0];
  contract.models = ["target"];
  contract.model_profiles = [];
  contract.capability.audio_control = "toggle";
  contract.capability.parameters = [{name:"seed",type:"integer",minimum:0}];
  installVideoModelContracts([contract]);
  try {
    const turn = {referenceImages:[],size:"9:16",count:2,videoSeconds:8,videoResolution:"768p",videoGenerateAudio:true,videoWatermark:true,videoParameters:{seed:0,unknown:true}};
    assert.deepEqual(reusedVideoSettings(turn,"target"),{video_size:"9:16",video_task_count:2,video_seconds:"8",video_resolution:"768p",video_generate_audio:true,video_watermark:true,video_parameters:{seed:0}});
    const other = reusedVideoSettings({...turn,videoSeconds:90,videoResolution:"8k",videoParameters:{seed:-1}},"target");
    assert.deepEqual([other.video_seconds,other.video_resolution,other.video_parameters],["5","768p",{}]);
  } finally { installVideoModelContracts(previous); }
});

test("generation reports never copy raw errors, prompts, credentials, request options, or signed URLs", async () => {
  const { generationErrorReport } = await import("../src/components/generation/generation-error-report.ts");
  const error = "HTTP 429 sk-secret https://example.invalid/download?sig=secret channel=internal request=private";
  const time = "2026-01-01T01:01:01.000Z";
  const report = generationErrorReport({turn:{createdAt:time,model:"image-2",prompt:"private",size:"16:9",count:2,sizeSelection:{resolution:"2k"},tokenName:"secret"},image:{error,taskId:"job-1"}});
  assert.equal(report, "任务 ID job-1\n时间 " + time + "\n模型 image-2\n尺寸 16:9\n分辨率 2k\n数量 2\n错误摘要 请求频率受限");
  const video = generationErrorReport({node:{type:"video",task_id:"job-2",generation_video_seconds:5,generation_video_model:"video",generation_video_resolution:"720p",generation_video_parameters:{token:"secret"},generation_error:"timeout secret"}});
  assert.equal(video,"任务 ID job-2\n模型 video\n分辨率 720p\n时长 5 秒\n错误摘要 任务超时");
  assert.equal(generationErrorReport({agentID:"https://example.invalid?secret",model:"sk-secret",error:"data:image/png;base64,secret"}), "错误摘要 执行失败，未识别到具体原因");
});

test("retrying one comparison preserves the original and resolves the Agent's selected references", () => {
  const original = { id: "source", referenceImages: [], images: [{ id: "prior", status: "success", url: "/images/prior.png" }] };
  const target = { model: "second", outputFormat: "jpeg", outputCompression: 0, stream: false, size: "9:16" };
  const slot = { id: "two", referenceIds: ["source-result-1"], generationPrompt: "actual prompt", model: target.model, status: "error" };
  const turn = { id: "batch", model: "first", prompt: "requested", count: 2, imageTargets: [{ model: "first" }, target], images: [{ id: "one" }, slot], referenceImages: [] };
  const next = comparisonRetryTurn({ turns: [original, turn] }, turn, slot, target, "next", "second-key");
  assert.equal(next.count, 1);
  assert.equal(next.model, "second");
  assert.equal(next.tokenName, "second-key");
  assert.equal(next.outputCompression, 0);
  assert.equal(next.stream, false);
  assert.equal(next.prompt, "actual prompt");
  assert.equal(next.referenceImages[0].dataUrl, "/images/prior.png");
  assert.equal(turn.images.length, 2);
  assert.throws(() => comparisonRetryTurn({ turns: [turn] }, turn, slot, target, "next", "key"), /参考图/);
});
