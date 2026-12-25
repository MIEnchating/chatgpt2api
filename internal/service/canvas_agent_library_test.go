package service

import (
	"context"
	"path/filepath"
	"slices"
	"testing"

	"chatgpt2api/internal/storage"
	"chatgpt2api/internal/util"
)

func TestCanvasAgentLibraryPermissionsAndSave(t *testing.T) {
	db, err := storage.NewDatabaseBackend("sqlite:///" + filepath.ToSlash(filepath.Join(t.TempDir(), "assets.db")))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	objects := newMyAssetObjectStorageStub()
	library := NewMyAssetService(db, objects)
	svc := &CanvasAgentService{}
	svc.SetAssetLibrary(library, func(Identity) []MyAssetOwner { return []MyAssetOwner{{ID: "other"}} })
	w := &canvasAgentWorker{service: svc, ctx: context.Background(), identity: Identity{OwnerID: "mine"}, doc: CanvasDocument{ID: "project"}}
	w.readOnly = true
	for _, name := range []string{"create_asset_node", "save_node_asset"} {
		if _, err := w.sdkTool(map[string]any{"name": name}); err == nil {
			t.Fatalf("read-only mode admitted %s", name)
		}
	}
	w.readOnly = false
	call := func(name string, args map[string]any) map[string]any {
		t.Helper()
		result, err := w.tool(map[string]any{"name": name, "arguments": args})
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	for _, owner := range []string{"mine", "other"} {
		for _, visibility := range []string{MyAssetPublic, MyAssetPrivate} {
			id := owner + "-" + visibility
			objects.seedObject(id, owner, "image/png")
			_, err = library.Upsert(w.ctx, owner, false, MyAsset{ID: visibility, Title: "角色", Kind: "image", URL: "/api/files/" + id + "/content", StorageKey: "server:" + id, Visibility: visibility, Tags: []string{"人物"}})
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	results := call("search_assets", map[string]any{"keyword": "角色", "kind": "image"})
	if results["total"] != 3 {
		t.Fatal(results)
	}
	var shared string
	for _, hit := range util.AsMapSlice(results["items"]) {
		if hit["url"] != nil || hit["storageKey"] != nil {
			t.Fatal(hit)
		}
		if hit["owned"] == false {
			shared = util.Clean(hit["assetKey"])
		}
	}
	if shared == "" {
		t.Fatal(results)
	}
	foreign := call("create_asset_node", map[string]any{"assetKey": shared})
	if foreign["ok"] != true || w.doc.Nodes[0].StorageKey != "server:other-public" {
		t.Fatal(foreign)
	}
	if _, err = library.Delete(w.ctx, "other", false, MyAssetPublic); err != nil {
		t.Fatal(err)
	}
	if call("create_asset_node", map[string]any{"assetKey": shared})["ok"] == true || len(w.doc.Nodes) != 1 {
		t.Fatal("revoked asset was reused")
	}
	w.doc.Nodes = append(w.doc.Nodes, CanvasNode{ID: "node", Type: "image", Title: "新名称", StorageKey: "server:mine-public", URL: "/api/files/mine-public/content"}, CanvasNode{ID: "words", Type: "text", Prompt: "角色设定"})
	for range 2 {
		for _, id := range []string{"node", "words"} {
			if result := call("save_node_asset", map[string]any{"nodeId": id, "group": "成品"}); result["ok"] != true {
				t.Fatal(result)
			}
		}
	}
	saved, err := library.List("mine")
	if err != nil || len(saved) != 3 {
		t.Fatal(saved, err)
	}
	for _, a := range saved {
		if a.ID == MyAssetPublic && (a.Visibility != MyAssetPublic || a.Title != "角色" || !slices.Contains(a.Tags, "人物") || !slices.Contains(a.Tags, "成品")) {
			t.Fatal(a)
		}
		if a.Kind == "text" && (a.Visibility != MyAssetPrivate || a.Content != "角色设定") {
			t.Fatal(a)
		}
	}
	if call("search_assets", map[string]any{"group": "成品"})["total"] != 2 {
		t.Fatal("group lookup failed")
	}
}
