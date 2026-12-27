package service

import (
	"strings"
	"testing"
)

func TestNormalizeWorkflowAgentDraftValidatesTemplateBindings(t *testing.T) {
	for _, tc := range []struct {
		template string
		missing  string
	}{
		{"{{ product_name }} / {{product_name}}", ""},
		{"{{product_name}} / {{missing}}", "missing"},
		{"{{ product name }}", "product name"},
	} {
		_, _, err := NormalizeWorkflowAgentDraft(`{"name":"商品图","variables":[{"key":"product_name"}],"config":{"prompt_template":`+agentJSON(tc.template)+`}}`, "private")
		if tc.missing == "" && err != nil || tc.missing != "" && (err == nil || !strings.Contains(err.Error(), tc.missing)) {
			t.Errorf("template %q validation error = %v, want missing %q", tc.template, err, tc.missing)
		}
	}
}

func TestNormalizeWorkflowAgentDraftRejectsNull(t *testing.T) {
	for _, content := range []string{"null", " null \n"} {
		if draft, _, err := NormalizeWorkflowAgentDraft(content, "private"); err == nil || draft != nil {
			t.Fatalf("NormalizeWorkflowAgentDraft(%q) = %#v, %v", content, draft, err)
		}
	}
}

func TestWorkflowAgentRejectsNonImageOutputBeforeSaving(t *testing.T) {
	for _, content := range []string{
		`{"name":"晨光短文案","mode":"single_image","config":{"prompt_template":"仅写一句宣传语","generate_images":false,"output_type":"text"}}`,
		`{"name":"文案","mode":"single_image","config":{"prompt_template":"宣传语","generate_images":false}}`,
		`{"name":"文案","mode":"single_image","config":{"prompt_template":"宣传语","output_type":"text"}}`,
		`{"name":"文案","mode":"text","config":{"prompt_template":"宣传语"}}`,
	} {
		draft, _, err := NormalizeWorkflowAgentDraft(content, "private")
		if draft != nil || err == nil || !strings.Contains(err.Error(), "图片") {
			t.Errorf("non-image output would become an image workflow: draft=%v err=%v", draft, err)
		}
	}
}
