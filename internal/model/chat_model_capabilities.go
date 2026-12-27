package model

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

//go:embed chat_model_capabilities.json
var chatModelCapabilitiesJSON []byte

var chatModelReasoningEfforts = func() map[string]map[string][]string {
	var groups []struct {
		Models, Modes, Efforts []string
	}
	if err := json.Unmarshal(chatModelCapabilitiesJSON, &groups); err != nil {
		panic(err)
	}
	values := make(map[string]map[string][]string)
	for _, group := range groups {
		for _, model := range group.Models {
			if values[model] == nil {
				values[model] = make(map[string][]string)
			}
			for _, mode := range group.Modes {
				values[model][mode] = group.Efforts
			}
		}
	}
	return values
}()

func ValidChatAPIMode(mode string) bool {
	return mode == "chat" || mode == "responses" || mode == "messages" || mode == "gemini"
}

func ChatReasoningEfforts(model, mode string) []string {
	if mode == "" {
		mode = "chat"
	}
	if mode == "gemini" {
		model = strings.TrimPrefix(model, "models/")
	}
	return chatModelReasoningEfforts[model][mode]
}

func ValidateChatReasoningEffort(model, mode, effort string) error {
	if !slices.Contains(ChatReasoningEfforts(model, mode), effort) {
		return fmt.Errorf("模型 %s 不支持所选思考强度 %s", model, effort)
	}
	return nil
}
