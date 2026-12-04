package service

import (
	"context"
	"errors"
	"strings"
	"testing"

	"chatgpt2api/internal/util"
)

func TestCanvasAgentPromptSearchFiltersRanksAndBoundsResults(t *testing.T) {
	svc := &CanvasAgentService{}
	svc.SetPromptCatalog(func(ctx context.Context, identity Identity) ([]CanvasAgentPrompt, error) {
		if identity.ID != "viewer" {
			t.Fatalf("wrong identity: %+v", identity)
		}
		return []CanvasAgentPrompt{
			{ID: "body", Title: "通用模板", Prompt: "海盐 香氛 产品海报", Category: "海报", Tags: []string{"产品"}, Source: "收藏"},
			{ID: "title", Title: "海盐香氛海报", Prompt: "产品摄影", Category: "海报", Tags: []string{"香氛"}, Source: "文本素材"},
			{ID: "other", Title: "海盐香氛视频", Prompt: "镜头运动", Category: "视频"},
			{ID: "empty", Title: "海盐香氛", Prompt: ""},
		}, nil
	})
	w := &canvasAgentWorker{service: svc, ctx: context.Background(), identity: Identity{ID: "viewer"}}
	result, err := w.searchPrompts(map[string]any{"keyword": "海盐 香氛", "category": "海报", "limit": 1})
	if err != nil || result["total"] != 2 {
		t.Fatal(result, err)
	}
	items := result["items"].([]CanvasAgentPrompt)
	if len(items) != 1 || items[0].ID != "title" || items[0].Prompt != "产品摄影" || items[0].Source != "文本素材" {
		t.Fatal(items)
	}
	svc.SetPromptCatalog(func(context.Context, Identity) ([]CanvasAgentPrompt, error) {
		return []CanvasAgentPrompt{{ID: "long", Title: "长模板", Prompt: strings.Repeat("长", 8001)}}, nil
	})
	longResult, err := w.searchPrompts(map[string]any{"limit": 1})
	if err != nil {
		t.Fatal(err)
	}
	longItem := longResult["items"].([]CanvasAgentPrompt)[0]
	if !longItem.Truncated || len([]rune(longItem.Prompt)) != 8000 {
		t.Fatal("long candidate truncation must be explicit")
	}
	result, err = w.searchPrompts(map[string]any{"keyword": "不存在", "category": "", "limit": 10})
	if err != nil || result["total"] != 0 || len(result["items"].([]CanvasAgentPrompt)) != 0 {
		t.Fatal(result, err)
	}
}

func TestCanvasAgentPromptSearchExposesStorageFailureAndCancellation(t *testing.T) {
	svc := &CanvasAgentService{}
	w := &canvasAgentWorker{service: svc, ctx: context.Background()}
	result, err := w.searchPrompts(nil)
	if err != nil || result["code"] != "prompt_library_unavailable" {
		t.Fatal(result, err)
	}
	svc.SetPromptCatalog(func(context.Context, Identity) ([]CanvasAgentPrompt, error) {
		return nil, errors.New("private database detail")
	})
	result, err = w.searchPrompts(nil)
	if err != nil || result["ok"] != false || util.Clean(result["message"]) == "private database detail" {
		t.Fatal(result, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	w.ctx = ctx
	svc.SetPromptCatalog(func(context.Context, Identity) ([]CanvasAgentPrompt, error) { return nil, nil })
	if _, err = w.searchPrompts(nil); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestCanvasAgentPromptSearchRunsInNativeReadOnlyAndExternalTools(t *testing.T) {
	for _, external := range []bool{false, true} {
		name := "native-read-only"
		if external {
			name = "external"
		}
		t.Run(name, func(t *testing.T) {
			turn := 0
			svc, identity, doc, req := agentFixture(t, func(_ context.Context, _ Identity, request AgentModelRequest) (map[string]any, error) {
				turn++
				if turn == 1 {
					return agentTurn(agentCall("search", "search_prompts", map[string]any{"keyword": "香氛", "category": "", "limit": 5})), nil
				}
				if !strings.Contains(agentJSON(request.Messages), "favorite:one") {
					t.Error("model did not receive the matched prompt")
				}
				return map[string]any{"text_response": "已找到香氛提示词"}, nil
			}, nil)
			svc.SetPromptCatalog(func(context.Context, Identity) ([]CanvasAgentPrompt, error) {
				return []CanvasAgentPrompt{{ID: "favorite:one", Title: "香氛", Prompt: "海岸香氛产品摄影", Source: "已收藏", Tags: []string{}}}, nil
			})
			if external {
				doc = runExternalAgentTool(t, svc, identity, doc, req, "search", "search_prompts", map[string]any{"keyword": "香氛", "category": "", "limit": 5})
			} else {
				req.ReadOnly = true
				if _, err := svc.Start(identity, doc.ID, req); err != nil {
					t.Fatal(err)
				}
				doc = agentWait(t, svc, identity, doc.ID)
			}
			if doc.AgentRun.Status != "success" {
				t.Fatal(doc.AgentRun)
			}
			_, session, _ := agentSession(doc, req.SessionID)
			found := false
			for _, message := range util.AsMapSlice(session["messages"]) {
				for _, trace := range util.AsMapSlice(message["trace"]) {
					tool := agentMap(trace["tool"])
					if tool["name"] == "search_prompts" && agentMap(tool["output"])["total"] == float64(1) {
						found = true
					}
				}
			}
			if !found {
				t.Fatal("prompt candidates were not persisted in the conversation")
			}
		})
	}
}
