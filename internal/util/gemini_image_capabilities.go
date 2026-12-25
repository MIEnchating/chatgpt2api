package util

import "strings"

// GeminiImageCapabilities describes controls supported by an official image model.
type GeminiImageCapabilities struct {
	ThinkingLevels        []string
	WebSearch             bool
	ImageSearch           bool
	TransparentBackground bool
	ImageTasks            []string
}

func GeminiImageCapabilitiesFor(model string) GeminiImageCapabilities {
	value := strings.ToLower(strings.TrimSpace(model))
	capabilities := GeminiImageCapabilities{}
	switch value {
	case "gemini-nano-banana-3":
		capabilities.ThinkingLevels = []string{"minimal", "medium", "high"}
		capabilities.WebSearch, capabilities.ImageSearch = true, true
		capabilities.TransparentBackground = true
		capabilities.ImageTasks = []string{"upscale", "svg_layering"}
	case "gemini-nano-banana-2.1":
		capabilities.ThinkingLevels = []string{"minimal", "medium", "high"}
		capabilities.WebSearch, capabilities.ImageSearch = true, true
	case "gemini-3.1-flash-image", "gemini-3.1-flash-image-preview":
		capabilities.ThinkingLevels = []string{"minimal", "high"}
		capabilities.WebSearch, capabilities.ImageSearch = true, true
	case "gemini-3.1-flash-lite-image":
		capabilities.ThinkingLevels = []string{"minimal", "high"}
	case "gemini-3-pro-image", "gemini-3-pro-image-preview":
		capabilities.WebSearch = true
	}
	return capabilities
}
