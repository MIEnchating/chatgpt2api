package storage

import (
	"context"
	"strings"
	"sync"
)

// A pruning transaction owns both its parent and the namespace being pruned.
// Reserve both together so a reader cannot repopulate a removed snapshot.
type documentLocks struct {
	mu     sync.Mutex
	active map[string]documentOperation
}

type documentOperation struct {
	prefix string
	done   chan struct{}
}

func (l *documentLocks) lock(ctx context.Context, name, prefix string) (func(), error) {
	for {
		l.mu.Lock()
		var wait chan struct{}
		for other, op := range l.active {
			if other == name ||
				op.prefix != "" && strings.HasPrefix(name, op.prefix) ||
				prefix != "" && strings.HasPrefix(other, prefix) ||
				prefix != "" && op.prefix != "" && (strings.HasPrefix(prefix, op.prefix) || strings.HasPrefix(op.prefix, prefix)) {
				wait = op.done
				break
			}
		}
		if wait == nil {
			if l.active == nil {
				l.active = make(map[string]documentOperation)
			}
			done := make(chan struct{})
			l.active[name] = documentOperation{prefix, done}
			l.mu.Unlock()
			return func() {
				l.mu.Lock()
				delete(l.active, name)
				close(done)
				l.mu.Unlock()
			}, nil
		}
		l.mu.Unlock()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-wait:
		}
	}
}
