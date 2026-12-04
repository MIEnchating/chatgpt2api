package protocol

import (
	"encoding/json"
	"fmt"

	"chatgpt2api/internal/util"
)

// NativeChatStream assembles transport events and requires an explicit terminal event.
type NativeChatStream struct {
	Mode       string
	Result     map[string]any
	blocks     []map[string]any
	arguments  map[int]string
	stopped    bool
	openBlocks map[int]bool
}

func (s *NativeChatStream) Add(event map[string]any) (string, string, error) {
	if s.Result == nil {
		s.Result = map[string]any{}
		s.arguments = map[int]string{}
		s.openBlocks = map[int]bool{}
	}
	text, thinking := "", ""
	if event["error"] != nil || event["type"] == "error" {
		return "", "", fmt.Errorf("native stream error: %v", event["error"])
	}
	if s.Mode == "gemini" {
		if v, ok := event["usageMetadata"]; ok {
			s.Result["usageMetadata"] = v
		}
		for _, c := range util.AsMapSlice(event["candidates"]) {
			if util.ToInt(c["index"], 0) != 0 {
				continue
			}
			for _, p := range util.AsMapSlice(util.StringMap(c["content"])["parts"]) {
				s.blocks = append(s.blocks, util.CopyMap(p))
				if v, ok := p["text"].(string); ok {
					if p["thought"] == true {
						thinking += v
					} else {
						text += v
					}
				}
			}
			if finish := util.Clean(c["finishReason"]); finish != "" {
				s.stopped = true
				s.Result["candidates"] = []map[string]any{{"content": map[string]any{"role": "model", "parts": s.blocks}, "finishReason": finish}}
			}
		}
		return text, thinking, nil
	}
	switch event["type"] {
	case "message_start":
		s.Result = util.CopyMap(util.StringMap(event["message"]))
	case "content_block_start":
		i := util.ToInt(event["index"], -1)
		if i != len(s.blocks) {
			return "", "", fmt.Errorf("invalid native content block index")
		}
		block := util.CopyMap(util.StringMap(event["content_block"]))
		s.blocks = append(s.blocks, block)
		s.openBlocks[i] = true
		text, _ = block["text"].(string)
		thinking, _ = block["thinking"].(string)
	case "content_block_delta":
		i := util.ToInt(event["index"], -1)
		if i < 0 || i >= len(s.blocks) {
			return "", "", fmt.Errorf("invalid native content delta index")
		}
		b := s.blocks[i]
		d := util.StringMap(event["delta"])
		switch d["type"] {
		case "text_delta":
			text, _ = d["text"].(string)
			b["text"] = appendNativeText(b["text"], text)
		case "thinking_delta":
			thinking, _ = d["thinking"].(string)
			b["thinking"] = appendNativeText(b["thinking"], thinking)
		case "signature_delta":
			b["signature"] = util.Clean(b["signature"]) + util.Clean(d["signature"])
		case "input_json_delta":
			v, _ := d["partial_json"].(string)
			s.arguments[i] += v
		}
	case "content_block_stop":
		i := util.ToInt(event["index"], -1)
		if i < 0 || i >= len(s.blocks) {
			return "", "", fmt.Errorf("invalid native content stop index")
		}
		delete(s.openBlocks, i)
		if raw := s.arguments[i]; raw != "" {
			var input map[string]any
			if err := json.Unmarshal([]byte(raw), &input); err != nil || input == nil {
				return "", "", fmt.Errorf("invalid streamed function arguments")
			}
			s.blocks[i]["input"] = input
		}
	case "message_delta":
		if reason := util.StringMap(event["delta"])["stop_reason"]; reason != nil {
			s.Result["stop_reason"] = reason
		}
		usage := util.CopyMap(util.StringMap(s.Result["usage"]))
		for k, v := range util.StringMap(event["usage"]) {
			usage[k] = v
		}
		s.Result["usage"] = usage
	case "message_stop":
		s.stopped = true
	}
	return text, thinking, nil
}
func (s *NativeChatStream) Finish() (map[string]any, error) {
	if !s.stopped || len(s.openBlocks) > 0 {
		return nil, fmt.Errorf("native stream ended without terminal event")
	}
	if s.Mode == "messages" {
		s.Result["content"] = s.blocks
	}
	return NativeChatTaskData(s.Mode, s.Result)
}

// Keep streamed whitespace verbatim; trimming individual deltas changes the response.
func appendNativeText(existing any, delta string) string { v, _ := existing.(string); return v + delta }
