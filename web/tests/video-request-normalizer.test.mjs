import assert from "node:assert/strict";
import test from "node:test";
import { motionDimensions, normalizeMotionTurnFields, parseMotionPlan } from "../src/lib/motion.ts";
import { motionTimeline } from "../../motion/animation.js";
import contractDocument from "../../internal/protocol/video_model_contracts.json" with { type: "json" };
import openAIFitDocument from "../../integrations/newapi/openai-fit-minimax/contract.json" with { type: "json" };

import { activeVideoModelContracts, installVideoModelContracts } from "../src/lib/video-model-contracts.ts";

import {
  composeVideoPrompt,
  normalizeStoredVideoSeconds,
  normalizeVideoRequest,
  videoGenerationTaskRequestBody,
  videoReferenceCombinationError,
  videoWorkbenchReferenceLimitError,
} from "../src/lib/video-request-normalizer.ts";

installVideoModelContracts(structuredClone(contractDocument.contracts));

const defaultMotion = {
  count: 7, fps: 30, style: "studio", transition: "cut", font: "sans-serif", music: "pulse", bpm: 120, volume: 80,
};

const motionStudies = [
  {"shape":"coil","frame":"macro","weight":4,"color":"#ff6525","note":0,"title":"","caption":""},
  {"shape":"coil","frame":"poster","weight":5,"color":"#ff7326","note":0,"title":"PHASE","caption":""},
  {"shape":"type","frame":"wide","weight":2,"color":"#ff631b","note":7,"title":"SHIFT","caption":""},
  {"shape":"tunnel","frame":"wide","weight":3,"color":"#ff631b","note":8,"title":"","caption":"","layers":[{"color":"#ffebcc","path":[[-50,0],[-7,-7],[0,-50],[7,-7],[50,0],[7,7],[0,50],[-7,7]],"from":[50,50,1,0],"to":[50,50,52,180]}]},
  {"shape":"bloom","frame":"wide","weight":5,"color":"#89baff","note":5,"title":"","caption":""},
  {"shape":"knot","frame":"macro","weight":5,"color":"#ff621c","note":7,"title":"","caption":""},
  {"shape":"knot","frame":"split","weight":6,"color":"#ff6921","note":0,"title":"PHASE","caption":"形态研究    /    01","layers":[{"color":"#ff6525","path":[[-50,0],[-7,-7],[0,-50],[7,-7],[50,0],[7,7],[0,50],[-7,7]],"from":[7.8,32,4,-90],"to":[7.8,32,6,0]}]},
];

test("motion retains illustrated shots and puts cuts on musical beats", () => {
  const options = { ...defaultMotion, scenes: motionStudies };
  assert.deepEqual(normalizeMotionTurnFields({ videoRenderer: "hyperframes", motion: options }).motion, options);
  assert.deepEqual(motionTimeline({ ...options, seconds: 15 }), [0, 2, 4.5, 5.5, 7, 9.5, 12, 15]);
  const short = motionTimeline({ ...options, seconds: 7, bpm: 63 });
  assert.ok(short.every((t, i) => !i || t > short[i-1]));
  const parseScenes = (scenes) => parseMotionPlan(JSON.stringify({
    ...defaultMotion, size: "9:16", resolution: "1080p", seconds: 6, audio: false, scenes,
  })).options.scenes;
  const vector = { ...motionStudies[3], shape: "vector" };
  assert.deepEqual(parseScenes([vector]), [vector]);
  assert.throws(() => parseScenes([{ ...vector, layers: [] }]));
  assert.throws(() => parseScenes([{ ...vector, layers: [{ ...vector.layers[0], to: [1] }] }]));
});

test("motion preview respects render limits and rejects incomplete storyboards", () => {
  assert.deepEqual(motionDimensions({ size: "16:9", resolution: "4K", options: defaultMotion }), {
    width: 3840, height: 2160, maxSeconds: 15,
  });
  const shots = [{ title: "微光", caption: "点亮", shape: "particles", color: "#abcdef", note: 0 }];
  const raw = { ...defaultMotion, size: "9:16", resolution: "1080p", seconds: 6, audio: false, volume: 0, scenes: shots };
  const plan = parseMotionPlan(JSON.stringify(raw));
  assert.deepEqual(plan, { size: "9:16", resolution: "1080p", seconds: 6, audio: false, options: { ...defaultMotion, volume: 0, count: 1, scenes: shots } });
  for (const invalid of [{ scenes: [] }, { audio: undefined }, { size: "unknown" }, { resolution: "4K", seconds: 60 }, { scenes: [{ ...shots[0], shape: "unknown" }] }]) {
    assert.throws(() => parseMotionPlan(JSON.stringify({ ...raw, ...invalid })));
  }
});

test("conversation motion settings survive normalization with supported values only", () => {
  const scenes = Array.from({ length: defaultMotion.count }, (_, index) => ({ title: `镜${index}`, caption: "二", shape: "wave", color: "#abcdef", note: 0 }));
  assert.deepEqual(normalizeMotionTurnFields({ videoRenderer: "hyperframes", motion: { ...defaultMotion, scenes } }), {
    videoRenderer: "hyperframes", motion: { ...defaultMotion, scenes },
  });
  assert.deepEqual(normalizeMotionTurnFields({ videoRenderer: "upstream", motion: defaultMotion }), {});
  const motion = { ...defaultMotion, count: 2, imprint: "STUDY", music: "foley", scenes: [
    { ...scenes[0], shape: "silk", weave: [5, -2, 45], camera: [25, -14, 1.2] },
    { ...scenes[1], shape: "fieldVortex", cues: [0, 0.3, 0.75] },
  ] };
  const restored = normalizeMotionTurnFields({ videoRenderer: "hyperframes", motion: structuredClone(motion) });
  assert.deepEqual(restored.motion, motion);
  assert.deepEqual(videoGenerationTaskRequestBody({
    renderer: "hyperframes", clientTaskId: "repeat", model: "text-model", prompt: "再做一次",
    motion: restored.motion, seconds: 5, size: "16:9", resolution: "720p", generateAudio: true,
  }).motion, motion);
});

test("a bare prompt cannot skip planning and invoke the preset renderer", () => {
  assert.throws(() => videoGenerationTaskRequestBody({
    renderer: "hyperframes", clientTaskId: "auto", model: "text-model", prompt: "手机片头，静音",
    seconds: 4, generateAudio: true, size: "16:9",
  }), /确认制作计划/);
});

test("motion uses the text model without forwarding video provider options", () => {
  assert.deepEqual(videoGenerationTaskRequestBody({
    renderer: "hyperframes", projectId: "film", clientTaskId: "local", model: "text-model", prompt: "wave",
    motion: defaultMotion, resolution: "1080p", planOnly: true,
    size: "9:16", seconds: 5, generateAudio: false, relayTokenName: "text-channel",
    referenceImageURLs: ["https://example.com/image.png"], watermark: true,
  }), {
    renderer: "hyperframes", project_id: "film", client_task_id: "local", model: "text-model", prompt: "wave",
    plan_only: true, token_name: "text-channel",
  });
});

test("Super infers text generation when an old reference mode has no materials", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(openAIFitDocument.contracts.find(({ contract }) => contract.models.includes("minimax-H3-super")).contract);
  try {
    installVideoModelContracts([contract]);
    const input = { model: "minimax-H3-super", referenceMode: "reference", clientTaskId: "super-text", prompt: "Clouds moving slowly" };
    assert.equal(videoReferenceCombinationError(input), "");
    const request = videoGenerationTaskRequestBody(input);
    assert.equal(request.generation_mode, "text-to-video");
    assert.equal(request.reference_mode, "first-frame");
    assert.equal(request.reference_image_urls, undefined);
    const imageRequest = videoGenerationTaskRequestBody({ ...input, referenceImageURLs: ["https://cdn.example.com/ref.png"] });
    assert.equal(imageRequest.generation_mode, "reference-to-video");
    assert.deepEqual(imageRequest.reference_image_urls, ["https://cdn.example.com/ref.png"]);
    const normalized = normalizeVideoRequest({ ...input, referenceImageURLs: ["https://cdn.example.com/ref.png"] });
    const canvasRequest = videoGenerationTaskRequestBody({ ...input, ...normalized });
    assert.equal(canvasRequest.generation_mode, "reference-to-video");
    assert.deepEqual(canvasRequest.reference_image_urls, ["https://cdn.example.com/ref.png"]);
    const profile = contract.model_profiles.find((item) => item.model === "minimax-H3-super");
    profile.generation.modes = profile.generation.modes.filter((mode) => mode.kind !== "text");
    installVideoModelContracts([contract]);
    assert.throws(() => videoGenerationTaskRequestBody(input), /不支持文生视频/);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("does not infer provider behavior for an unconfigured model", () => {
  assert.throws(() => normalizeVideoRequest({ model: "kling/text-to-video", size: "16:9", seconds: 7 }), /未配置启用的视频模型契约/);
  assert.throws(() => videoGenerationTaskRequestBody({ clientTaskId: "task-1", prompt: "animate", model: "kling/text-to-video" }), /未配置启用的视频模型契约/);
});

test("rejects a material mode that the matched contract does not declare", () => {
  const previous = activeVideoModelContracts();
  const textOnly = structuredClone(contractDocument.contracts[0]);
  textOnly.name = "Text only video";
  textOnly.models = ["text-only-video"];
  textOnly.generation.modes = textOnly.generation.modes.filter((mode) => mode.kind === "text");
  textOnly.generation.default_mode = textOnly.generation.modes[0].id;
  try {
    installVideoModelContracts([textOnly]);
    assert.throws(() => normalizeVideoRequest({
      model: "text-only-video",
      firstFrameURL: "https://cdn.example.com/first.png",
    }), /不支持图生视频/);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("normalizes declared video parameters without vendor-specific clamps", () => {
  const request = normalizeVideoRequest({
    model: "minimax-h3-768p",
    size: "9:16",
    seconds: 13,
    resolution: "768p",
    generateAudio: false,
    watermark: true,
  });
  assert.equal(request.model, "minimax-h3-768p");
  assert.equal(request.size, "9:16");
  assert.equal(request.seconds, 13);
  assert.equal(request.resolution, "768p");
  assert.equal(request.generateAudio, true);
  assert.equal(request.watermark, true);

  const textRequest = videoGenerationTaskRequestBody({
    clientTaskId: "task-text-video",
    prompt: "雪山日出，云海翻涌",
    model: "minimax-h3-768p",
    size: "16:9",
    seconds: 8,
    resolution: "768p",
  });
  assert.equal(textRequest.generation_mode, "text-to-video");
  assert.equal(textRequest.reference_image_urls, undefined);
  assert.equal(textRequest.reference_video_urls, undefined);
  assert.equal(textRequest.reference_audio_urls, undefined);
});

test("uses contract modes and fields in the task request", () => {
  const request = videoGenerationTaskRequestBody({
    clientTaskId: "task-2",
    prompt: "camera push",
    model: "minimax-h3-768p-enhanced",
    size: "auto",
    seconds: 8,
    resolution: "768p",
    firstFrameURL: "https://cdn.example.com/first.png",
    lastFrameURL: "https://cdn.example.com/last.png",
  });
  assert.equal(request.model, "minimax-h3-768p-enhanced");
  assert.equal(request.generation_mode, "image-to-video");
  assert.equal(request.reference_mode, "first-frame");
  assert.equal(request.first_frame_url, "https://cdn.example.com/first.png");
  assert.equal(request.last_frame_url, "https://cdn.example.com/last.png");
});

test("clears hidden rule fields before selecting the mode and building the request", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.models = ["conditional-ui-video"];
  contract.rules = [{
    when: { field: "first_frame", operator: "present" },
    ui: { hide: ["reference_image", "reference_video", "reference_audio", "duration", "resolution"] },
    message: "首帧模式隐藏普通参考资产",
  }];
  try {
    installVideoModelContracts([contract]);
    const request = videoGenerationTaskRequestBody({
      clientTaskId: "task-ui-rule",
      prompt: "animate",
      model: "conditional-ui-video",
      seconds: 8,
      resolution: "768p",
      firstFrameURL: "https://cdn.example.com/first.png",
      referenceImageURLs: ["https://cdn.example.com/reference.png"],
      referenceVideoURLs: ["https://cdn.example.com/reference.mp4"],
      referenceAudioURLs: ["https://cdn.example.com/reference.mp3"],
    });
    assert.equal(request.generation_mode, "image-to-video");
    assert.equal(request.first_frame_url, "https://cdn.example.com/first.png");
    assert.equal(request.reference_image_urls, undefined);
    assert.equal(request.reference_video_urls, undefined);
    assert.equal(request.reference_audio_urls, undefined);
    assert.equal(request.seconds, undefined);
    assert.equal(request.resolution, undefined);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("validates contract material limits and rules", () => {
  assert.equal(videoWorkbenchReferenceLimitError("minimax-h3-768p", 10, 0, 0), "当前模型参考图最多 9 张");
  assert.match(videoReferenceCombinationError({
    model: "minimax-h3-768p",
    lastFrameURL: "https://cdn.example.com/last.png",
  }), /首帧/);
  assert.equal(videoReferenceCombinationError({
    model: "minimax-h3-768p",
    referenceMode: "reference",
    referenceImageURLs: ["https://cdn.example.com/ref.png"],
  }), "");
  assert.match(videoReferenceCombinationError({
    model: "minimax-h3-768p",
    referenceImageURLs: [
      "https://cdn.example.com/first.png",
      "https://cdn.example.com/last.png",
      "https://cdn.example.com/extra.png",
    ],
  }), /不能使用参考图片/);
  assert.match(videoReferenceCombinationError({
    model: "minimax-h3-768p",
    firstFrameURL: "https://cdn.example.com/first.png",
    referenceImageURLs: ["https://cdn.example.com/extra.png"],
  }), /不能使用参考图片/);
});

test("rejects excess image-mode materials instead of silently truncating them", () => {
  assert.throws(() => normalizeVideoRequest({
    model: "minimax-h3-768p",
    referenceImageURLs: [
      "https://cdn.example.com/first.png",
      "https://cdn.example.com/last.png",
      "https://cdn.example.com/extra.png",
    ],
  }), /不能使用参考图片/);
});

test("keeps shared prompt and stored-duration normalization deterministic", () => {
  assert.equal(composeVideoPrompt("user", "system"), "system\n\nuser");
  assert.equal(normalizeStoredVideoSeconds(4000), 4000);
});


test("validates cross-field rules using all request parameters and capability defaults", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.capability.audio_control = "toggle";
  contract.request.generate_audio_field = "generate_audio";
  contract.rules = [
    { when: { field: "first_frame", operator: "present" }, require: ["generate_audio", "duration", "size", "resolution"], message: "首帧需要声音和完整参数" },
    { when: { field: "generate_audio", operator: "present" }, require_any: ["first_frame", "reference_image"], message: "声音需要图片" },
  ];
  try {
    installVideoModelContracts([contract]);
    const input = { model: contract.models[0], firstFrameURL: "https://cdn.example.com/first.png", generateAudio: true };
    assert.equal(videoReferenceCombinationError(input), "");
    assert.equal(videoReferenceCombinationError({ ...input, generateAudio: false }), "首帧需要声音和完整参数");
    assert.throws(() => videoGenerationTaskRequestBody({ ...input, generateAudio: false, clientTaskId: "invalid", prompt: "animate" }), /首帧需要声音/);
    assert.equal(videoGenerationTaskRequestBody({ ...input, clientTaskId: "valid", prompt: "animate" }).generate_audio, true);
    contract.capability.audio_control = "always";
    installVideoModelContracts([contract]);
    assert.equal(videoReferenceCombinationError({ ...input, generateAudio: undefined }), "");
    assert.equal(videoReferenceCombinationError({ model: contract.models[0], referenceMode: "reference", ordinaryReferenceImageCount: 1 }), "");
  } finally {
    installVideoModelContracts(previous);
  }
});

test("counts pending local reference images before upload", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.rules = [];
  try {
    installVideoModelContracts([contract]);
    const input = { model: contract.models[0], ordinaryReferenceImageCount: 1 };
    assert.equal(videoReferenceCombinationError(input), "");
    assert.doesNotThrow(() => normalizeVideoRequest({ ...input, referenceMode: "reference" }));
  } finally {
    installVideoModelContracts(previous);
  }
});

test("validates hidden duration using the default that the server receives", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.rules = [
    { when: { field: "first_frame", operator: "present" }, ui: { hide: ["duration"] }, message: "hide duration" },
    { when: { field: "duration", operator: "equals", value: "8" }, require: ["reference_video"], message: "eight requires video" },
  ];
  try {
    installVideoModelContracts([contract]);
    const request = videoGenerationTaskRequestBody({ model: contract.models[0], clientTaskId: "hidden-duration", prompt: "boat", seconds: 8, firstFrameURL: "https://media.example/first.png" });
    assert.equal(request.seconds, undefined);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("does not count an explicit frame alias as an ordinary image", () => {
  const input = {
    model: contractDocument.contracts[0].models[0], firstFrameURL: "https://media.example/first.png",
    referenceImageURLs: ["https://media.example/first.png"],
  };
  assert.equal(videoReferenceCombinationError(input), "");
  assert.deepEqual(normalizeVideoRequest(input).referenceImageURLs, []);
});

test("uses one visibility snapshot for validation and the submitted request", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.capability.audio_control = "toggle";
  contract.request.generate_audio_field = "generate_audio";
  contract.rules = [
    { when: { field: "duration", operator: "equals", value: "8" }, ui: { hide: ["duration"] }, message: "hide selected duration" },
    { when: { field: "duration", operator: "equals", value: "5" }, ui: { hide: ["generate_audio"] }, message: "hide audio for the default duration" },
    { when: { field: "first_frame", operator: "present" }, require: ["generate_audio"], message: "frame requires audio" },
  ];
  try {
    installVideoModelContracts([contract]);
    const input = {
      model: contract.models[0], clientTaskId: "visibility-snapshot", prompt: "animate",
      seconds: 8, generateAudio: true, firstFrameURL: "https://media.example/first.png",
    };
    assert.equal(videoReferenceCombinationError(input), "");
    const request = videoGenerationTaskRequestBody(input);
    assert.equal(request.seconds, undefined);
    assert.equal(request.generate_audio, true);
    assert.equal(request.first_frame_url, input.firstFrameURL);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("Seedance draft completion sends only the owned local sample task ID", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.name = "Seedance draft test";
  contract.capability.resolutions = ["480p", "720p", "1080p"];
  contract.models = ["seedance-2.5"];
  contract.driver = "ark-seedance";
  installVideoModelContracts([contract]);
  try {
    const body = videoGenerationTaskRequestBody({ clientTaskId: "final", model: "seedance-2.5", prompt: "do not resend", draftSourceTaskId: "local-sample", referenceImageURLs: ["https://example.test/old.jpg"] });
    assert.deepEqual(body, { client_task_id: "final", model: "seedance-2.5", draft_source_task_id: "local-sample" });
    assert.throws(() => videoGenerationTaskRequestBody({ clientTaskId: "wrong", model: "unconfigured", prompt: "test", draft: true }));
  } finally { installVideoModelContracts(previous); }
});
