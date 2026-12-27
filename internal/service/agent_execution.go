package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"reflect"
	"strings"
	"sync"
	"time"

	"chatgpt2api/internal/storage"
	"chatgpt2api/internal/util"
)

var ErrAgentExecutionNotFound = errors.New("Agent 任务不存在")

// AgentExecution is the public projection; inputs, SDK state and tool receipts stay private.
type AgentExecution struct {
	ID           string           `json:"id"`
	Domain       string           `json:"domain"`
	Status       string           `json:"status"`
	Error        string           `json:"error,omitempty"`
	UpdatedAt    string           `json:"updatedAt"`
	ModelRetryAt string           `json:"modelRetryAt,omitempty"`
	Events       []map[string]any `json:"events"`
	Result       any              `json:"result,omitempty"`
}
type agentExecutionRecord struct {
	version    string
	document   json.RawMessage
	LeaseID    string `json:"leaseId,omitempty"`
	ResumeFrom string `json:"resumeFrom,omitempty"`
	AgentExecution
	Input       json.RawMessage           `json:"input,omitempty"`
	DocumentRef string                    `json:"documentRef,omitempty"`
	InputRef    string                    `json:"inputRef,omitempty"`
	DataRef     string                    `json:"dataRef,omitempty"`
	Data        json.RawMessage           `json:"data,omitempty"`
	SDK         AgentSDKSession           `json:"sdk"`
	Receipts    map[string]map[string]any `json:"receipts"`
	Answers     map[string]string         `json:"answers,omitempty"`
}
type AgentExecutionHandler func(context.Context, Identity, *AgentExecutionWorker) error

type AgentExecutionService struct {
	scheduler   *agentScheduler
	preparation *agentScheduler
	mu          sync.Mutex
	ctx         context.Context
	cancel      context.CancelFunc
	store       storage.VersionedDocumentBackend
	locks       keyedMutex
	remote      map[string]*remoteExecution
	handlers    map[string]AgentExecutionHandler
	active      map[string]*activeExecution
	watchers    map[string]map[chan struct{}]struct{}
	wg          sync.WaitGroup
	closed      bool
}

type activeExecution struct {
	cancel context.CancelFunc
	public []byte
}

func NewAgentExecutionService(ctx context.Context, store storage.Backend) *AgentExecutionService {
	ctx, cancel := context.WithCancel(ctx)
	documents, _ := store.(storage.VersionedDocumentBackend)
	return &AgentExecutionService{
		ctx: ctx, cancel: cancel, store: documents,
		scheduler:   newAgentScheduler(),
		preparation: newAgentScheduler(),
		handlers:    map[string]AgentExecutionHandler{},
		active:      map[string]*activeExecution{},
		remote:      map[string]*remoteExecution{},
		watchers:    map[string]map[chan struct{}]struct{}{},
	}
}

func (s *AgentExecutionService) running(key string) *activeExecution {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.active[key]
}

// WatchProgress subscribes to changes for one owned run. Subscribe before reading the first snapshot.
func (s *AgentExecutionService) WatchProgress(identity Identity, id string) (<-chan struct{}, func()) {
	return s.watchProgress(agentExecutionPath(identity, id))
}

func (s *AgentExecutionService) watchProgress(key string) (<-chan struct{}, func()) {
	changed := make(chan struct{}, 1)
	s.mu.Lock()
	if s.watchers[key] == nil {
		s.watchers[key] = make(map[chan struct{}]struct{})
	}
	s.watchers[key][changed] = struct{}{}
	s.mu.Unlock()
	return changed, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.watchers[key], changed)
		if len(s.watchers[key]) == 0 {
			delete(s.watchers, key)
			s.forgetRemoteLocked(key)
		}
	}
}

func (s *AgentExecutionService) notifyProgress(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.notifyProgressLocked(key)
}

func (s *AgentExecutionService) notifyProgressLocked(key string) {
	for changed := range s.watchers[key] {
		select {
		case changed <- struct{}{}:
		default:
		}
	}
}

func (s *AgentExecutionService) Register(domain string, handler AgentExecutionHandler) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.handlers[domain] = handler
}
func (s *AgentExecutionService) Close() {
	s.mu.Lock()
	s.closed = true
	s.cancel()
	s.mu.Unlock()
	s.wg.Wait()
}
func agentExecutionPath(identity Identity, id string) string {
	hash := sha256.Sum256([]byte(canvasAgentOwner(identity) + "\x00" + id))
	return fmt.Sprintf("agent_executions/%x.json", hash)
}
func agentExecutionLatestPath(identity Identity, domain string) string {
	hash := sha256.Sum256([]byte(canvasAgentOwner(identity) + "\x00" + domain))
	return fmt.Sprintf("agent_execution_indexes/%x.json", hash)
}
func (s *AgentExecutionService) load(identity Identity, id string) (*agentExecutionRecord, error) {
	record := &agentExecutionRecord{}
	version, err := readAgentDocument(s.store, agentExecutionPath(identity, id), record)
	if err != nil {
		return nil, err
	}
	if version == "" || record.ID != id {
		return nil, ErrAgentExecutionNotFound
	}
	record.version = version
	return record, nil
}

// Reading a remote or expired run must never change its checkpoint.
func (s *AgentExecutionService) reconcile(key string, record *agentExecutionRecord) AgentExecution {
	if record.Status == "running" && s.running(key) == nil && !record.liveLease() {
		record.interrupt()
	}
	return record.AgentExecution
}

func (s *AgentExecutionService) Snapshot(identity Identity, id, domain string) (AgentExecution, error) {
	if id == "" {
		var pointer struct {
			ID string `json:"id"`
		}
		if _, err := readAgentDocument(s.store, agentExecutionLatestPath(identity, domain), &pointer); err != nil {
			return AgentExecution{}, err
		}
		id = pointer.ID
		if id == "" {
			return AgentExecution{}, ErrAgentExecutionNotFound
		}
	}
	key := agentExecutionPath(identity, id)
	defer s.locks.lock(key)()
	s.mu.Lock()
	active, remote := s.active[key], s.remote[key]
	s.mu.Unlock()
	var data []byte
	if active != nil {
		data = active.public
	} else if remote != nil {
		data = remote.public
	}
	var public AgentExecution
	if data != nil {
		if err := json.Unmarshal(data, &public); err != nil {
			return AgentExecution{}, err
		}
		if active != nil {
			public.Status = "running"
		}
	} else {
		// Decode only the public fields and lease, never the SDK transcript or receipts.
		var view struct {
			AgentExecution
			LeaseID string `json:"leaseId"`
		}
		version, err := readAgentDocument(s.store, key, &view)
		if err != nil {
			return AgentExecution{}, err
		}
		if version == "" || view.ID != id {
			if version == "" {
				s.observeRemote(key, "", nil)
			}
			return AgentExecution{}, ErrAgentExecutionNotFound
		}
		record := &agentExecutionRecord{AgentExecution: view.AgentExecution, LeaseID: view.LeaseID, version: version}
		public = s.reconcile(key, record)
		s.observeRemote(key, version, &public)
	}
	if domain != "" && public.Domain != domain {
		return AgentExecution{}, ErrAgentExecutionNotFound
	}
	return public, nil
}

func (s *AgentExecutionService) Start(identity Identity, id, domain string, input any) (AgentExecution, error) {
	if strings.TrimSpace(id) == "" || len(id) > 128 {
		return AgentExecution{}, errors.New("无效的 Agent 任务")
	}
	key := agentExecutionPath(identity, id)
	defer s.locks.lock(key)()
	s.mu.Lock()
	closed, handler := s.closed, s.handlers[domain]
	s.mu.Unlock()
	if closed {
		return AgentExecution{}, errors.New("Agent 服务已停止")
	}
	if handler == nil {
		return AgentExecution{}, errors.New("Agent 业务不可用")
	}
	encoded, err := json.Marshal(input)
	if err != nil {
		return AgentExecution{}, err
	}
	index := agentExecutionLatestPath(identity, domain)
	if existing, err := s.load(identity, id); err == nil {
		return s.matchStart(key, index, existing, domain, encoded)
	} else if !errors.Is(err, ErrAgentExecutionNotFound) {
		return AgentExecution{}, err
	}
	slot, err := s.admitExecution(identity, domain)
	if err != nil {
		return AgentExecution{}, err
	}
	record := &agentExecutionRecord{
		AgentExecution: AgentExecution{ID: id, Domain: domain, Events: []map[string]any{}},
		Input:          encoded, SDK: AgentSDKSession{Items: []map[string]any{}}, Receipts: map[string]map[string]any{},
	}
	record.beginAttempt(slot)
	data, err := json.Marshal(record)
	if err != nil {
		slot.release()
		return AgentExecution{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(taskStorageTimeout.Load()))
	defer cancel()
	record.version, err = s.store.CreateIndexedJSON(ctx, key, data, index, map[string]string{"id": id})
	if err != nil {
		slot.release()
		if errors.Is(err, storage.ErrConcurrentRowUpdate) {
			existing, loadErr := s.load(identity, id)
			if loadErr != nil {
				return AgentExecution{}, loadErr
			}
			return s.matchStart(key, index, existing, domain, encoded)
		}
		s.abandon(identity, record)
		return AgentExecution{}, err
	}
	return s.launch(identity, record, slot)
}

func (s *AgentExecutionService) matchStart(key, index string, existing *agentExecutionRecord, domain string, encoded json.RawMessage) (AgentExecution, error) {
	if existing.Domain != domain {
		return AgentExecution{}, errors.New("任务 ID 已用于其他业务")
	}
	if err := s.readExecutionPart(key, "input", existing.InputRef, &existing.Input); err != nil {
		return AgentExecution{}, err
	}
	var original, incoming any
	if util.DecodeJSON(bytes.NewReader(existing.Input), &original) != nil || util.DecodeJSON(bytes.NewReader(encoded), &incoming) != nil || !reflect.DeepEqual(original, incoming) {
		return AgentExecution{}, errors.New("任务 ID 已用于不同输入")
	}
	// Repair an orphaned legacy pointer without replacing a newer run.
	var latest struct{ ID string }
	if v, err := readAgentDocument(s.store, index, &latest); err != nil {
		return AgentExecution{}, err
	} else if v == "" {
		pointer, _ := json.Marshal(map[string]string{"id": existing.ID})
		if err = writeAgentDocument(s.store, index, &v, pointer); err != nil && !errors.Is(err, storage.ErrConcurrentRowUpdate) {
			return AgentExecution{}, err
		}
	}
	return s.reconcile(key, existing), nil
}

func (s *AgentExecutionService) admitExecution(identity Identity, domain string) (*agentSlot, error) {
	queue := s.scheduler
	if domain == "video_contract" {
		queue = s.preparation
	}
	return queue.reserve(canvasAgentOwner(identity), false)
}

type agentAnswer struct {
	CallID string
	Text   string
}

var ErrAgentResumeConflict = errors.New("任务状态已经变化，请重新读取任务")

var ErrAgentAnswerConflict = errors.New("无法提交回答")

func (s *AgentExecutionService) Resume(identity Identity, id string) (AgentExecution, error) {
	return s.resume(identity, id, nil)
}

// AnswerQuestion commits the answer and its new execution lease in one CAS.
func (s *AgentExecutionService) AnswerQuestion(identity Identity, id, callID, answer string) (AgentExecution, error) {
	return s.resume(identity, id, &agentAnswer{CallID: callID, Text: answer})
}

func (s *AgentExecutionService) resume(identity Identity, id string, answer *agentAnswer) (AgentExecution, error) {
	key := agentExecutionPath(identity, id)
	defer s.locks.lock(key)()
	record, err := s.load(identity, id)
	if err != nil {
		return AgentExecution{}, err
	}
	s.mu.Lock()
	closed, handler := s.closed, s.handlers[record.Domain]
	s.mu.Unlock()
	if closed {
		return AgentExecution{}, errors.New("Agent 服务已停止")
	}
	if answer != nil {
		if previous, ok := record.Answers[answer.CallID]; ok {
			if previous != answer.Text {
				return AgentExecution{}, fmt.Errorf("%w: 此问题已经回答", ErrAgentAnswerConflict)
			}
			// A receipt may record only intent, or the response but not the next checkpoint.
			interrupted := record.Status == "interrupted" || record.Status == "running" && !record.liveLease()
			if !interrupted || !record.pendingQuestion(answer.CallID) {
				return s.reconcile(key, record), nil
			}
		} else if s.running(key) != nil {
			return AgentExecution{}, ErrAgentAnswerConflict
		} else if err := record.acceptAnswer(*answer); err != nil {
			return AgentExecution{}, fmt.Errorf("%w: %v", ErrAgentAnswerConflict, err)
		}
	}
	if s.running(key) != nil || record.liveLease() || record.Status == "success" {
		return record.AgentExecution, nil
	}
	if handler == nil {
		return AgentExecution{}, errors.New("Agent 业务不可用")
	}
	if retryAt, err := time.Parse(time.RFC3339Nano, record.ModelRetryAt); err == nil {
		if time.Now().Before(retryAt) {
			return record.AgentExecution, fmt.Errorf("上游要求延后重试，请在 %s 后继续", retryAt.UTC().Format(time.RFC3339Nano))
		}
		if record.Status == "waiting" {
			record.SDK.RetryWaitMS = 0
		}
		record.ModelRetryAt = ""
	}
	slot, err := s.admitExecution(identity, record.Domain)
	if err != nil {
		return AgentExecution{}, err
	}
	record.ResumeFrom = record.version
	record.beginAttempt(slot)
	if err = s.save(key, record, "resume"); err != nil {
		slot.release()
		if errors.Is(err, storage.ErrConcurrentRowUpdate) {
			latest, loadErr := s.load(identity, id)
			if loadErr != nil {
				return AgentExecution{}, loadErr
			}
			if answer != nil && latest.Answers[answer.CallID] != answer.Text {
				return AgentExecution{}, ErrAgentAnswerConflict
			}
			// Only coalesce contenders for this exact transition. A cancellation,
			// renewal or later attempt must not acknowledge an unrelated request.
			if latest.ResumeFrom == record.ResumeFrom && latest.Domain == record.Domain && latest.Status != "cancelled" && maps.Equal(latest.Answers, record.Answers) {
				return s.reconcile(key, latest), nil
			}
			return AgentExecution{}, ErrAgentResumeConflict
		}
		s.abandon(identity, record)
		return AgentExecution{}, err
	}
	return s.launch(identity, record, slot)
}

func (record *agentExecutionRecord) acceptAnswer(input agentAnswer) error {
	callID, answer := input.CallID, input.Text
	if record.Domain != "studio" || record.Status != "waiting" || strings.TrimSpace(callID) == "" {
		return errors.New("任务当前没有等待回答的问题")
	}
	if strings.TrimSpace(answer) == "" || len(answer) > 12000 {
		return errors.New("无效的问题回答")
	}
	if !record.pendingQuestion(callID) {
		return errors.New("问题已变化，请重新读取任务")
	}
	if record.Answers == nil {
		record.Answers = map[string]string{}
	}
	record.Answers[callID] = answer
	return nil
}

func (record *agentExecutionRecord) pendingQuestion(callID string) bool {
	var state struct {
		Pending []struct {
			ID       string `json:"id"`
			Function struct {
				Name string `json:"name"`
			} `json:"function"`
		} `json:"pending"`
	}
	return json.Unmarshal([]byte(record.SDK.State), &state) == nil && len(state.Pending) > 0 &&
		state.Pending[0].ID == callID && state.Pending[0].Function.Name == "ask_user_question"
}

func (w *AgentExecutionWorker) QuestionAnswer(callID string) string { return w.record.Answers[callID] }
func (s *AgentExecutionService) Stop(identity Identity, id string) error {
	key := agentExecutionPath(identity, id)
	defer s.locks.lock(key)()
	if active := s.running(key); active != nil {
		active.cancel()
		return nil
	}
	record, err := s.load(identity, id)
	if err != nil {
		return err
	}
	if record.Status != "success" {
		record.Status = "cancelled"
		record.UpdatedAt = util.NowISO()
		if err := s.save(key, record, "stop"); err != nil {
			return err
		}
		s.mu.Lock()
		s.forgetRemoteLocked(key)
		s.notifyProgressLocked(key)
		s.mu.Unlock()
	}
	return nil
}
func (s *AgentExecutionService) launch(identity Identity, record *agentExecutionRecord, slot *agentSlot) (AgentExecution, error) {
	launched := false
	defer func() {
		if !launched {
			slot.release()
			s.abandon(identity, record)
		}
	}()
	key := agentExecutionPath(identity, record.ID)
	public, err := json.Marshal(record.AgentExecution)
	if err != nil {
		return AgentExecution{}, err
	}
	var projection AgentExecution
	if err = json.Unmarshal(public, &projection); err != nil {
		return AgentExecution{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return AgentExecution{}, errors.New("Agent 服务已停止")
	}
	handler := s.handlers[record.Domain]
	ctx, cancel := context.WithCancelCause(s.ctx)
	s.forgetRemoteLocked(key)
	s.active[key] = &activeExecution{cancel: func() { cancel(context.Canceled) }, public: public}
	s.notifyProgressLocked(key)
	s.wg.Add(1)
	launched = true
	go func() {
		defer s.wg.Done()
		defer cancel(nil)
		defer func() {
			defer s.locks.lock(key)()
			s.mu.Lock()
			delete(s.active, key)
			s.notifyProgressLocked(key)
			s.mu.Unlock()
		}()
		worker := &AgentExecutionWorker{service: s, identity: identity, record: record}
		defer func() {
			if worker.persistenceError != nil || worker.leaseErr != nil {
				s.abandon(identity, record)
			}
		}()
		worker.permit.checkDispatch = worker.CheckDispatch
		stopRenewal := worker.maintainLease(ctx, cancel, key)
		defer stopRenewal()
		worker.permit.reserved = slot
		defer worker.permit.close()
		err := func() (err error) {
			defer func() {
				if recover() != nil {
					slog.Error("Agent handler panicked", "run_id", record.ID)
					err = errors.New("Agent 执行异常中断")
				}
			}()
			if err = worker.permit.enter(ctx, s.ctx, nil); err != nil {
				return err
			}
			if slot.scheduler == s.preparation {
				worker.preparationStarted = time.Now()
				defer worker.endPreparation()
			}
			return handler(ctx, identity, worker)
		}()
		if errors.Is(err, errAgentLeaseLost) || errors.Is(context.Cause(ctx), errAgentLeaseLost) {
			return
		}
		if err != nil {
			record.Status = "error"
			record.Error = err.Error()
			if ctx.Err() != nil {
				record.Status = "cancelled"
				if s.ctx.Err() != nil {
					record.Status = "interrupted"
				}
			}
		} else if record.Status == "running" {
			record.Status = "waiting"
			record.Error = "任务尚未通过完成验收，可以继续。"
		} else {
			// Finish, approval pauses and deferred retries already committed their state.
			return
		}
		if saveErr := worker.Save(); saveErr != nil {
			slog.Error("Agent progress persistence failed", "run_id", record.ID, "error", saveErr)
		}
	}()
	return projection, nil
}

// AgentExecutionWorker is owned by one server-side execution, independent of HTTP observers.
type AgentExecutionWorker struct {
	service  *AgentExecutionService
	identity Identity
	record   *agentExecutionRecord

	leaseMu            sync.Mutex
	leaseErr           error
	leaseEnded         bool
	persistenceError   error
	progressStage      string
	lastProgress       time.Time
	pendingProgress    bool
	modelAttempt       map[string]any
	permit             agentPermit
	preparationStarted time.Time
}

// A service shutdown preserves paid media tasks for recovery.
func (w *AgentExecutionWorker) CancelledByUser(ctx context.Context) bool {
	return ctx.Err() != nil && w.service.ctx.Err() == nil && !errors.Is(context.Cause(ctx), errAgentLeaseLost)
}

func (w *AgentExecutionWorker) ID() string { return w.record.ID }

func (w *AgentExecutionWorker) Input(target any) error {
	if err := w.service.readExecutionPart(agentExecutionPath(w.identity, w.ID()), "input", w.record.InputRef, &w.record.Input); err != nil {
		return err
	}
	return json.Unmarshal(w.record.Input, target)
}
func (w *AgentExecutionWorker) Restore(target any) error {
	if err := w.service.readExecutionPart(agentExecutionPath(w.identity, w.ID()), "data", w.record.DataRef, &w.record.Data); err != nil {
		return err
	}
	if len(w.record.Data) == 0 {
		return nil
	}
	return json.Unmarshal(w.record.Data, target)
}
func (w *AgentExecutionWorker) SetData(value any) error {
	data, err := json.Marshal(value)
	if err == nil {
		w.record.Data = data
	}
	return err
}
func (w *AgentExecutionWorker) SetResult(value any) { w.record.Result = value }

// Finish commits the result of a validated execution, including structured
// inputs that need no model turn.
func (w *AgentExecutionWorker) Finish(waiting bool) error {
	if !waiting && w.record.Result == nil {
		return errors.New("任务尚未通过业务验收")
	}
	if err := w.record.SDK.retainCompactedContext(true); err != nil {
		return err
	}
	w.record.SDK.State = ""
	w.record.SDK.RetryWaitMS = 0
	w.record.ModelRetryAt = ""
	w.record.Status = "success"
	if waiting {
		w.record.Status = "waiting"
	}
	return w.persist("finish")
}

func (w *AgentExecutionWorker) Save() error {
	return w.persist("state")
}

func (w *AgentExecutionWorker) persist(reason string) error {
	if w.persistenceError != nil {
		return w.persistenceError
	}
	w.leaseMu.Lock()
	defer w.leaseMu.Unlock()
	if w.leaseErr != nil || !liveAgentVersion(w.record.version) {
		w.persistenceError = fmt.Errorf("%w: %w", ErrAgentProgressPersistence, errAgentLeaseLost)
		return w.persistenceError
	}
	w.pendingProgress = false
	w.record.UpdatedAt = util.NowISO()
	key := agentExecutionPath(w.identity, w.record.ID)
	err := w.service.save(key, w.record, reason)
	if err != nil {
		w.persistenceError = fmt.Errorf("%w: %w", ErrAgentProgressPersistence, err)
		return w.persistenceError
	}
	w.leaseEnded = w.record.Status != "running"
	public, err := json.Marshal(w.record.AgentExecution)
	if err != nil {
		return err
	}
	s := w.service
	s.mu.Lock()
	if active := s.active[key]; active != nil {
		s.active[key] = &activeExecution{cancel: active.cancel, public: public}
	}
	s.mu.Unlock()
	return nil
}

// SaveProgress publishes a change only after it has reached storage.
func (w *AgentExecutionWorker) SaveProgress() error {
	if err := w.persist("progress"); err != nil {
		return err
	}
	s := w.service
	s.notifyProgress(agentExecutionPath(w.identity, w.record.ID))
	return nil
}

func (r *agentExecutionRecord) beginAttempt(slot *agentSlot) {
	r.LeaseID = util.NewUUID()
	r.Status = "running"
	r.Error = ""
	r.UpdatedAt = util.NowISO()
	if slot.waiting {
		r.appendEvent(map[string]any{"stage": "queued", "message": "正在排队等待 Agent 执行"})
	}
}

func (r *agentExecutionRecord) appendEvent(event map[string]any) {
	sequence := 1
	if len(r.Events) > 0 {
		sequence = util.ToInt(r.Events[len(r.Events)-1]["sequence"], 0) + 1
	}
	event["sequence"] = sequence
	r.Events = append(r.Events, event)
	// Bound event payloads separately from the SDK's authoritative history.
	if len(r.Events) > 160 {
		r.Events = r.Events[len(r.Events)-160:]
	}
}

func (w *AgentExecutionWorker) Event(event map[string]any) error {
	// Only replace transient samples. Business events, tool receipts and
	// transitions commit immediately, including the last pending sample.
	stage, _ := event["stage"].(string)
	sample := stage == "reading" && len(event) == 2 && event["message"] != nil ||
		stage == "receiving" && util.ToInt(event["received_characters"], 0) > 0 && event["result"] == nil && event["taskId"] == nil
	if !sample {
		stage = ""
	}
	if stage != "" && stage == w.progressStage && w.pendingProgress {
		w.record.Events = w.record.Events[:len(w.record.Events)-1]
	}
	deferSample := stage != "" && stage == w.progressStage && time.Since(w.lastProgress) < 500*time.Millisecond
	w.progressStage = stage
	if len(w.modelAttempt) > 0 {
		event["modelAttempt"] = w.modelAttempt
	}
	w.record.appendEvent(event)
	if deferSample {
		w.pendingProgress = true
		return nil
	}
	w.lastProgress = time.Now()
	return w.SaveProgress()
}
func (w *AgentExecutionWorker) endPreparation() {
	if !w.preparationStarted.IsZero() {
		slog.Info("Agent document preparation", "domain", w.record.Domain, "preparation_queue_ms", w.permit.queueTime.Milliseconds(), "preparation_ms", time.Since(w.preparationStarted).Milliseconds())
		w.preparationStarted = time.Time{}
	}
}

func (w *AgentExecutionWorker) Run(ctx context.Context, config map[string]any, business func(string, map[string]any) (any, error)) error {
	if w.record.Domain == "video_contract" && w.permit.document == "" {
		var prompt string
		if input := util.AsMapSlice(config["input"]); len(input) > 0 && input[0]["role"] == "user" {
			prompt, _ = input[0]["content"].(string)
		}
		if _, err := w.BindDocument("", prompt); err != nil {
			return err
		}
	}
	config["sessionId"] = agentExecutionPath(w.identity, w.record.ID)
	config["preserveRetryCheckpoint"] = true
	config["retryWaitMs"] = w.record.SDK.RetryWaitMS
	if len(w.record.SDK.Items) > 0 || w.record.SDK.State != "" {
		delete(config, "inputProtocol")
		config["input"] = []map[string]any{}
	}
	if len(w.record.SDK.ModelContext) > 0 {
		config["modelContext"] = w.record.SDK.ModelContext
	}
	if w.record.SDK.State != "" {
		config["state"] = w.record.SDK.State
		config["input"] = []map[string]any{}
		var state struct {
			Pending []struct {
				ID string `json:"id"`
			} `json:"pending"`
		}
		if json.Unmarshal([]byte(w.record.SDK.State), &state) == nil && len(state.Pending) > 0 && w.record.Answers[state.Pending[0].ID] != "" {
			config["answerCallId"] = state.Pending[0].ID
		}
	}
	w.endPreparation()
	return w.permit.run(w.service, ctx, w.identity, config, func() error {
		return w.Event(map[string]any{"stage": "queued", "message": "文档已准备，正在排队等待模型"})
	}, func(method string, params map[string]any) (any, error) {
		if w.persistenceError != nil {
			return nil, w.persistenceError
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		w.modelAttempt = util.StringMap(params["diagnostic"])
		switch method {
		case "retry":
			if params["validation"] == true {
				return map[string]any{"ok": true}, w.Event(map[string]any{"stage": "retrying", "message": "模型工具格式不正确，正在纠正后继续"})
			}
			message := fmt.Sprintf("上游连接暂时中断，正在重试模型请求（%d/%d）",
				util.ToInt(params["attempt"], 1), util.ToInt(w.modelAttempt["maxAttempts"], 0)-1)
			return map[string]any{"ok": true}, w.recordModelRetry(params, "retrying", message)
		case "model":
			if w.record.ModelRetryAt != "" {
				w.record.ModelRetryAt = ""
				if err := w.Save(); err != nil {
					return nil, err
				}
			}
		case "session":
			return ApplyAgentSDKSession(&w.record.SDK, params, func(next *AgentSDKSession) error {
				previous := w.record.SDK
				w.record.SDK = *next
				err := w.persist(method)
				w.record.SDK = previous
				return err
			})
		case "checkpoint":
			w.record.SDK.State = util.Clean(params["state"])
			return map[string]any{"ok": true}, w.persist(method)
		case "memory":
			return map[string]any{"ok": true}, w.persist(method)
		case "pause":
			w.record.SDK.State = util.Clean(params["state"])
			w.record.Status = "waiting"
			return map[string]any{"ok": true}, w.persist(method)
		case "finish":
			if params["retryBudgetExceeded"] == true {
				if w.record.SDK.State == "" {
					return nil, errors.New("延后重试缺少执行检查点")
				}
				w.record.Status = "waiting"
				w.record.Error = fmt.Sprintf("等待时间超过本次自动重试预算，进度已保存。请在 %s 后继续。", util.Clean(params["retryAt"]))
				return map[string]any{"ok": true}, w.recordModelRetry(params, "retry_deferred", w.record.Error)
			}
			if err := w.Finish(params["status"] == "waiting"); err != nil {
				return nil, err
			}
			return map[string]any{"ok": true}, nil
		case "tool":
			id := util.Clean(params["id"])
			delete(params, "diagnostic")
			fingerprint := agentJSON(params)
			receipt := w.record.Receipts[id]
			if receipt == nil {
				receipt = map[string]any{"fingerprint": fingerprint}
				w.record.Receipts[id] = receipt
				if err := w.persist(method); err != nil {
					return nil, err
				}
			} else {
				if receipt["fingerprint"] != fingerprint {
					return nil, errors.New("工具调用 ID 冲突")
				}
				if receipt["done"] == true {
					return receipt["response"], nil
				}
				// Only local answer delivery and reads of previously submitted
				// studio tasks are repeatable. Never resubmit a paid operation.
				answer := params["name"] == "ask_user_question" && w.record.Answers[id] != "" && w.record.pendingQuestion(id)
				if w.record.Domain != "studio" || !answer && params["name"] != "get_generation_task" {
					return map[string]any{"result": map[string]any{"ok": false, "code": "execution_unknown", "message": "原工具未确认完成，请核对已有状态后继续。"}}, nil
				}
			}
			result, err := business(method, params)
			if err != nil {
				return nil, err
			}
			receipt["done"] = true
			receipt["response"] = result
			if err = w.persist(method); err != nil {
				return nil, err
			}
			return result, nil
		}
		return business(method, params)
	})
}

func (w *AgentExecutionWorker) recordModelRetry(params map[string]any, stage, message string) error {
	retryAt := util.Clean(params["retryAt"])
	wait, validWait := util.StrictInt(params["retryWaitMs"])
	if _, err := time.Parse(time.RFC3339Nano, retryAt); err != nil || !validWait || wait < 0 || int64(wait) > agentModelRetryBudgetMS {
		return errors.New("模型重试时间或等待预算无效")
	}
	w.record.ModelRetryAt = retryAt
	w.record.SDK.RetryWaitMS = int64(wait)
	event := map[string]any{
		"stage": stage, "message": message, "retryAt": retryAt,
		"retryDelayMs": params["delayMs"], "retryWaitMs": wait, "rateLimited": params["rateLimited"],
	}
	if code := util.Clean(params["failureCode"]); code != "" {
		event["failureCode"] = code
	}
	return w.Event(event)
}

// WaitAgentExecution observes saved state; disconnecting never cancels the worker.
func WaitAgentExecution(ctx context.Context, s *AgentExecutionService, identity Identity, id string, onProgress func(AgentExecution)) (AgentExecution, error) {
	changed, stop := s.WatchProgress(identity, id)
	defer stop()
	for {
		run, err := s.Snapshot(identity, id, "")
		if err != nil {
			return run, err
		}
		if onProgress != nil {
			onProgress(run)
		}
		if run.Status != "running" {
			if run.Status != "success" {
				return run, errors.New(firstAgentString(run.Error, "任务尚未完成，可以继续"))
			}
			return run, nil
		}
		select {
		case <-ctx.Done():
			return run, ctx.Err()
		case <-changed:
		}
	}
}
