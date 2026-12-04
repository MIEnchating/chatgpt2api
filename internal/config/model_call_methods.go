package config

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"strings"

	"chatgpt2api/internal/protocol"
)

func decodeModelCallMethods(value any) (protocol.ModelCallMethods, error) {
	out := protocol.ModelCallMethods{Definitions: []protocol.ModelCallMethod{}, TextModels: map[string]string{}}
	if value == nil {
		return out, nil
	}
	raw, err := json.Marshal(value)
	if text, ok := value.(string); ok {
		raw = []byte(text)
	}
	if err != nil {
		return out, err
	}
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return out, fmt.Errorf("调用方式配置必须是对象")
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err = decoder.Decode(&out); err != nil {
		return out, fmt.Errorf("调用方式配置无效: %w", err)
	}
	if decoder.Decode(new(any)) != io.EOF {
		return out, fmt.Errorf("调用方式配置必须为单个 JSON 对象")
	}
	if out.Definitions == nil || out.TextModels == nil {
		return out, fmt.Errorf("调用方式列表和模型绑定不能为空值")
	}
	if len(out.Definitions) > 200 || len(out.TextModels) > 1000 {
		return out, fmt.Errorf("调用方式配置数量超限")
	}
	ids := map[string]bool{}
	for _, d := range out.Definitions {
		if ids[d.ID] {
			return out, fmt.Errorf("调用方式 ID 重复")
		}
		ids[d.ID] = true
		if err = protocol.ValidateModelCallMethod(d); err != nil {
			return out, err
		}
		if d.Image != nil {
			if d.Kind != "image" || d.Image.Protocol != d.Protocol {
				return out, fmt.Errorf("图片能力与调用协议不一致")
			}
			if err = validateImageModelDefinition(*d.Image); err != nil {
				return out, err
			}
		}
	}
	for model, id := range out.TextModels {
		if strings.TrimSpace(model) != model || model == "" {
			return out, fmt.Errorf("模型名称无效")
		}
		d, err := out.Resolve(id)
		if err != nil || d.Kind != "text" {
			return out, fmt.Errorf("模型 %s 的文本调用方式无效", model)
		}
	}

	for group, id := range out.TextGroups {
		if group == "" || strings.TrimSpace(group) != group || len(group) > 128 {
			return out, fmt.Errorf("文本分组名称无效")
		}
		d, err := out.Resolve(id)
		if err != nil || d.Kind != "text" {
			return out, fmt.Errorf("分组 %s 的文本调用方式无效", group)
		}
	}
	for group, definition := range out.ImageGroups {
		if group == "" || strings.TrimSpace(group) != group || len(group) > 128 {
			return out, fmt.Errorf("图片分组名称无效")
		}
		if err := validateImageModelDefinition(definition); err != nil {
			return out, fmt.Errorf("分组 %s: %w", group, err)
		}
	}
	if len(out.TextGroups) > 1000 || len(out.ImageGroups) > 1000 {
		return out, fmt.Errorf("调用方式分组数量超限")
	}
	return out, nil
}
func (s *Store) ModelCallMethods() protocol.ModelCallMethods {
	out, _ := decodeModelCallMethods(s.settingValue("model_call_methods", nil))
	return out
}
