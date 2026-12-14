package service

import (
	"strings"
	"testing"
)

func TestValidateAgentValueCountsTitleCharactersNotBytes(t *testing.T) {
	schema := map[string]any{"type": "string"}
	if err := validateAgentValue(strings.Repeat("画", 100), schema, "create_text_node.title"); err != nil {
		t.Fatalf("100-character title rejected: %v", err)
	}
	if err := validateAgentValue(strings.Repeat("画", 201), schema, "create_text_node.title"); err == nil {
		t.Fatal("201-character title accepted")
	}
}

func TestAgentQuestionBatchValidation(t *testing.T) {
	valid := map[string]any{"question": "主题？", "options": []any{"自然", "城市"}}
	if questions, err := ParseAgentQuestionBatch([]any{valid, map[string]any{"question": "补充？", "options": []any{}}}); err != nil || len(questions) != 2 {
		t.Fatalf("%v %v", questions, err)
	}
	for _, bad := range []any{nil, []any{}, []any{valid, valid, valid, valid, valid}, []any{map[string]any{"question": "  ", "options": []any{}}}, []any{map[string]any{"question": "选择", "options": []any{"自然", " 自然 "}}}, []any{map[string]any{"question": "选择", "options": []any{1}}}} {
		if _, err := ParseAgentQuestionBatch(bad); err == nil {
			t.Errorf("accepted %v", bad)
		}
	}
}
