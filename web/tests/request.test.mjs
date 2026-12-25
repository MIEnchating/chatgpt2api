import assert from "node:assert/strict";
import test from "node:test";

import { rejectRequestError } from "../src/lib/request-response-error.ts";

function unauthorizedError(redirectOnUnauthorized = true) {
  return {
    config: { redirectOnUnauthorized },
    message: "Request failed with status code 401",
    response: {
      status: 401,
      data: { error: { message: "登录状态已失效", code: "unauthorized", type: "authentication_error" } },
    },
  };
}

test("unauthorized redirects reject so caller cleanup can settle", async () => {
  const calls = [];
  let finallyCalled = false;
  const pending = rejectRequestError(unauthorizedError(), {
    pathname: "/assets",
    clearImageCache: () => calls.push("clear"),
    replace: (path) => calls.push(`replace:${path}`),
  }).finally(() => {
    finallyCalled = true;
  });

  await assert.rejects(pending, (error) => {
    assert.equal(error.message, "登录状态已失效");
    assert.equal(error.status, 401);
    assert.equal(error.code, "unauthorized");
    assert.equal(error.errorType, "authentication_error");
    return true;
  });
  assert.equal(finallyCalled, true);
  assert.deepEqual(calls, ["clear", "replace:/login"]);
});

test("unauthorized requests with redirects disabled still reject without navigating", async () => {
  const calls = [];
  await assert.rejects(rejectRequestError(unauthorizedError(false), {
    pathname: "/assets",
    clearImageCache: () => calls.push("clear"),
    replace: (path) => calls.push(`replace:${path}`),
  }), (error) => error.status === 401);
  assert.deepEqual(calls, []);
});

test("gateway errors explain the failure without exposing Axios or HTML", async () => {
  for (const data of ["<html>Bad Gateway</html>", { message: "Request failed with status code 502" }, { detail: "Bad Gateway" }]) {
    await assert.rejects(rejectRequestError({
      message: "Request failed with status code 502",
      response: { status: 502, data },
    }), (error) => {
      assert.match(error.message, /服务.*502/);
      assert.doesNotMatch(error.message, /Request failed|<html>|Bad Gateway/);
      assert.equal(error.status, 502);
      assert.equal(error.payload, data);
      return true;
    });
  }
});

test("specific server errors keep their message and metadata even on gateway failures", async () => {
  const error = { message: "模型暂时不可用，请切换模型", type: "upstream", code: "unavailable" };
  await assert.rejects(rejectRequestError({ response: { status: 502, data: { error } } }),
    { message: error.message, code: error.code, errorType: error.type, status: 502 });
});

test("transport failures distinguish timeout and offline errors from cancellations", async () => {
  await assert.rejects(rejectRequestError({ code: "ECONNABORTED", message: "timeout of 30000ms exceeded" }), /超时/);
  await assert.rejects(rejectRequestError({ code: "ERR_NETWORK", message: "Network Error" }), /网络/);
  await assert.rejects(rejectRequestError({ code: "ERR_CANCELED", message: "canceled" }), { message: "canceled" });
});
