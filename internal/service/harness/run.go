package harness

import (
	"chatgpt2api/internal/util"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
)

// Keep the persisted format stable for outstanding approvals and receipts.
const version = "langgraph-1"
const RetryBudgetMS = 30000

type Handler func(string, object) (any, error)
type Policy struct {
	Document      string
	ModelRequests int
	Retryable     func(error) bool
	FailureCode   func(error) string
	RetryWait     func(func() error) error
}
type config struct {
	SessionID, CompletionTool, State, AnswerCallID, Instructions                  string
	Tools, Input, Legacy, InputProtocol                                           items
	ModelContext                                                                  *projection
	Bootstrap                                                                     object
	RejectCallIDs, OmittedCallIDs, RepeatReminderTools, RepeatReminderIgnoreTools []string
	MaxTurns, GoalContinuation, ContextWindowTokens, RetryWaitMs                  int
	Conversation, Compact, HostModelTurn, PreserveRetryCheckpoint                 bool
	AutoCompact                                                                   bool
}
type state struct {
	Version            string      `json:"version"`
	History            items       `json:"history"`
	CurrentStart       int         `json:"currentStart"`
	Pending            items       `json:"pending"`
	Turns              int         `json:"turns"`
	MaxTurns           int         `json:"maxTurns"`
	Status             string      `json:"status"`
	Output             string      `json:"output,omitempty"`
	ModelContext       *projection `json:"modelContext,omitempty"`
	ModelAttempt       object      `json:"modelAttempt,omitempty"`
	Batch              object      `json:"batch,omitempty"`
	AdditionalInput    items       `json:"additionalInput,omitempty"`
	ValidationFailures int         `json:"validationFailures,omitempty"`
	ValidationError    string      `json:"validationError,omitempty"`
	RepeatedRead       object      `json:"repeatedRead,omitempty"`
}
type runner struct {
	ctx    context.Context
	handle Handler
	policy Policy
	cfg    config
	state
	stored            items
	usage, diagnostic object
	step, requests    int
	correction        string
	tools             items
	allowed           map[string]bool
	deferred          object
}

func Run(ctx context.Context, raw object, handle Handler, policy Policy) error {
	r := runner{ctx: ctx, handle: handle, policy: policy, allowed: map[string]bool{}}
	r.cfg = config{AutoCompact: true, ContextWindowTokens: 457000}
	data, err := json.Marshal(raw)
	if err != nil {
		return err
	}
	if err = json.Unmarshal(data, &r.cfg); err != nil {
		return err
	}
	if r.cfg.MaxTurns <= 0 {
		r.cfg.MaxTurns = 40
	}
	if r.cfg.ContextWindowTokens < 2 || r.cfg.ContextWindowTokens > 9007199254740991 {
		return errors.New("上下文上限必须是大于 1 的安全整数")
	}
	if r.cfg.HostModelTurn {
		r.step = 1
		if _, err = r.model(object{}); err != nil {
			return err
		}
		return r.emit("finish", object{})
	}
	r.tools = items{}
	for _, tool := range r.cfg.Tools {
		def := util.CopyMap(util.StringMap(tool["function"]))
		def["type"] = "function"
		r.allowed[str(def["name"])] = true
		r.tools = append(r.tools, def)
	}
	v, err := handle("session", object{"action": "get"})
	if err != nil {
		return err
	}
	r.stored = util.AsMapSlice(v)
	if err := r.restoreDocument(r.stored); err != nil {
		return err
	}
	if p := r.cfg.ModelContext; p != nil {
		if err := r.restoreDocument(p.Input); err != nil {
			return err
		}
	}
	if r.cfg.Compact {
		return r.compact()
	}
	if err = r.restore(); err != nil {
		return err
	}
	err = r.run()
	if err != nil && r.deferred != nil && r.cfg.PreserveRetryCheckpoint {
		return r.emit("finish", r.deferred)
	}
	return err
}
func (r *runner) call(method string, params object) (object, error) {
	if err := r.ctx.Err(); err != nil {
		return nil, err
	}
	v, err := r.handle(method, params)
	return util.StringMap(v), err
}
func (r *runner) emit(method string, params object) error {
	_, err := r.call(method, params)
	return err
}

func (r *runner) restore() error {
	c := &r.cfg
	if c.State != "" {
		if err := json.Unmarshal([]byte(c.State), &r.state); err != nil {
			return err
		}
		if err := r.restoreDocument(r.History); err != nil {
			return err
		}
		if r.ModelContext != nil {
			if err := r.restoreDocument(r.ModelContext.Input); err != nil {
				return err
			}
		}
		if r.Version != version {
			if err := r.migrate(); err != nil {
				return err
			}
		}
		if r.CurrentStart < 0 || r.CurrentStart > len(r.History) || r.MaxTurns <= 0 {
			return errors.New("Agent 检查点格式无效")
		}
		if r.Status == "waiting" {
			r.Status = "running"
		}
		r.ValidationFailures = 0
		r.ValidationError = ""
		r.RepeatedRead = nil
		if len(c.RejectCallIDs) > 0 && len(c.Input) > 0 {
			r.AdditionalInput = c.Input
		}
		if p := c.ModelContext; p != nil && p.Through <= len(r.History) && (r.ModelContext == nil || p.Through >= r.ModelContext.Through) {
			r.ModelContext = p
		}
		return nil
	}
	history := append(slices.Clone(r.stored), importProtocol(c.Legacy, c.OmittedCallIDs)...)
	input := c.Input
	if c.InputProtocol != nil {
		input = importProtocol(c.InputProtocol, nil)
	}
	r.state = state{Version: version, History: append(history, input...), CurrentStart: len(history), Pending: items{}, MaxTurns: c.MaxTurns, Status: "running"}
	if p := c.ModelContext; p != nil && p.Through <= r.CurrentStart {
		p.Input = visualWindow(p.Input, 0)
		r.ModelContext = p
	}
	if calls := util.AsMapSlice(c.Bootstrap["tool_calls"]); len(calls) > 0 {
		pending := map[string]bool{}
		for _, item := range r.stored {
			id := str(item["callId"])
			switch item["type"] {
			case "function_call":
				pending[id] = true
			case "function_call_result":
				delete(pending, id)
			}
		}
		for _, call := range calls {
			if !pending[str(call["id"])] {
				return nil
			}
		}
		r.Pending = calls
		r.Batch = approvalBatch(calls)
		c.Bootstrap = nil
	}
	return nil
}

func (r *runner) checkpoint() error {
	n := len(r.stored)
	if len(r.History) < n || n > 0 && !reflect.DeepEqual(r.History[:n], r.stored) {
		return errors.New("Agent 历史与检查点不一致，已保留原始记录")
	}
	data, err := json.Marshal(r.storedState())
	if err != nil {
		return err
	}
	if len(data) > 16<<20 {
		return errors.New("Agent 检查点超过存储上限，已保留上次保存的进度")
	}
	ids := []string{}
	for _, item := range r.History {
		if item["type"] == "function_call_result" {
			ids = append(ids, str(item["callId"]))
		}
	}
	params := object{"state": string(data), "committedCallIds": ids, "messages": messages(r.History, "", true)}
	if r.usage != nil {
		params["contextUsage"] = r.usage
	}
	if err = r.emit("checkpoint", params); err != nil {
		return err
	}
	if n == len(r.History) {
		return nil
	}
	tail := r.storedItems(r.History[n:])
	id := fmt.Sprintf("%x", sha256.Sum256([]byte(encode([]any{n, tail}))))
	if err = r.emit("session", object{"action": "transaction", "operationId": id, "transaction": object{"type": "append_items", "items": tail}}); err != nil {
		return err
	}
	r.stored = r.History
	return nil
}

func needsAnswer(call object) bool {
	name := callName(call)
	return name == "ask_user_question" || name == "delete_node"
}
func approvalBatch(calls items) object {
	for _, call := range calls {
		if needsAnswer(call) {
			return object{"question": call["id"]}
		}
	}
	return object{}
}
func (r *runner) run() error {
	round := 0
	if err := r.checkpoint(); err != nil {
		return err
	}
	for r.Status != "finished" {
		if err := r.ctx.Err(); err != nil {
			return err
		}
		if len(r.Pending) > 0 {
			call := r.Pending[0]
			id := str(call["id"])
			question := str(r.Batch["question"])
			if needsAnswer(call) && str(r.Batch["error"]) == "" && (question == "" || question == id) && r.cfg.AnswerCallID != id && !slices.Contains(r.cfg.RejectCallIDs, id) {
				r.Status = "waiting"
				if err := r.checkpoint(); err != nil {
					return err
				}
				ids := []string{}
				for _, c := range r.Pending {
					if needsAnswer(c) {
						ids = append(ids, str(c["id"]))
					}
				}
				return r.emit("pause", object{"state": encode(r.storedState()), "messages": messages(r.History, "", true), "callIds": ids})
			}
			if err := r.executeTool(call); err != nil {
				return err
			}
			r.Pending = r.Pending[1:]
		} else {
			if r.Turns >= r.MaxTurns {
				if round >= r.cfg.GoalContinuation {
					return r.exhausted()
				}
				round++
				reply, err := r.call("goal_continue", object{"round": round})
				if err != nil {
					return err
				}
				if reply["allowed"] != true {
					return r.exhausted()
				}
				r.MaxTurns = r.Turns + r.cfg.MaxTurns
				if err := r.checkpoint(); err != nil {
					return err
				}
			}
			if err := r.turn(); err != nil {
				if round > 0 && errors.Is(err, errYielded) {
					return r.exhausted()
				}
				return err
			}
			r.Turns++
			if len(r.Pending) == 0 {
				r.Status = "finished"
			}
		}
		if err := r.checkpoint(); err != nil {
			return err
		}
	}
	text := r.Output
	if text == "" {
		text = "本轮处理完成。"
	}
	return r.emit("finish", object{"status": "success", "text": text, "state": encode(r.storedState()), "messages": messages(r.History, "", true)})
}
func (r *runner) exhausted() error {
	return r.emit("finish", object{"status": "waiting", "text": "已保存当前进度，可以继续完成剩余步骤。", "exhausted": true, "messages": messages(r.History, "", true)})
}

func (r *runner) executeTool(call object) error {
	id, name := str(call["id"]), callName(call)
	var result, repeated object
	var visuals items
	switch {
	case str(r.Batch["error"]) != "":
		code := "dependency_failed"
		if r.Batch["failedCallId"] == id {
			code = str(r.Batch["errorCode"])
			if code == "" {
				code = "invalid_tool_arguments"
			}
		}
		result = object{"ok": false, "code": code, "message": r.Batch["error"]}
	case str(r.Batch["question"]) != "" && r.Batch["question"] != id:
		result = object{"ok": false, "code": "waiting_for_user", "message": "本批未执行，等待用户回答"}
	case slices.Contains(r.cfg.RejectCallIDs, id):
		result = object{"ok": false, "code": "rejected", "message": "用户拒绝了此操作"}
	case !r.allowed[name]:
		result = object{"ok": false, "code": "unknown_tool", "message": "未知工具"}
	default:
		var args object
		if strings.TrimSpace(id) == "" || json.Unmarshal([]byte(str(util.StringMap(call["function"])["arguments"])), &args) != nil || args == nil {
			return errors.New("工具调用格式无效")
		}
		response, err := r.call("tool", object{"id": id, "name": name, "arguments": args, "diagnostic": r.ModelAttempt})
		if err != nil {
			return err
		}
		result = util.StringMap(response["result"])
		visuals = util.AsMapSlice(response["visuals"])
		if slices.Contains(r.cfg.RepeatReminderTools, name) {
			digest := fmt.Sprintf("%x", sha256.Sum256([]byte(encode([]any{name, args, result, visuals}))))
			count := 1
			if r.RepeatedRead["digest"] == digest {
				count += util.ToInt(r.RepeatedRead["count"], 0)
			}
			repeated = object{"digest": digest, "count": count}
			if count == 3 || count == 5 || count == 8 {
				result = util.CopyMap(result)
				result["repeatedReadReminder"] = "该只读调用的参数与结果连续多次未变。请先核对已有结果，改查相关节点、等待已有任务推进，或说明当前阻塞。"
			}
		} else if slices.Contains(r.cfg.RepeatReminderIgnoreTools, name) {
			repeated = r.RepeatedRead
		}
	}
	var output any = encode(result)
	if len(visuals) > 0 {
		output = append(items{{"type": "text", "text": output}}, visuals...)
	}
	r.History = append(r.History, toolResult(id, name, output))
	r.RepeatedRead = repeated
	if text, ok := result["text"].(string); ok {
		r.Output = text
	}
	if name == r.cfg.CompletionTool && result["ok"] == true {
		r.Status = "finished"
	}
	return nil
}
