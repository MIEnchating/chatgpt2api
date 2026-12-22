package config

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"testing"

	"chatgpt2api/internal/model"
)

func BenchmarkEffectiveImageModelDefinitions(b *testing.B) {
	image := model.ImageModelDefinition{Protocol: "xai-image", MaxOutputCount: 4}
	names := make([]string, 100)
	definitions := make(map[string]model.ImageModelDefinition)
	for i := range names {
		names[i] = fmt.Sprintf("studio-%d", i)
		if i%2 == 0 {
			definitions[names[i]] = image
		}
	}
	store := &Store{frozenSettings: true, data: map[string]any{
		"image_models":            names,
		"image_model_definitions": definitions,
		"model_call_methods": model.ModelCallMethods{
			Definitions: []model.ModelCallMethod{}, TextModels: map[string]string{},
			ImageGroups: map[string]model.ImageModelDefinition{"STUDIO": image},
		},
	}}
	b.ReportAllocs()
	for b.Loop() {
		if got := store.EffectiveImageModelDefinitions(); len(got) != len(names) {
			b.Fatalf("resolved %d of %d models", len(got), len(names))
		}
	}
}

func TestModelGroupNamesMatchSelectorFamilies(t *testing.T) {
	for name, want := range map[string]string{"gpt-6.1-sol": "GPT", "vendor/model": "VENDOR", "doubao-seedance-1": "即梦 / Seedance", "ch1308-sd-2.0": "即梦 / Seedance", "minimax H3": "MiniMax / 海螺", "hailuo-02": "MiniMax / 海螺", "custom-model": "CUSTOM", "": "其他", "/model": "其他"} {
		if got := ModelGroupName(name, ModelGroups{}); got != want {
			t.Errorf("%q: %q != %q", name, got, want)
		}
	}
	if got := ModelGroupName("gpt-6.1-sol", ModelGroups{Overrides: map[string]string{"gpt-6.1-sol": "Private"}}); got != "Private" {
		t.Fatal(got)
	}
}

func TestModelGroupIconsPersistAndNormalize(t *testing.T) {
	t.Setenv("ROOT_DIR", t.TempDir())
	unsetEnv(t, "MODEL_GROUPS")
	store, err := NewStore()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Update(map[string]any{"model_groups": map[string]any{
		"overrides": map[string]string{"video-01": "MiniMax"}, "order": []string{"MiniMax"},
		"icons": map[string]string{"MiniMax": "minimax", "Other": "none", "Bad": "https://example.com/icon.svg", "": "openai"},
	}}); err != nil {
		t.Fatal(err)
	}
	_ = os.Unsetenv("MODEL_GROUPS")
	reloaded, err := NewStore()
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(reloaded.ModelGroups())
	var got struct {
		Icons map[string]string `json:"icons"`
	}
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got.Icons, map[string]string{"MiniMax": "minimax", "Other": "none"}) {
		t.Fatalf("icons lost or invalid values accepted: %#v", got.Icons)
	}
}

func TestGroupCallMethodsInheritDynamicallyAndKeepModelOverrides(t *testing.T) {
	t.Setenv("ROOT_DIR", t.TempDir())
	unsetEnv(t, "MODEL_CALL_METHODS")
	unsetEnv(t, "MODEL_GROUPS")
	unsetEnv(t, "IMAGE_MODEL_DEFINITIONS")
	store, err := NewStore()
	if err != nil {
		t.Fatal(err)
	}
	image := model.ImageModelDefinition{Protocol: "xai-image", MaxOutputCount: 4, MaxReferenceImages: 2}
	own := model.ImageModelDefinition{Protocol: "openai-image", MaxOutputCount: 1, AspectRatios: []string{}, Resolutions: []string{}, QualityValues: []string{}}
	methods := model.ModelCallMethods{Definitions: []model.ModelCallMethod{}, TextModels: map[string]string{"gpt-exception": "text-chat"}, TextGroups: map[string]string{"GPT": "text-responses", "Studio": "text-messages"}, ImageGroups: map[string]model.ImageModelDefinition{"Studio": image}}
	if _, err = store.Update(map[string]any{"model_call_methods": methods, "model_groups": ModelGroups{Overrides: map[string]string{"other-text": "Studio", "other-image": "Studio", "image-own": "Studio"}}, "image_models": []string{"other-image", "image-own"}, "image_model_definitions": map[string]model.ImageModelDefinition{"image-own": own}}); err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{"gpt-current": "text-responses", "gpt-added-later": "text-responses", "gpt-exception": "text-chat", "other-text": "text-messages", "unrelated": ""} {
		if got := store.TextModelCallMethodID(name); got != want {
			t.Fatalf("%s = %s", name, got)
		}
	}
	if got, ok := store.ImageModelDefinition("other-image"); !ok || !reflect.DeepEqual(got, image) {
		t.Fatalf("image inheritance %#v %v", got, ok)
	}
	if got, _ := store.ImageModelDefinition("image-own"); !reflect.DeepEqual(got, own) {
		t.Fatal("group replaced model override")
	}
	if got := store.EffectiveImageModelDefinitions(); got["other-image"].Protocol != "xai-image" || got["image-own"].Protocol != "openai-image" {
		t.Fatal(got)
	}
	if len(store.ImageModelDefinitions()) != 1 {
		t.Fatal("inherited values were copied into model settings")
	}
	_ = os.Unsetenv("MODEL_CALL_METHODS")
	_ = os.Unsetenv("MODEL_GROUPS")
	_ = os.Unsetenv("IMAGE_MODEL_DEFINITIONS")
	restored, err := NewStore()
	if err != nil || !reflect.DeepEqual(restored.ModelCallMethods(), methods) {
		t.Fatalf("reload: %v %v", restored.ModelCallMethods(), err)
	}
	if _, err = restored.Update(map[string]any{"model_groups": ModelGroups{Overrides: map[string]string{"other-text": "Elsewhere", "other-image": "Elsewhere"}}}); err != nil {
		t.Fatal(err)
	}
	if restored.TextModelCallMethodID("other-text") != "" {
		t.Fatal("moved model retained group settings")
	}
	if _, ok := restored.ImageModelDefinition("other-image"); ok {
		t.Fatal("moved image retained group settings")
	}
}

func TestGroupCallMethodsRejectInvalidBindings(t *testing.T) {
	for _, raw := range []string{
		`{"definitions":[],"text_models":{},"text_groups":{"GPT":"image-openai"}}`,
		`{"definitions":[],"text_models":{},"text_groups":{" GPT":"text-chat"}}`,
		`{"definitions":[],"text_models":{},"text_groups":{"GPT":"custom:missing"}}`,
		`{"definitions":[],"text_models":{},"image_groups":{"X":{"protocol":"bad","max_output_count":1}}}`,
	} {
		if _, err := decodeModelCallMethods(raw); err == nil {
			t.Fatalf("accepted %s", raw)
		}
	}
	// Existing settings without group fields remain valid.
	raw, _ := json.Marshal(model.ModelCallMethods{Definitions: []model.ModelCallMethod{}, TextModels: map[string]string{}})
	if _, err := decodeModelCallMethods(string(raw)); err != nil {
		t.Fatal(err)
	}
}
