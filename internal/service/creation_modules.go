package service

import (
	"errors"
	"reflect"
	"slices"

	"chatgpt2api/internal/util"
)

var ErrCreationModuleDisabled = errors.New("当前角色未启用该创作模块")

func parseDisabledModules(value any) ([]string, error) {
	var names []string
	switch list := value.(type) {
	case []string:
		names = slices.Clone(list)
	case []any:
		for _, entry := range list {
			name, ok := entry.(string)
			if !ok {
				return nil, authError("invalid creation module")
			}
			names = append(names, name)
		}
	default:
		return nil, authError("disabled_modules must be an array")
	}
	for _, name := range names {
		if !canvasModule(name) && name != "motion" {
			return nil, authError("unknown creation module")
		}
	}
	slices.Sort(names)
	return slices.Compact(names), nil
}

func canvasModule(kind string) bool {
	return kind == "document" || kind == "panorama" || kind == "director"
}

func (i Identity) ModuleEnabled(name string) bool {
	return i.Role == AuthRoleAdmin || !slices.Contains(i.DisabledModules, name)
}

// Resolve the owner again for background agent writes that outlive a request.
func (s *AuthService) CanvasModuleRestrictions(owner string) ([]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.refreshAuthStateLocked(); err != nil {
		return nil, err
	}
	roleID, managed := managedAuthRoleIDLocked(s.items, s.accounts, owner)
	if !managed {
		for _, item := range s.items {
			if util.Clean(item["role"]) == AuthRoleAdmin && util.Clean(item["owner_id"]) == owner {
				return nil, nil
			}
		}
		return nil, ErrCreationModuleDisabled
	}
	role, ok := managedRoleByIDLocked(s.roles, roleID)
	if !ok {
		return nil, ErrCreationModuleDisabled
	}
	return role.DisabledModules, nil
}

func (s *CanvasDocumentService) SetModuleRestrictions(resolve func(string) ([]string, error)) {
	s.moduleRestrictions = resolve
}

// Geometry, grouping and titles belong to the workspace. Module content is read-only.
func moduleContent(node CanvasNode) CanvasNode {
	node.X, node.Y, node.Width, node.Height, node.ScaleX, node.ScaleY, node.Angle = 0, 0, 0, 0, 0, 0, 0
	node.FreeResize, node.GroupID, node.Title = false, "", ""
	return node
}

func (s *CanvasDocumentService) checkModuleChanges(owner string, current, next CanvasDocument) error {
	if s.moduleRestrictions == nil {
		return nil
	}
	targets := make(map[string]string)
	for i := range next.Nodes {
		n := &next.Nodes[i]
		if canvasModule(n.Type) {
			targets[n.ID] = n.Type
		}
	}
	if len(targets) == 0 {
		return nil
	}
	previous := make(map[string]*CanvasNode, len(targets))
	for i := range current.Nodes {
		n := &current.Nodes[i]
		if targets[n.ID] == n.Type {
			previous[n.ID] = n
		}
	}
	changed := make(map[string]bool)
	for i := range next.Nodes {
		n := &next.Nodes[i]
		if !canvasModule(n.Type) || changed[n.Type] {
			continue
		}
		before := previous[n.ID]
		if before == nil || !reflect.DeepEqual(moduleContent(*before), moduleContent(*n)) {
			changed[n.Type] = true
		}
	}
	// Removing links remains possible when deleting or reorganizing old nodes.
	inputs := make(map[[2]string]bool)
	for _, c := range current.Connections {
		if previous[c.ToNodeID] != nil {
			inputs[[2]string{c.FromNodeID, c.ToNodeID}] = true
		}
	}
	for _, c := range next.Connections {
		if kind, ok := targets[c.ToNodeID]; ok && !inputs[[2]string{c.FromNodeID, c.ToNodeID}] {
			changed[kind] = true
		}
	}
	if len(changed) == 0 {
		return nil
	}
	disabled, err := s.moduleRestrictions(owner)
	if err != nil {
		return err
	}
	for _, kind := range disabled {
		if changed[kind] {
			return ErrCreationModuleDisabled
		}
	}
	return nil
}
