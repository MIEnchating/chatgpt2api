package httpapi

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"chatgpt2api/internal/protocol"
)

var videoMarkdownModelHeading = regexp.MustCompile("(?m)^### `([^`\\r\\n]+)`[ \\t]*$")

// Keep the document's own headings and contiguous evidence. Only compact the
// structured handbook format with distinct protocol and per-model sections.
func prepareVideoContractMarkdown(content string, source *videoContractImportSource) string {
	if !strings.Contains(content, "视频模型详解") || !strings.Contains(content, "视频统一流程") || !strings.Contains(content, "\n## ") {
		return content
	}
	text := strings.ReplaceAll(content, "\r\n", "\n")
	sections := strings.Split(text, "\n## ")
	var result strings.Builder
	result.WriteString(sections[0])
	count := 0
	compact := utf8.RuneCountInString(text) > maxVideoContractDocumentCharacters
	for _, section := range sections[1:] {
		title, _, _ := strings.Cut(section, "\n")
		switch {
		case strings.Contains(title, "快速开始"):
			for _, part := range strings.Split(section, "\n### ")[1:] {
				name, _, _ := strings.Cut(part, "\n")
				if strings.Contains(name, "鉴权") {
					result.WriteString("\n### " + part)
				}
			}
		case strings.Contains(title, "视频统一流程"), strings.Contains(title, "素材上传"):
			result.WriteString("\n## " + section)
		case strings.Contains(title, "视频模型详解"):
			result.WriteString("\n## " + title + "\n")
			for _, part := range strings.Split(section, "\n### ")[1:] {
				if !strings.HasPrefix(part, "`") {
					continue
				}
				count++
				result.WriteString("\n### ")
				if !compact {
					result.WriteString(part)
					continue
				}
				for i, sub := range strings.Split(part, "\n#### ") {
					if i == 0 {
						result.WriteString(sub)
						continue
					}
					header, _, _ := strings.Cut(sub, "\n")
					if header == "计费" || header == "提交示例" || strings.HasPrefix(header, "curl 示例") {
						continue
					}
					if strings.HasPrefix(header, "模型说明") {
						sub, _, _ = strings.Cut(sub, "\n**调用示例")
						sub, _, _ = strings.Cut(sub, "\n```")
					}
					result.WriteString("\n#### " + sub)
				}
			}
		}
	}
	if count == 0 || !strings.Contains(result.String(), "/v1/videos") {
		return content
	}
	source.Warnings = append(source.Warnings, fmt.Sprintf("已按章节提取鉴权、视频流程、上传和 %d 个视频型号的说明，仅以型号章节作为型号来源。", count))
	return result.String()
}

var (
	videoMarkdownEndpoint = regexp.MustCompile("提交：`POST (https://[a-zA-Z0-9.-]+)/v1/videos`（JSON）")
	videoMarkdownRow      = regexp.MustCompile("(?m)^\\| `([a-zA-Z_][a-zA-Z0-9_]*)` \\| ([^|\\n]+) \\|$")
	videoMarkdownOption   = regexp.MustCompile("`([^`]+)`")
	videoMarkdownLimit    = regexp.MustCompile(`最多 ([0-9]+) [张段]`)
	videoMarkdownSeconds  = regexp.MustCompile(`^([0-9]+)(?:–([0-9]+))?$`)
)

// A structured catalog already supplies an explicit schema for each model.
// Keep each table independent and verify the shared wire protocol in every
// section before building one upstream contract with model profiles.
func videoMarkdownCatalogDraft(content string, provider bool) (string, error) {
	if !strings.Contains(content, "视频模型详解") || !strings.Contains(content, "所有视频模型都走同一套接口") || strings.Count(content, "## 入口文档 ") > 1 {
		return "", nil
	}
	headings := videoMarkdownModelHeading.FindAllStringSubmatchIndex(content, protocol.MaxVideoContractModels+1)
	if len(headings) == 0 {
		return "", nil
	}
	if len(headings) > protocol.MaxVideoContractModels {
		return "", fmt.Errorf("视频型号超过单份契约上限 %d，请按型号拆分", protocol.MaxVideoContractModels)
	}
	if !strings.Contains(content[:headings[0][0]], "Authorization: Bearer") {
		return "", nil
	}
	var contract protocol.VideoModelContract
	var evidence []videoContractModelEvidence
	base := ""
	seen := map[string]bool{}
	for i, h := range headings {
		end := len(content)
		if i+1 < len(headings) {
			end = headings[i+1][0]
		}
		model, part := content[h[2]:h[3]], content[h[1]:end]
		endpoint := videoMarkdownEndpoint.FindStringSubmatch(part)
		if endpoint == nil {
			return "", nil
		}
		if i == 0 {
			base = endpoint[1]
		}
		if endpoint[1] != base || seen[strings.ToLower(model)] {
			return "", fmt.Errorf("模型 %s 的提交地址不一致或型号重复，请检查目录", model)
		}
		seen[strings.ToLower(model)] = true
		intro, rest, ok := strings.Cut(part, "\n#### 参数\n")
		table, query, hasQuery := strings.Cut(rest, "\n#### 查询与下载\n")
		query, _, _ = strings.Cut(query, "\n#### ")
		query = strings.TrimSpace(query)
		if !ok || !hasQuery || !strings.Contains(table, "| `model` | 必填，`"+model+"` |") ||
			!strings.Contains(query, "\"id\"") || !strings.Contains(query, "GET "+base+"/v1/videos/{task_id}`") ||
			!strings.Contains(query, "`status` 依次为 `queued` → `in_progress` → `completed`（或 `failed`）") ||
			!strings.Contains(query, "GET "+base+"/v1/videos/{task_id}/content`（带同一个 API Key）") {
			return "", nil
		}
		profile, issues, err := videoMarkdownProfile(model, intro, table)
		if err != nil {
			return "", fmt.Errorf("解析模型 %s 的参数失败：%w", model, err)
		}
		if i == 0 {
			interval, timeout := 5, 900
			if strings.Contains(content[:h[0]], "轮询间隔 10–20 秒") {
				interval = 15
			}
			if strings.Contains(content[:h[0]], "轮询上限至少 60 分钟") {
				timeout = 75 * 60
			}
			contract = protocol.VideoModelContract{Name: strings.TrimPrefix(base, "https://"), Driver: protocol.VideoContractDriverOpenAI,
				Transport: protocol.VideoModelContractTransport{LocalMaterial: "url"},
				Artifact:  protocol.VideoModelContractArtifact{Mode: "task_content", ContentPath: "/v1/videos/{task_id}/content", Auth: "relay"},
				Polling: protocol.VideoModelContractPolling{
					IntervalSeconds: interval, TimeoutSeconds: timeout,
					TaskIDFields: []string{"id"}, StatusFields: []string{"status"},
					QueuedStatuses: []string{"queued"}, RunningStatuses: []string{"in_progress"},
					SuccessStatuses: []string{"completed"}, FailureStatuses: []string{"failed"},
				},
				Capability: profile.Capability, Generation: profile.Generation, Request: *profile.Request, Rules: []protocol.VideoModelContractRule{}}
			if provider {
				contract.Provider = &protocol.VideoContractProvider{BaseURL: base, AuthMode: "bearer"}
			}
		}
		if strings.Contains(part, "#### 模型说明") && strings.Contains(part, "各清晰度") && !strings.Contains(table, "各清晰度") {
			issues = append(issues, "型号说明包含分清晰度限制，需核对参数组合")
		}
		contract.Models = append(contract.Models, model)
		contract.ModelProfiles = append(contract.ModelProfiles, profile)
		quote := endpoint[0]
		table = strings.TrimSpace(table)
		evidence = append(evidence, videoContractModelEvidence{Model: model, ProviderBaseURL: quote, ProviderAuth: "Authorization: Bearer", Endpoints: &quote, Parameters: &table, Polling: &query, Download: &query, ReviewIssues: issues})
	}
	data, err := json.Marshal(map[string]any{"contracts": []protocol.VideoModelContract{contract}, "evidence": evidence})
	return string(data), err
}

func videoMarkdownProfile(model, intro, table string) (protocol.VideoModelContractProfile, []string, error) {
	p := protocol.VideoModelContractProfile{Model: model, Request: &protocol.VideoModelContractRequest{DurationValueType: "number"}, Rules: []protocol.VideoModelContractRule{}}
	c, r := &p.Capability, p.Request
	c.AudioControl = "none"
	p.Generation.Selection = "infer"
	add := func(kind, label string, m protocol.VideoModelModeMaterials) {
		if len(p.Generation.Modes) == 0 {
			p.Generation.DefaultMode = kind
		}
		p.Generation.Modes = append(p.Generation.Modes, protocol.VideoModelGenerationMode{ID: kind, Kind: kind, Label: label, Materials: m})
	}
	if strings.Contains(intro, "支持纯文字") {
		add("text", "文生视频", protocol.VideoModelModeMaterials{})
	}
	var refs, frames protocol.VideoModelModeMaterials
	issues := []string{}
	if !strings.Contains(table, "| `prompt` | 必填，提示词 |") {
		issues = append(issues, "需核对提示词是否必填")
	}
	for _, row := range videoMarkdownRow.FindAllStringSubmatch(table, -1) {
		field, value := row[1], row[2]
		switch field {
		case "model", "prompt":
			continue
		case "duration", "seconds":
			if r.DurationField != "" {
				return p, nil, fmt.Errorf("时长字段重复或冲突")
			}
			r.DurationField = field
			spec, _, _ := strings.Cut(value, " 的整数")
			spec = strings.TrimSuffix(strings.TrimPrefix(spec, "固定 "), " 秒")
			for _, choice := range strings.Split(spec, " / ") {
				m := videoMarkdownSeconds.FindStringSubmatch(choice)
				if m == nil {
					return p, nil, fmt.Errorf("无法识别时长 %q", value)
				}
				lo, _ := strconv.Atoi(m[1])
				hi := lo
				if m[2] != "" {
					hi, _ = strconv.Atoi(m[2])
				}
				if lo < 1 || hi < lo || hi > 3600 || hi-lo+1 > 60-len(c.Seconds) {
					return p, nil, fmt.Errorf("时长范围无效 %q", value)
				}
				for n := lo; n <= hi; n++ {
					c.Seconds = append(c.Seconds, n)
				}
			}
			c.DefaultSeconds = c.Seconds[0]
		case "resolution", "ratio":
			var choices []string
			for _, o := range videoMarkdownOption.FindAllStringSubmatch(value, -1) {
				choices = append(choices, o[1])
			}
			if len(choices) == 0 {
				return p, nil, fmt.Errorf("无法识别 %s 选项", field)
			}
			if field == "resolution" {
				r.ResolutionField = field
				c.Resolutions = choices
				c.DefaultResolution = choices[0]
			} else {
				r.AspectRatioField = field
				c.Sizes = choices
				c.DefaultSize = choices[0]
			}
		case "image_urls", "video_urls", "audio_urls":
			limit := videoMarkdownLimit.FindStringSubmatch(value)
			if limit == nil {
				return p, nil, fmt.Errorf("缺少 %s 数量上限", field)
			}
			n, _ := strconv.Atoi(limit[1])
			switch field {
			case "image_urls":
				r.ReferenceImagesField = field
				refs.Image.Max = n
			case "video_urls":
				r.ReferenceVideosField = field
				refs.Video.Max = n
			case "audio_urls":
				r.ReferenceAudiosField = field
				refs.Audio.Max = n
			}
			refs.Total.Max += n
		case "image_url":
			r.FirstFrameField = field
			frames.FirstFrame = protocol.VideoModelMaterialRange{Min: 1, Max: 1}
		case "last_frame_image_url":
			r.LastFrameField = field
			frames.LastFrame.Max = 1
		case "generate_audio":
			r.GenerateAudioField = field
			c.AudioControl = "toggle"
		case "watermark":
			r.WatermarkField = field
			c.Watermark = true
		case "content", "media":
			issues = append(issues, field+" 是结构化素材数组，需核对角色和文本映射，草稿未启用素材模式")
		default:
			if strings.Contains(value, "必填") {
				issues = append(issues, field+" 是未映射的必填字段")
			}
		}
	}
	if strings.Contains(table, "`ref_image_0`") {
		if refs.Total.Max == 0 {
			r.ReferenceImagesField, r.ReferenceValueType = "ref_image_0", "scalar"
			refs.Image.Max, refs.Total.Max = 1, 1
		}
		issues = append(issues, "参考图使用独立编号字段，需核对多张图片的映射，草稿仅配置单张参考图")
	}
	if frames.FirstFrame.Max > 0 {
		frames.Total = protocol.VideoModelMaterialRange{Min: 1, Max: 1 + frames.LastFrame.Max}
		add("image", "首尾帧", frames)
	}
	if refs.Total.Max > 0 {
		refs.Total.Min = 1
		add("reference", "参考素材", refs)
	}
	if strings.Contains(table, "各清晰度") || strings.Contains(table, "总长不超过") {
		issues = append(issues, "参数表有组合或素材时长限制，需补充约束")
	}
	return p, issues, nil
}
