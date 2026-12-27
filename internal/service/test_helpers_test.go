package service

import (
	"path/filepath"
	"testing"

	"chatgpt2api/internal/storage"
)

func newTestStorageBackend(t *testing.T) *storage.DatabaseBackend {
	t.Helper()
	return openTestSQLite(t, filepath.Join(t.TempDir(), "chatgpt2api.db"))
}

func newSharedTestBackends(t *testing.T) (*storage.DatabaseBackend, *storage.DatabaseBackend) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "shared.db")
	return openTestSQLite(t, path), openTestSQLite(t, path)
}

func openTestSQLite(t *testing.T, dbPath string) *storage.DatabaseBackend {
	t.Helper()
	backend, err := storage.NewDatabaseBackend("sqlite:///" + filepath.ToSlash(dbPath))
	if err != nil {
		t.Fatalf("NewDatabaseBackend() error = %v", err)
	}
	t.Cleanup(func() {
		_ = backend.Close()
	})
	return backend
}
