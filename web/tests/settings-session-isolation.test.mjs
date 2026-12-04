import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

import { createSettingsStore } from "../src/app/settings/store.ts";

const settingsPageSource = await readFile(
  new URL("../src/app/settings/page.tsx", import.meta.url),
  "utf8",
);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function config(title) {
  return {
    proxy: "",
    model_call_methods: { definitions: [], text_models: {} },
    app_title: title,
    project_name: title,
    image_models: ["gpt-image-1"],
    default_image_model: "gpt-image-1",
    video_models: [],
    text_models: ["gpt-5.5"],
    default_text_model: "gpt-5.5",
    audio_models: ["gpt-4o-mini-tts"],
    default_audio_model: "gpt-4o-mini-tts",
    image_retention_days: 30,
    image_storage_limit_mb: 1024,
    log_retention_days: 7,
    log_levels: [],
  };
}

function sessionData(state) {
  return {
    activeSessionKey: state.activeSessionKey,
    config: state.config,
    configLoadError: state.configLoadError,
    isLoadingConfig: state.isLoadingConfig,
    isSavingConfig: state.isSavingConfig,
    logGovernance: state.logGovernance,
    lastLogCleanup: state.lastLogCleanup,
    isLoadingLogGovernance: state.isLoadingLogGovernance,
    isCleaningLogs: state.isCleaningLogs,
    imageStorageGovernance: state.imageStorageGovernance,
    lastImageStorageCleanup: state.lastImageStorageCleanup,
    isLoadingImageStorageGovernance: state.isLoadingImageStorageGovernance,
    isCleaningImageStorage: state.isCleaningImageStorage,
  };
}

const clearedSessionData = {
  activeSessionKey: null,
  config: null,
  configLoadError: "",
  isLoadingConfig: false,
  isSavingConfig: false,
  logGovernance: null,
  lastLogCleanup: null,
  isLoadingLogGovernance: false,
  isCleaningLogs: false,
  imageStorageGovernance: null,
  lastImageStorageCleanup: null,
  isLoadingImageStorageGovernance: false,
  isCleaningImageStorage: false,
};

describe("settings store session isolation", () => {
  test("explicit empty model lists clear stale defaults after loading", async () => {
    const store = createSettingsStore({
      fetchSettingsConfig: async () => ({
        config: {
          ...config("Empty models"),
          image_models: [],
          default_image_model: "stale-image-model",
          video_models: [],
          default_video_model: "stale-video-model",
          text_models: [],
          default_text_model: "stale-text-model",
          audio_models: [],
          default_audio_model: "stale-audio-model",
        },
      }),
    });

    store.getState().activateSession("session-a");
    await store.getState().loadConfig();

    expect(store.getState().config).toMatchObject({
      image_models: [],
      default_image_model: "",
      video_models: [],
      default_video_model: "",
      text_models: [],
      default_text_model: "",
      audio_models: [],
      default_audio_model: "",
    });
  });

  test("saving keeps every default inside its normalized model list", async () => {
    let savedConfig;
    const store = createSettingsStore({
      updateSettingsConfig: async (payload) => {
        savedConfig = payload;
        return { config: payload };
      },
      fetchImageStorageGovernance: async () => ({ governance: {} }),
    });

    store.getState().activateSession("session-a");
    store.setState({
      config: {
        ...config("Changed models"),
        image_models: "image-current, image-current",
        default_image_model: "image-deleted",
        video_models: "",
        default_video_model: "video-deleted",
        text_models: ["text-current"],
        default_text_model: "text-current",
        audio_models: [],
        default_audio_model: "audio-deleted",
      },
    });

    await store.getState().saveConfig();

    expect(savedConfig).toMatchObject({
      image_models: ["image-current"],
      default_image_model: "image-current",
      video_models: [],
      default_video_model: "",
      text_models: ["text-current"],
      default_text_model: "text-current",
      audio_models: [],
      default_audio_model: "",
    });
  });

  test("saving persists the displayed family order even before any group is dragged", async () => {
    let savedConfig;
    const store = createSettingsStore({
      updateSettingsConfig: async (payload) => {
        savedConfig = payload;
        return { config: payload };
      },
      fetchImageStorageGovernance: async () => ({ governance: {} }),
    });
    store.getState().activateSession("session-a");
    store.setState({ config: {
      ...config("Model groups"),
      text_models: ["gpt-6.1-sol"],
      image_models: ["gemini-3-image", "grok-image", "gpt-image-2"],
      audio_models: [],
      model_groups: { overrides: {}, order: [] },
    } });
    await store.getState().saveConfig();
    expect(savedConfig.model_groups).toEqual({ overrides: {}, order: ["GPT", "GEMINI", "GROK"] });

    store.getState().setModelGroups({ overrides: { "gpt-image-2": "OpenAI" }, order: ["GROK", "OpenAI", "GPT"] });
    await store.getState().saveConfig();
    expect(savedConfig.model_groups).toEqual({ overrides: { "gpt-image-2": "OpenAI" }, order: ["GROK", "OpenAI", "GPT", "GEMINI"] });
  });

  test("an A response completing after B cannot overwrite B or emit feedback", async () => {
    const aRequest = deferred();
    const bRequest = deferred();
    const requests = [aRequest, bRequest];
    const errors = [];
    const store = createSettingsStore({
      fetchSettingsConfig: () => requests.shift().promise,
      toastError: (message) => errors.push(message),
    });

    store.getState().activateSession("session-a");
    const aLoad = store.getState().loadConfig();
    expect(store.getState().isLoadingConfig).toBe(true);

    store.getState().activateSession("session-b");
    expect(sessionData(store.getState())).toEqual({
      ...clearedSessionData,
      activeSessionKey: "session-b",
    });
    const bLoad = store.getState().loadConfig();

    bRequest.resolve({ config: config("Account B") });
    await bLoad;
    expect(store.getState().config.app_title).toBe("Account B");

    aRequest.resolve({ config: config("Account A") });
    await aLoad;
    expect(store.getState().activeSessionKey).toBe("session-b");
    expect(store.getState().config.app_title).toBe("Account B");
    expect(errors).toEqual([]);
  });

  test("unmount invalidates delayed work even when the same session key mounts again", async () => {
    const firstRequest = deferred();
    const remountRequest = deferred();
    const requests = [firstRequest, remountRequest];
    const errors = [];
    const store = createSettingsStore({
      fetchSettingsConfig: () => requests.shift().promise,
      toastError: (message) => errors.push(message),
    });

    store.getState().activateSession("session-a");
    const firstLoad = store.getState().loadConfig();
    const firstGeneration = store.getState().sessionGeneration;
    store.getState().deactivateSession("session-a");

    expect(sessionData(store.getState())).toEqual(clearedSessionData);
    expect(store.getState().sessionGeneration).toBeGreaterThan(firstGeneration);

    store.getState().activateSession("session-a");
    const remountLoad = store.getState().loadConfig();
    remountRequest.resolve({ config: config("Fresh mount") });
    await remountLoad;

    firstRequest.reject(new Error("stale request failed"));
    await firstLoad;
    expect(store.getState().config.app_title).toBe("Fresh mount");
    expect(store.getState().configLoadError).toBe("");
    expect(store.getState().isLoadingConfig).toBe(false);
    expect(errors).toEqual([]);
  });

  test("configuration failure is retryable and parallel retry clicks share one load", async () => {
    const retry = deferred();
    let requests = 0;
    const store = createSettingsStore({
      fetchSettingsConfig: async () => {
        if (++requests === 1) throw new Error("Settings unavailable");
        return retry.promise;
      },
    });
    store.getState().activateSession("session-a");
    await store.getState().loadConfig();
    expect(store.getState().config).toBeNull();
    expect(store.getState().configLoadError).toBe("Settings unavailable");

    const pending = store.getState().loadConfig();
    await store.getState().loadConfig();
    expect(requests).toBe(2);
    expect(store.getState().configLoadError).toBe("");
    retry.resolve({ config: config("Recovered") });
    await pending;
    expect(store.getState().config.app_title).toBe("Recovered");
  });

  test("a stale save has no UI, app metadata, cache, or follow-up request side effects", async () => {
    const updateRequest = deferred();
    const successes = [];
    const errors = [];
    const appMetaUpdates = [];
    let cacheInvalidations = 0;
    let governanceLoads = 0;
    const store = createSettingsStore({
      updateSettingsConfig: () => updateRequest.promise,
      fetchImageStorageGovernance: async () => {
        governanceLoads += 1;
        return { governance: { total_bytes: 10 } };
      },
      dispatchAppMetaUpdated: (metadata) => appMetaUpdates.push(metadata),
      invalidateStorageProviderCache: () => {
        cacheInvalidations += 1;
      },
      toastError: (message) => errors.push(message),
      toastSuccess: (message) => successes.push(message),
    });

    store.getState().activateSession("session-a");
    store.setState({ config: config("Account A draft") });
    const save = store.getState().saveConfig();
    expect(store.getState().isSavingConfig).toBe(true);

    store.getState().activateSession("session-b");
    store.setState({ config: config("Account B draft") });
    updateRequest.resolve({ config: config("Account A saved") });
    await save;

    expect(store.getState().activeSessionKey).toBe("session-b");
    expect(store.getState().config.app_title).toBe("Account B draft");
    expect(store.getState().isSavingConfig).toBe(false);
    expect(governanceLoads).toBe(0);
    expect(cacheInvalidations).toBe(0);
    expect(appMetaUpdates).toEqual([]);
    expect(successes).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("a cleanup finishing after a session switch cannot publish its result", async () => {
    const cleanupRequest = deferred();
    const successes = [];
    const errors = [];
    const store = createSettingsStore({
      cleanupLogs: () => cleanupRequest.promise,
      toastError: (message) => errors.push(message),
      toastSuccess: (message) => successes.push(message),
    });

    store.getState().activateSession("session-a");
    store.setState({ config: config("Account A") });
    const cleanup = store.getState().cleanupLogsByRetention();
    expect(store.getState().isCleaningLogs).toBe(true);

    store.getState().activateSession("session-b");
    store.setState({ config: config("Account B") });
    cleanupRequest.resolve({
      cleanup: { retention_days: 7, cutoff_date: "2026-08-26", deleted: 12, remaining: 3 },
      governance: { total: 3 },
    });
    await cleanup;

    expect(store.getState().config.app_title).toBe("Account B");
    expect(store.getState().lastLogCleanup).toBeNull();
    expect(store.getState().logGovernance).toBeNull();
    expect(store.getState().isCleaningLogs).toBe(false);
    expect(successes).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("the page activates before mounting cards and clears the store on unmount", () => {
    expect(settingsPageSource).toContain("useLayoutEffect(() => {");
    expect(settingsPageSource).toContain("activateSession(sessionKey);");
    expect(settingsPageSource).toContain("void loadConfig();");
    expect(settingsPageSource).toMatch(/return \(\) => \{[\s\S]*?deactivateSession\(sessionKey\);/);
    expect(settingsPageSource).toContain("return activeSessionKey === sessionKey ? children : null;");
    expect(settingsPageSource).toContain("<AdminSettingsPageContent key={`${session.key}:${sessionRevision}`} session={session} />");
  });

  test("configuration reads and saves leave governance loading to the relevant panel", async () => {
    let logReads = 0;
    let mediaReads = 0;
    const media = deferred();
    const store = createSettingsStore({
      fetchSettingsConfig: async () => ({ config: config("Settings") }),
      updateSettingsConfig: async () => ({ config: config("Saved") }),
      fetchLogGovernance: async () => ({ governance: { total: ++logReads } }),
      fetchImageStorageGovernance: () => { mediaReads++; return media.promise; },
      dispatchAppMetaUpdated: () => {},
      invalidateStorageProviderCache: () => {},
      toastSuccess: () => {},
    });
    store.getState().activateSession("session-a");
    await store.getState().loadConfig();
    await store.getState().saveConfig();
    expect([logReads, mediaReads]).toEqual([0, 0]);

    const first = store.getState().loadImageStorageGovernance();
    await store.getState().loadImageStorageGovernance();
    expect([logReads, mediaReads]).toEqual([0, 1]);
    media.resolve({ governance: { total_bytes: 100 } });
    await first;
    expect(store.getState().imageStorageGovernance.total_bytes).toBe(100);
    await store.getState().loadLogGovernance();
    expect([logReads, mediaReads]).toEqual([1, 1]);
  });
});


test("delegated settings saves exclude administrator model configuration", async () => {
 let saved;
 const store = createSettingsStore({ updateSettingsConfig: async payload => { saved = payload; return { config: payload }; }, fetchImageStorageGovernance: async () => ({ governance: {} }) });
 store.getState().activateSession("delegated");
 const user = config("User appearance"); delete user.model_call_methods;
 store.setState({ config: user });
 await store.getState().saveConfig();
 expect(saved.app_title).toBe("User appearance");
 for (const key of ["model_call_methods", "image_model_definitions", "model_capabilities", "model_groups", "text_models", "image_models", "video_models", "audio_models", "default_text_model", "default_image_model", "default_video_model", "default_audio_model"]) expect(Object.hasOwn(saved, key)).toBe(false);
});
