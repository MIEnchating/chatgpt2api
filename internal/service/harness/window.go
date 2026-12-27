package harness

import (
	"encoding/json"
	"fmt"
	"slices"
	"unicode/utf8"

	"chatgpt2api/internal/util"
)

// Count tenths of a token to avoid rounding drift across map iterations.
func estimate(v any) int {
	n := 0
	switch x := v.(type) {
	case string:
		for _, ch := range x {
			if ch > 127 {
				n += 10
			} else {
				n += 3
			}
		}
	case items:
		for _, v := range x {
			n += estimate(v)
		}
	case []any:
		for _, v := range x {
			n += estimate(v)
		}
	case object:
		if isImage(x) {
			return 30000
		}
		for k, v := range x {
			n += estimate(k) + estimate(v)
		}
	default:
		return 20
	}
	return n
}
func currentUser(input items) int {
	for i := len(input) - 1; i >= 0; i-- {
		if input[i]["role"] == "user" && input[i]["contextSnapshot"] != true {
			return i
		}
	}
	return -1
}
func visualWindow(input items, limit int) items {
	out := slices.Clone(input)
	current := currentUser(input)
	keptVideo := false
	for i := len(input) - 1; i >= 0; i-- {
		item := input[i]
		tool := ""
		if item["type"] == "function_call_result" {
			tool = str(item["name"])
		}
		video := tool == "analyze_video"
		keep := video && i > current && limit > 0 && !keptVideo
		if keep {
			keptVideo = true
		}
		frames := 0
		for _, key := range []string{"content", "output"} {
			parts := util.AsMapSlice(item[key])
			if !slices.ContainsFunc(parts, isImage) {
				continue
			}
			out[i] = util.CopyMap(out[i])
			filtered := items{}
			omitted := 0
			for j := len(parts) - 1; j >= 0; j-- {
				part := parts[j]
				if isImage(part) {
					if video {
						frames++
						if !keep || frames > 90 {
							omitted++
							continue
						}
					} else if limit > 0 {
						limit--
					} else {
						hint := ""
						if tool == "get_node" || tool == "get_reference" {
							hint = "需要核对原图时，可用 " + tool + " 重新读取。"
						}
						kind := "text"
						if key == "content" {
							kind = "input_text"
						}
						part = object{"type": kind, "text": "［此处图片已从模型上下文省略。" + hint + "］"}
					}
				}
				filtered = append(filtered, part)
			}
			slices.Reverse(filtered)
			if omitted > 0 {
				filtered = append(filtered, object{"type": "text", "text": fmt.Sprintf("［%d 张视频抽帧已从模型上下文省略。需要核对画面时，可用 analyze_video 重新读取对应时段。］", omitted)})
			}
			out[i][key] = filtered
		}
	}
	return out
}
func textual(input items) items {
	out := items{}
	for _, item := range input {
		if item["type"] == "reasoning" {
			continue
		}
		copy := util.CopyMap(item)
		for _, key := range []string{"content", "output"} {
			if parts := util.AsMapSlice(item[key]); parts != nil {
				copy[key] = slices.DeleteFunc(slices.Clone(parts), isImage)
			}
		}
		out = append(out, copy)
	}
	return out
}

func pruneText(text, tool string, limit int) string {
	if len(text) <= limit {
		return text
	}
	changed := false
	var shorten func(any, string) any
	shorten = func(v any, key string) any {
		switch x := v.(type) {
		case string:
			if utf8.RuneCountInString(x) <= limit {
				return x
			}
			changed = true
			chars := []rune(x)
			if tool == "get_node" && slices.Contains([]string{"text", "prompt", "description", "image_prompt", "video_prompt"}, key) ||
				tool == "get_workflow" && slices.Contains([]string{"description", "prompt_template", "system_prompt", "negative_prompt", "prompt_instruction"}, key) ||
				tool == "read_documents" && key == "content" {
				return string(chars[:limit/2]) + "\n[中段省略，可用 " + tool + " 重新读取]\n" + string(chars[len(chars)-limit/8:])
			}
			const marker = "\n\n[... tool result middle pruned ...]\n\n"
			available := limit - len(marker)
			head := available * 3 / 4
			return string(chars[:head]) + marker + string(chars[len(chars)-(available-head):])
		case []any:
			for i, v := range x {
				x[i] = shorten(v, "")
			}
		case object:
			for k, v := range x {
				x[k] = shorten(v, k)
			}
		}
		return v
	}
	var value any
	if json.Unmarshal([]byte(text), &value) != nil {
		return str(shorten(text, ""))
	}
	result := shorten(value, "")
	if changed {
		return encode(result)
	}
	return text
}

func pruneHistory(input items, current, budget int) (items, []int) {
	limit := max(256, min(8192, budget/2))
	out := slices.Clone(input)
	var positions []int
	for i, item := range input[:current] {
		if item["type"] != "function_call_result" {
			continue
		}
		tool := str(item["name"])
		shortenPart := func(p object) object {
			if p["type"] != "text" && p["type"] != "input_text" {
				return p
			}
			text := str(p["text"])
			if short := pruneText(text, tool, limit); short != text {
				p = util.CopyMap(p)
				p["text"] = short
			}
			return p
		}
		var shortened any
		switch x := item["output"].(type) {
		case string:
			shortened = pruneText(x, tool, limit)
		case object:
			shortened = shortenPart(x)
		default:
			parts := slices.Clone(util.AsMapSlice(x))
			for j, p := range parts {
				parts[j] = shortenPart(p)
			}
			shortened = parts
		}
		if encode(shortened) == encode(item["output"]) {
			continue
		}
		out[i] = util.CopyMap(item)
		out[i]["output"] = shortened
		positions = append(positions, i)
	}
	return out, positions
}
