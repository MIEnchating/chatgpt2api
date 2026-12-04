package httpapi

import (
	"context"
	"strings"

	"chatgpt2api/internal/service"
	"chatgpt2api/internal/util"
)

func (a *App) canvasAgentPromptCatalog(ctx context.Context, identity service.Identity) ([]service.CanvasAgentPrompt, error) {
	ownerID := identityScope(identity)
	favorites, err := a.promptFavoritesForIdentity(ownerID)
	if err != nil {
		return nil, err
	}
	items := make([]service.CanvasAgentPrompt, 0, len(favorites))
	for _, favorite := range favorites {
		title, prompt, category := util.Clean(favorite["title"]), util.Clean(favorite["prompt"]), util.Clean(favorite["category"])
		localized := util.StringMap(util.StringMap(favorite["localizations"])["zh-CN"])
		if len(localized) > 0 {
			title, prompt, category = util.Clean(localized["title"]), util.Clean(localized["prompt"]), util.Clean(localized["category"])
		}
		items = append(items, service.CanvasAgentPrompt{ID: "favorite:" + util.Clean(favorite["id"]), Title: title, Prompt: prompt, Category: category, Tags: append([]string{}, util.AsStringSlice(favorite["tags"])...), Source: "已收藏 · " + util.Clean(favorite["source_label"])})
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	assets, err := a.myAssets.ListVisible(ownerID, identity.Role == service.AuthRoleAdmin, a.myAssetOwners(identity))
	if err != nil {
		return nil, err
	}
	for _, asset := range assets {
		if asset.Kind != "text" || strings.TrimSpace(asset.Content) == "" {
			continue
		}
		items = append(items, service.CanvasAgentPrompt{ID: "asset:" + asset.OwnerID + ":" + asset.ID, Title: asset.Title, Prompt: asset.Content, Category: "文本素材", Tags: append([]string{}, asset.Tags...), Source: "文本素材 · " + asset.OwnerName})
	}
	return items, nil
}
