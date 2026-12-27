import assert from "node:assert/strict";
import test from "node:test";
import { canvasVideoModelPatch, canvasVideoParameters, defaultCanvasVideoParameters } from "../src/app/canvas/canvas-video-parameters.ts";
import { filterModelsByCapability } from "../src/lib/model-capabilities.ts";
import contractDocument from "../../internal/protocol/video_model_contracts.json" with { type: "json" };

import {
  activeVideoModelContracts,
  applyVideoContractForcedValues,
  installVideoModelContracts,
  videoContractMaterialError,
  videoContractUIState,
  videoModelContract,
  videoContractRuleError,
} from "../src/lib/video-model-contracts.ts";
import {
  videoDefaultResolution,
  videoDefaultSeconds,
  videoDefaultReferenceMode,
  videoResolutionOptions,
  videoSecondsOptions,
  videoSizeOptions,
} from "../src/lib/video-model-capabilities.ts";

test("defaults reference-only video contracts to multimodal reference mode", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.models = ["reference-only-video"];
  contract.generation.modes = contract.generation.modes.filter((mode) => mode.kind !== "image");
  contract.generation.modes.push({
    id: "reference-to-video",
    label: "参考资产生视频",
    kind: "reference",
    request_value: "reference-to-video",
    materials: { first_frame: { min: 0, max: 0 }, last_frame: { min: 0, max: 0 }, image: { min: 0, max: 3 }, video: { min: 0, max: 0 }, audio: { min: 0, max: 0 }, total: { min: 1, max: 3 } },
  });
  try {
    installVideoModelContracts([contract]);
    assert.equal(videoDefaultReferenceMode("reference-only-video"), "reference");
  } finally {
    installVideoModelContracts(previous);
  }
});

test("installs and clears runtime video model contracts", () => {
  const previous = activeVideoModelContracts();
  const custom = structuredClone(contractDocument.contracts[0]);
  custom.name = "Custom video v1";
  custom.models = ["custom/video-v1"];
  custom.capability.sizes = ["4:3", "3:4"];
  custom.capability.seconds = [6, 12];
  custom.capability.resolutions = ["1080p"];
  custom.capability.default_size = "4:3";
  custom.capability.default_seconds = 6;
  custom.capability.default_resolution = "1080p";

  installVideoModelContracts([custom]);
  try {
    assert.equal(videoModelContract("CUSTOM/video-v1")?.name, custom.name);
    assert.deepEqual(videoSizeOptions("custom/video-v1"), ["4:3", "3:4"]);
    assert.deepEqual(videoSecondsOptions("custom/video-v1"), [6, 12]);
    assert.deepEqual(videoResolutionOptions("custom/video-v1"), ["1080p"]);
    assert.equal(videoDefaultSeconds("custom/video-v1"), 6);
    assert.equal(videoDefaultResolution("custom/video-v1"), "1080p");
  } finally {
    installVideoModelContracts(previous);
  }
  assert.equal(videoModelContract("custom/video-v1"), undefined);
});

test("an explicit empty contract list does not restore defaults", () => {
  const previous = activeVideoModelContracts();
  try {
    installVideoModelContracts(structuredClone(contractDocument.contracts));
    assert.ok(videoModelContract("minimax-h3-768p"));
    installVideoModelContracts([]);
    assert.equal(videoModelContract("minimax-h3-768p"), undefined);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("failed installs preserve the previous registry atomically", () => {
  const previous = activeVideoModelContracts();
  const installed = structuredClone(contractDocument.contracts[0]);
  installed.name = "Atomic registry";
  installed.models = ["atomic-video"];
  const duplicate = structuredClone(installed);
  duplicate.name = "Duplicate registry";

  try {
    installVideoModelContracts([installed]);
    assert.throws(() => installVideoModelContracts([installed, duplicate]), /Duplicate video model contract/);
    assert.deepEqual(activeVideoModelContracts().map((contract) => contract.name), [installed.name]);
    assert.equal(videoModelContract("atomic-video")?.name, installed.name);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("contract lookups do not expose mutable registry state", () => {
  const previous = activeVideoModelContracts();
  const installed = structuredClone(contractDocument.contracts[0]);
  installed.name = "Owned registry";
  installed.models = ["owned-video"];

  try {
    installVideoModelContracts([installed]);
    const exposed = videoModelContract("owned-video");
    exposed.name = "Mutated caller copy";
    exposed.models[0] = "mutated-video";
    exposed.capability.sizes.push("caller-only-size");

    const retained = videoModelContract("owned-video");
    assert.equal(retained?.name, installed.name);
    assert.deepEqual(retained?.models, installed.models);
    assert.equal(retained?.capability.sizes.includes("caller-only-size"), false);
    assert.equal(videoModelContract("mutated-video"), undefined);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("matches exact and increasingly specific wildcard model rules deterministically", () => {
  const previous = activeVideoModelContracts();
  const base = structuredClone(contractDocument.contracts[0]);
  const broad = structuredClone(base);
  broad.name = "MiniMax family";
  broad.models = ["minimax-*"];
  broad.priority = 900;
  const specific = structuredClone(base);
  specific.name = "MiniMax H3 family";
  specific.models = ["minimax-h3-*"];
  specific.priority = -900;
  const exact = structuredClone(base);
  exact.name = "MiniMax H3 768p";
  exact.models = ["minimax-h3-768p"];
  try {
    installVideoModelContracts([broad, specific, exact]);
    assert.equal(videoModelContract("minimax-video-01")?.name, broad.name);
    assert.equal(videoModelContract("minimax-h3-custom")?.name, specific.name);
    assert.equal(videoModelContract("MINIMAX-H3-768P")?.name, exact.name);
    assert.equal(videoModelContract("unconfigured-video"), undefined);
  } finally {
    installVideoModelContracts(previous);
  }
});

test("validates declared generation modes and conditional rules", () => {
  const contract = structuredClone(contractDocument.contracts[0]);
  assert.equal(videoContractMaterialError(contract, "text", { first_frame: 0, last_frame: 0, image: 0, video: 0, audio: 0 }), "");
  assert.equal(videoContractMaterialError(contract, "image", { first_frame: 0, last_frame: 1, image: 0, video: 0, audio: 0 }), "图生视频至少需要 1 个首帧");
  assert.equal(videoContractMaterialError(contract, "reference", { first_frame: 0, last_frame: 0, image: 9, video: 3, audio: 1 }), "参考资产生视频资产合计最多支持 12 个");
  assert.equal(videoContractRuleError(contract, { last_frame: "tail.png" }), "添加尾帧前必须先添加首帧");
  assert.equal(videoContractRuleError(contract, { first_frame: "first.png", last_frame: "tail.png" }), "");
  assert.equal(videoContractRuleError(contract, { first_frame: "first.png", reference_image: ["reference.png"] }), "首尾帧与普通参考图片、视频和音频不能同时使用");
  assert.equal(videoContractRuleError(contract, { first_frame: "first.png", reference_video: ["reference.mp4"] }), "首尾帧与普通参考图片、视频和音频不能同时使用");
  assert.equal(videoContractRuleError(contract, { first_frame: "first.png", reference_audio: ["reference.mp3"] }), "首尾帧与普通参考图片、视频和音频不能同时使用");
  assert.equal(videoContractRuleError(contract, { reference_image: ["reference.png"], reference_video: ["reference.mp4"] }), "");

  contract.rules = [{
    when: { field: "generate_audio", operator: "equals", value: "true" },
    require_any: ["reference_image", "reference_video"],
    forbid: ["reference_audio"],
    limits: { reference_image: 1 },
    force_values: { duration: "8", watermark: "true" },
    ui: { show: ["watermark"], hide: ["reference_audio"], disable: ["duration"] },
    message: "音频模式资产关系无效",
  }];
  assert.equal(videoContractRuleError(contract, { generate_audio: true }), "音频模式资产关系无效");
  assert.equal(videoContractRuleError(contract, { generate_audio: true, reference_video: ["one.mp4"] }), "");
  assert.equal(videoContractRuleError(contract, { generate_audio: true, reference_image: ["one.png", "two.png"] }), "音频模式资产关系无效");
  assert.equal(videoContractRuleError(contract, { generate_audio: true, reference_video: ["one.mp4"], reference_audio: ["one.mp3"] }), "音频模式资产关系无效");
  assert.deepEqual(applyVideoContractForcedValues(contract, { generate_audio: true, reference_image: ["one.png"] }), {
    generate_audio: true,
    reference_image: ["one.png"],
    duration: 8,
    watermark: true,
  });
  const matchedUI = videoContractUIState(contract, { generate_audio: true });
  assert.equal(matchedUI.hidden.has("reference_audio"), true);
  assert.equal(matchedUI.disabled.has("duration"), true);
  assert.equal(matchedUI.hidden.has("watermark"), false);
  const unmatchedUI = videoContractUIState(contract, { generate_audio: false });
  assert.equal(unmatchedUI.hidden.size, 0);
  assert.equal(unmatchedUI.disabled.size, 0);
});

test("parses forced values with the same typed rules as the backend", () => {
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.rules = [{
    when: { field: "duration", operator: "present" },
    force_values: {
      duration: " 08 ",
      generate_audio: " TRUE ",
      watermark: " False ",
      resolution: " 1080p ",
    },
    message: "apply typed values",
  }];
  assert.deepEqual(applyVideoContractForcedValues(contract, { duration: 4 }), {
    duration: 8,
    generate_audio: true,
    watermark: false,
    resolution: "1080p",
  });

  contract.rules[0].force_values = { duration: "8.5", generate_audio: "1", watermark: "f" };
  assert.deepEqual(applyVideoContractForcedValues(contract, { duration: 4, generate_audio: false, watermark: true }), {
    duration: 4,
    generate_audio: true,
    watermark: false,
  });

  contract.rules[0].force_values = { duration: "9007199254740993", generate_audio: "yes", watermark: "off" };
  assert.deepEqual(applyVideoContractForcedValues(contract, { duration: 4, generate_audio: false, watermark: true }), {
    duration: 4,
    generate_audio: false,
    watermark: true,
  });
});

test("uses normalized forced values when evaluating chained UI rules", () => {
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.rules = [
    {
      when: { field: "duration", operator: "equals", value: "4" },
      force_values: { generate_audio: " TRUE " },
      message: "force audio",
    },
    {
      when: { field: "generate_audio", operator: "equals", value: "true" },
      ui: { hide: ["watermark"] },
      message: "hide watermark",
    },
  ];
  assert.equal(videoContractUIState(contract, { duration: 4 }).hidden.has("watermark"), true);

  contract.rules[0].force_values = { generate_audio: "yes" };
  assert.equal(videoContractUIState(contract, { duration: 4 }).hidden.has("watermark"), false);
});

test("enforces per-material and total minimums in backend order", () => {
  const contract = structuredClone(contractDocument.contracts[0]);
  const referenceMode = contract.generation.modes.find((mode) => mode.kind === "reference");
  referenceMode.materials.image.min = 1;
  referenceMode.materials.video.min = 1;
  referenceMode.materials.total.min = 3;

  assert.equal(
    videoContractMaterialError(contract, "reference", { first_frame: 0, last_frame: 0, image: 1, video: 0, audio: 0 }),
    "参考资产生视频至少需要 1 个参考视频",
  );
  assert.equal(
    videoContractMaterialError(contract, "reference", { first_frame: 0, last_frame: 0, image: 1, video: 1, audio: 0 }),
    "参考资产生视频至少需要 3 个资产",
  );
  assert.equal(
    videoContractMaterialError(contract, "reference", { first_frame: 0, last_frame: 0, image: 2, video: 1, audio: 0 }),
    "",
  );
});


test("material equality conditions compare counts for URLs and arrays", () => {
  const contract = structuredClone(contractDocument.contracts[0]);
  for (const field of ["first_frame", "last_frame", "reference_image", "reference_video", "reference_audio"]) {
    contract.rules = [{ when: { field, operator: "equals", value: "1" }, force_values: { duration: "8" }, message: "one material fixes duration" }];
    for (const value of [1, "https://example.com/media", ["https://example.com/media"]]) {
      assert.equal(applyVideoContractForcedValues(contract, { [field]: value, duration: 5 }).duration, 8);
    }
  }
});

test("validates rules against mandatory capability values after forced values", () => {
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.capability.audio_control = "always";
  contract.capability.watermark = false;
  contract.rules = [
    { when: { field: "duration", operator: "present" }, force_values: { generate_audio: "false", watermark: "true" }, message: "force values" },
    { when: { field: "generate_audio", operator: "equals", value: "false" }, require: ["reference_video"], message: "needs video" },
    { when: { field: "watermark", operator: "equals", value: "true" }, require: ["reference_image"], message: "needs image" },
  ];
  assert.equal(videoContractRuleError(contract, { duration: 5 }), "");
});

test("forced values cannot fabricate material presence", () => {
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.rules = [{ when: { field: "duration", operator: "present" }, force_values: { reference_video: "1" }, require: ["reference_video"], message: "video input is required" }];
  assert.equal(videoContractRuleError(contract, { duration: 5, reference_video: 0 }), "video input is required");
});

test("canvas video settings read one current contract and model filtering needs no copies", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.models = ["custom-profile", "profile-*"];
  const clone = globalThis.structuredClone;
  let copies = 0;
  try {
    installVideoModelContracts([contract]);
    globalThis.structuredClone = (value, options) => {
      copies++;
      return clone(value, options);
    };
    const models = ["custom-profile", "profile-other", "unrelated"];
    assert.deepEqual(filterModelsByCapability(models, "video"), models.slice(0, 2));
    assert.equal(copies, 0);
    const params = canvasVideoParameters({ generation_video_model: models[0] });
    assert.equal(params.generation_video_size, contract.capability.default_size);
    assert.equal(copies, 1);
    assert.equal(canvasVideoModelPatch(models[1]).generation_video_size, contract.capability.default_size);
    assert.equal(copies, 2);
  } finally {
    globalThis.structuredClone = clone;
    installVideoModelContracts(previous);
  }
});

test("canvas video nodes inherit the selected model settings without leaking other models' controls", () => {
  const previous = activeVideoModelContracts();
  const contract = structuredClone(contractDocument.contracts[0]);
  contract.models = ["selected", "different"];
  contract.capability.audio_control = "toggle";
  try {
    installVideoModelContracts([contract]);
    const preferences = {
      workbench: { video_model: "other", video_generate_audio: true, video_parameters: { seed: 42 } },
      video_model_settings: { selected: { video_size: contract.capability.sizes.at(-1), video_resolution: contract.capability.resolutions.at(-1),
        video_generate_audio: false, video_watermark: true, video_parameters: { seed: 0, fixed: false } } },
    };
    const defaults = defaultCanvasVideoParameters("selected", preferences);
    assert.equal(defaults.generation_video_size, contract.capability.sizes.at(-1));
    assert.equal(defaults.generation_video_resolution, contract.capability.resolutions.at(-1));
    assert.equal(defaults.generation_video_audio, false);
    assert.equal(defaults.generation_video_watermark, true);
    assert.deepEqual(defaults.generation_video_parameters, { seed: 0, fixed: false });
    assert.equal(defaultCanvasVideoParameters("different", preferences).generation_video_parameters, undefined);
  } finally {
    installVideoModelContracts(previous);
  }
});
