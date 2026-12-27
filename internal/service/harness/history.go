// Package harness runs the agent state machine in the application process.
package harness

import (
	"chatgpt2api/internal/util"
	"encoding/json"
	"slices"
	"strings"
)

type object = map[string]any
type items = []object

func str(v any) string            { s, _ := v.(string); return s }
func encode(v any) string         { b, _ := json.Marshal(v); return string(b) }
func callName(call object) string { return str(util.StringMap(call["function"])["name"]) }
func toolResult(id, name, output any) object {
	return object{"type": "function_call_result", "status": "completed", "callId": id, "name": name, "output": output}
}

func importProtocol(messages items, omitted []string) items {
	out := items{}
	var pending items
	closeRound := func() {
		for _, call := range pending {
			out = append(out, toolResult(call["id"], callName(call), object{"type": "text", "text": encode(object{"ok": false, "code": "execution_unknown", "message": "原执行没有保存结果，请核对已有节点和任务，不重复创建或提交。"})}))
		}
		pending = nil
	}
	for _, m := range messages {
		if m["role"] == "tool" {
			for i, call := range pending {
				if call["id"] == m["toolCallId"] {
					name := str(m["name"])
					if name == "" {
						name = "unknown"
					}
					out = append(out, toolResult(call["id"], name, object{"type": "text", "text": str(m["content"])}))
					pending = slices.Delete(pending, i, i+1)
					break
				}
			}
			continue
		}
		closeRound()
		if m["role"] == "assistant" {
			for _, call := range util.AsMapSlice(m["toolCalls"]) {
				if !slices.Contains(omitted, str(call["id"])) {
					pending = append(pending, object{"id": call["id"], "function": object{"name": call["name"], "arguments": encode(call["arguments"])}})
				}
			}
			out = append(out, modelOutput(object{"reasoning_content": m["reasoningContent"], "response_items": m["responseItems"], "text_response": m["content"]}, pending)...)
			continue
		}
		role := "user"
		if m["role"] == "system" {
			role = "system"
		}
		content := m["content"]
		if _, ok := content.(string); !ok {
			parts := items{}
			for _, p := range util.AsMapSlice(content) {
				if p["type"] == "image_url" {
					parts = append(parts, object{"type": "input_image", "image": util.StringMap(p["image_url"])["url"], "detail": "auto"})
				} else {
					parts = append(parts, object{"type": "input_text", "text": p["text"]})
				}
			}
			content = parts
		}
		out = append(out, object{"role": role, "content": content})
	}
	closeRound()
	return out
}

func modelOutput(turn object, calls items) items {
	out := items{}
	if str(turn["reasoning_content"]) != "" || turn["response_items"] != nil {
		data := object{}
		if v := turn["reasoning_content"]; v != nil {
			data["reasoningContent"] = v
		}
		if v := turn["response_items"]; v != nil {
			data["responseItems"] = v
		}
		out = append(out, object{"type": "reasoning", "content": items{}, "providerData": data})
	}
	if text := str(turn["text_response"]); text != "" {
		out = append(out, object{"type": "message", "role": "assistant", "status": "completed", "content": items{{"type": "output_text", "text": text}}})
	}
	for _, c := range calls {
		f := util.StringMap(c["function"])
		out = append(out, object{"type": "function_call", "callId": c["id"], "name": f["name"], "arguments": f["arguments"], "status": "completed"})
	}
	return out
}

func isImage(p object) bool { return p["type"] == "image" || p["type"] == "input_image" }
func messageContent(content any) any {
	if _, ok := content.(string); ok {
		return content
	}
	parts := items{}
	for _, p := range util.AsMapSlice(content) {
		if !isImage(p) {
			parts = append(parts, object{"type": "text", "text": p["text"]})
			continue
		}
		url := str(p["image"])
		if url == "" {
			url = str(util.StringMap(p["image"])["url"])
		}
		detail := str(p["detail"])
		if detail == "" {
			detail = "auto"
		}
		parts = append(parts, object{"type": "image_url", "image_url": object{"url": url, "detail": detail}})
	}
	return parts
}
func resultText(output any) string {
	if s, ok := output.(string); ok {
		return s
	}
	if o, ok := output.(object); ok && o["type"] == "text" {
		return str(o["text"])
	}
	if parts := util.AsMapSlice(output); len(parts) > 0 {
		var texts []string
		for _, p := range parts {
			if p["type"] == "text" || p["type"] == "input_text" {
				texts = append(texts, str(p["text"]))
			}
		}
		return strings.Join(texts, "\n")
	}
	return encode(output)
}

// Adjacent reasoning, assistant text and calls share one assistant message.
func messages(input items, instructions string, protocol bool) items {
	out := items{}
	if instructions != "" {
		out = append(out, object{"role": "system", "content": instructions})
	}
	var assistant object
	for _, item := range input {
		if item["type"] == "function_call" || item["type"] == "reasoning" || item["role"] == "assistant" {
			if assistant == nil {
				assistant = object{"role": "assistant", "content": ""}
				out = append(out, assistant)
			}
			switch item["type"] {
			case "reasoning":
				data := util.StringMap(item["providerData"])
				for source, target := range map[string]string{"reasoningContent": "reasoning_content", "responseItems": "response_items"} {
					if protocol {
						target = source
					}
					if v, ok := data[source]; ok {
						assistant[target] = v
					}
				}
			case "function_call":
				if protocol {
					var args object
					json.Unmarshal([]byte(str(item["arguments"])), &args)
					assistant["toolCalls"] = append(util.AsMapSlice(assistant["toolCalls"]), object{"id": item["callId"], "name": item["name"], "arguments": args})
				} else {
					assistant["tool_calls"] = append(util.AsMapSlice(assistant["tool_calls"]), object{"id": item["callId"], "type": "function", "function": object{"name": item["name"], "arguments": item["arguments"]}})
				}
			default:
				text := str(item["content"])
				for _, p := range util.AsMapSlice(item["content"]) {
					if p["type"] == "output_text" {
						text += str(p["text"])
					}
				}
				assistant["content"] = str(assistant["content"]) + text
			}
			continue
		}
		assistant = nil
		if item["type"] == "function_call_result" {
			idKey := "tool_call_id"
			if protocol {
				idKey = "toolCallId"
			}
			out = append(out, object{"role": "tool", idKey: item["callId"], "name": item["name"], "content": resultText(item["output"])})
			if slices.ContainsFunc(util.AsMapSlice(item["output"]), isImage) {
				out = append(out, object{"role": "user", "content": messageContent(item["output"])})
			}
		} else if role := str(item["role"]); role == "system" || role == "user" || role == "developer" {
			if role == "developer" {
				role = "system"
			}
			out = append(out, object{"role": role, "content": messageContent(item["content"])})
		}
	}
	return out
}
