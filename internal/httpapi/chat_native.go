package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"chatgpt2api/internal/config"
	"chatgpt2api/internal/model"
	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/service"
	"chatgpt2api/internal/util"
)

func (a *App) executeNativeChatTask(ctx context.Context, payload map[string]any, path string, body map[string]any) (map[string]any, error) {
	ctx = relayContextForPayload(ctx, payload)
	key := relayAPIKeyFromPayload(payload)
	if key == "" {
		return nil, protocol.HTTPError{Status: http.StatusBadRequest, Message: "upstream API key is required"}
	}
	raw, err := json.Marshal(relayPayloadForPath(path, body))
	if err != nil {
		return nil, err
	}
	accept := "application/json"
	if payload["stream"] == true {
		accept = "text/event-stream"
	}
	req, err := protocol.NewRelayJSONRequest(ctx, a.relayBaseURLFromPayload(payload), http.MethodPost, path, key, accept, raw)
	if err != nil {
		return nil, err
	}
	req.Header.Del("Authorization")
	mode := util.Clean(payload["api_mode"])
	if mode == "messages" {
		req.Header.Set("x-api-key", key)
		req.Header.Set("anthropic-version", "2023-06-01")
	} else {
		req.Header.Set("x-goog-api-key", key)
	}
	if before, ok := ctx.Value(agentModelDispatchKey{}).(func() error); ok {
		if err = before(); err != nil {
			return nil, err
		}
	}
	resp, err := a.relayHTTPClientForContext(ctx).Do(req)
	if err != nil {
		return nil, err
	}
	result, stream, err := relayDecodeMaybeStreamResponse(ctx, resp, path)
	if err != nil {
		return nil, err
	}
	var data map[string]any
	if stream == nil {
		data, err = protocol.NativeChatTaskData(mode, result)
	} else {
		state := protocol.NativeChatStream{Mode: mode}
		var outputClock chatOutputClock
		var content, reasoning strings.Builder
		onText := relayTextTaskProgressCallback(payload)
		onThinking, _ := payload[service.ReasoningSummaryCallbackPayloadKey].(func(string, string, bool))
		var eventError error
		for event := range stream.Items {
			if eventError != nil {
				continue
			}
			text, thought, e := state.Add(event)
			if e != nil {
				eventError = e
				continue
			}
			if text != "" || thought != "" {
				outputClock.observe(time.Now())
			}
			if text != "" {
				content.WriteString(text)
				if onText != nil {
					onText(content.String())
				}
			}
			if thought != "" {
				reasoning.WriteString(thought)
				if onThinking != nil {
					onThinking("native-reasoning", reasoning.String(), true)
				}
			}
		}
		if e := <-stream.Err; e != nil {
			eventError = e
		}
		if eventError == nil {
			data, eventError = state.Finish()
		}
		if eventError != nil {
			return nil, service.AgentModelStreamError{Err: eventError}
		}
		if onThinking != nil && reasoning.Len() > 0 {
			onThinking("native-reasoning", reasoning.String(), false)
		}
		if duration := outputClock.durationMS(); duration > 0 {
			data["output_duration_ms"] = duration
		}
	}
	if err != nil {
		return nil, err
	}
	return map[string]any{"created": time.Now().Unix(), "output_type": "text", "data": []map[string]any{data}}, nil
}

func textReasoningEfforts(modelName, defaultMode string, methods model.ModelCallMethods, groups config.ModelGroups) []string {
	id := config.TextModelCallMethodID(modelName, methods.TextModels, methods.TextGroups, groups)
	if id == "" {
		return model.ChatReasoningEfforts(modelName, defaultMode)
	}
	method, err := methods.Resolve(id)
	if err != nil || method.Kind != "text" {
		return nil
	}
	return model.ChatReasoningEfforts(method.ReasoningTarget(modelName), method.Protocol)
}

func (a *App) resolveTextCallMethod(payload map[string]any) (map[string]any, model.ModelCallMethod, error) {
	var settings model.ModelCallMethods
	if a != nil && a.config != nil {
		settings = a.config.ModelCallMethods()
	}
	id := util.Clean(payload["call_method_id"])
	if id == "" {
		if a != nil && a.config != nil {
			id = config.TextModelCallMethodID(util.Clean(payload["model"]), settings.TextModels, settings.TextGroups, a.config.ModelGroups())
		}
	}
	if id == "" {
		return payload, model.ModelCallMethod{}, nil
	}
	method, err := settings.Resolve(id)
	if err != nil {
		return nil, method, protocol.HTTPError{Status: http.StatusBadRequest, Message: err.Error()}
	}
	if method.Kind != "text" {
		return nil, method, protocol.HTTPError{Status: 400, Message: "文本请求不能使用非文本调用方式"}
	}
	out := util.CopyMap(payload)
	out["api_mode"] = method.Protocol
	return out, method, nil
}

// Users select models; only administrators may override their transport configuration.
func (a *App) applyUserTextCallMethod(identity service.Identity, payload map[string]any, defaultMode string) {
	if identity.Role == service.AuthRoleAdmin {
		return
	}
	delete(payload, "call_method_id")
	payload["api_mode"] = defaultMode
	methods := a.config.ModelCallMethods()
	if id := config.TextModelCallMethodID(util.Clean(payload["model"]), methods.TextModels, methods.TextGroups, a.config.ModelGroups()); id != "" {
		if method, err := methods.Resolve(id); err == nil {
			payload["call_method_id"] = id
			payload["api_mode"] = method.Protocol
		}
	}
	if payload["api_mode"] == "messages" || payload["api_mode"] == "gemini" {
		if len(textReasoningEfforts(util.Clean(payload["model"]), util.Clean(payload["api_mode"]), methods, a.config.ModelGroups())) == 0 {
			delete(payload, "reasoning_effort")
		}
		delete(payload, "reasoning_enabled")
	}
}

func (a *App) applyUserAgentCallMethod(identity service.Identity, req *service.CanvasAgentRequest) {
	if identity.Role == service.AuthRoleAdmin {
		return
	}
	payload := map[string]any{"model": req.Model}
	a.applyUserTextCallMethod(identity, payload, "responses")
	req.APIMode = util.Clean(payload["api_mode"])
	req.CallMethodID = util.Clean(payload["call_method_id"])
	if req.APIMode == "messages" || req.APIMode == "gemini" {
		if len(textReasoningEfforts(req.Model, req.APIMode, a.config.ModelCallMethods(), a.config.ModelGroups())) == 0 {
			req.ReasoningEffort = ""
		}
		req.Reasoning = false
	}
}
