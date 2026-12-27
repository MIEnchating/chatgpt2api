package service

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"chatgpt2api/internal/service/harness"
)

var ErrAgentProgressPersistence = errors.New("Agent 进度保存失败")

const agentModelRetryBudgetMS int64 = harness.RetryBudgetMS

// AgentModelStreamError marks a model response that failed while streaming.
// The SDK may safely retry it because no business tool result is acknowledged
// until the complete model turn has been received and validated.
type AgentModelStreamError struct {
	Err error
}

func (e AgentModelStreamError) Error() string { return e.Err.Error() }
func (e AgentModelStreamError) Unwrap() error { return e.Err }

// Only synchronous model calls can yield the harness goroutine's permit.
// Parallel child requests must never release their parent's slot.
type agentModelPermitKey struct{}

func (w *AgentExecutionWorker) ModelContext(ctx context.Context) context.Context {
	return context.WithValue(ctx, agentModelPermitKey{}, &w.permit)
}

// RunHarness shares admission and model budgets across all built-in agents.
func (s *AgentExecutionService) RunHarness(ctx context.Context, identity Identity, config map[string]any, queued func() error, handle func(context.Context, string, map[string]any) (any, error)) error {
	var permit agentPermit
	modelCtx := context.WithValue(ctx, agentModelPermitKey{}, &permit)
	return permit.run(s, ctx, identity, config, queued, func(method string, params map[string]any) (any, error) {
		if method == "model" {
			return handle(modelCtx, method, params)
		}
		return handle(ctx, method, params)
	})
}

// NewModelRequestBudget shares a dispatch limit across the model turns of one production.
func (s *AgentExecutionService) NewModelRequestBudget() func() error {
	var dispatched atomic.Int64
	return func() error {
		if dispatched.Add(1) > int64(s.scheduler.modelRequests) {
			return errors.New("本次执行已达到服务端模型请求上限，请稍后继续")
		}
		return nil
	}
}

// AcquirePreparation bounds document fetching and asset decoding independently
// of inference. Callers must release before entering the model queue.
func (s *AgentExecutionService) AcquirePreparation(ctx context.Context, identity Identity) (func(), error) {
	return s.preparation.acquire(ctx, s.ctx, canvasAgentOwner(identity), nil)
}

func (p *agentPermit) enter(ctx, shutdown context.Context, queued func() error) error {
	slot := p.reserved
	p.reserved = nil
	release, err := slot.await(ctx, shutdown, queued, p.checkDispatch)
	if err != nil {
		return err
	}
	*p = agentPermit{checkDispatch: p.checkDispatch, document: p.document, ctx: ctx, shutdown: shutdown, scheduler: slot.scheduler, owner: slot.owner, release: release}
	if slot.waiting {
		p.queueTime = time.Since(slot.since)
	}
	return nil
}

// Transfers are bounded by the preparation queue's suspended and active
// slots. An admitted document keeps its place even at zero queue capacity.
func (p *agentPermit) enterInference(s *AgentExecutionService, ctx context.Context, queued func() error) error {
	release := p.yieldSlot()
	if release == nil {
		release, p.release = p.release, nil
	}
	defer release()
	slot, err := s.scheduler.reserve(p.owner, true)
	if err != nil {
		return err
	}
	p.reserved = slot
	return p.enter(ctx, s.ctx, queued)
}

func (p *agentPermit) run(s *AgentExecutionService, ctx context.Context, identity Identity, config map[string]any, queued func() error, handle harness.Handler) error {
	start := time.Now()
	if p.scheduler == s.preparation && p.release != nil {
		if err := p.enterInference(s, ctx, queued); err != nil {
			return err
		}
	}
	if p.release == nil {
		if p.reserved == nil {
			slot, err := s.scheduler.reserve(canvasAgentOwner(identity), false)
			if err != nil {
				return err
			}
			p.reserved = slot
		}
		if err := p.enter(ctx, s.ctx, queued); err != nil {
			return err
		}
	}
	p.ctx = ctx
	var models, checkpoints, checkpointBytes int
	var modelTime time.Duration
	defer func() {
		q := s.scheduler
		q.mu.Lock()
		active, queued, suspended := q.active, len(q.queue), q.suspended
		q.mu.Unlock()
		slog.Info("Agent execution metrics",
			"active", active, "queued", queued, "suspended", suspended,
			"duration_ms", time.Since(start).Milliseconds(), "model_ms", modelTime.Milliseconds(), "queue_ms", p.queueTime.Milliseconds(),
			"creation_wait_ms", p.creationTime.Milliseconds(), "media_wait_ms", p.mediaTime.Milliseconds(), "retry_wait_ms", p.retryTime.Milliseconds(),
			"model_attempts", models, "checkpoints", checkpoints, "checkpoint_bytes", checkpointBytes)
	}()
	defer p.close()
	policy := harness.Policy{Document: p.document, ModelRequests: s.scheduler.modelRequests, Retryable: AgentModelRetryable, FailureCode: AgentFailureCode, RetryWait: func(wait func() error) error { return p.wait(&p.retryTime, wait) }}
	return harness.Run(ctx, config, func(method string, params map[string]any) (any, error) {
		if method == "model" {
			models++
			started := time.Now()
			waiting := p.creationTime + p.queueTime
			result, err := handle(method, params)
			modelTime += time.Since(started) - (p.creationTime + p.queueTime - waiting)
			return result, err
		}
		result, err := handle(method, params)
		if method == "checkpoint" && err == nil {
			checkpoints++
			state, _ := params["state"].(string)
			checkpointBytes += len(state)
		}
		return result, err
	}, policy)
}

// AgentModelRetryable applies only to model requests, never business tool writes.
func AgentModelRetryable(err error) bool {
	if err == nil || errors.Is(err, ErrAgentProgressPersistence) || errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	switch AgentFailureCode(err) {
	case "RATE_LIMIT", "SERVER", "TIMEOUT", "TRANSPORT":
		return true
	case "AUTH", "EMPTY_RESPONSE":
		return false
	}
	var httpErr interface{ HTTPStatusCode() int }
	if errors.As(err, &httpErr) {
		status := httpErr.HTTPStatusCode()
		if status == 408 || status == 429 || status >= 500 {
			return true
		}
		return false
	}
	var streamError AgentModelStreamError
	if errors.As(err, &streamError) {
		return true
	}
	var networkError net.Error
	if errors.As(err, &networkError) && (networkError.Timeout() || networkError.Temporary()) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, io.EOF) || errors.Is(err, syscall.ECONNRESET) || errors.Is(err, syscall.ECONNREFUSED) || errors.Is(err, syscall.EPIPE) {
		return true
	}
	message := err.Error()
	return strings.Contains(message, "stream error: stream ID ") && strings.Contains(message, "received from peer")
}

// AgentFailureCode extracts the normalized category without coupling the
// runtime to a concrete upstream error type.
func AgentFailureCode(err error) string {
	if err == nil {
		return ""
	}
	var coded interface{ FailureCode() string }
	if !errors.As(err, &coded) {
		return ""
	}
	return strings.ToUpper(strings.TrimSpace(coded.FailureCode()))
}
