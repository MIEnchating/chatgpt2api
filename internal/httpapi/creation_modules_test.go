package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"slices"
	"testing"

	"chatgpt2api/internal/service"
)

func TestCreationModulePermissions(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	admin := adminSessionToken(t, app)
	identity, token := createPasswordUserSession(t, app, "module-user", "", "创作者")
	request := func(token, method, path string, input any, status int) []byte {
		t.Helper()
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(method, path, bytes.NewReader(body))
		setRequestAuthCookie(r, token)
		w := httptest.NewRecorder()
		app.Handler().ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s status %d want %d: %.250s", method, path, w.Code, status, w.Body.String())
		}
		return w.Body.Bytes()
	}
	rolePath := "/api/admin/roles/" + identity.RoleID
	request(token, "POST", rolePath, map[string]any{"disabled_modules": []string{"motion"}}, 403)
	for _, invalid := range []any{"motion", []string{"unknown"}, []any{true}, nil} {
		request(admin, "POST", rolePath, map[string]any{"disabled_modules": invalid}, 400)
	}
	var ws service.CanvasWorkspaceResult
	if err := json.Unmarshal(request(token, "GET", "/api/canvas", nil, 200), &ws); err != nil {
		t.Fatal(err)
	}
	doc := ws.Document
	doc.Nodes = []service.CanvasNode{
		{ID: "notes", Type: "document", DocumentFormat: "markdown", DocumentSource: "# Hello", Width: 420, Height: 300},
		{ID: "scene", Type: "director", Width: 360, Height: 320},
		{ID: "sky", Type: "panorama", Width: 340, Height: 170},
		{ID: "prompt", Type: "text", Width: 340, Height: 240},
	}
	save := func(status int) {
		t.Helper()
		data := request(token, "PUT", "/api/canvas", doc, status)
		if status == 200 {
			var result service.CanvasWorkspaceResult
			if err := json.Unmarshal(data, &result); err != nil {
				t.Fatal(err)
			}
			doc = result.Document
		}
	}
	save(200)
	disabled := []string{"director", "document", "motion", "panorama"}
	request(admin, "POST", rolePath, map[string]any{"disabled_modules": disabled}, 200)
	var session struct {
		Disabled []string `json:"disabled_modules"`
	}
	if err := json.Unmarshal(request(token, "GET", "/auth/session", nil, 200), &session); err != nil || !slices.Equal(session.Disabled, disabled) {
		t.Fatalf("stale session: %v %v", session.Disabled, err)
	}
	doc.Nodes[0].X += 15
	doc.Nodes[1].Title = "Shot"
	doc.Nodes[2].Width += 35
	doc.Nodes[3].Prompt = "Still editable"
	save(200)
	for i := range 3 {
		original := doc.Nodes[i]
		switch i {
		case 0:
			doc.Nodes[i].DocumentSource = "Changed"
		case 1:
			doc.Nodes[i].DirectorProject = json.RawMessage(`{"objects":[]}`)
		case 2:
			doc.Nodes[i].PanoramaSourcePrompt = "Changed"
		}
		save(403)
		doc.Nodes[i] = original
		copyNode := original
		copyNode.ID = "copy"
		doc.Nodes = append(doc.Nodes, copyNode)
		save(403)
		doc.Nodes = doc.Nodes[:4]
	}
	doc.Connections = []service.CanvasConnection{{ID: "edge", FromNodeID: "prompt", ToNodeID: "notes"}}
	save(403)
	doc.Connections = nil
	request(token, "POST", "/api/canvas", map[string]any{"action": "import", "document": doc}, 403)
	request(token, "GET", "/api/profile/image-conversations?workspace=motion", nil, 403)
	for _, renderer := range []string{"hyperframes", "remotion"} {
		request(token, "POST", "/api/creation-tasks/video-generations", map[string]any{"renderer": renderer}, 403)
	}
	request(token, "POST", "/api/creation-tasks/video-generations", map[string]any{}, 400)
	doc.Nodes = doc.Nodes[:1]
	save(200)
	request(admin, "POST", rolePath, map[string]any{"disabled_modules": []string{}}, 200)
	doc.Nodes[0].DocumentSource = "Changed"
	save(200)
}
