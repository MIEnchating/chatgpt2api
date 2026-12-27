package harness

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"unicode/utf8"

	"chatgpt2api/internal/util"
)

func memoryRunner(t *testing.T, window int, summary func(string) (string, error)) *runner {
	t.Helper()
	r := &runner{ctx: t.Context(), cfg: config{ContextWindowTokens: window, AutoCompact: true}, policy: Policy{ModelRequests: 120, Retryable: func(error) bool { return false }}}
	r.handle = func(method string, p object) (any, error) {
		if method == "memory" {
			return nil, nil
		}
		if method != "model" || p["summary"] != true || summary == nil || util.StringMap(p["contextUsage"])["compacting"] != true {
			t.Fatal("unexpected summary request")
		}
		text, err := summary(encode(p["messages"]))
		return object{"text_response": text}, err
	}
	return r
}

func TestPruneHistoricalTools(t *testing.T) {
	text := "开头" + strings.Repeat("😀镜头", 6000) + "结尾"
	for _, tc := range []struct{ name, output, marker string }{
		{"get_node", encode(object{"node": object{"id": "saved", "text": text}}), "get_node"},
		{"get_workflow", encode(object{"workflow": object{"id": "saved", "config": object{"prompt_template": text}}}), "get_workflow"},
		{"read_documents", encode(object{"documents": items{{"id": 1, "content": text}}, "errors": []string{"saved"}}), "read_documents"},
		{"unknown", text, "tool result middle pruned"},
		{"other", encode(object{"description": text, "id": "saved"}), "tool result middle pruned"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			input := items{{"role": "user", "content": "之前"}, {"type": "function_call", "name": tc.name, "callId": "read"}, toolResult("read", tc.name, items{{"type": "text", "text": tc.output}, {"type": "image", "image": "ref.png"}}), {"role": "user", "content": "继续"}}
			original := encode(input)
			p, _ := projectHistory(input, nil)
			r := memoryRunner(t, 13000, nil)
			kind, err := r.filter(p, "", "pressure")
			if err != nil || kind != "pruned" || encode(p.Compactions[0]["sourceRanges"]) != "[[2,3]]" {
				t.Fatalf("kind=%s err=%v", kind, err)
			}
			output := resultText(p.Input[2]["output"])
			if !utf8.ValidString(output) || !strings.Contains(output, "开头") || !strings.Contains(output, "结尾") || !strings.Contains(output, tc.marker) || !strings.Contains(encode(p.Input), "ref.png") || tc.output != text && !strings.Contains(output, "saved") {
				t.Fatal("lost tool metadata or content")
			}
			if original != encode(input) {
				t.Fatal("mutated durable source")
			}
		})
	}
}

func TestVisualWindowAndSummary(t *testing.T) {
	frames := items{}
	for range 90 {
		frames = append(frames, object{"type": "image", "image": "video.jpg"})
	}
	refs := items{}
	for range 12 {
		refs = append(refs, object{"type": "text", "text": "label"}, object{"type": "image", "image": "ref.png"})
	}
	history := items{{"role": "user", "content": "before"}, {"type": "reasoning", "content": "secret"}, {"type": "function_call", "name": "get_reference", "callId": "ref"}, toolResult("ref", "get_reference", refs), {"role": "user", "content": "current"}, {"type": "function_call", "callId": "clip", "name": "analyze_video"}, toolResult("clip", "analyze_video", frames), {"role": "user", "content": "snapshot", "contextSnapshot": true}}
	original := encode(history)
	window := visualWindow(history, 8)
	if strings.Count(encode(window), "ref.png") != 8 || strings.Count(encode(window), "video.jpg") != 90 || strings.Count(encode(window), "label") != 12 || strings.Count(encode(window), "重新读取") != 4 {
		t.Fatal("invalid visual window")
	}
	if strings.Contains(encode(visualWindow(append(history, object{"role": "user", "content": "next"}), 8)), "video.jpg") {
		t.Fatal("prior frames leaked")
	}
	r := memoryRunner(t, 457000, func(text string) (string, error) {
		for _, s := range []string{"secret", "current", "video.jpg", "ref.png", "snapshot"} {
			if strings.Contains(text, s) {
				t.Fatalf("summary included %s", s)
			}
		}
		return "brief", nil
	})
	p, _ := projectHistory(history, nil)
	kind, err := r.filter(p, "", "overflow")
	if err != nil || kind != "summarized" || encode(p.Input[1:]) != encode(history[4:]) || encode(history) != original {
		t.Fatalf("required pair lost: %v", err)
	}
}

func TestSummaryProvenanceAndChunking(t *testing.T) {
	p := &projection{Through: 6, Input: items{{"role": "system", "content": "legacy"}, {"role": "user", "content": strings.Repeat("😀", 35000)}, {"role": "user", "content": "current"}}, Origins: []any{nil, 4, 5}}
	calls := 0
	r := memoryRunner(t, 457000, func(text string) (string, error) {
		calls++
		if !utf8.ValidString(text) || strings.Contains(text, "�") {
			t.Fatal("split Unicode character")
		}
		if calls == 1 {
			return "", errors.New("maximum context length")
		}
		return "summary", nil
	})
	if _, err := r.filter(p, "", "manual"); err != nil || calls < 4 || encode(p.Origins) != "[[[4,5],null],5]" {
		t.Fatalf("origins=%v calls=%d err=%v", p.Origins, calls, err)
	}
	p.Through++
	p.Input = append(p.Input, object{"role": "user", "content": "next"})
	p.Origins = append(p.Origins, 6)
	if _, err := r.filter(p, "", "overflow"); err != nil || encode(p.Origins) != "[[[4,6],null],6]" || len(p.Compactions) != 2 {
		t.Fatalf("origins=%v err=%v", p.Origins, err)
	}
}

func TestCompactionBudgetAndFailure(t *testing.T) {
	for _, target := range []int{799, 800, 801} {
		input := items{{"role": "user", "content": ""}, {"role": "assistant", "content": "reply"}, {"role": "user", "content": "current"}}
		input[0]["content"] = strings.Repeat("文", target-(estimate(input)+9)/10)
		p, _ := projectHistory(input, nil)
		r := memoryRunner(t, 1000, func(string) (string, error) { return "brief", nil })
		kind, err := r.filter(p, "", "pressure")
		if err != nil || (kind == "summarized") != (target >= 800) || r.usage["maxTokens"] != float64(800) || r.usage["compacting"] != false {
			t.Fatalf("target=%d kind=%s err=%v", target, kind, err)
		}
		p, _ = projectHistory(input, nil)
		r.cfg.AutoCompact = false
		if kind, err := r.filter(p, "", "pressure"); err != nil || kind != "" {
			t.Fatal("unexpected automatic compaction")
		}
		if kind, err := r.filter(p, "", "manual"); err != nil || kind != "summarized" {
			t.Fatal("manual compaction blocked")
		}
	}
	current := object{"role": "user", "content": "current"}
	big := object{"role": "user", "content": strings.Repeat("文", 1200)}
	for _, tc := range []struct {
		input   items
		auto    bool
		message string
	}{
		{items{big}, false, "自动整理已关闭"},
		{items{big}, true, "本轮输入"},
		{items{big, {"type": "function_call", "callId": "pending"}, current}, true, "配对"},
		{items{big, current}, true, "summary failed"},
	} {
		before := encode(tc.input)
		p, _ := projectHistory(tc.input, nil)
		r := memoryRunner(t, 1000, func(string) (string, error) { return "", errors.New("summary failed") })
		r.cfg.AutoCompact = tc.auto
		if _, err := r.filter(p, "", "pressure"); err == nil || !strings.Contains(err.Error(), tc.message) || before != encode(tc.input) {
			t.Fatalf("expected %s, got %v", tc.message, err)
		}
	}
}

func TestHistoryRoundTrip(t *testing.T) {
	in := items{{"role": "assistant", "reasoningContent": "opaque", "content": "reply", "toolCalls": items{{"id": "a", "name": "write", "arguments": object{}}, {"id": "b", "name": "read", "arguments": object{}}}}, {"role": "tool", "toolCallId": "b", "name": "read", "content": "done"}}
	history := importProtocol(in, nil)
	if !strings.Contains(encode(history), "execution_unknown") {
		t.Fatal("missing uncertain result")
	}
	history = append(history, toolResult("image", "get_node", items{{"type": "text", "text": "first"}, {"type": "input_text", "text": "second"}, {"type": "image", "image": "photo.png"}}))
	msgs := messages(history, "system", false)
	if msgs[1]["reasoning_content"] != "opaque" || msgs[2]["tool_call_id"] != "b" || msgs[4]["content"] != "first\nsecond" || !strings.Contains(encode(msgs[5]), "photo.png") {
		t.Fatal(encode(msgs))
	}
	if !json.Valid([]byte(encode(messages(history, "", true)))) {
		t.Fatal("invalid protocol projection")
	}
}
