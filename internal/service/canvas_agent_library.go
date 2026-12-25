package service

import (
	"crypto/sha256"
	"fmt"
	"math"
	"slices"
	"strings"

	"chatgpt2api/internal/util"
)

func (s *CanvasAgentService) SetAssetLibrary(assets *MyAssetService, owners func(Identity) []MyAssetOwner) {
	s.assets, s.assetOwners = assets, owners
}

// Asset IDs are owner-local. Never resolve a model-supplied URL or owner.
func canvasLibraryKey(item MyAsset) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(agentJSON([]string{item.OwnerID, item.ID}))))
}

func (w *canvasAgentWorker) libraryAsset(name string, args map[string]any) (map[string]any, error) {
	s := w.service
	if s.assets == nil || s.assetOwners == nil {
		return agentError("assets_unavailable", "资产库暂不可用"), nil
	}
	assets, err := s.assets.ListVisible(canvasAgentOwner(w.identity), w.identity.Role == AuthRoleAdmin, s.assetOwners(w.identity))
	if err != nil {
		return agentError("assets_unavailable", "读取资产库失败"), nil
	}
	if err := w.ctx.Err(); err != nil {
		return nil, err
	}
	kind, group := util.Clean(args["kind"]), util.Clean(args["group"])
	words := strings.Fields(strings.ToLower(util.Clean(args["keyword"])))
	results := []map[string]any{}
	total := 0
	limit := max(1, min(20, util.ToInt(args["pageSize"], 8)))
	start := min(len(assets), max(0, util.ToInt(args["page"], 1)-1)) * limit
	for _, item := range assets {
		if !w.identity.ModuleEnabled(item.Kind) {
			continue
		}
		if name == "create_asset_node" {
			if canvasLibraryKey(item) != util.Clean(args["assetKey"]) {
				continue
			}
			return w.insertAssetNode(item), nil
		}
		if kind != "" && kind != item.Kind || group != "" && !slices.Contains(item.Tags, group) {
			continue
		}
		body := strings.ToLower(strings.Join([]string{item.Title, item.Note, item.Source, item.Content, strings.Join(item.Tags, " ")}, " "))
		if slices.ContainsFunc(words, func(word string) bool { return !strings.Contains(body, word) }) {
			continue
		}
		total++
		if total <= start || len(results) >= limit {
			continue
		}
		results = append(results, map[string]any{"assetKey": canvasLibraryKey(item), "title": canvasAgentHistoryPreview(item.Title, 100), "kind": item.Kind, "groups": item.Tags[:min(len(item.Tags), 8)], "owned": item.Owned, "source": canvasAgentHistoryPreview(item.Source, 80), "note": canvasAgentHistoryPreview(item.Note, 120)})
	}
	if name == "create_asset_node" {
		return agentError("asset_missing", "该资产已删除或无权访问，请重新检索"), nil
	}
	return map[string]any{"ok": true, "items": results, "total": total, "message": fmt.Sprintf("找到 %d 项资产", total)}, nil
}

func (w *canvasAgentWorker) insertAssetNode(item MyAsset) map[string]any {
	if len(w.doc.Nodes) >= canvasDocumentMaxNodes {
		return agentError("canvas_full", "画布节点已达上限")
	}
	node := w.newNode(item.Kind, item.Title, "")
	node.GenerationStatus = "success"
	if item.Kind == "text" {
		node.Prompt = item.Content
		node.Height = 240
	} else {
		node.URL, node.StorageKey, node.MimeType = item.URL, item.StorageKey, item.MIMEType
		node.NaturalWidth, node.NaturalHeight, node.Bytes, node.DurationMS = item.Width, item.Height, item.Bytes, item.DurationMs
		if item.Kind == "audio" {
			node.Height = 160
		} else if item.Width > 0 && item.Height > 0 {
			scale := 360 / math.Max(float64(item.Width), float64(item.Height))
			node.Width, node.Height = math.Max(100, scale*float64(item.Width)), math.Max(100, scale*float64(item.Height))
		}
	}
	node, err := normalizeCanvasNode(node)
	if err != nil || !canvasAgentDeliverable(&node) {
		return agentError("asset_invalid", "该资产内容或尺寸不适用于画布")
	}
	w.addNode(node, nil)
	return map[string]any{"ok": true, "nodeId": node.ID, "kind": node.Type, "title": node.Title, "message": "已插入 " + node.Title}
}

func (w *canvasAgentWorker) saveNodeAsset(id, group string) (map[string]any, error) {
	node := w.node(id)
	if !canvasAgentDeliverable(node) || !slices.Contains([]string{"text", "image", "panorama", "video", "audio"}, node.Type) || !w.identity.ModuleEnabled(node.Type) {
		return agentError("asset_invalid", "请选择有内容的文本或已完成的媒体节点"), nil
	}
	if w.service.assets == nil {
		return agentError("assets_unavailable", "资产库暂不可用"), nil
	}
	if err := w.ctx.Err(); err != nil {
		return nil, err
	}
	item := MyAsset{ID: newCanvasProjectID(), Kind: node.Type, Title: firstNonEmpty(node.Title, "画布素材"), Source: "无限画布", Visibility: MyAssetPrivate,
		Metadata: map[string]any{"projectId": w.doc.ID, "nodeId": id, "nodeType": node.Type, "prompt": node.Prompt}}
	if group != "" {
		item.Tags = []string{group}
	}
	if item.Kind == "text" {
		item.Content = node.Prompt
	} else {
		if item.Kind == "panorama" {
			item.Kind = "image"
		}
		if item.Kind == "image" {
			item.CoverURL = node.URL
		}
		item.URL, item.StorageKey, item.MIMEType, item.Bytes = node.URL, node.StorageKey, node.MimeType, node.Bytes
		item.Width, item.Height, item.DurationMs = node.NaturalWidth, node.NaturalHeight, node.DurationMS
		if m := node.MediaMetadata; m != nil {
			item.Width, item.Height, item.DurationMs = m.Width, m.Height, m.DurationMS
		}
	}
	saved, err := w.service.assets.upsert(w.ctx, canvasAgentOwner(w.identity), w.identity.Role == AuthRoleAdmin, item, true)
	if err != nil {
		return agentError("asset_save_failed", "保存失败，请检查素材归属和分组名称"), nil
	}
	return map[string]any{"ok": true, "nodeId": id, "title": saved.Title, "groups": saved.Tags, "message": "已保存到我的资产 · " + saved.Title}, nil
}
