package protocol

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strings"

	"chatgpt2api/internal/util"
	"github.com/google/uuid"
)

func ValidChatAPIMode(mode string) bool {
	return mode == "chat" || mode == "responses" || mode == "messages" || mode == "gemini"
}

// NativeChatTaskRequest translates the common conversation without leaking relay metadata.
func NativeChatTaskRequest(p map[string]any, mode string) (string, map[string]any, error) {
	body := util.CopyMap(p)
	for _, key := range []string{"messages", "prompt", "tools", "tool_choice", "parallel_tool_calls", "stream_options", "reasoning_enabled", "reasoning_effort", "max_output_tokens", "prompt_cache_key", "n", "temperature", "top_p"} {
		delete(body, key)
	}
	effort := util.Clean(p["reasoning_effort"])
	messages := util.AsMapSlice(p["messages"])
	if len(messages) == 0 && util.Clean(p["prompt"]) != "" {
		messages = []map[string]any{{"role": "user", "content": p["prompt"]}}
	}
	var system []string
	turns := []map[string]any{}
	callNames := map[string]string{}
	for _, m := range messages {
		role := util.Clean(m["role"])
		if role == "system" || role == "developer" {
			text, ok := m["content"].(string)
			if !ok {
				return "", nil, fmt.Errorf("system content must be text")
			}
			system = append(system, text)
			continue
		}
		if role != "user" && role != "assistant" && role != "tool" {
			return "", nil, fmt.Errorf("unsupported conversation role %q", role)
		}
		parts := []map[string]any{}
		for _, c := range util.AsMapSlice(m["tool_calls"]) {
			callNames[util.Clean(c["id"])] = util.Clean(util.StringMap(c["function"])["name"])
		}
		if role == "assistant" {
			for _, item := range util.AsMapSlice(m["response_items"]) {
				if item["type"] == "native" && item["protocol"] == mode {
					parts = append(parts, util.AsMapSlice(item["content"])...)
				}
			}
		}
		if len(parts) == 0 && role != "tool" {
			var err error
			parts, err = nativeChatContent(m["content"], mode)
			if err != nil {
				return "", nil, err
			}
			for _, c := range util.AsMapSlice(m["tool_calls"]) {
				f := util.StringMap(c["function"])
				args := map[string]any{}
				if err := json.Unmarshal([]byte(util.Clean(f["arguments"])), &args); err != nil || args == nil {
					return "", nil, fmt.Errorf("invalid function arguments")
				}
				if mode == "messages" {
					parts = append(parts, map[string]any{"type": "tool_use", "id": c["id"], "name": f["name"], "input": args})
				} else {
					parts = append(parts, map[string]any{"functionCall": map[string]any{"id": c["id"], "name": f["name"], "args": args}})
				}
			}
		}
		if role == "tool" {
			id := util.Clean(m["tool_call_id"])
			if mode == "messages" {
				parts = append(parts, map[string]any{"type": "tool_result", "tool_use_id": id, "content": m["content"]})
			} else {
				name := callNames[id]
				if name == "" {
					return "", nil, fmt.Errorf("tool response has no matching function call")
				}
				response := map[string]any{}
				if json.Unmarshal([]byte(util.Clean(m["content"])), &response) != nil || response == nil {
					response = map[string]any{"result": m["content"]}
				}
				parts = append(parts, map[string]any{"functionResponse": map[string]any{"id": id, "name": name, "response": response}})
			}
			role = "user"
		}
		if len(parts) == 0 {
			continue
		}
		field := "content"
		if mode == "gemini" {
			field = "parts"
			if role == "assistant" {
				role = "model"
			}
		}
		// Native APIs require consecutive tool results to share one user turn.
		if len(turns) > 0 && turns[len(turns)-1]["role"] == role {
			last := turns[len(turns)-1]
			last[field] = append(util.AsMapSlice(last[field]), parts...)
		} else {
			turns = append(turns, map[string]any{"role": role, field: parts})
		}
	}
	defs := []map[string]any{}
	for _, t := range util.AsMapSlice(p["tools"]) {
		f := util.StringMap(t["function"])
		if t["type"] != "function" || util.Clean(f["name"]) == "" {
			return "", nil, fmt.Errorf("only named function tools are supported")
		}
		schema := f["parameters"]
		if schema == nil {
			schema = map[string]any{"type": "object", "properties": map[string]any{}}
		}
		if mode == "messages" {
			defs = append(defs, map[string]any{"name": f["name"], "description": f["description"], "input_schema": schema})
		} else {
			defs = append(defs, map[string]any{"name": f["name"], "description": f["description"], "parametersJsonSchema": schema})
		}
	}
	choice := util.Clean(p["tool_choice"])
	name := ""
	if obj, ok := p["tool_choice"].(map[string]any); ok {
		name = util.Clean(util.StringMap(obj["function"])["name"])
		if obj["type"] != "function" || name == "" {
			return "", nil, fmt.Errorf("invalid function tool choice")
		}
		choice = "named"
	}
	if choice != "" && choice != "auto" && choice != "none" && choice != "required" && choice != "named" {
		return "", nil, fmt.Errorf("unsupported tool choice")
	}
	if mode == "messages" {
		if effort == "none" {
			body["thinking"] = map[string]any{"type": "disabled"}
		} else if effort != "" {
			body["output_config"] = map[string]any{"effort": effort}
			model := util.Clean(p["model"])
			if strings.HasPrefix(model, "claude-") && strings.Contains(model, "-4-") && !strings.Contains(model, "-4-5") {
				body["thinking"] = map[string]any{"type": "adaptive"}
			}
		}
		body["messages"] = turns
		body["max_tokens"] = 8192
		if v, ok := p["max_output_tokens"]; ok {
			body["max_tokens"] = v
		}
		if len(system) > 0 {
			body["system"] = strings.Join(system, "\n\n")
		}
		for _, k := range []string{"temperature", "top_p"} {
			if v, ok := p[k]; ok {
				body[k] = v
			}
		}
		if len(defs) > 0 {
			body["tools"] = defs
			if choice != "" {
				kind := map[string]string{"auto": "auto", "none": "none", "required": "any", "named": "tool"}[choice]
				c := map[string]any{"type": kind}
				if name != "" {
					c["name"] = name
				}
				body["tool_choice"] = c
			}
		}
		return "/v1/messages", body, nil
	}
	delete(body, "model")
	delete(body, "stream")
	body["contents"] = turns
	if len(system) > 0 {
		body["systemInstruction"] = map[string]any{"parts": []map[string]any{{"text": strings.Join(system, "\n\n")}}}
	}
	generation := map[string]any{}
	if effort != "" {
		generation["thinkingConfig"] = map[string]any{"thinkingLevel": strings.ToUpper(effort)}
	}
	if v, ok := p["max_output_tokens"]; ok {
		generation["maxOutputTokens"] = v
	}
	for from, to := range map[string]string{"temperature": "temperature", "top_p": "topP"} {
		if v, ok := p[from]; ok {
			generation[to] = v
		}
	}
	if len(generation) > 0 {
		body["generationConfig"] = generation
	}
	if len(defs) > 0 {
		body["tools"] = []map[string]any{{"functionDeclarations": defs}}
		if choice != "" {
			c := map[string]any{"mode": map[string]string{"auto": "AUTO", "none": "NONE", "required": "ANY", "named": "ANY"}[choice]}
			if name != "" {
				c["allowedFunctionNames"] = []string{name}
			}
			body["toolConfig"] = map[string]any{"functionCallingConfig": c}
		}
	}
	model := util.Clean(p["model"])
	model = strings.TrimPrefix(model, "models/")
	if model == "" || strings.ContainsAny(model, "/\\?#") {
		return "", nil, fmt.Errorf("invalid Gemini model name")
	}
	action := ":generateContent"
	if p["stream"] == true {
		action = ":streamGenerateContent?alt=sse"
	}
	return "/v1beta/models/" + url.PathEscape(model) + action, body, nil
}

func nativeChatContent(content any, mode string) ([]map[string]any, error) {
	parts := []map[string]any{}
	if text, ok := content.(string); ok {
		if text != "" {
			if mode == "messages" {
				parts = append(parts, map[string]any{"type": "text", "text": text})
			} else {
				parts = append(parts, map[string]any{"text": text})
			}
		}
		return parts, nil
	}
	if content == nil {
		return parts, nil
	}
	for _, p := range util.AsMapSlice(content) {
		if p["type"] == "text" {
			if mode == "messages" {
				parts = append(parts, map[string]any{"type": "text", "text": p["text"]})
			} else {
				parts = append(parts, map[string]any{"text": p["text"]})
			}
			continue
		}
		if p["type"] != "image_url" {
			return nil, fmt.Errorf("unsupported native content type")
		}
		u := util.Clean(util.StringMap(p["image_url"])["url"])
		if strings.HasPrefix(u, "data:") {
			meta, data, ok := strings.Cut(strings.TrimPrefix(u, "data:"), ",")
			mime, base64 := strings.CutSuffix(meta, ";base64")
			if !ok || !base64 || !strings.HasPrefix(mime, "image/") {
				return nil, fmt.Errorf("invalid image data URL")
			}
			if mode == "messages" {
				parts = append(parts, map[string]any{"type": "image", "source": map[string]any{"type": "base64", "media_type": mime, "data": data}})
			} else {
				parts = append(parts, map[string]any{"inlineData": map[string]any{"mimeType": mime, "data": data}})
			}
		} else if mode == "messages" && (strings.HasPrefix(u, "https://") || strings.HasPrefix(u, "http://")) {
			parts = append(parts, map[string]any{"type": "image", "source": map[string]any{"type": "url", "url": u}})
		} else {
			return nil, fmt.Errorf("Gemini 图片需要 data URL 或上传后的原生文件；不能直接传普通网页图片地址")
		}
	}
	return parts, nil
}

// NativeChatTaskData preserves native blocks (including signatures) for subsequent tool turns.
func NativeChatTaskData(mode string, result map[string]any) (map[string]any, error) {
	parts := util.AsMapSlice(result["content"])
	finish := util.Clean(result["stop_reason"])
	usage := util.StringMap(result["usage"])
	if mode == "gemini" {
		candidates := util.AsMapSlice(result["candidates"])
		if len(candidates) == 0 {
			return nil, fmt.Errorf("Gemini returned no candidate: %v", result["promptFeedback"])
		}
		parts = util.AsMapSlice(util.StringMap(candidates[0]["content"])["parts"])
		finish = util.Clean(candidates[0]["finishReason"])
		usage = nativeChatUsage(mode, util.StringMap(result["usageMetadata"]))
	} else {
		usage = nativeChatUsage(mode, usage)
	}
	if finish == "" {
		return nil, fmt.Errorf("native response ended without a finish reason")
	}
	var text, reasoning strings.Builder
	calls := []map[string]any{}
	for _, p := range parts {
		if v, ok := p["text"].(string); ok {
			if p["thought"] == true {
				reasoning.WriteString(v)
			} else {
				text.WriteString(v)
			}
		}
		if p["type"] == "thinking" {
			reasoning.WriteString(util.Clean(p["thinking"]))
		}
		name := ""
		var args any
		id := ""
		if p["type"] == "tool_use" {
			name = util.Clean(p["name"])
			args = p["input"]
			id = util.Clean(p["id"])
		}
		if f, ok := p["functionCall"].(map[string]any); ok {
			name = util.Clean(f["name"])
			args = f["args"]
			id = util.Clean(f["id"])
			if id == "" {
				id = "gemini-call-" + uuid.NewString()
			}
		}
		if name != "" {
			if args == nil {
				args = map[string]any{}
			}
			if _, ok := args.(map[string]any); !ok {
				return nil, fmt.Errorf("native function arguments must be an object")
			}
			b, err := json.Marshal(args)
			if err != nil {
				return nil, err
			}
			calls = append(calls, map[string]any{"id": id, "type": "function", "function": map[string]any{"name": name, "arguments": string(b)}})
			if mode == "gemini" {
				util.StringMap(p["functionCall"])["id"] = id
			}
		}
	}
	switch finish {
	case "max_tokens", "MAX_TOKENS":
		finish = "length"
	case "tool_use":
		finish = "tool_calls"
	case "end_turn", "stop_sequence", "STOP":
		finish = "stop"
	default:
		return nil, fmt.Errorf("native response stopped: %s", finish)
	}
	if len(calls) > 0 && finish != "length" {
		finish = "tool_calls"
	}
	if text.Len() == 0 && len(calls) == 0 && finish != "length" {
		return nil, fmt.Errorf("模型没有返回文本内容或工具调用")
	}
	return map[string]any{"text_response": text.String(), "reasoning_content": reasoning.String(), "tool_calls": calls, "finish_reason": finish, "usage": usage, "response_items": []map[string]any{{"type": "native", "protocol": mode, "content": parts}}}, nil
}

// Native usage omits counters the provider did not report, including unknown zeros.
func nativeChatUsage(mode string, raw map[string]any) map[string]any {
	out := map[string]any{}
	count := func(key string) (int, bool) {
		if _, text := raw[key].(string); text {
			return 0, false
		}
		n, ok := util.StrictInt(raw[key])
		return n, ok && n >= 0 && int64(n) <= 1<<53-1
	}
	details := map[string]any{}
	if mode == "gemini" {
		if n, ok := count("promptTokenCount"); ok {
			out["prompt_tokens"] = n
		}
		thoughts, _ := count("thoughtsTokenCount")
		if n, ok := count("candidatesTokenCount"); ok {
			out["completion_tokens"] = n + thoughts
		}
		if n, ok := count("totalTokenCount"); ok {
			out["total_tokens"] = n
		}
		if n, ok := count("cachedContentTokenCount"); ok {
			details["cached_tokens"] = n
		}
		if n, ok := count("thoughtsTokenCount"); ok {
			out["completion_tokens_details"] = map[string]any{"reasoning_tokens": n}
		}
	} else {
		read, readOK := count("cache_read_input_tokens")
		write, writeOK := count("cache_creation_input_tokens")
		if readOK {
			details["cached_tokens"] = read
		}
		if writeOK {
			details["cache_write_tokens"] = write
		}
		input, inputOK := count("input_tokens")
		output, outputOK := count("output_tokens")
		if inputOK {
			out["prompt_tokens"] = input + read + write
		}
		if outputOK {
			out["completion_tokens"] = output
		}
		if inputOK && outputOK {
			out["total_tokens"] = input + read + write + output
		}
	}
	if len(details) > 0 {
		out["prompt_tokens_details"] = details
	}
	return out
}
