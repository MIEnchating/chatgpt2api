package harness

import (
	"errors"
	"slices"
	"strings"

	"chatgpt2api/internal/util"
)

// Only the persisted copy of a user message references the execution's
// immutable document. Budgeting, compaction and model calls use full text.
func (r *runner) storedItems(source items) items {
	doc := r.policy.Document
	if doc == "" {
		return source
	}
	result := slices.Clone(source)
	for i, item := range source {
		content, ok := item["content"].(string)
		if !ok || item["role"] != "user" {
			continue
		}
		before, after, found := strings.Cut(content, doc)
		if found {
			copy := util.CopyMap(item)
			delete(copy, "content")
			copy["documentPrefix"], copy["documentSuffix"] = before, after
			result[i] = copy
		}
	}
	return result
}

func (r *runner) storedState() state {
	next := r.state
	next.History = r.storedItems(next.History)
	if next.ModelContext != nil && r.policy.Document != "" {
		p := *next.ModelContext
		p.Input = r.storedItems(p.Input)
		next.ModelContext = &p
	}
	return next
}

func (r *runner) restoreDocument(source items) error {
	for _, item := range source {
		if item["role"] != "user" || item["documentPrefix"] == nil {
			continue
		}
		before, ok := item["documentPrefix"].(string)
		after, valid := item["documentSuffix"].(string)
		if !ok || !valid || r.policy.Document == "" || item["content"] != nil {
			return errors.New("Agent 历史文档引用无效")
		}
		item["content"] = before + r.policy.Document + after
		delete(item, "documentPrefix")
		delete(item, "documentSuffix")
	}
	return nil
}
