package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/service"
	"chatgpt2api/internal/util"
)

func TestResponsesTaskStreamsOnlyPublicReasoningSummaries(t *testing.T) {
	items := make(chan map[string]any, 8)
	errors := make(chan error, 1)
	for _, item := range []map[string]any{
		{"type": "response.reasoning_text.delta", "item_id": "r", "delta": "private reasoning"},
		{"type": "response.reasoning_summary_text.delta", "item_id": "r", "summary_index": 0, "delta": "检查"},
		{"type": "response.reasoning_summary_text.delta", "item_id": "r", "summary_index": 0, "delta": "画布"},
		{"type": "response.reasoning_summary_text.delta", "item_id": "r", "summary_index": 1, "delta": "核对任务"},
		{"type": "response.completed", "response": map[string]any{"status": "completed"}},
	} {
		items <- item
	}
	close(items)
	errors <- nil
	close(errors)
	var texts []string
	var streaming []bool
	_, err := collectResponseChatTaskStream(map[string]any{service.ReasoningSummaryCallbackPayloadKey: func(id, text string, active bool) {
		if id != "r" {
			t.Errorf("unexpected item: %s", id)
		}
		texts = append(texts, text)
		streaming = append(streaming, active)
	}}, &protocol.StreamResult{Items: items, Err: errors})
	if err != nil || !reflect.DeepEqual(texts, []string{"检查", "检查画布", "检查画布\n\n核对任务", "检查画布\n\n核对任务"}) || !reflect.DeepEqual(streaming, []bool{true, true, true, false}) {
		t.Fatalf("public summary stream: %v %v %v", texts, streaming, err)
	}
}

func TestAgentModelLogUsagePreservesZeroAndOmitsMissingOrInvalidCounters(t *testing.T) {
	for _, tc := range []struct {
		usage     map[string]any
		responses bool
		want      map[string]int64
	}{
		{map[string]any{"input_tokens": float64(10), "output_tokens": 2, "total_tokens": 12, "input_tokens_details": map[string]any{"cached_tokens": 0, "cache_write_tokens": 6, "opaque": "ignore"}}, true, map[string]int64{"input_tokens": 10, "output_tokens": 2, "total_tokens": 12, "cache_read_tokens": 0, "cache_write_tokens": 6}},
		{map[string]any{"prompt_tokens": 10, "prompt_cache_hit_tokens": 4, "completion_tokens": 1.5, "total_tokens": -1}, false, map[string]int64{"input_tokens": 10, "cache_read_tokens": 4}},
		{nil, false, map[string]int64{}},
	} {
		got := service.AgentModelUsage(tc.usage, tc.responses)
		if !reflect.DeepEqual(got, tc.want) {
			t.Fatalf("logged counters = %#v, want %#v", got, tc.want)
		}
	}
}

func TestChatTaskSelectedAPIReachesUpstream(t *testing.T) {
	for _, mode := range []string{"chat", "responses"} {
		for _, stream := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/stream=%t", mode, stream), func(t *testing.T) {
				app := newTestApp(t)
				defer app.Close()
				upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					wantPath := "/v1/chat/completions"
					if mode == "responses" {
						wantPath = "/v1/responses"
					}
					if r.URL.Path != wantPath {
						t.Errorf("path = %s", r.URL.Path)
					}
					var body map[string]any
					if err := util.DecodeJSON(r.Body, &body); err != nil {
						t.Error(err)
					}
					if body["api_key"] != nil || body["api_mode"] != nil || body["owner_id"] != nil || body["reasoning_enabled"] != nil {
						t.Errorf("internal fields leaked: %#v", body)
					}
					if body["prompt_cache_key"] != "stable-agent-session" {
						t.Error("selected API dropped the stable cache key")
					}
					if body["stream"] != stream {
						t.Errorf("stream lost: %#v", body)
					}
					if stream {
						w.Header().Set("Content-Type", "text/event-stream")
						if mode == "responses" {
							fmt.Fprint(w, `data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":100,"input_tokens_details":{"cached_tokens":80,"cache_write_tokens":20}},"output":[{"type":"function_call","call_id":"call-1","name":"get_canvas_summary","arguments":"{}"}]}}`+"\n\n")
						} else {
							fmt.Fprint(w, `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","type":"function","function":{"name":"get_canvas_summary","arguments":"{"}}]}}]}`+"\n\n")
							fmt.Fprint(w, `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":100,"prompt_tokens_details":{"cached_tokens":80,"cache_write_tokens":20}}}`+"\n\ndata: [DONE]\n\n")
						}
						return
					}
					if mode == "responses" {
						if body["input"] == nil || body["messages"] != nil || util.StringMap(body["reasoning"])["effort"] != "medium" {
							t.Errorf("wrong Responses body: %#v", body)
						}
						util.WriteJSON(w, 200, map[string]any{"created_at": 123, "status": "completed", "usage": map[string]any{"input_tokens": 100, "input_tokens_details": map[string]any{"cached_tokens": 80, "cache_write_tokens": 20}}, "output": []map[string]any{{"type": "function_call", "call_id": "call-1", "name": "get_canvas_summary", "arguments": "{}"}}})
					} else {
						if body["messages"] == nil || body["input"] != nil || body["reasoning_effort"] != "medium" {
							t.Errorf("wrong Chat body: %#v", body)
						}
						util.WriteJSON(w, 200, map[string]any{"created": 123, "usage": map[string]any{"prompt_tokens": 100, "prompt_tokens_details": map[string]any{"cached_tokens": 80, "cache_write_tokens": 20}}, "choices": []map[string]any{{"finish_reason": "tool_calls", "message": map[string]any{"tool_calls": []map[string]any{{"id": "call-1", "type": "function", "function": map[string]any{"name": "get_canvas_summary", "arguments": "{}"}}}}}}})
					}
				}))
				defer upstream.Close()
				setTestRelayURL(t, app, upstream.URL)
				identity := service.Identity{ID: "owner", Role: service.AuthRoleAdmin}
				capture := auditRequestCapture{args: map[string]any{"agent_run_id": "test-run", "agent_model_attempt": map[string]any{"requestId": "test-request", "attempt": 1}}}
				result, err := app.runLoggedChatTaskCaptured(context.Background(), identity, map[string]any{relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key"}}, "api_mode": mode, "stream": stream, "prompt_cache_key": "stable-agent-session", "model": "test-model", "reasoning_enabled": true, "max_output_tokens": 4000, "messages": []map[string]any{{"role": "user", "content": "read canvas"}}, service.ReasoningSummaryCallbackPayloadKey: func(string, string, bool) {}}, "/api/agent-model", "Agent 测试调用", capture)
				if err != nil {
					t.Fatal(err)
				}
				data := chatCompletionTaskData(result)
				usage := util.StringMap(data["usage"])
				detailKey := "prompt_tokens_details"
				if mode == "responses" {
					detailKey = "input_tokens_details"
				}
				details := util.StringMap(usage[detailKey])
				if util.ToInt(details["cached_tokens"], -1) != 80 || util.ToInt(details["cache_write_tokens"], -1) != 20 {
					t.Fatalf("upstream cache usage was lost: %#v", usage)
				}
				calls := util.AsMapSlice(data["tool_calls"])
				if len(calls) != 1 || calls[0]["id"] != "call-1" || util.StringMap(calls[0]["function"])["arguments"] != "{}" || data["usage"] == nil || data["finish_reason"] == nil {
					t.Fatalf("normalized data = %#v", data)
				}
				logs, err := app.logs.SearchPage(service.LogQuery{Summary: "Agent 测试调用", Limit: 10})
				if err != nil || len(logs.Items) != 1 {
					t.Fatalf("logged model calls = %#v, err = %v", logs, err)
				}
				detail := util.StringMap(logs.Items[0]["detail"])
				counters := util.StringMap(detail["model_usage"])
				request := util.StringMap(detail["request_args"])
				if util.ToInt(detail["agent_model_inflight"], 0) != 1 || app.agentModelInflight.Load() != 0 || detail["agent_model_actual_cost"] != nil {
					t.Fatal("unexpected agent dispatch metrics", detail)
				}
				if util.ToInt(counters["input_tokens"], -1) != 100 || util.ToInt(counters["cache_read_tokens"], -1) != 80 ||
					util.ToInt(counters["cache_write_tokens"], -1) != 20 || request["agent_run_id"] != "test-run" ||
					util.StringMap(request["agent_model_attempt"])["requestId"] != "test-request" || request["messages"] != nil {
					t.Fatalf("unexpected persisted diagnostics: %#v", detail)
				}
			})
		}
	}
}

func TestChatTaskResponsesStreamRequiresTerminalEvent(t *testing.T) {
	for _, terminal := range []bool{true, false} {
		t.Run(fmt.Sprint(terminal), func(t *testing.T) {
			app := newTestApp(t)
			defer app.Close()
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "text/event-stream")
				fmt.Fprint(w, "data: {\"type\":\"response.output_text.delta\",\"delta\":\"你\"}\n\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"好\"}\n\n")
				if terminal {
					fmt.Fprint(w, "data: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\",\"output\":[{\"type\":\"message\",\"content\":[{\"type\":\"output_text\",\"text\":\"你好\"}]}]}}\n\n")
				}
			}))
			defer upstream.Close()
			setTestRelayURL(t, app, upstream.URL)
			var progress []string
			result, err := app.executeChatTaskRequest(context.Background(), map[string]any{"api_key": "test-key", "api_mode": "responses", "stream": true, "model": "test-model", "messages": []map[string]any{{"role": "user", "content": "hello"}}, service.TextOutputCallbackPayloadKey: func(text string) { progress = append(progress, text) }})
			if !reflect.DeepEqual(progress, []string{"你", "你好"}) {
				t.Fatalf("progress = %#v", progress)
			}
			if !terminal {
				if err == nil {
					t.Fatal("truncated stream accepted")
				}
				if !service.AgentModelRetryable(err) {
					t.Fatalf("truncated stream cannot retry: %v", err)
				}
				return
			}
			if err != nil || chatCompletionTaskData(result)["text_response"] != "你好" {
				t.Fatalf("response = %#v, %v", result, err)
			}
		})
	}
}

func TestChatTaskStreamingMetadata(t *testing.T) {
	for _, stream := range []bool{false, true} {
		metadata := chatTaskRequestMetadata(map[string]any{"stream": stream})
		if metadata["stream"] != stream {
			t.Fatalf("stream lost: %#v", metadata)
		}
	}
	if _, set := chatTaskRequestMetadata(map[string]any{})["stream"]; set {
		t.Fatal("unspecified stream was set")
	}
}

func TestLoggedChatTaskPreservesStreamingWithTools(t *testing.T) {
	for _, withTools := range []bool{false, true} {
		for _, stream := range []any{nil, false, true} {
			t.Run(fmt.Sprintf("tools=%t/stream=%v", withTools, stream), func(t *testing.T) {
				app := newTestApp(t)
				defer app.Close()
				wantStream := stream != false
				upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					var body map[string]any
					if err := util.DecodeJSON(r.Body, &body); err != nil {
						t.Error(err)
					}
					if body["stream"] != wantStream {
						t.Errorf("stream = %v, want %t", body["stream"], wantStream)
					}
					response := map[string]any{"status": "completed", "output": []map[string]any{{"type": "message", "role": "assistant", "content": []map[string]any{{"type": "output_text", "text": "完成"}}}}}
					if wantStream {
						w.Header().Set("Content-Type", "text/event-stream")
						data, _ := json.Marshal(map[string]any{"type": "response.completed", "response": response})
						fmt.Fprintf(w, "data: %s\n\n", data)
						return
					}
					util.WriteJSON(w, http.StatusOK, response)
				}))
				defer upstream.Close()
				payload := map[string]any{
					"api_mode": "responses", "model": "test-model", "messages": []map[string]any{{"role": "user", "content": "read canvas"}},
					relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key", BaseURL: upstream.URL}},
				}
				if stream != nil {
					payload["stream"] = stream
				}
				if withTools {
					payload["tools"] = []map[string]any{{"type": "function", "function": map[string]any{"name": "get_canvas_summary", "parameters": map[string]any{"type": "object", "properties": map[string]any{}}}}}
				}
				result, err := app.runLoggedChatTask(context.Background(), service.Identity{ID: "stream-test", Role: service.AuthRoleAdmin}, payload)
				if err != nil {
					t.Fatal(err)
				}
				data := util.AsMapSlice(result["data"])
				if len(data) != 1 || data[0]["text_response"] != "完成" {
					t.Fatalf("result=%v, error=%v", result, err)
				}
			})
		}
	}
}

func TestChatTaskStreamRejectsMissingFinishReason(t *testing.T) {
	for _, delta := range []string{
		`{"content":"partial reply"}`,
		`{"tool_calls":[{"index":0,"id":"call-1","type":"function","function":{"name":"delete_nodes","arguments":"{}"}}]}`,
	} {
		for _, ending := range []string{"", "data: [DONE]\n\n"} {
			stream := relayStreamResult(io.NopCloser(strings.NewReader("data: {\"choices\":[{\"delta\":" + delta + "}]}\n\n" + ending)))
			result, err := collectRelayChatTaskStream(map[string]any{}, stream)
			if err == nil || result != nil {
				t.Fatalf("accepted unfinished stream: %#v, %v", result, err)
			}
			if !service.AgentModelRetryable(err) {
				t.Fatalf("unfinished stream cannot retry: %v", err)
			}
		}
	}
}

func TestChatTaskStreamErrorsRetryClassification(t *testing.T) {
	for _, mode := range []string{"chat", "responses"} {
		for _, tc := range []struct {
			name string
			data string
			want bool
		}{
			{"disconnect", `{"error":{"message":"stream disconnected before completion"}}`, true},
			{"invalid_json", `{broken`, true},
			{"rate_limited", `{"type":"error","status":429,"message":"rate limited"}`, true},
			{"unauthorized", `{"type":"error","status":401,"message":"invalid API key"}`, false},
			{"invalid_parameter", `{"type":"error","status":400,"message":"invalid parameter"}`, false},
		} {
			t.Run(mode+"/"+tc.name, func(t *testing.T) {
				stream := relayStreamResult(io.NopCloser(strings.NewReader("data: " + tc.data + "\n\n")))
				collect := collectRelayChatTaskStream
				if mode == "responses" {
					collect = collectResponseChatTaskStream
				}
				result, err := collect(map[string]any{}, stream)
				if err == nil || result != nil || service.AgentModelRetryable(err) != tc.want {
					t.Fatalf("result=%#v, err=%v, retryable=%v, want=%v", result, err, service.AgentModelRetryable(err), tc.want)
				}
			})
		}
	}
}

func TestChatTaskFailedResponsesStreamCanRetry(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"type\":\"response.failed\",\"response\":{\"status\":\"failed\",\"error\":{\"message\":\"generation interrupted\"}}}\n\n")
	}))
	defer upstream.Close()
	setTestRelayURL(t, app, upstream.URL)
	result, err := app.executeChatTaskRequest(context.Background(), map[string]any{"api_key": "test-key", "api_mode": "responses", "stream": true, "model": "test-model", "messages": []map[string]any{{"role": "user", "content": "hello"}}})
	if result != nil || err == nil || !strings.Contains(err.Error(), "generation interrupted") || !service.AgentModelRetryable(err) {
		t.Fatalf("result=%#v, err=%v", result, err)
	}
}

func TestChatTaskExplicitReasoningReachesUpstream(t *testing.T) {
	for _, mode := range []string{"chat", "responses"} {
		for _, effort := range []string{"first", "inherit", "low", "medium", "high"} {
			t.Run(mode+"/"+effort, func(t *testing.T) {
				app := newTestApp(t)
				defer app.Close()
				owner := service.Identity{ID: "owner", Role: service.AuthRoleAdmin}
				want := effort
				prefs, err := app.imagePreferences.Preferences(identityScope(owner))
				if err != nil {
					t.Fatal(err)
				}
				prefs.DefaultTextReasoningEffort = "xhigh"
				if _, err := app.imagePreferences.UpdateProfile(identityScope(owner), prefs, nil, nil); err != nil {
					t.Fatal(err)
				}
				if effort == "first" {
					owner.ID = "fresh"
					want = "low"
				} else if effort == "inherit" {
					want = "xhigh"
				}

				upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					var body map[string]any
					if err := util.DecodeJSON(r.Body, &body); err != nil {
						t.Error(err)
					}
					actual := body["reasoning_effort"]
					if mode == "responses" {
						actual = util.StringMap(body["reasoning"])["effort"]
					}
					if actual != want {
						t.Errorf("effort = %v, want %s", actual, want)
					}
					if body["reasoning_enabled"] != nil || mode == "responses" && body["reasoning_effort"] != nil {
						t.Errorf("unexpected reasoning fields: %v", body)
					}
					if mode == "responses" {
						util.WriteJSON(w, 200, map[string]any{"status": "completed", "output": []map[string]any{{"type": "message", "role": "assistant", "content": []map[string]any{{"type": "output_text", "text": "done"}}}}})
					} else {
						util.WriteJSON(w, 200, map[string]any{"choices": []map[string]any{{"finish_reason": "stop", "message": map[string]any{"role": "assistant", "content": "done"}}}})
					}
				}))
				defer upstream.Close()
				setTestRelayURL(t, app, upstream.URL)
				payload := map[string]any{relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key"}}, "api_mode": mode, "model": "gpt-6.1-sol", "messages": []map[string]any{{"role": "user", "content": "read canvas"}}}
				if effort != "inherit" && effort != "first" {
					payload["reasoning_effort"] = effort
				}
				if _, err := app.runLoggedChatTaskCaptured(context.Background(), owner, payload, "/api/agent-model", "Agent 档位测试", auditRequestCapture{}); err != nil {
					t.Fatal(err)
				}
			})
		}
	}
}

func TestChatOutputClockExcludesWaitAndSingleChunk(t *testing.T) {
	var clock chatOutputClock
	if clock.durationMS() != 0 {
		t.Fatal("empty clock has duration")
	}
	start := time.Unix(1000, 0)
	clock.observe(start.Add(5 * time.Second))
	if clock.durationMS() != 0 {
		t.Fatal("one output chunk cannot measure speed")
	}
	clock.observe(start.Add(7 * time.Second))
	if clock.durationMS() != 2000 {
		t.Fatalf("included first output wait: %d", clock.durationMS())
	}
}

func TestChatStreamOutputDurationAndReasoningUsage(t *testing.T) {
	for _, mode := range []string{"chat", "responses"} {
		t.Run(mode, func(t *testing.T) {
			items, failures := make(chan map[string]any), make(chan error, 1)
			go func() {
				defer close(items)
				if mode == "responses" {
					items <- map[string]any{"type": "response.reasoning_text.delta", "delta": "private"}
					time.Sleep(20 * time.Millisecond)
					items <- map[string]any{"type": "response.output_text.delta", "delta": "answer"}
					items <- map[string]any{"type": "response.completed", "response": map[string]any{"status": "completed"}}
				} else {
					items <- map[string]any{"choices": []map[string]any{{"delta": map[string]any{"reasoning_content": "private"}}}}
					time.Sleep(20 * time.Millisecond)
					items <- map[string]any{"choices": []map[string]any{{"delta": map[string]any{"content": "answer"}}}}
					items <- map[string]any{"choices": []map[string]any{{"delta": map[string]any{}, "finish_reason": "stop"}}}
				}
				failures <- nil
				close(failures)
			}()
			stream := &protocol.StreamResult{Items: items, Err: failures}
			var result map[string]any
			var err error
			if mode == "responses" {
				result, err = collectResponseChatTaskStream(nil, stream)
			} else {
				result, err = collectRelayChatTaskStream(nil, stream)
				result = chatCompletionTaskData(result)
			}
			if err != nil {
				t.Fatal(err)
			}
			if duration, ok := util.StrictInt(result["output_duration_ms"]); !ok || duration < 15 {
				t.Fatalf("missing output phase: %v", result)
			}
		})
	}
	for _, responses := range []bool{false, true} {
		key := "completion_tokens_details"
		if responses {
			key = "output_tokens_details"
		}
		for _, value := range []any{0, 12, -1, 1.5, "12", nil} {
			got := service.AgentModelUsage(map[string]any{key: map[string]any{"reasoning_tokens": value}}, responses)
			_, present := got["reasoning_tokens"]
			if present != (value == 0 || value == 12) {
				t.Fatalf("reasoning counter validation failed: %v %v", value, got)
			}
		}
	}
}

func TestAgentStreamOutputTimingSurvivesTaskNormalization(t *testing.T) {
	for _, mode := range []string{"chat", "responses"} {
		t.Run(mode, func(t *testing.T) {
			app := newTestApp(t)
			defer app.Close()
			first := make(chan struct{})
			onText := func(text string) {
				if text == "a" {
					close(first)
				}
			}
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "text/event-stream")
				if mode == "responses" {
					fmt.Fprint(w, "data: {\"type\":\"response.output_text.delta\",\"delta\":\"a\"}\n\n")
				} else {
					fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"a\"}}]}\n\n")
				}
				w.(http.Flusher).Flush()
				// Start the interval after the consumer has timestamped the
				// first delta. A server flush alone can leave both deltas buffered.
				select {
				case <-first:
					time.Sleep(2 * time.Millisecond)
				case <-r.Context().Done():
					return
				case <-time.After(5 * time.Second):
					t.Error("first delta was not delivered")
					return
				}
				if mode == "responses" {
					fmt.Fprint(w, "data: {\"type\":\"response.output_text.delta\",\"delta\":\"b\"}\n\ndata: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\",\"output\":[{\"type\":\"message\",\"role\":\"assistant\",\"content\":[{\"type\":\"output_text\",\"text\":\"ab\"}]}],\"usage\":{\"output_tokens\":20,\"output_tokens_details\":{\"reasoning_tokens\":5}}}}\n\n")
				} else {
					fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"b\"},\"finish_reason\":\"stop\"}],\"usage\":{\"completion_tokens\":20,\"completion_tokens_details\":{\"reasoning_tokens\":5}}}\n\ndata: [DONE]\n\n")
				}
			}))
			defer upstream.Close()
			setTestRelayURL(t, app, upstream.URL)
			result, err := app.runLoggedChatTaskCaptured(context.Background(), service.Identity{ID: "owner", Role: service.AuthRoleAdmin}, map[string]any{service.TextOutputCallbackPayloadKey: onText, relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key"}}, "api_mode": mode, "stream": true, "model": "test-model", "messages": []map[string]any{{"role": "user", "content": "hello"}}}, "/api/agent-model", "timing test", auditRequestCapture{})
			if err != nil {
				t.Fatal(err)
			}
			data := chatCompletionTaskData(result)
			if duration, ok := util.StrictInt(data["output_duration_ms"]); !ok || duration <= 0 {
				t.Fatalf("timing lost: %v", data)
			}
			if service.AgentModelUsage(util.StringMap(data["usage"]), mode == "responses")["reasoning_tokens"] != 5 {
				t.Fatalf("reasoning lost: %v", data)
			}
		})
	}
}

func TestAgentModelMetricsOnlyRecordExplicitCharges(t *testing.T) {
	for _, value := range []any{nil, "0.1", -1.0} {
		var metrics agentModelMetrics
		metrics.record(map[string]any{"actual_cost": value}, false)
		if metrics.actualCost != nil {
			t.Fatal("unexpected charge", value)
		}
	}
	for value, want := range map[any]float64{0.0: 0, json.Number("0.0123"): 0.0123} {
		var metrics agentModelMetrics
		metrics.record(map[string]any{"actual_cost": value}, false)
		if metrics.actualCost == nil || *metrics.actualCost != want {
			t.Fatal("missing charge", value)
		}
	}
}
