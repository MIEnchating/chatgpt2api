package httpapi

import "testing"

func TestImageResolutionSurvivesProviderNormalization(t *testing.T) {
	for _, test := range []struct {
		model, sizeField, size, ratioField string
	}{
		{"gpt-image-2", "size", "3840x2160", ""},
		{"grok-imagine-image", "resolution", "2k", "aspect_ratio"},
		{"grok-imagine-image-2.0", "resolution", "2k", "aspect_ratio"},
		{"agnes-image-2.5-flash", "size", "4K", "ratio"},
		{"nano-banana-2", "resolution", "4K", "aspect_ratio"},
		{"nano-banana2-apimart", "resolution", "4K", "size"},
		{"glm-image", "size", "3840x2160", ""},
	} {
		t.Run(test.model, func(t *testing.T) {
			resolution := "4k"
			if test.size == "2k" {
				resolution = "2k"
			}
			payload := map[string]any{"model": test.model, "prompt": "draw", "size": "3840x2160", "image_resolution": resolution, "quality": "low"}
			normalizeImagePayloadForModel(payload)
			normalizeImagePayloadForModel(payload)
			body := relayPayloadForPath("/v1/images/generations", payload)
			if body[test.sizeField] != test.size {
				t.Errorf("upstream %s = %#v, want %s", test.sizeField, body[test.sizeField], test.size)
			}
			if test.ratioField != "" && body[test.ratioField] != "16:9" {
				t.Errorf("upstream aspect ratio = %#v", body[test.ratioField])
			}
			if test.model == "grok-imagine-image-2.0" && body["quality"] != "low" {
				t.Errorf("Grok 2.0 quality lost: %#v", body)
			}
		})
	}
}

func TestRelayImageResolutionCleanupKeepsOnlyProviderSpecificSchemas(t *testing.T) {
	tests := []struct {
		name string
		body map[string]any
		keep bool
	}{
		{
			name: "generic OpenAI schema",
			body: map[string]any{"model": "codex-gpt-image-2", "image_resolution": "2k"},
		},
		{
			name: "KIE schema",
			body: map[string]any{"model": "bytedance/seedream-v4-text-to-image", "image_resolution": "2K"},
			keep: true,
		},
		{
			name: "APIMart schema",
			body: map[string]any{"model": "seedream-5-0-pro", "provider": "apimart", "image_resolution": "2k"},
			keep: true,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			payload := relayPayloadForPath("/v1/images/generations", test.body)
			_, kept := payload["image_resolution"]
			if kept != test.keep {
				t.Fatalf("image_resolution kept = %v, want %v; payload = %#v", kept, test.keep, payload)
			}
		})
	}
}
