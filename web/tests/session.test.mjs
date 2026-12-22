import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { AUTH_SESSION_CHANGE_EVENT } from "../src/lib/auth-session.ts";

let verifySessionImplementation = async () => loginResponse();

const sessionSource = ts.transpileModule(
  readFileSync(new URL("../src/lib/session.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function loadSession({ window, BroadcastChannel, clearImages = () => {} } = {}) {
  const exports = {};
  vm.runInNewContext(sessionSource, {
    exports,
    window,
    BroadcastChannel,
    Event,
    require(name) {
      if (name === "@/lib/api") return { verifySession: () => verifySessionImplementation() };
      if (name === "@/lib/auth-session") return { AUTH_SESSION_CHANGE_EVENT };
      if (name === "@/lib/authenticated-image") return { clearAuthenticatedImageCache: clearImages };
      throw new Error(`Unexpected session dependency: ${name}`);
    },
  }, { filename: "session.ts" });
  return exports;
}

function loginResponse(overrides = {}) {
  return {
    credential_id: "credential-1",
    role: "user",
    subject_id: "newapi:42",
    username: "alice",
    name: "Alice",
    provider: "newapi",
    creation_concurrent_limit: 2,
    creation_rpm_limit: 10,
    menu_paths: ["/studio"],
    api_permissions: [],
    menus: [],
    ...overrides,
  };
}

function requestError(status, message) {
  return Object.assign(new Error(message), { status });
}

describe("verified auth session cache", () => {
  test("cross-tab invalidation publishes the replacement session to cache subscribers once", async () => {
    const window = new EventTarget();
    let receive;
    const session = loadSession({ window, BroadcastChannel: class {
      addEventListener(_, listener) { receive = listener; }
    } });
    verifySessionImplementation = async () => loginResponse();
    await session.getVerifiedAuthSession();
    const changes = [];
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, () => changes.push(session.getCachedAuthSession()?.key));
    receive({ data: "invalidate" });
    verifySessionImplementation = async () => loginResponse({ credential_id: "credential-2" });
    await Promise.all([session.getVerifiedAuthSession(), session.getVerifiedAuthSession()]);
    expect(changes).toEqual([undefined, "credential-2"]);
  });

  test("refreshing into another account clears retained images before notifying subscribers", async () => {
    const window = new EventTarget();
    const changes = [];
    const session = loadSession({ window, clearImages: () => changes.push("clear") });
    verifySessionImplementation = async () => loginResponse();
    await session.getVerifiedAuthSession();
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, () => changes.push(session.getCachedAuthSession()?.key));
    verifySessionImplementation = async () => loginResponse({ credential_id: "credential-2", subject_id: "user:2" });
    await session.refreshVerifiedAuthSession();
    await session.refreshVerifiedAuthSession();
    expect(changes).toEqual(["clear", "credential-2"]);
  });

  test("does not cache a transient 503 and retries successfully", async () => {
    let calls = 0;
    verifySessionImplementation = async () => {
      calls += 1;
      if (calls === 1) {
        throw requestError(503, "service unavailable");
      }
      return loginResponse();
    };
    const session = loadSession();

    await expect(session.getVerifiedAuthSession()).rejects.toThrow("service unavailable");
    expect(session.getCachedAuthSession()).toBeUndefined();
    expect(await session.getVerifiedAuthSession()).toMatchObject({ key: "credential-1", subjectId: "newapi:42" });
    expect(calls).toBe(2);
  });

  test("does not cache a network failure and retries successfully", async () => {
    let calls = 0;
    verifySessionImplementation = async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error("network unavailable");
      }
      return loginResponse();
    };
    const session = loadSession();

    await expect(session.getVerifiedAuthSession()).rejects.toThrow("network unavailable");
    expect(session.getCachedAuthSession()).toBeUndefined();
    expect(await session.getVerifiedAuthSession()).toMatchObject({ key: "credential-1" });
    expect(calls).toBe(2);
  });

  test("caches an explicit 401 as logged out", async () => {
    let calls = 0;
    verifySessionImplementation = async () => {
      calls += 1;
      throw requestError(401, "authorization is invalid");
    };
    const session = loadSession();

    expect(await session.getVerifiedAuthSession()).toBeNull();
    verifySessionImplementation = async () => loginResponse();
    expect(await session.getVerifiedAuthSession()).toBeNull();
    expect(calls).toBe(1);
  });

  test("does not treat a 403 as an invalid session", async () => {
    let calls = 0;
    verifySessionImplementation = async () => {
      calls += 1;
      if (calls === 1) {
        throw requestError(403, "permission denied");
      }
      return loginResponse();
    };
    const session = loadSession();

    await expect(session.getVerifiedAuthSession()).rejects.toThrow("permission denied");
    expect(session.getCachedAuthSession()).toBeUndefined();
    expect(await session.getVerifiedAuthSession()).toMatchObject({ key: "credential-1" });
    expect(calls).toBe(2);
  });

  test("refreshes cached role and permission data from the server", async () => {
    let response = loginResponse();
    let calls = 0;
    verifySessionImplementation = async () => {
      calls += 1;
      return response;
    };
    const session = loadSession();

    expect(await session.getVerifiedAuthSession()).toMatchObject({ menuPaths: ["/studio"] });
    response = loginResponse({
      menu_paths: ["/assets"],
      api_permissions: ["get/api/profile/assets"],
    });

    expect(await session.refreshVerifiedAuthSession()).toMatchObject({
      menuPaths: ["/assets"],
      apiPermissions: ["get/api/profile/assets"],
    });
    expect(session.getCachedAuthSession()).toMatchObject({ menuPaths: ["/assets"] });
    expect(calls).toBe(2);
  });

  test("concurrent page validations share one request even with a cached session", async () => {
    let calls = 0;
    verifySessionImplementation = async () => {
      calls += 1;
      return loginResponse();
    };
    const session = loadSession();
    await session.getVerifiedAuthSession();

    let resolveResponse;
    verifySessionImplementation = () => {
      calls += 1;
      return new Promise((resolve) => { resolveResponse = resolve; });
    };
    const first = session.refreshVerifiedAuthSession();
    const second = session.refreshVerifiedAuthSession();
    expect(calls).toBe(2);

    resolveResponse(loginResponse({ menu_paths: ["/canvas"] }));
    expect(await first).toMatchObject({ menuPaths: ["/canvas"] });
    expect(await second).toMatchObject({ menuPaths: ["/canvas"] });
    await session.getVerifiedAuthSession();
    expect(calls).toBe(2);
  });

  test("keeps the last verified session when a refresh fails transiently", async () => {
    let calls = 0;
    verifySessionImplementation = async () => {
      calls += 1;
      if (calls === 2) {
        throw requestError(503, "service unavailable");
      }
      return loginResponse();
    };
    const session = loadSession();

    expect(await session.getVerifiedAuthSession()).toMatchObject({ key: "credential-1" });
    await expect(session.refreshVerifiedAuthSession()).rejects.toThrow("service unavailable");
    expect(session.getCachedAuthSession()).toMatchObject({ key: "credential-1" });
    expect(calls).toBe(2);
  });
});
