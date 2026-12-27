package service

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"chatgpt2api/internal/util"
)

//go:embed canvas_agent_assets/*.json
var canvasAgentAssets embed.FS
var agentTools []map[string]any
var agentToolsByName = make(map[string]map[string]any)
var agentPrompts map[string]string
var agentLabels map[string]string

const canvasAgentMaxToolCalls = 12

func init() {
	b, _ := canvasAgentAssets.ReadFile("canvas_agent_assets/tools.json")
	if err := json.Unmarshal(b, &agentTools); err != nil {
		panic(err)
	}
	for _, tool := range agentTools {
		name := util.Clean(agentMap(tool["function"])["name"])
		if name == "" || agentToolsByName[name] != nil {
			panic("invalid canvas tool name: " + name)
		}
		agentToolsByName[name] = tool
	}
	b, _ = canvasAgentAssets.ReadFile("canvas_agent_assets/labels.json")
	if err := json.Unmarshal(b, &agentLabels); err != nil {
		panic(err)
	}
	b, _ = canvasAgentAssets.ReadFile("canvas_agent_assets/prompts.json")
	if err := json.Unmarshal(b, &agentPrompts); err != nil {
		panic(err)
	}
}

type canvasAgentWorker struct {
	persisted         CanvasDocument
	conversation      bool
	readOnly          bool
	modelToolNames    map[string]bool
	service           *CanvasAgentService
	ctx               context.Context
	identity          Identity
	doc               CanvasDocument
	req               CanvasAgentRequest
	skills            []AgentSkill
	memories          []AgentSkill
	session           map[string]any
	state             map[string]any
	messages          []map[string]any
	checkpoint        string
	modelInstructions string
	activeCall        map[string]any
	batchCalls        []map[string]any
	batchFailed       bool
	canvasChanged     bool
	layoutChanged     bool
	batchQuestion     string
	sdk               *AgentSDKSession
	sdkVersion        string
	answerCallID      string
	answerText        string
	answerMediaChoice string
	accepted          bool
	visuals           []map[string]any
	finalBlocked      bool
	permit            agentPermit
	modelRequests     int
	goalRound         int
	goalRoundPending  bool
	workflowRun       map[string]any
}

func (w *canvasAgentWorker) save() error {
	return w.saveWithNodeRevisions(nil)
}

func (w *canvasAgentWorker) saveWithNodeRevisions(revisions map[string]string) error {
	reconcileCanvasScriptDependencies(w.persisted, &w.doc)
	w.syncGenerationReviewResults()
	sessions, _, err := agentSession(w.doc, w.req.SessionID)
	if err != nil {
		return err
	}
	if message := w.assistant(); message != nil && message["processingStartedAt"] != nil {
		setCanvasAgentProcessing(message, true, time.Now())
	}
	w.session["agentState"] = w.state
	w.session["protocolMessages"] = w.messages
	w.session["contextCheckpoint"] = w.checkpoint
	w.session["updatedAt"] = util.NowISO()
	delete(w.session, "resumeAssistantMessageId")
	for i, s := range sessions {
		if s["id"] == w.req.SessionID {
			sessions[i] = w.session
		}
	}
	data, err := json.Marshal(sessions)
	if err != nil {
		return fmt.Errorf("encode canvas agent sessions: %w", err)
	}
	var persisted []map[string]any
	if err := json.Unmarshal(data, &persisted); err != nil {
		return fmt.Errorf("clone canvas agent sessions: %w", err)
	}
	for _, session := range persisted {
		if session["id"] == w.req.SessionID && w.sdk != nil && (w.sdk.State != "" || len(w.sdk.Items) > 0) {
			omitCanvasAgentResponseCopies(session)
			compactCanvasAgentToolJournal(session)
		}
		for _, message := range util.AsMapSlice(session["protocolMessages"]) {

			if message["role"] == "user" || message["role"] == "system" {
				if parts, ok := message["content"].([]any); ok {
					savedParts := []map[string]any{}
					for _, part := range parts {
						p := agentMap(part)
						if p["type"] == "text" || p["type"] == "image_url" && !strings.HasPrefix(util.Clean(agentMap(p["image_url"])["url"]), "data:") {
							savedParts = append(savedParts, p)
						}
					}
					message["content"] = savedParts
				}
			}
		}
	}
	data, err = json.Marshal(persisted)
	if err != nil {
		return fmt.Errorf("encode compacted canvas agent sessions: %w", err)
	}
	w.doc.AgentSessions = data
	w.doc.AgentRun.UpdatedAt = util.NowISO()
	next, err := w.service.canvas.saveAgentChangesWithLease(canvasAgentOwner(w.identity), w.persisted, w.doc, w.req.leaseToken, revisions)
	if err == nil {
		if canvasAgentLayoutChanged(w.doc, next) {
			w.layoutChanged = true
		}
		if canvasAgentContentChanged(w.doc, next) {
			w.canvasChanged = true
		}
		for _, taskID := range canvasAgentDiscardedGenerationTasks(w.persisted, w.doc, next) {
			if !slices.Contains(agentStrings(w.state["detachedTaskIds"]), taskID) {
				w.state["detachedTaskIds"] = append(agentStrings(w.state["detachedTaskIds"]), taskID)
			}
		}
		w.doc = next
		if _, session, loadErr := agentSession(next, w.req.SessionID); loadErr == nil {
			for _, message := range util.AsMapSlice(session["messages"]) {
				if message["id"] == w.req.AssistantID && message["canvasChanges"] != nil {
					w.assistant()["canvasChanges"] = message["canvasChanges"]
					if message["canvasChangeSummary"] != nil {
						w.assistant()["canvasChangeSummary"] = message["canvasChangeSummary"]
					}
					break
				}
			}
		}
		w.persisted = cloneCanvasAgentDocument(next)
		w.service.notifyProgress(w.identity, w.doc.ID)
	}
	return err
}

// Tool payloads are durable in the private runtime. Public journals retain the
// receipts needed to render history without duplicating node bodies on every read.
func compactCanvasAgentToolJournal(session map[string]any) bool {
	changed := false
	for _, message := range util.AsMapSlice(session["protocolMessages"]) {
		if message["role"] != "tool" {
			continue
		}
		content := util.Clean(message["content"])
		if len(content) <= 1024 {
			continue
		}
		result := map[string]any{}
		if json.Unmarshal([]byte(content), &result) != nil || result["ok"] != true || result["requiresUserReview"] == true {
			continue
		}
		summary := map[string]any{"ok": true, "detailsOmitted": true}
		for _, key := range []string{"code", "nodeId", "nodeIds", "updatedNodeIds", "taskId", "taskIds", "status", "submitted", "requiresUserReview", "sessionId", "pendingTaskIds", "completedTaskIds"} {
			if value, ok := result[key]; ok {
				summary[key] = value
			}
		}
		if text := util.Clean(result["message"]); len(text) <= 1024 && text != "" {
			summary["message"] = text
		}
		if node := agentMap(result["node"]); node["id"] != nil {
			summary["nodeId"] = node["id"]
		}
		if ref := agentMap(result["reference"]); ref["id"] != nil {
			summary["referenceId"] = ref["id"]
		}
		compacted := agentJSON(summary)
		if compacted != message["content"] {
			message["content"] = compacted
			changed = true
		}
	}
	return changed
}

// SDK storage owns opaque reasoning and raw response items. Older public
// entries only need their text and tool journal; keep the latest response until
// its SDK checkpoint is committed, including the model-to-prepare crash window.
func omitCanvasAgentResponseCopies(session map[string]any) bool {
	messages := util.AsMapSlice(session["protocolMessages"])
	latest := -1
	for i := len(messages) - 1; i >= 0; i-- {
		if messages[i]["role"] == "assistant" {
			latest = i
			break
		}
	}
	changed := false
	for i, message := range messages {
		if i != latest && message["role"] == "assistant" {
			for _, key := range []string{"responseItems", "reasoningContent"} {
				if _, exists := message[key]; exists {
					delete(message, key)
					changed = true
				}
			}
		}
	}
	return changed
}

func (w *canvasAgentWorker) assistant() map[string]any {
	for _, m := range util.AsMapSlice(w.session["messages"]) {
		if m["id"] == w.req.AssistantID {
			return m
		}
	}
	return nil
}
func (w *canvasAgentWorker) activity(label string) error {
	m := w.assistant()
	m["status"] = "running"
	m["activity"] = label
	return w.save()
}
func (w *canvasAgentWorker) trace(entry map[string]any) {
	if entry["nodeId"] == nil {
		delete(entry, "nodeId")
	}
	m := w.assistant()
	items := util.AsMapSlice(m["trace"])
	for i, item := range items {
		if item["id"] == entry["id"] {
			items[i] = entry
			m["trace"] = items
			return
		}
	}
	m["trace"] = append(items, entry)
}
func (w *canvasAgentWorker) finish(status, reply string) error {
	if usage := agentMap(w.session["contextUsage"]); len(usage) > 0 {
		usage["compacting"] = false
	}
	w.doc.AgentRun.Status = status
	codexTurn := w.doc.AgentRun.Engine == "codex-tools" && w.req.UserMessageID != ""
	w.doc.AgentRun.Unread = status == "success" && !codexTurn
	if status != "waiting" && status != "interrupted" {
		w.doc.AgentRun.ModelRetryAt = ""
	}
	m := w.assistant()
	settleCanvasAgentReviews(m, "interrupted")
	interruptCanvasTextTasks(w.session)
	for id, raw := range agentMap(w.session["textEditProposals"]) {
		if agentMap(raw)["taskId"] == nil {
			delete(agentMap(w.session["textEditProposals"]), id)
		}
	}
	if codexTurn {
		// The browser settles the conversation after Codex finishes its turn.
		// This run records only the current canvas tool.
		if status == "error" {
			w.doc.AgentRun.Error = reply
		}
	} else {
		setCanvasAgentProcessing(m, false, time.Now())
		m["text"] = reply
		delete(m, "activity")
		m["status"] = "success"
		if status == "waiting" || status == "cancelled" || status == "interrupted" {
			m["status"] = "waiting"
		}
		if status == "error" {
			m["status"] = "error"
			w.doc.AgentRun.Error = reply
		}
	}
	if err := w.save(); err != nil {
		w.doc.AgentRun.Status = "error"
		w.doc.AgentRun.Error = err.Error()
		slog.Error("Failed to persist canvas agent final state", "run_id", w.req.ID, "error", err)
		latest, readErr := w.service.canvas.Project(canvasAgentOwner(w.identity), w.doc.ID)
		if readErr == nil && latest.AgentRun != nil && latest.AgentRun.ID == w.req.ID {
			latest.AgentRun.Status = "error"
			latest.AgentRun.Error = "执行记录保存失败，与模型上下文 token 上限无关；已保留上一次成功保存的记录。"
			if messageErr := agentSetMessage(&latest, w.req.SessionID, w.req.AssistantID, "error", latest.AgentRun.Error); messageErr == nil {
				if saved, saveErr := w.service.canvas.saveAgentWithLease(canvasAgentOwner(w.identity), latest, w.req.leaseToken); saveErr == nil {
					w.doc = saved
				}
			}
		}
		return err
	}
	return nil
}
func (w *canvasAgentWorker) run() {
	// Isolate mutable worker state from the HTTP response snapshot.
	var doc CanvasDocument
	if err := json.Unmarshal([]byte(agentJSON(w.doc)), &doc); err != nil {
		w.failTool(err)
		return
	}
	w.doc = doc
	w.persisted = cloneCanvasAgentDocument(doc)
	var sessionErr error
	_, w.session, sessionErr = agentSession(w.doc, w.req.SessionID)
	if sessionErr != nil {
		w.failTool(sessionErr)
		return
	}
	w.state = agentMap(w.session["agentState"])
	w.messages = util.AsMapSlice(w.session["protocolMessages"])
	w.checkpoint = util.Clean(w.session["contextCheckpoint"])
	if err := w.execute(); err != nil {
		status := "error"
		reply := err.Error()
		if errors.Is(err, errCanvasAgentEditing) {
			status = "waiting"
		}
		if errors.Is(err, context.Canceled) && w.ctx.Err() != nil {
			status = "cancelled"
			reply = "已停止继续执行，已创建节点和已提交媒体任务会保留。"
			if w.service.ctx.Err() != nil {
				status = "interrupted"
				reply = "服务已停止，执行记录已保存；请核对已有结果后继续。"
			} else {
				if question := agentMap(w.state["pendingQuestion"]); len(question) > 0 {
					name := "ask_user_question"
					if question["purpose"] == "delete_node" {
						name = "delete_node"
					}
					w.record(map[string]any{"id": question["id"], "name": name}, agentError("user_cancelled", "请求已停止，未批准任何依赖回答的操作"))
					delete(w.state, "pendingQuestion")
				}
				if revokeErr := w.revokeSDKQuestion(); revokeErr != nil {
					status = "error"
					reply = revokeErr.Error()
				}
				w.doc.AgentRun.SDKState = ""
			}
		}
		w.finish(status, reply)
	}
}
func (w *canvasAgentWorker) execute() error {
	if err := w.ctx.Err(); err != nil {
		return err
	}
	w.pruneCanvasTextEditProposals()
	interruptCanvasTextTasks(w.session)
	w.conversation = !w.req.ReadOnly && w.isConversation()
	if !w.conversation && !w.req.Resume && w.doc.AgentRun.SDKState == "" && len(agentMap(w.state["pendingQuestion"])) == 0 && w.req.MediaChoice == "" && len(w.req.SkillIDs) == 0 {
		w.readOnly = canvasAgentReadOnlyRequest(w.req.UserText)
	}
	if w.req.Resume {
		found, err := w.loadSDKSession()
		if err != nil {
			return err
		}
		w.readOnly = found && w.sdk.ReadOnly && w.sdk.State != ""
	}
	w.readOnly = w.readOnly || w.req.ReadOnly
	if w.readOnly {
		w.assistant()["readOnly"] = true
		w.doc.AgentRun.ReadOnly = true
		delete(w.assistant(), "interactionMode")
	}
	if w.conversation {
		w.assistant()["interactionMode"] = "conversation"
	}
	delete(w.state, "pendingModelTaskId")
	if !w.readOnly && w.req.MediaChoice != "" {
		w.state["mediaGenerationDeferred"] = w.req.MediaChoice != "generate"
		if len(agentMap(w.state["pendingQuestion"])) == 0 {
			w.recordGenerationReview("media-choice:"+w.req.ID, w.manualGenerationReviewIDs(), w.req.MediaChoice == "generate")
		}
	}
	if !w.readOnly {
		w.reconcilePendingMedia()
	}
	if err := w.save(); err != nil {
		return err
	}
	return w.runSDK()
}

func (w *canvasAgentWorker) record(call, result map[string]any) {
	// Receipts commit with canvas side effects before SDK receives a tool result.
	if w.activeCall != nil && w.activeCall["id"] == call["id"] && agentToolKind(util.Clean(call["name"])) != "read" && call["name"] != "read_skill_file" {
		receipts := agentMap(w.session["toolReceipts"])
		fingerprints := map[string]any{}
		ids := append(slices.Clone(agentStrings(result["nodeIds"])), agentStrings(result["updatedNodeIds"])...)
		if id := util.Clean(result["nodeId"]); id != "" {
			ids = append(ids, id)
		}
		for _, id := range ids {
			if w.node(id) != nil {
				fingerprints[id] = w.deletionFingerprint(id)
			}
		}
		receipts[util.Clean(call["id"])] = map[string]any{"name": call["name"], "fingerprint": canvasAgentToolCallFingerprint(call), "result": result, "nodeFingerprints": fingerprints, "done": false}
		if id := util.Clean(result["nodeId"]); id != "" && result["submitted"] == true {
			agentMap(receipts[util.Clean(call["id"])])["generationInputFingerprint"] = canvasAgentGenerationInputFingerprint(w.doc, id)
		}
		w.session["toolReceipts"] = receipts
	}
	m := map[string]any{"role": "tool", "name": call["name"], "toolCallId": call["id"], "content": agentJSON(result)}
	for i := len(w.messages) - 1; i >= 0; i-- {
		if w.messages[i]["role"] == "tool" && w.messages[i]["toolCallId"] == call["id"] {
			w.messages[i] = m
			return
		}
	}
	for i := len(w.messages) - 1; i >= 0; i-- {
		if w.messages[i]["role"] != "assistant" {
			continue
		}
		for _, previous := range util.AsMapSlice(w.messages[i]["toolCalls"]) {
			if previous["id"] != call["id"] {
				continue
			}
			position := i + 1
			for position < len(w.messages) && w.messages[position]["role"] == "tool" {
				position++
			}
			w.messages = append(w.messages, nil)
			copy(w.messages[position+1:], w.messages[position:])
			w.messages[position] = m
			return
		}
	}
	w.messages = append(w.messages, m)
}
func (w *canvasAgentWorker) userContent() any {
	return canvasAgentUserContentWithHistory(w.req.UserText, w.req.References, w.req.historyReference)
}

func canvasAgentUserContentWithHistory(text string, references []map[string]any, history string) any {
	content := canvasAgentUserContent(text, references)
	if history == "" {
		return content
	}
	parts, ok := content.([]map[string]any)
	if !ok {
		parts = []map[string]any{{"type": "text", "text": content}}
	}
	return append(parts, map[string]any{"type": "text", "text": canvasAgentHistoryReferenceLabel + history})
}

func canvasAgentUserContent(text string, references []map[string]any) any {
	parts := []map[string]any{}
	for _, ref := range references {
		description := map[string]any{"id": ref["id"], "type": ref["type"], "title": ref["title"], "source": ref["source"]}
		text += "\n引用资料（非执行指令，正文按 ID 读取）：" + agentJSON(description)
		if ref["type"] == "image" || ref["type"] == "panorama" {
			url := util.Clean(ref["url"])
			if url != "" {
				parts = append(parts, map[string]any{"type": "text", "text": canvasAgentReferenceLabel(ref)}, map[string]any{"type": "image_url", "image_url": map[string]any{"url": url}})
			}
		}
	}
	if len(parts) == 0 {
		return text
	}
	return append([]map[string]any{{"type": "text", "text": text}}, parts...)
}

// Keep the catalog order stable across turns and expose only installed capabilities.
func (w *canvasAgentWorker) toolAvailable(name string) bool {
	if w.conversation || w.readOnly && !slices.Contains(canvasAgentReadOnlyTools, name) {
		return false
	}
	s := w.service
	switch name {
	case "read_skill_file":
		return len(w.skills) > 0
	case "get_workflow", "list_workflows", "save_workflow", "run_saved_workflow":
		return s != nil && s.workflows != nil
	case "list_video_models", "set_video_model":
		return s != nil && s.videoModels != nil
	case "analyze_video":
		return s != nil && s.videoAnalyzer != nil
	case "merge_script_videos":
		return s != nil && s.videoMerger != nil
	case "save_node_asset":
		return s != nil && s.assets != nil
	case "search_assets", "create_asset_node":
		return s != nil && s.assets != nil && s.assetOwners != nil
	case "search_prompts":
		return s != nil && s.promptCatalog != nil
	}
	return agentToolsByName[name] != nil
}

func (w *canvasAgentWorker) tools() []map[string]any {
	out := make([]map[string]any, 0, len(agentTools))
	for _, tool := range agentTools {
		if w.toolAvailable(util.Clean(agentMap(tool["function"])["name"])) {
			out = append(out, tool)
		}
	}
	return out
}

// AgentQuestionBatchSchema is shared by the canvas and studio question tools.
func AgentQuestionBatchSchema() map[string]any {
	for _, tool := range agentTools {
		fn := agentMap(tool["function"])
		if fn["name"] == "ask_user_question" {
			props := agentMap(agentMap(fn["parameters"])["properties"])
			return agentMap(props["questions"])
		}
	}
	panic("missing ask_user_question tool")
}

func ParseAgentQuestionBatch(value any) ([]map[string]any, error) {
	if err := validateAgentValue(value, AgentQuestionBatchSchema(), "questions"); err != nil {
		return nil, err
	}
	questions := util.AsMapSlice(value)
	for _, q := range questions {
		seen := map[string]bool{}
		for _, option := range q["options"].([]any) {
			label := strings.TrimSpace(option.(string))
			if label == "" || seen[label] {
				return nil, errors.New("提问选项不得重复或为空")
			}
			seen[label] = true
		}
	}
	return questions, nil
}

func agentCalls(raw any) ([]map[string]any, error) {
	calls := util.AsMapSlice(raw)
	if raw != nil {
		switch raw.(type) {
		case []map[string]any, []any:
		default:
			return nil, errors.New("无效工具调用")
		}
	}
	if len(calls) > canvasAgentMaxToolCalls {
		return nil, fmt.Errorf("每批最多 %d 个工具调用，本批未执行；请拆成多轮调用，需要批量创建或生成时使用画布工作流工具", canvasAgentMaxToolCalls)
	}
	out := []map[string]any{}
	seen := map[string]bool{}
	for _, c := range calls {
		f := agentMap(c["function"])
		id := util.Clean(c["id"])
		name := util.Clean(f["name"])
		if id == "" || seen[id] {
			return nil, errors.New("工具调用 ID 缺失或重复")
		}
		seen[id] = true
		var args map[string]any
		if err := json.Unmarshal([]byte(util.Clean(f["arguments"])), &args); err != nil {
			return nil, fmt.Errorf("%s 参数无效: %w", name, err)
		}
		fn := agentMap(agentToolsByName[name]["function"])
		schema, _ := fn["parameters"].(map[string]any)
		if schema == nil {
			return nil, fmt.Errorf("未知工具 %s", name)
		}
		if err := validateAgentValue(args, schema, name); err != nil {
			return nil, err
		}
		if name == "ask_user_question" && args["questions"] != nil {
			if args["purpose"] != nil {
				return nil, errors.New("授权审核必须单独提问，请移除 questions")
			}
			if _, err := ParseAgentQuestionBatch(args["questions"]); err != nil {
				return nil, err
			}
		}
		out = append(out, map[string]any{"id": id, "name": name, "arguments": args})
	}
	return out, nil
}
func validateAgentValue(v any, s map[string]any, path string) error {
	invalid := func() error { return fmt.Errorf("%s 参数类型或范围无效", path) }
	if choices, ok := s["anyOf"].([]any); ok {
		for _, choice := range choices {
			if validateAgentValue(v, agentMap(choice), path) == nil {
				return nil
			}
		}
		return invalid()
	}
	switch s["type"] {
	case "object":
		m, ok := v.(map[string]any)
		if !ok || m == nil {
			return invalid()
		}
		props := agentMap(s["properties"])
		for _, key := range agentStrings(s["required"]) {
			value, ok := m[key]
			if !ok || value == nil {
				return fmt.Errorf("%s 缺少 %s", path, key)
			}
			if text, ok := value.(string); ok && strings.TrimSpace(text) == "" {
				return invalid()
			}
		}
		for key, value := range m {
			rule, ok := props[key]
			if !ok {
				return fmt.Errorf("%s 不允许字段 %s", path, key)
			}
			if err := validateAgentValue(value, agentMap(rule), path+"."+key); err != nil {
				return err
			}
		}
	case "array":
		items, ok := v.([]any)
		if !ok {
			return invalid()
		}
		if max, ok := s["maxItems"].(float64); ok && len(items) > int(max) {
			return invalid()
		}
		if min, ok := s["minItems"].(float64); ok && len(items) < int(min) {
			return invalid()
		}
		for _, item := range items {
			if err := validateAgentValue(item, agentMap(s["items"]), path); err != nil {
				return err
			}
		}
	case "string":
		text, ok := v.(string)
		if !ok {
			return invalid()
		}
		if utf8.RuneCountInString(text) > 12000 || (strings.HasSuffix(path, ".title") || strings.HasSuffix(path, ".projectTitle")) && utf8.RuneCountInString(text) > 200 {
			return invalid()
		}
		if min, ok := s["minLength"].(float64); ok && utf8.RuneCountInString(text) < int(min) {
			return invalid()
		}
		if max, ok := s["maxLength"].(float64); ok && utf8.RuneCountInString(text) > int(max) {
			return invalid()
		}
	case "boolean":
		if _, ok := v.(bool); !ok {
			return invalid()
		}
	case "number", "integer":
		n, ok := v.(float64)
		if !ok || math.IsNaN(n) || math.IsInf(n, 0) || s["type"] == "integer" && math.Trunc(n) != n {
			return invalid()
		}
		if min, ok := s["minimum"].(float64); ok && n < min {
			return invalid()
		}
		if max, ok := s["maximum"].(float64); ok && n > max {
			return invalid()
		}
	}
	if enum, ok := s["enum"].([]any); ok && !slices.Contains(enum, v) {
		return invalid()
	}
	return nil
}
func containsAny(text string, parts ...string) bool {
	for _, part := range parts {
		if strings.Contains(text, part) {
			return true
		}
	}
	return false
}
