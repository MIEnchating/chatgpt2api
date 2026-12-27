package protocol

import (
	"encoding/json"
	"strings"
	"testing"

	models "chatgpt2api/internal/model"
	"chatgpt2api/internal/util"
)

func nativeFixture(t *testing.T, raw string) map[string]any {
	t.Helper()
	var v map[string]any
	if err := json.Unmarshal([]byte(raw), &v); err != nil {
		t.Fatal(err)
	}
	return v
}
func TestNativeChatToolHistoryAndSignatures(t *testing.T) {
	for _, mode := range []string{"messages", "gemini"} {
		t.Run(mode, func(t *testing.T) {
			raw := `{"content":[{"type":"thinking","thinking":"plan","signature":"signed"},{"type":"tool_use","id":"call","name":"read","input":{"id":"a"}}],"stop_reason":"tool_use","usage":{"input_tokens":10,"output_tokens":5,"cache_read_input_tokens":4}}`
			if mode == "gemini" {
				raw = `{"candidates":[{"content":{"parts":[{"functionCall":{"name":"read","args":{"id":"a"}},"thoughtSignature":"signed"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"thoughtsTokenCount":3,"totalTokenCount":18}}`
			}
			data, err := NativeChatTaskData(mode, nativeFixture(t, raw))
			if err != nil {
				t.Fatal(err)
			}
			calls := util.AsMapSlice(data["tool_calls"])
			if len(calls) != 1 {
				t.Fatal(data)
			}
			_, body, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"api_mode": mode, "model": "native-test", "messages": []map[string]any{{"role": "system", "content": "rules"}, {"role": "user", "content": "read"}, {"role": "assistant", "tool_calls": calls, "response_items": data["response_items"]}, {"role": "tool", "tool_call_id": calls[0]["id"], "content": "{\"value\":1}"}}, "tools": []map[string]any{{"type": "function", "function": map[string]any{"name": "read", "parameters": map[string]any{"type": "object"}}}}, "tool_choice": "required"})
			if err != nil {
				t.Fatal(err)
			}
			encoded, _ := json.Marshal(body)
			if !containsJSONText(encoded, "signed") || containsJSONText(encoded, "response_items") {
				t.Fatal(string(encoded))
			}
			if mode == "messages" && body["max_tokens"] != 8192 {
				t.Fatal(body)
			}
			usage := util.StringMap(data["usage"])
			want := 14
			if mode == "gemini" {
				want = 10
			}
			if util.ToInt(usage["prompt_tokens"], 0) != want {
				t.Fatal(usage)
			}
		})
	}
}
func containsJSONText(data []byte, text string) bool {
	return len(data) > 0 && strings.Contains(string(data), text)
}
func TestNativeStreamsRequireTerminalAndPreserveWhitespace(t *testing.T) {
	s := NativeChatStream{Mode: "messages"}
	events := []string{`{"type":"message_start","message":{"usage":{"input_tokens":10}}}`, `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`, `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" hello "}}`, `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" world"}}`, `{"type":"content_block_stop","index":0}`, `{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}`}
	for _, raw := range events {
		if _, _, err := s.Add(nativeFixture(t, raw)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Finish(); err == nil {
		t.Fatal("accepted truncated stream")
	}
	_, _, _ = s.Add(nativeFixture(t, `{"type":"message_stop"}`))
	data, err := s.Finish()
	if err != nil || data["text_response"] != " hello  world" {
		t.Fatalf("%v %v", data, err)
	}
	g := NativeChatStream{Mode: "gemini"}
	_, _, _ = g.Add(nativeFixture(t, `{"candidates":[{"content":{"parts":[{"text":" hi "}]}}]}`))
	_, _, _ = g.Add(nativeFixture(t, `{"candidates":[{"content":{"parts":[{"text":"there"}]},"finishReason":"STOP"}]}`))
	_, _, _ = g.Add(nativeFixture(t, `{"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":2,"totalTokenCount":5}}`))
	data, err = g.Finish()
	if err != nil || data["text_response"] != " hi there" || util.StringMap(data["usage"])["total_tokens"] != 5 {
		t.Fatalf("%v %v", data, err)
	}
}
func TestNativeChatImageAndValidation(t *testing.T) {
	for _, mode := range []string{"messages", "gemini"} {
		path, body, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"api_mode": mode, "model": "example", "stream": true, "messages": []map[string]any{{"role": "user", "content": []map[string]any{{"type": "image_url", "image_url": map[string]any{"url": "data:image/png;base64,aW1hZ2U="}}}}}})
		if err != nil || body == nil || (mode == "gemini" && path != "/v1beta/models/example:streamGenerateContent?alt=sse") {
			t.Fatalf("%s %#v %v", path, body, err)
		}
		if _, _, err = ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"api_mode": mode, "model": "example", "reasoning_effort": "high"}); err == nil {
			t.Fatal("accepted unsupported effort")
		}
	}
}

func TestNativeUsageOmitsUnreportedAndInvalidCounters(t *testing.T) {
	for _, mode := range []string{"messages", "gemini"} {
		if len(nativeChatUsage(mode, nil)) != 0 {
			t.Fatal("invented missing usage")
		}
	}
	usage := nativeChatUsage("gemini", map[string]any{"promptTokenCount": "10", "candidatesTokenCount": -1, "thoughtsTokenCount": 0})
	if _, exists := usage["prompt_tokens"]; exists {
		t.Fatal(usage)
	}
	if _, exists := usage["completion_tokens"]; exists {
		t.Fatal(usage)
	}
	if util.StringMap(usage["completion_tokens_details"])["reasoning_tokens"] != 0 {
		t.Fatal(usage)
	}
}

func TestNativeStreamToolArgumentsAndIncompleteBlocks(t *testing.T) {
	s := NativeChatStream{Mode: "messages"}
	for _, raw := range []string{
		`{"type":"message_start","message":{}}`,
		`{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"call","name":"read","input":{}}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"id\":"}}`,
		`{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\"node\"}"}}`,
		`{"type":"message_delta","delta":{"stop_reason":"tool_use"}}`,
		`{"type":"message_stop"}`,
	} {
		if _, _, err := s.Add(nativeFixture(t, raw)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Finish(); err == nil {
		t.Fatal("accepted unfinished tool block")
	}
	if _, _, err := s.Add(nativeFixture(t, `{"type":"content_block_stop","index":0}`)); err != nil {
		t.Fatal(err)
	}
	data, err := s.Finish()
	if err != nil {
		t.Fatal(err)
	}
	calls := util.AsMapSlice(data["tool_calls"])
	if len(calls) != 1 || util.StringMap(calls[0]["function"])["arguments"] != `{"id":"node"}` {
		t.Fatal(data)
	}
}
