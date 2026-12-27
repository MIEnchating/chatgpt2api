package harness

import (
	"encoding/json"
	"errors"
	"os"
	"testing"
)

func TestMigrateApproval(t *testing.T) {
	data, err := os.ReadFile("../../../agent-runtime/test/fixtures/sdk-0.21.0-approval.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		State json.RawMessage
		Items items
	}
	if err = json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	r := runner{cfg: config{State: string(fixture.State), MaxTurns: 40}, stored: fixture.Items}
	if err = r.migrate(); err != nil || encode(r.History) != encode(fixture.Items) || len(r.Pending) != 1 || r.Batch["question"] != "approval" {
		t.Fatalf("invalid approval: %v %v", err, r.Pending)
	}
}

func TestMigrateDurableHistory(t *testing.T) {
	task := object{"role": "user", "content": "task"}
	call := object{"type": "function_call", "callId": "write", "id": "transient", "name": "finish_task", "arguments": "{}"}
	done := toolResult("write", "finish_task", object{"type": "text", "text": `{"ok":true,"text":"verified"}`})
	generated := items{{"type": "tool_call_item", "rawItem": call}, {"type": "tool_call_output_item", "rawItem": done}}
	source := object{"$schemaVersion": "1.23", "originalInput": items{task}, "generatedItems": generated, "currentTurn": 2, "currentStep": object{"type": "next_step_final_output", "output": "done"}}
	stored := items{task, {"role": "user", "content": []any{object{"type": "input_text", "text": "follow-up"}, object{"type": "input_image", "image": "image.png"}}}, comparableItem(call), done}
	migrate := func(src object, history items) (runner, error) {
		r := runner{cfg: config{State: encode(src), CompletionTool: "finish_task", MaxTurns: 40}, stored: history}
		err := r.migrate()
		return r, err
	}
	r, err := migrate(source, stored)
	if err != nil || r.CurrentStart != 1 || encode(r.History) != encode(stored) || r.Status != "finished" || r.Output != "verified" {
		t.Fatalf("unexpected completion: %+v %v", r.state, err)
	}
	done["output"] = `{"ok":false}`
	if r, err = migrate(source, nil); err != nil || r.Status != "running" {
		t.Fatal("unaccepted delivery marked complete")
	}
	for _, history := range []items{{task, {"role": "assistant", "content": "extra"}}, {task, {"role": "user", "content": items{{"type": "tool_call"}}}, call, done}, {{"role": "user", "content": "conflict"}}} {
		if _, err = migrate(source, history); err == nil {
			t.Fatal("accepted inconsistent history")
		}
	}
	for key, value := range (object{"pendingSessionHistoryTransaction": object{}, "pendingSessionWrite": object{}, "pendingInput": items{task}, "$schemaVersion": "other"}) {
		original := source[key]
		source[key] = value
		if _, err = migrate(source, nil); err == nil {
			t.Fatalf("accepted %s", key)
		}
		source[key] = original
	}
	for _, invalid := range []items{{generated[1]}, {generated[0], generated[0]}, {{"type": "handoff_call_item", "rawItem": call}}} {
		source["generatedItems"] = invalid
		if _, err = migrate(source, nil); err == nil {
			t.Fatal("accepted incomplete tool history")
		}
	}
}

func TestCheckpointFailureBlocksPendingTool(t *testing.T) {
	state := state{Version: version, MaxTurns: 40, Pending: items{{"id": "write", "function": object{"name": "write", "arguments": "{}"}}}, Status: "running"}
	failed := errors.New("storage unavailable")
	err := Run(t.Context(), object{"state": encode(state), "tools": items{{"function": object{"name": "write"}}}}, func(method string, params object) (any, error) {
		if method == "session" {
			return items{}, nil
		}
		if method != "checkpoint" {
			t.Fatalf("unexpected %s", method)
		}
		return nil, failed
	}, Policy{ModelRequests: 1})
	if !errors.Is(err, failed) {
		t.Fatal(err)
	}
}

func TestCheckpointPrecedesEachToolWithoutDuplicateWrites(t *testing.T) {
	cfg, instructions := posterFixture(t)
	var last string
	var pending string
	tools, transactions := 0, 0
	err := Run(t.Context(), cfg, func(method string, p object) (any, error) {
		switch method {
		case "session":
			if p["action"] == "get" {
				return items{}, nil
			}
			if p["action"] == "transaction" {
				transactions++
			}
		case "context":
			return object{"instructions": instructions}, nil
		case "checkpoint":
			current := str(p["state"])
			if current == last {
				t.Fatal("repeated checkpoint without state transition")
			}
			last = current
			var saved state
			if err := json.Unmarshal([]byte(current), &saved); err != nil {
				t.Fatal(err)
			}
			pending = ""
			if len(saved.Pending) > 0 {
				pending = str(saved.Pending[0]["id"])
			}
		case "model":
			name := "get_node"
			if tools > 0 {
				name = "finish_task"
			}
			return object{"tool_calls": items{{"id": name, "function": object{"name": name, "arguments": "{}"}}}}, nil
		case "tool":
			if pending == "" || pending != p["id"] {
				t.Fatal("tool not checkpointed", pending, p["id"])
			}
			tools++
			return object{"result": object{"ok": true, "text": "done"}}, nil
		}
		return object{}, nil
	}, Policy{ModelRequests: 2})
	if err != nil || tools != 2 || transactions != 5 {
		t.Fatal(err, tools, transactions)
	}
}
