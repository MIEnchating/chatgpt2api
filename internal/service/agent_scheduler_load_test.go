package service

import (
	"context"
	"errors"
	"strconv"
	"testing"
	"time"
)

// Hold the first wave until every submission has either queued or been rejected.
func TestAgentSchedulerBurst(t *testing.T) {
	t.Setenv("AGENT_MAX_CONCURRENT", "8")
	t.Setenv("AGENT_MAX_CONCURRENT_PER_USER", "2")
	t.Setenv("AGENT_QUEUE_SIZE", "64")
	q := newAgentScheduler()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	const requests = 100
	admitted := make(chan string, requests)
	finished := make(chan error, requests)
	resume := make(chan struct{})
	for i := range requests {
		go func() {
			owner := strconv.Itoa(i % 4)
			queued := false
			release, err := q.acquire(ctx, ctx, owner, func() error {
				queued = true
				admitted <- "queued"
				return nil
			})
			if !queued {
				if errors.Is(err, ErrAgentQueueFull) {
					admitted <- "full"
				} else {
					admitted <- owner
				}
			}
			if err == nil {
				select {
				case <-resume:
				case <-ctx.Done():
				}
				release()
			}
			finished <- err
		}()
	}
	counts := map[string]int{}
	for range requests {
		select {
		case result := <-admitted:
			counts[result]++
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	close(resume)
	for range requests {
		if err := <-finished; err != nil && !errors.Is(err, ErrAgentQueueFull) {
			t.Fatal(err)
		}
	}
	t.Logf("burst admission by owner and outcome: %v", counts)
	if counts["queued"] != 64 || counts["full"] != 28 {
		t.Fatal("unexpected queue depth or overload handling")
	}
	for i := range 4 {
		if counts[strconv.Itoa(i)] != 2 {
			t.Fatal("owner allocation exceeded")
		}
	}
	if q.active != 0 || len(q.queue) != 0 || len(q.owners) != 0 {
		t.Fatal("burst left reservations behind")
	}
}
