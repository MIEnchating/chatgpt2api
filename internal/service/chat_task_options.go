package service

import (
	"chatgpt2api/internal/protocol"
	"encoding/json"
	"fmt"
	"math"
	"slices"
)

func validReasoningEffort(effort string) bool {
	return slices.Contains([]string{"none", "minimal", "low", "medium", "high", "xhigh", "max"}, effort)
}

func ValidateChatTaskOptions(metadata map[string]any) error {
	if value, exists := metadata["call_method_id"]; exists {
		id, ok := value.(string)
		if !ok || !protocol.ValidCallMethodID(id) {
			return fmt.Errorf("无效的调用方式 ID")
		}
	}
	if value, exists := metadata["reasoning_effort"]; exists {
		effort, ok := value.(string)
		if !ok || effort == "" || effort == "auto" {
			return fmt.Errorf("reasoning_effort 必须是支持的思考强度")
		}
		if !validReasoningEffort(effort) {
			return fmt.Errorf("不支持的思考强度")
		}
	}
	if value, exists := metadata["api_mode"]; exists {
		mode, ok := value.(string)
		if !ok || !protocol.ValidChatAPIMode(mode) {
			return fmt.Errorf("api_mode 必须是 chat、responses、messages 或 gemini")
		}
	}
	for _, key := range []string{"reasoning_enabled", "stream"} {
		if value, exists := metadata[key]; exists {
			if _, ok := value.(bool); !ok {
				return fmt.Errorf("%s 必须是布尔值", key)
			}
		}
	}
	if value, exists := metadata["max_output_tokens"]; exists {
		var count float64
		switch number := value.(type) {
		case json.Number:
			parsed, err := number.Float64()
			if err != nil {
				return fmt.Errorf("max_output_tokens 必须是整数")
			}
			count = parsed
		case float64:
			count = number
		case int:
			count = float64(number)
		default:
			return fmt.Errorf("max_output_tokens 必须是整数")
		}
		if math.IsNaN(count) || math.IsInf(count, 0) || count < 1 || count > 128000 || math.Trunc(count) != count {
			return fmt.Errorf("max_output_tokens 必须是 1 到 128000 的整数")
		}
	}
	return nil
}
