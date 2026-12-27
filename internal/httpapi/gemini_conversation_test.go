package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"chatgpt2api/internal/service"
	"chatgpt2api/internal/util"
)

func TestGeminiConversationPayloadRetainsSignedModelParts(t *testing.T) {
	previous := map[string]any{"role": "model", "parts": []map[string]any{{"text": "第一张海报", "thoughtSignature": "signed-text"}, {"inlineData": map[string]any{"mimeType": "image/png", "data": base64.StdEncoding.EncodeToString(httpTestPNGBytes(t))}, "thoughtSignature": "signed-image"}}}
	body, err := googleGeminiImagePayload(map[string]any{"model": "gemini-nano-banana-3", "prompt": "把刚才的背景改为蓝色", "gemini_contents": []map[string]any{{"role": "user", "parts": []map[string]any{{"text": "生成红色海报"}}}, previous}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	contents := util.AsMapSlice(body["contents"])
	if len(contents) != 3 {
		t.Fatalf("native history missing: %#v", contents)
	}
	parts := util.AsMapSlice(contents[1]["parts"])
	if contents[1]["role"] != "model" || parts[0]["thoughtSignature"] != "signed-text" || parts[1]["thoughtSignature"] != "signed-image" || util.AsMapSlice(contents[2]["parts"])[0]["text"] != "把刚才的背景改为蓝色" {
		t.Fatalf("signed history or latest request changed: %#v", contents)
	}
}

func TestGeminiConversationModelSwitchStartsNewChainBeforeReadingOlderOutputs(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	owner := *app.auth.Authenticate(adminSessionToken(t, app))
	turns := []map[string]any{
		{"id": "old", "model": "gemini-nano-banana-3", "mode": "generate", "images": []map[string]any{{"id": "legacy", "status": "success"}}},
		{"id": "other", "model": "gpt-image-2.6-sunburst", "mode": "generate"},
		{"id": "current", "model": "gemini-nano-banana-3", "mode": "generate"},
	}
	if _, _, err := app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{{"id": "switch", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": turns}}); err != nil {
		t.Fatal(err)
	}
	body := map[string]any{"model": "gemini-nano-banana-3", "frontend_conversation_id": "switch", "frontend_turn_id": "current", "gemini_contents": []map[string]any{{"role": "model"}}}
	if err := app.prepareGeminiImageConversation(context.Background(), owner, body); err != nil {
		t.Fatal(err)
	}
	if history, ok := body[geminiConversationContextKey].(geminiImageConversation); !ok || len(history.Contents) != 0 || body["gemini_contents"] != nil {
		t.Fatalf("old model history or forged native contents leaked into the new chain: %#v", body)
	}
}

func TestGeminiConversationCreationTasksRetainHistoryWithoutTextAgent(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"image_models": []string{"gemini-nano-banana-3"}, "text_models": []string{}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	encoded := base64.StdEncoding.EncodeToString(httpTestPNGBytes(t))
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1beta/models/gemini-nano-banana-3:generateContent" {
			t.Errorf("unexpected model call: %s", r.URL.Path)
			http.NotFound(w, r)
			return
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		call := calls.Add(1)
		contents := util.AsMapSlice(body["contents"])
		if len(contents) != int(call)*2-1 {
			t.Errorf("call %d lost history: %#v", call, contents)
		}
		if call > 1 && len(contents) >= 3 {
			parts := util.AsMapSlice(contents[1]["parts"])
			if len(parts) != 3 || parts[0]["thoughtSignature"] != "signed-text" || parts[1]["thoughtSignature"] != "signed-first" || parts[2]["thoughtSignature"] != "signed-second" {
				t.Errorf("native parts changed: %#v", parts)
			} else if util.StringMap(parts[1]["inlineData"])["data"] != encoded || parts[1]["image_url"] != nil {
				t.Errorf("stored native image was not restored: %#v", parts[1])
			}
			if util.AsMapSlice(contents[0]["parts"])[0]["text"] != "生成红色海报" {
				t.Error("follow-up replaced the original user prompt")
			}
		}
		if call == 3 && len(contents) == 5 && util.AsMapSlice(contents[3]["parts"])[0]["text"] != "可以，保持原来的文字排版。" {
			t.Error("text-only model turn missing")
		}
		parts := []map[string]any{{"text": "第一张海报", "thoughtSignature": "signed-text"}, {"inlineData": map[string]any{"mimeType": "image/png", "data": encoded}, "thoughtSignature": "signed-first"}, {"inlineData": map[string]any{"mimeType": "image/png", "data": encoded}, "thoughtSignature": "signed-second"}}
		if call == 2 {
			parts = []map[string]any{{"text": "可以，保持原来的文字排版。", "thoughtSignature": "signed-reply"}}
		}
		util.WriteJSON(w, 200, map[string]any{"candidates": []map[string]any{{"content": map[string]any{"role": "model", "parts": parts}, "finishReason": "STOP"}}})
	}))
	defer upstream.Close()
	externalWorkflowTestClient(app, upstream)
	channel, err := app.customRelayConfigs.Create(identityScope(owner), "image", "image", "http://native-gemini.example", "test-image-key", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	conversation := map[string]any{"id": "native", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "title": "native", "turns": []any{}}
	request := func(id, prompt string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/image-generations", strings.NewReader(agentJSONValue(map[string]any{"client_task_id": id + "-task", "frontend_conversation_id": "native", "frontend_turn_id": id, "model": "gemini-nano-banana-3", "prompt": prompt, "n": 1, "image_resolution": "4k", "token_name": channel.TokenName})))
		setRequestAuthCookie(r, token)
		w := httptest.NewRecorder()
		app.Handler().ServeHTTP(w, r)
		return w
	}
	for i, prompt := range []string{"生成红色海报", "可以保留原来的文字排版吗？", "把背景改成蓝色"} {
		id := []string{"first", "second", "third"}[i]
		turn := map[string]any{"id": id, "model": "gemini-nano-banana-3", "mode": "generate", "prompt": prompt, "count": 1, "status": "queued", "referenceImages": []any{}, "images": []any{}}
		conversation["turns"] = append(util.AsMapSlice(conversation["turns"]), turn)
		conversation["updatedAt"] = util.NowISO()
		if _, _, err := app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{conversation}); err != nil {
			t.Fatal(err)
		}
		if response := request(id, prompt); response.Code != 200 {
			t.Fatalf("submit %s: %d %s", id, response.Code, response.Body.String())
		}
		var task map[string]any
		deadline := time.Now().Add(15 * time.Second)
		for time.Now().Before(deadline) {
			snapshot, err := app.tasks.ListTasksWithError(owner, []string{id + "-task"})
			if err != nil {
				t.Fatal(err)
			}
			items := util.AsMapSlice(snapshot["items"])
			if len(items) > 0 && (items[0]["status"] == "success" || items[0]["status"] == "error") {
				task = items[0]
				break
			}
			time.Sleep(10 * time.Millisecond)
		}
		if task == nil || task["status"] != "success" {
			t.Fatalf("native task failed: %#v", task)
		}
		images := []map[string]any{}
		for _, item := range util.AsMapSlice(task["data"]) {
			native := util.StringMap(item["gemini_context"])
			if len(native) == 0 {
				t.Fatal("native response context was not retained")
			}
			if i != 1 {
				parts := util.AsMapSlice(util.StringMap(native["content"])["parts"])
				if parts[1]["inlineData"] != nil || !strings.HasPrefix(util.Clean(parts[1]["image_url"]), "/images/") {
					t.Fatalf("context duplicated image bytes instead of keeping local references: %#v", parts)
				}
			}
			status := "success"
			if task["output_type"] == "text" {
				status = "message"
			}
			images = append(images, map[string]any{"id": id + util.Clean(item["url"]), "taskId": task["id"], "status": status, "url": item["url"], "text_response": item["text_response"], "geminiContext": native})
		}
		turn["images"], turn["status"] = images, "success"
	}
	conversation["updatedAt"] = util.NowISO()
	if _, _, err := app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{conversation}); err != nil {
		t.Fatal(err)
	}
	if response := request("second", "可以保留原来的文字排版吗？"); response.Code != 200 || calls.Load() != 3 {
		t.Fatalf("retry resubmitted or included future turns: status=%d calls=%d body=%s", response.Code, calls.Load(), response.Body.String())
	}
	foreign := map[string]any{"model": "gemini-nano-banana-3", "frontend_conversation_id": "native", "frontend_turn_id": "third", "gemini_contents": []map[string]any{{"role": "model"}}}
	if err := app.prepareGeminiImageConversation(context.Background(), service.Identity{OwnerID: "another-owner"}, foreign); err == nil || foreign["gemini_contents"] != nil {
		t.Fatalf("foreign conversation or forged native content accepted: %v %#v", err, foreign)
	}
}

func TestGeminiComparisonUsesOnlySelectedModelHistory(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	owner := *app.auth.Authenticate(adminSessionToken(t, app))
	const native = "gemini-nano-banana-3"
	const primary = "gpt-image-2.6-sunburst"
	targets := []map[string]any{{"model": primary}, {"model": native}}
	turns := []map[string]any{
		{"id": "batch", "model": primary, "imageTargets": targets, "mode": "generate", "images": []map[string]any{
			{"id": "other", "status": "success", "model": primary},
			{"id": "only-native", "status": "message", "model": native, "geminiContext": map[string]any{"prompt": "test", "content": map[string]any{"role": "model", "parts": []map[string]any{{"text": "native"}}}}},
		}},
		{"id": "next", "model": primary, "imageTargets": targets, "mode": "generate"},
	}
	if _, _, err := app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{{"id": "comparison", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": turns}}); err != nil {
		t.Fatal(err)
	}
	body := map[string]any{"model": native, "frontend_conversation_id": "comparison", "frontend_turn_id": "next"}
	if err := app.prepareGeminiImageConversation(context.Background(), owner, body); err != nil {
		t.Fatal(err)
	}
	history, ok := body[geminiConversationContextKey].(geminiImageConversation)
	if !ok || len(history.Contents) != 2 || !strings.Contains(agentJSONValue(history.Contents), "native") {
		t.Fatalf("unexpected history %v", history)
	}
}
