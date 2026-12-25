package service

import (
	"strings"
	"testing"
)

func TestCanvasContentValidation(t *testing.T) {
	n := CanvasNode{ID: "content", Type: "document", Width: 420, Height: 300}
	for _, tc := range []struct {
		format, source string
		valid          bool
	}{
		{"markdown", strings.Repeat("画", 87381) + "x", true},
		{"markdown", strings.Repeat("画", 87382), false},
		{"markdown", "```html\n<script>example</script>\n```", true},
		{"xml", "<p>test</p>", false},
		{"html", "<style>p {color: red}</style><p>{{input}}</p>", true},
		{"html", "<script>example</script>", false},
		{"html", "<div onMouseOver = 'example'>test</div>", false},
		{"html", "<iframe></iframe>", false},
		{"html", "<a href='https://example.invalid'>link</a>", false},
		{"html", "<form></form>", false},
		{"html", "<style>@import 'theme.css';</style>", false},
		{"svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><circle fill="url(#color)" r="12"/></svg>`, true},
		{"svg", "<svg><foreignObject/></svg>", false},
		{"svg", "<svg><path fill='url(https://example.invalid/x)'/></svg>", false},
		{"svg", "<svg><image href='data:image/png;base64,AA'/></svg>", false},
	} {
		n.DocumentFormat, n.DocumentSource = tc.format, tc.source
		if _, err := normalizeCanvasNode(n); (err == nil) != tc.valid {
			t.Errorf("format %s %.60s: valid=%v, got %v", tc.format, tc.source, tc.valid, err)
		}
	}
	n.Type = "text"
	if _, err := normalizeCanvasNode(n); err == nil {
		t.Fatal("content fields accepted on a text node")
	}
}

func TestCanvasContentCopyAndShare(t *testing.T) {
	svc := NewCanvasDocumentService(newCountingCanvasDocumentBackend(t))
	doc, err := loadCanvas(svc, "content-owner")
	if err != nil {
		t.Fatal(err)
	}
	source := "  <h1>{{input}}</h1>\n"
	doc.Nodes = []CanvasNode{
		{ID: "input", Type: "text", Width: 340, Height: 240, Prompt: "hello"},
		{ID: "content", Type: "document", Width: 420, Height: 300, DocumentFormat: "html", DocumentSource: source},
	}
	doc.Connections = []CanvasConnection{{ID: "edge", FromNodeID: "input", ToNodeID: "content"}}
	doc, err = svc.SaveAtRevision("content-owner", doc)
	if err != nil {
		t.Fatal(err)
	}
	copied, err := svc.Import("content-owner", doc)
	if err != nil {
		t.Fatal(err)
	}
	if copied.Document.ID == doc.ID {
		t.Fatal("copy reused project id")
	}
	reloaded, err := svc.Project("content-owner", copied.Document.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, d := range []CanvasDocument{reloaded, PublicCanvasDocument(reloaded, "test")} {
		if len(d.Nodes) != 2 || d.Nodes[1].DocumentSource != source || d.Nodes[1].DocumentFormat != "html" || len(d.Connections) != 1 {
			t.Fatal("content lost in copy or share")
		}
	}
	reloaded.Nodes[0].Type = "image"
	if _, err := svc.SaveAtRevision("content-owner", reloaded); err == nil {
		t.Fatal("media source accepted")
	}
}

func TestCanvasContentAgentTools(t *testing.T) {
	w := nodeEditWorker(t)
	call := func(name string, args map[string]any, want bool) map[string]any {
		t.Helper()
		result, err := w.tool(map[string]any{"name": name, "arguments": args})
		if err != nil || result["ok"] != want {
			t.Fatalf("%s: %v %v", name, result, err)
		}
		return result
	}
	created := call("create_text_node", map[string]any{"title": "Notes", "documentFormat": "markdown", "content": "  # Notes\n"}, true)
	id := created["nodeId"].(string)
	call("update_node", map[string]any{"nodeId": id, "documentFormat": "html", "documentSource": "<p>{{input}}</p>", "sourceNodeIds": []any{"script"}}, true)
	call("update_node", map[string]any{"nodeId": id, "documentSource": "<form></form>"}, false)
	call("create_connection", map[string]any{"fromNodeId": "hero", "toNodeId": id}, false)
	node := call("get_node", map[string]any{"nodeId": id}, true)["node"].(map[string]any)
	if node["documentFormat"] != "html" || node["documentSource"] != "<p>{{input}}</p>" || node["type"] != "document" {
		t.Fatalf("invalid readback: %+v", node)
	}
}
