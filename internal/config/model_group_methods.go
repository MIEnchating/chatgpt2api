package config

import (
	"regexp"
	"strings"

	"chatgpt2api/internal/model"
)

var seedanceGroupPattern = regexp.MustCompile(`(?i)(^|[\s/:_-])(seedance|jimeng|即梦)([\s/:_.-]|$)`)
var minimaxGroupPattern = regexp.MustCompile(`(?i)(^|[\s/:_-])(minimax|hailuo)([\s/:_.-]|$)`)
var channelSeedanceGroupPattern = regexp.MustCompile(`(?i)^ch\d+-sd-`)

// ModelGroupName mirrors the model selector's family grouping, including administrator overrides.
func ModelGroupName(name string, groups ModelGroups) string {
	if group := strings.TrimSpace(groups.Overrides[name]); group != "" {
		return group
	}
	if channelSeedanceGroupPattern.MatchString(name) || seedanceGroupPattern.MatchString(name) {
		return "即梦 / Seedance"
	}
	if minimaxGroupPattern.MatchString(name) {
		return "MiniMax / 海螺"
	}
	first := strings.TrimSpace(name)
	if index := strings.IndexAny(first, "/:_-"); index >= 0 {
		first = strings.TrimSpace(first[:index])
	}
	if first == "" {
		return "其他"
	}
	return strings.ToUpper(first)
}

func (s *Store) TextModelCallMethodID(name string) string {
	settings := s.ModelCallMethods()
	if id := settings.TextModels[name]; id != "" {
		return id
	}
	return settings.TextGroups[ModelGroupName(name, s.ModelGroups())]
}

func (s *Store) ImageModelDefinition(name string) (model.ImageModelDefinition, bool) {
	if definition, ok := s.ImageModelDefinitions()[name]; ok {
		return definition, true
	}
	definition, ok := s.ModelCallMethods().ImageGroups[ModelGroupName(name, s.ModelGroups())]
	return definition, ok
}

// Effective definitions keep ordinary model users unaware of administrator inheritance rules.
func (s *Store) EffectiveImageModelDefinitions() map[string]model.ImageModelDefinition {
	definitions := s.ImageModelDefinitions()
	for _, name := range s.ImageModels() {
		if definition, ok := s.ImageModelDefinition(name); ok {
			definitions[name] = definition
		}
	}
	return definitions
}
