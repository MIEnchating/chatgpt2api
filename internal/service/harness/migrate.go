package harness

import (
	"encoding/json"
	"errors"
	"reflect"
	"slices"

	"chatgpt2api/internal/util"
)

func comparableItem(item object) object {
	c := util.CopyMap(item)
	if c["type"] == "function_call" || c["type"] == "function_call_result" {
		delete(c, "id")
	}
	if c["status"] == nil {
		delete(c, "status")
	}
	return c
}

func committedUser(item object) bool {
	if item["role"] != "user" {
		return false
	}
	if _, ok := item["content"].(string); ok {
		return true
	}
	parts, ok := item["content"].([]any)
	if !ok || len(parts) == 0 {
		return false
	}
	for _, v := range parts {
		p := util.StringMap(v)
		_, text := p["text"].(string)
		_, image := p["image"].(string)
		if !(p["type"] == "input_text" && text || p["type"] == "input_image" && image) {
			return false
		}
	}
	return true
}

// Convert the previously persisted SDK approval format exactly once.
func (r *runner) migrate() error {
	var src object
	if err := json.Unmarshal([]byte(r.cfg.State), &src); err != nil {
		return err
	}
	generated, ok := src["generatedItems"].([]any)
	turn, valid := util.StrictInt(src["currentTurn"])
	input := util.AsMapSlice(src["originalInput"])
	if text, isText := src["originalInput"].(string); isText {
		input = items{{"role": "user", "content": text}}
	}
	if !ok || !valid || turn < 0 || input == nil || src["$schemaVersion"] != "1.23" {
		return errors.New("旧 Agent 检查点格式无法核对，原任务数据已保留")
	}
	pending, _ := src["pendingInput"].([]any)
	if src["pendingSessionHistoryTransaction"] != nil || src["pendingSessionWrite"] != nil || len(pending) > 0 {
		return errors.New("旧 Agent 检查点包含未确认的历史事务或输入，原任务数据已保留，请先在升级前完成该任务")
	}
	history := input
	for _, v := range generated {
		item := util.StringMap(v)
		if item["type"] == "tool_approval_item" {
			continue
		}
		raw, ok := item["rawItem"].(object)
		if !ok || !slices.Contains([]string{"input_item", "message_output_item", "tool_call_item", "tool_call_output_item", "reasoning_item"}, str(item["type"])) {
			return errors.New("旧 Agent 检查点包含无法迁移的记录，原任务数据已保留")
		}
		history = append(history, raw)
	}
	conflict := errors.New("旧 Agent 检查点与已保存历史不一致，原任务数据已保留")
	matched := 0
	for _, item := range r.stored {
		if matched < len(history) && reflect.DeepEqual(comparableItem(item), comparableItem(history[matched])) {
			matched++
			continue
		}
		if !committedUser(item) {
			return conflict
		}
	}
	if matched < len(r.stored) {
		if matched != len(history) {
			return conflict
		}
		history = slices.Clone(r.stored)
	} else {
		copy(history, r.stored)
	}
	r.state = state{Version: version, History: history, Turns: turn, MaxTurns: r.cfg.MaxTurns, Pending: items{}, Status: "running"}
	calls := map[string]string{}
	var completion object
	for i, item := range history {
		if item["role"] == "user" {
			r.CurrentStart = i
		}
		id, name := str(item["callId"]), str(item["name"])
		switch item["type"] {
		case "function_call":
			var args object
			if _, seen := calls[id]; seen || id == "" || name == "" || json.Unmarshal([]byte(str(item["arguments"])), &args) != nil || args == nil {
				return errors.New("旧 Agent 工具调用无法核对，原任务数据已保留")
			}
			calls[id] = name
		case "function_call_result":
			if name == "" || calls[id] != name {
				return errors.New("旧 Agent 工具结果无法核对，原任务数据已保留")
			}
			calls[id] = ""
			var result object
			if name == r.cfg.CompletionTool && json.Unmarshal([]byte(resultText(item["output"])), &result) == nil && result["ok"] == true {
				completion = result
			}
		}
	}
	for _, item := range history {
		if item["type"] == "function_call" && calls[str(item["callId"])] != "" {
			r.Pending = append(r.Pending, object{"id": item["callId"], "type": "function", "function": object{"name": item["name"], "arguments": item["arguments"]}})
		}
	}
	r.Batch = approvalBatch(r.Pending)
	step := util.StringMap(src["currentStep"])
	if len(r.Pending) == 0 && step["type"] == "next_step_final_output" && (completion != nil || r.cfg.Conversation) {
		r.Status = "finished"
		r.Output = str(completion["text"])
		if r.Output == "" {
			r.Output = str(step["output"])
		}
	}
	return nil
}
