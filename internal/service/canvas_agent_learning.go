package service

import (
	"log/slog"
	"strings"
	"unicode/utf8"

	"chatgpt2api/internal/util"
)

// Only approved preferences and the latest feedback in this conversation enter the live snapshot.
func (w *canvasAgentWorker) creativePreferences() map[string]any {
	data := map[string]any{}
	if w.readOnly || w.conversation {
		return data
	}
	prefs := make([]map[string]string, 0, len(w.memories))
	for _, m := range w.memories {
		prefs = append(prefs, map[string]string{"name": m.Name, "content": m.Content})
	}
	if len(prefs) > 0 {
		data["preferences"] = prefs
	}
	messages := util.AsMapSlice(w.session["messages"])
	for i := len(messages) - 1; i >= 0; i-- {
		m := messages[i]
		if m["role"] != "assistant" || m["id"] == w.req.AssistantID {
			continue
		}
		fb := agentMap(m["feedback"])
		if fb["rating"] == "negative" || fb["rating"] == "positive" {
			data["lastFeedback"] = map[string]string{"rating": util.Clean(fb["rating"]), "note": canvasAgentHistoryPreview(util.Clean(fb["note"]), 400), "reply": canvasAgentHistoryPreview(util.Clean(m["text"]), 200)}
		}
		break
	}
	return data
}

// Candidates are advisory. Never change live instructions or retry a delivered task on a storage failure.
func (w *canvasAgentWorker) saveLearningCandidates(delivered bool) {
	if w.service.skills == nil || len(w.batchCalls) != 1 || w.batchCalls[0]["name"] != "finish_task" {
		return
	}
	args := agentMap(w.batchCalls[0]["arguments"])
	for _, candidate := range util.AsMapSlice(args["learning"]) {
		input := AgentSkillInput{Name: util.Clean(candidate["name"]), Content: util.Clean(candidate["content"]), Memory: candidate["kind"] == "memory", candidate: true}
		if !input.Memory && (!delivered || candidate["kind"] != "skill") {
			continue
		}
		if utf8.RuneCountInString(input.Content) > 2000 || containsAny(strings.ToLower(input.Name+" "+input.Content), "http://", "https://", "data:", "bearer ", "sk-", "cookie:", "api_key") {
			continue
		}
		var id string
		sources := w.skills
		if input.Memory {
			sources = w.memories
		}
		for _, source := range sources {
			if source.Scope == "personal" && source.Name == input.Name {
				id, input.Revision = source.ID, source.Revision
				break
			}
		}
		if _, err := w.service.skills.Save(canvasAgentOwner(w.identity), id, false, input); err != nil {
			slog.Warn("Could not save canvas learning candidate", "run_id", w.req.ID, "error", err)
		}
	}
}

func (w *canvasAgentWorker) loadCreativePreferences() error {
	w.memories = nil
	if w.conversation || w.readOnly || w.service.skills == nil {
		return nil
	}
	var err error
	w.memories, err = w.service.skills.activeMemories(canvasAgentOwner(w.identity))
	return err
}
