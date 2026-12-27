package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"chatgpt2api/internal/protocol"
	"chatgpt2api/internal/storage"
	"chatgpt2api/internal/util"
)

func executionFixture(t *testing.T) (*AgentExecutionService, Identity) {
	t.Helper()
	service := NewAgentExecutionService(context.Background(), newTestStorageBackend(t))
	t.Cleanup(service.Close)
	return service, Identity{ID: "execution-owner"}
}
func waitForExecutionRelease(t *testing.T, s *AgentExecutionService, owner Identity, id string) {
	t.Helper()
	changed, unsubscribe := s.WatchProgress(owner, id)
	defer unsubscribe()
	deadline := time.NewTimer(20 * time.Second)
	defer deadline.Stop()
	key := agentExecutionPath(owner, id)
	for {
		s.mu.Lock()
		active := s.active[key] != nil
		s.mu.Unlock()
		if !active {
			return
		}
		select {
		case <-changed:
		case <-deadline.C:
			t.Fatalf("execution %s did not stop", id)
		}
	}
}

func executionWait(t *testing.T, s *AgentExecutionService, owner Identity, id string) AgentExecution {
	t.Helper()
	waitForExecutionRelease(t, s, owner, id)
	run, err := s.Snapshot(owner, id, "")
	if err != nil {
		t.Fatal(err)
	}
	return run
}

func executionTool(name string) map[string]any {
	return map[string]any{"function": map[string]any{"name": name, "description": name, "parameters": map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}}}
}

func TestAgentExecutionsResumeBothDomainsWithoutRepeatingCommittedTools(t *testing.T) {
	for _, domain := range []string{"workflow", "video_contract"} {
		t.Run(domain, func(t *testing.T) {
			s, owner := executionFixture(t)
			var models, writes atomic.Int32
			fail := atomic.Bool{}
			fail.Store(true)
			handler := func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
				return w.Run(ctx, map[string]any{"tools": []map[string]any{executionTool("write"), executionTool("finish")}, "completionTool": "finish", "input": []map[string]any{{"role": "user", "content": "continue existing task"}}}, func(method string, params map[string]any) (any, error) {
					switch method {
					case "context":
						return map[string]any{"instructions": "Use tools."}, nil
					case "prepare":
						return map[string]any{}, nil
					case "model":
						count := models.Add(1)
						if count == 1 {
							return agentTurn(agentCall("write-once", "write", map[string]any{})), nil
						}
						if fail.Load() {
							return nil, protocol.HTTPError{Status: 400, Message: "invalid parameter"}
						}
						return agentTurn(agentCall("finished", "finish", map[string]any{})), nil
					case "tool":
						if params["name"] == "write" {
							writes.Add(1)
							return map[string]any{"result": map[string]any{"ok": true}}, nil
						}
						w.SetResult(map[string]any{"draft": "saved result"})
						return map[string]any{"result": map[string]any{"ok": true, "text": "done"}}, nil
					}
					return map[string]any{"ok": true}, nil
				})
			}
			s.Register(domain, handler)
			input := map[string]any{"prompt": "original"}
			if _, err := s.Start(owner, "existing", domain, input); err != nil {
				t.Fatal(err)
			}
			run := executionWait(t, s, owner, "existing")
			if run.Status != "error" || models.Load() != 2 || writes.Load() != 1 {
				t.Fatalf("failed run=%+v models=%d writes=%d", run, models.Load(), writes.Load())
			}
			if _, err := s.Start(owner, "existing", domain, input); err != nil {
				t.Fatal(err)
			}
			if _, err := s.Start(owner, "existing", domain, map[string]any{"prompt": "different"}); err == nil {
				t.Fatal("ID reuse accepted different input")
			}
			if _, err := s.Snapshot(Identity{ID: "another-owner"}, "existing", domain); !errors.Is(err, ErrAgentExecutionNotFound) {
				t.Fatalf("owner isolation: %v", err)
			}
			s.Close()
			restarted := NewAgentExecutionService(context.Background(), s.store.(storage.Backend))
			t.Cleanup(restarted.Close)
			restarted.Register(domain, handler)
			fail.Store(false)
			if _, err := restarted.Resume(owner, "existing"); err != nil {
				t.Fatal(err)
			}
			run = executionWait(t, restarted, owner, "existing")
			if run.Status != "success" || writes.Load() != 1 || models.Load() != 3 {
				t.Fatalf("recovered run=%+v models=%d writes=%d", run, models.Load(), writes.Load())
			}
		})
	}
}

func TestAgentExecutionDoesNotTreatTextAsBusinessCompletion(t *testing.T) {
	s, owner := executionFixture(t)
	s.Register("workflow", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		return w.Run(ctx, map[string]any{"tools": []map[string]any{}, "input": []map[string]any{{"role": "user", "content": "unfinished"}}}, func(method string, _ map[string]any) (any, error) {
			if method == "context" {
				return map[string]any{"instructions": "work"}, nil
			}
			if method == "model" {
				return map[string]any{"text_response": "done"}, nil
			}
			return map[string]any{"ok": true}, nil
		})
	})
	if _, err := s.Start(owner, "unfinished", "workflow", map[string]any{}); err != nil {
		t.Fatal(err)
	}
	run := executionWait(t, s, owner, "unfinished")
	if run.Status == "success" || run.Result != nil {
		t.Fatalf("false completion: %+v", run)
	}
}

func TestAgentExecutionInFlightRestartKeepsCompletedTool(t *testing.T) {
	s, owner := executionFixture(t)
	entered := make(chan struct{})
	var models, writes atomic.Int32
	handler := func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		return w.Run(ctx, map[string]any{"completionTool": "finish", "tools": []map[string]any{executionTool("write"), executionTool("finish")}, "inputProtocol": []map[string]any{{"role": "user", "content": "original task"}}}, func(method string, params map[string]any) (any, error) {
			switch method {
			case "context":
				return map[string]any{"instructions": "use tools"}, nil
			case "model":
				switch models.Add(1) {
				case 1:
					return agentTurn(agentCall("saved-write", "write", map[string]any{})), nil
				case 2:
					close(entered)
					<-ctx.Done()
					return nil, ctx.Err()
				default:
					return agentTurn(agentCall("done", "finish", map[string]any{})), nil
				}
			case "tool":
				if params["name"] == "write" {
					writes.Add(1)
				} else {
					w.SetResult(map[string]any{"ok": true})
				}
				return map[string]any{"result": map[string]any{"ok": true, "text": "done"}}, nil
			}
			return map[string]any{}, nil
		})
	}
	s.Register("workflow", handler)
	if _, err := s.Start(owner, "restart", "workflow", map[string]any{}); err != nil {
		t.Fatal(err)
	}
	select {
	case <-entered:
	case <-time.After(10 * time.Second):
		t.Fatal("model did not start")
	}
	s.Close()
	restarted := NewAgentExecutionService(context.Background(), s.store.(storage.Backend))
	t.Cleanup(restarted.Close)
	restarted.Register("workflow", handler)
	run, err := restarted.Snapshot(owner, "restart", "")
	if err != nil || run.Status != "interrupted" {
		t.Fatalf("restart snapshot=%+v %v", run, err)
	}
	if _, err = restarted.Resume(owner, "restart"); err != nil {
		t.Fatal(err)
	}
	run = executionWait(t, restarted, owner, "restart")
	if run.Status != "success" || writes.Load() != 1 {
		t.Fatalf("replayed tool: %+v writes=%d", run, writes.Load())
	}
	record, err := restarted.load(owner, "restart")
	if err != nil {
		t.Fatal(err)
	}
	users := 0
	for _, item := range record.SDK.Items {
		if item["role"] == "user" {
			users++
		}
	}
	if users != 1 {
		t.Fatalf("resume duplicated the original user input: %d", users)
	}
}

type executionLostAcknowledgementBackend struct {
	storage.Backend
	storage.VersionedDocumentBackend
	fail atomic.Bool
}

func (b *executionLostAcknowledgementBackend) WriteVersionedJSON(ctx context.Context, name, version string, data json.RawMessage) (string, error) {
	next, err := b.VersionedDocumentBackend.WriteVersionedJSON(ctx, name, version, data)
	if err == nil && b.fail.Load() {
		return "", errors.New("storage acknowledgement lost")
	}
	return next, err
}
func (b *executionLostAcknowledgementBackend) WriteVersionedJSONWithParts(ctx context.Context, name, version string, data json.RawMessage, parts map[string]json.RawMessage) (string, error) {
	next, err := b.VersionedDocumentBackend.WriteVersionedJSONWithParts(ctx, name, version, data, parts)
	if err == nil && b.fail.Load() {
		return "", errors.New("storage acknowledgement lost")
	}
	return next, err
}

func TestAgentExecutionLostToolAcknowledgementReusesCommittedResult(t *testing.T) {
	base := newTestStorageBackend(t)
	backend := &executionLostAcknowledgementBackend{Backend: base, VersionedDocumentBackend: base}
	s := NewAgentExecutionService(context.Background(), backend)
	t.Cleanup(s.Close)
	owner := Identity{ID: "ack-owner"}
	large := strings.Repeat("document", 10000)
	var writes, models atomic.Int32
	handler := func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		if writes.Load() > 0 {
			var saved string
			if err := w.Restore(&saved); err != nil || saved != large {
				return errors.New("lost committed task data")
			}
			if err := w.SetData("small"); err != nil {
				return err
			}
		}
		return w.Run(ctx, map[string]any{"completionTool": "finish", "tools": []map[string]any{executionTool("write"), executionTool("finish")}, "input": []map[string]any{{"role": "user", "content": "write exactly once"}}}, func(method string, params map[string]any) (any, error) {
			switch method {
			case "context":
				return map[string]any{"instructions": "use tools"}, nil
			case "model":
				if models.Add(1) == 1 {
					return agentTurn(agentCall("paid-task", "write", map[string]any{})), nil
				}
				return agentTurn(agentCall("finish", "finish", map[string]any{})), nil
			case "tool":
				if params["name"] == "write" {
					writes.Add(1)
					if err := w.SetData(large); err != nil {
						return nil, err
					}
					backend.fail.Store(true)
				} else {
					w.SetResult(map[string]any{"taskId": "same-paid-task"})
				}
				return map[string]any{"result": map[string]any{"ok": true, "taskId": "same-paid-task", "text": "done"}}, nil
			}
			return map[string]any{}, nil
		})
	}
	s.Register("workflow", handler)
	if _, err := s.Start(owner, "lost-ack", "workflow", map[string]any{}); err != nil {
		t.Fatal(err)
	}
	waitForExecutionRelease(t, s, owner, "lost-ack")
	s.Close()
	backend.fail.Store(false)
	s = NewAgentExecutionService(t.Context(), backend)
	defer s.Close()
	s.Register("workflow", handler)
	if _, err := s.Resume(owner, "lost-ack"); err != nil {
		t.Fatal(err)
	}
	run := executionWait(t, s, owner, "lost-ack")
	if v, err := s.store.JSONDocumentVersion(t.Context(), agentExecutionPath(owner, "lost-ack")+"/data"); err != nil || v != "" {
		t.Fatal("unreferenced body retained", v, err)
	}
	if run.Status != "success" || writes.Load() != 1 {
		t.Fatalf("write replayed after lost acknowledgement: %+v writes=%d", run, writes.Load())
	}
}

func TestAgentExecutionHistorySurvivesDatabaseReopen(t *testing.T) {
	cases := []struct{ name, url string }{
		{"sqlite", "sqlite:///" + filepath.ToSlash(filepath.Join(t.TempDir(), "agent.db"))},
		{"postgres", os.Getenv("TEST_POSTGRES_DATABASE_URL")},
		{"mysql", os.Getenv("TEST_MYSQL_DATABASE_URL")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.url == "" {
				t.Skip("isolated database URL is not configured")
			}
			backend, err := storage.NewDatabaseBackend(tc.url)
			if err != nil {
				t.Fatal(err)
			}
			owner := Identity{ID: "reopen-" + tc.name + "-" + util.NewUUID()}
			s := NewAgentExecutionService(context.Background(), backend)
			t.Run("remote", func(t *testing.T) {
				other, err := storage.NewDatabaseBackend(tc.url)
				if err != nil {
					t.Fatal(err)
				}
				defer other.Close()
				observer := NewAgentExecutionService(t.Context(), other)
				defer observer.Close()
				release := make(chan struct{})
				renewed := make(chan error, 1)
				key := agentExecutionPath(owner, "remote")
				s.Register("workflow", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
					renewed <- w.renewLease(ctx, key)
					select {
					case <-ctx.Done():
						return ctx.Err()
					case <-release:
					}
					w.SetResult(map[string]any{"draft": "committed"})
					return w.Finish(false)
				})
				if _, err = s.Start(owner, "remote", "workflow", nil); err != nil {
					t.Fatal(err)
				}
				if err = <-renewed; err != nil {
					t.Fatal(err)
				}
				before, err := other.JSONDocumentVersion(t.Context(), key)
				if err != nil {
					t.Fatal(err)
				}
				probe := &executionProbeStore{VersionedDocumentBackend: observer.store}
				observer.store = probe
				var watchers []<-chan struct{}
				var stops []func()
				for range 12 {
					changed, stop := observer.WatchProgress(owner, "remote")
					watchers = append(watchers, changed)
					stops = append(stops, stop)
					if run, err := observer.Snapshot(owner, "remote", "workflow"); err != nil || run.Status != "running" {
						t.Fatal(run, err)
					}
				}
				if probe.reads.Load() != 1 {
					t.Fatal("reloaded live run", probe.reads.Load())
				}
				if run, err := observer.Resume(owner, "remote"); err != nil || run.Status != "running" {
					t.Fatal(run, err)
				}
				if after, err := other.JSONDocumentVersion(t.Context(), key); err != nil || after != before {
					t.Fatal("observer wrote checkpoint", err)
				}
				probe.reads.Store(0)
				close(release)
				deadline := time.After(5 * time.Second)
				for i, changed := range watchers {
					select {
					case <-changed:
					case <-deadline:
						t.Fatal("remote observer missed completion")
					}
					run, err := observer.Snapshot(owner, "remote", "workflow")
					if err != nil || run.Status != "success" || util.StringMap(run.Result)["draft"] != "committed" {
						t.Fatal(run, err)
					}
					run.Result.(map[string]any)["draft"] = "mutated"
					stops[i]()
				}
				if probe.reads.Load() != 1 {
					t.Fatal("duplicate final snapshots", probe.reads.Load())
				}
				observer.mu.Lock()
				retained := len(observer.remote)
				observer.mu.Unlock()
				if retained != 0 {
					t.Fatal("retained unsubscribed projection")
				}
			})
			large := strings.Repeat("持久化", 10000)
			prompt := "文档\n<document>" + large + "</document>\n候选页面"
			var models atomic.Int32
			handler := func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
				var input, body string
				if err := w.Input(&input); err != nil || input != large {
					return errors.New("missing input")
				}
				if models.Load() == 0 {
					if err := w.SetData(large); err != nil {
						return err
					}
				} else if err := w.Restore(&body); err != nil || body != large {
					return errors.New("missing body")
				}
				if doc, err := w.BindDocument("", input); err != nil || doc != large {
					return errors.New("missing durable document")
				}
				return w.Run(ctx, map[string]any{"completionTool": "finish", "tools": []map[string]any{executionTool("finish")}, "input": []map[string]any{{"role": "user", "content": prompt}}}, func(method string, params map[string]any) (any, error) {
					if method == "context" {
						return map[string]any{"instructions": "use finish"}, nil
					}
					if method == "model" {
						if messages := util.AsMapSlice(params["messages"]); len(messages) != 2 || messages[1]["content"] != prompt {
							return nil, errors.New("missing or duplicated document in model input")
						}
						if models.Add(1) == 1 {
							return nil, protocol.HTTPError{Status: 400, Message: "reject once"}
						}
						return agentTurn(agentCall("finish", "finish", map[string]any{})), nil
					}
					if method == "tool" {
						w.SetResult(map[string]any{"draft": "preserved"})
						return map[string]any{"result": map[string]any{"ok": true, "text": "done"}}, nil
					}
					return map[string]any{}, nil
				})
			}
			s.Register("video_contract", handler)
			if _, err = s.Start(owner, "reopen", "video_contract", large); err != nil {
				t.Fatal(err)
			}
			first := executionWait(t, s, owner, "reopen")
			if first.Status != "error" {
				t.Fatalf("first run=%+v", first)
			}
			record, err := s.load(owner, "reopen")
			if err != nil || record.DocumentRef == "" || strings.Contains(agentJSON(record), large) || len(record.SDK.Items) != 1 {
				t.Fatal("checkpoint did not reference shared document", err)
			}
			s.Close()
			if err = backend.Close(); err != nil {
				t.Fatal(err)
			}
			backend, err = storage.NewDatabaseBackend(tc.url)
			if err != nil {
				t.Fatal(err)
			}
			defer backend.Close()
			restarted := NewAgentExecutionService(context.Background(), backend)
			defer restarted.Close()
			restarted.Register("video_contract", handler)
			if _, err = restarted.Resume(owner, "reopen"); err != nil {
				t.Fatal(err)
			}
			last := executionWait(t, restarted, owner, "reopen")
			if last.Status != "success" || models.Load() != 2 {
				t.Fatalf("lost recovered state: %+v models=%d", last, models.Load())
			}
		})
	}
}

func TestAgentExecutionContextOverflowRetainsOriginalRequest(t *testing.T) {
	s, owner := executionFixture(t)
	original := strings.Repeat("资产", 30000)
	var models atomic.Int32
	s.Register("workflow", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		var input map[string]string
		if err := w.Input(&input); err != nil {
			return err
		}
		return w.Run(ctx, map[string]any{"contextWindowTokens": 64000, "tools": []map[string]any{}, "input": []map[string]any{{"role": "user", "content": input["prompt"]}}}, func(method string, _ map[string]any) (any, error) {
			if method == "context" {
				return map[string]any{"instructions": "preserve required input"}, nil
			}
			if method == "model" {
				models.Add(1)
				return map[string]any{}, nil
			}
			return map[string]any{}, nil
		})
	})
	if _, err := s.Start(owner, "overflow", "workflow", map[string]string{"prompt": original}); err != nil {
		t.Fatal(err)
	}
	run := executionWait(t, s, owner, "overflow")
	if run.Status != "error" || models.Load() != 0 || !strings.Contains(run.Error, "上下文预算") {
		t.Fatalf("unsafe context handling: %+v model calls=%d", run, models.Load())
	}
	saved, err := s.load(owner, "overflow")
	if err != nil {
		t.Fatal(err)
	}
	var input map[string]string
	worker := AgentExecutionWorker{service: s, identity: owner, record: saved}
	if err = worker.Input(&input); err != nil || input["prompt"] != original {
		t.Fatalf("overflow discarded original input: %v", err)
	}
}

func TestAgentExecutionTurnBudgetResumesWithoutDuplicatingInput(t *testing.T) {
	s, owner := executionFixture(t)
	var models, reads atomic.Int32
	s.Register("workflow", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		return w.Run(ctx, map[string]any{"completionTool": "finish", "maxTurns": 2, "tools": []map[string]any{executionTool("read"), executionTool("finish")}, "inputProtocol": []map[string]any{{"role": "user", "content": "keep the original task"}}}, func(method string, params map[string]any) (any, error) {
			if method == "context" {
				return map[string]any{"instructions": "use tools"}, nil
			}
			if method == "model" {
				step := models.Add(1)
				if step <= 2 {
					return agentTurn(agentCall(fmt.Sprintf("read-%d", step), "read", map[string]any{})), nil
				}
				return agentTurn(agentCall("finish", "finish", map[string]any{})), nil
			}
			if method == "tool" {
				if params["name"] == "read" {
					reads.Add(1)
				} else {
					w.SetResult(map[string]any{"draft": "complete"})
				}
				return map[string]any{"result": map[string]any{"ok": true, "text": "done"}}, nil
			}
			return map[string]any{}, nil
		})
	})
	if _, err := s.Start(owner, "budget", "workflow", map[string]any{}); err != nil {
		t.Fatal(err)
	}
	first := executionWait(t, s, owner, "budget")
	if first.Status != "waiting" || models.Load() != 2 || reads.Load() != 2 {
		t.Fatalf("budget lost progress: %+v models=%d reads=%d", first, models.Load(), reads.Load())
	}
	if _, err := s.Resume(owner, "budget"); err != nil {
		t.Fatal(err)
	}
	last := executionWait(t, s, owner, "budget")
	if last.Status != "success" || models.Load() != 3 || reads.Load() != 2 {
		t.Fatalf("resume repeated work: %+v models=%d reads=%d", last, models.Load(), reads.Load())
	}
	saved, err := s.load(owner, "budget")
	if err != nil {
		t.Fatal(err)
	}
	users := 0
	for _, item := range saved.SDK.Items {
		if item["role"] == "user" {
			users++
		}
	}
	if users != 1 {
		t.Fatalf("original request duplicated: %d", users)
	}
}

func TestAgentExecutionRetryProgress(t *testing.T) {
	s, owner := executionFixture(t)
	var calls int
	s.Register("workflow", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		return w.Run(ctx, map[string]any{"tools": []map[string]any{executionTool("finish")}, "completionTool": "finish", "input": []map[string]any{{"role": "user", "content": "Finish once"}}}, func(method string, _ map[string]any) (any, error) {
			switch method {
			case "model":
				calls++
				if calls <= 5 {
					return nil, protocol.HTTPError{Status: 503, Message: "temporarily unavailable", RetryDelay: time.Millisecond}
				}
				return agentTurn(agentCall("finish", "finish", map[string]any{})), nil
			case "tool":
				w.SetResult(map[string]any{"text": "done"})
				return map[string]any{"result": map[string]any{"ok": true, "text": "done"}}, nil
			}
			return map[string]any{}, nil
		})
	})
	if _, err := s.Start(owner, "retry-progress", "workflow", map[string]any{}); err != nil {
		t.Fatal(err)
	}
	run := executionWait(t, s, owner, "retry-progress")
	if run.Status != "success" {
		t.Fatalf("retry run = %+v", run)
	}
	retries := 0
	for _, event := range run.Events {
		if event["stage"] != "retrying" {
			continue
		}
		retries++
		if got := util.Clean(event["message"]); !strings.Contains(got, fmt.Sprintf("（%d/5）", retries)) {
			t.Fatalf("retry event = %q", got)
		}
		if util.Clean(event["retryAt"]) == "" || util.ToInt(event["retryDelayMs"], 0) != 1 || util.ToInt(event["retryWaitMs"], 0) != retries {
			t.Fatalf("retry timing not persisted: %v", event)
		}
	}
	if retries != 5 || calls != 6 {
		t.Fatalf("retries=%d model calls=%d", retries, calls)
	}
}

func TestAgentExecutionsDeferLongModelRetriesAndResumeSavedProgress(t *testing.T) {
	for _, domain := range []string{"workflow", "video_contract", "studio"} {
		t.Run(domain, func(t *testing.T) {
			s, owner := executionFixture(t)
			var models, writes atomic.Int32
			s.Register(domain, func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
				config := map[string]any{
					"tools": []map[string]any{executionTool("write"), executionTool("finish")}, "completionTool": "finish",
					"input": []map[string]any{{"role": "user", "content": "Preserve original work."}},
				}
				return w.Run(ctx, config, func(method string, params map[string]any) (any, error) {
					switch method {
					case "context":
						return map[string]any{"instructions": "Use tools."}, nil
					case "model":
						switch models.Add(1) {
						case 1:
							return agentTurn(agentCall("write-once", "write", map[string]any{})), nil
						case 2:
							return nil, protocol.HTTPError{Status: 429, Message: "rate limited", RetryDelay: time.Minute}
						default:
							history := agentJSON(params["messages"])
							if !strings.Contains(history, `"tool_call_id":"write-once"`) || strings.Count(history, "Preserve original work.") != 1 {
								t.Errorf("resume did not preserve original work: %s", history)
							}
							return agentTurn(agentCall("finish-once", "finish", map[string]any{})), nil
						}
					case "tool":
						if params["name"] == "write" {
							writes.Add(1)
						} else {
							w.SetResult(map[string]any{"draft": "ready"})
						}
						return map[string]any{"result": map[string]any{"ok": true}}, nil
					}
					return map[string]any{}, nil
				})
			})
			if _, err := s.Start(owner, "deferred", domain, map[string]any{}); err != nil {
				t.Fatal(err)
			}
			waiting := executionWait(t, s, owner, "deferred")
			if waiting.Status != "waiting" || !strings.Contains(waiting.Error, "自动重试预算") || models.Load() != 2 {
				t.Fatalf("unexpected deferred run: %+v, model requests=%d", waiting, models.Load())
			}
			record, err := s.load(owner, "deferred")
			if err != nil {
				t.Fatal(err)
			}
			if record.SDK.State == "" || record.Receipts["write-once"]["done"] != true {
				t.Fatal("deferred task lost the checkpoint or the committed write")
			}
			if _, err := s.Resume(owner, "deferred"); err == nil || !strings.Contains(err.Error(), "后继续") {
				t.Fatalf("resume before the deadline returned %v", err)
			}
			if models.Load() != 2 || writes.Load() != 1 {
				t.Fatal("resume before the deadline dispatched work")
			}
			var retryEvent map[string]any
			for _, event := range waiting.Events {
				if event["stage"] == "retry_deferred" {
					retryEvent = event
				}
			}
			if retryEvent["failureCode"] != "RATE_LIMIT" || util.ToInt(retryEvent["retryDelayMs"], 0) != 60000 {
				t.Fatalf("deferred retry was not recorded: %v", retryEvent)
			}
			retryAt, err := time.Parse(time.RFC3339Nano, util.Clean(retryEvent["retryAt"]))
			if err != nil || !retryAt.After(time.Now()) || util.Clean(retryEvent["retryAt"]) != waiting.ModelRetryAt {
				t.Fatalf("expected a future retry time: %v, %v", retryAt, err)
			}
			// Simulate time passing without waiting a minute in the test.
			record.ModelRetryAt = time.Now().Add(-time.Second).UTC().Format(time.RFC3339Nano)
			if err = s.save(agentExecutionPath(owner, "deferred"), record, "deferred"); err != nil {
				t.Fatal(err)
			}
			if _, err = s.Resume(owner, "deferred"); err != nil {
				t.Fatal(err)
			}
			done := executionWait(t, s, owner, "deferred")
			if done.Status != "success" || done.ModelRetryAt != "" || models.Load() != 3 || writes.Load() != 1 {
				t.Fatalf("resume failed: %+v, model requests=%d, writes=%d", done, models.Load(), writes.Load())
			}
		})
	}
}

type executionProbeStore struct {
	storage.VersionedDocumentBackend
	loseCommit       bool
	blockResume      atomic.Bool
	blocked          string
	entered, release chan struct{}
	reads            atomic.Int32
	writes           atomic.Int32
	partWrites       atomic.Int32
	bytes            atomic.Int64
	barrier          chan struct{}
	proceed          chan struct{}
}

func (b *executionProbeStore) CreateIndexedJSON(ctx context.Context, key string, data json.RawMessage, index string, pointer any) (string, error) {
	if b.barrier != nil {
		b.barrier <- struct{}{}
		select {
		case <-b.proceed:
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
	version, err := b.VersionedDocumentBackend.CreateIndexedJSON(ctx, key, data, index, pointer)
	if err == nil && b.loseCommit {
		return "", errors.New("commit acknowledgement lost")
	}
	return version, err
}

func (b *executionProbeStore) WriteVersionedJSON(ctx context.Context, name, version string, data json.RawMessage) (string, error) {
	if b.blockResume.CompareAndSwap(true, false) {
		close(b.entered)
		select {
		case <-b.release:
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
	b.writes.Add(1)
	b.bytes.Add(int64(len(data)))
	return b.VersionedDocumentBackend.WriteVersionedJSON(ctx, name, version, data)
}

func (b *executionProbeStore) WriteVersionedJSONWithParts(ctx context.Context, key, version string, data json.RawMessage, parts map[string]json.RawMessage) (string, error) {
	b.writes.Add(1)
	b.bytes.Add(int64(len(data)))
	for _, body := range parts {
		b.partWrites.Add(1)
		b.bytes.Add(int64(len(body)))
	}
	return b.VersionedDocumentBackend.WriteVersionedJSONWithParts(ctx, key, version, data, parts)
}

func TestAgentExecutionConcurrentCreation(t *testing.T) {
	for _, input := range []string{"same", "different"} {
		t.Run(input, func(t *testing.T) {
			first, owner := executionFixture(t)
			second := NewAgentExecutionService(t.Context(), first.store.(storage.Backend))
			defer second.Close()
			probe := &executionProbeStore{VersionedDocumentBackend: first.store, barrier: make(chan struct{}, 2), proceed: make(chan struct{})}
			var dispatched atomic.Int32
			results := make(chan error, 2)
			for i, svc := range []*AgentExecutionService{first, second} {
				svc.store = probe
				svc.Register("workflow", func(_ context.Context, _ Identity, w *AgentExecutionWorker) error {
					dispatched.Add(1)
					w.SetResult("done")
					return w.Finish(false)
				})
				go func() {
					_, err := svc.Start(owner, "duplicate", "workflow", []string{"same", input}[i])
					results <- err
				}()
			}
			for range 2 {
				select {
				case <-probe.barrier:
				case <-time.After(5 * time.Second):
					close(probe.proceed)
					t.Fatal("missing concurrent submission")
				}
			}
			close(probe.proceed)
			rejected := 0
			for range 2 {
				if err := <-results; err != nil {
					if !strings.Contains(err.Error(), "不同输入") {
						t.Fatal(err)
					}
					rejected++
				}
			}
			waitForExecutionRelease(t, first, owner, "duplicate")
			waitForExecutionRelease(t, second, owner, "duplicate")
			if (input == "different" && rejected != 1) || (input == "same" && rejected != 0) || dispatched.Load() != 1 {
				t.Fatal(rejected, dispatched.Load())
			}
		})
	}
}

func (b *executionProbeStore) ReadVersionedJSON(ctx context.Context, key string, target any) (string, error) {
	b.reads.Add(1)
	if key == b.blocked {
		close(b.entered)
		select {
		case <-b.release:
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
	return b.VersionedDocumentBackend.ReadVersionedJSON(ctx, key, target)
}

func TestAgentExecutionUnacknowledgedStartRequiresResume(t *testing.T) {
	s, owner := executionFixture(t)
	probe := &executionProbeStore{VersionedDocumentBackend: s.store, loseCommit: true}
	s.store = probe
	var calls atomic.Int32
	handler := func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		calls.Add(1)
		w.SetResult("done")
		return w.Finish(false)
	}
	s.Register("workflow", handler)
	if _, err := s.Start(owner, "old", "workflow", "input"); err == nil {
		t.Fatal("expected lost acknowledgement")
	}
	s.Close()
	if s.scheduler.active != 0 || len(s.scheduler.queue) != 0 {
		t.Fatal("failed creation leaked admission")
	}
	restarted := NewAgentExecutionService(t.Context(), probe.VersionedDocumentBackend.(storage.Backend))
	defer restarted.Close()
	probe.loseCommit = false
	restarted.store = probe
	restarted.Register("workflow", handler)
	run, err := restarted.Start(owner, "old", "workflow", "input")
	if err != nil || run.Status != "interrupted" || calls.Load() != 0 {
		t.Fatal(run, err, calls.Load())
	}
	if _, err = restarted.Start(owner, "old", "workflow", "other"); err == nil {
		t.Fatal("accepted mismatched input")
	}
	before := probe.writes.Load()
	if _, err = restarted.Start(owner, "new", "workflow", "input"); err != nil {
		t.Fatal(err)
	}
	waitForExecutionRelease(t, restarted, owner, "new")
	if writes := probe.writes.Load() - before; writes != 1 {
		t.Fatalf("expected one finish write, got %d", writes)
	}
	if _, err = restarted.Start(owner, "old", "workflow", "input"); err != nil {
		t.Fatal(err)
	}
	if latest, err := restarted.Snapshot(owner, "", "workflow"); err != nil || latest.ID != "new" {
		t.Fatal(latest, err)
	}
	if _, err = restarted.Resume(owner, "old"); err != nil {
		t.Fatal(err)
	}
	if run := executionWait(t, restarted, owner, "old"); run.Status != "success" || calls.Load() != 2 {
		t.Fatal(run, calls.Load())
	}
}

func TestAgentExecutionSameIDAndIsolatedObservers(t *testing.T) {
	s, owner := executionFixture(t)
	probe := &executionProbeStore{VersionedDocumentBackend: s.store, blocked: agentExecutionPath(Identity{ID: "slow"}, "blocked"), entered: make(chan struct{}), release: make(chan struct{})}
	s.store = probe
	finished := make(chan struct{})
	go func() { defer close(finished); _, _ = s.Snapshot(Identity{ID: "slow"}, "blocked", "") }()
	<-probe.entered
	defer func() { close(probe.release); <-finished }()
	var calls atomic.Int32
	ready := make(chan struct{}, 10)
	s.Register("workflow", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		calls.Add(1)
		if err := w.Event(map[string]any{"stage": "ready"}); err != nil {
			return err
		}
		ready <- struct{}{}
		<-ctx.Done()
		return ctx.Err()
	})
	results := make(chan error, 10)
	for range cap(results) {
		go func() { _, err := s.Start(owner, "run", "workflow", "same"); results <- err }()
	}
	timeout := time.After(3 * time.Second)
	for range cap(results) {
		select {
		case err := <-results:
			if err != nil {
				t.Fatal(err)
			}
		case <-timeout:
			t.Fatal("unrelated run blocked")
		}
	}
	select {
	case <-ready:
	case <-timeout:
		t.Fatal("worker did not start")
	}
	before := probe.reads.Load()
	for range 3 {
		run, err := s.Snapshot(owner, "run", "workflow")
		if err != nil || len(run.Events) != 1 || run.Events[0]["stage"] != "ready" {
			t.Fatal(run, err)
		}
		run.Events[0]["stage"] = "modified"
	}
	if _, err := s.Snapshot(owner, "run", "studio"); !errors.Is(err, ErrAgentExecutionNotFound) {
		t.Fatal(err)
	}
	if calls.Load() != 1 || probe.reads.Load() != before {
		t.Fatal("duplicate execution or private read", calls.Load(), probe.reads.Load()-before)
	}
	if err := s.Stop(owner, "run"); err != nil {
		t.Fatal(err)
	}
	if run := executionWait(t, s, owner, "run"); run.Status != "cancelled" {
		t.Fatal(run)
	}
}

func TestAgentExecutionUnexpectedExitReleasesWorker(t *testing.T) {
	s, owner := executionFixture(t)
	s.Register("workflow", func(_ context.Context, _ Identity, w *AgentExecutionWorker) error {
		if w.ID() == "panic" {
			panic("private detail")
		}
		return nil
	})
	for id, status := range map[string]string{"panic": "error", "unverified": "waiting"} {
		if _, err := s.Start(owner, id, "workflow", nil); err != nil {
			t.Fatal(err)
		}
		run := executionWait(t, s, owner, id)
		if run.Status != status || run.Error == "" || strings.Contains(run.Error, "private detail") {
			t.Fatal(run)
		}
	}
}

func TestAgentExecutionAdmissionPrecedesPublication(t *testing.T) {
	t.Setenv("AGENT_MAX_CONCURRENT", "1")
	t.Setenv("AGENT_QUEUE_SIZE", "0")
	s, owner := executionFixture(t)
	s.Register("workflow", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error { <-ctx.Done(); return ctx.Err() })
	for range 2 {
		if run, err := s.Start(owner, "busy", "workflow", nil); err != nil || run.Status != "running" {
			t.Fatal(run, err)
		}
	}
	for i := range 12 {
		id := fmt.Sprintf("rejected-%d", i)
		if _, err := s.Start(owner, id, "workflow", strings.Repeat("a", 64<<10)); !errors.Is(err, ErrAgentQueueFull) {
			t.Fatal(err)
		}
		if _, err := s.Snapshot(owner, id, ""); !errors.Is(err, ErrAgentExecutionNotFound) {
			t.Fatal(err)
		}
	}
	if run, err := s.Snapshot(owner, "", "workflow"); err != nil || run.ID != "busy" {
		t.Fatal(run, err)
	}
	s.scheduler.mu.Lock()
	s.scheduler.capacity = 1
	s.scheduler.mu.Unlock()
	queued, err := s.Start(owner, "queued", "workflow", nil)
	if err != nil || len(queued.Events) != 1 || queued.Events[0]["stage"] != "queued" {
		t.Fatal(queued, err)
	}
	for _, id := range []string{"queued", "busy"} {
		if err := s.Stop(owner, id); err != nil {
			t.Fatal(err)
		}
		if run := executionWait(t, s, owner, id); run.Status != "cancelled" {
			t.Fatal(run)
		}
	}
	s.scheduler.mu.Lock()
	defer s.scheduler.mu.Unlock()
	if s.scheduler.active != 0 || len(s.scheduler.queue) != 0 {
		t.Fatal("leaked admission")
	}
}

func TestAgentExecutionCoalescesOnlyTransientProgress(t *testing.T) {
	for _, stage := range []string{"reading", "receiving"} {
		t.Run(stage, func(t *testing.T) {
			s, owner := executionFixture(t)
			probe := &executionProbeStore{VersionedDocumentBackend: s.store}
			s.store = probe
			s.Register("video_contract", func(_ context.Context, _ Identity, w *AgentExecutionWorker) error {
				if err := w.SetData(strings.Repeat("d", 512<<10)); err != nil {
					return err
				}
				for i := 1; i <= 20; i++ {
					event := map[string]any{"stage": stage, "message": fmt.Sprint(i)}
					if stage == "receiving" {
						event["received_characters"] = i
					}
					if err := w.Event(event); err != nil {
						return err
					}
				}
				if err := w.Event(map[string]any{"stage": stage, "message": "completed", "taskId": "saved"}); err != nil {
					return err
				}
				w.SetResult("done")
				return w.Finish(false)
			})
			if _, err := s.Start(owner, "samples", "video_contract", nil); err != nil {
				t.Fatal(err)
			}
			run := executionWait(t, s, owner, "samples")
			if run.Status != "success" || len(run.Events) != 3 || run.Events[0]["message"] != "1" || run.Events[1]["message"] != "20" || run.Events[2]["taskId"] != "saved" || probe.writes.Load() != 3 {
				t.Fatal(run, probe.writes.Load())
			}
			if probe.partWrites.Load() != 1 || probe.bytes.Load() >= 550<<10 {
				t.Fatal("large state rewritten", probe.partWrites.Load(), probe.bytes.Load())
			}
			for i, event := range run.Events {
				if util.ToInt(event["sequence"], 0) != i+1 {
					t.Fatal(run.Events)
				}
			}
		})
	}
}

func TestAgentExecutionExpiredLeaseTakeoverFencesOldWorker(t *testing.T) {
	path := filepath.Join(t.TempDir(), "lease.db")
	first, err := storage.NewDatabaseBackend("sqlite:///" + path)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	second, err := storage.NewDatabaseBackend("sqlite:///" + path)
	if err != nil {
		t.Fatal(err)
	}
	defer second.Close()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a, b := NewAgentExecutionService(t.Context(), first), NewAgentExecutionService(t.Context(), second)
	defer a.Close()
	defer b.Close()
	owner := Identity{ID: "owner"}
	key := agentExecutionPath(owner, "takeover")
	continueOld := make(chan struct{})
	stale := make(chan error, 1)
	dispatch := make(chan error, 1)
	a.Register("workflow", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-continueOld:
		}
		w.SetResult("stale")
		dispatch <- w.CheckDispatch(ctx)
		err := w.Finish(false)
		stale <- err
		return err
	})
	b.Register("workflow", func(_ context.Context, _ Identity, w *AgentExecutionWorker) error {
		w.SetResult("new")
		return w.Finish(false)
	})
	if _, err := a.Start(owner, "takeover", "workflow", nil); err != nil {
		t.Fatal(err)
	}
	expired := time.Now().Add(-2 * agentLeaseDuration).UTC().Format(time.RFC3339Nano)
	if _, err = db.Exec("UPDATE json_documents SET updated_at = ? WHERE name = ?", expired, key); err != nil {
		t.Fatal(err)
	}
	if run, err := b.Snapshot(owner, "takeover", ""); err != nil || run.Status != "interrupted" {
		t.Fatal(run, err)
	}
	if v, err := second.JSONDocumentVersion(t.Context(), key); err != nil || v != expired {
		t.Fatal("read changed expired lease", v, err)
	}
	if _, err = b.Resume(owner, "takeover"); err != nil {
		t.Fatal(err)
	}
	if run := executionWait(t, b, owner, "takeover"); run.Result != "new" {
		t.Fatal(run)
	}
	close(continueOld)
	if err := <-dispatch; !errors.Is(err, errAgentLeaseLost) {
		t.Fatal(err)
	}
	if err := <-stale; !errors.Is(err, errAgentLeaseLost) {
		t.Fatal(err)
	}
	if run := executionWait(t, a, owner, "takeover"); run.Result != "new" {
		t.Fatal(run)
	}
}

func TestAgentExecutionConcurrentResume(t *testing.T) {
	for _, action := range []string{"resume", "cancel"} {
		t.Run(action, func(t *testing.T) {
			first, owner := executionFixture(t)
			other := NewAgentExecutionService(t.Context(), first.store.(storage.Backend))
			defer other.Close()
			probe := &executionProbeStore{VersionedDocumentBackend: first.store, entered: make(chan struct{}), release: make(chan struct{})}
			first.store = probe
			var calls atomic.Int32
			handler := func(_ context.Context, _ Identity, w *AgentExecutionWorker) error {
				if calls.Add(1) == 1 {
					return w.Finish(true)
				}
				w.SetResult("done")
				return w.Finish(false)
			}
			first.Register("workflow", handler)
			other.Register("workflow", handler)
			if _, err := first.Start(owner, "same", "workflow", nil); err != nil {
				t.Fatal(err)
			}
			if run := executionWait(t, first, owner, "same"); run.Status != "waiting" {
				t.Fatal(run)
			}
			probe.blockResume.Store(true)
			done := make(chan error, 1)
			go func() {
				run, err := first.Resume(owner, "same")
				if err == nil && run.ID != "same" {
					err = errors.New("wrong run")
				}
				done <- err
			}()
			select {
			case <-probe.entered:
			case <-time.After(5 * time.Second):
				close(probe.release)
				t.Fatal("resume did not reach CAS")
			}
			var err error
			if action == "resume" {
				_, err = other.Resume(owner, "same")
			} else {
				err = other.Stop(owner, "same")
			}
			close(probe.release)
			if err != nil {
				t.Fatal(err)
			}
			err = <-done
			result := executionWait(t, other, owner, "same")
			if action == "resume" {
				if err != nil || calls.Load() != 2 || result.Status != "success" {
					t.Fatal(err, calls.Load(), result)
				}
			} else if !errors.Is(err, ErrAgentResumeConflict) || calls.Load() != 1 || result.Status != "cancelled" {
				t.Fatal(err, calls.Load(), result)
			}
		})
	}
}

func TestAgentExecutionRemoteStopWhileQueued(t *testing.T) {
	t.Setenv("AGENT_MAX_CONCURRENT", "1")
	t.Setenv("AGENT_QUEUE_SIZE", "1")
	first, owner := executionFixture(t)
	other := NewAgentExecutionService(t.Context(), first.store.(storage.Backend))
	defer other.Close()
	var entered atomic.Int32
	first.Register("workflow", func(_ context.Context, _ Identity, w *AgentExecutionWorker) error {
		entered.Add(1)
		w.SetResult("unexpected")
		return w.Finish(false)
	})
	for _, id := range []string{"dequeue", "poll"} {
		t.Run(id, func(t *testing.T) {
			release, err := first.scheduler.acquire(t.Context(), first.ctx, "busy", nil)
			if err != nil {
				t.Fatal(err)
			}
			defer func() {
				if release != nil {
					release()
				}
			}()
			if _, err = first.Start(owner, id, "workflow", nil); err != nil {
				t.Fatal(err)
			}
			if err = other.Stop(owner, id); err != nil {
				t.Fatal(err)
			}
			if id == "dequeue" {
				release()
				release = nil
			}
			ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
			defer cancel()
			run, _ := WaitAgentExecution(ctx, first, owner, id, nil)
			if run.Status != "cancelled" || entered.Load() != 0 {
				t.Fatal(run, entered.Load())
			}
			slot, err := first.scheduler.reserve("next", false)
			if err != nil {
				t.Fatal(err)
			}
			slot.release()
		})
	}
}

func TestAgentExecutionRejectsMissingOrChangedDocument(t *testing.T) {
	s, owner := executionFixture(t)
	body := strings.Repeat("证据", 16000)
	s.Register("video_contract", func(_ context.Context, _ Identity, w *AgentExecutionWorker) error {
		if _, err := w.BindDocument("", body); err != nil {
			return err
		}
		if w.record.DocumentRef != "" {
			return errors.New("accepted invalid document")
		}
		return w.Finish(true)
	})
	for _, id := range []string{"missing", "changed"} {
		if _, err := s.Start(owner, id, "video_contract", nil); err != nil {
			t.Fatal(err)
		}
		if run := executionWait(t, s, owner, id); run.Status != "waiting" {
			t.Fatal(run)
		}
		key := agentExecutionPath(owner, id)
		record, err := s.load(owner, id)
		if err != nil {
			t.Fatal(err)
		}
		var part json.RawMessage
		if id == "changed" {
			part = json.RawMessage(`"wrong"`)
		}
		data, err := json.Marshal(record)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = s.store.WriteVersionedJSONWithParts(t.Context(), key, record.version, data, map[string]json.RawMessage{"document": part}); err != nil {
			t.Fatal(err)
		}
		if _, err = s.Resume(owner, id); err != nil {
			t.Fatal(err)
		}
		if run := executionWait(t, s, owner, id); run.Status != "error" || !strings.Contains(run.Error, "正文缺失或版本已变化") {
			t.Fatal(run)
		}
	}
}
