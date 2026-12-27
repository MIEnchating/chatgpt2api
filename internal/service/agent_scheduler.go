package service

import (
	"context"
	"errors"
	"os"
	"slices"
	"sync"
	"time"

	"chatgpt2api/internal/util"
)

var ErrAgentQueueFull = errors.New("Agent 等待队列已满，请稍后重试")

type agentSlot struct {
	scheduler *agentScheduler
	waiting   bool
	since     time.Time
	owner     string
	ready     chan struct{}
}
type agentScheduler struct {
	mu                                       sync.Mutex
	limit, perOwner, capacity, modelRequests int
	active                                   int
	owners                                   map[string]int
	queue                                    []*agentSlot
	suspended                                int
	suspendedOwners                          map[string]int
}

func newAgentScheduler() *agentScheduler {
	return &agentScheduler{
		limit:           max(1, util.ToInt(os.Getenv("AGENT_MAX_CONCURRENT"), 8)),
		perOwner:        max(1, util.ToInt(os.Getenv("AGENT_MAX_CONCURRENT_PER_USER"), 2)),
		capacity:        max(0, util.ToInt(os.Getenv("AGENT_QUEUE_SIZE"), 64)),
		modelRequests:   max(1, util.ToInt(os.Getenv("AGENT_MODEL_REQUEST_LIMIT"), 120)),
		owners:          make(map[string]int),
		suspendedOwners: make(map[string]int),
	}
}

// Reserve slots in arrival order, skipping owners already at their limit.
func (q *agentScheduler) dispatch() {
	for i := 0; i < len(q.queue) && q.active < q.limit; {
		slot := q.queue[i]
		if q.owners[slot.owner] >= q.perOwner {
			i++
			continue
		}
		q.queue = slices.Delete(q.queue, i, i+1)
		q.active++
		q.owners[slot.owner]++
		close(slot.ready)
	}
}

func (q *agentScheduler) acquire(ctx, shutdown context.Context, owner string, queued func() error) (func(), error) {
	return q.admit(ctx, shutdown, owner, queued, false, nil)
}

func (q *agentScheduler) admit(ctx, shutdown context.Context, owner string, queued func() error, resuming bool, check func(context.Context) error) (func(), error) {
	slot, err := q.reserve(owner, resuming)
	if err != nil {
		return nil, err
	}
	return slot.await(ctx, shutdown, queued, check)
}

// Reserve admission before publishing a durable run. A failed commit must
// release this slot whether it is still queued or has already been promoted.
func (q *agentScheduler) reserve(owner string, resuming bool) (*agentSlot, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	waiting := q.active >= q.limit || q.owners[owner] >= q.perOwner
	if waiting && !resuming && len(q.queue) >= q.capacity {
		return nil, ErrAgentQueueFull
	}
	slot := &agentSlot{scheduler: q, owner: owner, waiting: waiting, since: time.Now(), ready: make(chan struct{})}
	q.queue = append(q.queue, slot)
	q.dispatch()
	return slot, nil
}

func (slot *agentSlot) release() {
	q := slot.scheduler
	q.mu.Lock()
	defer q.mu.Unlock()
	select {
	case <-slot.ready:
		q.active--
		q.owners[slot.owner]--
		if q.owners[slot.owner] == 0 {
			delete(q.owners, slot.owner)
		}
	default:
		i := slices.Index(q.queue, slot)
		q.queue = slices.Delete(q.queue, i, i+1)
	}
	q.dispatch()
}

func (slot *agentSlot) await(ctx, shutdown context.Context, queued func() error, check func(context.Context) error) (func(), error) {
	admitted := false
	defer func() {
		if !admitted {
			slot.release()
		}
	}()
	if slot.waiting && queued != nil {
		if err := queued(); err != nil {
			return nil, err
		}
	}
	// Only queued, durable executions need to poll for remote cancellation.
	var poll <-chan time.Time
	if slot.waiting && check != nil {
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		poll = ticker.C
	}
waiting:
	for {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-shutdown.Done():
			return nil, shutdown.Err()
		case <-poll:
			if err := check(ctx); errors.Is(err, errAgentLeaseLost) {
				return nil, err
			}
		case <-slot.ready:
			break waiting
		}
	}
	if slot.waiting && check != nil {
		if err := check(ctx); err != nil {
			return nil, err
		}
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := shutdown.Err(); err != nil {
		return nil, err
	}
	admitted = true
	return slot.release, nil
}

// The harness goroutine exclusively owns this permit, including during parallel media work.
type agentPermit struct {
	checkDispatch                                 func(context.Context) error
	document                                      string
	reserved                                      *agentSlot
	scheduler                                     *agentScheduler
	ctx, shutdown                                 context.Context
	owner                                         string
	release                                       func()
	queueTime, mediaTime, retryTime, creationTime time.Duration
}

func (p *agentPermit) close() {
	if p.reserved != nil {
		p.reserved.release()
		p.reserved = nil
	}
	if p.release != nil {
		p.release()
		p.release = nil
	}
}

// A bounded number of accepted runs may release their slot while retaining
// admission. At the limit, keep the current slot to apply backpressure.
func (p *agentPermit) yieldSlot() func() {
	q := p.scheduler
	owner := p.owner
	q.mu.Lock()
	if q.suspended >= q.limit || q.suspendedOwners[owner] >= q.perOwner {
		q.mu.Unlock()
		return nil
	}
	q.suspended++
	q.suspendedOwners[owner]++
	q.mu.Unlock()
	p.close()
	return func() {
		q.mu.Lock()
		defer q.mu.Unlock()
		q.suspended--
		q.suspendedOwners[owner]--
		if q.suspendedOwners[owner] == 0 {
			delete(q.suspendedOwners, owner)
		}
	}
}

// A suspended run keeps its right to rejoin the FIFO. At the suspension limit
// it waits in its original slot, bounding the number of live runs even at capacity zero.
func (p *agentPermit) wait(elapsed *time.Duration, block func() error) error {
	if p.release == nil {
		return block()
	}
	resume := p.yieldSlot()
	if resume != nil {
		defer resume()
	}
	start := time.Now()
	err := block()
	*elapsed += time.Since(start)
	if resume == nil {
		return err
	}
	if admitErr := p.reenter(); admitErr != nil {
		return admitErr
	}
	return err
}

func (p *agentPermit) reenter() error {
	start := time.Now()
	release, err := p.scheduler.admit(p.ctx, p.shutdown, p.owner, nil, true, p.checkDispatch)
	p.queueTime += time.Since(start)
	p.release = release
	return err
}

func (p *agentPermit) mediaWait(block func() error) error {
	return p.wait(&p.mediaTime, block)
}
