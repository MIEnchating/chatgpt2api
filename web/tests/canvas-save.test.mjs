import assert from "node:assert/strict";
import test from "node:test";

import { canvasRecoveryCopy, canvasSaveRequired, flushCanvasSaves } from "../src/app/canvas/canvas-save.ts";

test("skips a full save when the server already has the latest change", () => {
  assert.equal(canvasSaveRequired(4, 4), false);
  assert.equal(canvasSaveRequired(4, 5), true);
});

test("flushes again when an edit happens during a save", async () => {
  let version = 1;
  let saves = 0;
  const result = await flushCanvasSaves({
    getProjectID: () => "project-1",
    getChangeVersion: () => version,
    save: async () => {
      saves += 1;
      if (saves === 1) version = 2;
      return true;
    },
  });

  assert.equal(result, true);
  assert.equal(saves, 2);
});

test("stops when the active project changes while saving", async () => {
  let projectID = "project-1";
  let saves = 0;
  const result = await flushCanvasSaves({
    getProjectID: () => projectID,
    getChangeVersion: () => 1,
    save: async () => {
      saves += 1;
      projectID = "project-2";
      return true;
    },
  });

  assert.equal(result, false);
  assert.equal(saves, 1);
});

test("does not continue after a failed save", async () => {
  let saves = 0;
  const result = await flushCanvasSaves({
    getProjectID: () => "project-1",
    getChangeVersion: () => 1,
    save: async () => {
      saves += 1;
      return false;
    },
  });

  assert.equal(result, false);
  assert.equal(saves, 1);
});

test("save as keeps local edits and unloaded sessions without restoring deleted conversations", () => {
  const session = id => ({ id, title: id, createdAt: "", updatedAt: "", messages: [], protocolMessages: [],
    agentState: { phase: "intake", approvedNodeIds: [], referenceNodeIds: [], pendingTaskIds: [], completedTaskIds: [] } });
  const local = { id: "p", title: "图".repeat(66), nodes:[{id:"local"}], agent_history_partial:true,
    agent_sessions: [{...session("edited"), title: "new"}], deleted_agent_session_ids:["gone"] };
  const remote = { id:"p", nodes:[], agent_sessions: ["old","edited","gone"].map(session) };
  const copy = canvasRecoveryCopy(local,remote);
  assert.deepEqual(copy.nodes,local.nodes);
  assert.deepEqual(copy.agent_sessions.map(s=>s.title),["old","new"]);
  assert.equal(copy.agent_history_partial,undefined);
  assert.ok(new TextEncoder().encode(copy.title).length<=200);
  assert.throws(()=>canvasRecoveryCopy(local,{...remote,id:"other"}));
  assert.throws(()=>canvasRecoveryCopy(local,{...remote,agent_sessions:[{}]}));
});
