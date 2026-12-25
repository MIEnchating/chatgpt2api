package service

import (
	_ "embed"
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
)

//go:embed canvas_content_policy.json
var canvasContentPolicyJSON []byte

type canvasContentRules struct {
	Tags, Attributes        []string
	UnsafeStyle, LocalPaint string
}

var canvasContentPolicy = func() canvasContentRules {
	var policy canvasContentRules
	if err := json.Unmarshal(canvasContentPolicyJSON, &policy); err != nil {
		panic(err)
	}
	return policy
}()

var canvasUnsafeStyle = regexp.MustCompile("(?i)" + canvasContentPolicy.UnsafeStyle)
var canvasLocalPaint = regexp.MustCompile("(?i)" + canvasContentPolicy.LocalPaint)

func unsafeCanvasStyle(value string) bool {
	return canvasUnsafeStyle.MatchString(canvasLocalPaint.ReplaceAllString(value, ""))
}

func validateCanvasContent(node CanvasNode) error {
	if node.Type != "document" {
		if node.DocumentFormat != "" || node.DocumentSource != "" {
			return invalidCanvasDocument("document fields require a content node")
		}
		return nil
	}
	if len(node.DocumentSource) > 256<<10 || !utf8.ValidString(node.DocumentSource) {
		return invalidCanvasDocument("document source must be UTF-8 and at most 256 KiB")
	}
	switch node.DocumentFormat {
	case "markdown":
		return nil
	case "html", "svg":
	default:
		return invalidCanvasDocument("document format is invalid")
	}
	root, err := html.Parse(strings.NewReader(node.DocumentSource))
	if err != nil {
		return invalidCanvasDocument("invalid content markup")
	}
	for element := range root.Descendants() {
		depth := 0
		for range element.Ancestors() {
			depth++
			if depth > 256 {
				return invalidCanvasDocument("content nesting exceeds 256 levels")
			}
		}
		if element.Type == html.TextNode && element.Parent.Data == "style" && unsafeCanvasStyle(element.Data) {
			return invalidCanvasDocument("external styles are not allowed")
		}
		if element.Type != html.ElementNode {
			continue
		}
		if !slices.Contains(canvasContentPolicy.Tags, strings.ToLower(element.Data)) {
			return invalidCanvasDocument("unsupported content element")
		}
		for _, attr := range element.Attr {
			if attr.Key == "xmlns" && attr.Val == "http://www.w3.org/2000/svg" {
				continue
			}
			if !slices.Contains(canvasContentPolicy.Attributes, strings.ToLower(attr.Key)) || unsafeCanvasStyle(attr.Val) {
				return invalidCanvasDocument("unsupported content attribute or external resource")
			}
		}
	}
	return nil
}

func (node CanvasNode) acceptsContentSource(source CanvasNode) bool {
	return node.Type != "document" || source.Type == "text" || source.Type == "script" || source.Type == "document"
}
