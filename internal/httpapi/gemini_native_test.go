package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"hash/crc32"
	"net/http"
	"net/http/httptest"
	"testing"

	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/util"
)

func TestGeminiNativeRequestPreservesAdvancedControls(t *testing.T) {
	encoded := base64.StdEncoding.EncodeToString(httpTestPNGBytes(t))
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1beta/models/gemini-nano-banana-3:generateContent" {
			t.Errorf("native request path = %s", r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer sk-test" {
			t.Error("missing relay authentication")
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		generation := util.StringMap(body["generationConfig"])
		image := util.StringMap(generation["imageConfig"])
		if image["imageSize"] != "8K" || image["aspectRatio"] != "16:9" || image["background"] != "TRANSPARENT" {
			t.Errorf("native image controls = %#v", image)
		}
		if util.StringMap(generation["thinkingConfig"])["thinkingLevel"] != "HIGH" {
			t.Errorf("thinking config = %#v", generation["thinkingConfig"])
		}
		tools := util.AsMapSlice(body["tools"])
		if len(tools) != 1 {
			t.Errorf("native search tools = %#v", body["tools"])
		} else {
			types := util.StringMap(util.StringMap(tools[0]["googleSearch"])["searchTypes"])
			if types["webSearch"] == nil || types["imageSearch"] == nil {
				t.Errorf("native search types = %#v", types)
			}
		}
		if len(util.AsMapSlice(body["contents"])) != 1 {
			t.Errorf("native contents = %#v", body["contents"])
		}
		util.WriteJSON(w, http.StatusOK, map[string]any{"candidates": []map[string]any{{"content": map[string]any{"role": "model", "parts": []map[string]any{{"inlineData": map[string]any{"mimeType": "image/png", "data": encoded}}}}, "finishReason": "STOP"}}})
	}))
	defer upstream.Close()
	app := newTestApp(t)
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"relay_base_url": upstream.URL}); err != nil {
		t.Fatal(err)
	}
	result, err := app.relayImageCreationTask(context.Background(), map[string]any{
		"api_key": "sk-test", "model": "gemini-nano-banana-3", "prompt": "draw", "size": "16:9", "image_resolution": "8k",
		"thinking_level": "high", "web_search": true, "image_search": true, "background": "transparent",
	}, nil, false)
	if err != nil || len(util.AsMapSlice(result["data"])) != 1 {
		t.Fatalf("native image result = %#v, %v", result, err)
	}
}

func geminiTestResponse(parts ...map[string]any) map[string]any {
	return map[string]any{"candidates": []map[string]any{{"content": map[string]any{"role": "model", "parts": parts}, "finishReason": "STOP"}}}
}
func geminiTestImageResponse(encoded, mime string) map[string]any {
	return geminiTestResponse(map[string]any{"inlineData": map[string]any{"mimeType": mime, "data": encoded}})
}

func TestGeminiNativeValidationMatchesModelCapabilities(t *testing.T) {
	for _, test := range []struct {
		name, model string
		controls    map[string]any
		images      bool
		wantError   bool
	}{
		{"Pro preview web search", "gemini-3-pro-image-preview", map[string]any{"web_search": true}, false, false},
		{"Pro preview image search", "gemini-3-pro-image-preview", map[string]any{"image_search": true}, false, true},
		{"Flash preview 512", "gemini-3.1-flash-image-preview", map[string]any{"image_resolution": "512"}, false, false},
		{"Pro web search", "gemini-3-pro-image", map[string]any{"web_search": true}, false, false},
		{"Pro image search", "gemini-3-pro-image", map[string]any{"image_search": true}, false, true},
		{"Pro automatic thinking", "gemini-3-pro-image", map[string]any{"thinking_level": "high"}, false, true},
		{"Flash unsupported middle level", "gemini-3.1-flash-image", map[string]any{"thinking_level": "medium"}, false, true},
		{"Nano 2.1 no 8K", "gemini-nano-banana-2.1", map[string]any{"image_resolution": "8k"}, false, true},
		{"Nano 3 8K", "gemini-nano-banana-3", map[string]any{"image_resolution": "8k"}, false, false},
		{"Nano 3 transparent", "gemini-nano-banana-3", map[string]any{"background": "transparent"}, false, false},
		{"boolean validation", "gemini-nano-banana-3", map[string]any{"web_search": "invalid"}, false, true},
		{"explicit false", "gemini-3-pro-image", map[string]any{"image_search": false}, false, false},
		{"upscale requires input", "gemini-nano-banana-3", map[string]any{"image_task": "upscale"}, false, true},
		{"upscale", "gemini-nano-banana-3", map[string]any{"image_task": "upscale", "image_resolution": "8k"}, true, false},
		{"upscale rejects search", "gemini-nano-banana-3", map[string]any{"image_task": "upscale", "web_search": true}, true, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			payload := map[string]any{"model": test.model, "prompt": "draw"}
			for key, value := range test.controls {
				payload[key] = value
			}
			var images []protocol.UploadedImage
			if test.images {
				images = []protocol.UploadedImage{{Data: httpTestPNGBytes(t), ContentType: "image/png"}}
			}
			err := validateGoogleImageOptions(payload, images)
			if (err != nil) != test.wantError {
				t.Fatalf("validation=%v", err)
			}
		})
	}
}

func TestGeminiUpscaleRequestContainsOnlyReferenceImages(t *testing.T) {
	images := []protocol.UploadedImage{{Data: httpTestPNGBytes(t), ContentType: "image/png"}, {Data: httpTestPNGBytes(t), ContentType: "image/png"}}
	body, err := googleGeminiImagePayload(map[string]any{"model": "gemini-nano-banana-3", "image_task": "upscale", "image_resolution": "8k", "size": "16:9"}, images)
	if err != nil {
		t.Fatal(err)
	}
	image := util.StringMap(util.StringMap(body["generationConfig"])["imageConfig"])
	if image["task"] != "UPSCALE" || image["imageSize"] != "8K" || image["aspectRatio"] != nil {
		t.Fatalf("upscale controls=%#v", image)
	}
	contents := util.AsMapSlice(body["contents"])
	parts := util.AsMapSlice(contents[0]["parts"])
	if len(contents) != 1 || len(parts) != 2 {
		t.Fatalf("upscale contents=%#v", contents)
	}
	for _, part := range parts {
		if part["text"] != nil || part["inlineData"] == nil {
			t.Fatalf("unexpected upscale input=%#v", part)
		}
	}
}

func TestGeminiQualityCheckUsesNativeResolutionTiers(t *testing.T) {
	for _, test := range []struct {
		tier          string
		width, height int
		matched       bool
	}{{"4k", 5504, 3072, true}, {"4k", 1408, 768, false}, {"8k", 10928, 6144, true}} {
		data := append([]byte(nil), httpTestPNGBytes(t)...)
		binary.BigEndian.PutUint32(data[16:20], uint32(test.width))
		binary.BigEndian.PutUint32(data[20:24], uint32(test.height))
		binary.BigEndian.PutUint32(data[29:33], crc32.ChecksumIEEE(data[12:29]))
		check := relayImageQualityCheck(data, "png", map[string]any{"model": "gemini-nano-banana-3", "size": "3840x2160", "image_resolution": test.tier})
		quality := util.StringMap(check["quality_check"])
		if quality["size_matched"] != test.matched {
			t.Fatalf("%s %dx%d check=%#v", test.tier, test.width, test.height, quality)
		}
	}
}
