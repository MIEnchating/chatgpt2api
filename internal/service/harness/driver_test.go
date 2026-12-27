package harness

import (
	"encoding/json"
	"errors"
	"os"
	"testing"
	"time"
)

// The existing cross-process contract suite can kill this test binary at
// specific persistence boundaries. Production runs in-process without RPC.
func TestContractDriver(t *testing.T) {
	if os.Getenv("HARNESS_CONTRACT_DRIVER") != "1" {
		t.Skip("run via node --test agent-runtime/test/worker.test.mjs")
	}
	in, out := json.NewDecoder(os.Stdin), json.NewEncoder(os.Stdout)
	var cfg object
	if err := in.Decode(&cfg); err != nil {
		t.Fatal(err)
	}
	id := 0
	handle := func(method string, params object) (any, error) {
		id++
		if err := out.Encode(object{"id": id, "method": method, "params": params}); err != nil {
			return nil, err
		}
		var response struct {
			Result             any
			Error, FailureCode string
			Retryable          bool
			RetryAfterMS       int
		}
		if err := in.Decode(&response); err != nil {
			return nil, err
		}
		if response.Error != "" {
			return nil, contractError{errors.New(response.Error), response.Retryable, response.FailureCode, response.RetryAfterMS}
		}
		return response.Result, nil
	}
	policy := Policy{ModelRequests: 120, Retryable: func(err error) bool { e, _ := err.(contractError); return e.retry }, FailureCode: func(err error) string { e, _ := err.(contractError); return e.code }}
	if err := Run(t.Context(), cfg, handle, policy); err != nil {
		out.Encode(object{"method": "error", "params": object{"message": err.Error()}})
	}
}

type contractError struct {
	error
	retry bool
	code  string
	delay int
}

func (e contractError) RetryAfter() time.Duration { return time.Duration(e.delay) * time.Millisecond }
