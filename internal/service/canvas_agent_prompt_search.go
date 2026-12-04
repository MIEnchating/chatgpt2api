package service

import (
	"context"
	"slices"
	"strings"

	"chatgpt2api/internal/util"
)

// The catalog is supplied by the same visibility checks used by the library UI.
type CanvasAgentPrompt struct {
	Truncated bool     `json:"truncated,omitempty"`
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Prompt    string   `json:"prompt"`
	Category  string   `json:"category"`
	Tags      []string `json:"tags"`
	Source    string   `json:"source"`
}

type CanvasAgentPromptCatalog func(context.Context, Identity) ([]CanvasAgentPrompt, error)

func (s *CanvasAgentService) SetPromptCatalog(catalog CanvasAgentPromptCatalog) {
	s.promptCatalog = catalog
}

func (w *canvasAgentWorker) searchPrompts(args map[string]any) (map[string]any, error) {
	if w.service.promptCatalog == nil {
		return agentError("prompt_library_unavailable", "提示词库暂不可用"), nil
	}
	items, err := w.service.promptCatalog(w.ctx, w.identity)
	if err != nil {
		return agentError("prompt_library_unavailable", "提示词库读取失败，请稍后重试"), nil
	}
	if err := w.ctx.Err(); err != nil {
		return nil, err
	}
	keyword, category := util.Clean(args["keyword"]), util.Clean(args["category"])
	words := strings.Fields(strings.ToLower(keyword))
	type match struct {
		item  CanvasAgentPrompt
		score int
	}
	matches := []match{}
	for _, item := range items {
		if strings.TrimSpace(item.Prompt) == "" || category != "" && !strings.EqualFold(item.Category, category) {
			continue
		}
		title := strings.ToLower(item.Title)
		tags := strings.ToLower(strings.Join(item.Tags, " "))
		body := title + "\n" + strings.ToLower(item.Prompt) + "\n" + tags + "\n" + strings.ToLower(item.Category)
		score, found := 0, true
		for _, word := range words {
			if !strings.Contains(body, word) {
				found = false
				break
			}
			score++
			if strings.Contains(title, word) {
				score += 4
			}
			if strings.Contains(tags, word) {
				score += 2
			}
		}
		if found {
			matches = append(matches, match{item, score})
		}
	}
	slices.SortStableFunc(matches, func(a, b match) int { return b.score - a.score })
	limit := max(1, min(10, util.ToInt(args["limit"], 5)))
	results := make([]CanvasAgentPrompt, 0, min(limit, len(matches)))
	for _, candidate := range matches[:min(limit, len(matches))] {
		item := candidate.item
		content := []rune(item.Prompt)
		item.Truncated = len(content) > 8000
		item.Prompt = string(content[:min(len(content), 8000)])
		results = append(results, item)
	}
	return map[string]any{"ok": true, "keyword": keyword, "category": category, "total": len(matches), "items": results, "scope": "已收藏提示词与可见文本素材"}, nil
}
