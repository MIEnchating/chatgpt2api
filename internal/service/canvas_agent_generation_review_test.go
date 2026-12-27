package service

import (
	"chatgpt2api/internal/util"
	"testing"
)

func TestCanvasAgentGenerationReviewPreservesApprovedContentAndTaskIdentity(t *testing.T) {
	node := CanvasNode{ID: "poster", Type: "image", Title: "海报", Prompt: "确认的提示词", GenerationModel: "image-a", GenerationStatus: "idle"}
	message := map[string]any{"id": "a", "role": "assistant"}
	w := &canvasAgentWorker{doc: CanvasDocument{Nodes: []CanvasNode{node}}, session: map[string]any{"messages": []map[string]any{message}}, req: CanvasAgentRequest{AssistantID: "a"}}
	w.recordGenerationReview("review", []string{node.ID}, true)
	w.recordGenerationReview("review", []string{node.ID}, true)
	records := util.AsMapSlice(message["generationReviews"])
	if len(records) != 1 {
		t.Fatal(records)
	}
	item := util.AsMapSlice(records[0]["items"])[0]
	node.TaskID = "task-1"
	node.GenerationStatus = "loading"
	w.doc.Nodes[0] = node
	w.bindGenerationReviewResult(node)
	node.Prompt = "后来修改的提示词"
	node.GenerationStatus = "success"
	node.URL = "/first.png"
	w.doc.Nodes[0] = node
	child := node
	child.ID = "second"
	child.URL = "/second.png"
	w.doc.Nodes = append(w.doc.Nodes, child)
	w.syncGenerationReviewResults()
	if agentMap(item["node"])["prompt"] != "确认的提示词" || agentMap(item["result"])["url"] != "/first.png" {
		t.Fatal(item)
	}
	if len(util.AsMapSlice(item["outputs"])) != 1 {
		t.Fatal(item)
	}
	node.TaskID = "task-2"
	node.URL = "/replacement.png"
	w.doc.Nodes[0] = node
	w.bindGenerationReviewResult(node)
	w.syncGenerationReviewResults()
	if agentMap(item["result"])["url"] != "/first.png" {
		t.Fatal("old review adopted a later task", item)
	}
	w.doc.Nodes = nil
	w.syncGenerationReviewResults()
	if agentMap(item["result"])["url"] != "/first.png" {
		t.Fatal("deleting a node removed its historical result")
	}
}

func TestCanvasAgentGenerationReviewDeferralNeverBindsGeneratedResults(t *testing.T) {
	node := CanvasNode{ID: "poster", Type: "image", Prompt: "草稿"}
	message := map[string]any{"id": "a"}
	w := &canvasAgentWorker{doc: CanvasDocument{Nodes: []CanvasNode{node}}, session: map[string]any{"messages": []map[string]any{message}}, req: CanvasAgentRequest{AssistantID: "a"}}
	w.recordGenerationReview("review", []string{node.ID}, false)
	node.TaskID = "other-task"
	w.bindGenerationReviewResult(node)
	record := util.AsMapSlice(message["generationReviews"])[0]
	if record["choice"] != "defer" || util.AsMapSlice(record["items"])[0]["result"] != nil {
		t.Fatal(record)
	}
}

func TestCanvasAgentManualReviewIncludesOnlyCurrentTurnIdleUnsubmittedNodes(t *testing.T) {
	w := &canvasAgentWorker{doc: CanvasDocument{Nodes: []CanvasNode{{ID: "old", Type: "image", GenerationStatus: "idle"}, {ID: "idle", Type: "image", GenerationStatus: "idle"}, {ID: "done", Type: "image", GenerationStatus: "success"}, {ID: "submitted", Type: "video", GenerationStatus: "loading"}}}, messages: []map[string]any{
		{"role": "tool", "content": agentJSON(map[string]any{"nodeId": "old", "status": "idle", "submitted": false})},
		{"role": "user", "content": "当前请求"},
		{"role": "tool", "content": agentJSON(map[string]any{"nodeId": "idle", "status": "idle", "submitted": false})},
		{"role": "tool", "content": agentJSON(map[string]any{"nodeId": "done", "status": "idle", "submitted": false})},
		{"role": "tool", "content": agentJSON(map[string]any{"nodeId": "submitted", "status": "loading", "submitted": true})},
	}}
	ids := w.manualGenerationReviewIDs()
	if len(ids) != 1 || ids[0] != "idle" {
		t.Fatal(ids)
	}
}

func TestCanvasAgentReviewSlotsKeepRealPerOutputStatusAndMetadata(t *testing.T) {
	node := CanvasNode{ID: "batch", Type: "image", Prompt: "images", GenerationCount: 3, TaskID: "task", GenerationStatus: "loading"}
	message := map[string]any{"id": "a"}
	w := &canvasAgentWorker{doc: CanvasDocument{Nodes: []CanvasNode{node}}, session: map[string]any{"messages": []map[string]any{message}}, req: CanvasAgentRequest{AssistantID: "a"}}
	w.recordGenerationReview("review", []string{node.ID}, true)
	w.bindGenerationReviewResult(node)
	job := &canvasAgentGeneration{node: node, submitted: cloneCanvasAgentDocument(w.doc)}
	task := map[string]any{"id": "task", "output_statuses": []string{"success", "running", "queued"}, "data": []map[string]any{{"url": "/one.png", "width": 1024, "height": 768, "bytes": 2048, "mime_type": "image/png"}}}
	changed, err := w.updateGenerationReviewSlots(job, task)
	if !changed || err != nil {
		t.Fatal(changed, err)
	}
	item := util.AsMapSlice(util.AsMapSlice(message["generationReviews"])[0]["items"])[0]
	slots := util.AsMapSlice(item["slots"])
	if len(slots) != 3 || slots[1]["status"] != "running" || slots[2]["status"] != "queued" {
		t.Fatal(slots)
	}
	output := agentMap(slots[0]["node"])
	if output["url"] != "/one.png" || output["natural_width"] != float64(1024) || output["bytes"] != float64(2048) {
		t.Fatal(output)
	}
	changed, err = w.updateGenerationReviewSlots(job, task)
	if changed || err != nil {
		t.Fatal("unchanged snapshot re-persisted", changed, err)
	}
	task["output_statuses"] = []string{"success", "error", "cancelled"}
	changed, err = w.updateGenerationReviewSlots(job, task)
	if !changed || err != nil {
		t.Fatal(changed, err)
	}
	slots = util.AsMapSlice(item["slots"])
	if slots[1]["error"] == nil || slots[2]["status"] != "cancelled" {
		t.Fatal(slots)
	}
	task["id"] = "another-task"
	if changed, _ := w.updateGenerationReviewSlots(job, task); changed {
		t.Fatal("adopted other task")
	}
	task["id"], task["status"] = "task", TaskStatusSuccess
	task["output_statuses"] = []string{"success", "success", "success"}
	if changed, err := w.updateGenerationReviewSlots(job, task); !changed || err != nil {
		t.Fatal(changed, err)
	}
	slots = util.AsMapSlice(item["slots"])
	if slots[0]["status"] != "success" || slots[1]["status"] != "error" || slots[2]["status"] != "error" {
		t.Fatal("missing final media must not appear to still be generating", slots)
	}
}

func TestCanvasAgentReviewTaskMetadataRetainsSubmissionTimeAndScopesErrors(t *testing.T) {
	for _, kind := range []string{"video", "single image", "batch images"} {
		t.Run(kind, func(t *testing.T) {
			node := CanvasNode{ID: "media", Type: "image", TaskID: "task", GenerationStatus: "loading"}
			statuses := []string{"error"}
			if kind == "video" {
				node.Type, statuses = "video", nil
			} else if kind == "batch images" {
				statuses = []string{"error", "error", "error"}
			}
			message := map[string]any{"id": "a"}
			w := &canvasAgentWorker{doc: CanvasDocument{Nodes: []CanvasNode{node}}, session: map[string]any{"messages": []map[string]any{message}}, req: CanvasAgentRequest{AssistantID: "a"}}
			w.recordGenerationReview("review", []string{node.ID}, true)
			w.bindGenerationReviewResult(node)
			job := &canvasAgentGeneration{node: node, submitted: cloneCanvasAgentDocument(w.doc)}
			task := map[string]any{"id": "task", "status": "error", "created_at": "2026-12-02T00:10:20Z", "error": "upstream rate limit", "output_statuses": statuses}
			if changed, err := w.updateGenerationReviewSlots(job, task); !changed || err != nil {
				t.Fatal(changed, err)
			}
			item := util.AsMapSlice(util.AsMapSlice(message["generationReviews"])[0]["items"])[0]
			if item["submittedAt"] != task["created_at"] || item["taskError"] != task["error"] {
				t.Fatal(item)
			}
			if len(statuses) > 0 {
				slots := util.AsMapSlice(item["slots"])
				for _, slot := range slots {
					if (slot["error"] == task["error"]) != (kind == "single image") {
						t.Fatal("batch errors must not be attributed to individual images", slots)
					}
				}
			}
			if changed, err := w.updateGenerationReviewSlots(job, task); changed || err != nil {
				t.Fatal("same task metadata should not be saved twice", changed, err)
			}
			task["created_at"], task["error"] = "2026-12-03T01:00:00Z", ""
			if changed, err := w.updateGenerationReviewSlots(job, task); !changed || err != nil {
				t.Fatal(changed, err)
			}
			if item["submittedAt"] != "2026-12-02T00:10:20Z" || item["taskError"] != nil {
				t.Fatal("submission time changed or a stale error survived recovery", item)
			}
			task["id"], task["error"] = "other-task", "another failure"
			if changed, _ := w.updateGenerationReviewSlots(job, task); changed || item["taskError"] != nil {
				t.Fatal("metadata adopted from another task", item)
			}
		})
	}
}

func TestCanvasAgentAutomaticMediaSubmissionParameters(t *testing.T) {
	w := memoryWorker(t, nil)
	audio := false
	video := CanvasNode{ID: "video", Type: "video", Title: "预告片", TaskID: "first", GenerationVideoModel: "video-a", GenerationVideoAudio: &audio, GenerationVideoSeconds: 10, Prompt: "private", GenerationVideoReferenceURLs: []string{"private"}}
	w.recordMediaSubmission(video)
	audio = true
	video.TaskID, video.GenerationVideoModel = "second", "video-b"
	w.recordMediaSubmission(video)
	records := util.AsMapSlice(w.assistant()["mediaSubmissions"])
	if len(records) != 2 || records[0]["generation_video_audio"] != false || records[0]["generation_video_model"] != "video-a" || records[0]["task_id"] != "first" || records[1]["generation_video_audio"] != true || records[0]["prompt"] != nil || records[0]["generation_video_reference_urls"] != nil {
		t.Fatal(records)
	}
}
