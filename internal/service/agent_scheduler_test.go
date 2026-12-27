package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"chatgpt2api/internal/util"
)

func TestAgentSchedulerAdmission(t *testing.T) {
	t.Setenv("AGENT_MAX_CONCURRENT", "2")
	t.Setenv("AGENT_MAX_CONCURRENT_PER_USER", "1")
	t.Setenv("AGENT_QUEUE_SIZE", "2")
	s, _ := executionFixture(t)
	ctx := t.Context()
	a := Identity{ID: "key-1", OwnerID: "a"}
	hold, err := s.scheduler.acquire(ctx, s.ctx, canvasAgentOwner(a), nil)
	if err != nil {
		t.Fatal(err)
	}
	// A second key for the same account must wait while B remains eligible.
	type task struct {
		start, stop chan struct{}
		done        chan error
	}
	launch := func(identity Identity, wait bool) task {
		t.Helper()
		task := task{make(chan struct{}), make(chan struct{}), make(chan error, 1)}
		queued := make(chan struct{})
		go func() {
			task.done <- s.RunHarness(ctx, identity, map[string]any{"hostModelTurn": true}, func() error { close(queued); return nil }, func(_ context.Context, method string, _ map[string]any) (any, error) {
				if method == "model" {
					close(task.start)
					select {
					case <-task.stop:
					case <-ctx.Done():
						return nil, ctx.Err()
					case <-s.ctx.Done():
						return nil, s.ctx.Err()
					}
				}
				return nil, nil
			})
		}()
		if wait {
			select {
			case <-queued:
			case <-task.start:
				t.Fatal("unexpected admission")
			case <-time.After(time.Second):
				t.Fatal("missing queue notice")
			}
		} else {
			select {
			case <-task.start:
			case <-queued:
				t.Fatal("head of line blocking")
			case <-time.After(time.Second):
				t.Fatal("missing admission")
			}
		}
		return task
	}
	nextA := launch(Identity{ID: "key-2", OwnerID: "a"}, true)
	b := launch(Identity{ID: "b"}, false)
	c := launch(Identity{ID: "c"}, true)
	if _, err = s.scheduler.acquire(ctx, s.ctx, "d", nil); !errors.Is(err, ErrAgentQueueFull) {
		t.Fatal(err)
	}
	close(b.stop)
	if err := <-b.done; err != nil {
		t.Fatal(err)
	}
	select {
	case <-c.start:
	case <-nextA.start:
		t.Fatal("owner limit bypassed")
	case <-time.After(time.Second):
		t.Fatal("eligible owner stalled")
	}
	hold()
	select {
	case <-nextA.start:
	case <-time.After(time.Second):
		t.Fatal("owner did not resume")
	}
	for _, task := range []task{nextA, c} {
		close(task.stop)
		if err := <-task.done; err != nil {
			t.Fatal(err)
		}
	}
	if s.scheduler.active != 0 || len(s.scheduler.queue) != 0 || len(s.scheduler.owners) != 0 {
		t.Fatal("slot leaked")
	}
}

func TestAgentSchedulerCancelAndShutdown(t *testing.T) {
	q := newAgentScheduler()
	q.limit = 1
	q.capacity = 1
	ctx := t.Context()
	shutdown, stop := context.WithCancel(ctx)
	defer stop()
	release, err := q.acquire(ctx, shutdown, "a", nil)
	if err != nil {
		t.Fatal(err)
	}
	failed := errors.New("progress failed")
	if _, err := q.acquire(ctx, shutdown, "b", func() error { return failed }); !errors.Is(err, failed) {
		t.Fatal(err)
	}
	for _, cancelService := range []bool{false, true} {
		child, cancel := context.WithCancel(ctx)
		queued := make(chan struct{})
		result := make(chan error, 1)
		go func() {
			_, err := q.acquire(child, shutdown, "b", func() error { close(queued); return nil })
			result <- err
		}()
		select {
		case <-queued:
		case <-time.After(time.Second):
			t.Fatal("not queued")
		}
		if cancelService {
			stop()
		}
		cancel()
		if err := <-result; !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		if len(q.queue) != 0 || q.active != 1 {
			t.Fatal("queue leak")
		}
	}
	release()
	if q.active != 0 {
		t.Fatal("active slot leaked")
	}
}

func TestAgentHarnessRequestBudgetAndRelease(t *testing.T) {
	t.Setenv("AGENT_MODEL_REQUEST_LIMIT", "1")
	t.Setenv("AGENT_MAX_CONCURRENT", "1")
	t.Setenv("AGENT_QUEUE_SIZE", "0")
	s, owner := executionFixture(t)
	calls := 0
	err := s.RunHarness(t.Context(), owner, map[string]any{"input": []map[string]any{{"role": "user", "content": "read"}}}, nil, func(_ context.Context, method string, _ map[string]any) (any, error) {
		if method == "model" {
			calls++
			return agentTurn(agentCall("read", "get_node", map[string]any{})), nil
		}
		return nil, nil
	})
	if err == nil || !strings.Contains(err.Error(), "请求上限") || calls != 1 {
		t.Fatalf("calls=%d err=%v", calls, err)
	}
	if s.scheduler.active != 0 {
		t.Fatal("failed task held a slot")
	}
}

func TestAgentSchedulerWaitReentersFullQueue(t *testing.T) {
	t.Setenv("AGENT_MAX_CONCURRENT", "1")
	t.Setenv("AGENT_MAX_CONCURRENT_PER_USER", "1")
	t.Setenv("AGENT_QUEUE_SIZE", "0")
	s, owner := executionFixture(t)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	resume, done := make(chan struct{}), make(chan error, 1)
	handler := func(_ context.Context, _ Identity, _ map[string]any) (map[string]any, error) {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-resume:
			return map[string]any{"data": []map[string]any{{"video_url": "/video.mp4"}}}, nil
		}
	}
	tasks := newTestImageTaskService(t, handler, handler, handler, func() int { return 30 })
	t.Cleanup(func() {
		if err := tasks.Close(); err != nil {
			t.Error(err)
		}
	})
	tasks.SetVideoHandler(handler)
	if _, err := tasks.SubmitVideo(ctx, owner, "media", "animate", "video-model", "9:16", 15, "768p", true, false, "text", nil, nil, nil, nil); err != nil {
		t.Fatal(err)
	}
	progress := make(chan struct{}, 1)
	watchCtx := context.WithValue(ctx, canvasAgentTaskObserverKey{}, func(item map[string]any) error {
		if util.ToInt(item["progress"], 0) == 42 {
			select {
			case progress <- struct{}{}:
			default:
			}
		}
		return nil
	})
	worker := &AgentExecutionWorker{identity: owner, service: s}
	go func() {
		done <- worker.permit.run(s, ctx, owner, map[string]any{"hostModelTurn": true}, nil, func(method string, _ map[string]any) (any, error) {
			if method == "model" {
				return worker.WaitGenerationTask(watchCtx, tasks, "media")
			}
			return nil, nil
		})
	}()
	for {
		s.scheduler.mu.Lock()
		waiting := s.scheduler.suspended == 1 && s.scheduler.active == 0
		s.scheduler.mu.Unlock()
		if waiting {
			break
		}
		select {
		case err := <-done:
			t.Fatalf("media wait ended early: %v", err)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(time.Millisecond):
		}
	}
	release, err := s.scheduler.acquire(ctx, s.ctx, "other", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !tasks.updateVideoTaskProgress(taskKey(ownerID(owner), "media"), VideoTaskProgressUpdate{Progress: 42, HasProgress: true}) {
		release()
		t.Fatal("could not update progress")
	}
	select {
	case <-progress:
	case <-ctx.Done():
		release()
		t.Fatal("progress blocked on model capacity")
	}
	s.scheduler.mu.Lock()
	queuedEarly := len(s.scheduler.queue) > 0
	s.scheduler.mu.Unlock()
	if queuedEarly {
		release()
		t.Fatal("progress occupied inference queue")
	}
	close(resume)
	for {
		s.scheduler.mu.Lock()
		queued := len(s.scheduler.queue)
		s.scheduler.mu.Unlock()
		if queued == 1 {
			break
		}
		select {
		case err := <-done:
			release()
			t.Fatalf("resumed without admission: %v", err)
		case <-ctx.Done():
			release()
			t.Fatal(ctx.Err())
		case <-time.After(time.Millisecond):
		}
	}
	release()
	if err = <-done; err != nil {
		t.Fatal(err)
	}
	q := s.scheduler
	if q.suspended != 0 || q.active != 0 || len(q.suspendedOwners)+len(q.owners)+len(q.queue) != 0 {
		t.Fatal("leaked scheduler capacity")
	}
}

func TestAgentSchedulerRetryReleasesAndCancels(t *testing.T) {
	t.Setenv("AGENT_MAX_CONCURRENT", "1")
	s, owner := executionFixture(t)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	retrying, done := make(chan struct{}), make(chan error, 1)
	go func() {
		done <- s.RunHarness(ctx, owner, map[string]any{"hostModelTurn": true}, nil, func(_ context.Context, method string, _ map[string]any) (any, error) {
			switch method {
			case "model":
				return nil, AgentModelStreamError{Err: errors.New("lost stream")}
			case "retry":
				close(retrying)
			}
			return nil, nil
		})
	}()
	select {
	case <-retrying:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	release, err := s.scheduler.acquire(ctx, s.ctx, "other", nil)
	if err != nil {
		t.Fatal(err)
	}
	cancel()
	if err = <-done; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	release()
	if s.scheduler.active != 0 || s.scheduler.suspended != 0 {
		t.Fatal("retry leaked capacity")
	}
}

func TestAgentSchedulerDocumentTransfer(t *testing.T) {
	for _, mode := range []string{"direct", "failure", "cancel", "inference"} {
		t.Run(mode, func(t *testing.T) {
			t.Setenv("AGENT_MAX_CONCURRENT", "1")
			t.Setenv("AGENT_QUEUE_SIZE", "0")
			s, owner := executionFixture(t)
			hold, err := s.scheduler.reserve("busy", false)
			if err != nil {
				t.Fatal(err)
			}
			s.Register("video_contract", func(ctx context.Context, _ Identity, w *AgentExecutionWorker) error {
				switch mode {
				case "direct":
					w.SetResult("structured")
					return w.Finish(false)
				case "failure":
					return errors.New("preparation failed")
				}
				if err := w.Run(ctx, map[string]any{"hostModelTurn": true}, func(method string, _ map[string]any) (any, error) {
					if method == "model" {
						w.SetResult("parsed")
					}
					return nil, nil
				}); err != nil {
					return err
				}
				return w.Finish(false)
			})
			changed, stop := s.WatchProgress(owner, "doc")
			defer stop()
			if _, err = s.Start(owner, "doc", "video_contract", nil); err != nil {
				t.Fatal(err)
			}
			if mode == "cancel" || mode == "inference" {
				deadline := time.After(5 * time.Second)
				for {
					run, err := s.Snapshot(owner, "doc", "")
					if err != nil || run.Status != "running" {
						t.Fatal(err, run)
					}
					if len(run.Events) > 0 && run.Events[0]["stage"] == "queued" {
						break
					}
					select {
					case <-changed:
					case <-deadline:
						t.Fatal("no transfer")
					}
				}
				free, err := s.preparation.reserve("another", false)
				if err != nil {
					t.Fatal("preparation blocked", err)
				}
				free.release()
				if mode == "cancel" {
					if err = s.Stop(owner, "doc"); err != nil {
						t.Fatal(err)
					}
				} else {
					hold.release()
				}
			}
			run := executionWait(t, s, owner, "doc")
			if mode != "inference" {
				hold.release()
			}
			want := map[string]string{"direct": "success", "failure": "error", "cancel": "cancelled", "inference": "success"}
			if run.Status != want[mode] {
				t.Fatal(run)
			}
			for _, q := range []*agentScheduler{s.scheduler, s.preparation} {
				if q.active != 0 || len(q.queue) != 0 || q.suspended != 0 || len(q.owners)+len(q.suspendedOwners) != 0 {
					t.Fatal("leaked slots")
				}
			}
		})
	}
}

func TestAgentCreationWaitAllowsOtherOwnersAndRechecksCapacity(t *testing.T) {
	t.Setenv("AGENT_MAX_CONCURRENT", "1")
	t.Setenv("AGENT_MAX_CONCURRENT_PER_USER", "1")
	t.Setenv("AGENT_QUEUE_SIZE", "0")
	for _, cancelWaiting := range []bool{false, true} {
		t.Run(map[bool]string{false: "resume", true: "cancel"}[cancelWaiting], func(t *testing.T) {
			s, owner := executionFixture(t)
			owner.Role = AuthRoleUser
			tasks := newTestImageTaskService(t, nil, nil, nil, func() int { return 30 }, func() int { return 1 })
			defer tasks.Close()
			ctx, stop := context.WithTimeout(t.Context(), 5*time.Second)
			defer stop()
			waiting, cancel := context.WithCancel(ctx)
			defer cancel()
			hold, err := tasks.AcquireCreationUnit(ctx, owner)
			if err != nil {
				t.Fatal(err)
			}
			defer hold()
			done := make(chan error, 1)
			go func() {
				done <- s.RunHarness(waiting, owner, map[string]any{"hostModelTurn": true}, nil, func(ctx context.Context, method string, _ map[string]any) (any, error) {
					if method != "model" {
						return nil, nil
					}
					release, err := tasks.AcquireCreationUnit(ctx, owner)
					if err == nil {
						release()
					}
					return nil, err
				})
			}()
			q := s.scheduler
			for {
				q.mu.Lock()
				suspended := q.suspended == 1 && q.active == 0
				q.mu.Unlock()
				if suspended {
					break
				}
				select {
				case <-ctx.Done():
					t.Fatal("waiting model held the only slot")
				case <-time.After(time.Millisecond):
				}
			}
			other, err := q.acquire(ctx, s.ctx, "other", nil)
			if err != nil {
				t.Fatal(err)
			}
			if cancelWaiting {
				cancel()
			} else {
				hold()
				// The original owner must not hold a creation unit while queued for reentry.
				for {
					q.mu.Lock()
					queued := len(q.queue) == 1
					q.mu.Unlock()
					if queued {
						break
					}
					select {
					case <-ctx.Done():
						t.Fatal("waiting model did not rejoin")
					case <-time.After(time.Millisecond):
					}
				}
				again, err := tasks.AcquireCreationUnit(ctx, owner)
				if err != nil {
					t.Fatal(err)
				}
				again()
			}
			other()
			select {
			case err := <-done:
				if cancelWaiting && !errors.Is(err, context.Canceled) || !cancelWaiting && err != nil {
					t.Fatal(err)
				}
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
			hold()
			if q.active != 0 || q.suspended != 0 || len(q.queue) != 0 || tasks.globalRunningUnits != 0 || len(tasks.creationUnitWaiters) != 0 {
				t.Fatal("leaked scheduler or creation capacity")
			}
		})
	}
}
