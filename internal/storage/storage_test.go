package storage

import (
	"context"
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	mysqlDriver "github.com/go-sql-driver/mysql"
)

type logDeleteResult struct {
	affected int64
	err      error
}

func (r logDeleteResult) LastInsertId() (int64, error) { return 0, nil }
func (r logDeleteResult) RowsAffected() (int64, error) { return r.affected, r.err }

var _ driver.Result = logDeleteResult{}

func openSQLiteStorageTestBackend(t *testing.T, path string) *DatabaseBackend {
	t.Helper()
	backend, err := NewDatabaseBackend("sqlite:///" + filepath.ToSlash(path))
	if err != nil {
		t.Fatalf("NewDatabaseBackend() error = %v", err)
	}
	t.Cleanup(func() { _ = backend.Close() })
	return backend
}

func TestDecodeJSONStringPreservesNumbersAndRejectsTrailingData(t *testing.T) {
	for _, test := range []struct {
		name string
		data string
		want any
	}{
		{"history", ` {"data":"5a6M5pW05Y6G5Y+y8J+YgA==","count":9007199254740993,"text":"完整历史😀\n<>&\u2028","optional":null} `,
			map[string]any{"data": "5a6M5pW05Y6G5Y+y8J+YgA==", "count": json.Number("9007199254740993"), "text": "完整历史😀\n<>&\u2028", "optional": nil}},
		{"array", "[1e1000, -0, true, [], {}]\n\t", []any{json.Number("1e1000"), json.Number("-0"), true, []any{}, map[string]any{}}},
		{"null", "null", nil},
		{"string", `"retained"`, "retained"},
	} {
		t.Run(test.name, func(t *testing.T) {
			got, err := decodeJSONString(test.data)
			if err != nil || !reflect.DeepEqual(got, test.want) {
				t.Fatalf("decoded value changed: got=%#v, err=%v", got, err)
			}
		})
	}
	for _, data := range []string{"", " ", `{"data":`, `{} {}`, "null true", "[] trailing", "{}\x00"} {
		if value, err := decodeJSONString(data); err == nil || value != nil {
			t.Fatalf("invalid or trailing JSON accepted: %q", data)
		}
	}
}

func BenchmarkDecodeJSONHistoryChunk(b *testing.B) {
	data := `{"data":"` + strings.Repeat("a", 87384) + `"}`
	b.SetBytes(int64(len(data)))
	b.ReportAllocs()
	for b.Loop() {
		value, err := decodeJSONString(data)
		if err != nil || len(value.(map[string]any)["data"].(string)) != 87384 {
			b.Fatal("history chunk changed", err)
		}
	}
}

func TestSQLiteConnectionSettingsSurviveReconnect(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "reconnect.db"))
	for _, reconnect := range []bool{false, true} {
		if reconnect {
			backend.db.SetMaxIdleConns(0)
			backend.db.SetMaxIdleConns(1)
		}
		connection, err := backend.db.Conn(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		for pragma, want := range map[string]int{"busy_timeout": 5000, "foreign_keys": 1, "synchronous": 1, "temp_store": 2} {
			var got int
			if err := connection.QueryRowContext(context.Background(), "PRAGMA "+pragma).Scan(&got); err != nil {
				t.Error(err)
			} else if got != want {
				t.Errorf("reconnect=%v: %s = %d, want %d", reconnect, pragma, got, want)
			}
		}
		if err := connection.Close(); err != nil {
			t.Fatal(err)
		}
	}
}

func TestDatabaseBackendDiagnosticsRedactURLSecrets(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "diagnostics.db"))
	for _, raw := range []string{
		"postgres://reader:userinfo-secret@db.example/app?password=query-secret&sslmode=require",
		"postgres://db.example/app?user=reader&password=query-secret",
		"mysql://reader:userinfo-secret@db.example/app?tls=custom#fragment-secret",
		"postgres://reader:userinfo-secret@db.example/%invalid",
	} {
		backend.databaseURL = raw
		for _, info := range []map[string]any{backend.Info(), backend.HealthCheck()} {
			encoded, err := json.Marshal(info)
			if err != nil {
				t.Fatal(err)
			}
			for _, secret := range []string{"userinfo-secret", "query-secret", "fragment-secret"} {
				if strings.Contains(string(encoded), secret) {
					t.Errorf("diagnostic response leaked %s", secret)
				}
			}
		}
	}
}

func TestDatabaseBackendStoresDocumentsAndLogs(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "chatgpt2api.db")
	backend, err := NewDatabaseBackend("sqlite:///" + filepath.ToSlash(dbPath))
	if err != nil {
		t.Fatalf("NewDatabaseBackend() error = %v", err)
	}
	defer backend.db.Close()

	if err := backend.SaveAccounts([]map[string]any{{"access_token": "token-1", "type": "Plus"}}); err != nil {
		t.Fatalf("SaveAccounts() error = %v", err)
	}
	if err := backend.SaveAuthKeys([]map[string]any{{
		"id": "key-1", "kind": "session", "provider": "test", "owner_id": "user-1", "key": "sk-test",
	}}); err != nil {
		t.Fatalf("SaveAuthKeys() error = %v", err)
	}
	if err := backend.SaveJSONDocument("announcements.json", []map[string]any{{"id": "a1", "content": "hello"}}); err != nil {
		t.Fatalf("SaveJSONDocument() error = %v", err)
	}
	if err := backend.AppendLog(map[string]any{
		"time":    "2026-04-30 10:00:00",
		"type":    "event",
		"summary": "ok",
		"detail":  map[string]any{"status": "success"},
	}); err != nil {
		t.Fatalf("AppendLog() error = %v", err)
	}
	if err := backend.AppendLog(map[string]any{
		"time":    "2026-04-29 10:00:00",
		"type":    "event",
		"summary": "skip",
	}); err != nil {
		t.Fatalf("AppendLog() error = %v", err)
	}

	accounts, err := backend.LoadAccounts()
	if err != nil {
		t.Fatalf("LoadAccounts() error = %v", err)
	}
	if len(accounts) != 1 || accounts[0]["access_token"] != "token-1" {
		t.Fatalf("LoadAccounts() = %#v", accounts)
	}

	doc, err := backend.LoadJSONDocument("announcements.json")
	if err != nil {
		t.Fatalf("LoadJSONDocument() error = %v", err)
	}
	items, ok := doc.([]any)
	if !ok || len(items) != 1 {
		t.Fatalf("LoadJSONDocument() = %#v", doc)
	}

	logs, err := backend.QueryLogs("2026-04-30", "2026-04-30", 10)
	if err != nil {
		t.Fatalf("QueryLogs() error = %v", err)
	}
	if len(logs) != 1 || logs[0]["summary"] != "ok" {
		t.Fatalf("QueryLogs() = %#v", logs)
	}

	health := backend.HealthCheck()
	if health["document_count"] != 1 || health["log_count"] != 2 {
		t.Fatalf("HealthCheck() = %#v", health)
	}
}

func TestDeleteLogsResultPropagatesRowsAffectedError(t *testing.T) {
	wantErr := errors.New("rows affected unavailable")
	deleted, err := deletedLogRows(logDeleteResult{err: wantErr})
	if deleted != 0 || !errors.Is(err, wantErr) {
		t.Fatalf("deletedLogRows() = (%d, %v), want (0, %v)", deleted, err, wantErr)
	}
}

func TestAppendLogDoesNotMutateCallerData(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "append-log.db"))
	item := map[string]any{"time": "2026-04-30 10:00:00", "type": "caller-value", "summary": "immutable"}
	if err := backend.AppendLog(item); err != nil {
		t.Fatalf("AppendLog() error = %v", err)
	}
	if item["type"] != "caller-value" {
		t.Fatalf("AppendLog() mutated caller item: %#v", item)
	}
	logs, err := backend.QueryLogs("", "", 1)
	if err != nil || len(logs) != 1 || logs[0]["type"] != "event" {
		t.Fatalf("QueryLogs() = (%#v, %v), want normalized event", logs, err)
	}
}

func TestAppendLogFillsMissingTimestampConsistently(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "log-time.db"))
	for _, item := range []map[string]any{nil, {}, {"time": nil}, {"time": " \t "}} {
		if err := backend.AppendLog(item); err != nil {
			t.Fatal(err)
		}
	}
	rows, err := backend.db.Query("SELECT created_at, day, data FROM logs")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var createdAt, day, data string
		if err := rows.Scan(&createdAt, &day, &data); err != nil {
			t.Fatal(err)
		}
		parsed, err := time.Parse("2006-01-02 15:04:05", createdAt)
		if err != nil {
			t.Errorf("created_at is not a valid timestamp: %q", createdAt)
			continue
		}
		var record map[string]any
		if err := json.Unmarshal([]byte(data), &record); err != nil {
			t.Fatal(err)
		}
		if record["time"] != createdAt || day != parsed.Format("2006-01-02") {
			t.Errorf("stored timestamp and log payload disagree: created_at=%q day=%q time=%v", createdAt, day, record["time"])
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
}

func TestDatabaseBackendHealthCheckReportsCountFailure(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "health.db"))
	if _, err := backend.db.Exec(`DROP TABLE logs`); err != nil {
		t.Fatalf("drop logs table: %v", err)
	}

	health := backend.HealthCheck()
	if health["status"] != "unhealthy" || !strings.Contains(fmt.Sprint(health["error"]), "count logs rows") {
		t.Fatalf("HealthCheck() = %#v, want count failure", health)
	}
}

func TestDatabaseBackendRowCASConflictRequiresReloadBeforeRetry(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "cas-retry.db")
	first := openSQLiteStorageTestBackend(t, databasePath)
	second := openSQLiteStorageTestBackend(t, databasePath)
	seed := []map[string]any{{"access_token": "token", "type": "seed"}}
	if err := first.SaveAccounts(seed); err != nil {
		t.Fatalf("seed SaveAccounts() error = %v", err)
	}
	if _, err := first.LoadAccounts(); err != nil {
		t.Fatalf("first LoadAccounts() error = %v", err)
	}
	if _, err := second.LoadAccounts(); err != nil {
		t.Fatalf("second LoadAccounts() error = %v", err)
	}
	if err := first.SaveAccounts([]map[string]any{{"access_token": "token", "type": "first"}}); err != nil {
		t.Fatalf("first SaveAccounts() error = %v", err)
	}
	secondValue := []map[string]any{{"access_token": "token", "type": "second"}}
	if err := second.SaveAccounts(secondValue); !errors.Is(err, ErrConcurrentRowUpdate) {
		t.Fatalf("stale SaveAccounts() error = %v, want ErrConcurrentRowUpdate", err)
	}
	if err := second.SaveAccounts(secondValue); !errors.Is(err, ErrConcurrentRowUpdate) {
		t.Fatalf("second stale SaveAccounts() error = %v, want ErrConcurrentRowUpdate", err)
	}
	reloaded, err := second.LoadAccounts()
	if err != nil {
		t.Fatalf("reload accounts error = %v", err)
	}
	reloaded[0]["type"] = "second"
	if err := second.SaveAccounts(reloaded); err != nil {
		t.Fatalf("rebased SaveAccounts() error = %v", err)
	}
	items, err := first.LoadAccounts()
	if err != nil {
		t.Fatalf("final LoadAccounts() error = %v", err)
	}
	if len(items) != 1 || items[0]["type"] != "second" {
		t.Fatalf("final accounts = %#v", items)
	}
}

func TestDatabaseBackendDocumentDeadlinePreservesCheckpointAndAllowsRetry(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "checkpoint.db"))
	exerciseDocumentDeadlineRecovery(t, backend)
}

func exerciseDocumentDeadlineRecovery(t *testing.T, backend *DatabaseBackend) {
	t.Helper()
	const name = "canvas_agent_runtime/deadline-test.json"
	before := map[string]any{"phase": "waiting", "taskId": "already-submitted"}
	if err := backend.SaveJSONDocument(name, before); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := backend.DeleteJSONDocument(name); err != nil {
			t.Errorf("delete deadline test checkpoint: %v", err)
		}
	}()
	snapshot := backend.documentSnapshots[name]
	blocker, err := NewDatabaseBackend(backend.databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Close()
	tx, err := blocker.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec("UPDATE json_documents SET data = data WHERE name = "+blocker.placeholder(1), name); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	err = backend.SaveJSONDocumentContext(ctx, name, map[string]any{"phase": "next"})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("blocked checkpoint save = %v, want context deadline instead of raw SQL transaction error", err)
	}
	if backend.documentSnapshots[name] != snapshot {
		t.Fatal("failed save acknowledged an uncommitted checkpoint")
	}
	if err := tx.Rollback(); err != nil {
		t.Fatal(err)
	}
	loaded, err := backend.LoadJSONDocument(name)
	if err != nil || !reflect.DeepEqual(loaded, before) {
		t.Fatalf("failed save replaced durable checkpoint: loaded=%v err=%v", loaded, err)
	}
	next := map[string]any{"phase": "resumed", "taskId": "already-submitted"}
	if err := backend.SaveJSONDocument(name, next); err != nil {
		t.Fatalf("save after deadline did not recover: %v", err)
	}
	loaded, err = blocker.LoadJSONDocument(name)
	if err != nil || !reflect.DeepEqual(loaded, next) {
		t.Fatalf("resumed checkpoint not durable: loaded=%v err=%v", loaded, err)
	}
}

func TestEncodeRowsRejectsMissingAndDuplicateKeys(t *testing.T) {
	if _, err := encodeRows("accounts", []map[string]any{{"type": "Plus"}}); err == nil {
		t.Fatal("encodeRows() missing key error = nil")
	}
	if _, err := encodeRows("auth_keys", []map[string]any{
		{"id": "first", "kind": "session", "provider": "newapi", "owner_id": "newapi:1"},
		{"id": "second", "kind": "session", "provider": "newapi", "owner_id": "newapi:1"},
	}); err == nil {
		t.Fatal("encodeRows() duplicate key error = nil")
	}
}

func TestAuthSessionStorageKeyIsStableAcrossCredentialRotation(t *testing.T) {
	first, err := storageRowKey("auth_keys", map[string]any{
		"id": "credential-a", "kind": "session", "provider": "newapi", "owner_id": "newapi:42",
	})
	if err != nil {
		t.Fatalf("storageRowKey(first) error = %v", err)
	}
	second, err := storageRowKey("auth_keys", map[string]any{
		"id": "credential-b", "kind": "session", "provider": "newapi", "owner_id": "newapi:42",
	})
	if err != nil {
		t.Fatalf("storageRowKey(second) error = %v", err)
	}
	otherOwner, err := storageRowKey("auth_keys", map[string]any{
		"id": "credential-a", "kind": "session", "provider": "newapi", "owner_id": "newapi:43",
	})
	if err != nil {
		t.Fatalf("storageRowKey(other owner) error = %v", err)
	}
	if first != second || first == otherOwner {
		t.Fatalf("session storage keys = first %q, rotated %q, other owner %q", first, second, otherOwner)
	}
}

func TestDatabaseBackendMySQLRowCASUsesExactPredicates(t *testing.T) {
	backend := &DatabaseBackend{driver: "mysql"}
	if got := backend.rowKeyPredicate("accounts", "access_token", 0); got != "access_token_hash = SHA2(?, 256)" {
		t.Fatalf("accounts key predicate = %q", got)
	}
	if got := backend.rowKeyPredicate("auth_keys", "key_id", 0); got != "key_id = ?" {
		t.Fatalf("auth key predicate = %q", got)
	}
	if got := backend.rowDataPredicate(0); got != "BINARY data = BINARY ?" {
		t.Fatalf("data predicate = %q", got)
	}
}

func TestDatabaseBackendPostgresRowPredicatesUseNumberedArguments(t *testing.T) {
	backend := &DatabaseBackend{driver: "postgres"}
	if got := backend.rowKeyPredicate("accounts", "access_token", 1); got != "access_token = $2" {
		t.Fatalf("key predicate = %q", got)
	}
	if got := backend.rowDataPredicate(2); got != "data = $3" {
		t.Fatalf("data predicate = %q", got)
	}
}

func TestDatabaseBackendRowCASPreservesUnrelatedConcurrentUpdates(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "cas-independent.db")
	first := openSQLiteStorageTestBackend(t, databasePath)
	second := openSQLiteStorageTestBackend(t, databasePath)
	seed := []map[string]any{
		{"access_token": "token-a", "type": "seed"},
		{"access_token": "token-b", "type": "seed"},
	}
	if err := first.SaveAccounts(seed); err != nil {
		t.Fatalf("seed SaveAccounts() error = %v", err)
	}
	firstItems, err := first.LoadAccounts()
	if err != nil {
		t.Fatalf("first LoadAccounts() error = %v", err)
	}
	secondItems, err := second.LoadAccounts()
	if err != nil {
		t.Fatalf("second LoadAccounts() error = %v", err)
	}
	for _, item := range firstItems {
		if item["access_token"] == "token-a" {
			item["type"] = "first"
		}
	}
	for _, item := range secondItems {
		if item["access_token"] == "token-b" {
			item["type"] = "second"
		}
	}
	if err := first.SaveAccounts(firstItems); err != nil {
		t.Fatalf("first SaveAccounts() error = %v", err)
	}
	if err := second.SaveAccounts(secondItems); err != nil {
		t.Fatalf("second SaveAccounts() error = %v", err)
	}
	items, err := openSQLiteStorageTestBackend(t, databasePath).LoadAccounts()
	if err != nil {
		t.Fatalf("final LoadAccounts() error = %v", err)
	}
	values := map[string]any{}
	for _, item := range items {
		values[item["access_token"].(string)] = item["type"]
	}
	if values["token-a"] != "first" || values["token-b"] != "second" {
		t.Fatalf("final account values = %#v", values)
	}
}

func TestDatabaseBackendJSONDocumentCASConflictRequiresReload(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "document-cas.db")
	first := openSQLiteStorageTestBackend(t, databasePath)
	second := openSQLiteStorageTestBackend(t, databasePath)
	if err := first.SaveJSONDocument("auth_users.json", map[string]any{"version": 1}); err != nil {
		t.Fatalf("seed SaveJSONDocument() error = %v", err)
	}
	if _, err := first.LoadJSONDocument("auth_users.json"); err != nil {
		t.Fatalf("first LoadJSONDocument() error = %v", err)
	}
	if _, err := second.LoadJSONDocument("auth_users.json"); err != nil {
		t.Fatalf("second LoadJSONDocument() error = %v", err)
	}
	if err := first.SaveJSONDocument("auth_users.json", map[string]any{"version": 2}); err != nil {
		t.Fatalf("first SaveJSONDocument() error = %v", err)
	}
	if err := second.SaveJSONDocument("auth_users.json", map[string]any{"version": 3}); !errors.Is(err, ErrConcurrentRowUpdate) {
		t.Fatalf("stale SaveJSONDocument() error = %v, want ErrConcurrentRowUpdate", err)
	}
	if _, err := second.LoadJSONDocument("auth_users.json"); err != nil {
		t.Fatalf("reload LoadJSONDocument() error = %v", err)
	}
	if err := second.SaveJSONDocument("auth_users.json", map[string]any{"version": 3}); err != nil {
		t.Fatalf("rebased SaveJSONDocument() error = %v", err)
	}
	value, err := first.LoadJSONDocument("auth_users.json")
	if err != nil {
		t.Fatalf("final LoadJSONDocument() error = %v", err)
	}
	if version := value.(map[string]any)["version"]; version != json.Number("3") {
		t.Fatalf("final document version = %#v, want 3", version)
	}
}

func TestDatabaseBackendObserveJSONDocument(t *testing.T) {
	path := filepath.Join(t.TempDir(), "observe-document.db")
	first := openSQLiteStorageTestBackend(t, path)
	second := openSQLiteStorageTestBackend(t, path)
	exerciseJSONDocumentObservation(t, first, second)
	exerciseVersionedDocuments(t, first, second)
}

func exerciseJSONDocumentObservation(t *testing.T, writer, observer *DatabaseBackend) {
	t.Helper()
	ctx := context.Background()
	const name = "document-observation.json"
	if err := writer.SaveJSONDocument(name, map[string]any{"count": 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := observer.LoadJSONDocument(name); err != nil {
		t.Fatal(err)
	}
	value, version, changed, err := observer.ObserveJSONDocument(ctx, name, "")
	if err != nil || version == "" || !changed || !reflect.DeepEqual(value, map[string]any{"count": json.Number("1")}) {
		t.Fatalf("initial observation = %v, %q, %v, %v", value, version, changed, err)
	}
	value, sameVersion, changed, err := observer.ObserveJSONDocument(ctx, name, version)
	if err != nil || sameVersion != version || changed || value != nil {
		t.Fatalf("unchanged observation = %v, %q, %v, %v", value, sameVersion, changed, err)
	}
	if err := writer.SaveJSONDocument(name, map[string]any{"count": 2}); err != nil {
		t.Fatal(err)
	}
	value, nextVersion, changed, err := observer.ObserveJSONDocument(ctx, name, version)
	if err != nil || nextVersion == version || !changed || !reflect.DeepEqual(value, map[string]any{"count": json.Number("2")}) {
		t.Fatalf("changed observation = %v, %q, %v, %v", value, nextVersion, changed, err)
	}
	if err := observer.SaveJSONDocument(name, map[string]any{"count": 3}); !errors.Is(err, ErrConcurrentRowUpdate) {
		t.Fatalf("observer's stale write = %v, want ErrConcurrentRowUpdate", err)
	}
	if err := writer.DeleteJSONDocument(name); err != nil {
		t.Fatal(err)
	}
	value, deletedVersion, changed, err := observer.ObserveJSONDocument(ctx, name, nextVersion)
	if err != nil || deletedVersion != "" || !changed || value != nil {
		t.Fatalf("deleted observation = %v, %q, %v, %v", value, deletedVersion, changed, err)
	}
}

func TestDatabaseBackendJSONDocumentCASRejectsABAUpdate(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "document-cas-aba.db")
	first := openSQLiteStorageTestBackend(t, databasePath)
	second := openSQLiteStorageTestBackend(t, databasePath)
	original := map[string]any{"version": 1}
	if err := first.SaveJSONDocument("roles.json", original); err != nil {
		t.Fatalf("seed SaveJSONDocument() error = %v", err)
	}
	if _, err := first.LoadJSONDocument("roles.json"); err != nil {
		t.Fatalf("first LoadJSONDocument() error = %v", err)
	}
	if _, err := second.LoadJSONDocument("roles.json"); err != nil {
		t.Fatalf("second LoadJSONDocument() error = %v", err)
	}
	if err := first.SaveJSONDocument("roles.json", map[string]any{"version": 2}); err != nil {
		t.Fatalf("first SaveJSONDocument(version 2) error = %v", err)
	}
	if err := first.SaveJSONDocument("roles.json", original); err != nil {
		t.Fatalf("first SaveJSONDocument(original) error = %v", err)
	}
	if err := second.SaveJSONDocument("roles.json", map[string]any{"version": 3}); !errors.Is(err, ErrConcurrentRowUpdate) {
		t.Fatalf("stale SaveJSONDocument() after ABA = %v, want ErrConcurrentRowUpdate", err)
	}
}

func TestDatabaseBackendSaveAuthStateRollsBackBothWrites(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "auth-state.db")
	backend := openSQLiteStorageTestBackend(t, databasePath)
	seedKeys := []map[string]any{{"id": "session-1", "kind": "session", "provider": "local", "owner_id": "user-1", "name": "before"}}
	seedDocument := map[string]any{"items": []map[string]any{{"id": "user-1", "name": "before"}}}
	if err := backend.SaveAuthState(seedKeys, map[string]any{"auth_users.json": seedDocument}); err != nil {
		t.Fatalf("seed SaveAuthState() error = %v", err)
	}
	if _, err := backend.db.Exec(`CREATE TRIGGER fail_auth_users_update
		BEFORE UPDATE ON json_documents
		WHEN NEW.name = 'auth_users.json'
		BEGIN
			SELECT RAISE(ABORT, 'forced auth document failure');
		END`); err != nil {
		t.Fatalf("create failure trigger: %v", err)
	}

	nextKeys := []map[string]any{{"id": "session-1", "kind": "session", "provider": "local", "owner_id": "user-1", "name": "after"}}
	nextDocument := map[string]any{"items": []map[string]any{{"id": "user-1", "name": "after"}}}
	if err := backend.SaveAuthState(nextKeys, map[string]any{"auth_users.json": nextDocument}); err == nil {
		t.Fatal("SaveAuthState() error = nil, want document failure")
	}
	var storedKey string
	if err := backend.db.QueryRow(`SELECT data FROM auth_keys`).Scan(&storedKey); err != nil {
		t.Fatalf("read auth key after rollback: %v", err)
	}
	if !strings.Contains(storedKey, `"name":"before"`) {
		t.Fatalf("auth key was not rolled back: %s", storedKey)
	}
	storedDocument, err := backend.LoadJSONDocument("auth_users.json")
	if err != nil {
		t.Fatalf("LoadJSONDocument() after rollback error = %v", err)
	}
	encodedDocument, err := json.Marshal(storedDocument)
	if err != nil {
		t.Fatalf("marshal stored document: %v", err)
	}
	if !strings.Contains(string(encodedDocument), `"name":"before"`) {
		t.Fatalf("auth document was not rolled back: %s", encodedDocument)
	}

	if _, err := backend.db.Exec(`DROP TRIGGER fail_auth_users_update`); err != nil {
		t.Fatalf("drop failure trigger: %v", err)
	}
	if err := backend.SaveAuthState(nextKeys, map[string]any{"auth_users.json": nextDocument}); err != nil {
		t.Fatalf("retry SaveAuthState() error = %v", err)
	}
	storedKeys, err := backend.LoadAuthKeys()
	if err != nil {
		t.Fatalf("LoadAuthKeys() after retry error = %v", err)
	}
	if len(storedKeys) != 1 || storedKeys[0]["name"] != "after" {
		t.Fatalf("stored auth keys after retry = %#v", storedKeys)
	}
}

func TestDatabaseBackendQueryLogsEmptyReturnsJSONArray(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "chatgpt2api.db")
	backend, err := NewDatabaseBackend("sqlite:///" + filepath.ToSlash(dbPath))
	if err != nil {
		t.Fatalf("NewDatabaseBackend() error = %v", err)
	}
	defer backend.db.Close()

	logs, err := backend.QueryLogs("2026-04-30", "2026-04-30", 10)
	if err != nil {
		t.Fatalf("QueryLogs() error = %v", err)
	}
	if logs == nil {
		t.Fatal("QueryLogs() returned nil slice, want empty slice")
	}
	data, err := json.Marshal(map[string]any{"items": logs})
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if string(data) != `{"items":[]}` {
		t.Fatalf("marshaled logs = %s, want {\"items\":[]}", data)
	}
}

func TestDatabaseBackendPaginatesLogsAndAggregatesSummary(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "chatgpt2api.db"))
	for _, item := range []map[string]any{
		{"time": "2026-04-29 23:59:00", "summary": "old"},
		{"time": "2026-04-30 09:00:00", "summary": "middle"},
		{"time": "2026-04-30 10:00:00", "summary": "new"},
	} {
		if err := backend.AppendLog(item); err != nil {
			t.Fatalf("AppendLog() error = %v", err)
		}
	}

	first, err := backend.QueryLogPage("", "", nil, 2)
	if err != nil {
		t.Fatalf("QueryLogPage(first) error = %v", err)
	}
	if got := []any{first.Records[0].Item["summary"], first.Records[1].Item["summary"]}; !reflect.DeepEqual(got, []any{"new", "middle"}) || first.NextCursor == nil {
		t.Fatalf("QueryLogPage(first) = %#v", first)
	}
	if first.NextCursor.SnapshotID != 3 || first.Records[0].Cursor.SnapshotID != 3 || first.Records[1].Cursor != *first.NextCursor {
		t.Fatalf("QueryLogPage(first) cursors = %#v", first)
	}
	second, err := backend.QueryLogPage("", "", first.NextCursor, 2)
	if err != nil {
		t.Fatalf("QueryLogPage(second) error = %v", err)
	}
	if len(second.Records) != 1 || second.Records[0].Item["summary"] != "old" || second.NextCursor != nil {
		t.Fatalf("QueryLogPage(second) = %#v", second)
	}
	total, oldest, latest, err := backend.LogSummary()
	if err != nil || total != 3 || oldest != "2026-04-29 23:59:00" || latest != "2026-04-30 10:00:00" {
		t.Fatalf("LogSummary() = (%d, %q, %q, %v)", total, oldest, latest, err)
	}
	var plan string
	if err := backend.db.QueryRow(`EXPLAIN QUERY PLAN SELECT COUNT(*) FROM logs`).Scan(new(int), new(int), new(int), &plan); err != nil {
		t.Fatalf("EXPLAIN QUERY PLAN error = %v", err)
	}
	if !strings.Contains(plan, "COVERING INDEX idx_logs_created_at") {
		t.Fatalf("log summary query plan = %q", plan)
	}
}

func TestDatabaseBackendLogCursorExcludesLaterBackfilledRows(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "chatgpt2api.db"))
	for _, item := range []map[string]any{
		{"time": "2026-04-30 10:00:00", "summary": "first"},
		{"time": "2026-04-29 10:00:00", "summary": "second"},
	} {
		if err := backend.AppendLog(item); err != nil {
			t.Fatalf("AppendLog() error = %v", err)
		}
	}

	first, err := backend.QueryLogPage("", "", nil, 1)
	if err != nil || len(first.Records) != 1 || first.NextCursor == nil {
		t.Fatalf("QueryLogPage(first) = (%#v, %v)", first, err)
	}
	if err := backend.AppendLog(map[string]any{"time": "2020-01-01 00:00:00", "summary": "backfilled later"}); err != nil {
		t.Fatalf("AppendLog(backfill) error = %v", err)
	}
	replayed, err := backend.QueryLogPage("", "", &LogCursor{SnapshotID: first.SnapshotID}, 1)
	if err != nil || len(replayed.Records) != 1 || replayed.Records[0].Item["summary"] != "first" {
		t.Fatalf("QueryLogPage(snapshot start) = (%#v, %v)", replayed, err)
	}

	second, err := backend.QueryLogPage("", "", first.NextCursor, 10)
	if err != nil {
		t.Fatalf("QueryLogPage(second) error = %v", err)
	}
	if len(second.Records) != 1 || second.Records[0].Item["summary"] != "second" || second.NextCursor != nil {
		t.Fatalf("QueryLogPage(second) = %#v, want only snapshot row", second)
	}
}

func TestDatabaseBackendListsDocumentPrefixWithIndexRange(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "chatgpt2api.db"))
	for name, value := range map[string]any{
		"my_assets/a.json":        map[string]any{"id": "a"},
		"my_assets/b.json":        map[string]any{"id": "b"},
		"myXassets/wildcard.json": map[string]any{"id": "wrong"},
	} {
		if err := backend.SaveJSONDocument(name, value); err != nil {
			t.Fatalf("SaveJSONDocument(%q) error = %v", name, err)
		}
	}
	documents, err := backend.ListJSONDocuments("my_assets/")
	if err != nil || len(documents) != 2 || documents["my_assets/a.json"] == nil || documents["my_assets/b.json"] == nil {
		t.Fatalf("ListJSONDocuments() = %#v, error = %v", documents, err)
	}
	var plan string
	if err := backend.db.QueryRow(`EXPLAIN QUERY PLAN SELECT name, data FROM json_documents
		WHERE name >= ? AND name < ? ORDER BY name`, "my_assets/", documentPrefixUpperBound("my_assets/")).Scan(new(int), new(int), new(int), &plan); err != nil {
		t.Fatalf("EXPLAIN QUERY PLAN error = %v", err)
	}
	if !strings.Contains(plan, "name>? AND name<?") {
		t.Fatalf("document prefix query plan = %q", plan)
	}
}

func TestDatabaseBackendListsDocumentPrefixWithDoubleDotInSegment(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "chatgpt2api.db"))
	name := "my..assets/a.json"
	if err := backend.SaveJSONDocument(name, map[string]any{"id": "a"}); err != nil {
		t.Fatalf("SaveJSONDocument() error = %v", err)
	}

	documents, err := backend.ListJSONDocuments("my..assets/")
	if err != nil {
		t.Fatalf("ListJSONDocuments() error = %v", err)
	}
	if len(documents) != 1 || documents[name] == nil {
		t.Fatalf("ListJSONDocuments() = %#v, want %q", documents, name)
	}
}

func TestDatabaseBackendListJSONDocumentsRejectsNonCanonicalPrefix(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "chatgpt2api.db"))
	for _, prefix := range []string{"../", "a/../", "a//", "/absolute/", "C:/windows/", "a/\x00/"} {
		t.Run(prefix, func(t *testing.T) {
			if _, err := backend.ListJSONDocuments(prefix); err == nil {
				t.Fatalf("ListJSONDocuments(%q) succeeded, want error", prefix)
			}
		})
	}
}

func TestDatabaseBackendDocumentPruningCommitsWithParentCAS(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			databaseURL := os.Getenv("TEST_CANVAS_" + strings.ToUpper(dialect) + "_DATABASE_URL")
			if dialect == "sqlite" {
				databaseURL = "sqlite:///" + filepath.ToSlash(filepath.Join(t.TempDir(), "pruning.db"))
			} else if databaseURL == "" {
				t.Skip("isolated canvas database not configured")
			}
			first, err := NewDatabaseBackend(databaseURL)
			if err != nil {
				t.Fatal(err)
			}
			defer first.Close()
			second, err := NewDatabaseBackend(databaseURL)
			if err != nil {
				t.Fatal(err)
			}
			defer second.Close()
			parent, prefix := "pruning-parent.json", "pruning-test/"
			ctx := context.Background()
			for name, value := range map[string]any{parent: "v1", prefix + "active.json": "active", "other-pruning-test/untouched.json": "other owner"} {
				if err := first.SaveJSONDocument(name, value); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := second.LoadJSONDocument(parent); err != nil {
				t.Fatal(err)
			}
			for index := range 405 {
				if err := second.SaveJSONDocument(fmt.Sprintf("%sobsolete-%03d.json", prefix, index), index); err != nil {
					t.Fatal(err)
				}
			}
			children, err := first.ListJSONDocuments(prefix)
			if err != nil || len(children) != 406 || children[prefix+"active.json"] != "active" || children[prefix+"obsolete-404.json"] == nil {
				t.Fatalf("prefix query returned %d children before pruning: %v", len(children), err)
			}
			candidate := prefix + "in-flight.json"
			if err := second.SaveJSONDocument(candidate, "new candidate"); err != nil {
				t.Fatal(err)
			}
			if err := first.SaveJSONDocumentAndPrune(ctx, parent, "v2", prefix, []string{prefix + "active.json"}); err != nil {
				t.Fatal(err)
			}
			children, err = first.ListJSONDocuments(prefix)
			if err != nil || len(children) != 1 || children[prefix+"active.json"] != "active" {
				t.Fatalf("pruning did not retain only the committed child: %v %v", children, err)
			}
			if err := second.SaveJSONDocumentAndPrune(ctx, parent, "stale", prefix, nil); !errors.Is(err, ErrConcurrentRowUpdate) {
				t.Fatalf("stale writer bypassed parent CAS: %v", err)
			}
			if value, err := first.LoadJSONDocument(prefix + "active.json"); err != nil || value != "active" {
				t.Fatal("stale prune deleted committed history", err)
			}
			// Rebuild a child removed by a competing commit before publishing it.
			if _, err := second.LoadJSONDocument(parent); err != nil {
				t.Fatal(err)
			}
			if value, err := second.LoadJSONDocument(candidate); err != nil || value != nil {
				t.Fatal("pruned candidate unexpectedly survived", err)
			}
			if err := second.SaveJSONDocument(candidate, "new candidate"); err != nil {
				t.Fatal(err)
			}
			if err := second.SaveJSONDocumentAndPrune(ctx, parent, "v3", prefix, []string{candidate}); err != nil {
				t.Fatal(err)
			}
			for name, want := range map[string]any{parent: "v3", candidate: "new candidate", "other-pruning-test/untouched.json": "other owner"} {
				if got, err := first.LoadJSONDocument(name); err != nil || got != want {
					t.Fatalf("document %s changed: %v %v", name, got, err)
				}
			}
		})
	}
}

func TestDatabaseBackendDocumentPruningRollsBackOnDeleteFailure(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "pruning-rollback.db"))
	for name, value := range map[string]any{"parent.json": "old parent", "children/old.json": "old child"} {
		if err := backend.SaveJSONDocument(name, value); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := backend.db.Exec(`CREATE TRIGGER fail_child_delete BEFORE DELETE ON json_documents WHEN OLD.name = 'children/old.json' BEGIN SELECT RAISE(ABORT, 'injected delete failure'); END`); err != nil {
		t.Fatal(err)
	}
	if err := backend.SaveJSONDocumentAndPrune(context.Background(), "parent.json", "new parent", "children/", nil); err == nil {
		t.Fatal("delete failure was ignored")
	}
	for name, want := range map[string]any{"parent.json": "old parent", "children/old.json": "old child"} {
		if got, err := backend.LoadJSONDocument(name); err != nil || got != want {
			t.Fatalf("partial commit after pruning error: %s = %v %v", name, got, err)
		}
	}
	for _, fixture := range []struct {
		name, prefix string
		retained     []string
	}{
		{"parent.json", "", nil}, {"parent.json", "../", nil}, {"children/parent.json", "children/", nil}, {"parent.json", "children/", []string{"outside.json"}},
	} {
		if err := backend.SaveJSONDocumentAndPrune(context.Background(), fixture.name, "invalid", fixture.prefix, fixture.retained); err == nil {
			t.Fatal("invalid pruning namespace was accepted", fixture)
		}
	}
}

func TestDatabaseBackendListJSONDocumentsRejectsCorruptDocument(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "chatgpt2api.db"))
	name := "my_assets/corrupt.json"
	if _, err := backend.db.Exec(`INSERT INTO json_documents (name, data, updated_at) VALUES (?, ?, ?)`, name, "{invalid", "2026-04-30T10:00:00Z"); err != nil {
		t.Fatal(err)
	}
	if _, err := backend.ListJSONDocuments("my_assets/"); err == nil || !strings.Contains(err.Error(), name) {
		t.Fatalf("ListJSONDocuments() error = %v, want document name context", err)
	}
}

func TestDatabaseBackendLogQueriesRejectCorruptRows(t *testing.T) {
	backend := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "chatgpt2api.db"))
	result, err := backend.db.Exec(`INSERT INTO logs (created_at, type, day, data) VALUES (?, ?, ?, ?)`, "2026-04-30 10:00:00", "event", "2026-04-30", "{invalid")
	if err != nil {
		t.Fatal(err)
	}
	id, err := result.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	for name, run := range map[string]func() error{
		"QueryLogs": func() error {
			_, err := backend.QueryLogs("", "", 10)
			return err
		},
		"QueryLogPage": func() error {
			_, err := backend.QueryLogPage("", "", nil, 10)
			return err
		},
	} {
		t.Run(name, func(t *testing.T) {
			err := run()
			if err == nil || !strings.Contains(err.Error(), fmt.Sprint(id)) {
				t.Fatalf("error = %v, want log row ID %d", err, id)
			}
		})
	}
}

func TestDatabaseBackendDeletesLogsBeforeDay(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "chatgpt2api.db")
	backend, err := NewDatabaseBackend("sqlite:///" + filepath.ToSlash(dbPath))
	if err != nil {
		t.Fatalf("NewDatabaseBackend() error = %v", err)
	}
	defer backend.db.Close()

	for _, item := range []map[string]any{
		{"time": "2026-04-28 10:00:00", "type": "event", "summary": "old"},
		{"time": "2026-04-29 10:00:00", "type": "event", "summary": "cutoff"},
		{"time": "2026-04-30 10:00:00", "type": "event", "summary": "new"},
	} {
		if err := backend.AppendLog(item); err != nil {
			t.Fatalf("AppendLog() error = %v", err)
		}
	}

	deleted, err := backend.DeleteLogsBefore("2026-04-29")
	if err != nil {
		t.Fatalf("DeleteLogsBefore() error = %v", err)
	}
	if deleted != 1 {
		t.Fatalf("DeleteLogsBefore() deleted = %d, want 1", deleted)
	}
	logs, err := backend.QueryLogs("", "", 0)
	if err != nil {
		t.Fatalf("QueryLogs() error = %v", err)
	}
	if len(logs) != 2 {
		t.Fatalf("remaining logs = %#v, want 2", logs)
	}
}

func TestNewBackendFromEnvDefaultsToSQLiteProjectDatabase(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("STORAGE_BACKEND", "")
	t.Setenv("STORAGE_DATABASE_URL", "")

	backend, err := NewBackendFromEnv(dir)
	if err != nil {
		t.Fatalf("NewBackendFromEnv() error = %v", err)
	}
	database, ok := backend.(*DatabaseBackend)
	if !ok {
		t.Fatalf("NewBackendFromEnv() returned %T, want *DatabaseBackend", backend)
	}
	defer database.db.Close()
	if database.driver != "sqlite" {
		t.Fatalf("driver = %q, want sqlite", database.driver)
	}
	want := filepath.ToSlash(filepath.Join(dir, "chatgpt2api.db"))
	if database.dsn != want {
		t.Fatalf("dsn = %q, want %q", database.dsn, want)
	}
}

func TestNewBackendFromEnvIgnoresRemovedStorageNamesAndUpstreamURL(t *testing.T) {
	dir := t.TempDir()
	unsetStorageEnv(t, "STORAGE_BACKEND")
	unsetStorageEnv(t, "STORAGE_DATABASE_URL")
	t.Setenv("CHATGPT2API_STORAGE_BACKEND", "sqlite")
	removedDatabasePath := filepath.Join(dir, "removed.db")
	t.Setenv("CHATGPT2API_STORAGE_DATABASE_URL", "sqlite:///"+filepath.ToSlash(removedDatabasePath))
	t.Setenv("DATABASE_URL", "sqlite:///"+filepath.ToSlash(filepath.Join(dir, "upstream.db")))

	backend, err := NewBackendFromEnv(dir)
	if err != nil {
		t.Fatalf("NewBackendFromEnv() error = %v", err)
	}
	database, ok := backend.(*DatabaseBackend)
	if !ok {
		t.Fatalf("NewBackendFromEnv() returned %T, want *DatabaseBackend", backend)
	}
	defer database.db.Close()
	want := filepath.ToSlash(filepath.Join(dir, "chatgpt2api.db"))
	if database.driver != "sqlite" || database.dsn != want {
		t.Fatalf("database = (%q, %q), want current default SQLite path %q", database.driver, database.dsn, want)
	}
}

func TestNewBackendFromEnvRejectsJSONBackend(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "json")
	t.Setenv("STORAGE_DATABASE_URL", "")

	_, err := NewBackendFromEnv(t.TempDir())
	if err == nil {
		t.Fatal("NewBackendFromEnv() succeeded, want error")
	}
	if !strings.Contains(err.Error(), "unknown storage backend: json") {
		t.Fatalf("NewBackendFromEnv() error = %v", err)
	}
}

func TestNewBackendFromEnvRequiresDatabaseURLForRemoteBackend(t *testing.T) {
	for _, backendType := range []string{"postgres", "postgresql", "mysql", "database"} {
		t.Run(backendType, func(t *testing.T) {
			t.Setenv("STORAGE_BACKEND", backendType)
			t.Setenv("STORAGE_DATABASE_URL", "")

			_, err := NewBackendFromEnv(t.TempDir())
			if err == nil || !strings.Contains(err.Error(), "STORAGE_DATABASE_URL is required") {
				t.Fatalf("NewBackendFromEnv() error = %v, want missing STORAGE_DATABASE_URL error", err)
			}
		})
	}
}

func TestNewBackendFromEnvRejectsDatabaseURLDriverMismatch(t *testing.T) {
	for _, testCase := range []struct {
		backendType string
		databaseURL string
	}{
		{backendType: "sqlite", databaseURL: "postgresql://app:secret@db.internal/chatgpt2api"},
		{backendType: "postgres", databaseURL: "sqlite:///chatgpt2api.db"},
		{backendType: "postgresql", databaseURL: "sqlite:///chatgpt2api.db"},
		{backendType: "mysql", databaseURL: "sqlite:///chatgpt2api.db"},
	} {
		t.Run(testCase.backendType, func(t *testing.T) {
			t.Setenv("STORAGE_BACKEND", testCase.backendType)
			t.Setenv("STORAGE_DATABASE_URL", testCase.databaseURL)

			_, err := NewBackendFromEnv(t.TempDir())
			if err == nil || !strings.Contains(err.Error(), "does not match") {
				t.Fatalf("NewBackendFromEnv() error = %v, want driver mismatch", err)
			}
			if strings.Contains(err.Error(), "secret") {
				t.Fatalf("NewBackendFromEnv() error leaked database password: %v", err)
			}
		})
	}
}

func TestParseDatabaseURLRejectsEmptyAndUnsupportedURL(t *testing.T) {
	for _, databaseURL := range []string{"", "   ", "mongodb://db.internal/chatgpt2api", "https://db.internal/chatgpt2api"} {
		if _, _, err := ParseDatabaseURL(databaseURL); err == nil {
			t.Fatalf("ParseDatabaseURL(%q) succeeded, want error", databaseURL)
		}
	}
}

func TestParseDatabaseURLRejectsSchemeLessInput(t *testing.T) {
	for _, databaseURL := range []string{
		"chatgpt2api.db",
		"/data/postgres/cache.db",
		"host=postgres.internal user=app password=secret dbname=chatgpt2api",
	} {
		if _, _, err := ParseDatabaseURL(databaseURL); err == nil {
			t.Fatalf("ParseDatabaseURL(%q) succeeded, want explicit URL scheme error", databaseURL)
		}
	}
}

func TestParseDatabaseURLAcceptsCaseInsensitiveSQLiteScheme(t *testing.T) {
	driver, dsn, err := ParseDatabaseURL("  SQLite:////app/data/chatgpt2api.db  ")
	if err != nil {
		t.Fatalf("ParseDatabaseURL() error = %v", err)
	}
	if driver != "sqlite" || dsn != "/app/data/chatgpt2api.db" {
		t.Fatalf("ParseDatabaseURL() = (%q, %q), want sqlite absolute path", driver, dsn)
	}
}

func unsetStorageEnv(t *testing.T, key string) {
	t.Helper()
	original, existed := os.LookupEnv(key)
	if err := os.Unsetenv(key); err != nil {
		t.Fatalf("Unsetenv(%s): %v", key, err)
	}
	t.Cleanup(func() {
		if existed {
			_ = os.Setenv(key, original)
		} else {
			_ = os.Unsetenv(key)
		}
	})
}

func TestParseDatabaseURLNormalizesPostgreSQLScheme(t *testing.T) {
	driver, dsn, err := ParseDatabaseURL("  PostgreSQL://app:p%40ss@db.internal:5432/chatgpt2api?sslmode=disable  ")
	if err != nil {
		t.Fatalf("ParseDatabaseURL() error = %v", err)
	}
	if driver != "postgres" || dsn != "postgresql://app:p%40ss@db.internal:5432/chatgpt2api?sslmode=disable" {
		t.Fatalf("ParseDatabaseURL() = (%q, %q), want normalized PostgreSQL URL", driver, dsn)
	}
}

func TestParseMySQLDatabaseURLPreservesConnectionOptions(t *testing.T) {
	driver, dsn, err := ParseDatabaseURL("mysql://app:p%40ss@db.internal:3307/chatgpt2api?tls=true&timeout=5s&parseTime=false")
	if err != nil {
		t.Fatalf("ParseDatabaseURL() error = %v", err)
	}
	if driver != "mysql" {
		t.Fatalf("driver = %q, want mysql", driver)
	}
	want := "app:p@ss@tcp(db.internal:3307)/chatgpt2api?parseTime=true&timeout=5s&tls=true"
	if dsn != want {
		t.Fatalf("dsn = %q, want %q", dsn, want)
	}
}

func TestParseMySQLDatabaseURLKeepsSpecialPasswordCharacters(t *testing.T) {
	_, dsn, err := ParseDatabaseURL("mysql://app:p%40s%3As%2Fw%3Fd%23@db.internal:3306/chatgpt2api")
	if err != nil {
		t.Fatalf("ParseDatabaseURL() error = %v", err)
	}
	cfg, err := mysqlDriver.ParseDSN(dsn)
	if err != nil {
		t.Fatalf("ParseDSN(%q) error = %v", dsn, err)
	}
	if cfg.User != "app" || cfg.Passwd != "p@s:s/w?d#" || cfg.Addr != "db.internal:3306" || cfg.DBName != "chatgpt2api" || !cfg.ParseTime {
		t.Fatalf("parsed config = user %q passwd %q addr %q db %q parseTime %v", cfg.User, cfg.Passwd, cfg.Addr, cfg.DBName, cfg.ParseTime)
	}
}

func TestIsMySQLDuplicateSchemaError(t *testing.T) {
	for number, want := range map[uint16]bool{1060: true, 1061: true, 1062: false, 1050: false} {
		err := fmt.Errorf("wrapped: %w", &mysqlDriver.MySQLError{Number: number})
		if got := isMySQLDuplicateSchemaError(err); got != want {
			t.Errorf("isMySQLDuplicateSchemaError(%d) = %v, want %v", number, got, want)
		}
	}
	if isMySQLDuplicateSchemaError(errors.New("plain")) {
		t.Fatal("plain error must not be treated as duplicate schema error")
	}
}

func TestParseMySQLDatabaseURLRequiresCompleteAddress(t *testing.T) {
	for _, databaseURL := range []string{
		"mysql://db.internal/chatgpt2api",
		"mysql://app@/chatgpt2api",
		"mysql://app@db.internal/",
	} {
		if _, _, err := ParseDatabaseURL(databaseURL); err == nil {
			t.Fatalf("ParseDatabaseURL(%q) succeeded, want error", databaseURL)
		}
	}
}

func TestDocumentNameValidation(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "chatgpt2api.db")
	backend, err := NewDatabaseBackend("sqlite:///" + filepath.ToSlash(dbPath))
	if err != nil {
		t.Fatalf("NewDatabaseBackend() error = %v", err)
	}
	defer backend.db.Close()

	for _, name := range []string{"../x.json", "/x.json", "a/../x.json", "C:/x.json"} {
		t.Run(name, func(t *testing.T) {
			if err := backend.SaveJSONDocument(name, map[string]any{}); err == nil {
				t.Fatalf("SaveJSONDocument(%q) succeeded, want error", name)
			}
		})
	}
}

func TestDatabaseBackendIndexedDocumentRollback(t *testing.T) {
	b := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "atomic.db"))
	_, err := b.db.Exec("CREATE TRIGGER deny_index BEFORE INSERT ON json_documents WHEN NEW.name = 'latest.json' BEGIN SELECT RAISE(ABORT, 'index failed'); END")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = b.CreateIndexedJSON(t.Context(), "run.json", json.RawMessage("{}"), "latest.json", "run"); err == nil {
		t.Fatal("index failure was ignored")
	}
	for _, key := range []string{"run.json", "latest.json"} {
		if v, err := b.ReadVersionedJSON(t.Context(), key, new(any)); err != nil || v != "" {
			t.Fatalf("partial commit %s: %s %v", key, v, err)
		}
	}
}

func exerciseVersionedDocuments(t *testing.T, b, other *DatabaseBackend) {
	t.Helper()
	ctx := t.Context()
	const key = "versioned/run.json"
	const latest = "versioned/latest.json"
	data := json.RawMessage(`{"value":1}`)
	first, err := b.CreateIndexedJSON(ctx, key, data, latest, "first")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = other.CreateIndexedJSON(ctx, "versioned/new.json", data, latest, "new"); err != nil {
		t.Fatal(err)
	}
	if _, err = b.CreateIndexedJSON(ctx, key, data, latest, "first"); !errors.Is(err, ErrConcurrentRowUpdate) {
		t.Fatal("expected duplicate", err)
	}
	var id string
	if _, err = b.ReadVersionedJSON(ctx, latest, &id); err != nil || id != "new" {
		t.Fatalf("latest = %q, %v", id, err)
	}
	var item struct{ Value int }
	version, err := other.ReadVersionedJSON(ctx, key, &item)
	if err != nil || version != first || item.Value != 1 {
		t.Fatal(item, version, err)
	}
	version, err = b.TouchVersionedJSON(ctx, key, first)
	if err != nil || version == first {
		t.Fatal(version, err)
	}
	if v, err := other.JSONDocumentVersion(ctx, key); err != nil || v != version {
		t.Fatal(v, err)
	}
	item.Value = 0
	if v, err := other.ReadVersionedJSON(ctx, key, &item); err != nil || v != version || item.Value != 1 {
		t.Fatal(item, v, err)
	}
	if _, err = other.TouchVersionedJSON(ctx, key, first); !errors.Is(err, ErrConcurrentRowUpdate) {
		t.Fatal("stale renewal", err)
	}
	second, err := other.WriteVersionedJSON(ctx, key, version, json.RawMessage("{}"))
	if err != nil {
		t.Fatal(err)
	}
	body := json.RawMessage(`{"text":"保留正文", "id":12345678901234567890}`)
	parts := map[string]json.RawMessage{"data": body}
	current, err := other.WriteVersionedJSONWithParts(ctx, key, second, data, parts)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = b.WriteVersionedJSONWithParts(ctx, key, second, data, map[string]json.RawMessage{"data": nil}); !errors.Is(err, ErrConcurrentRowUpdate) {
		t.Fatal("stale removal", err)
	}
	if _, err = b.WriteVersionedJSONWithParts(ctx, key, current, json.RawMessage("{}"), map[string]json.RawMessage{"data ": nil}); err == nil {
		t.Fatal("invalid suffix accepted")
	}
	var got json.RawMessage
	if v, err := other.ReadVersionedJSON(ctx, key, &got); err != nil || v != current || string(got) != string(data) {
		t.Fatal("parent not rolled back", v, err)
	}
	if v, err := b.ReadVersionedJSON(ctx, key+"/data", &got); err != nil || v != current || string(got) != string(body) {
		t.Fatal("wrong child", v, err)
	}
	if _, err = other.WriteVersionedJSONWithParts(ctx, key, current, data, map[string]json.RawMessage{"data": nil}); err != nil {
		t.Fatal(err)
	}
	if v, err := b.JSONDocumentVersion(ctx, key+"/data"); err != nil || v != "" {
		t.Fatal("child not removed", v, err)
	}
	for _, v := range []string{"", first, second} {
		if _, err = b.WriteVersionedJSON(ctx, key, v, data); !errors.Is(err, ErrConcurrentRowUpdate) {
			t.Fatal("accepted stale write", v, err)
		}
	}
	for _, backend := range []*DatabaseBackend{b, other} {
		for name := range backend.documentSnapshots {
			if strings.HasPrefix(name, "versioned/") {
				t.Fatal("retained snapshot", name)
			}
		}
	}
	for _, name := range []string{key, latest, "versioned/new.json"} {
		if err := b.DeleteJSONDocument(name); err != nil {
			t.Fatal(err)
		}
	}
}

func TestDocumentPruneIsolatesOnlyRelatedSnapshots(t *testing.T) {
	b := openSQLiteStorageTestBackend(t, filepath.Join(t.TempDir(), "locks.db"))
	unlock, err := b.documents.lock(t.Context(), "owner.json", "history/owner/")
	if err != nil {
		t.Fatal(err)
	}
	defer unlock()
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	if err := b.SaveJSONDocumentAndPrune(ctx, "second.json", "second", "history/second/", nil); err != nil {
		t.Fatal(err)
	}
	if v, err := b.LoadJSONDocumentContext(ctx, "second.json"); err != nil || v != "second" {
		t.Fatal(v, err)
	}
	cancel()
	for _, pair := range [][2]string{{"owner.json", ""}, {"history/owner/chunk.json", ""}, {"other.json", "history/"}, {"other.json", "history/owner/session/"}} {
		release, err := b.documents.lock(ctx, pair[0], pair[1])
		if err == nil {
			release()
			t.Fatal("accepted overlapping document operation", pair)
		}
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	}
}
