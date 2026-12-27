package model

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

type ModelCallMethod struct {
	ID             string                `json:"id"`
	Name           string                `json:"name"`
	Kind           string                `json:"kind"`
	Protocol       string                `json:"protocol"`
	Path           string                `json:"path"`
	ReasoningModel string                `json:"reasoning_model,omitempty"`
	Image          *ImageModelDefinition `json:"image,omitempty"`
}
type ModelCallMethods struct {
	Definitions []ModelCallMethod               `json:"definitions"`
	TextModels  map[string]string               `json:"text_models"`
	TextGroups  map[string]string               `json:"text_groups,omitempty"`
	ImageGroups map[string]ImageModelDefinition `json:"image_groups,omitempty"`
}

//go:embed model_call_methods.json
var builtinCallMethodsJSON []byte

var builtinCallMethods = func() []ModelCallMethod {
	var out []ModelCallMethod
	if err := json.Unmarshal(builtinCallMethodsJSON, &out); err != nil {
		panic(err)
	}
	return out
}()

func (c ModelCallMethods) Resolve(id string) (ModelCallMethod, error) {
	for _, d := range builtinCallMethods {
		if d.ID == id {
			return d, nil
		}
	}
	for _, d := range c.Definitions {
		if d.ID == id {
			return d, nil
		}
	}
	return ModelCallMethod{}, fmt.Errorf("调用方式 %q 不存在，请重新选择", id)
}

var callMethodIDPattern = regexp.MustCompile(`^custom:[a-zA-Z0-9_-]{1,80}$`)

func ValidCallMethodID(id string) bool {
	if callMethodIDPattern.MatchString(id) {
		return true
	}
	for _, d := range builtinCallMethods {
		if d.ID == id {
			return true
		}
	}
	return false
}

// ReasoningTarget maps relay aliases to the configured capability profile without changing the upstream model ID.
func (d ModelCallMethod) ReasoningTarget(name string) string {
	if d.ReasoningModel != "" && chatModelReasoningEfforts[strings.TrimPrefix(name, "models/")] == nil {
		return d.ReasoningModel
	}
	return name
}

func ValidateModelCallMethod(d ModelCallMethod) error {
	if d.ReasoningModel != "" && (d.Kind != "text" || len(ChatReasoningEfforts(d.ReasoningModel, d.Protocol)) == 0) {
		return fmt.Errorf("思考等级模板与调用协议不匹配")
	}
	if !callMethodIDPattern.MatchString(d.ID) || strings.TrimSpace(d.Name) == "" || len(d.Name) > 120 {
		return fmt.Errorf("调用方式 ID 或名称无效")
	}
	if d.Kind != "text" && d.Kind != "image" {
		return fmt.Errorf("自定义调用方式只接受文本或图片；视频请使用视频契约管理")
	}
	if d.Kind == "text" {
		if !ValidChatAPIMode(d.Protocol) || d.Image != nil {
			return fmt.Errorf("文本调用协议无效")
		}
	} else if d.Protocol != "openai-image" && d.Protocol != "google-gemini-image" && d.Protocol != "xai-image" {
		return fmt.Errorf("图片调用协议无效")
	}
	if d.Kind == "image" {
		for _, base := range builtinCallMethods {
			if base.Kind == d.Kind && base.Protocol == d.Protocol && base.Path == d.Path {
				return nil
			}
		}
		return fmt.Errorf("图片端点由协议定义，请在能力编辑器中配置")
	}
	check := strings.ReplaceAll(d.Path, "{model}", "model")
	if len(check) > 512 {
		return fmt.Errorf("调用端点过长")
	}
	if !strings.HasPrefix(check, "/v1/") && !strings.HasPrefix(check, "/v1beta/") {
		return fmt.Errorf("调用端点必须位于 /v1/ 或 /v1beta/")
	}
	if strings.ContainsAny(check, "?#\\%\r\n") || strings.Contains(check, "//") || strings.Contains(check, "..") {
		return fmt.Errorf("调用端点必须是安全的相对路径")
	}
	u, err := url.Parse(check)
	if err != nil || u.Host != "" || u.Scheme != "" || strings.ContainsAny(check, "{}") {
		return fmt.Errorf("调用端点无效")
	}
	if d.Protocol == "gemini" && (!strings.Contains(d.Path, "{model}") || !strings.HasSuffix(d.Path, ":generateContent")) {
		return fmt.Errorf("Gemini 端点必须包含 {model} 并以 :generateContent 结尾")
	}
	return nil
}
