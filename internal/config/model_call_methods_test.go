package config

import (
	"chatgpt2api/internal/protocol"
	"os"
	"reflect"
	"testing"
)

func TestModelCallMethodsPersistAndRejectInvalid(t *testing.T) {
	t.Setenv("ROOT_DIR", t.TempDir())
	unsetEnv(t, "MODEL_CALL_METHODS")
	s, err := NewStore()
	if err != nil {
		t.Fatal(err)
	}
	want := protocol.ModelCallMethods{Definitions: []protocol.ModelCallMethod{{ID: "custom:messages", Name: "Native", Kind: "text", Protocol: "messages", Path: "/v1/messages"}}, TextModels: map[string]string{"claude": "custom:messages"}}
	if _, err = s.Update(map[string]any{"model_call_methods": want}); err != nil {
		t.Fatal(err)
	}
	_ = os.Unsetenv("MODEL_CALL_METHODS")
	s, err = NewStore()
	if err != nil || !reflect.DeepEqual(s.ModelCallMethods(), want) {
		t.Fatalf("%#v %v", s.ModelCallMethods(), err)
	}
	for _, path := range []string{"https://evil/v1/messages", "//evil/v1/messages", "/v1/../admin", "/v1/%2e/messages", "/v1/messages?key=secret", "/v1/messages#bad"} {
		invalid := want
		invalid.Definitions = append([]protocol.ModelCallMethod(nil), want.Definitions...)
		invalid.Definitions[0].Path = path
		if _, err = s.Update(map[string]any{"model_call_methods": invalid}); err == nil {
			t.Fatalf("accepted path %s", path)
		}
	}
	for _, raw := range []string{`{"definitions":[],"text_models":{"x":"missing"}}`, `{"definitions":[],"text_models":{},"api_key":"secret"}`, `null`, `{} {}`} {
		if _, err = s.Update(map[string]any{"model_call_methods": raw}); err == nil {
			t.Fatalf("accepted %s", raw)
		}
	}
	if !reflect.DeepEqual(s.ModelCallMethods(), want) {
		t.Fatal("failed update changed valid settings")
	}
}
