package harness

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"runtime"
	"strings"
	"testing"
	"time"
)

func posterFixture(t testing.TB) (object, string) {
	t.Helper()
	var tools items
	var prompts map[string]string
	for name, target := range map[string]any{"tools": &tools, "prompts": &prompts} {
		data, err := os.ReadFile("../canvas_agent_assets/" + name + ".json")
		if err != nil {
			t.Fatal(err)
		}
		if err = json.Unmarshal(data, target); err != nil {
			t.Fatal(err)
		}
	}
	instructions := strings.Join([]string{prompts["CORE_SKILL"], prompts["CANVAS_AGENT_INTERACTION_PROMPT"], prompts["IMAGE_SKILL"]}, "\n")
	return object{"tools": tools, "sessionId": "local-perf", "completionTool": "finish_task", "inputProtocol": items{{"role": "user", "content": "做一张产品海报"}}}, instructions
}

func runPoster(ctx context.Context, cfg object, instructions string, firstModel func()) error {
	return Run(ctx, cfg, func(method string, params object) (any, error) {
		switch method {
		case "session":
			if params["action"] == "get" {
				return items{}, nil
			}
		case "context":
			return object{"instructions": instructions, "snapshot": "当前画布为空"}, nil
		case "model":
			firstModel()
			return object{"tool_calls": items{{"id": "done", "function": object{"name": "finish_task", "arguments": `{"text":"done"}`}}}}, nil
		case "tool":
			return object{"result": object{"ok": true, "text": "done"}}, nil
		}
		return object{}, nil
	}, Policy{ModelRequests: 120})
}

func BenchmarkPoster(b *testing.B) {
	cfg, instructions := posterFixture(b)
	b.ReportAllocs()
	b.ResetTimer()
	var total time.Duration
	for i := 0; i < b.N; i++ {
		start := time.Now()
		if err := runPoster(b.Context(), cfg, instructions, func() { total += time.Since(start) }); err != nil {
			b.Fatal(err)
		}
	}
	b.ReportMetric(float64(total.Microseconds())/float64(b.N), "us/first-model")
}

// Run each concurrency level in a fresh test process to compare PSS at the model boundary.
func TestPosterFootprint(t *testing.T) {
	if testing.Short() || runtime.GOOS != "linux" {
		t.Skip("Linux PSS sampling")
	}
	cfg, instructions := posterFixture(t)
	pss := func() int {
		data, err := os.ReadFile("/proc/self/smaps_rollup")
		if err != nil {
			t.Skip(err)
		}
		for _, line := range strings.Split(string(data), "\n") {
			var kb int
			if _, err := fmt.Sscanf(line, "Pss: %d kB", &kb); err == nil {
				return kb
			}
		}
		t.Fatal("missing PSS")
		return 0
	}
	for _, n := range []int{1, 4} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			runtime.GC()
			base := pss()
			started := make(chan time.Duration, n)
			release := make(chan struct{})
			done := make(chan error, n)
			start := time.Now()
			for range n {
				go func() {
					done <- runPoster(t.Context(), cfg, instructions, func() { started <- time.Since(start); <-release })
				}()
			}
			var latest time.Duration
			for range n {
				select {
				case elapsed := <-started:
					latest = max(latest, elapsed)
				case err := <-done:
					close(release)
					t.Fatalf("no model call: %v", err)
				}
			}
			peak := pss()
			close(release)
			for range n {
				if err := <-done; err != nil {
					t.Fatal(err)
				}
			}
			t.Logf("first model for all %d: %s, PSS baseline %d KiB, at model %d KiB, delta %d KiB", n, latest, base, peak, peak-base)
		})
	}
}
