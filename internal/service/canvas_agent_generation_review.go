package service

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"chatgpt2api/internal/util"
)

func canvasAgentReviewNode(node CanvasNode) map[string]any {
	var snapshot map[string]any
	_ = json.Unmarshal([]byte(agentJSON(node)), &snapshot)
	return snapshot
}

// Keep only display parameters, including for automatic runs without a review.
func (w *canvasAgentWorker) recordMediaSubmission(node CanvasNode) {
	message := w.assistant()
	if message == nil {
		return
	}
	fields := []string{"id", "title", "type", "task_id"}
	switch node.Type {
	case "image":
		fields = append(fields, "generation_model", "generation_size", "generation_quality", "generation_resolution", "generation_count")
	case "video":
		fields = append(fields, "generation_video_model", "generation_video_size", "generation_video_seconds", "generation_video_resolution", "generation_video_audio")
	case "audio":
		fields = append(fields, "generation_audio_model", "generation_audio_gemini_voice", "generation_audio_mimo_voice", "generation_audio_mimo_format")
		for _, prefix := range []string{"generation_audio_", "generation_audio_glm_", "generation_audio_grok_"} {
			fields = append(fields, prefix+"voice", prefix+"speed", prefix+"format")
		}
	default:
		return
	}
	source := canvasAgentReviewNode(node)
	params := map[string]any{}
	for _, field := range fields {
		if value, ok := source[field]; ok {
			params[field] = value
		}
	}
	message["mediaSubmissions"] = append(util.AsMapSlice(message["mediaSubmissions"]), params)
}

// Review content stays immutable; results are bound once to the submitted task.
func (w *canvasAgentWorker) recordGenerationReview(id string, nodeIDs []string, generate bool) {
	message := w.assistant()
	if message == nil || id == "" {
		return
	}
	records := util.AsMapSlice(message["generationReviews"])
	for _, record := range records {
		if record["id"] == id {
			return
		}
	}
	items := []map[string]any{}
	for _, nodeID := range nodeIDs {
		node := w.node(nodeID)
		if node == nil || !slices.Contains([]string{"image", "video", "audio", "panorama"}, node.Type) {
			continue
		}
		items = append(items, map[string]any{"node": canvasAgentReviewNode(*node)})
	}
	if len(items) == 0 {
		return
	}
	choice := "defer"
	if generate {
		choice = "generate"
	}
	message["generationReviews"] = append(records, map[string]any{"id": id, "choice": choice, "items": items})
}

func (w *canvasAgentWorker) manualGenerationReviewIDs() []string {
	latest := map[string]map[string]any{}
	for i := len(w.messages) - 1; i >= 0; i-- {
		message := w.messages[i]
		if message["role"] == "user" {
			break
		}
		if message["role"] != "tool" {
			continue
		}
		var result map[string]any
		if json.Unmarshal([]byte(util.Clean(message["content"])), &result) != nil {
			continue
		}
		id := util.Clean(result["nodeId"])
		if id != "" && latest[id] == nil {
			latest[id] = result
		}
	}
	ids := []string{}
	for _, node := range w.doc.Nodes {
		result := latest[node.ID]
		if result["submitted"] == false && result["status"] == "idle" && (node.GenerationStatus == "" || node.GenerationStatus == "idle") {
			ids = append(ids, node.ID)
		}
	}
	return ids
}

func (w *canvasAgentWorker) bindGenerationReviewResult(node CanvasNode) {
	messages := util.AsMapSlice(w.session["messages"])
	for mi := len(messages) - 1; mi >= 0; mi-- {
		records := util.AsMapSlice(messages[mi]["generationReviews"])
		for ri := len(records) - 1; ri >= 0; ri-- {
			record := records[ri]
			if record["choice"] != "generate" {
				continue
			}
			for _, item := range util.AsMapSlice(record["items"]) {
				if agentMap(item["node"])["id"] != node.ID {
					continue
				}
				if len(agentMap(item["result"])) == 0 {
					item["result"] = canvasAgentReviewNode(node)
				}
				return
			}
		}
	}
}

func (w *canvasAgentWorker) syncGenerationReviewResults() {
	for _, message := range util.AsMapSlice(w.session["messages"]) {
		for _, record := range util.AsMapSlice(message["generationReviews"]) {
			for _, item := range util.AsMapSlice(record["items"]) {
				result := agentMap(item["result"])
				node := w.node(util.Clean(result["id"]))
				if node != nil && node.TaskID != "" && result["task_id"] == node.TaskID && result["generation_status"] != "success" && result["generation_status"] != "error" {
					item["result"] = canvasAgentReviewNode(*node)
					outputs := []map[string]any{}
					for _, output := range w.doc.Nodes {
						if output.TaskID == node.TaskID && output.ID != node.ID && output.GenerationStatus == "success" && output.URL != "" {
							outputs = append(outputs, canvasAgentReviewNode(output))
						}
					}
					item["outputs"] = outputs
				}
			}
		}
	}
}

// Snapshot notifications carry actual per-output states; progress percentages cannot identify a finished image.
type canvasAgentTaskObserverKey struct{}

func withCanvasAgentTaskObserver(ctx context.Context, observer func(map[string]any) error) context.Context {
	return context.WithValue(ctx, canvasAgentTaskObserverKey{}, observer)
}

func (w *canvasAgentWorker) updateGenerationReviewSlots(job *canvasAgentGeneration, task map[string]any) (bool, error) {
	if task["id"] != job.node.TaskID || canvasAgentGenerationChanged(job.submitted, w.doc, job.node.ID) {
		return false, nil
	}
	statuses := util.AsStringSlice(task["output_statuses"])
	data := util.AsMapSlice(task["data"])
	slots := make([]map[string]any, 0, len(statuses))
	for index, status := range statuses {
		slot := map[string]any{"index": index, "status": status}
		if status == TaskStatusSuccess && index < len(data) && !isImageTaskPreviewData(data[index]) && hasImageTaskOutputData(data[index]) {
			output := job.node
			output.ID = fmt.Sprintf("%s:output:%d", job.node.TaskID, index)
			output.GenerationStatus = "success"
			canvasAgentApplyMediaData(&output, data[index])
			if output.URL != "" {
				slot["node"] = canvasAgentReviewNode(output)
			}
		}
		if status == TaskStatusSuccess && slot["node"] == nil && slices.Contains([]string{TaskStatusSuccess, TaskStatusError, TaskStatusCancelled}, util.Clean(task["status"])) {
			slot["status"] = TaskStatusError
			slot["error"] = "这张图片未返回可用结果"
		}
		if status == TaskStatusError {
			slot["error"] = "这张图片生成失败"
		}
		if status == TaskStatusCancelled {
			slot["error"] = "这张图片已停止生成"
		}
		if len(statuses) == 1 && slot["error"] != nil && util.Clean(task["error"]) != "" {
			slot["error"] = util.Clean(task["error"])
		}
		slots = append(slots, slot)
	}
	for _, message := range util.AsMapSlice(w.session["messages"]) {
		for _, review := range util.AsMapSlice(message["generationReviews"]) {
			for _, item := range util.AsMapSlice(review["items"]) {
				result := agentMap(item["result"])
				if result["id"] != job.node.ID || result["task_id"] != job.node.TaskID {
					continue
				}
				changed := false
				if len(statuses) > 0 && agentJSON(item["slots"]) != agentJSON(slots) {
					item["slots"], changed = slots, true
				}
				if submittedAt := util.Clean(task["created_at"]); item["submittedAt"] == nil && submittedAt != "" {
					if _, err := time.Parse(time.RFC3339Nano, submittedAt); err == nil {
						item["submittedAt"], changed = submittedAt, true
					}
				}
				if taskError := util.Clean(task["error"]); util.Clean(item["taskError"]) != taskError {
					changed = true
					if taskError == "" {
						delete(item, "taskError")
					} else {
						item["taskError"] = taskError
					}
				}
				return changed, nil
			}
		}
	}
	return false, nil
}

func (w *canvasAgentWorker) generationTaskSnapshot(job *canvasAgentGeneration, task map[string]any) error {
	changed, err := w.updateGenerationReviewSlots(job, task)
	if err != nil || !changed {
		return err
	}
	return w.save()
}

func canvasAgentApplyMediaData(node *CanvasNode, item map[string]any) {
	node.URL = firstAgentString(util.Clean(item["url"]), firstAgentString(util.Clean(item["video_url"]), util.Clean(item["audio_url"])))
	node.StorageKey = firstAgentString(util.Clean(item["storageKey"]), util.Clean(item["storage_key"]))
	node.NaturalWidth = util.ToInt(item["width"], 0)
	node.NaturalHeight = util.ToInt(item["height"], 0)
	node.Bytes = int64(util.ToInt(item["bytes"], util.ToInt(item["size"], 0)))
	node.MimeType = util.Clean(item["mime_type"])
	node.MediaMetadata = nil
	node.MediaProbeError = util.Clean(item["media_probe_error"])
	if raw, ok := item["media_metadata"]; ok {
		var metadata CanvasMediaMetadata
		if json.Unmarshal([]byte(agentJSON(raw)), &metadata) == nil && metadata.Width > 0 && metadata.Height > 0 && metadata.DurationMS > 0 {
			node.MediaMetadata = &metadata
		}
	}
}
