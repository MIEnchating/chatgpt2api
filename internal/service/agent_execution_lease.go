package service

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"chatgpt2api/internal/util"
)

const agentLeaseDuration = 2 * time.Minute

var errAgentLeaseLost = errors.New("Agent 执行权已失效")

func liveAgentVersion(version string) bool {
	updated, err := time.Parse(time.RFC3339Nano, version)
	return err == nil && time.Since(updated) < agentLeaseDuration
}

func (r *agentExecutionRecord) liveLease() bool {
	return r.Status == "running" && r.LeaseID != "" && liveAgentVersion(r.version)
}

func (r *agentExecutionRecord) interrupt() {
	r.Status = "interrupted"
	r.Error = "执行已中断，已保留最近成功保存的进度，可以继续。"
}

// A failed acknowledgement may follow a committed write. Only release our
// own lease and always preserve the latest committed receipts and SDK state.
func (s *AgentExecutionService) abandon(identity Identity, attempt *agentExecutionRecord) {
	saved, err := s.load(identity, attempt.ID)
	if err != nil || saved.Status != "running" || saved.LeaseID != attempt.LeaseID {
		return
	}
	saved.interrupt()
	saved.UpdatedAt = util.NowISO()
	_ = s.save(agentExecutionPath(identity, saved.ID), saved, "interrupted")
}

// CheckDispatch revalidates ownership after waiting for a creation unit.
func (w *AgentExecutionWorker) CheckDispatch(ctx context.Context) error {
	w.leaseMu.Lock()
	defer w.leaseMu.Unlock()
	if w.leaseErr != nil || w.leaseEnded || !liveAgentVersion(w.record.version) {
		return errAgentLeaseLost
	}
	ctx, cancel := context.WithTimeout(ctx, time.Duration(taskStorageTimeout.Load()))
	defer cancel()
	v, err := w.service.store.JSONDocumentVersion(ctx, agentExecutionPath(w.identity, w.record.ID))
	if err != nil {
		return err
	}
	if v != w.record.version || !liveAgentVersion(v) {
		w.leaseErr = errAgentLeaseLost
		return errAgentLeaseLost
	}
	return nil
}

// Heartbeats share the checkpoint's CAS token. Only the worker accesses the
// payload. The renewal goroutine touches just the version under leaseMu.
func (w *AgentExecutionWorker) renewLease(ctx context.Context, key string) error {
	w.leaseMu.Lock()
	defer w.leaseMu.Unlock()
	if w.leaseEnded || ctx.Err() != nil {
		return nil
	}
	if !liveAgentVersion(w.record.version) {
		w.leaseErr = errAgentLeaseLost
		return w.leaseErr
	}
	ctx, cancel := context.WithTimeout(ctx, time.Duration(taskStorageTimeout.Load()))
	defer cancel()
	version, err := w.service.store.TouchVersionedJSON(ctx, key, w.record.version)
	if err != nil {
		w.leaseErr = err
		return err
	}
	w.record.version = version
	return nil
}

func (w *AgentExecutionWorker) maintainLease(parent context.Context, cancel context.CancelCauseFunc, key string) func() {
	ctx, stop := context.WithCancel(parent)
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(20 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := w.renewLease(ctx, key); err != nil {
					cancel(errAgentLeaseLost)
					return
				}
			}
		}
	}()
	return func() { stop(); <-done }
}

type remoteExecution struct {
	cancel context.CancelFunc
	public []byte
}

func (s *AgentExecutionService) forgetRemoteLocked(key string) {
	if observed := s.remote[key]; observed != nil {
		observed.cancel()
		delete(s.remote, key)
	}
}

// Only subscribed runs retain a public snapshot. The first reader after
// invalidation replaces it under the run lock, including for terminal states.
func (s *AgentExecutionService) observeRemote(key, version string, public *AgentExecution) {
	s.mu.Lock()
	if s.closed || len(s.watchers[key]) == 0 || s.remote[key] != nil {
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()
	var data []byte
	if public != nil {
		data, _ = json.Marshal(public)
	}
	running := public != nil && public.Status == "running"
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || len(s.watchers[key]) == 0 || s.remote[key] != nil {
		return
	}
	ctx, cancel := context.WithCancel(s.ctx)
	observed := &remoteExecution{cancel: cancel, public: data}
	s.remote[key] = observed
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		defer cancel()
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				readCtx, stop := context.WithTimeout(ctx, time.Duration(taskStorageTimeout.Load()))
				v, err := s.store.JSONDocumentVersion(readCtx, key)
				stop()
				if err == nil && v == version && (!running || liveAgentVersion(v)) {
					continue
				}
				s.mu.Lock()
				if s.remote[key] == observed {
					delete(s.remote, key)
					s.notifyProgressLocked(key)
				}
				s.mu.Unlock()
				return
			}
		}
	}()
}
