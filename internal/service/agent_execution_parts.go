package service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"
)

// Small values stay inline. Each execution owns at most three child rows.
// Content hashes bind the rows to their checkpoint across crashes and takeovers.
const executionInlineLimit = 64 << 10

func (s *AgentExecutionService) readExecutionPart(key, field, ref string, raw *json.RawMessage) error {
	if ref == "" || len(*raw) > 0 {
		return nil
	}
	var data json.RawMessage
	v, err := readAgentDocument(s.store, key+"/"+field, &data)
	if err != nil {
		return err
	}
	if v == "" || fmt.Sprintf("%x", sha256.Sum256(data)) != ref {
		return errors.New("Agent 任务正文缺失或版本已变化")
	}
	*raw = data
	return nil
}

// BindDocument shares the immutable input body when the task was uploaded.
// A fetched document gets its own digest-checked part on the first save.
// Subsequent pages belong to the changing business snapshot.
func (w *AgentExecutionWorker) BindDocument(upload, fetched string) (string, error) {
	if w.permit.document != "" {
		return w.permit.document, nil
	}
	if ref := w.record.DocumentRef; ref != "" {
		var raw json.RawMessage
		if err := w.service.readExecutionPart(agentExecutionPath(w.identity, w.ID()), "document", ref, &raw); err != nil {
			return "", err
		}
		if err := json.Unmarshal(raw, &w.permit.document); err != nil {
			return "", err
		}
	} else if len(upload) > executionInlineLimit {
		w.permit.document = upload
	} else if len(fetched) > executionInlineLimit {
		raw, err := json.Marshal(fetched)
		if err != nil {
			return "", err
		}
		w.record.document = raw
		w.permit.document = fetched
	}
	return w.permit.document, nil
}

func (s *AgentExecutionService) save(key string, r *agentExecutionRecord, reason string) error {
	next := *r
	// Keep unloaded references on lifecycle writes. Only a supplied value
	// may replace the part or move it back into the main document.
	var parts map[string]json.RawMessage
	stage := func(field string, raw *json.RawMessage, ref *string) {
		if len(*raw) == 0 {
			return
		}
		var digest string
		var body json.RawMessage
		if len(*raw) > executionInlineLimit {
			digest = fmt.Sprintf("%x", sha256.Sum256(*raw))
			body, *raw = *raw, nil
		}
		if *ref == digest {
			return
		}
		if parts == nil {
			parts = make(map[string]json.RawMessage)
		}
		parts[field] = body
		*ref = digest
	}
	stage("input", &next.Input, &next.InputRef)
	stage("data", &next.Data, &next.DataRef)
	stage("document", &next.document, &next.DocumentRef)
	data, err := json.Marshal(&next)
	if err != nil {
		return err
	}
	if len(parts) == 0 {
		err = writeAgentDocument(s.store, key, &next.version, data)
	} else {
		ctx, cancel := context.WithTimeout(context.Background(), time.Duration(taskStorageTimeout.Load()))
		defer cancel()
		next.version, err = s.store.WriteVersionedJSONWithParts(ctx, key, r.version, data, parts)
	}
	if err != nil {
		return err
	}
	r.version = next.version
	r.document, r.DocumentRef = next.document, next.DocumentRef
	r.Input, r.InputRef = next.Input, next.InputRef
	r.Data, r.DataRef = next.Data, next.DataRef
	slog.Debug("Agent checkpoint committed", "domain", r.Domain, "reason", reason, "document_bytes", len(data),
		"body_bytes", len(parts["document"]), "input_bytes", len(parts["input"]), "data_bytes", len(parts["data"]))
	return nil
}
