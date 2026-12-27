package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"slices"
	"sort"
	"strings"
	"time"

	"chatgpt2api/internal/model"
	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/service"
	"chatgpt2api/internal/util"
)

type agentModelLogUsageKey struct{}

type agentModelMetrics struct {
	tokens       map[string]int64
	inflight     int64
	dispatchedAt time.Time
	upstreamTime time.Duration
	actualCost   *float64
}

// Capture only upstream-reported costs. Missing charges must not appear as free calls.
func (m *agentModelMetrics) record(usage map[string]any, responses bool) {
	m.tokens = service.AgentModelUsage(usage, responses)
	var cost float64
	switch n := usage["actual_cost"].(type) {
	case float64:
		cost = n
	case json.Number:
		value, err := n.Float64()
		if err != nil {
			return
		}
		cost = value
	default:
		return
	}
	if cost >= 0 && !math.IsNaN(cost) && !math.IsInf(cost, 0) {
		m.actualCost = &cost
	}
}

func (a *App) runLoggedChatTask(ctx context.Context, identity service.Identity, payload map[string]any) (map[string]any, error) {
	if project, ok := payload["motion_project_id"].(string); ok {
		images, media, err := a.prepareMotionAssets(ctx, identity, payload)
		if err != nil {
			return nil, err
		}
		chat := chatTaskRequestMetadata(payload)
		chat["model"] = payload["model"]
		chat["messages"] = service.MotionAssetMessages(util.AsMapSlice(payload["messages"]), images, media)
		chat[service.TextOutputCallbackPayloadKey] = payload[service.TextOutputCallbackPayloadKey]
		task := &motionModelTask{project: project, id: util.Clean(payload["client_task_id"])}
		return a.runMotionModel(ctx, identity, task, chat, "planning", "导演规划")
	}
	return a.runLoggedChatTaskWithContext(ctx, identity, payload, "/api/creation-tasks/chat-completions", "文本生成")
}

func (a *App) runLoggedChatTaskWithContext(ctx context.Context, identity service.Identity, payload map[string]any, endpoint, summary string) (map[string]any, error) {
	return a.runLoggedChatTaskCaptured(ctx, identity, payload, endpoint, summary, payloadAuditCapture(payload))
}

// Resolve preferences only after applying the actual transport binding.
func (a *App) applyTextReasoningPreference(identity service.Identity, payload map[string]any, method model.ModelCallMethod) error {
	if _, explicit := payload["reasoning_effort"]; explicit || payload["reasoning_enabled"] != nil {
		return nil
	}
	levels := model.ChatReasoningEfforts(method.ReasoningTarget(util.Clean(payload["model"])), util.Clean(payload["api_mode"]))
	if len(levels) == 0 {
		return nil
	}
	preferences, err := a.imagePreferences.Preferences(identityScope(identity))
	if err != nil {
		return err
	}
	if slices.Contains(levels, preferences.DefaultTextReasoningEffort) {
		payload["reasoning_effort"] = preferences.DefaultTextReasoningEffort
	} else {
		payload["reasoning_effort"] = levels[0]
	}
	return nil
}

// runLoggedChatTaskCaptured lets sensitive agent inputs use a metadata-only audit record.
func (a *App) runLoggedChatTaskCaptured(ctx context.Context, identity service.Identity, payload map[string]any, endpoint, summary string, requestCapture auditRequestCapture) (map[string]any, error) {
	defaultMode := "chat"
	if endpoint == "/api/agent-model" {
		defaultMode = "responses"
	}
	a.applyUserTextCallMethod(identity, payload, defaultMode)
	ctx, _ = protocol.WithAccountUsageTracker(ctx)
	start := time.Now()
	payload["owner_id"] = identityScope(identity)
	payload["owner_name"] = identityDisplayName(identity)
	if _, set := payload["stream"]; !set {
		payload["stream"] = true
	}
	model := firstNonEmpty(util.Clean(payload["model"]), a.defaultChatModel())
	if err := a.attachRelayAPIKeyForIdentity(ctx, identity, payload); err != nil {
		a.logCall(ctx, identity, summary, http.MethodPost, endpoint, model, start, "failed", protocolErrorHTTPStatus(err), err.Error(), nil, requestCapture)
		return nil, err
	}
	resolved, method, err := a.resolveTextCallMethod(payload)
	if err == nil {
		payload = resolved
		err = a.applyTextReasoningPreference(identity, payload, method)
	}
	if err != nil {
		a.logCall(ctx, identity, summary, http.MethodPost, endpoint, model, start, "failed", protocolErrorHTTPStatus(err), err.Error(), nil, requestCapture)
		return nil, err
	}
	agentCall := endpoint == "/api/agent-model" || payload["prompt_cache_key"] != nil
	if agentCall && payload["stream"] == true && (payload["api_mode"] == "chat" || util.Clean(payload["api_mode"]) == "") {
		payload["stream_options"] = map[string]any{"include_usage": true}
	}
	var metrics agentModelMetrics
	if agentCall {
		before, _ := ctx.Value(agentModelDispatchKey{}).(func() error)
		ctx = context.WithValue(ctx, agentModelDispatchKey{}, func() error {
			if before != nil {
				if err := before(); err != nil {
					return err
				}
			}
			if metrics.inflight == 0 {
				metrics.inflight = a.agentModelInflight.Add(1)
				metrics.dispatchedAt = time.Now()
			}
			return nil
		})
	}
	result, err := func() (map[string]any, error) {
		defer func() {
			if metrics.inflight > 0 {
				metrics.upstreamTime = time.Since(metrics.dispatchedAt)
				a.agentModelInflight.Add(-1)
			}
		}()
		return a.executeChatTaskRequest(ctx, payload)
	}()
	data := chatCompletionTaskData(result)
	if agentCall {
		metrics.record(util.StringMap(data["usage"]), payload["api_mode"] == "responses")
		ctx = context.WithValue(ctx, agentModelLogUsageKey{}, metrics)
	}
	if err != nil {
		a.logCall(ctx, identity, summary, http.MethodPost, endpoint, model, start, "failed", protocolErrorHTTPStatus(err), err.Error(), nil, requestCapture)
		return result, err
	}
	if util.Clean(data["text_response"]) == "" && len(util.AsMapSlice(data["tool_calls"])) == 0 && data["finish_reason"] != "length" && data["finish_reason"] != "incomplete" {
		err = errors.New("模型没有返回文本内容或工具调用")
		a.logCall(ctx, identity, summary, http.MethodPost, endpoint, model, start, "failed", http.StatusBadGateway, err.Error(), nil, requestCapture)
		return result, err
	}
	a.logCall(ctx, identity, summary, http.MethodPost, endpoint, model, start, "success", http.StatusOK, "", nil, requestCapture)
	return map[string]any{
		"created":     result["created"],
		"output_type": "text",
		"data":        []map[string]any{data},
	}, nil
}

func chatCompletionTaskData(result map[string]any) map[string]any {
	for _, item := range util.AsMapSlice(result["data"]) {
		data := map[string]any{}
		for _, key := range []string{"finish_reason", "usage", "response_items", "output_duration_ms"} {
			if value, ok := item[key]; ok {
				data[key] = value
			}
		}
		if text, ok := item["text_response"].(string); ok && text != "" {
			data["text_response"] = text
		}
		if reasoning, ok := item["reasoning_content"].(string); ok {
			data["reasoning_content"] = reasoning
		}
		if calls := util.AsMapSlice(item["tool_calls"]); len(calls) > 0 {
			data["tool_calls"] = calls
		}
		if len(data) > 0 {
			return data
		}
	}
	for _, choice := range util.AsMapSlice(result["choices"]) {
		message := util.StringMap(choice["message"])
		data := map[string]any{}
		if value, ok := choice["finish_reason"]; ok {
			data["finish_reason"] = value
		}
		if value, ok := result["usage"]; ok {
			data["usage"] = value
		}
		if value, ok := result["output_duration_ms"]; ok {
			data["output_duration_ms"] = value
		}
		if text := chatCompletionContentRawText(message["content"]); text != "" {
			data["text_response"] = text
		}
		if reasoning, ok := message["reasoning_content"].(string); ok {
			data["reasoning_content"] = reasoning
		}
		if calls := util.AsMapSlice(message["tool_calls"]); len(calls) > 0 {
			data["tool_calls"] = calls
		}
		if len(data) > 0 {
			return data
		}
	}
	return map[string]any{}
}

// chatOutputClock observes output chunks only, excluding request wait and terminal usage events.
type chatOutputClock struct{ first, last time.Time }

func (c *chatOutputClock) observe(now time.Time) {
	if c.first.IsZero() {
		c.first = now
	}
	c.last = now
}

func (c chatOutputClock) durationMS() int64 {
	if c.first.IsZero() {
		return 0
	}
	return c.last.Sub(c.first).Milliseconds()
}

func collectRelayChatTaskStream(payload map[string]any, stream *protocol.StreamResult) (map[string]any, error) {
	created := time.Now().Unix()
	model := ""
	var text strings.Builder
	var reasoning strings.Builder
	var finishReason string
	var outputClock chatOutputClock
	var usage any
	toolCalls := map[int]*chatCompletionToolCallParts{}
	onProgress := relayTextTaskProgressCallback(payload)

	for item := range stream.Items {
		if item == nil {
			continue
		}
		hasOutput := chatCompletionStreamTextDelta(item) != ""
		for _, choice := range util.AsMapSlice(item["choices"]) {
			delta := util.StringMap(choice["delta"])
			if util.Clean(delta["reasoning_content"]) != "" || len(util.AsMapSlice(delta["tool_calls"])) > 0 {
				hasOutput = true
			}
		}
		if hasOutput {
			outputClock.observe(time.Now())
		}
		if value, ok := item["usage"]; ok && value != nil {
			usage = value
		}
		if value := util.ToInt(item["created"], 0); value > 0 {
			created = int64(value)
		}
		if model == "" {
			model = util.Clean(item["model"])
		}
		if delta := chatCompletionStreamTextDelta(item); delta != "" {
			text.WriteString(delta)
			if onProgress != nil {
				onProgress(text.String())
			}
		}
		for _, choice := range util.AsMapSlice(item["choices"]) {
			if value := util.Clean(choice["finish_reason"]); value != "" {
				finishReason = value
			}
			delta := util.StringMap(choice["delta"])
			if value, ok := delta["reasoning_content"].(string); ok {
				reasoning.WriteString(value)
			}
			appendChatCompletionToolCallParts(toolCalls, delta["tool_calls"], false)
			message := util.StringMap(choice["message"])
			if value, ok := message["reasoning_content"].(string); ok && reasoning.Len() == 0 {
				reasoning.WriteString(value)
			}
			appendChatCompletionToolCallParts(toolCalls, message["tool_calls"], true)
		}
	}
	if err := <-stream.Err; err != nil {
		return nil, service.AgentModelStreamError{Err: err}
	}
	if finishReason == "" {
		return nil, service.AgentModelStreamError{Err: errors.New("upstream chat stream ended without a finish reason")}
	}
	content := text.String()
	data := map[string]any{}
	if duration := outputClock.durationMS(); duration > 0 {
		data["output_duration_ms"] = duration
	}
	if finishReason != "" {
		data["finish_reason"] = finishReason
	}
	if usage != nil {
		data["usage"] = usage
	}
	if content != "" {
		data["text_response"] = content
	}
	if reasoning.Len() > 0 {
		data["reasoning_content"] = reasoning.String()
	}
	if calls := completedChatCompletionToolCalls(toolCalls); len(calls) > 0 {
		data["tool_calls"] = calls
	}
	if strings.TrimSpace(content) == "" && len(util.AsMapSlice(data["tool_calls"])) == 0 && finishReason != "length" {
		return nil, errors.New("模型没有返回文本内容或工具调用")
	}
	return map[string]any{
		"created":     created,
		"model":       model,
		"output_type": "text",
		"data":        []map[string]any{data},
	}, nil
}

type chatCompletionToolCallParts struct {
	id        string
	typeName  string
	name      string
	arguments strings.Builder
}

func appendChatCompletionToolCallParts(target map[int]*chatCompletionToolCallParts, value any, replace bool) {
	for fallbackIndex, raw := range util.AsMapSlice(value) {
		index := util.ToInt(raw["index"], fallbackIndex)
		parts := target[index]
		if parts == nil {
			parts = &chatCompletionToolCallParts{}
			target[index] = parts
		}
		if id := util.Clean(raw["id"]); id != "" {
			parts.id = id
		}
		if typeName := util.Clean(raw["type"]); typeName != "" {
			parts.typeName = typeName
		}
		function := util.StringMap(raw["function"])
		if name := util.Clean(function["name"]); name != "" {
			parts.name = name
		}
		if arguments, ok := function["arguments"].(string); ok {
			if replace {
				parts.arguments.Reset()
			}
			parts.arguments.WriteString(arguments)
		}
	}
}

func completedChatCompletionToolCalls(parts map[int]*chatCompletionToolCallParts) []map[string]any {
	if len(parts) == 0 {
		return nil
	}
	indexes := make([]int, 0, len(parts))
	for index := range parts {
		indexes = append(indexes, index)
	}
	sort.Ints(indexes)
	calls := make([]map[string]any, 0, len(indexes))
	for _, index := range indexes {
		item := parts[index]
		if item == nil || strings.TrimSpace(item.name) == "" {
			continue
		}
		id := item.id
		if id == "" {
			id = fmt.Sprintf("tool-call-%d", index)
		}
		typeName := item.typeName
		if typeName == "" {
			typeName = "function"
		}
		calls = append(calls, map[string]any{
			"id":   id,
			"type": typeName,
			"function": map[string]any{
				"name":      item.name,
				"arguments": item.arguments.String(),
			},
		})
	}
	return calls
}

func relayTextTaskProgressCallback(payload map[string]any) func(string) {
	if callback, ok := payload[service.TextOutputCallbackPayloadKey].(func(string)); ok {
		return callback
	}
	return nil
}

func chatCompletionStreamTextDelta(item map[string]any) string {
	var parts []string
	for _, choice := range util.AsMapSlice(item["choices"]) {
		delta := util.StringMap(choice["delta"])
		if text := chatCompletionContentRawText(delta["content"]); text != "" {
			parts = append(parts, text)
		}
		if text := util.Clean(delta["text"]); text != "" {
			parts = append(parts, text)
		}
		message := util.StringMap(choice["message"])
		if text := chatCompletionContentRawText(message["content"]); text != "" {
			parts = append(parts, text)
		}
		if text := util.Clean(choice["text"]); text != "" {
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, "")
}

func chatCompletionContentRawText(content any) string {
	if text, ok := content.(string); ok {
		return text
	}
	var parts []string
	for _, item := range anyList(content) {
		block := util.StringMap(item)
		if text, ok := block["text"].(string); ok {
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, "")
}
