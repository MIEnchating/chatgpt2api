package protocol

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
)

//go:embed chat_model_capabilities.json
var chatModelCapabilitiesJSON []byte

var chatModelReasoningEfforts = func() map[string][]string {
	var values map[string][]string
	if err := json.Unmarshal(chatModelCapabilitiesJSON, &values); err != nil {
		panic(err)
	}
	return values
}()

func ValidateChatReasoningEffort(model, effort string) error {
	if effort == "" || effort == "auto" {
		return nil
	}
	if !slices.Contains(chatModelReasoningEfforts[model], effort) {
		return fmt.Errorf("模型 %s 不支持所选思考强度 %s", model, effort)
	}
	return nil
}
