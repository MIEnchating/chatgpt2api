import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { runCurrentWorkflowAgentDraft } from "../src/app/workflows/workflow-agent-draft-lifecycle.ts";

const workspaceSource = readFileSync(
  new URL("../src/app/workflows/creative-workflow-workspace.tsx", import.meta.url),
  "utf8",
);
const workflowAPISource = readFileSync(
  new URL("../src/services/api/workflows.ts", import.meta.url),
  "utf8",
);
function runScope(controller, sessionState, requestSessionKey) {
  return () => (
    sessionState.active
    && sessionState.key === requestSessionKey
    && !controller.signal.aborted
  );
}

test("workflow references use stored files and reject missing keys before submission", async () => {
  const calls = [];
  const run = {
    signal: new AbortController().signal,
    isCurrent: () => true,
    submit: async references => calls.push(references),
    commit() {},
  };
  const file = { storageKey: "server:product", url: "data:image/png;base64,ignored" };
  await runCurrentWorkflowAgentDraft({ ...run, references: [file] });
  await assert.rejects(runCurrentWorkflowAgentDraft({ ...run, references: [{}] }), /重新上传/);
  await assert.rejects(runCurrentWorkflowAgentDraft({ ...run, references: Array(15).fill(file) }), /14/);
  assert.equal(await runCurrentWorkflowAgentDraft({ ...run, isCurrent: () => false, references: [file] }), false);
  assert.deepEqual(calls, [["/api/files/product/content"]]);
});

test("an Agent POST resolving after session A changes to B cannot commit state or toast", async () => {
  const postResponse = Promise.withResolvers();
  const postStarted = Promise.withResolvers();
  const controller = new AbortController();
  const sessionState = { active: true, key: "session-a" };
  const commits = [];
  const feedback = [];

  const pending = runCurrentWorkflowAgentDraft({
    signal: controller.signal,
    isCurrent: runScope(controller, sessionState, "session-a"),
    references: [],
    submit: (_references, signal) => {
      assert.equal(signal, controller.signal);
      postStarted.resolve();
      return postResponse.promise;
    },
    commit: (response) => {
      commits.push(response);
      feedback.push("Agent draft created");
    },
  });

  await postStarted.promise;
  sessionState.key = "session-b";
  controller.abort();
  postResponse.resolve({ draft: { name: "stale account A draft" } });

  assert.equal(await pending, false);
  assert.deepEqual(commits, []);
  assert.deepEqual(feedback, []);
});

test("the workflow Agent path captures the credential scope and carries one signal end to end", () => {
  assert.match(workspaceSource, /const requestSessionKey = session\.key/);
  assert.match(
    workspaceSource,
    /workspaceActiveRef\.current[\s\S]*currentSessionKeyRef\.current === requestSessionKey[\s\S]*getCachedAuthSession\(\)\?\.key === requestSessionKey/,
  );
  assert.match(workspaceSource, /references: agentReferences,/);
  assert.match(workspaceSource, /draftWorkflowWithAgent\([\s\S]*\}, \{ signal, onStarted: \(id\) => \{ if \(isCurrent\(\)\) setAgentRunID\(id\); \} \}\)/);
  assert.match(workspaceSource, /agentDraftAbortControllerRef\.current\?\.abort\(\)/);
  assert.match(workspaceSource, /\}, \[sessionKey\]\)/);
  assert.match(workflowAPISource, /signal: options\.signal/);

});
