package model

// ImageGenerationOptions contains optional image planning, search and output controls.
type ImageGenerationOptions struct {
	Complexity      string `json:"complexity,omitempty"`
	Background      string `json:"background,omitempty"`
	FrameCount      *int   `json:"frame_count,omitempty"`
	FrameDurationMS *int   `json:"frame_duration_ms,omitempty"`
	Markup          string `json:"markup,omitempty"`
	ThinkingLevel   string `json:"thinking_level,omitempty"`
	WebSearch       *bool  `json:"web_search,omitempty"`
	ImageSearch     *bool  `json:"image_search,omitempty"`
	ResponseMode    string `json:"response_mode,omitempty"`
	ImageTask       string `json:"image_task,omitempty"`
}
