package harness

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"time"

	"chatgpt2api/internal/util"
	"github.com/google/uuid"
)

var errYielded = errors.New("目标续跑已让出执行机会")

func (r *runner) model(params object) (object, error) {
	purpose := "turn"
	if params["summary"] == true {
		purpose = "summary"
	}
	hash := sha256.Sum256([]byte(encode([]string{r.cfg.SessionID, purpose})))
	params["promptCacheKey"] = fmt.Sprintf("agent-%x", hash[:24])
	id := uuid.NewString()
	const attempts = 6
	for n := 1; n <= attempts; n++ {
		if r.requests >= r.policy.ModelRequests {
			return nil, errors.New("本次执行已达到服务端模型请求上限，请稍后继续")
		}
		r.requests++
		diagnostic := object{"requestId": id, "attempt": n, "step": r.step, "purpose": purpose, "maxAttempts": attempts}
		params["diagnostic"] = diagnostic
		params["attempt"] = n
		result, err := r.call("model", util.CopyMap(params))
		if err == nil {
			if result["goalContinuationYielded"] == true {
				return nil, errYielded
			}
			if purpose == "turn" {
				r.diagnostic = diagnostic
			}
			return result, nil
		}
		if n == attempts || !r.policy.Retryable(err) {
			return nil, err
		}
		code := r.policy.FailureCode(err)
		var retry interface{ RetryAfter() time.Duration }
		var delay int64
		if errors.As(err, &retry) {
			if d := retry.RetryAfter(); d > 0 {
				delay = (d - 1).Milliseconds() + 1
			}
		}
		limited := delay > 0 || code == "RATE_LIMIT"
		if delay == 0 {
			delay = int64(float64(int(500)<<(n-1))*(0.9+rand.Float64()*0.2) + 0.5)
		}
		at := time.Now().UTC().Add(time.Duration(delay) * time.Millisecond)
		event := object{"diagnostic": diagnostic, "delayMs": delay, "retryAt": at.Format(time.RFC3339Nano), "rateLimited": limited, "failureCode": code}
		if int64(r.cfg.RetryWaitMs)+delay > RetryBudgetMS {
			const reason = "等待时间超过本次自动重试预算，进度已保存，请稍后继续。"
			event["retryWaitMs"] = r.cfg.RetryWaitMs
			event["status"] = "waiting"
			event["retryBudgetExceeded"] = true
			event["text"] = reason
			r.deferred = event
			return nil, errors.New(reason)
		}
		r.cfg.RetryWaitMs += int(delay)
		event["retryWaitMs"] = r.cfg.RetryWaitMs
		event["attempt"] = n
		if err = r.emit("retry", event); err != nil {
			return nil, err
		}
		wait := func() error {
			select {
			case <-r.ctx.Done():
				return r.ctx.Err()
			case <-time.After(time.Until(at)):
				return nil
			}
		}
		if r.policy.RetryWait != nil {
			err = r.policy.RetryWait(wait)
		} else {
			err = wait()
		}
		if err != nil {
			return nil, err
		}
	}
	return nil, errors.New("模型重试次数已用尽")
}

func conversationInput(input items) items {
	var out items
	truncate := func(text string) string { rs := []rune(text); return string(rs[:min(len(rs), 1200)]) }
	for i := len(input) - 1; i >= 0 && len(out) < 6; i-- {
		item := util.CopyMap(input[i])
		if item["role"] != "user" && item["role"] != "assistant" {
			continue
		}
		if text, ok := item["content"].(string); ok {
			item["content"] = truncate(text)
		} else {
			parts := items{}
			for _, part := range util.AsMapSlice(item["content"]) {
				if part["type"] == "input_text" || part["type"] == "output_text" {
					parts = append(parts, object{"type": part["type"], "text": truncate(str(part["text"]))})
				}
			}
			item["content"] = parts
		}
		out = append(out, item)
	}
	slices.Reverse(out)
	return out
}

func (r *runner) turn() error {
	r.step = r.Turns + 1
	r.diagnostic = nil
	if r.ValidationFailures >= 2 {
		return errors.New(r.ValidationError)
	}
	if len(r.AdditionalInput) > 0 {
		r.History = append(r.History, r.AdditionalInput...)
		r.AdditionalInput = nil
		if err := r.checkpoint(); err != nil {
			return err
		}
	}
	latest, err := r.call("context", object{})
	if err != nil {
		return err
	}
	for _, m := range util.AsMapSlice(latest["steering"]) {
		if slices.ContainsFunc(r.History, func(item object) bool { return item["steeringId"] == m["id"] }) {
			continue
		}
		item := importProtocol(items{{"role": "user", "content": m["content"]}}, nil)[0]
		item["steeringId"] = m["id"]
		r.CurrentStart = len(r.History)
		r.History = append(r.History, item)
		r.RepeatedRead = nil
	}
	// Preferences and validation feedback affect the budget but never enter durable history.
	instructions := str(latest["instructions"])
	transient := strings.Trim(str(latest["creativePreferences"])+"\n\n"+r.correction, "\n")
	budgetInstructions := strings.Trim(instructions+"\n\n"+transient, "\n")
	p, err := projectHistory(r.History, r.ModelContext)
	if err != nil {
		return err
	}
	if r.ModelContext == nil {
		p.Input = append(visualWindow(r.History[:r.CurrentStart], 0), r.History[r.CurrentStart:]...)
	}
	if r.cfg.Conversation {
		p.Input = conversationInput(p.Input)
	} else {
		if snapshot := str(latest["snapshot"]); snapshot != "" {
			previous := ""
			for i := len(p.Input) - 1; i >= 0; i-- {
				if p.Input[i]["contextSnapshot"] == true {
					previous = str(p.Input[i]["content"])
					break
				}
			}
			if snapshot != previous {
				p.Input = append(p.Input, object{"role": "user", "content": snapshot, "contextSnapshot": true})
				p.Origins = append(p.Origins, []any{})
			}
		}
		if _, err = r.filter(p, budgetInstructions, "pressure"); err != nil {
			if saveErr := r.checkpoint(); saveErr != nil {
				return saveErr
			}
			return err
		}
		r.ModelContext = p
		if err = r.checkpoint(); err != nil {
			return err
		}
	}
	settings := object{"parallelToolCalls": false}
	if r.allowed[r.cfg.CompletionTool] {
		settings["toolChoice"] = "required"
	}
	invalid, compactions := 0, 0
	for {
		msgs := messages(p.Input, instructions, false)
		if transient != "" {
			msgs = append(msgs, object{"role": "user", "content": transient})
		}
		turn := r.cfg.Bootstrap
		r.cfg.Bootstrap = nil
		if turn == nil {
			params := object{"input": p.Input, "messages": msgs, "tools": r.tools, "modelSettings": settings}
			if r.usage != nil {
				params["contextUsage"] = r.usage
			}
			turn, err = r.model(params)
			if err != nil {
				if r.cfg.Conversation || !r.cfg.AutoCompact || !contextLimit.MatchString(err.Error()) || compactions >= 3 {
					return err
				}
				next := *p
				changed, filterErr := r.filter(&next, budgetInstructions, "overflow")
				if filterErr != nil {
					return filterErr
				}
				if changed == "" || estimate(next.Input) >= estimate(p.Input) {
					return err
				}
				p = &next
				r.ModelContext = p
				if saveErr := r.checkpoint(); saveErr != nil {
					return saveErr
				}
				compactions++
				continue
			}
		}
		calls := util.AsMapSlice(turn["tool_calls"])
		malformed := !validCalls(turn["tool_calls"], calls, r.History)
		var batch object
		if malformed {
			batch = object{"error": "工具调用格式无效或 ID 已使用，请提供有效 JSON 对象参数和新的调用 ID。"}
		} else {
			batch, err = r.call("prepare", object{"turn": turn, "diagnostic": r.diagnostic})
			if err != nil {
				return err
			}
			if str(batch["error"]) == "" && str(batch["question"]) == "" && len(calls) > 1 && slices.ContainsFunc(calls, func(c object) bool { return callName(c) == r.cfg.CompletionTool }) {
				batch["error"] = "完成工具必须单独调用，请先处理其他操作。"
			}
		}
		if reason := str(batch["error"]); reason != "" {
			r.ValidationFailures++
			r.ValidationError = reason
			r.correction = "服务端校验反馈：" + reason + "。本批未执行任何工具，请纠正后继续。"
			if malformed || batch["errorCode"] == "duplicate_call_id" || len(calls) == 0 && r.cfg.CompletionTool != "" {
				if invalid > 0 {
					return errors.New(reason)
				}
				invalid++
				transient = strings.Trim(transient+"\n\n"+r.correction, "\n")
				if err = r.emit("retry", object{"attempt": 1, "validation": true, "diagnostic": r.diagnostic}); err != nil {
					return err
				}
				continue
			}
		} else {
			r.correction = ""
			r.ValidationFailures = 0
			r.ValidationError = ""
		}
		r.History = append(r.History, modelOutput(turn, calls)...)
		r.Pending = calls
		if r.Pending == nil {
			r.Pending = items{}
		}
		r.Batch = batch
		r.ModelAttempt = r.diagnostic
		r.Output = str(turn["text_response"])
		return nil
	}
}

func validCalls(raw any, calls, history items) bool {
	switch v := raw.(type) {
	case []any:
		if len(v) != len(calls) {
			return false
		}
	case items, nil:
	default:
		return false
	}
	seen := map[string]bool{}
	for _, item := range history {
		if item["type"] == "function_call" {
			seen[util.Clean(item["callId"])] = true
		}
	}
	for _, c := range calls {
		id := strings.TrimSpace(str(c["id"]))
		var args object
		if id == "" || seen[id] || callName(c) == "" || json.Unmarshal([]byte(str(util.StringMap(c["function"])["arguments"])), &args) != nil || args == nil {
			return false
		}
		seen[id] = true
	}
	return true
}
