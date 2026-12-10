package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"math"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/util"
)

func (a *App) relayGoogleGeminiImage(ctx context.Context, payload map[string]any, images []protocol.UploadedImage) (map[string]any, error) {
	apiKey := relayAPIKeyFromPayload(payload)
	if apiKey == "" {
		return nil, protocol.HTTPError{Status: http.StatusBadRequest, Message: "upstream API key is required"}
	}
	body, err := googleGeminiImagePayload(payload, images)
	if err != nil {
		return nil, err
	}
	requestData, err := marshalGoogleGeminiInlineRequest(body)
	if err != nil {
		return nil, err
	}

	count := normalizedProtocolImageCount(payload["n"])
	results := make([][]map[string]any, count)
	var waitGroup sync.WaitGroup
	var firstErr error
	var errorMu sync.Mutex
	for index := 0; index < count; index++ {
		index := index
		waitGroup.Add(1)
		go func() {
			defer waitGroup.Done()
			baseURL := strings.TrimSuffix(a.relayBaseURLFromPayload(payload), "/v1")
			path := "/v1beta/models/" + url.PathEscape(util.Clean(payload["model"])) + ":generateContent"
			response, err := a.relayJSONDataAt(ctx, baseURL, http.MethodPost, path, apiKey, requestData)
			if err == nil {
				results[index], err = googleGeminiImageItems(response, util.Clean(payload["prompt"]), util.ToBool(payload["gemini_conversation"]))
				for _, item := range results[index] {
					if native := util.StringMap(item["gemini_context"]); len(native) > 0 {
						native["reference_images"] = util.AsStringSlice(payload["gemini_reference_images"])
					}
				}
			}
			if err != nil {
				errorMu.Lock()
				if firstErr == nil {
					firstErr = err
				}
				errorMu.Unlock()
			}
		}()
	}
	waitGroup.Wait()
	data := make([]map[string]any, 0, count)
	for _, items := range results {
		data = append(data, items...)
	}
	result := map[string]any{
		"created": time.Now().Unix(),
		"model":   util.Clean(payload["model"]),
		"data":    data,
	}
	if len(data) > 0 {
		textOnly := true
		for _, item := range data {
			if item["url"] != nil || item["b64_json"] != nil {
				textOnly = false
			}
		}
		if textOnly {
			result["output_type"] = "text"
		}
	}
	if firstErr != nil {
		return result, firstErr
	}
	return result, nil
}

func marshalGoogleGeminiInlineRequest(payload map[string]any) ([]byte, error) {
	data, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	if len(data) > maxGoogleGeminiInlineRequestBytes {
		return nil, protocol.HTTPError{
			Status:  http.StatusRequestEntityTooLarge,
			Message: "Gemini 对话和参考图请求超过 Google 内联图片 20 MB 限制，请新建对话、减少参考图或降低图片分辨率",
		}
	}
	return data, nil
}

func validateGoogleGeminiInlineRequest(payload map[string]any, images []protocol.UploadedImage) error {
	if imagePayloadRoute(payload) != util.ImageModelRouteGoogleGemini {
		return nil
	}
	body, err := googleGeminiImagePayload(payload, images)
	if err != nil {
		return err
	}
	_, err = marshalGoogleGeminiInlineRequest(body)
	return err
}

func googleGeminiImagePayload(payload map[string]any, images []protocol.UploadedImage) (map[string]any, error) {
	if err := validateGoogleImageOptions(payload, images); err != nil {
		return nil, err
	}
	model := util.Clean(payload["model"])
	prompt := strings.TrimSpace(util.Clean(payload["prompt"]))
	if prompt == "" {
		prompt = protocol.ExtractChatPrompt(payload)
	}
	if prompt == "" {
		return nil, protocol.HTTPError{Status: http.StatusBadRequest, Message: "prompt is required"}
	}
	contents := make([]map[string]any, 0)
	contents = append(contents, util.AsMapSlice(payload["gemini_contents"])...)
	if conversation, ok := payload[geminiConversationContextKey].(geminiImageConversation); ok {
		contents = append(contents, conversation.Contents...)
	}
	historyLength := len(contents)
	systemParts := make([]map[string]any, 0)
	for _, message := range util.AsMapSlice(payload["messages"]) {
		role := util.Clean(message["role"])
		if role != "system" && role != "user" && role != "assistant" {
			continue
		}
		parts := make([]map[string]any, 0)
		if text := protocol.ExtractPromptFromMessageContent(message["content"]); text != "" {
			parts = append(parts, map[string]any{"text": text})
		}
		for _, image := range protocol.ExtractImagesFromMessageContent(message["content"]) {
			if len(image.Data) > 0 {
				parts = append(parts, map[string]any{"inlineData": map[string]any{"mimeType": image.ContentType, "data": base64.StdEncoding.EncodeToString(image.Data)}})
			}
		}
		if len(parts) == 0 {
			continue
		}
		if role == "system" {
			systemParts = append(systemParts, parts...)
			continue
		}
		if role == "assistant" {
			role = "model"
		}
		contents = append(contents, map[string]any{"role": role, "parts": parts})
	}
	lastUser := -1
	for index := len(contents) - 1; index >= historyLength; index-- {
		if contents[index]["role"] == "user" {
			lastUser = index
			break
		}
	}
	if lastUser < 0 {
		contents = append(contents, map[string]any{"role": "user"})
		lastUser = len(contents) - 1
	}
	parts := []map[string]any{{"text": prompt}}
	for _, part := range util.AsMapSlice(contents[lastUser]["parts"]) {
		if part["inlineData"] != nil {
			parts = append(parts, part)
		}
	}
	if util.Clean(payload["image_task"]) == "upscale" {
		parts = nil
		contents = []map[string]any{{"role": "user"}}
		lastUser = 0
		systemParts = nil
	}
	for _, image := range images {
		if len(image.Data) > 0 {
			parts = append(parts, map[string]any{"inlineData": map[string]any{"mimeType": relayUploadImageContentType(image), "data": base64.StdEncoding.EncodeToString(image.Data)}})
		}
	}
	contents[lastUser]["parts"] = parts
	imageConfig := make(map[string]any)
	for key, value := range googleGeminiImageConfig(model, payload) {
		switch key {
		case "aspect_ratio":
			imageConfig["aspectRatio"] = value
		case "image_size":
			imageConfig["imageSize"] = value
		}
	}
	if background := util.Clean(payload["background"]); background != "" && background != "auto" {
		imageConfig["background"] = strings.ToUpper(background)
	}
	if task := util.Clean(payload["image_task"]); task != "" && task != "auto" {
		imageConfig["task"] = strings.ToUpper(task)
		if task == "upscale" {
			delete(imageConfig, "aspectRatio")
			if imageConfig["imageSize"] == nil {
				imageConfig["imageSize"] = "2K"
			}
		}
	}
	generation := map[string]any{"responseModalities": []string{"TEXT", "IMAGE"}}
	if util.Clean(payload["response_mode"]) == "image" {
		generation["responseModalities"] = []string{"IMAGE"}
	}
	if len(imageConfig) > 0 {
		generation["imageConfig"] = imageConfig
	}
	if level := util.Clean(payload["thinking_level"]); level != "" && level != "auto" {
		generation["thinkingConfig"] = map[string]any{"thinkingLevel": strings.ToUpper(level)}
	}
	body := map[string]any{"contents": contents, "generationConfig": generation}
	if len(systemParts) > 0 {
		body["systemInstruction"] = map[string]any{"parts": systemParts}
	}
	web, image := util.ToBool(payload["web_search"]), util.ToBool(payload["image_search"])
	if web || image {
		search := make(map[string]any)
		if googleImageCapabilities(payload).ImageSearch {
			types := make(map[string]any)
			if web {
				types["webSearch"] = map[string]any{}
			}
			if image {
				types["imageSearch"] = map[string]any{}
			}
			search["searchTypes"] = types
		}
		body["tools"] = []map[string]any{{"googleSearch": search}}
	}
	return body, nil
}

func googleGeminiImageItems(response map[string]any, prompt string, conversation bool) ([]map[string]any, error) {
	if message := firstNonEmpty(relayErrorMessageFromValue(response["error"]), relayErrorMessageFromValue(response["detail"])); message != "" {
		return nil, protocol.HTTPError{Status: http.StatusBadGateway, Message: message}
	}
	items := make([]map[string]any, 0)
	details := make([]string, 0)
	for _, candidate := range util.AsMapSlice(response["candidates"]) {
		content := util.StringMap(candidate["content"])
		candidateStart := len(items)
		candidateText := []string{}
		for partIndex, part := range util.AsMapSlice(content["parts"]) {
			if util.ToBool(part["thought"]) {
				continue
			}
			if text := strings.TrimSpace(util.Clean(part["text"])); text != "" {
				details = append(details, text)
				candidateText = append(candidateText, text)
			}
			if inline := util.StringMap(part["inlineData"]); len(inline) > 0 {
				mime, encoded := util.Clean(inline["mimeType"]), util.Clean(inline["data"])
				if !strings.HasPrefix(mime, "image/") || encoded == "" {
					continue
				}
				if _, err := base64.StdEncoding.DecodeString(encoded); err != nil {
					return nil, protocol.HTTPError{Status: http.StatusBadGateway, Message: "Google Gemini 返回了无效的图片 Base64 数据"}
				}
				format := strings.TrimPrefix(mime, "image/")
				if format == "svg+xml" {
					format = "svg"
				}
				items = append(items, map[string]any{"b64_json": encoded, "revised_prompt": prompt, "output_format": format})
				if conversation {
					items[len(items)-1]["gemini_context"] = map[string]any{"prompt": prompt, "content": content}
					items[len(items)-1]["gemini_part_index"] = partIndex
				}
			}
			if file := util.StringMap(part["fileData"]); strings.HasPrefix(util.Clean(file["mimeType"]), "image/") {
				uri := util.Clean(file["fileUri"])
				if strings.HasPrefix(uri, "https://") || strings.HasPrefix(uri, "http://") {
					items = append(items, map[string]any{"url": uri, "revised_prompt": prompt})
					if conversation {
						items[len(items)-1]["gemini_context"] = map[string]any{"prompt": prompt, "content": content}
						items[len(items)-1]["gemini_part_index"] = partIndex
					}
				}
			}
		}
		if conversation && len(items) == candidateStart && len(candidateText) > 0 && util.Clean(candidate["finishReason"]) == "STOP" {
			items = append(items, map[string]any{"text_response": strings.Join(candidateText, "\n"), "gemini_context": map[string]any{"prompt": prompt, "content": content}})
		}
		if reason := util.Clean(candidate["finishReason"]); reason != "" && reason != "STOP" {
			details = append(details, "finishReason: "+reason)
		}
	}
	if len(items) > 0 {
		if text := strings.Join(dedupe(details), "\n"); text != "" {
			for _, item := range items {
				item["text_response"] = text
			}
		}
		return items, nil
	}
	if reason := util.Clean(util.StringMap(response["promptFeedback"])["blockReason"]); reason != "" {
		details = append(details, "blockReason: "+reason)
	}
	if len(details) == 0 {
		return nil, protocol.HTTPError{Status: http.StatusBadGateway, Message: "Google Gemini 未返回图片，响应可能被内容安全策略拦截"}
	}
	return nil, protocol.HTTPError{Status: http.StatusBadGateway, Message: "Google Gemini 未返回图片：" + strings.Join(dedupe(details), "；")}
}

func googleGeminiImageConfig(model string, payload map[string]any) map[string]any {
	config := map[string]any{}
	if d, ok := configuredImageDefinition(payload); ok {
		if ratio := configuredImageAspectRatio(payload, d); ratio != "" {
			config["aspect_ratio"] = ratio
		}
		resolution := strings.ToLower(firstNonEmpty(util.Clean(payload["image_resolution"]), util.Clean(payload["resolution"])))
		if resolution != "" && resolution != "auto" {
			config["image_size"] = strings.ToUpper(resolution)
		}
		return config
	}
	if aspectRatio := googleGeminiAspectRatio(model, util.Clean(payload["size"])); aspectRatio != "" {
		config["aspect_ratio"] = aspectRatio
	}
	if imageSize := googleGeminiImageSize(model, payload); imageSize != "" {
		config["image_size"] = imageSize
	}
	return config
}

func googleGeminiAspectRatio(model, size string) string {
	normalized := strings.ToLower(strings.TrimSpace(strings.ReplaceAll(size, "×", "x")))
	if normalized == "" || normalized == "auto" {
		return ""
	}
	var width, height float64
	if parsedWidth, parsedHeight, ok := parseRelayImageDimensions(normalized); ok {
		width, height = float64(parsedWidth), float64(parsedHeight)
	} else if parsedWidth, parsedHeight, ok := parseRelayImageRatio(normalized); ok {
		width, height = parsedWidth, parsedHeight
	} else {
		return ""
	}
	return closestImageAspectRatio(width/height, googleGeminiSupportedAspectRatios(model))
}

func googleGeminiSupportedAspectRatios(model string) []string {
	if util.IsGoogleGemini31FlashImageModel(model) || strings.EqualFold(strings.TrimSpace(model), "gemini-nano-banana-2.1") || strings.EqualFold(strings.TrimSpace(model), "gemini-nano-banana-3") {
		return []string{"1:1", "1:4", "1:8", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "8:1", "9:16", "16:9", "21:9"}
	}
	// Gemini 3.1 Flash Lite, Gemini 3 Pro, and Gemini 2.5 Flash Image use
	// Google's standard ten ratios.
	return []string{"1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"}
}

func closestImageAspectRatio(target float64, supported []string) string {
	if target <= 0 || len(supported) == 0 {
		return ""
	}
	best := supported[0]
	bestDistance := math.Inf(1)
	for _, value := range supported {
		width, height, ok := parseRelayImageRatio(value)
		if !ok {
			continue
		}
		distance := math.Abs(width/height - target)
		if distance < bestDistance {
			best, bestDistance = value, distance
		}
	}
	return best
}

func googleGeminiImageSize(model string, payload map[string]any) string {
	value := strings.ToLower(strings.TrimSpace(model))
	if strings.Contains(value, "2.5") {
		return ""
	}
	resolution := strings.ToLower(strings.TrimSpace(firstNonEmpty(util.Clean(payload["image_resolution"]), util.Clean(payload["resolution"]))))
	switch resolution {
	case "512", "1k", "2k", "4k", "8k":
		return strings.ToUpper(resolution)
	}
	switch strings.ToLower(strings.TrimSpace(util.Clean(payload["quality"]))) {
	case "low":
		return "1K"
	case "medium":
		return "2K"
	case "high":
		return "4K"
	}
	preset := strings.ToLower(strings.Join([]string{
		util.Clean(payload["requested_size"]),
		util.Clean(payload["size"]),
	}, " "))
	if strings.Contains(preset, "6272x2688") || strings.Contains(preset, "3840x2160") || strings.Contains(preset, "2160x3840") {
		return "4K"
	}
	if strings.Contains(preset, "2048x") || strings.Contains(preset, "3136x1344") {
		return "2K"
	}
	return ""
}
