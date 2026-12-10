package httpapi

import (
	"fmt"
	"net/http"
	"slices"
	"strings"

	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/util"
)

func googleImageCapabilities(payload map[string]any) util.GeminiImageCapabilities {
	capabilities := util.GeminiImageCapabilitiesFor(util.Clean(payload["model"]))
	if d, ok := configuredImageDefinition(payload); ok {
		if d.ThinkingLevels != nil {
			capabilities.ThinkingLevels = d.ThinkingLevels
		}
		if d.WebSearch != nil {
			capabilities.WebSearch = *d.WebSearch
		}
		if d.ImageSearch != nil {
			capabilities.ImageSearch = *d.ImageSearch
		}
		if d.TransparentBackground != nil {
			capabilities.TransparentBackground = *d.TransparentBackground
		}
		if d.ImageTasks != nil {
			capabilities.ImageTasks = d.ImageTasks
		}
	}
	return capabilities
}

func validateGoogleImageParameters(payload map[string]any) error {
	if imagePayloadRoute(payload) != util.ImageModelRouteGoogleGemini {
		for _, key := range []string{"thinking_level", "web_search", "image_search", "response_mode", "image_task"} {
			if payload[key] != nil {
				return protocol.HTTPError{Status: http.StatusBadRequest, Message: "Google 图片控制仅适用于 Gemini 生图模型"}
			}
		}
		return nil
	}
	fail := func(message string) error { return protocol.HTTPError{Status: http.StatusBadRequest, Message: message} }
	capabilities := googleImageCapabilities(payload)
	for key, supported := range map[string]bool{"web_search": capabilities.WebSearch, "image_search": capabilities.ImageSearch} {
		if raw, exists := payload[key]; exists {
			var value bool
			switch typed := raw.(type) {
			case bool:
				value = typed
			case string:
				if typed != "true" && typed != "false" {
					return fail(key + " must be a boolean")
				}
				value = typed == "true"
			default:
				return fail(key + " must be a boolean")
			}
			if value && !supported {
				return fail(fmt.Sprintf("模型 %s 不支持 %s", util.Clean(payload["model"]), key))
			}
			payload[key] = value
		}
	}
	if level := strings.ToLower(util.Clean(payload["thinking_level"])); level != "" && level != "auto" {
		if !slices.Contains(capabilities.ThinkingLevels, level) {
			return fail("当前模型不支持此思考等级: " + level)
		}
		payload["thinking_level"] = level
	}
	if mode := util.Clean(payload["response_mode"]); mode != "" && mode != "auto" && mode != "image" && mode != "image_text" {
		return fail("response_mode must be auto, image, or image_text")
	}
	if background := util.Clean(payload["background"]); background != "" && background != "auto" {
		if !capabilities.TransparentBackground || (background != "transparent" && background != "opaque") {
			return fail("当前模型不支持此背景设置")
		}
	}
	resolution := strings.ToLower(firstNonEmpty(util.Clean(payload["image_resolution"]), util.Clean(payload["resolution"])))
	if resolution != "" && resolution != "auto" {
		if _, configured := configuredImageDefinition(payload); !configured {
			model := strings.ToLower(util.Clean(payload["model"]))
			allowed := []string{"1k", "2k", "4k"}
			if util.IsGoogleGemini31FlashImageModel(model) {
				allowed = append(allowed, "512")
			}
			if model == "gemini-nano-banana-3" {
				allowed = append(allowed, "8k")
			}
			if model == "gemini-2.5-flash-image" || model == "gemini-3.1-flash-lite-image" {
				allowed = []string{"1k"}
			}
			if !slices.Contains(allowed, resolution) {
				return fail("当前模型不支持分辨率: " + resolution)
			}
		}
	}
	if resolution == "8k" && !strings.EqualFold(util.Clean(payload["model"]), "gemini-nano-banana-3") {
		if d, ok := configuredImageDefinition(payload); !ok || !slices.Contains(d.Resolutions, "8k") {
			return fail("当前模型不支持 8K 分辨率")
		}
	}
	task := util.Clean(payload["image_task"])
	if task != "" && task != "auto" {
		if !slices.Contains(capabilities.ImageTasks, task) {
			return fail("当前模型不支持图片任务: " + task)
		}
		if normalizedProtocolImageCount(payload["n"]) != 1 {
			return fail("此图片任务单次仅支持一个请求")
		}
	}
	if task == "upscale" {
		if util.ToBool(payload["web_search"]) || util.ToBool(payload["image_search"]) {
			return fail("图片放大不支持搜索工具")
		}
		if level := util.Clean(payload["thinking_level"]); level != "" && level != "auto" {
			return fail("图片放大不使用思考等级")
		}
		if background := util.Clean(payload["background"]); background != "" && background != "auto" {
			return fail("图片放大不设置背景")
		}
		if resolution != "" && resolution != "auto" && resolution != "2k" && resolution != "4k" && resolution != "8k" {
			return fail("图片放大支持 2K、4K、8K 分辨率")
		}
		if util.Clean(payload["prompt"]) == "" {
			payload["prompt"] = "放大参考图片"
		}
	}
	return nil
}

func validateGoogleImageOptions(payload map[string]any, images []protocol.UploadedImage) error {
	if err := validateGoogleImageParameters(payload); err != nil {
		return err
	}
	if imagePayloadRoute(payload) != util.ImageModelRouteGoogleGemini {
		return nil
	}
	if len(images) > 14 {
		return protocol.HTTPError{Status: http.StatusBadRequest, Message: "Gemini 生图最多支持 14 张参考图"}
	}
	if util.Clean(payload["image_task"]) == "upscale" && len(images) == 0 {
		return protocol.HTTPError{Status: http.StatusBadRequest, Message: "图片放大需要至少一张参考图"}
	}
	return nil
}
