package service

import "testing"

func TestWorkflowLoadIsolatesInvalidStoredItem(t *testing.T) {
	backend := newTestStorageBackend(t)
	document := map[string]any{"items": []any{
		map[string]any{"id": "bad", "owner_id": "alice", "name": ""},
		map[string]any{"id": "good", "owner_id": "alice", "name": "ok", "revision": 1},
	}}
	if err := backend.SaveJSONDocument(workflowDocumentName, document); err != nil {
		t.Fatal(err)
	}
	items, err := NewWorkflowService(backend).List("alice")
	if err != nil || len(items) != 1 || items[0].ID != "good" {
		t.Fatalf("List() = (%#v, %v), want only the valid workflow", items, err)
	}
}
