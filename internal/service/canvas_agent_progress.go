package service

import (
	"context"
	"sync"
	"time"
)

// Remote projects of the same owner share a manifest version check. The
// first workspace read establishes the baseline before the first poll.
type canvasProgressObserver struct {
	cancel   context.CancelFunc
	projects map[string]*canvasProgressProject
}

type canvasProgressProject struct {
	subscribers int
	runID       string
	revision    int64
}

func (s *CanvasAgentService) WatchProgress(identity Identity, project string) (<-chan struct{}, func()) {
	owner := canvasAgentOwner(identity)
	changed, stop := s.execution.watchProgress("canvas/" + agentKey(owner, project))
	s.mu.Lock()
	group := s.observers[owner]
	if group == nil {
		group = &canvasProgressObserver{projects: make(map[string]*canvasProgressProject)}
		s.observers[owner] = group
	}
	watch := group.projects[project]
	if watch == nil {
		watch = &canvasProgressProject{}
		group.projects[project] = watch
	}
	watch.subscribers++
	s.mu.Unlock()
	return changed, sync.OnceFunc(func() {
		stop()
		s.mu.Lock()
		defer s.mu.Unlock()
		watch.subscribers--
		if watch.subscribers == 0 {
			delete(group.projects, project)
		}
		if len(group.projects) == 0 {
			delete(s.observers, owner)
			if group.cancel != nil {
				group.cancel()
			}
		}
	})
}

func (s *CanvasAgentService) observeCanvas(owner string, doc CanvasDocument) {
	s.mu.Lock()
	defer s.mu.Unlock()
	group := s.observers[owner]
	if s.closed || group == nil || s.active[agentKey(owner, doc.ID)] != nil || s.canvas.runtimeStore == nil {
		return
	}
	watch := group.projects[doc.ID]
	if watch == nil || watch.runID != "" {
		return
	}
	watch.runID, watch.revision = doc.AgentRun.ID, doc.Revision
	if group.cancel == nil {
		ctx, cancel := context.WithCancel(s.ctx)
		group.cancel = cancel
		s.wg.Add(1)
		go s.pollCanvas(ctx, owner, group)
	}
}

type canvasProgressManifest struct {
	Leases   map[string]canvasAgentWorkspaceLease `json:"agent_run_leases"`
	Projects []struct {
		ID       string              `json:"id"`
		Revision int64               `json:"revision"`
		Run      struct{ ID string } `json:"agent_run"`
	} `json:"projects"`
}

func (s *CanvasAgentService) pollCanvas(ctx context.Context, owner string, group *canvasProgressObserver) {
	defer s.wg.Done()
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	key := canvasWorkspaceName(owner)
	store := s.canvas.runtimeStore
	var version string
	var manifest canvasProgressManifest
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		readCtx, cancel := context.WithTimeout(ctx, time.Duration(taskStorageTimeout.Load()))
		v, err := store.JSONDocumentVersion(readCtx, key)
		if err == nil && v != version {
			var next canvasProgressManifest
			v, err = store.ReadVersionedJSON(readCtx, key, &next)
			if err == nil {
				version, manifest = v, next
			}
		}
		cancel()
		if err != nil {
			continue
		}
		s.mu.Lock()
		if ctx.Err() != nil {
			s.mu.Unlock()
			return
		}
		now := time.Now().UnixMilli()
		for id, watch := range group.projects {
			if watch.runID == "" {
				continue
			}
			var currentID string
			var revision int64
			for _, project := range manifest.Projects {
				if project.ID == id {
					currentID, revision = project.Run.ID, project.Revision
					break
				}
			}
			// The public state stays running until the lease is released or expires.
			ended := manifest.Leases[id].ExpiresAt <= now || currentID != watch.runID
			if ended || revision != watch.revision {
				watch.revision = revision
				if ended {
					watch.runID = ""
				}
				s.execution.notifyProgress("canvas/" + agentKey(owner, id))
			}
		}
		s.mu.Unlock()
	}
}
