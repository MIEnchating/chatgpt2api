package service

import (
	"context"
	"strings"
	"testing"
	"time"

	"chatgpt2api/internal/storage"
)

func TestCanvasAgentGenerationTasksSourcesAndLiveStatus(t *testing.T) {
	ctx := context.Background()
	backend := newTestStorageBackend(t)
	history := NewImageConversationHistoryService(backend)
	now := time.Now().UTC().Format(time.RFC3339Nano)
	video := imageConversationRowTestItem("movie", 1, now, "loading")
	turn := video["turns"].([]any)[0].(map[string]any)
	turn["mode"] = "video"
	turn["images"] = append(turn["images"].([]any), turn["images"].([]any)[0])
	workflow := imageConversationRowTestItem("hidden", 1, now, "error")
	workflow["turns"].([]any)[0].(map[string]any)["source"] = "workflow"
	for owner, items := range map[string][]map[string]any{
		"mine":  {video, workflow, imageConversationRowTestItem("photo", 1, now, "loading"), imageConversationRowTestItem("shared", 1, now, "success"), imageConversationRowTestItem("workflow-other", 1, now, "error")},
		"other": {imageConversationRowTestItem("private", 1, now, "error")},
	} {
		if _, _, err := history.MergeWithAcknowledgementsMinimal(ctx, owner, items); err != nil {
			t.Fatal(err)
		}
	}
	if err := backend.(storage.JSONDocumentBackend).SaveJSONDocument("image_tasks.json", map[string]any{"tasks": []map[string]any{
		{"owner_id": "mine", "id": "task-movie", "mode": "video", "status": TaskStatusRunning, "updated_at": now, "created_at": now, "revision": 1},
		{"owner_id": "other", "id": "task-photo", "mode": "image", "status": TaskStatusSuccess, "updated_at": now, "created_at": now, "revision": 1},
		{"owner_id": "mine", "id": "unrelated", "mode": "image", "status": TaskStatusSuccess, "updated_at": now, "created_at": now, "revision": 1},
	}}); err != nil {
		t.Fatal(err)
	}
	tasks := NewStoredImageTaskService(backend, nil, nil, nil, nil)
	defer tasks.Close()
	svc := &CanvasAgentService{}
	svc.SetGenerationTasks(tasks, history)
	w := &canvasAgentWorker{service: svc, ctx: ctx, identity: Identity{OwnerID: "mine"}, doc: CanvasDocument{Nodes: []CanvasNode{
		{ID: "config", Type: "config", GenerationStatus: "success", TaskID: "task-shared"},
		{ID: "node", Type: "image", GenerationStatus: "error", TaskID: "task-shared", GenerationError: "private-error"},
		{ID: "upload", Type: "image", GenerationStatus: "success"},
	}}}
	query := func(args map[string]any) map[string]any {
		t.Helper()
		result, err := w.tool(map[string]any{"name": "list_generation_tasks", "arguments": args})
		if err != nil || result["ok"] != true {
			t.Fatal(err, result)
		}
		return result
	}
	result := query(map[string]any{"pageSize": 2})
	counts := result["counts"].(map[string]int)
	items := result["items"].([]canvasAgentGenerationTask)
	if result["total"] != 3 || result["hasMore"] != true || counts["running"] != 1 || counts["queued"] != 1 || counts["error"] != 1 || len(items) != 2 || items[0].ConversationID != "movie" || items[0].TurnID != "turn-movie" || items[1].Source != "image" {
		t.Fatal(result)
	}
	result = query(map[string]any{"pageSize": 2, "page": 2})
	items = result["items"].([]canvasAgentGenerationTask)
	if len(items) != 1 || items[0].NodeID != "node" || result["hasMore"] != false || strings.Contains(agentJSON(result), "private-error") {
		t.Fatal(result)
	}
	if result = query(map[string]any{"scope": "image", "status": "success"}); result["total"] != 1 {
		t.Fatal(result)
	}
	if result = query(map[string]any{"scope": "canvas", "status": "running"}); result["total"] != 0 {
		t.Fatal(result)
	}
}
