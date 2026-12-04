package httpapi

import (
	"context"
	"strings"
	"testing"

	"chatgpt2api/internal/service"
)

func TestCanvasAgentPromptCatalogUsesViewerFavoritesAndVisibleTextAssets(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	viewer, _ := createPasswordUserSession(t, app, "prompt-viewer", "Password123", "Viewer")
	other, _ := createPasswordUserSession(t, app, "prompt-other", "Password123", "Other")
	for _, owner := range []service.Identity{*viewer, *other} {
		_, _, err := app.prompts.UpsertWithItems(identityScope(owner), map[string]any{"prompt_id": "favorite", "source": "banana-prompt-quicker", "title": "收藏提示词", "prompt": "favorite for " + owner.ID, "preview": "https://example.test/cover.png", "category": "海报", "author": "fixture"})
		if err != nil {
			t.Fatal(err)
		}
	}
	for _, input := range []struct {
		owner string
		item  service.MyAsset
	}{
		{identityScope(*viewer), service.MyAsset{ID: "own", Kind: "text", Title: "我的模板", Content: "own prompt", Tags: []string{}, Visibility: service.MyAssetPrivate}},
		{identityScope(*other), service.MyAsset{ID: "public", Kind: "text", Title: "公开模板", Content: "public prompt", Tags: []string{}, Visibility: service.MyAssetPublic}},
		{identityScope(*other), service.MyAsset{ID: "private", Kind: "text", Title: "私密模板", Content: "private secret", Tags: []string{}, Visibility: service.MyAssetPrivate}},
	} {
		if _, err := app.myAssets.Upsert(context.Background(), input.owner, false, input.item); err != nil {
			t.Fatal(err)
		}
	}
	items, err := app.canvasAgentPromptCatalog(context.Background(), *viewer)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 3 {
		t.Fatalf("expected own favorite, own text and shared text: %+v", items)
	}
	for _, item := range items {
		if item.Prompt == "private secret" || item.Prompt == "favorite for "+other.ID {
			t.Fatalf("leaked other owner's content: %+v", item)
		}
		if strings.TrimSpace(item.Prompt) == "" || item.Tags == nil {
			t.Fatalf("invalid candidate: %+v", item)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := app.canvasAgentPromptCatalog(ctx, *viewer); err == nil {
		t.Fatal("ignored cancellation")
	}
}
