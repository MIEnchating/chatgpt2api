package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"chatgpt2api/internal/config"
	"chatgpt2api/internal/model"
	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/service"
	"chatgpt2api/internal/util"
)

func TestNativeChatTransportHeadersStreamsAndUsage(t *testing.T) {
	for _, mode := range []string{"messages", "gemini"} {
		for _, stream := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/%v", mode, stream), func(t *testing.T) {
				app := newTestApp(t)
				defer app.Close()
				upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					header := "x-api-key"
					path := "/v1/messages"
					if mode == "gemini" {
						header = "x-goog-api-key"
						path = "/v1beta/models/native:generateContent"
						if stream {
							path = "/v1beta/models/native:streamGenerateContent"
						}
					}
					if r.URL.Path != path || r.Header.Get(header) != "test-key" || r.Header.Get("Authorization") != "" {
						t.Errorf("invalid native transport %s %s", r.URL.Path, r.Header.Get(header))
					}
					if mode == "messages" && r.Header.Get("anthropic-version") != "2023-06-01" {
						t.Error("missing Anthropic version")
					}
					var body map[string]any
					_ = json.NewDecoder(r.Body).Decode(&body)
					for _, key := range []string{"api_key", "api_mode", "call_method_id", "relay_token_name", "reasoning_enabled", "prompt_cache_key", "owner_id"} {
						if _, ok := body[key]; ok {
							t.Errorf("metadata leaked: %s", key)
						}
					}
					if stream {
						w.Header().Set("Content-Type", "text/event-stream")
						events := []string{`{"type":"message_start","message":{"usage":{"input_tokens":10,"cache_read_input_tokens":5}}}`, `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`, `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hello"}}`, `{"type":"content_block_stop","index":0}`, `{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}`, `{"type":"message_stop"}`}
						if mode == "gemini" {
							events = []string{`{"candidates":[{"content":{"parts":[{"text":"hello"}]}}]}`, `{"candidates":[{"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":15,"candidatesTokenCount":2,"totalTokenCount":17}}`}
						}
						for _, event := range events {
							fmt.Fprintf(w, "data: %s\n\n", event)
						}
						return
					}
					if mode == "messages" {
						fmt.Fprint(w, `{"content":[{"type":"text","text":"hello"}],"stop_reason":"end_turn","usage":{"input_tokens":10,"cache_read_input_tokens":5,"output_tokens":2}}`)
					} else {
						fmt.Fprint(w, `{"candidates":[{"content":{"parts":[{"text":"hello"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":15,"candidatesTokenCount":2,"totalTokenCount":17}}`)
					}
				}))
				defer upstream.Close()
				setTestRelayURL(t, app, upstream.URL)
				var progress strings.Builder
				result, err := app.executeChatTaskRequest(context.Background(), map[string]any{"api_key": "test-key", "api_mode": mode, "model": "native", "stream": stream, "reasoning_enabled": false, "prompt_cache_key": "do-not-forward", "messages": []map[string]any{{"role": "user", "content": "hi"}}, service.TextOutputCallbackPayloadKey: func(text string) { progress.Reset(); progress.WriteString(text) }})
				if err != nil {
					t.Fatal(err)
				}
				data := chatCompletionTaskData(result)
				usage := service.AgentModelUsage(util.StringMap(data["usage"]), false)
				if data["text_response"] != "hello" || usage["input_tokens"] != 15 || usage["output_tokens"] != 2 || usage["total_tokens"] != 17 {
					t.Fatalf("%#v %#v", data, usage)
				}
				if stream && progress.String() != "hello" {
					t.Fatal("stream progress lost")
				}
			})
		}
	}
}
func TestCustomCallMethodResolvesOnServer(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	methods := model.ModelCallMethods{Definitions: []model.ModelCallMethod{{ID: "custom:messages", Name: "Native", Kind: "text", Protocol: "messages", Path: "/v1/provider/messages"}}, TextModels: map[string]string{"native": "custom:messages"}}
	if _, err := app.config.Update(map[string]any{"model_call_methods": methods}); err != nil {
		t.Fatal(err)
	}
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/provider/messages" {
			t.Error(r.URL.Path)
		}
		fmt.Fprint(w, `{"content":[{"type":"text","text":"bound"}],"stop_reason":"end_turn"}`)
	}))
	defer upstream.Close()
	setTestRelayURL(t, app, upstream.URL)
	payload := map[string]any{"api_key": "test-key", "model": "native", "messages": []map[string]any{{"role": "user", "content": "hi"}}}
	result, err := app.executeChatTaskRequest(context.Background(), payload)
	if err != nil || chatCompletionTaskData(result)["text_response"] != "bound" {
		t.Fatalf("%v %v", result, err)
	}
	payload["call_method_id"] = "custom:missing"
	if _, err = app.executeChatTaskRequest(context.Background(), payload); err == nil {
		t.Fatal("accepted unknown method")
	}
}

func TestCallMethodsAreAdministratorOnly(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	settings := model.ModelCallMethods{Definitions: []model.ModelCallMethod{{ID: "custom:private", Name: "Internal adapter", Kind: "text", Protocol: "messages", Path: "/v1/private/messages"}}, TextModels: map[string]string{"model": "custom:private"}}
	if _, err := app.config.Update(map[string]any{"model_call_methods": settings}); err != nil {
		t.Fatal(err)
	}
	role, err := app.auth.CreateRole(map[string]any{"name": "Delegated settings", "menu_paths": []string{"/settings"}, "api_permissions": []string{service.APIPermissionKey(http.MethodGet, "/api/settings"), service.APIPermissionKey(http.MethodPost, "/api/settings"), service.APIPermissionKey(http.MethodGet, "/api/model-config")}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = app.auth.CreatePasswordUser("call_operator", "Password123!", "Operator", util.Clean(role["id"]), true); err != nil {
		t.Fatal(err)
	}
	_, token, err := app.auth.LoginPassword("call_operator", "Password123!")
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/api/settings", "/api/model-config"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		setRequestAuthCookie(req, token)
		res := httptest.NewRecorder()
		app.Handler().ServeHTTP(res, req)
		if res.Code != 200 || strings.Contains(res.Body.String(), "model_call_methods") || strings.Contains(res.Body.String(), "/v1/private/messages") {
			t.Fatalf("%s %d %s", path, res.Code, res.Body.String())
		}
	}
	for _, key := range []string{"model_call_methods", "image_model_definitions", "model_capabilities", "model_groups", "text_models", "image_models", "video_models", "audio_models", "default_text_model"} {
		req := httptest.NewRequest(http.MethodPost, "/api/settings", strings.NewReader(fmt.Sprintf(`{"%s":null}`, key)))
		setRequestAuthCookie(req, token)
		res := httptest.NewRecorder()
		app.Handler().ServeHTTP(res, req)
		if res.Code != 403 {
			t.Fatalf("user modified %s: %d %s", key, res.Code, res.Body.String())
		}
	}
	reqSave := httptest.NewRequest(http.MethodPost, "/api/settings", strings.NewReader(`{"app_title":"Delegated title"}`))
	setRequestAuthCookie(reqSave, token)
	saved := httptest.NewRecorder()
	app.Handler().ServeHTTP(saved, reqSave)
	if saved.Code != http.StatusOK || strings.Contains(saved.Body.String(), "model_call_methods") {
		t.Fatalf("delegated unrelated settings: %d %s", saved.Code, saved.Body.String())
	}
	req := httptest.NewRequest(http.MethodGet, "/api/model-config", nil)
	setRequestAuthCookie(req, adminSessionToken(t, app))
	res := httptest.NewRecorder()
	app.Handler().ServeHTTP(res, req)
	if res.Code != 200 || !strings.Contains(res.Body.String(), "/v1/private/messages") {
		t.Fatalf("admin config: %d %s", res.Code, res.Body.String())
	}
	if app.config.ModelCallMethods().TextModels["model"] != "custom:private" {
		t.Fatal("rejected requests changed adapter")
	}
}

func TestUserProtocolOverridesUseAdministratorModelBinding(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"model_call_methods": model.ModelCallMethods{Definitions: []model.ModelCallMethod{}, TextModels: map[string]string{"model": "text-messages"}}}); err != nil {
		t.Fatal(err)
	}
	user := service.Identity{ID: "user", Role: service.AuthRoleUser}
	req := service.CanvasAgentRequest{Model: "model", APIMode: "chat", CallMethodID: "text-chat", ReasoningEffort: "high", Reasoning: true}
	app.applyUserAgentCallMethod(user, &req)
	if req.APIMode != "messages" || req.CallMethodID != "text-messages" || req.ReasoningEffort != "" || req.Reasoning {
		t.Fatalf("user overrode binding: %#v", req)
	}
	payload := map[string]any{"model": "model", "api_mode": "chat", "call_method_id": "custom:forged", "reasoning_effort": "high"}
	app.applyUserTextCallMethod(user, payload, "chat")
	if payload["api_mode"] != "messages" || payload["call_method_id"] != "text-messages" || payload["reasoning_effort"] != nil {
		t.Fatal(payload)
	}
	original := service.CanvasAgentRequest{Model: "model", APIMode: "gemini", CallMethodID: "text-gemini"}
	req = original
	app.applyUserAgentCallMethod(service.Identity{Role: service.AuthRoleAdmin}, &req)
	if req.APIMode != original.APIMode || req.CallMethodID != original.CallMethodID {
		t.Fatal("admin override lost")
	}
	payload = map[string]any{"model": "unbound", "api_mode": "gemini", "call_method_id": "text-gemini"}
	app.applyUserTextCallMethod(user, payload, "responses")
	if payload["api_mode"] != "responses" || payload["call_method_id"] != nil {
		t.Fatal(payload)
	}
}

func TestUserTextReasoningPreferenceAppliesWhenModelSupportsIt(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	user := service.Identity{ID: "reasoning-user", Role: service.AuthRoleUser}
	preferences, err := app.imagePreferences.Preferences(identityScope(user))
	if err != nil {
		t.Fatal(err)
	}
	preferences.DefaultTextReasoningEffort = "high"
	if _, err := app.imagePreferences.UpdateProfile(identityScope(user), preferences, nil, nil); err != nil {
		t.Fatal(err)
	}

	for _, test := range []struct {
		model string
		mode  string
		want  string
	}{
		{model: "gpt-6.3-astra", mode: "responses", want: "high"},
		{model: "claude-sonnet-4-6", mode: "messages", want: "high"},
		{model: "gemini-3-pro-preview", mode: "gemini", want: "high"},
		{model: "gpt-5", mode: "messages"},
		{model: "grok-4.3", mode: "chat", want: "none"},
		{model: "unknown-custom-model", mode: "chat"},
	} {
		payload := map[string]any{"model": test.model}
		app.applyUserTextCallMethod(user, payload, test.mode)
		if err := app.applyTextReasoningPreference(user, payload, model.ModelCallMethod{}); err != nil {
			t.Fatal(err)
		}
		if got := util.Clean(payload["reasoning_effort"]); got != test.want {
			t.Errorf("%s/%s reasoning_effort = %q, want %q", test.model, test.mode, got, test.want)
		}
	}

	for _, tc := range []struct{ model, want string }{{"grok-4.3", "none"}, {"gpt-6.1-sol", "low"}, {"gpt-5", "minimal"}, {"unknown", ""}} {
		empty := map[string]any{"model": tc.model, "api_mode": "chat"}
		if err := app.applyTextReasoningPreference(service.Identity{ID: "no-prefs"}, empty, model.ModelCallMethod{}); err != nil || util.Clean(empty["reasoning_effort"]) != tc.want {
			t.Errorf("first effort for %s: %v, %v", tc.model, empty, err)
		}
	}
	payload := map[string]any{"model": "gpt-6.3-astra", "reasoning_effort": "medium"}
	app.applyUserTextCallMethod(user, payload, "responses")
	if err := app.applyTextReasoningPreference(user, payload, model.ModelCallMethod{}); err != nil {
		t.Fatal(err)
	}
	if payload["reasoning_effort"] != "medium" {
		t.Fatalf("explicit request effort was replaced: %#v", payload)
	}
}

func TestGroupedTextTransportAppliesToNewModelsAndUserRequests(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	settings := model.ModelCallMethods{Definitions: []model.ModelCallMethod{}, TextModels: map[string]string{}, TextGroups: map[string]string{"CLAUDE": "text-messages"}}
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/messages" || r.Header.Get("x-api-key") != "test-key" {
			t.Errorf("wrong grouped transport: %s", r.URL.Path)
		}
		fmt.Fprint(w, `{"content":[{"type":"text","text":"group reply"}],"stop_reason":"end_turn"}`)
	}))
	defer upstream.Close()
	if _, err := app.config.Update(map[string]any{"model_call_methods": settings, "relay_base_url": upstream.URL}); err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{"model": "claude-future-model", "api_key": "test-key", "api_mode": "chat", "call_method_id": "text-chat", "messages": []map[string]any{{"role": "user", "content": "hi"}}}
	app.applyUserTextCallMethod(service.Identity{Role: service.AuthRoleUser}, payload, "chat")
	result, err := app.executeChatTaskRequest(context.Background(), payload)
	if err != nil || chatCompletionTaskData(result)["text_response"] != "group reply" {
		t.Fatalf("%v %v", result, err)
	}
}

func TestGroupedReasoningProfiles(t *testing.T) {
	method := model.ModelCallMethod{ID: "custom:xai", Kind: "text", Name: "XAI", Protocol: "responses", Path: "/v1/responses", ReasoningModel: "grok-4.3"}
	methods := model.ModelCallMethods{Definitions: []model.ModelCallMethod{method}, TextGroups: map[string]string{"GROK": method.ID}, TextModels: map[string]string{"grok-direct": "text-chat"}}
	for name, expected := range map[string][]string{"grok-alias": {"none", "low", "medium"}, "grok-4.7": {"low", "medium", "high", "xhigh"}, "grok-direct": nil} {
		if got := textReasoningEfforts(name, "chat", methods, config.ModelGroups{}); !slices.Equal(got, expected) {
			t.Errorf("%s: %v", name, got)
		}
	}
	if err := model.ValidateModelCallMethod(method); err != nil {
		t.Fatal(err)
	}
	bad := method
	bad.Protocol = "gemini"
	if model.ValidateModelCallMethod(bad) == nil {
		t.Fatal("accepted incompatible profile")
	}
	payload := map[string]any{"model": "grok-alias", "api_mode": "responses", "reasoning_effort": "medium"}
	_, body, err := protocol.ChatTaskRequest(method, payload)
	if err != nil || body["model"] != "grok-alias" || util.StringMap(body["reasoning"])["effort"] != "medium" || util.StringMap(body["reasoning"])["summary"] != nil {
		t.Fatal(body, err)
	}
	payload["reasoning_effort"] = "high"
	if _, _, err = protocol.ChatTaskRequest(method, payload); err == nil {
		t.Fatal("accepted unsupported effort")
	}
}
