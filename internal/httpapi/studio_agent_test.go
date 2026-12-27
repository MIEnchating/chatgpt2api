package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/service"
	"chatgpt2api/internal/storage"
	"chatgpt2api/internal/util"
	"chatgpt2api/internal/videocontract"
)

func TestStudioAgentAdjustsParametersGeneratesAndResumesWithoutDuplicatePayment(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"text_models": []string{"gpt-6.3-astra"}, "image_models": []string{"gpt-image-2.6-sunburst"}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	var pixels bytes.Buffer
	_ = png.Encode(&pixels, image.NewRGBA(image.Rect(0, 0, 2, 2)))
	encoded := base64.StdEncoding.EncodeToString(pixels.Bytes())
	var modelCalls, mediaCalls atomic.Int32
	var taskID, partialRequest atomic.Value
	interrupt := atomic.Bool{}
	interrupt.Store(true)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/images/generations" {
			mediaCalls.Add(1)
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			if r.Header.Get("Authorization") != "Bearer studio-image-secret" || body["model"] != "gpt-image-2.6-sunburst" {
				t.Error("media request did not use the selected image channel and model")
			}
			if body["prompt"] != "保持色调\n\n海边产品海报" || body["size"] != "1536x1024" || body["quality"] != "high" || body["n"] != float64(1) {
				t.Errorf("adjusted parameters lost: %v", body)
			}
			util.WriteJSON(w, 200, map[string]any{"data": []map[string]any{{"b64_json": encoded}}})
			return
		}
		if r.URL.Path != "/v1/chat/completions" {
			http.NotFound(w, r)
			return
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if r.Header.Get("Authorization") != "Bearer studio-test-secret" || body["model"] != "gpt-6.3-astra" {
			t.Error("planning request did not use the selected text channel and model")
		}
		if body["reasoning_effort"] != "xhigh" {
			t.Errorf("studio agent lost explicit effort: %v", body["reasoning_effort"])
		}
		for _, tool := range util.AsMapSlice(body["tools"]) {
			if tool["type"] != "function" {
				t.Errorf("unexpected native tool on the text channel: %v", tool["type"])
			}
		}
		messages := util.AsMapSlice(body["messages"])
		for _, message := range messages {
			if message["role"] == "tool" && message["name"] == "generate_image" {
				var output map[string]any
				_ = json.Unmarshal([]byte(util.Clean(message["content"])), &output)
				if tasks := util.AsMapSlice(output["tasks"]); len(tasks) > 0 {
					taskID.Store(util.Clean(tasks[0]["id"]))
				}
			}
		}
		call := modelCalls.Add(1)
		if call == 4 {
			partialRequest.Store(agentJSONValue(body))
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprint(w, `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"studio-call-4","type":"function","function":{"name":"generate_image","arguments":"{\"prompt\":\""}}]},"finish_reason":null}]}`+"\n\n")
			w.(http.Flusher).Flush()
			return
		}
		if call == 5 {
			if agentJSONValue(body) != partialRequest.Load() || mediaCalls.Load() != 0 {
				t.Error("interrupted tool arguments changed the retried model request or submitted media")
			}
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprint(w, `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"studio-call-4","type":"function","function":{"name":"generate_image","arguments":"{\"prompt\":\""}}]},"finish_reason":null}]}`+"\n\n")
			fmt.Fprint(w, `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"海边产品海报\",\"reference_ids\":[]}"}}]},"finish_reason":null}]}`+"\n\n")
			fmt.Fprint(w, `data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`+"\n\ndata: [DONE]\n\n")
			return
		}
		if call > 5 {
			call--
		}
		name, args := "get_history", map[string]any{}
		switch call {
		case 1:
		case 2:
			name = "get_generation_config"
		case 3:
			name, args = "set_generation_parameters", map[string]any{"parameters": map[string]any{"size": "1536x1024", "quality": "high", "n": 1}}
		default:
			if interrupt.Load() {
				util.WriteError(w, 400, "simulated model interruption")
				return
			}
			if call == 6 {
				name, args = "get_generation_task", map[string]any{"task_id": taskID.Load()}
			} else {
				name, args = "finish_task", map[string]any{"text": "已完成横版海报"}
			}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		chunk := map[string]any{"choices": []map[string]any{{"delta": map[string]any{"tool_calls": []map[string]any{{"index": 0, "id": fmt.Sprintf("studio-call-%d", call), "type": "function", "function": map[string]any{"name": name, "arguments": agentJSONValue(args)}}}}, "finish_reason": "tool_calls"}}}
		fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", agentJSONValue(chunk))
	}))
	defer upstream.Close()
	externalWorkflowTestClient(app, upstream)
	textConfig, err := app.customRelayConfigs.Create(identityScope(owner), "text", "test text", "http://studio-model.example", "studio-test-secret", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	imageConfig, err := app.customRelayConfigs.Create(identityScope(owner), "image", "test image", "http://studio-model.example", "studio-image-secret", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	turn := map[string]any{"id": "turn", "prompt": "横版海报", "imageSystemPrompt": "保持色调", "model": "gpt-image-2.6-sunburst", "mode": "generate", "count": 1, "size": "1024x1024", "apiMode": "images", "tokenName": imageConfig.TokenName, "referenceImages": []any{}, "images": []any{}, "status": "queued", "studioAgent": map[string]any{"runId": "turn-agent"}}
	conversation := map[string]any{"id": "conversation", "title": "test", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": []any{turn}, "composerMode": "image"}
	if _, _, err = app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{conversation}); err != nil {
		t.Fatal(err)
	}
	request := func(method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		setRequestAuthCookie(r, token)
		w := httptest.NewRecorder()
		app.Handler().ServeHTTP(w, r)
		return w
	}
	body := agentJSONValue(studioAgentInput{ConversationID: "conversation", TurnID: "turn", RunID: "turn-agent", Model: "gpt-6.3-astra", ReasoningEffort: "xhigh", TokenName: textConfig.TokenName})
	if response := request("POST", "/api/creation-tasks/agent", body); response.Code != 200 {
		t.Fatalf("start: %d %s", response.Code, response.Body.String())
	}
	wait := func() service.AgentExecution {
		t.Helper()
		deadline := time.Now().Add(25 * time.Second)
		for time.Now().Before(deadline) {
			run, err := app.agentExecutions.Snapshot(owner, "turn-agent", "studio")
			if err != nil {
				t.Fatal(err)
			}
			if run.Status != "running" {
				return run
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatal("Agent did not settle")
		return service.AgentExecution{}
	}
	run := wait()
	if run.Status != "error" || mediaCalls.Load() != 1 {
		t.Fatalf("interrupted run=%+v media=%d", run, mediaCalls.Load())
	}
	if modelCalls.Load() != 6 || !strings.Contains(agentJSONValue(run.Events), `"stage":"retrying"`) {
		t.Fatalf("partial model stream did not retry as expected: model=%d events=%v", modelCalls.Load(), run.Events)
	}
	public := request("GET", "/api/agent-runs?id=turn-agent", "").Body.String()
	for _, secret := range []string{"studio-test-secret", "studio-image-secret", "frozen_task_credential", "\"sdk\"", "\"receipts\""} {
		if strings.Contains(public, secret) {
			t.Fatalf("private state leaked: %s", secret)
		}
	}
	interrupt.Store(false)
	if response := request("POST", "/api/agent-runs?id=turn-agent", ""); response.Code != 200 {
		t.Fatalf("resume: %s", response.Body.String())
	}
	run = wait()
	if run.Status != "success" || mediaCalls.Load() != 1 {
		t.Fatalf("resumed run=%+v media=%d", run, mediaCalls.Load())
	}
	if response := request("POST", "/api/creation-tasks/agent", body); response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	if mediaCalls.Load() != 1 {
		t.Fatal("repeated start submitted new paid media")
	}
	_, otherToken := createPasswordUserSession(t, app, "studio-other", "", "Other")
	r := httptest.NewRequest("POST", "/api/creation-tasks/agent", strings.NewReader(body))
	setRequestAuthCookie(r, otherToken)
	w := httptest.NewRecorder()
	app.Handler().ServeHTTP(w, r)
	if w.Code != 404 && w.Code != 403 {
		t.Fatalf("conversation owner isolation: %d %s", w.Code, w.Body.String())
	}
}

func TestStudioVideoRejectsSmartGeneration(t *testing.T) {
	for _, tool := range studioAgentTools() {
		if util.StringMap(tool["function"])["name"] == "generate_video" {
			t.Fatal("studio advertised video generation")
		}
	}
	app := newTestApp(t)
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"text_models": []string{"studio-text"}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	turn := map[string]any{"id": "video", "model": "seedance2.0", "mode": "video", "studioAgent": map[string]any{"runId": "video-agent"}}
	conversation := map[string]any{"id": "mixed", "composerMode": "image", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": []map[string]any{turn}}
	if _, _, err := app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{conversation}); err != nil {
		t.Fatal(err)
	}
	input := studioAgentInput{ConversationID: "mixed", TurnID: "video", RunID: "video-agent", Model: "studio-text"}
	r := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/agent", strings.NewReader(agentJSONValue(input)))
	setRequestAuthCookie(r, token)
	w := httptest.NewRecorder()
	app.Handler().ServeHTTP(w, r)
	if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), "视频") {
		t.Fatalf("video started an Agent: %d %s", w.Code, w.Body.String())
	}
}

func TestStudioGoogleImageUsesNativeConversationInsteadOfAgent(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"text_models": []string{"studio-text"}, "image_models": []string{"gemini-nano-banana-3"}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	turn := map[string]any{"id": "turn", "model": "gemini-nano-banana-3", "mode": "generate", "studioAgent": map[string]any{"runId": "turn-agent"}}
	if _, _, err := app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{{"id": "google", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": []map[string]any{turn}}}); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/agent", strings.NewReader(agentJSONValue(studioAgentInput{ConversationID: "google", TurnID: "turn", RunID: "turn-agent", Model: "studio-text"})))
	setRequestAuthCookie(r, token)
	w := httptest.NewRecorder()
	app.Handler().ServeHTTP(w, r)
	if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), "原生多轮") {
		t.Fatalf("Google started a text Agent: %d %s", w.Code, w.Body.String())
	}
}

func TestStudioAgentReadsConversationAssetAndSubmitsEdit(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"text_models": []string{"studio-text"}, "image_models": []string{"gpt-image-2.6-sunburst"}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	asset := uploadHTTPTestConversationAssets(t, app, token, 1, true).Items[0]
	var pixels bytes.Buffer
	if err := encodeHTTPTestPNG(&pixels); err != nil {
		t.Fatal(err)
	}
	encoded := base64.StdEncoding.EncodeToString(pixels.Bytes())
	var modelCalls, mediaCalls atomic.Int32
	var taskID atomic.Value
	var sawVisual atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/images/edits" {
			mediaCalls.Add(1)
			if err := r.ParseMultipartForm(1 << 20); err != nil {
				t.Error(err)
				util.WriteError(w, 400, "invalid multipart body")
				return
			}
			defer r.MultipartForm.RemoveAll()
			count := 0
			for _, files := range r.MultipartForm.File {
				for _, file := range files {
					count++
					reader, err := file.Open()
					if err != nil {
						t.Error(err)
						continue
					}
					data, err := io.ReadAll(reader)
					reader.Close()
					if err != nil || !bytes.Equal(data, pixels.Bytes()) {
						t.Error("edit did not receive the uploaded conversation image")
					}
				}
			}
			if count != 1 {
				t.Errorf("edit received %d files, want one reference image", count)
			}
			util.WriteJSON(w, 200, map[string]any{"data": []map[string]any{{"b64_json": encoded}}})
			return
		}
		if r.URL.Path != "/v1/chat/completions" {
			t.Errorf("unexpected request: %s", r.URL.Path)
			http.NotFound(w, r)
			return
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		for _, message := range util.AsMapSlice(body["messages"]) {
			for _, part := range util.AsMapSlice(message["content"]) {
				if part["type"] == "image_url" && util.StringMap(part["image_url"])["url"] == "data:image/png;base64,"+encoded {
					sawVisual.Store(true)
				}
			}
			if message["role"] == "tool" && message["name"] == "edit_image" {
				var output map[string]any
				_ = json.Unmarshal([]byte(util.Clean(message["content"])), &output)
				if tasks := util.AsMapSlice(output["tasks"]); len(tasks) > 0 {
					taskID.Store(util.Clean(tasks[0]["id"]))
				}
			}
		}
		call := modelCalls.Add(1)
		name, args := "get_history", map[string]any{}
		switch call {
		case 1:
		case 2:
			name = "get_generation_config"
		case 3, 4, 5:
			name, args = "read_image", map[string]any{"reference_id": "turn-reference-1"}
		case 6:
			messages := util.AsMapSlice(body["messages"])
			if !strings.Contains(agentJSONValue(messages), "repeatedReadReminder") {
				t.Error("third identical image read did not remind the model")
			}
			name, args = "edit_image", map[string]any{"prompt": "Make this image a cartoon", "reference_ids": []string{"turn-reference-1"}}
		case 7:
			name, args = "get_generation_task", map[string]any{"task_id": taskID.Load()}
		default:
			name, args = "finish_task", map[string]any{"text": "已完成卡通图"}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		chunk := map[string]any{"choices": []map[string]any{{"delta": map[string]any{"tool_calls": []map[string]any{{"index": 0, "id": fmt.Sprintf("asset-call-%d", call), "type": "function", "function": map[string]any{"name": name, "arguments": agentJSONValue(args)}}}}, "finish_reason": "tool_calls"}}}
		fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", agentJSONValue(chunk))
	}))
	defer upstream.Close()
	externalWorkflowTestClient(app, upstream)
	textConfig, err := app.customRelayConfigs.Create(identityScope(owner), "text", "text", "http://studio-model.example", "test-text-key", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	imageConfig, err := app.customRelayConfigs.Create(identityScope(owner), "image", "image", "http://studio-model.example", "test-image-key", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	turn := map[string]any{"id": "turn", "prompt": "Make a cartoon", "model": "gpt-image-2.6-sunburst", "mode": "image", "count": 1, "size": "1024x1024", "apiMode": "images", "tokenName": imageConfig.TokenName, "referenceImages": []any{map[string]any{"name": asset.Name, "type": asset.Type, "dataUrl": asset.DataURL}}, "images": []any{}, "status": "queued", "studioAgent": map[string]any{"runId": "turn-agent"}}
	conversation := map[string]any{"id": "conversation", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": []any{turn}, "composerMode": "image"}
	if _, _, err := app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{conversation}); err != nil {
		t.Fatal(err)
	}
	body := agentJSONValue(studioAgentInput{ConversationID: "conversation", TurnID: "turn", RunID: "turn-agent", Model: "studio-text", TokenName: textConfig.TokenName})
	req := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/agent", strings.NewReader(body))
	setRequestAuthCookie(req, token)
	response := httptest.NewRecorder()
	app.Handler().ServeHTTP(response, req)
	if response.Code != 200 {
		t.Fatalf("start: %d %s", response.Code, response.Body.String())
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	run, err := app.waitAgentExecution(ctx, owner, "turn-agent", nil)
	if err != nil || run.Status != "success" || mediaCalls.Load() != 1 || !sawVisual.Load() {
		t.Fatalf("run=%+v err=%v media=%d visual=%v", run, err, mediaCalls.Load(), sawVisual.Load())
	}
	for _, event := range run.Events {
		if event["status"] == "error" {
			t.Errorf("tool failed: %#v", event)
		}
	}
}

func TestStudioAgentRejectsOtherMediaToolsBeforeSubmitting(t *testing.T) {
	for _, scenario := range []struct{ mode, wrongTool, tool string }{
		{"generate", "generate_video", "generate_image"},
		{"image", "generate_video", "edit_image"},
		{"edit", "generate_video", "edit_image"},
	} {
		t.Run(scenario.mode+"/"+scenario.wrongTool, func(t *testing.T) {
			app := newTestApp(t)
			defer app.Close()
			if _, err := app.config.Update(map[string]any{"text_models": []string{"studio-text"}, "image_models": []string{"gpt-image-2.6-sunburst"}}); err != nil {
				t.Fatal(err)
			}
			token := adminSessionToken(t, app)
			owner := *app.auth.Authenticate(token)
			var pixels bytes.Buffer
			if err := encodeHTTPTestPNG(&pixels); err != nil {
				t.Fatal(err)
			}
			var modelCalls, imageCalls, videoCalls atomic.Int32
			var taskID atomic.Value
			mediaType, model, prompt := "image", "gpt-image-2.6-sunburst", "只生成一张海边海报图片，不要视频"
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.Method + " " + r.URL.Path {
				case "POST /v1/images/generations", "POST /v1/images/edits":
					imageCalls.Add(1)
					util.WriteJSON(w, 200, map[string]any{"data": []map[string]any{{"b64_json": base64.StdEncoding.EncodeToString(pixels.Bytes())}}})
					return
				case "POST /v1/videos":
					videoCalls.Add(1)
					util.WriteJSON(w, 200, map[string]any{"id": "media-video", "status": "queued"})
					return
				case "POST /v1/chat/completions":
				default:
					t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
					http.NotFound(w, r)
					return
				}
				var body map[string]any
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
					return
				}
				for _, message := range util.AsMapSlice(body["messages"]) {
					if message["role"] != "tool" {
						continue
					}
					var output map[string]any
					_ = json.Unmarshal([]byte(util.Clean(message["content"])), &output)
					switch message["name"] {
					case "get_generation_config":
						if output["media_type"] != mediaType {
							t.Errorf("model was not told current media type: got %v, want %s", output["media_type"], mediaType)
						}
					case scenario.wrongTool:
						if output["ok"] != false || output["code"] != "dependency_failed" || !strings.Contains(util.Clean(output["message"]), "未知业务工具") {
							t.Errorf("wrong media tool was not explicitly rejected: %#v", output)
						}
					case scenario.tool:
						if tasks := util.AsMapSlice(output["tasks"]); len(tasks) == 1 {
							taskID.Store(util.Clean(tasks[0]["id"]))
						}
					}
				}
				call := modelCalls.Add(1)
				name, args := "get_history", map[string]any{}
				switch call {
				case 1:
				case 2:
					name = "get_generation_config"
				case 3:
					name, args = scenario.wrongTool, map[string]any{"prompt": prompt, "reference_ids": []string{}}
				case 4:
					if imageCalls.Load() != 0 || videoCalls.Load() != 0 {
						t.Error("wrong media tool caused an upstream submission")
					}
					refs := []string{}
					if scenario.tool == "edit_image" {
						refs = append(refs, "turn-reference-1")
					}
					name, args = scenario.tool, map[string]any{"prompt": prompt, "reference_ids": refs}
				case 5:
					name, args = "get_generation_task", map[string]any{"task_id": taskID.Load()}
				default:
					name, args = "finish_task", map[string]any{"text": "已按请求完成"}
				}
				w.Header().Set("Content-Type", "text/event-stream")
				chunk := map[string]any{"choices": []map[string]any{{"delta": map[string]any{"tool_calls": []map[string]any{{"index": 0, "id": fmt.Sprintf("media-call-%d", call), "type": "function", "function": map[string]any{"name": name, "arguments": agentJSONValue(args)}}}}, "finish_reason": "tool_calls"}}}
				fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", agentJSONValue(chunk))
			}))
			defer upstream.Close()
			externalWorkflowTestClient(app, upstream)
			textConfig, err := app.customRelayConfigs.Create(identityScope(owner), "text", "text", "http://studio-model.example", "test-text-key", "openai", "")
			if err != nil {
				t.Fatal(err)
			}
			mediaConfig, err := app.customRelayConfigs.Create(identityScope(owner), mediaType, "media", "http://studio-model.example", "test-media-key", "openai", "")
			if err != nil {
				t.Fatal(err)
			}
			turn := map[string]any{"id": "turn", "prompt": prompt, "model": model, "mode": scenario.mode, "count": 1, "size": "1024x1024", "apiMode": "images", "tokenName": mediaConfig.TokenName, "referenceImages": []any{}, "images": []any{}, "status": "queued", "studioAgent": map[string]any{"runId": "turn-agent"}}
			if scenario.tool == "edit_image" {
				asset := uploadHTTPTestConversationAssets(t, app, token, 1, true).Items[0]
				turn["referenceImages"] = []any{map[string]any{"name": asset.Name, "type": asset.Type, "dataUrl": asset.DataURL}}
			}
			conversation := map[string]any{"id": "conversation", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": []any{turn}, "composerMode": mediaType}
			if _, _, err := app.history.MergeWithAcknowledgementsMinimal(context.Background(), identityScope(owner), []map[string]any{conversation}); err != nil {
				t.Fatal(err)
			}
			if _, err := app.agentExecutions.Start(owner, "turn-agent", "studio", studioAgentInput{ConversationID: "conversation", TurnID: "turn", RunID: "turn-agent", Model: "studio-text", TokenName: textConfig.TokenName}); err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
			defer cancel()
			run, err := app.waitAgentExecution(ctx, owner, "turn-agent", nil)
			if err != nil || run.Status != "success" {
				t.Fatalf("run status=%s error=%v events=%v", run.Status, err, run.Events)
			}
			if imageCalls.Load() != 1 || videoCalls.Load() != 0 || len(util.AsMapSlice(util.StringMap(run.Result)["tasks"])) != 1 {
				t.Fatalf("image submissions=%d video submissions=%d result=%v", imageCalls.Load(), videoCalls.Load(), run.Result)
			}
		})
	}
}

func TestStudioHistoryExcludesFutureAndCurrentOutputsAndRetainsManualReferences(t *testing.T) {
	conversation := map[string]any{"turns": []any{
		map[string]any{"id": "old", "prompt": "red coat", "size": "9:16", "sizeSelection": map[string]any{"resolution": "2k"}, "count": 2, "imageSystemPrompt": "private", "tokenName": "secret", "images": []any{map[string]any{"status": "success", "url": "https://example.test/old.png"}}},
		map[string]any{"id": "now", "prompt": "change background", "referenceImages": []any{map[string]any{"dataUrl": "/api/files/owned/content"}}, "images": []any{map[string]any{"status": "success", "url": "https://example.test/current.png"}}},
		map[string]any{"id": "future", "prompt": "not visible"},
	}}
	history, refs := studioAgentHistory(conversation, "now", nil)
	previous := util.StringMap(history[0]["settings"])
	if previous["size"] != "9:16" || previous["image_resolution"] != "2k" || previous["n"] != 2 || history[1]["settings"] != nil || strings.Contains(agentJSONValue(history), "private") || strings.Contains(agentJSONValue(history), "secret") {
		t.Errorf("previous settings missing or not scoped: %v", history)
	}
	if len(history) != 2 || len(refs) != 2 || refs["now-reference-1"] != "/api/files/owned/content" || refs["old-result-1"] == "" {
		t.Fatalf("history=%v refs=%v", history, refs)
	}
}

func TestStudioParametersRejectInvalidCountsAndModelQuality(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	_, _ = app.config.Update(map[string]any{"image_models": []string{"gpt-image-2.6-sunburst"}})
	for _, changes := range []map[string]any{{"n": 0}, {"n": 1.5}, {"n": 16}, {"quality": "invented"}, {"quality": false}, {"size": "9999x9999"}, {"size": 1024}, {"output_compression": 101}, {"output_format": "exe"}} {
		settings := map[string]any{"model": "gpt-image-2.6-sunburst", "n": 1, "size": "1024x1024", "api_mode": "images"}
		for k, v := range changes {
			settings[k] = v
		}
		if err := app.validateStudioSettings(settings); err == nil {
			t.Fatalf("accepted invalid parameters: %v", changes)
		}
	}
}

func TestStudioAgentParameterPatchPreservesOtherControls(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	saved := map[string]any{"model": "gpt-image-2.6-sunburst", "size": "1024x1024", "stream": true, "partial_images": 2, "quality": "high"}
	next, err := app.patchStudioSettings(saved, map[string]any{"stream": false, "partial_images": 0})
	if err != nil || next["partial_images"] != 0 || next["size"] != "1024x1024" || next["stream"] != false || next["quality"] != "high" {
		t.Fatalf("partial update lost settings: %v, %v", next, err)
	}
	if saved["partial_images"] != 2 || saved["stream"] != true {
		t.Fatal("modified previous submission")
	}
	for _, patch := range []map[string]any{{"parameters": map[string]any{}}, {"model": "other"}, {"seconds": 4}, {"token_name": "other"}} {
		if _, err := app.patchStudioSettings(saved, patch); err == nil {
			t.Fatalf("accepted %v", patch)
		}
	}
}

func TestStudioDirectVideoPreservesParametersAndRejectsInvalidMaterial(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	t.Cleanup(func() { _ = protocol.ReplaceVideoContracts(protocol.DefaultVideoContracts()) })
	contract := newAPIExampleVideoContracts(t)["seedance2.0"]
	contract.Capability.Parameters = []protocol.VideoModelParameter{{Name: "seed", Label: "Seed", Field: "seed", Type: "integer"}}
	contract.Polling.IntervalSeconds = 1
	if _, _, err := app.videoContracts.Import([]videocontract.ImportedVideoModelContract{{Contract: contract, Enabled: true}}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.config.Update(map[string]any{"video_models": []string{"seedance2.0"}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	var submissions atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/videos":
			submissions.Add(1)
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body["prompt"] != "Night\n\nA boat" {
				t.Errorf("video system prompt lost: %v", body["prompt"])
			}
			if body["seconds"] != "8" && body["seconds"] != float64(8) {
				t.Errorf("duration lost: %#v", body)
			}
			if videoJSONPathValue(body, "metadata.generate_audio") != false || videoJSONPathValue(body, "metadata.watermark") != false {
				t.Errorf("explicit false lost: %#v", body)
			}
			if body["seed"] != float64(0) {
				t.Errorf("explicit zero lost: %#v", body)
			}
			util.WriteJSON(w, 200, map[string]any{"id": "studio-video", "status": "queued"})
		case "GET /v1/videos/studio-video":
			util.WriteJSON(w, 200, map[string]any{"id": "studio-video", "status": "completed"})
		case "GET /v1/videos/studio-video/content":
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("test-video-content"))
		default:
			t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	externalWorkflowTestClient(app, upstream)
	config, err := app.customRelayConfigs.Create(identityScope(owner), "video", "video", "http://studio-video.example", "studio-video-secret", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	settings := map[string]any{"model": "seedance2.0", "prompt": "Night\n\nA boat", "token_name": config.TokenName, "size": contract.Capability.DefaultSize, "seconds": 8, "generate_audio": false, "watermark": false, "parameters": map[string]any{"seed": 0}}
	submit := func(id string) *httptest.ResponseRecorder {
		settings["client_task_id"] = id
		req := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/video-generations", strings.NewReader(agentJSONValue(settings)))
		setRequestAuthCookie(req, token)
		w := httptest.NewRecorder()
		app.Handler().ServeHTTP(w, req)
		return w
	}
	response := submit("studio-video-paid")
	if response.Code != http.StatusOK {
		t.Fatal(response.Body.String())
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	item, err := service.WaitCanvasAgentTask(ctx, app.tasks, owner, "studio-video-paid", nil, nil)
	if err != nil || item["status"] != "success" || submissions.Load() != 1 {
		t.Fatalf("result=%#v err=%v calls=%d", item, err, submissions.Load())
	}
	if strings.Contains(response.Body.String(), "studio-video-secret") {
		t.Fatal("video response leaked the relay credential")
	}
	settings["first_frame_url"] = "/api/files/not-owned/content"
	if response := submit("studio-video-invalid"); response.Code != http.StatusOK {
		t.Fatalf("invalid material task not queued: %d %s", response.Code, response.Body.String())
	}
	invalid, err := service.WaitCanvasAgentTask(ctx, app.tasks, owner, "studio-video-invalid", nil, nil)
	if err == nil || invalid["status"] != "error" || !strings.Contains(err.Error(), "视频参考资产") {
		t.Fatalf("unexpected invalid video result: %v %v", invalid, err)
	}
	if submissions.Load() != 1 {
		t.Fatal("invalid material incurred a paid submission")
	}
}

type questionAckStore struct {
	storage.Backend
	storage.VersionedDocumentBackend
	stage string
	lost  atomic.Bool
}

func (b *questionAckStore) WriteVersionedJSON(ctx context.Context, name, version string, data json.RawMessage) (string, error) {
	next, err := b.VersionedDocumentBackend.WriteVersionedJSON(ctx, name, version, data)
	if err != nil || b.lost.Load() {
		return next, err
	}
	var saved struct {
		Receipts map[string]struct{ Done bool }
		SDK      service.AgentSDKSession
		Result   struct{ Question *studioAgentQuestion }
	}
	if json.Unmarshal(data, &saved) != nil {
		return next, nil
	}
	receipt, ok := saved.Receipts["ask-1"]
	if !ok {
		return next, nil
	}
	stage := "marker"
	if receipt.Done {
		stage = "receipt"
		var state struct{ Pending, History []json.RawMessage }
		if json.Unmarshal([]byte(saved.SDK.State), &state) == nil && len(state.Pending) == 0 && len(state.History) > 0 {
			stage = "checkpoint"
			if len(saved.SDK.Items) == len(state.History) {
				stage = "session"
			}
		}
	} else if saved.Result.Question == nil {
		stage = "business"
	}
	if b.stage == stage && b.lost.CompareAndSwap(false, true) {
		return "", errors.New("lost answer acknowledgement")
	}
	return next, nil
}

func TestStudioAgentQuestionBatchPausesAndResumesOnce(t *testing.T) {
	for _, stage := range []string{"normal", "marker", "business", "receipt", "checkpoint", "session"} {
		t.Run(stage, func(t *testing.T) { testStudioQuestionResume(t, stage) })
	}
}

func testStudioQuestionResume(t *testing.T, stage string) {
	t.Setenv("AGENT_MAX_CONCURRENT", "1")
	t.Setenv("AGENT_QUEUE_SIZE", "0")
	app := newTestApp(t)
	if stage != "normal" {
		store, err := app.config.StorageBackend()
		if err != nil {
			t.Fatal(err)
		}
		fault := &questionAckStore{Backend: store, VersionedDocumentBackend: store.(storage.VersionedDocumentBackend), stage: stage}
		app.agentExecutions.Close()
		app.agentExecutions = service.NewAgentExecutionService(t.Context(), fault)
		app.agentExecutions.Register("studio", app.executeStudioAgent)
	}
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"text_models": []string{"studio-text"}, "image_models": []string{"gpt-image-2.6-sunburst"}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	var calls atomic.Int32
	answer := "主题？\n城市\n\n风格？\n已跳过"
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		call := calls.Add(1)
		name, args := "ask_user_question", map[string]any{"text": "确认方向", "questions": []any{
			map[string]any{"question": "主题？", "options": []string{"城市", "自然"}},
			map[string]any{"question": "风格？", "options": []string{}},
		}}
		if call == 1 {
			if !strings.Contains(agentJSONValue(body["tools"]), `"questions"`) {
				t.Error("question batch schema missing")
			}
		} else {
			var output map[string]any
			deliveries := 0
			for _, msg := range util.AsMapSlice(body["messages"]) {
				if msg["role"] == "tool" && msg["name"] == name {
					deliveries++
					_ = json.Unmarshal([]byte(util.Clean(msg["content"])), &output)
				}
			}
			if deliveries != 1 || output["answer"] != answer {
				t.Errorf("unexpected answer %v", output)
			}
			name, args = "finish_task", map[string]any{"text": "已收到"}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		chunk := map[string]any{"choices": []map[string]any{{"delta": map[string]any{"tool_calls": []map[string]any{{"index": 0, "id": fmt.Sprintf("ask-%d", call), "type": "function", "function": map[string]any{"name": name, "arguments": agentJSONValue(args)}}}}, "finish_reason": "tool_calls"}}}
		fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", agentJSONValue(chunk))
	}))
	defer upstream.Close()
	externalWorkflowTestClient(app, upstream)
	config, err := app.customRelayConfigs.Create(identityScope(owner), "text", "text", "http://studio-model.example", "test-text-key", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	turn := map[string]any{"id": "turn", "prompt": "设计海报", "model": "gpt-image-2.6-sunburst", "mode": "image", "count": 1, "size": "1024x1024", "apiMode": "images", "status": "queued", "studioAgent": map[string]any{"runId": "batch"}}
	conversation := map[string]any{"id": "conversation", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": []any{turn}, "composerMode": "image"}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	if _, _, err := app.history.MergeWithAcknowledgementsMinimal(ctx, identityScope(owner), []map[string]any{conversation}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.agentExecutions.Start(owner, "batch", "studio", studioAgentInput{ConversationID: "conversation", TurnID: "turn", RunID: "batch", Model: "studio-text", TokenName: config.TokenName}); err != nil {
		t.Fatal(err)
	}
	waiting, _ := app.waitAgentExecution(ctx, owner, "batch", nil)
	q := util.StringMap(util.StringMap(waiting.Result)["question"])
	if waiting.Status != "waiting" || calls.Load() != 1 || q["callId"] != "ask-1" || len(util.AsMapSlice(q["questions"])) != 2 {
		t.Fatalf("batch lost: %+v", waiting)
	}

	app.agentExecutions.Register("workflow", func(ctx context.Context, _ service.Identity, _ *service.AgentExecutionWorker) error {
		<-ctx.Done()
		return ctx.Err()
	})
	if _, err := app.agentExecutions.Start(owner, "busy", "workflow", nil); err != nil {
		t.Fatal(err)
	}
	post := func(input string) (int, string) {
		body := agentJSONValue(map[string]string{"callId": "ask-1", "answer": input})
		r := httptest.NewRequest(http.MethodPost, "/api/agent-runs?id=batch", strings.NewReader(body))
		setRequestAuthCookie(r, token)
		w := httptest.NewRecorder()
		app.Handler().ServeHTTP(w, r)
		return w.Code, w.Body.String()
	}
	if code, body := post("discarded"); code != http.StatusTooManyRequests {
		t.Fatal(code, body)
	}
	if err := app.agentExecutions.Stop(owner, "busy"); err != nil {
		t.Fatal(err)
	}
	busy, _ := app.waitAgentExecution(ctx, owner, "busy", nil)
	if busy.Status != "cancelled" {
		t.Fatal(busy.Status)
	}
	if code, body := post(answer); code != http.StatusOK {
		t.Fatal(code, body)
	}
	if stage != "normal" {
		interrupted, _ := app.waitAgentExecution(ctx, owner, "batch", nil)
		if interrupted.Status != "interrupted" || calls.Load() != 1 {
			t.Fatalf("expected interruption at %s, got %s", stage, interrupted.Status)
		}
		if code, _ := post("different"); code != http.StatusConflict {
			t.Fatal(code)
		}
		if code, body := post(answer); code != http.StatusOK {
			t.Fatal(code, body)
		}
	}
	done, err := app.waitAgentExecution(ctx, owner, "batch", nil)
	if stage == "checkpoint" || stage == "session" {
		last := done.Events[len(done.Events)-1]
		if done.Status != "interrupted" || calls.Load() != 1 || last["tool"] != "ask_user_question" || last["status"] != "success" || util.StringMap(done.Result)["question"] != nil {
			t.Fatalf("saved answer must be visible without replay: status=%s last=%v", done.Status, last)
		}
		if _, err := app.agentExecutions.Resume(owner, "batch"); err != nil {
			t.Fatal(err)
		}
		done, err = app.waitAgentExecution(ctx, owner, "batch", nil)
	}
	if err != nil || done.Status != "success" || calls.Load() != 2 || util.StringMap(done.Result)["question"] != nil {
		t.Fatalf("resume: %v %+v", err, done)
	}
	if code, body := post(answer); code != http.StatusOK || calls.Load() != 2 {
		t.Fatal(code, body)
	}
	if code, _ := post("different"); code != http.StatusConflict {
		t.Fatal(code)
	}
}

func TestStudioAgentFormatChangesKeepOnlyApplicableControls(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	original := map[string]any{"model": "gpt-image-2.6-sunburst", "output_format": "webp", "output_compression": 0, "stream": true, "partial_images": 2}
	gif, err := app.patchStudioSettings(original, map[string]any{"output_format": "gif", "frame_count": 3})
	if err != nil || gif["stream"] != false || gif["partial_images"] != 0 || gif["output_compression"] != nil || original["output_compression"] != 0 {
		t.Fatalf("invalid GIF controls: %v (%v)", gif, err)
	}
	png, err := app.patchStudioSettings(gif, map[string]any{"output_format": "png"})
	if err != nil || png["frame_count"] != nil {
		t.Fatalf("stale GIF controls: %v (%v)", png, err)
	}
}

func TestStudioAgentKeepsVideoDraft(t *testing.T) {
	settings := studioAgentSettings(map[string]any{"mode": "video", "model": "seedance-2.5", "videoDraft": true, "videoResolution": "1080p", "videoGenerateAudio": false, "videoWatermark": false})
	if settings["draft"] != true || settings["generate_audio"] != false || settings["watermark"] != false {
		t.Fatalf("draft settings lost: %v", settings)
	}
}

func TestStudioAgentKeepsImageResolution(t *testing.T) {
	settings := studioAgentSettings(map[string]any{"model": "grok-imagine-image-2.0", "size": "9:16", "sizeSelection": map[string]any{"resolution": "2k"}})
	if settings["image_resolution"] != "2k" || settings["size"] != "9:16" {
		t.Fatal(settings)
	}
}

func TestStudioComparisonUsesOnePlannerAndIsolatesFailures(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	const first, second = "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"
	if _, err := app.config.Update(map[string]any{"text_models": []string{"studio-text"}, "image_models": []string{first, second}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	var pixels bytes.Buffer
	_ = png.Encode(&pixels, image.NewRGBA(image.Rect(0, 0, 2, 2)))
	encoded := base64.StdEncoding.EncodeToString(pixels.Bytes())
	var calls, media atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if r.URL.Path == "/v1/images/generations" {
			media.Add(1)
			if body["prompt"] != "same prompt" || body["n"] != float64(1) {
				t.Errorf("comparison input lost: %v", body)
			}
			switch body["model"] {
			case first:
				if body["size"] != "1024x1024" || r.Header.Get("Authorization") != "Bearer test-a" {
					t.Error("first target changed")
				}
				util.WriteJSON(w, 200, map[string]any{"data": []map[string]any{{"b64_json": encoded}}})
			case second:
				if body["size"] != "1536x1024" || r.Header.Get("Authorization") != "Bearer test-b" {
					t.Error("second target lost its parameters")
				}
				util.WriteError(w, 400, "fixture failure")
			default:
				t.Error("unselected model")
			}
			return
		}
		if r.URL.Path != "/v1/chat/completions" {
			t.Error(r.URL.Path)
			http.NotFound(w, r)
			return
		}
		call := calls.Add(1)
		var tasks []map[string]any
		for _, message := range util.AsMapSlice(body["messages"]) {
			if message["role"] != "tool" {
				continue
			}
			var output map[string]any
			_ = json.Unmarshal([]byte(util.Clean(message["content"])), &output)
			switch message["name"] {
			case "get_generation_config":
				if len(util.AsMapSlice(output["targets"])) != 2 || strings.Join(util.AsStringSlice(output["size_conflicts"]), ",") != second {
					t.Error("missing comparison capabilities")
				}
			case "generate_image":
				tasks = util.AsMapSlice(output["tasks"])
			}
		}
		name, args := "get_generation_config", map[string]any{}
		switch call {
		case 1:
		case 2:
			name, args = "ask_user_question", map[string]any{"text": "第二个模型需要横版吗？"}
		case 3:
			name, args = "set_generation_parameters", map[string]any{"model": second, "parameters": map[string]any{"size": "1536x1024"}}
		case 4:
			name, args = "generate_image", map[string]any{"prompt": "same prompt", "reference_ids": []string{}}
		case 5, 6:
			if len(tasks) != 2 {
				t.Errorf("expected two tasks, got %v", tasks)
				util.WriteError(w, 400, "no batch")
				return
			}
			name, args = "get_generation_task", map[string]any{"task_id": tasks[call-5]["id"]}
		default:
			name, args = "finish_task", map[string]any{"text": "一个完成，一个失败"}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		chunk := map[string]any{"choices": []map[string]any{{"delta": map[string]any{"tool_calls": []map[string]any{{"index": 0, "id": fmt.Sprintf("compare-%d", call), "type": "function", "function": map[string]any{"name": name, "arguments": agentJSONValue(args)}}}}, "finish_reason": "tool_calls"}}}
		fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", agentJSONValue(chunk))
	}))
	defer upstream.Close()
	externalWorkflowTestClient(app, upstream)
	relay := func(kind, name string) string {
		config, err := app.customRelayConfigs.Create(identityScope(owner), kind, name, "http://studio-model.example", "test-"+name, "openai", "")
		if err != nil {
			t.Fatal(err)
		}
		return config.TokenName
	}
	targets := []map[string]any{{"model": first, "size": "1024x1024", "tokenName": relay("image", "a")}, {"model": second, "size": "1024x1024", "confirmSize": true, "tokenName": relay("image", "b")}}
	turn := map[string]any{"id": "turn", "prompt": "对比两个模型", "model": first, "mode": "generate", "count": 2, "imageTargets": targets, "apiMode": "images", "studioAgent": map[string]any{"runId": "turn-compare"}}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	conversation := map[string]any{"id": "conversation", "createdAt": util.NowISO(), "updatedAt": util.NowISO(), "turns": []any{turn}}
	if _, _, err := app.history.MergeWithAcknowledgementsMinimal(ctx, identityScope(owner), []map[string]any{conversation}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.agentExecutions.Start(owner, "turn-compare", "studio", studioAgentInput{ConversationID: "conversation", TurnID: "turn", RunID: "turn-compare", Model: "studio-text", TokenName: relay("text", "plan")}); err != nil {
		t.Fatal(err)
	}
	waiting, err := app.waitAgentExecution(ctx, owner, "turn-compare", nil)
	if waiting.Status != "waiting" || media.Load() != 0 {
		t.Fatalf("did not wait before payment: %s %v %s", waiting.Status, err, waiting.Error)
	}
	r := httptest.NewRequest(http.MethodPost, "/api/agent-runs?id=turn-compare", strings.NewReader(`{"callId":"compare-2","answer":"需要横版"}`))
	setRequestAuthCookie(r, token)
	w := httptest.NewRecorder()
	app.Handler().ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	run, err := app.waitAgentExecution(ctx, owner, "turn-compare", nil)
	tasks := util.AsMapSlice(util.StringMap(run.Result)["tasks"])
	if run.Status != "success" || len(tasks) != 2 || media.Load() != 2 || calls.Load() != 7 {
		t.Fatalf("comparison status=%s calls=%d media=%d tasks=%v err=%v %s", run.Status, calls.Load(), media.Load(), tasks, err, run.Error)
	}
	for i, task := range tasks {
		item, _ := service.WaitCanvasAgentTask(ctx, app.tasks, owner, util.Clean(task["id"]), nil, nil)
		if item["status"] != []string{"success", "error"}[i] || item["started_at"] == nil || item["completed_at"] == nil {
			t.Fatalf("timed outcome %d: %v", i, item)
		}
	}
}
