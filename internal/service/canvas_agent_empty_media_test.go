package service

import (
	"context"
	"errors"
	"slices"
	"testing"
)

// A media task without a usable URL must fail the node and release its pending task.
func TestCanvasAgentFinishGenerationRejectsMissingMediaURL(t *testing.T) {
	cases := map[string]map[string]any{
		"no data":                 {"data": []map[string]any{}},
		"item without url":        {"data": []map[string]any{{"width": 1}}},
		"second item without url": {"data": []map[string]any{{"url": "/a.png"}, {"width": 1}}},
	}
	for name, task := range cases {
		t.Run(name, func(t *testing.T) {
			w := parallelAgentWorker(t, func(context.Context, Identity, CanvasNode, map[string]any, func(int) error) (map[string]any, error) {
				return task, nil
			})
			created, err := w.createGroupedCanvasWorkflow([]map[string]any{parallelImageStep("solo"), parallelImageStep("other")}, "empty media")
			if err != nil {
				t.Fatal(err)
			}
			id := agentStrings(created["nodeIds"])[0]
			result, err := w.generateNode(id)
			if err != nil || result["ok"] == true || result["code"] != "empty_media" {
				t.Fatalf("expected empty_media failure, got %v %v", result, err)
			}
			n := w.node(id)
			if n.GenerationStatus != "error" || n.GenerationError == "" || n.URL != "" {
				t.Fatalf("node must be failed without a partial result: %+v", n)
			}
			if slices.Contains(agentStrings(w.state["pendingTaskIds"]), n.TaskID) {
				t.Fatalf("pending task was not released: %v", w.state["pendingTaskIds"])
			}
		})
	}
}

func TestCanvasAgentFailedMediaTaskDoesNotRemainPending(t *testing.T) {
	w := parallelAgentWorker(t, func(context.Context, Identity, CanvasNode, map[string]any, func(int) error) (map[string]any, error) {
		return nil, errors.New("upstream media failed")
	})
	created, err := w.createGroupedCanvasWorkflow([]map[string]any{parallelImageStep("failed"), parallelImageStep("other")}, "media failure")
	if err != nil {
		t.Fatal(err)
	}
	id := agentStrings(created["nodeIds"])[0]
	if _, err = w.generateNode(id); err == nil {
		t.Fatal("media failure was lost")
	}
	node := w.node(id)
	if node.GenerationStatus != "error" || slices.Contains(agentStrings(w.state["pendingTaskIds"]), node.TaskID) {
		t.Fatalf("failed task still blocks completion: node=%+v, pending=%v", node, w.state["pendingTaskIds"])
	}
}

func TestCanvasAgentPartialMediaKeepsUsableOutputWhenAnotherSuccessHasNoURL(t *testing.T) {
	w := parallelAgentWorker(t, func(_ context.Context, _ Identity, node CanvasNode, _ map[string]any, _ func(int) error) (map[string]any, error) {
		return map[string]any{
			"id": node.TaskID, "status": TaskStatusSuccess,
			"output_statuses": []string{TaskStatusSuccess, TaskStatusSuccess},
			"data":            []map[string]any{{"url": "/first.png"}, {}},
		}, nil
	})
	created, err := w.createGroupedCanvasWorkflow([]map[string]any{parallelImageStep("batch"), parallelImageStep("other")}, "batch images")
	if err != nil {
		t.Fatal(err)
	}
	id := agentStrings(created["nodeIds"])[0]
	w.node(id).GenerationCount = 2
	w.recordGenerationReview("review", []string{id}, true)
	result, err := w.generateNode(id)
	if err != nil || result["code"] != "partial_media" {
		t.Fatal(result, err)
	}
	if node := w.node(id); node.GenerationStatus != "error" || node.URL != "/first.png" || slices.Contains(agentStrings(w.state["pendingTaskIds"]), node.TaskID) {
		t.Fatalf("usable output was lost or the task remained pending: %+v", node)
	}
}

func TestCanvasAgentPartialMediaPreservesSuccessfulImagesAndTheirMetadata(t *testing.T) {
	for _, parallel := range []bool{false, true} {
		name := "single"
		if parallel {
			name = "workflow"
		}
		t.Run(name, func(t *testing.T) {
			observed := false
			w := parallelAgentWorker(t, func(ctx context.Context, _ Identity, node CanvasNode, _ map[string]any, _ func(int) error) (map[string]any, error) {
				task := map[string]any{"id": node.TaskID, "status": "running", "output_statuses": []string{"success", "running", "running"}, "data": []map[string]any{{"url": "/first.png", "width": 1280, "height": 720, "bytes": 2048, "mime_type": "image/png"}}}
				observer, _ := ctx.Value(canvasAgentTaskObserverKey{}).(func(map[string]any) error)
				if observer == nil {
					t.Error("missing per-output observer")
				} else if err := observer(task); err != nil {
					return nil, err
				}
				observed = true
				task["status"] = "error"
				task["output_statuses"] = []string{"success", "error", "success"}
				task["data"] = []map[string]any{{"url": "/first.png", "width": 1280, "height": 720, "bytes": 2048, "mime_type": "image/png"}, {}, {"url": "/third.png", "width": 640, "height": 480, "bytes": 4096, "mime_type": "image/webp"}}
				if observer != nil {
					if err := observer(task); err != nil {
						return nil, err
					}
				}
				return task, errors.New("second image failed")
			})
			created, err := w.createGroupedCanvasWorkflow([]map[string]any{parallelImageStep("batch"), parallelImageStep("other")}, "batch images")
			if err != nil {
				t.Fatal(err)
			}
			id := agentStrings(created["nodeIds"])[0]
			w.node(id).GenerationCount = 3
			w.recordGenerationReview("review", []string{id}, true)
			if parallel {
				_, _, err = w.runWorkflowGenerations([]string{id})
			} else {
				var result map[string]any
				result, err = w.generateNode(id)
				if err == nil && result["code"] != "partial_media" {
					t.Fatal(result)
				}
			}
			if err != nil {
				t.Fatal(err)
			}
			if !observed {
				t.Fatal("snapshots not delivered")
			}
			node := w.node(id)
			if node.GenerationStatus != "error" || node.URL != "/first.png" || node.NaturalWidth != 1280 || node.Bytes != 2048 {
				t.Fatalf("successful media lost: %+v", node)
			}
			childFound := false
			for _, child := range w.doc.Nodes {
				if child.ID != id && child.TaskID == node.TaskID {
					childFound = true
					if child.URL != "/third.png" || child.NaturalWidth != 640 || child.Bytes != 4096 {
						t.Fatalf("wrong per-output metadata: %+v", child)
					}
				}
			}
			if !childFound {
				t.Fatal("second successful image was discarded")
			}
			if slices.Contains(agentStrings(w.state["pendingTaskIds"]), node.TaskID) {
				t.Fatal("partial task remains pending")
			}
		})
	}
}
