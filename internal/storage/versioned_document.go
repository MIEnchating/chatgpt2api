package storage

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// VersionedDocumentBackend keeps the compare-and-swap token with the caller.
// Empty versions denote missing rows. No payload is retained after the operation.
type VersionedDocumentBackend interface {
	JSONDocumentVersion(context.Context, string) (string, error)
	TouchVersionedJSON(context.Context, string, string) (string, error)
	ReadVersionedJSON(context.Context, string, any) (string, error)
	WriteVersionedJSONWithParts(context.Context, string, string, json.RawMessage, map[string]json.RawMessage) (string, error)
	WriteVersionedJSON(context.Context, string, string, json.RawMessage) (string, error)
	CreateIndexedJSON(context.Context, string, json.RawMessage, string, any) (string, error)
}

func (b *DatabaseBackend) ReadVersionedJSON(ctx context.Context, name string, target any) (string, error) {
	rel, err := cleanDocumentName(name)
	if err != nil {
		return "", err
	}
	row, err := b.readJSONDocumentSnapshot(ctx, rel)
	if err != nil || !row.Exists {
		return "", err
	}
	if row.UpdatedAt == "" {
		return "", errors.New("missing document version")
	}
	if err = json.Unmarshal([]byte(row.Data), target); err != nil {
		return "", err
	}
	return row.UpdatedAt, nil
}

func (b *DatabaseBackend) WriteVersionedJSON(ctx context.Context, name, previous string, data json.RawMessage) (string, error) {
	rel, err := cleanDocumentName(name)
	if err != nil {
		return "", err
	}
	if !json.Valid(data) {
		return "", errors.New("invalid JSON document")
	}
	version := nextJSONDocumentUpdatedAt(previous)
	if previous == "" {
		tx, err := b.db.BeginTx(ctx, nil)
		if err != nil {
			return "", err
		}
		defer tx.Rollback()
		if err = b.applyJSONDocument(ctx, tx, rel, jsonDocumentSnapshot{}, string(data), version); err != nil {
			return "", err
		}
		if err = tx.Commit(); err != nil {
			return "", err
		}
		return version, nil
	}
	return b.updateVersionedJSON(ctx, b.db, rel, previous, version, data)
}

func (b *DatabaseBackend) JSONDocumentVersion(ctx context.Context, name string) (string, error) {
	rel, err := cleanDocumentName(name)
	if err != nil {
		return "", err
	}
	var version string
	err = b.db.QueryRowContext(ctx, "SELECT updated_at FROM json_documents WHERE name = "+b.placeholder(1), rel).Scan(&version)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return version, err
}

// TouchVersionedJSON renews ownership without sending the checkpoint body.
func (b *DatabaseBackend) TouchVersionedJSON(ctx context.Context, name, previous string) (string, error) {
	rel, err := cleanDocumentName(name)
	if err != nil {
		return "", err
	}
	if previous == "" {
		return "", errors.New("missing document version")
	}
	return b.updateVersionedJSON(ctx, b.db, rel, previous, nextJSONDocumentUpdatedAt(previous), nil)
}

// WriteVersionedJSONWithParts changes the checkpoint and its private child
// documents atomically. A nil value removes a previously referenced child.
func (b *DatabaseBackend) WriteVersionedJSONWithParts(ctx context.Context, name, previous string, data json.RawMessage, parts map[string]json.RawMessage) (string, error) {
	rel, err := cleanDocumentName(name)
	if err != nil {
		return "", err
	}
	if previous == "" || !json.Valid(data) {
		return "", errors.New("invalid versioned parent")
	}
	tx, err := b.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	version, err := b.updateVersionedJSON(ctx, tx, rel, previous, nextJSONDocumentUpdatedAt(previous), data)
	if err != nil {
		return "", err
	}
	for suffix, body := range parts {
		child := rel + "/" + suffix
		if clean, err := cleanDocumentName(child); err != nil || clean != child || strings.TrimSpace(suffix) != suffix || strings.ContainsAny(suffix, "/\\") || body != nil && !json.Valid(body) {
			return "", errors.New("invalid document part")
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM json_documents WHERE name = "+b.placeholder(1), child); err != nil {
			return "", err
		}
		if body != nil {
			if err = b.applyJSONDocument(ctx, tx, child, jsonDocumentSnapshot{}, string(body), version); err != nil {
				return "", err
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return "", err
	}
	return version, nil
}

type documentExecutor interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}

func (b *DatabaseBackend) updateVersionedJSON(ctx context.Context, executor documentExecutor, rel, previous, version string, data json.RawMessage) (string, error) {
	query := "UPDATE json_documents SET updated_at = " + b.placeholder(1)
	args := []any{version}
	if data != nil {
		query += ", data = " + b.placeholder(2)
		args = append(args, string(data))
	}
	query += " WHERE name = " + b.placeholder(len(args)+1)
	if b.driver == "mysql" {
		query += " AND BINARY updated_at = BINARY ?"
	} else {
		query += " AND updated_at = " + b.placeholder(len(args)+2)
	}
	result, err := executor.ExecContext(ctx, query, append(args, rel, previous)...)
	if err != nil {
		return "", err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return "", err
	}
	if affected != 1 {
		return "", fmt.Errorf("%w: update json_documents row %q", ErrConcurrentRowUpdate, rel)
	}
	return version, nil
}

// CreateIndexedJSON moves the latest pointer only if a new document is inserted.
func (b *DatabaseBackend) CreateIndexedJSON(ctx context.Context, name string, data json.RawMessage, indexName string, index any) (string, error) {
	rel, err := cleanDocumentName(name)
	if err != nil {
		return "", err
	}
	key, err := cleanDocumentName(indexName)
	if err != nil {
		return "", err
	}
	if rel == key || !json.Valid(data) {
		return "", errors.New("invalid indexed document")
	}
	pointer, err := json.Marshal(index)
	if err != nil {
		return "", err
	}
	tx, err := b.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	version := nextJSONDocumentUpdatedAt("")
	if err = b.applyJSONDocument(ctx, tx, rel, jsonDocumentSnapshot{}, string(data), version); err != nil {
		return "", err
	}
	query := "INSERT INTO json_documents (name,data,updated_at) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at"
	switch b.driver {
	case "postgres":
		query = "INSERT INTO json_documents (name,data,updated_at) VALUES ($1,$2,$3) ON CONFLICT(name) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at"
	case "mysql":
		query = "INSERT INTO json_documents (name,data,updated_at) VALUES (?,?,?) AS incoming ON DUPLICATE KEY UPDATE data=incoming.data, updated_at=incoming.updated_at"
	}
	if _, err = tx.ExecContext(ctx, query, key, string(pointer), version); err != nil {
		return "", err
	}
	if err = tx.Commit(); err != nil {
		return "", err
	}
	return version, nil
}
