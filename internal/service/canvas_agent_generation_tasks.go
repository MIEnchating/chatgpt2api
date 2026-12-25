package service

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"chatgpt2api/internal/storage"
	"chatgpt2api/internal/util"
)

func (s *CanvasAgentService) SetGenerationTasks(tasks *ImageTaskService, history *ImageConversationHistoryService) {
	s.tasks, s.history = tasks, history
}

type canvasAgentGenerationTask struct {
	TaskID         string    `json:"taskId"`
	Source         string    `json:"source"`
	Title          string    `json:"title"`
	Status         string    `json:"status"`
	NodeID         string    `json:"nodeId,omitempty"`
	ConversationID string    `json:"conversationId,omitempty"`
	TurnID         string    `json:"turnId,omitempty"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

func (w *canvasAgentWorker) listGenerationTasks(args map[string]any) (map[string]any, error) {
	scope, filter := firstNonEmpty(util.Clean(args["scope"]), "all"), util.Clean(args["status"])
	statuses := []string{TaskStatusRunning, TaskStatusQueued, TaskStatusError, TaskStatusCancelled, TaskStatusSuccess}
	if !slices.Contains([]string{"all", "canvas", "image", "video"}, scope) || filter != "" && !slices.Contains(statuses, filter) {
		return agentError("invalid_filter", "请检查任务来源和状态"), nil
	}
	tasks := make(map[string]canvasAgentGenerationTask)
	if scope == "all" || scope == "canvas" {
		for i := range w.doc.Nodes {
			node := &w.doc.Nodes[i]
			if strings.TrimSpace(node.TaskID) == "" || !w.identity.ModuleEnabled(node.Type) {
				continue
			}
			// A batch and a configuration node can mirror the same output task.
			if old, ok := tasks[node.TaskID]; ok && (node.Type == "config" || w.node(old.NodeID).Type != "config") {
				continue
			}
			updated := parseTaskTime(node.CreatedAt)
			if node.GenerationStartedAt > 0 {
				updated = time.UnixMilli(node.GenerationStartedAt).UTC()
			}
			tasks[node.TaskID] = canvasAgentGenerationTask{
				TaskID: node.TaskID, Source: "canvas", NodeID: node.ID,
				Title:  canvasAgentHistoryPreview(firstNonEmpty(node.Title, "画布节点"), 80),
				Status: node.GenerationStatus, UpdatedAt: updated,
			}
		}
	}
	if scope != "canvas" {
		if w.service.history == nil {
			return agentError("tasks_unavailable", "创作台历史暂不可用"), nil
		}
		if err := w.collectStudioTasks(scope, tasks); err != nil {
			if w.ctx.Err() != nil {
				return nil, w.ctx.Err()
			}
			return agentError("tasks_unavailable", "读取创作台历史失败，请重新查询"), nil
		}
	}
	if err := w.ctx.Err(); err != nil {
		return nil, err
	}
	if len(tasks) > 0 {
		ids := make([]string, 0, len(tasks))
		for id := range tasks {
			ids = append(ids, id)
		}
		if w.service.tasks == nil {
			return agentError("tasks_unavailable", "生成任务暂不可用"), nil
		}
		live, err := w.service.tasks.ListTasksWithError(w.identity, ids)
		if err != nil {
			return agentError("tasks_unavailable", "读取生成任务失败，请重新查询"), nil
		}
		for _, row := range util.AsMapSlice(live["items"]) {
			id := util.Clean(row["id"])
			task, found := tasks[id]
			if !found {
				continue
			}
			task.Status = util.Clean(row["status"])
			task.UpdatedAt = parseTaskTime(row["updated_at"])
			tasks[id] = task
		}
	}
	counts := map[string]int{}
	sources := map[string]map[string]int{}
	items := make([]canvasAgentGenerationTask, 0, len(tasks))
	for _, task := range tasks {
		if task.Status == "loading" || task.Status == "generating" {
			task.Status = TaskStatusRunning
		}
		if !slices.Contains(statuses, task.Status) || filter != "" && task.Status != filter {
			continue
		}
		if sources[task.Source] == nil {
			sources[task.Source] = map[string]int{}
		}
		counts[task.Status]++
		sources[task.Source][task.Status]++
		items = append(items, task)
	}
	slices.SortFunc(items, func(a, b canvasAgentGenerationTask) int {
		return cmp.Or(cmp.Compare(slices.Index(statuses, a.Status), slices.Index(statuses, b.Status)), b.UpdatedAt.Compare(a.UpdatedAt), strings.Compare(a.TaskID, b.TaskID))
	})
	size := max(1, min(20, util.ToInt(args["pageSize"], 10)))
	page := max(1, min(10000, util.ToInt(args["page"], 1)))
	start := min(len(items), (page-1)*size)
	end := min(len(items), start+size)
	return map[string]any{
		"ok": true, "scope": scope, "counts": counts, "sources": sources, "total": len(items),
		"items": items[start:end], "page": page, "hasMore": end < len(items),
		"queriedAt": time.Now().UTC(), "message": fmt.Sprintf("找到 %d 个生成任务", len(items)),
	}, nil
}

func (w *canvasAgentWorker) collectStudioTasks(scope string, tasks map[string]canvasAgentGenerationTask) error {
	ctx, owner, s := w.ctx, canvasAgentOwner(w.identity), w.service.history
	state, err := s.ensureImageConversationRows(ctx, owner)
	if err != nil {
		return err
	}
	var cursor *storage.ImageConversationCursor
	for {
		page, err := s.rows.List(ctx, owner, state.Generation, cursor, imageConversationInternalLimit)
		if err != nil {
			return err
		}
		for _, summary := range page.Records {
			if err := ctx.Err(); err != nil {
				return err
			}
			if strings.HasPrefix(summary.ID, "workflow-") {
				continue
			}
			row, found, err := s.rows.Load(ctx, owner, summary.ID)
			if errors.Is(err, storage.ErrImageConversationGone) {
				continue
			}
			if err != nil {
				return err
			}
			if !found || row.DeletedAtMillis > 0 {
				continue
			}
			// Only decode the fields needed for identifying and locating tasks.
			var conversation struct {
				ID, Title, UpdatedAt string
				Turns                []struct {
					ID, Mode, Source, WorkflowTaskID, CreatedAt, Status string
					Images                                              []struct{ TaskID, TaskStatus, Status, MediaType string }
				}
			}
			if err := json.Unmarshal(row.Data, &conversation); err != nil {
				return err
			}
			if conversation.ID != summary.ID {
				return storage.ErrImageConversationHashCollision
			}
			workflow := false
			for _, turn := range conversation.Turns {
				if turn.Source == "workflow" || strings.TrimSpace(turn.WorkflowTaskID) != "" {
					workflow = true
					break
				}
			}
			if workflow {
				continue
			}
			for _, turn := range conversation.Turns {
				if turn.Mode == "chat" {
					continue
				}
				for _, image := range turn.Images {
					source := "image"
					if turn.Mode == "video" || image.MediaType == "video" {
						source = "video"
					}
					if strings.TrimSpace(image.TaskID) == "" || scope != "all" && scope != source || !w.identity.ModuleEnabled(source) {
						continue
					}
					if _, ok := tasks[image.TaskID]; ok {
						continue
					}
					tasks[image.TaskID] = canvasAgentGenerationTask{
						TaskID: image.TaskID, Source: source, ConversationID: row.ID, TurnID: turn.ID,
						Title:     canvasAgentHistoryPreview(firstNonEmpty(conversation.Title, "创作台对话"), 80),
						Status:    firstNonEmpty(image.TaskStatus, image.Status, turn.Status),
						UpdatedAt: parseTaskTime(firstNonEmpty(turn.CreatedAt, conversation.UpdatedAt)),
					}
				}
			}
		}
		cursor = page.NextCursor
		if cursor == nil {
			return nil
		}
	}
}
