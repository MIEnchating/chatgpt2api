package protocol

import (
	"reflect"
	"testing"

	models "chatgpt2api/internal/model"
	"chatgpt2api/internal/util"
)

func TestChatTaskResponsesPreservesToolRoundAndImages(t *testing.T) {
	response := map[string]any{"status": "completed", "usage": map[string]any{"input_tokens": 321}, "output": []map[string]any{
		{"type": "reasoning", "id": "rs-test", "encrypted_content": "opaque-context", "summary": []map[string]any{{"type": "summary_text", "text": "检查节点"}}},
		{"type": "function_call", "id": "fc-test", "call_id": "call-test", "name": "get_node", "arguments": `{"nodeId":"n1"}`},
	}}
	data, err := ResponseChatTaskData(response)
	if err != nil || data["reasoning_content"] != "检查节点" || len(util.AsMapSlice(data["tool_calls"])) != 1 {
		t.Fatalf("normalized = %#v, %v", data, err)
	}
	payload := map[string]any{"api_mode": "responses", "model": "test-model", "prompt": "hello", "n": 1, "reasoning_enabled": true, "max_output_tokens": 4000,
		"messages": []map[string]any{
			{"role": "system", "content": "Use canvas tools."},
			{"role": "user", "content": []map[string]any{{"type": "text", "text": "检查这个节点"}, {"type": "image_url", "image_url": map[string]any{"url": "data:image/png;base64,test"}}}},
			{"role": "assistant", "content": nil, "response_items": data["response_items"], "tool_calls": data["tool_calls"]},
			{"role": "tool", "tool_call_id": "call-test", "content": `{"ok":true}`},
		},
		"tools":       []map[string]any{{"type": "function", "function": map[string]any{"name": "get_node", "parameters": map[string]any{"type": "object"}}}},
		"tool_choice": map[string]any{"type": "function", "function": map[string]any{"name": "get_node"}},
	}
	path, body, err := ChatTaskRequest(models.ModelCallMethod{}, payload)
	if err != nil || path != "/v1/responses" {
		t.Fatalf("request = %s, %v", path, err)
	}
	if body["messages"] != nil || body["prompt"] != nil || body["n"] != nil || body["reasoning_enabled"] != nil || body["store"] != false || body["max_output_tokens"] != 4000 {
		t.Fatalf("invalid Responses request: %#v", body)
	}
	input := util.AsMapSlice(body["input"])
	if len(input) != 5 || input[2]["encrypted_content"] != "opaque-context" || input[3]["call_id"] != "call-test" || input[4]["call_id"] != "call-test" || input[4]["output"] != `{"ok":true}` {
		t.Fatalf("tool round lost or duplicated: %#v", input)
	}
	parts := util.AsMapSlice(input[1]["content"])
	if parts[0]["type"] != "input_text" || parts[1]["type"] != "input_image" || parts[1]["image_url"] != "data:image/png;base64,test" {
		t.Fatalf("multimodal conversion: %#v", parts)
	}
	if util.StringMap(body["reasoning"])["effort"] != "medium" || util.StringMap(body["tool_choice"])["name"] != "get_node" || util.AsMapSlice(body["tools"])[0]["strict"] != false {
		t.Fatalf("options not mapped: %#v", body)
	}
	if payload["prompt"] != "hello" || payload["n"] != 1 {
		t.Fatal("request conversion mutated original payload")
	}
	payload["api_mode"] = "chat"
	payload["reasoning_enabled"] = false
	path, body, err = ChatTaskRequest(models.ModelCallMethod{}, payload)
	if err != nil || path != "/v1/chat/completions" || body["reasoning_effort"] != "none" || body["max_completion_tokens"] != 4000 || body["max_output_tokens"] != nil {
		t.Fatalf("Chat options = %#v, %v", body, err)
	}
	assistant := util.AsMapSlice(body["messages"])[2]
	if assistant["response_items"] != nil || !reflect.DeepEqual(assistant["tool_calls"], data["tool_calls"]) {
		t.Fatalf("Chat history = %#v", assistant)
	}
}

func TestChatTaskResponsesTruncationAndRefusal(t *testing.T) {
	data, err := ResponseChatTaskData(map[string]any{"status": "incomplete", "output": []map[string]any{{"type": "function_call", "call_id": "call-1", "name": "get_node", "arguments": `{"nodeId":`}}})
	if err != nil || data["finish_reason"] != "incomplete" {
		t.Fatalf("truncation not exposed = %#v, %v", data, err)
	}
	data, err = ResponseChatTaskData(map[string]any{"status": "completed", "output": []map[string]any{{"type": "message", "content": []map[string]any{{"type": "refusal", "refusal": "无法完成这个请求"}}}}})
	if err != nil || data["text_response"] != "无法完成这个请求" {
		t.Fatalf("refusal lost = %#v, %v", data, err)
	}
	for _, status := range []string{"", "failed", "cancelled", "in_progress"} {
		if _, err := ResponseChatTaskData(map[string]any{"status": status}); err == nil {
			t.Fatalf("nonterminal or failure accepted: %s", status)
		}
	}
}

func TestChatTaskExplicitReasoningEffort(t *testing.T) {
	for _, mode := range []string{"chat", "responses"} {
		for _, effort := range []string{"low", "medium", "high"} {
			_, body, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"api_mode": mode, "model": "gpt-6.1-sol", "reasoning_enabled": false, "reasoning_effort": effort})
			if err != nil {
				t.Fatal(err)
			}
			if mode == "chat" && body["reasoning_effort"] != effort {
				t.Fatalf("effort lost: %v", body)
			}
			if mode == "responses" && (util.StringMap(body["reasoning"])["effort"] != effort || body["reasoning_effort"] != nil || util.StringMap(body["reasoning"])["summary"] != "auto") {
				t.Fatalf("responses effort: %v", body)
			}
		}
	}
	for _, effort := range []any{true, "", "auto", "invalid", "ultra"} {
		if _, _, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"model": "gpt-6.1-sol", "reasoning_effort": effort}); err == nil {
			t.Fatalf("accepted invalid effort %v", effort)
		}
	}
	if _, _, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"model": "unknown-custom-model", "reasoning_effort": "high"}); err == nil {
		t.Fatal("unknown model capability was assumed")
	}
}

func TestChatTaskReasoningEffortMatchesModelSupport(t *testing.T) {
	for _, mode := range []string{"chat", "responses"} {
		for _, model := range []string{"gpt-6-astra", "gpt-6.1-sol", "gpt-6.1-terra", "test-model"} {
			for _, enabled := range []bool{false, true} {
				t.Run(mode+"/"+model+"/"+map[bool]string{false: "quick", true: "deep"}[enabled], func(t *testing.T) {
					_, body, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"api_mode": mode, "model": model, "reasoning_enabled": enabled})
					if err != nil {
						t.Fatal(err)
					}
					want := "none"
					if enabled {
						want = "medium"
					} else if model == "gpt-6-astra" || model == "gpt-6.1-sol" {
						want = "low"
					}
					got := body["reasoning_effort"]
					if mode == "responses" {
						got = util.StringMap(body["reasoning"])["effort"]
					}
					if got != want {
						t.Fatalf("effort = %v, want %s", got, want)
					}
				})
			}
			_, body, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"api_mode": mode, "model": model})
			if err != nil || body["reasoning"] != nil || body["reasoning_effort"] != nil {
				t.Fatalf("unspecified reasoning was changed: %v, %v", body, err)
			}
		}
	}
}

func TestChatTaskEffortByModelAndProtocol(t *testing.T) {
	for _, tc := range []struct {
		model, mode, effort string
		path                []string
		want                string
	}{
		{"gpt-6.3-astra", "chat", "xhigh", []string{"reasoning_effort"}, "xhigh"},
		{"gpt-6.1-terra", "responses", "none", []string{"reasoning", "effort"}, "none"},
		{"gpt-5", "chat", "minimal", []string{"reasoning_effort"}, "minimal"},
		{"qwen4-max", "chat", "xhigh", []string{"reasoning_effort"}, "xhigh"},
		{"MiniMax-M4", "chat", "max", []string{"reasoning_effort"}, "max"},
		{"kimi-k3.1-pro", "chat", "low", []string{"reasoning_effort"}, "low"},
		{"glm-5.2", "chat", "high", []string{"reasoning_effort"}, "high"},
		{"gpt-5.4-pro", "responses", "xhigh", []string{"reasoning", "effort"}, "xhigh"},
		{"claude-sonnet-4-6", "messages", "max", []string{"output_config", "effort"}, "max"},
		{"claude-opus-4-7", "messages", "xhigh", []string{"thinking", "type"}, "adaptive"},
		{"models/gemini-3-flash-preview", "gemini", "minimal", []string{"generationConfig", "thinkingConfig", "thinkingLevel"}, "MINIMAL"},
		{"gemini-3.1-pro-preview", "chat", "medium", []string{"reasoning_effort"}, "medium"},
		{"deepseek-v4-pro", "chat", "none", []string{"thinking", "type"}, "disabled"},
		{"deepseek-flash", "responses", "max", []string{"reasoning", "effort"}, "max"},
	} {
		t.Run(tc.model+"/"+tc.mode, func(t *testing.T) {
			_, body, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"model": tc.model, "api_mode": tc.mode, "reasoning_effort": tc.effort, "prompt": "hello"})
			if err != nil {
				t.Fatal(err)
			}
			var got any = body
			for _, key := range tc.path {
				got = util.StringMap(got)[key]
			}
			if got != tc.want || tc.path[0] != "reasoning_effort" && body["reasoning_effort"] != nil {
				t.Fatalf("unexpected effort in %v", body)
			}
		})
	}
	for _, tc := range [][3]string{
		{"gpt-6.3-astra", "chat", "max"}, {"gpt-6.3-astra", "chat", "none"}, {"gpt-6.1-sol", "responses", "minimal"}, {"gpt-5.5", "chat", "max"},
		{"qwen4-max", "chat", "medium"}, {"glm-5.2", "chat", "low"}, {"grok-4.3", "responses", "high"},
		{"gemini-3-pro-preview", "gemini", "medium"}, {"claude-opus-4-6", "messages", "xhigh"},
		{"claude-opus-4-7", "chat", "high"}, {"deepseek-flash", "chat", "medium"}, {"gpt-5.4-pro", "chat", "high"},
	} {
		if _, _, err := ChatTaskRequest(models.ModelCallMethod{}, map[string]any{"model": tc[0], "api_mode": tc[1], "reasoning_effort": tc[2]}); err == nil {
			t.Errorf("accepted %v", tc)
		}
	}
}
