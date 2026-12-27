package service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"chatgpt2api/internal/util"
)

var (
	canvasArrangeQuoted      = regexp.MustCompile("(?s)```.*?(?:```|$)|`[^`]*(?:`|$)|“[^”]*(?:”|$)|‘[^’]*(?:’|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|\"[^\"]*(?:\"|$)")
	canvasArrangeDenied      = regexp.MustCompile(`(?i)(不|别|勿|无需|无须|不用|禁止|保持|暂停|暂缓|\bdo\s+not\b|\bdon['’]t\b|\bcannot\b|\bnever\b|\bno\s+need\b)[^，。！？；,\n.!?;]*(整理|排列|排序|对齐|布局|排版|重新摆放|\b(?:re)?arrange\b|\balign\b)|(整理|排列|排序|对齐|布局|排版|重新摆放|\b(?:re)?arrange\b|\balign\b)[^，。！？；,\n.!?;]*(不要|无需|无须|不用|不需要|不能|不允许|不得|不变|不做|不执行|禁止|暂停|暂缓)`)
	canvasArrangeConditional = regexp.MustCompile(`(?i)[?？]|如果|假如|假设|倘若|除非|(?:不要|不能|不许|不允许|不得|先不|不)(?:执行|操作|移动|挪动)|\b(if|unless|suppose)\b`)
	canvasArrangeCommand     = regexp.MustCompile(`(?i)^(?:(?:请(?:你)?|帮我|帮忙|麻烦(?:你)?|现在|先|再|然后|接着|继续|给我|please)\s*)*(?:(?:(?:把|将)(?:当前|所有|全部|这些|选中(?:的)?|画布(?:上)?|节点|布局|位置|和|与|及|、|\s)+)?(?:重新)?(?:整理|排列|排序|对齐|布局|排版|摆放)(?:一下|下)?(?:当前|所有|全部|这些|选中(?:的)?|画布(?:上)?|节点|布局|位置|和|与|及|、|\s)*(?:一下|整齐|好)?|(?:(?:re)?arrange|align)(?:\s+(?:the|selected|all|current))*\s+(?:canvas|nodes?|layout))吧?$`)
)

const (
	canvasAgentMaxFollowUpActions  = 3
	canvasAgentFollowUpTitleRunes  = 80
	canvasAgentFollowUpPromptRunes = 500
)

func canvasAgentFollowUpActions(value any) ([]map[string]string, error) {
	if value == nil {
		return nil, nil
	}
	items, ok := value.([]any)
	if !ok {
		if typed, typedOK := value.([]map[string]any); typedOK {
			items = make([]any, len(typed))
			for index := range typed {
				items[index] = typed[index]
			}
		} else {
			return nil, errors.New("followUpActions 必须是数组")
		}
	}
	if len(items) > canvasAgentMaxFollowUpActions {
		return nil, fmt.Errorf("followUpActions 最多包含 %d 项", canvasAgentMaxFollowUpActions)
	}
	actions := make([]map[string]string, 0, len(items))
	seenPrompts := make(map[string]bool, len(items))
	for _, item := range items {
		entry, ok := item.(map[string]any)
		if !ok {
			return nil, errors.New("followUpActions 每项必须是对象")
		}
		for key := range entry {
			if key != "title" && key != "prompt" {
				return nil, errors.New("followUpActions 只允许 title 和 prompt 字段")
			}
		}
		titleValue, titleOK := entry["title"].(string)
		promptValue, promptOK := entry["prompt"].(string)
		if !titleOK || !promptOK {
			return nil, errors.New("followUpActions 的 title 和 prompt 必须是字符串")
		}
		title := strings.TrimSpace(titleValue)
		prompt := strings.TrimSpace(promptValue)
		if title == "" || prompt == "" {
			return nil, errors.New("followUpActions 的 title 和 prompt 不能为空")
		}
		if utf8.RuneCountInString(title) > canvasAgentFollowUpTitleRunes {
			return nil, fmt.Errorf("followUpActions 的 title 最多 %d 个字符", canvasAgentFollowUpTitleRunes)
		}
		if utf8.RuneCountInString(prompt) > canvasAgentFollowUpPromptRunes {
			return nil, fmt.Errorf("followUpActions 的 prompt 最多 %d 个字符", canvasAgentFollowUpPromptRunes)
		}
		if seenPrompts[prompt] {
			return nil, errors.New("followUpActions 的 prompt 不能重复")
		}
		seenPrompts[prompt] = true
		actions = append(actions, map[string]string{"title": title, "prompt": prompt})
	}
	return actions, nil
}

// Only direct instructions authorize layout changes; mentions in quotes are data.
func canvasAgentArrangeRequested(text string) bool {
	text = canvasAgentQuoteLines.ReplaceAllString(text, "")
	text = canvasArrangeQuoted.ReplaceAllString(text, " ")
	if canvasArrangeDenied.MatchString(text) || canvasArrangeConditional.MatchString(text) {
		return false
	}
	for _, clause := range strings.FieldsFunc(text, func(r rune) bool { return strings.ContainsRune("，。！？；,\n.!?;", r) }) {
		clause = strings.TrimSpace(clause)
		if canvasArrangeCommand.MatchString(clause) {
			return true
		}
	}
	return false
}

func (w *canvasAgentWorker) node(id string) *CanvasNode {
	for i := range w.doc.Nodes {
		if w.doc.Nodes[i].ID == id {
			return &w.doc.Nodes[i]
		}
	}
	return nil
}
func (w *canvasAgentWorker) reusedToolResult(call map[string]any) map[string]any {
	name := util.Clean(call["name"])
	args := agentMap(call["arguments"])
	if !w.req.Resume || !(strings.HasPrefix(name, "create_") || strings.HasPrefix(name, "generate_") || name == "edit_image" || name == "run_saved_workflow") {
		return nil
	}
	for _, message := range w.messages {
		if message["role"] != "assistant" {
			continue
		}
		for _, old := range util.AsMapSlice(message["toolCalls"]) {
			if old["name"] != name || agentJSON(old["arguments"]) != agentJSON(args) {
				continue
			}
			for _, m := range w.messages {
				if m["role"] != "tool" || m["toolCallId"] != old["id"] {
					continue
				}
				var result map[string]any
				if json.Unmarshal([]byte(util.Clean(m["content"])), &result) != nil {
					continue
				}
				if name == "generate_node" && w.req.MediaChoice == "generate" && result["submitted"] == false && w.autoMedia() {
					continue
				}
				nodeIDs := agentStrings(result["nodeIds"])
				for _, key := range []string{"nodeId", "groupId"} {
					if id := util.Clean(result[key]); id != "" && !slices.Contains(nodeIDs, id) {
						nodeIDs = append(nodeIDs, id)
					}
				}
				if len(nodeIDs) == 0 {
					continue
				}
				for _, id := range nodeIDs {
					if w.node(id) == nil {
						return w.canvasChangedResult("此前操作已创建的部分节点已经移除，不重复创建或恢复；请核对当前画布后重新规划")
					}
				}
				if _, exists := result["requiresUserReview"]; exists {
					result["requiresUserReview"] = len(w.workflowReviewUnapprovedIDs()) > 0
				}
				result["reused"] = true
				return result
			}
		}
	}
	return nil
}

func (w *canvasAgentWorker) tool(call map[string]any) (map[string]any, error) {
	name := util.Clean(call["name"])
	args := agentMap(call["arguments"])
	w.refreshVideoGenerationConfig()
	if name == "finish_task" {
		w.reconcilePendingMedia()
		if args["status"] == "error" {
			w.finalBlocked = true
			return map[string]any{"ok": true, "status": "error", "text": util.Clean(args["text"])}, nil
		}
		if steps, pending := w.pendingStepIDs(), agentStrings(w.state["pendingTaskIds"]); w.state["mediaGenerationDeferred"] != true && (len(steps) > 0 || len(pending) > 0) {
			result := agentError("task_incomplete", "请按未完成步骤核对工具结果并更新计划，查询已提交任务，不重复生成。")
			result["pendingStepIds"], result["pendingTaskIds"] = steps, pending
			return result, nil
		}
		if w.finalBlocked || w.batchFailed {
			return agentError("task_incomplete", "仍有未解决的操作错误；请核对已有结果，无法修复时用 finish_task（status=error）说明阻塞并结束本轮"), nil
		}
		result := map[string]any{"ok": true, "text": util.Clean(args["text"])}
		ids := agentStrings(args["deliverableNodeIds"])
		seen := make(map[string]bool, len(ids))
		for _, id := range ids {
			if seen[id] || !canvasAgentDeliverable(w.node(id)) {
				return agentError("invalid_deliverable", "成品清单包含重复、已移除或尚未完成的节点，请核对实际成品后重新提交"), nil
			}
			seen[id] = true
		}
		if len(ids) > 0 {
			result["deliverableNodeIds"] = ids
		}
		if actions, err := canvasAgentFollowUpActions(args["followUpActions"]); err != nil {
			return agentError("invalid_follow_up_actions", err.Error()), nil
		} else if len(actions) > 0 {
			result["followUpActions"] = actions
		}
		w.accepted = true
		return result, nil
	}
	if w.missingCanvasReferences(args) {
		return w.canvasChangedResult("引用的节点已不在当前画布中，正在重新核对可用资产"), nil
	}
	reviewNodeIDs := w.workflowReviewNodeIDs()
	if len(reviewNodeIDs) > 0 {
		if name == "generate_node" {
			if !slices.Contains(reviewNodeIDs, util.Clean(args["nodeId"])) || !w.workflowReviewApproved(util.Clean(args["nodeId"])) {
				return map[string]any{"ok": false, "code": "workflow_review_required", "submitted": false, "requiresUserReview": true, "message": "请先让用户审核对应系列提示词并明确确认，之后才能提交媒体生成"}, nil
			}
		} else if slices.Contains([]string{"generate_image", "edit_image", "generate_video", "generate_audio"}, name) {
			return map[string]any{"ok": false, "code": "workflow_review_required", "submitted": false, "requiresUserReview": true, "message": "当前系列提示词仍待审核或生成，请先完成对应审核，不能用新媒体节点绕过审核"}, nil
		}
	}
	if result := w.reusedToolResult(call); result != nil {
		return result, nil
	}
	id := util.Clean(args["nodeId"])
	ok := map[string]any{"ok": true}
	if id != "" && w.node(id) == nil {
		return w.canvasChangedResult("引用的节点已不在当前画布中，正在重新核对可用资产"), nil
	}
	if name == "create_text_node" && args["documentFormat"] != nil && !w.identity.ModuleEnabled("document") {
		return agentError("module_disabled", ErrCreationModuleDisabled.Error()), nil
	}
	if name == "create_connection" || name == "update_node" || name == "generate_node" {
		target := id
		if name == "create_connection" {
			target = util.Clean(args["toNodeId"])
		}
		if node := w.node(target); node != nil && !w.identity.ModuleEnabled(node.Type) {
			return agentError("module_disabled", ErrCreationModuleDisabled.Error()), nil
		}
	}
	switch name {
	case "list_generation_tasks":
		return w.listGenerationTasks(args)
	case "search_assets", "create_asset_node":
		return w.libraryAsset(name, args)
	case "save_node_asset":
		return w.saveNodeAsset(id, util.Clean(args["group"]))
	case "search_prompts":
		return w.searchPrompts(args)
	case "plan_canvas_text_tasks":
		return w.planCanvasTextEditTasks(args), nil
	case "list_canvas_text_tasks":
		return w.listCanvasTextEditTasks(util.Clean(args["taskId"])), nil
	case "draft_canvas_text_tasks":
		return w.draftCanvasTextTasks(call)
	case "discard_canvas_text_task_draft":
		return w.discardCanvasTextTaskDraft(args), nil
	case "reopen_canvas_text_task", "revise_canvas_text_task":
		return w.reviseCanvasTextTask(args, name == "reopen_canvas_text_task"), nil
	case "remove_canvas_text_task":
		return w.removeCanvasTextTask(args), nil
	case "review_canvas_nodes", "draft_canvas_text_edits":
		return w.reviewCanvasNodes(call, nil)
	case "analyze_video":
		return w.analyzeVideo(args)
	case "create_primary_script_node", "create_script_node", "update_script_node", "confirm_script_node":
		return w.scriptTool(name, args)
	case "list_workflows", "get_workflow", "save_workflow", "run_saved_workflow", "create_canvas_workflow", "run_canvas_workflow":
		return w.workflowTool(name, args)
	case "get_canvas_summary":
		result := w.canvasContext()
		result["ok"] = true
		return result, nil
	case "get_generation_config":
		generation := map[string]any{}
		for key, value := range w.req.Generation {
			generation[key] = value
		}
		generation["autoGenerateMedia"] = w.autoMedia()
		return map[string]any{"ok": true, "generation": generation}, nil
	case "list_video_models", "set_video_model":
		return w.videoModelTool(name, args), nil
	case "merge_script_videos":
		return w.mergeScriptVideos(util.Clean(args["scriptNodeId"]))
	case "list_references":
		refs := w.referenceIndex(args)
		size := max(1, min(50, util.ToInt(args["pageSize"], 20)))
		start := min(len(refs), (max(1, util.ToInt(args["page"], 1))-1)*size)
		return map[string]any{"ok": true, "references": refs[start:min(len(refs), start+size)], "total": len(refs)}, nil
	case "get_reference":
		ref, err := w.attachmentResolver()(util.Clean(args["referenceId"]))
		if err == nil {
			w.appendVisualReference(ref)
		}
		return map[string]any{"ok": err == nil, "reference": ref}, err
	case "search_agent_history":
		if w.service == nil || w.service.canvas == nil {
			return agentError("history_unavailable", "当前无法读取历史 Agent 对话"), nil
		}
		query := strings.TrimSpace(util.Clean(args["query"]))
		page, err := w.service.canvas.SearchAgentHistory(w.ctx, canvasAgentOwner(w.identity), w.doc.ID, CanvasAgentHistorySearch{
			Query: query, Role: util.Clean(args["role"]), SessionID: util.Clean(args["sessionId"]), Limit: 20,
		})
		if err != nil {
			return nil, err
		}
		matches := make([]map[string]any, 0, len(page.Matches))
		for _, match := range page.Matches {
			if match.SessionID == w.req.SessionID && match.MessageID == w.req.UserMessageID {
				continue
			}
			matches = append(matches, map[string]any{
				"sessionId": match.SessionID,
				"title":     match.Title,
				"messageId": match.MessageID,
				"role":      match.Role,
				"snippet":   match.Snippet,
			})
		}
		return map[string]any{"ok": true, "query": query, "matches": matches, "truncated": page.NextCursor != ""}, nil
	case "get_agent_history_message":
		if w.service == nil || w.service.canvas == nil {
			return agentError("history_unavailable", "当前无法读取历史 Agent 对话"), nil
		}
		sessionID, messageID := strings.TrimSpace(util.Clean(args["sessionId"])), strings.TrimSpace(util.Clean(args["messageId"]))
		cursor, cursorOK := args["cursor"].(string)
		if _, present := args["cursor"]; present && (!cursorOK || len(cursor) > 96) {
			return agentError("invalid_history_cursor", "请使用工具返回的 nextCursor 续读历史消息"), nil
		}
		if sessionID == w.req.SessionID && messageID == w.req.UserMessageID {
			return agentError("history_message_unavailable", "当前请求尚未成为可引用的历史消息"), nil
		}
		body, err := w.service.canvas.AgentHistorySession(canvasAgentOwner(w.identity), w.doc.ID, sessionID, w.doc.Revision)
		if err != nil {
			return nil, err
		}
		var session struct {
			Messages []map[string]any `json:"messages"`
		}
		if err := json.Unmarshal(body, &session); err != nil {
			return nil, err
		}
		for _, message := range session.Messages {
			if util.Clean(message["id"]) != messageID {
				continue
			}
			role := util.Clean(message["role"])
			if role != "user" && role != "assistant" {
				break
			}
			text, _ := message["text"].(string)
			runes := []rune(text)
			start := 0
			const pageSize = 12000
			var version string
			if cursor != "" || len(runes) > pageSize {
				version = fmt.Sprintf("%x", sha256.Sum256([]byte(agentJSON([]string{w.doc.ID, sessionID, messageID, role, text}))))
			}
			if cursor != "" {
				hash, offset, ok := strings.Cut(cursor, ":")
				start, err = strconv.Atoi(offset)
				if !ok || len(hash) != len(version) || err != nil || start < pageSize || start%pageSize != 0 {
					return agentError("invalid_history_cursor", "请使用工具返回的 nextCursor 续读历史消息"), nil
				}
				if hash != version || start >= len(runes) {
					return agentError("history_message_changed", "历史消息或引用已变化，请从第一页重新读取"), nil
				}
			}
			end := start + min(pageSize, len(runes)-start)
			result := map[string]any{"ok": true, "sessionId": sessionID, "remainingCharacters": len(runes) - end, "message": map[string]any{
				"id": messageID, "role": role, "text": string(runes[start:end]), "status": message["status"],
			}}
			if end < len(runes) {
				result["nextCursor"] = version + ":" + strconv.Itoa(end)
			}
			return result, nil
		}
		return agentError("history_message_not_found", "历史消息不存在或已被删除"), nil
	case "get_node":
		n := w.node(id)
		w.appendVisualReference(map[string]any{"id": n.ID, "type": n.Type, "title": n.Title, "url": n.URL})
		node := agentNode(*n, true)
		if n.Type == "script" && n.ScriptProject != nil {
			node["production"] = canvasScriptProduction(w.doc, *n)
		}
		return map[string]any{"ok": true, "node": node}, nil
	case "get_generation_task", "get_media_task_status":
		n := w.node(id)
		return map[string]any{"ok": true, "nodeId": id, "status": n.GenerationStatus, "taskId": n.TaskID, "error": n.GenerationError}, nil
	case "get_selected_nodes", "query_canvas_nodes":
		nodes := []map[string]any{}
		keyword := strings.ToLower(util.Clean(args["keyword"]))
		for _, n := range w.doc.Nodes {
			if name == "get_selected_nodes" && !slices.Contains(w.req.SelectedNodeIDs, n.ID) {
				continue
			}
			if id != "" && n.ID != id || util.Clean(args["type"]) != "" && n.Type != args["type"] {
				continue
			}
			if keyword != "" && !strings.Contains(strings.ToLower(n.ID+" "+n.Title+" "+n.Prompt+" "+n.DocumentSource), keyword) {
				continue
			}
			nodes = append(nodes, agentNode(n, false))
		}
		size := max(1, min(50, util.ToInt(args["pageSize"], 20)))
		start := min(len(nodes), (max(1, util.ToInt(args["page"], 1))-1)*size)
		return map[string]any{"ok": true, "nodes": nodes[start:min(len(nodes), start+size)], "total": len(nodes)}, nil
	case "get_upstream_nodes", "get_downstream_nodes", "get_connected_nodes":
		up, down := []map[string]any{}, []map[string]any{}
		connections := []CanvasConnection{}
		for _, c := range w.doc.Connections {
			if c.ToNodeID == id || c.FromNodeID == id {
				connections = append(connections, c)
			}
			if c.ToNodeID == id {
				if n := w.node(c.FromNodeID); n != nil {
					up = append(up, agentNode(*n, false))
				}
			}
			if c.FromNodeID == id {
				if n := w.node(c.ToNodeID); n != nil {
					down = append(down, agentNode(*n, false))
				}
			}
		}
		ok["connections"] = connections
		if name == "get_upstream_nodes" {
			ok["nodes"] = up
		} else if name == "get_downstream_nodes" {
			ok["nodes"] = down
		} else {
			ok["upstream"] = up
			ok["downstream"] = down
		}
		return ok, nil
	case "read_skill_file":
		sid := util.Clean(args["skillId"])
		for _, skill := range w.skills {
			if skill.ID == sid {
				path := util.Clean(args["path"])
				if path == "" {
					return map[string]any{"ok": true, "skillId": sid, "content": skill.Content, "kind": "skill"}, nil
				}
				content, err := w.service.skills.ReadFile(canvasAgentOwner(w.identity), sid, path)
				return map[string]any{"ok": err == nil, "content": content}, err
			}
		}
		return agentError("skill_not_selected", "只能读取本轮已选择的 Skill"), nil
	case "update_plan":
		seen := map[string]bool{}
		running := 0
		for _, step := range util.AsMapSlice(args["steps"]) {
			key := util.Clean(step["id"])
			if seen[key] {
				return agentError("invalid_plan", "计划 ID 重复"), nil
			}
			seen[key] = true
			if step["status"] == "in_progress" {
				running++
			}
		}
		if running > 1 {
			return agentError("invalid_plan", "最多一个进行中的步骤"), nil
		}
		args["explanation"] = util.Clean(args["explanation"])
		w.state["plan"] = args
		return ok, nil
	case "set_agent_state":
		for _, key := range []string{"approvedNodeIds", "referenceNodeIds"} {
			for _, nid := range agentStrings(args[key]) {
				if w.node(nid) == nil {
					return w.canvasChangedResult("引用的节点已不在当前画布中，正在重新核对可用资产"), nil
				}
			}
		}
		for k, v := range args {
			w.state[k] = v
		}
		return ok, nil
	case "update_node":
		return w.updateNode(args)
	case "update_text_node":
		n := w.node(id)
		if name == "update_text_node" && n.Type != "text" {
			return agentError("invalid_node_type", "只能修改文本节点正文"), nil
		}
		if title := util.Clean(args["title"]); title != "" {
			n.Title = title
		}
		if content, exists := args["content"].(string); exists {
			n.Prompt = content
			n.GenerationStatus = "success"
		}
		ok["nodeId"] = id
		return ok, nil
	case "create_text_node":
		sources := agentStrings(args["sourceNodeIds"])
		if err := w.sourcesExist(sources); err != nil {
			return nil, err
		}
		if format, provided := args["documentFormat"]; provided {
			if args["scriptNodeId"] != nil || args["shotId"] != nil || args["assetId"] != nil {
				return agentError("invalid_script_binding", "内容节点不绑定分镜"), nil
			}
			n := w.newNode("document", util.Clean(args["title"]), "")
			n.DocumentFormat, _ = format.(string)
			n.DocumentSource, _ = args["content"].(string)
			n.Width, n.Height = 420, 300
			if _, err := normalizeCanvasNode(n); err != nil {
				return agentError("invalid_document", err.Error()), nil
			}
			for _, source := range sources {
				if !n.acceptsContentSource(*w.node(source)) {
					return agentError("invalid_reference", "内容节点只接受文字来源"), nil
				}
			}
			w.addNode(n, sources)
			ok["nodeId"] = n.ID
			return ok, nil
		}
		binding, err := w.scriptBinding("text", args, sources)
		if err != nil {
			return agentError("invalid_script_binding", err.Error()), nil
		}
		n := w.newNode("text", util.Clean(args["title"]), util.Clean(args["content"]))
		n.GenerationStatus = "success"
		n.FontSize = 14
		w.addNode(n, sources)
		w.bindScriptNode(binding, n)
		ok["nodeId"] = n.ID
		ok["status"] = n.GenerationStatus
		return ok, nil
	case "create_connection":
		from, to := util.Clean(args["fromNodeId"]), util.Clean(args["toNodeId"])
		if err := w.sourcesExist([]string{from, to}); err != nil {
			return nil, err
		}
		if from == to || !w.node(to).acceptsContentSource(*w.node(from)) || w.node(from).Type == "group" && w.node(to).Type == "director" || w.node(to).Type == "group" || w.node(from).Type == "config" && w.node(to).Type == "config" {
			return agentError("invalid_connection", "这些节点不能连接"), nil
		}
		for _, c := range w.doc.Connections {
			if c.FromNodeID == from && c.ToNodeID == to {
				ok["connectionId"] = c.ID
				return ok, nil
			}
		}
		c := CanvasConnection{ID: newCanvasProjectID(), FromNodeID: from, ToNodeID: to}
		w.doc.Connections = append(w.doc.Connections, c)
		ok["connectionId"] = c.ID
		return ok, nil
	case "delete_connection":
		cid := util.Clean(args["connectionId"])
		before := len(w.doc.Connections)
		w.doc.Connections = slices.DeleteFunc(w.doc.Connections, func(c CanvasConnection) bool { return c.ID == cid })
		if before == len(w.doc.Connections) {
			return agentError("connection_not_found", "找不到连线"), nil
		}
		return ok, nil
	case "create_group":
		ids := agentStrings(args["nodeIds"])
		if len(ids) < 2 {
			return agentError("invalid_group", "至少选择两个节点"), nil
		}
		if err := w.sourcesExist(ids); err != nil {
			return nil, err
		}
		minX, minY, maxX, maxY := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
		seen := map[string]bool{}
		for _, nid := range ids {
			n := w.node(nid)
			if seen[nid] || n.GroupID != "" || n.Type == "group" {
				return agentError("invalid_group", "请选择未分组的普通节点"), nil
			}
			seen[nid] = true
			minX = math.Min(minX, n.X)
			minY = math.Min(minY, n.Y)
			maxX = math.Max(maxX, n.X+n.Width)
			maxY = math.Max(maxY, n.Y+n.Height)
		}
		g := w.newNode("group", util.Clean(args["title"]), "")
		g.X = minX - 24
		g.Y = minY - 48
		g.Width = maxX - minX + 48
		g.Height = maxY - minY + 72
		for _, nid := range ids {
			w.node(nid).GroupID = g.ID
		}
		w.doc.Nodes = append(w.doc.Nodes, g)
		ok["groupId"] = g.ID
		return ok, nil
	case "arrange_nodes":
		if !canvasAgentArrangeRequested(w.req.UserText) {
			return agentError("action_not_requested", "用户没有要求整理画布"), nil
		}
		ids := agentStrings(args["nodeIds"])
		if err := w.sourcesExist(ids); err != nil {
			return nil, err
		}
		nodeByID := make(map[string]*CanvasNode, len(w.doc.Nodes))
		children := map[string][]*CanvasNode{}
		for i := range w.doc.Nodes {
			n := &w.doc.Nodes[i]
			nodeByID[n.ID] = n
			if n.GroupID != "" {
				children[n.GroupID] = append(children[n.GroupID], n)
			}
		}
		if len(ids) == 0 {
			for _, n := range w.doc.Nodes {
				if n.GroupID == "" && n.BatchRootID == "" {
					ids = append(ids, n.ID)
				}
			}
		}
		targets := make(map[string]bool, len(ids))
		for _, id := range ids {
			targets[id] = true
		}
		x, y, rowHeight := 0.0, 0.0, 0.0
		seen := map[string]bool{}
		eligible := map[string]bool{}
		for _, id := range ids {
			if n := nodeByID[id]; n.GroupID == "" && n.Type != "group" {
				eligible[id] = true
			}
		}
		clusterX, clusterBottom := 0.0, 0.0
		for _, id := range ids {
			script := nodeByID[id]
			if script.ScriptProject == nil || script.Type != "script" {
				continue
			}
			positions, right, bottom := canvasScriptProductionLayout(script, nodeByID, eligible, clusterX, 0)
			for nodeID, point := range positions {
				nodeByID[nodeID].X, nodeByID[nodeID].Y = point[0], point[1]
				seen[nodeID] = true
				delete(eligible, nodeID)
			}
			clusterX = right + 160
			clusterBottom = math.Max(clusterBottom, bottom+120)
		}
		y = clusterBottom
		index := 0
		for _, id := range ids {
			n := nodeByID[id]
			if seen[id] || n.GroupID != "" && targets[n.GroupID] {
				continue
			}
			seen[id] = true
			if index > 0 && index%4 == 0 {
				x = 0
				y += math.Max(720, rowHeight+72)
				rowHeight = 0
			}
			dx, dy := x-n.X, y-n.Y
			if n.Type == "group" {
				for _, child := range children[n.ID] {
					child.X += dx
					child.Y += dy
				}
			}
			n.X = x
			n.Y = y
			x += math.Max(640, n.Width+72)
			rowHeight = math.Max(rowHeight, n.Height)
			index++
		}
		return ok, nil
	case "generate_image", "edit_image", "generate_video", "generate_audio":
		return w.createMedia(name, args)
	case "generate_node":
		return w.generateNode(id)
	}
	return agentError("unsupported_tool", "未实现工具 "+name), nil
}

func canvasAgentDeliverable(node *CanvasNode) bool {
	if node == nil || slices.Contains([]string{"loading", "error", "cancelled"}, node.GenerationStatus) {
		return false
	}
	switch node.Type {
	case "image", "panorama", "video", "audio":
		return strings.TrimSpace(node.URL) != "" && (node.TaskID == "" || node.GenerationStatus == "success")
	case "document":
		return strings.TrimSpace(node.DocumentSource) != ""
	case "text":
		return strings.TrimSpace(node.Prompt) != ""
	case "script":
		return node.ScriptProject != nil && len(node.ScriptProject.Shots) > 0
	default:
		return false
	}
}
func (w *canvasAgentWorker) sourcesExist(ids []string) error {
	for _, id := range ids {
		if w.node(id) == nil {
			return fmt.Errorf("找不到来源节点 %s", id)
		}
	}
	return nil
}
func (w *canvasAgentWorker) newNode(kind, title, prompt string) CanvasNode {
	x := 0.0
	y := 0.0
	for _, n := range w.doc.Nodes {
		if n.X+n.Width+72 > x {
			x = n.X + n.Width + 72
			y = n.Y
		}
	}
	return CanvasNode{ID: kind + "-" + newCanvasProjectID(), Type: kind, X: x, Y: y, Width: 360, Height: 360, ScaleX: 1, ScaleY: 1, Title: title, Prompt: prompt, CreatedAt: util.NowISO(), GenerationStatus: "idle"}
}
func (w *canvasAgentWorker) addNode(n CanvasNode, sources []string) {
	w.doc.Nodes = append(w.doc.Nodes, n)
	for _, source := range sources {
		w.doc.Connections = append(w.doc.Connections, CanvasConnection{ID: newCanvasProjectID(), FromNodeID: source, ToNodeID: n.ID})
	}
	w.doc.AgentAutoTitlePending = false
}
func canvasAgentDeletionTargets(args map[string]any) ([]string, error) {
	id := util.Clean(args["nodeId"])
	ids := agentStrings(args["nodeIds"])
	if (id == "") == (len(ids) == 0) {
		return nil, errors.New("删除必须提供 nodeId 或 nodeIds，且只能提供其中一个")
	}
	if id != "" {
		return []string{id}, nil
	}
	if len(ids) > 100 {
		return nil, errors.New("一次最多删除 100 个明确节点")
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if strings.TrimSpace(id) == "" || seen[id] {
			return nil, errors.New("待删除节点不得为空或重复")
		}
		seen[id] = true
	}
	return ids, nil
}

func (w *canvasAgentWorker) deleteNode(id string) map[string]any {
	if w.node(id) == nil {
		return agentError("node_not_found", "找不到节点")
	}
	removed := canvasAgentRemovalIDs(w.doc.Nodes, id)
	w.doc.Nodes = slices.DeleteFunc(w.doc.Nodes, func(n CanvasNode) bool { return removed[n.ID] })
	for i := range w.doc.Nodes {
		w.doc.Nodes[i].ScriptProject = detachCanvasScriptNodes(w.doc.Nodes[i].ScriptProject, removed)
	}
	w.doc.Connections = slices.DeleteFunc(w.doc.Connections, func(c CanvasConnection) bool { return removed[c.FromNodeID] || removed[c.ToNodeID] })
	return map[string]any{"ok": true, "deletedNodeId": id, "deletedCount": len(removed)}
}
func (w *canvasAgentWorker) configureImageNode(n *CanvasNode, args map[string]any) error {
	generation := w.req.Generation
	n.GenerationModel = util.Clean(generation["imageModel"])
	n.GenerationSize = util.Clean(args["size"])
	n.GenerationCount = util.ToInt(args["count"], 1)
	n.GenerationQuality = firstNonEmpty(util.Clean(args["quality"]), util.Clean(generation["imageQuality"]))
	n.GenerationResolution = firstNonEmpty(util.Clean(args["resolution"]), util.Clean(generation["imageResolution"]))
	if generation["imageDefaults"] == nil {
		return nil
	}
	var defaults CanvasNode
	if err := json.Unmarshal([]byte(agentJSON(generation["imageDefaults"])), &defaults); err != nil {
		return fmt.Errorf("图片默认参数无效")
	}
	n.GenerationImageOptions = defaults.GenerationImageOptions
	n.GenerationImageOptions.Markup = ""
	n.GenerationImageOptions.ImageTask = ""
	n.GenerationOutputFormat = defaults.GenerationOutputFormat
	n.GenerationOutputCompression = defaults.GenerationOutputCompression
	n.GenerationStream = defaults.GenerationStream
	n.GenerationPartialImages = defaults.GenerationPartialImages
	n.GenerationSnapToMultiple16 = defaults.GenerationSnapToMultiple16
	n.GenerationResponseFormatB64JSON = defaults.GenerationResponseFormatB64JSON
	n.GenerationCodexCLICompatibility = defaults.GenerationCodexCLICompatibility
	return nil
}

func (w *canvasAgentWorker) createMedia(name string, args map[string]any) (map[string]any, error) {
	kind := "image"
	if name == "generate_video" {
		kind = "video"
	}
	if name == "generate_audio" {
		kind = "audio"
	}
	model := util.Clean(w.req.Generation[kind+"Model"])
	if model == "" {
		return agentError("model_not_configured", "请配置"+kind+"模型"), nil
	}
	sources, err := w.resolveMediaReferences(agentStrings(args["sourceNodeIds"]), agentStrings(args["attachmentIds"]))
	if err != nil {
		return nil, err
	}
	binding, err := w.scriptBinding(kind, args, sources.NodeIDs)
	if err != nil {
		return agentError("invalid_script_binding", err.Error()), nil
	}
	n := w.newNode(kind, util.Clean(args["title"]), util.Clean(args["prompt"]))
	n.ExcludeUpstreamText = true
	if name == "edit_image" && len(sources.Images) == 0 && !slices.ContainsFunc(w.groupInputs(sources.NodeIDs, n.ID), func(member CanvasNode) bool {
		return (member.Type == "image" || member.Type == "panorama") && member.URL != ""
	}) {
		return agentError("image_reference_required", "图片编辑需要图片来源"), nil
	}
	switch kind {
	case "image":
		if err := w.configureImageNode(&n, args); err != nil {
			return agentError("invalid_media_parameters", err.Error()), nil
		}
		n.GenerationReferenceURLs = sources.Images
	case "video":
		if err := w.configureVideoNode(&n, args); err != nil {
			return agentError("invalid_media_parameters", err.Error()), nil
		}
		n.GenerationVideoReferenceImages = sources.Images
		n.GenerationVideoReferenceURLs = sources.Videos
		n.GenerationVideoReferenceAudio = sources.Audios
		n.GenerationVideoReferenceMode = "reference"
	case "audio":
		n.GenerationAudioModel = model
		n.GenerationAudioVoice = util.Clean(args["voice"])
		if n.GenerationAudioVoice == "" {
			n.GenerationAudioVoice = util.Clean(w.req.Generation["audioVoice"])
		}
		n.GenerationAudioInstructions = util.Clean(args["instructions"])
		n.GenerationAudioFormat = util.Clean(w.req.Generation["audioFormat"])
		n.GenerationAudioSpeed = 1
		if speed, valid := w.req.Generation["audioSpeed"].(float64); valid {
			n.GenerationAudioSpeed = speed
		}
	}
	canvasAgentFitEmptyMediaFrame(&n)
	if err := w.validateMedia(n); err != nil {
		return agentError("invalid_media_parameters", err.Error()), nil
	}
	w.addNode(n, sources.NodeIDs)
	w.bindScriptNode(binding, n)
	if w.activeCall != nil {
		w.record(w.activeCall, map[string]any{"ok": true, "nodeId": n.ID, "status": "idle", "submitted": false})
	}
	if err := w.save(); err != nil {
		return nil, err
	}
	return w.generateNode(n.ID)
}

type canvasAgentMediaReferences struct {
	NodeIDs []string
	Images  []string
	Videos  []string
	Audios  []string
}

func (w *canvasAgentWorker) resolveMediaReferences(nodeIDs, attachmentIDs []string) (canvasAgentMediaReferences, error) {
	result := canvasAgentMediaReferences{NodeIDs: []string{}, Images: []string{}, Videos: []string{}, Audios: []string{}}
	seenNodes, seenAttachments := map[string]bool{}, map[string]bool{}
	add := func(kind, url string) {
		if url == "" {
			return
		}
		switch kind {
		case "image", "panorama":
			result.Images = append(result.Images, url)
		case "video":
			result.Videos = append(result.Videos, url)
		case "audio":
			result.Audios = append(result.Audios, url)
		}
	}
	for _, nodeID := range nodeIDs {
		if seenNodes[nodeID] {
			return result, fmt.Errorf("重复的来源节点 %s", nodeID)
		}
		seenNodes[nodeID] = true
		node := w.node(nodeID)
		if node == nil {
			return result, fmt.Errorf("找不到来源节点 %s", nodeID)
		}
		result.NodeIDs = append(result.NodeIDs, nodeID)
		add(node.Type, node.URL)
	}
	resolveAttachment := w.attachmentResolver()
	for _, attachmentID := range attachmentIDs {
		if seenAttachments[attachmentID] {
			return result, fmt.Errorf("重复的附件 %s", attachmentID)
		}
		seenAttachments[attachmentID] = true
		ref, err := resolveAttachment(attachmentID)
		if err != nil {
			return result, err
		}
		add(util.Clean(ref["type"]), util.Clean(ref["url"]))
	}
	return result, nil
}
func (w *canvasAgentWorker) validateMedia(n CanvasNode) error {
	caps := agentMap(agentMap(w.req.Generation["capabilities"])[n.Type])
	if n.Type == "video" && w.service != nil && w.service.videoModels != nil {
		entry, available := w.service.videoModel(n.GenerationVideoModel)
		if !available {
			return fmt.Errorf("视频模型不在服务端可用列表中，请先调用 list_video_models")
		}
		caps = entry.Capabilities
	}
	size, resolution := n.GenerationSize, n.GenerationResolution
	if n.Type == "image" {
		if limit := util.ToInt(caps["maxCount"], 15); n.GenerationCount < 1 || n.GenerationCount > limit {
			return fmt.Errorf("图片数量超出模型上限")
		}
		if limit := util.ToInt(caps["maxReferenceImages"], canvasDocumentMaxGenerationReferenceImages); len(n.GenerationReferenceURLs) > limit || len(n.GenerationReferenceURLs) > canvasDocumentMaxGenerationReferenceImages {
			return fmt.Errorf("参考图超出当前图片模型或画布节点上限")
		}
		if n.GenerationQuality != "" && !slices.Contains(agentStrings(caps["qualities"]), n.GenerationQuality) {
			return fmt.Errorf("模型不支持此画质")
		}
		if size == "" {
			return fmt.Errorf("请先确认图片尺寸")
		}
	}
	if n.Type == "video" {
		if caps["contractConfigured"] == false {
			return fmt.Errorf("当前视频模型未配置启用的契约，声音能力未知；请先调用 list_video_models 核对或配置模型契约")
		}
		if _, err := normalizeCanvasAgentVideoParameters(caps, n.GenerationVideoParameters); err != nil {
			return err
		}
		size = n.GenerationVideoSize
		resolution = n.GenerationVideoResolution
		if !slices.Contains(agentStrings(caps["sizes"]), size) {
			return fmt.Errorf("模型不支持此视频尺寸")
		}
		if n.GenerationVideoSeconds < 1 || n.GenerationVideoAudio == nil {
			return fmt.Errorf("请先确认视频时长和声音需求")
		}
		var duration struct {
			Values       []int `json:"values"`
			SecondsRange *struct {
				Min  int  `json:"min"`
				Max  *int `json:"max"`
				Step int  `json:"step"`
			} `json:"secondsRange"`
		}
		if err := json.Unmarshal([]byte(agentJSON(caps["duration"])), &duration); err != nil {
			return fmt.Errorf("视频模型时长能力无效，请核对模型契约")
		}
		if r := duration.SecondsRange; r != nil {
			if r.Min < 1 || r.Step < 1 || n.GenerationVideoSeconds < r.Min || r.Max != nil && n.GenerationVideoSeconds > *r.Max || (n.GenerationVideoSeconds-r.Min)%r.Step != 0 {
				return fmt.Errorf("模型不支持此视频时长，请按 get_generation_config 中的范围与步长选择")
			}
		} else if len(duration.Values) > 0 && !slices.Contains(duration.Values, n.GenerationVideoSeconds) {
			return fmt.Errorf("模型不支持此视频时长，可选秒数为 %v", duration.Values)
		}
		audio := util.Clean(caps["audioControl"])
		if audio == "none" && *n.GenerationVideoAudio || audio == "always" && !*n.GenerationVideoAudio {
			return fmt.Errorf("模型不支持此声音设置")
		}
	}
	if resolution != "" {
		options := agentStrings(caps["resolutions"])
		matched := slices.IndexFunc(options, func(option string) bool {
			return strings.EqualFold(strings.TrimSpace(option), strings.TrimSpace(resolution))
		})
		if matched < 0 {
			if len(options) == 0 {
				return fmt.Errorf("当前模型未声明可用分辨率")
			}
			return fmt.Errorf("模型不支持此分辨率，可选值为 %s", strings.Join(options, "、"))
		}
	}
	return nil
}

type canvasAgentGeneration struct {
	node      CanvasNode
	submitted CanvasDocument
	metadata  map[string]any
}

func (w *canvasAgentWorker) reconcilePendingMedia() {
	pending := []string{}
	for _, taskID := range agentStrings(w.state["pendingTaskIds"]) {
		var node *CanvasNode
		for i := range w.doc.Nodes {
			if w.doc.Nodes[i].TaskID == taskID {
				node = &w.doc.Nodes[i]
				break
			}
		}
		if node == nil {
			continue
		}
		if node.GenerationStatus == "loading" {
			pending = append(pending, taskID)
			continue
		}
		success := node.GenerationStatus == "success" && node.URL != ""
		if success && !slices.Contains(agentStrings(w.state["completedTaskIds"]), taskID) {
			w.state["completedTaskIds"] = append(agentStrings(w.state["completedTaskIds"]), taskID)
		}
		if node.GenerationStatus == "error" {
			w.batchFailed, w.finalBlocked = true, true
		}
		for _, message := range w.messages {
			if message["role"] != "tool" {
				continue
			}
			var result map[string]any
			if json.Unmarshal([]byte(util.Clean(message["content"])), &result) != nil || result["taskId"] != taskID || result["nodeId"] != node.ID {
				continue
			}
			result["ok"], result["status"] = success, node.GenerationStatus
			if !success {
				result["message"] = firstAgentString(node.GenerationError, "原任务已结束，需核对当前节点后继续")
			}
			message["content"] = agentJSON(result)
		}
	}
	w.state["pendingTaskIds"] = pending
}

func (w *canvasAgentWorker) generateNode(id string) (map[string]any, error) {
	job, result, err := w.prepareGeneration(id)
	if err != nil || job == nil {
		return result, err
	}
	var updateErr error
	ctx := context.WithValue(w.ctx, agentMediaPermitKey{}, &w.permit)
	task, err := w.service.media(withCanvasAgentTaskObserver(ctx, func(task map[string]any) error {
		if updateErr == nil {
			updateErr = w.generationTaskSnapshot(job, task)
		}
		return updateErr
	}), w.identity, job.node, job.metadata, func(progress int) error {
		if updateErr == nil {
			updateErr = w.generationProgress(job, progress)
		}
		return updateErr
	})
	// An observer failure does not end the independently running paid task.
	if updateErr != nil {
		return nil, updateErr
	}
	return w.finishGeneration(job, task, err)
}

func (w *canvasAgentWorker) generationProgress(job *canvasAgentGeneration, progress int) error {
	node := w.node(job.node.ID)
	if node == nil || node.TaskID != job.node.TaskID || node.GenerationStatus != "loading" || progress <= int(node.GenerationProgress) || progress >= 100 {
		return nil
	}
	node.GenerationProgress = float64(progress)
	w.generationTrace(job.node, "running", fmt.Sprintf("任务生成中 · %d%%", progress))
	return w.save()
}

// Keep group edges live. Only expand members on the submission copy, never in stored attachment lists.
func (w *canvasAgentWorker) groupInputs(sources []string, target string) []CanvasNode {
	var members []CanvasNode
	for _, id := range sources {
		if g := w.node(id); g == nil || g.Type != "group" {
			continue
		}
		for _, n := range w.doc.Nodes {
			if n.GroupID == id && n.ID != target && !slices.Contains(sources, n.ID) {
				members = append(members, n)
			}
		}
	}
	return members
}

func (w *canvasAgentWorker) submissionInputs(n CanvasNode) (CanvasNode, error) {
	var ids, context []string
	for _, edge := range w.doc.Connections {
		if edge.ToNodeID == n.ID {
			ids = append(ids, edge.FromNodeID)
		}
	}
	members := w.groupInputs(ids, n.ID)
	if len(members) > 0 {
		n.GenerationReferenceURLs = slices.Clone(n.GenerationReferenceURLs)
		n.GenerationVideoReferenceImages = slices.Clone(n.GenerationVideoReferenceImages)
		n.GenerationVideoReferenceURLs = slices.Clone(n.GenerationVideoReferenceURLs)
		n.GenerationVideoReferenceAudio = slices.Clone(n.GenerationVideoReferenceAudio)
		for _, member := range members {
			ids = append(ids, member.ID)
			appendCanvasMediaSource(&n, member)
		}
		if err := w.validateMedia(n); err != nil {
			return n, err
		}
	}
	if !n.ExcludeUpstreamText {
		for _, id := range ids {
			source := w.node(id)
			if source == nil {
				continue
			}
			// A shot binding tracks ownership. Its full script would mix other scenes into this shot.
			if source.ScriptProject != nil && slices.ContainsFunc(source.ScriptProject.Shots, func(shot CanvasScriptShot) bool {
				return shot.ImageNodeID == n.ID || shot.VideoNodeID == n.ID
			}) {
				continue
			}
			if source.Type == "document" && source.DocumentSource != "" {
				context = append(context, source.DocumentSource)
			} else if (source.Type == "text" || source.Type == "script") && source.Prompt != "" {
				context = append(context, source.Prompt)
			}
		}
		if len(context) > 0 {
			n.Prompt = strings.Join(context, "\n\n") + "\n\n" + n.Prompt
		}
	}
	return n, nil
}

func (w *canvasAgentWorker) prepareGeneration(id string) (*canvasAgentGeneration, map[string]any, error) {
	// Apply derived script edges before capturing the submission snapshot.
	// The save boundary performs the same reconciliation; it is not an external edit.
	reconcileCanvasScriptDependencies(w.persisted, &w.doc)
	n := w.node(id)
	if n == nil {
		return nil, w.canvasChangedResult("目标节点已被移除，未提交生成"), nil
	}
	if w.canvasChanged {
		result := w.canvasChangedResult("画布已变化，本次未发起新的生成请求，正在重新核对资产和参数")
		result["submitted"], result["taskId"] = false, n.TaskID
		return nil, result, nil
	}
	if slices.Contains(agentStrings(w.state["detachedTaskIds"]), n.TaskID) {
		if w.req.MediaChoice != "generate" && w.answerMediaChoice != "generate" {
			result := w.canvasChangedResult("该节点的原生成任务已结束，但生成输入已变化，原结果未覆盖节点。请先让用户明确确认是否重新生成")
			result["taskId"], result["submitted"] = n.TaskID, true
			return nil, result, nil
		}
		n.TaskID = ""
		n.GenerationStatus = "idle"
	}
	if !slices.Contains([]string{"image", "video", "audio"}, n.Type) {
		return nil, agentError("invalid_media_node", "仅支持图片、视频和音频节点"), nil
	}
	if n.GenerationStatus == "success" && n.URL != "" {
		return nil, map[string]any{"ok": true, "nodeId": id, "status": "success", "taskId": n.TaskID}, nil
	}
	reviewNodeIDs := w.workflowReviewNodeIDs()
	if len(reviewNodeIDs) > 0 && (!slices.Contains(reviewNodeIDs, id) || !w.workflowReviewApproved(id)) {
		return nil, map[string]any{"ok": false, "nodeId": id, "submitted": false, "requiresUserReview": true, "message": "请先让用户审核对应系列提示词并明确确认，之后才能提交媒体生成"}, nil
	}
	if !w.autoMedia() {
		return nil, map[string]any{"ok": true, "nodeId": id, "status": "idle", "submitted": false, "message": "节点已保存，尚未提交媒体生成。"}, nil
	}
	if n.TaskID != "" && n.GenerationStatus == "error" && w.req.Resume && w.req.MediaChoice != "generate" && w.answerMediaChoice != "generate" {
		return nil, agentError("media_retry_requires_confirmation", "原媒体任务失败，已保留错误和任务 ID；请先征得用户明确同意再重新付费提交"), nil
	}
	if n.TaskID == "" || n.GenerationStatus == "error" {
		if result := w.prepareScriptGeneration(id); result != nil {
			result["submitted"] = false
			return nil, result, nil
		}
	}
	node, inputErr := w.submissionInputs(*n)
	if inputErr != nil {
		return nil, agentError("invalid_media_parameters", inputErr.Error()), nil
	}
	previousTaskID, previousStatus := n.TaskID, n.GenerationStatus
	if n.TaskID == "" || n.GenerationStatus == "error" {
		n.TaskID = "canvas-agent-media-" + newCanvasProjectID()
	}
	n.GenerationStatus = "loading"
	n.GenerationError = ""
	taskID := n.TaskID
	pending := agentStrings(w.state["pendingTaskIds"])
	if !slices.Contains(pending, taskID) {
		w.state["pendingTaskIds"] = append(pending, taskID)
	}
	node.TaskID, node.GenerationStatus, node.GenerationError = taskID, n.GenerationStatus, ""
	if w.activeCall != nil {
		w.record(w.activeCall, map[string]any{"ok": true, "nodeId": id, "taskId": taskID, "status": "loading", "submitted": true})
	}
	beforeSubmission := cloneCanvasAgentDocument(w.doc)
	// Publish parameters with the task ID even when the provider reports no intermediate progress.
	message := w.assistant()
	previousSubmissions := message["mediaSubmissions"]
	if previousTaskID != taskID {
		w.recordMediaSubmission(node)
	}
	err := w.save()
	if err != nil || w.canvasChanged || canvasAgentGenerationChanged(beforeSubmission, w.doc, id) {
		if message != nil && previousTaskID != taskID {
			if previousSubmissions == nil {
				delete(message, "mediaSubmissions")
			} else {
				message["mediaSubmissions"] = previousSubmissions
			}
		}
		if err != nil {
			return nil, nil, err
		}
		if previousTaskID != taskID {
			w.state["pendingTaskIds"] = slices.DeleteFunc(agentStrings(w.state["pendingTaskIds"]), func(id string) bool { return id == taskID })
		}
		if current := w.node(id); current != nil && current.TaskID == taskID {
			current.TaskID = previousTaskID
			if current.GenerationStatus == "loading" {
				current.GenerationStatus = firstAgentString(previousStatus, "idle")
			}
		}
		result := w.canvasChangedResult("目标节点或依赖资产已变化，未提交生成，正在重新核对")
		result["submitted"] = false
		result["taskId"] = previousTaskID
		return nil, result, nil
	}
	w.bindGenerationReviewResult(node)
	tokenName := w.req.RelayTokens[node.Type]
	if node.Type == "video" {
		tokenName = w.req.VideoRelayTokens[node.GenerationVideoModel]
	}
	return &canvasAgentGeneration{node: node, submitted: cloneCanvasAgentDocument(w.doc), metadata: map[string]any{"relay_token_name": tokenName, "generation_source": "canvas", "frontend_conversation_id": w.doc.ID, "media_base_url": w.req.MediaBaseURL}}, nil, nil
}

func (w *canvasAgentWorker) finishGeneration(job *canvasAgentGeneration, task map[string]any, err error) (map[string]any, error) {
	node, submitted := job.node, job.submitted
	id, taskID := node.ID, node.TaskID
	if w.ctx.Err() != nil {
		return nil, w.ctx.Err()
	}
	if saveErr := w.save(); saveErr != nil {
		return nil, saveErr
	}
	if canvasAgentGenerationChanged(submitted, w.doc, id) {
		w.state["pendingTaskIds"] = slices.DeleteFunc(agentStrings(w.state["pendingTaskIds"]), func(id string) bool { return id == taskID })
		w.state["detachedTaskIds"] = append(agentStrings(w.state["detachedTaskIds"]), taskID)
		if err == nil {
			w.state["completedTaskIds"] = append(agentStrings(w.state["completedTaskIds"]), taskID)
		}
		if current := w.node(id); current != nil && current.TaskID == taskID && current.GenerationStatus == "loading" {
			current.GenerationStatus = "idle"
			current.GenerationProgress = 0
		}
		result := w.canvasChangedResult("生成结果与当前目标节点或依赖资产的状态不一致，尚未写回画布；已保留当前内容和原任务记录，未重新提交生成，需核对实际输入和已有结果")
		result["taskId"], result["submitted"], result["resultAvailable"] = taskID, true, err == nil
		result["changedFields"] = canvasAgentGenerationChanges(submitted, w.doc, id)
		return result, nil
	}
	n := w.node(id)
	_, _ = w.updateGenerationReviewSlots(job, task)
	if err != nil && len(util.AsStringSlice(task["output_statuses"])) == 0 {
		if w.ctx.Err() == nil {
			n.GenerationStatus = "error"
			n.GenerationError = err.Error()
			w.state["pendingTaskIds"] = slices.DeleteFunc(agentStrings(w.state["pendingTaskIds"]), func(id string) bool { return id == taskID })
			_ = w.save()
		}
		return nil, err
	}
	data := util.AsMapSlice(task["data"])
	mediaURL := func(item map[string]any) string {
		for _, key := range []string{"url", "video_url", "audio_url"} {
			if url := util.Clean(item[key]); url != "" {
				return url
			}
		}
		return ""
	}
	// Validate the whole result before touching node state, and always release the pending task.
	failEmpty := func(message string) (map[string]any, error) {
		n.GenerationStatus = "error"
		n.GenerationError = message
		w.state["pendingTaskIds"] = slices.DeleteFunc(agentStrings(w.state["pendingTaskIds"]), func(id string) bool { return id == taskID })
		return agentError("empty_media", message), nil
	}
	if len(data) == 0 {
		return failEmpty("任务没有返回媒体结果")
	}
	statuses := util.AsStringSlice(task["output_statuses"])
	partial := err != nil
	validData := []map[string]any{}
	for index, item := range data {
		if len(statuses) > 0 && (index >= len(statuses) || statuses[index] != TaskStatusSuccess) {
			partial = true
			continue
		}
		if mediaURL(item) == "" || isImageTaskPreviewData(item) {
			if len(statuses) > 0 {
				partial = true
				continue
			}
			return failEmpty("任务没有返回可用媒体地址")
		}
		validData = append(validData, item)
	}
	if len(statuses) > len(validData) {
		partial = true
	}
	if len(validData) == 0 {
		if err != nil {
			return failEmpty(err.Error())
		}
		return failEmpty("任务没有返回可用媒体地址")
	}
	n.GenerationStatus = "success"
	n.GenerationProgress = 100
	sources := []string{}
	for _, edge := range w.doc.Connections {
		if edge.ToNodeID == id {
			sources = append(sources, edge.FromNodeID)
		}
	}
	for i, item := range validData {
		if i == 0 {
			canvasAgentApplyMediaData(n, item)
		} else {
			child := *n
			child.ID = node.Type + "-" + newCanvasProjectID()
			canvasAgentApplyMediaData(&child, item)
			child.Y += float64(i) * (child.Height + 72)
			w.addNode(child, sources)
		}
	}
	n = w.node(id)
	if partial {
		n.GenerationStatus = "error"
		n.GenerationError = "部分图片生成失败，已保留成功结果"
	}
	w.state["pendingTaskIds"] = slices.DeleteFunc(agentStrings(w.state["pendingTaskIds"]), func(id string) bool { return id == taskID })
	w.state["completedTaskIds"] = append(agentStrings(w.state["completedTaskIds"]), taskID)
	w.clearWorkflowReview([]string{id})
	if partial {
		return map[string]any{"ok": false, "code": "partial_media", "message": n.GenerationError, "nodeId": id, "taskId": taskID, "status": "error", "submitted": true}, nil
	}
	return map[string]any{"ok": true, "nodeId": id, "taskId": taskID, "status": "success", "submitted": true}, nil
}
