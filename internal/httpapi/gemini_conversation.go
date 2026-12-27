package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"

	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/service"
	"chatgpt2api/internal/util"
)

const geminiConversationContextKey = "gemini_conversation_context"

type geminiImageConversation struct {
	Contents        []map[string]any
	ReferenceImages []string
}

func studioTurnUsesModel(turn map[string]any, model string) bool {
	if strings.EqualFold(util.Clean(turn["model"]), model) {
		return true
	}
	for _, target := range util.AsMapSlice(turn["imageTargets"]) {
		if strings.EqualFold(util.Clean(target["model"]), model) {
			return true
		}
	}
	return false
}

// Resolve history from the authenticated owner's saved conversation, never from client-supplied native parts.
func (a *App) prepareGeminiImageConversation(ctx context.Context, identity service.Identity, body map[string]any) error {
	delete(body, "gemini_contents")
	delete(body, "gemini_conversation")
	delete(body, geminiConversationContextKey)
	if imagePayloadRoute(body) != util.ImageModelRouteGoogleGemini {
		return nil
	}
	conversationID, turnID := util.Clean(body["frontend_conversation_id"]), util.Clean(body["frontend_turn_id"])
	if turnID == "" {
		return nil
	}
	fail := func(status int, message string) error { return protocol.HTTPError{Status: status, Message: message} }
	if conversationID == "" || turnID == "" {
		return fail(http.StatusBadRequest, "Gemini 多轮生成需要对话和轮次标识")
	}
	conversation, found, _, err := a.history.GetItem(ctx, identityScope(identity), conversationID)
	if err != nil {
		return err
	}
	if !found {
		return fail(http.StatusNotFound, "创作对话不存在")
	}
	turns := util.AsMapSlice(conversation["turns"])
	current := -1
	for i, turn := range turns {
		if util.Clean(turn["id"]) == turnID {
			current = i
			break
		}
	}
	if current < 0 {
		return fail(http.StatusNotFound, "创作轮次不存在")
	}
	model := util.Clean(body["model"])
	if !studioTurnUsesModel(turns[current], model) || turns[current]["mode"] == "video" {
		return fail(http.StatusConflict, "创作轮次的图片模型已变化")
	}
	history := geminiImageConversation{Contents: []map[string]any{}}
	for _, reference := range util.AsMapSlice(turns[current]["referenceImages"]) {
		history.ReferenceImages = append(history.ReferenceImages, util.Clean(reference["dataUrl"]))
	}
	if util.Clean(body["image_task"]) == "upscale" {
		body[geminiConversationContextKey] = history
		return nil
	}
	// Signatures belong to their original model; switching models starts a new native chain.
	start := current
	for start > 0 && turns[start-1]["mode"] != "video" && studioTurnUsesModel(turns[start-1], model) {
		start--
	}
	for _, turn := range turns[start:current] {
		seen := map[string]bool{}
		for _, image := range util.AsMapSlice(turn["images"]) {
			if !strings.EqualFold(firstNonEmpty(util.Clean(image["model"]), util.Clean(turn["model"])), model) {
				continue
			}
			if image["status"] != "success" && image["status"] != "message" {
				continue
			}
			key := firstNonEmpty(util.Clean(image["taskId"]), util.Clean(image["id"]))
			if seen[key] {
				continue
			}
			seen[key] = true
			native := util.StringMap(image["geminiContext"])
			content := util.StringMap(native["content"])
			_, validPrompt := native["prompt"].(string)
			if !validPrompt || content["role"] != "model" || len(util.AsMapSlice(content["parts"])) == 0 {
				return fail(http.StatusConflict, "此记录缺少 Gemini 原生上下文，请新建对话，并将需要的旧图片添加为参考图")
			}
			encoded, err := json.Marshal(content)
			if err != nil {
				return err
			}
			var modelContent map[string]any
			if err := json.Unmarshal(encoded, &modelContent); err != nil {
				return err
			}
			for _, part := range util.AsMapSlice(modelContent["parts"]) {
				if raw := util.Clean(part["image_url"]); raw != "" {
					image, err := a.canvasAgentImage(ctx, identity, raw)
					if err != nil {
						return err
					}
					delete(part, "image_url")
					part["inlineData"] = map[string]any{"mimeType": firstNonEmpty(util.Clean(part["image_mime_type"]), image.ContentType), "data": base64.StdEncoding.EncodeToString(image.Data)}
					delete(part, "image_mime_type")
				}
			}
			userParts := []map[string]any{{"text": util.Clean(native["prompt"])}}
			for _, raw := range util.AsStringSlice(native["reference_images"]) {
				image, err := a.canvasAgentImage(ctx, identity, raw)
				if err != nil {
					return err
				}
				userParts = append(userParts, map[string]any{"inlineData": map[string]any{"mimeType": image.ContentType, "data": base64.StdEncoding.EncodeToString(image.Data)}})
			}
			history.Contents = append(history.Contents, map[string]any{"role": "user", "parts": userParts}, modelContent)
		}
	}
	body[geminiConversationContextKey] = history
	return nil
}
