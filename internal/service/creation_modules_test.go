package service

import (
	"errors"
	"slices"
	"testing"

	"chatgpt2api/internal/util"
)

func TestRoleModulesPersistAndApplyToAgent(t *testing.T) {
	backend := newTestStorageBackend(t)
	admin := newTestAuthService(t, backend)
	role, err := admin.CreateRole(map[string]any{"name": "Editors", "disabled_modules": []any{"document", "document"}})
	if err != nil {
		t.Fatal(err)
	}
	roleID := util.Clean(role["id"])
	_, err = admin.CreatePasswordUser("editor", "editor-password", "Editor", roleID, true)
	if err != nil {
		t.Fatal(err)
	}
	auth := newTestAuthService(t, backend)
	user, token, err := auth.LoginPassword("editor", "editor-password")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(user.DisabledModules, []string{"document"}) || auth.Authenticate(token).ModuleEnabled("document") {
		t.Fatal("missing restrictions on new session")
	}
	w := nodeEditWorker(t)
	w.identity = *user
	w.doc.Nodes = append(w.doc.Nodes, CanvasNode{ID: "notes", Type: "document", DocumentFormat: "markdown", Width: 420, Height: 300})
	for name, args := range map[string]map[string]any{
		"create_text_node":  {"documentFormat": "markdown", "content": "a"},
		"update_node":       {"nodeId": "notes", "documentSource": "b"},
		"create_connection": {"fromNodeId": "script", "toNodeId": "notes"},
	} {
		result, err := w.tool(map[string]any{"name": name, "arguments": args})
		if err != nil || result["code"] != "module_disabled" {
			t.Fatalf("%s result=%v err=%v", name, result, err)
		}
	}
	canvas := NewCanvasDocumentService(backend)
	canvas.SetModuleRestrictions(auth.CanvasModuleRestrictions)
	ws, err := canvas.Workspace(user.ID)
	if err != nil {
		t.Fatal(err)
	}
	doc := ws.Document
	doc.Nodes = []CanvasNode{{ID: "new", Type: "director", Width: 360, Height: 320}}
	if _, err := auth.UpdateRole(roleID, map[string]any{"disabled_modules": []string{"director"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := canvas.saveAgent(user.ID, doc); !errors.Is(err, ErrCreationModuleDisabled) {
		t.Fatalf("agent save accepted newly restricted module: %v", err)
	}
	if !auth.Authenticate(token).ModuleEnabled("document") {
		t.Fatal("session retained old restrictions")
	}
}
