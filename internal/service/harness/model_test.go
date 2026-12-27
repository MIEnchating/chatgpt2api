package harness

import (
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func TestModelRetryBackoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		intervals := []int64{500, 1000, 2000, 4000, 8000}
		next := time.Now()
		retries := 0
		err := Run(t.Context(), object{"hostModelTurn": true}, func(method string, params object) (any, error) {
			switch method {
			case "model":
				if !time.Now().Equal(next) {
					t.Fatalf("attempt %v did not wait for the announced retry time", params["attempt"])
				}
				if retries < len(intervals) {
					return nil, errors.New("unavailable")
				}
			case "retry":
				base := intervals[retries]
				delay := params["delayMs"].(int64)
				if delay < base*9/10 || delay > base*11/10 {
					t.Fatalf("retry %d delay %d ms outside ±10%% of %d ms", retries+1, delay, base)
				}
				next = time.Now().Add(time.Duration(delay) * time.Millisecond)
				retries++
			}
			return object{}, nil
		}, Policy{ModelRequests: 6, Retryable: func(error) bool { return true }, FailureCode: func(error) string { return "SERVER" }})
		if err != nil || retries != len(intervals) {
			t.Fatalf("retries=%d err=%v", retries, err)
		}
	})
}
