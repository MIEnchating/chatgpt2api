package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/jpeg"
	"os"
	"strings"
	"testing"
)

func TestMotionVectorLayers(t *testing.T) {
	note := 2
	layer := MotionLayer{Color: "#ffffff", Path: [][]float64{{0, -35}, {32, 6, 30, 42, 0, 48}, {-23, 35}}, From: []float64{12, 40, 30, 0}, To: []float64{50, 50, 60, 90}}
	shot := MotionScene{Shape: "vector", Frame: "wide", Color: "#ef7653", Weight: 3, Note: &note, Layers: []MotionLayer{layer}}
	if err := validateMotionScenes([]MotionScene{shot}, 1); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []MotionLayer{
		{Color: layer.Color, Path: layer.Path, From: layer.From, To: []float64{50, 60}},
		{Color: layer.Color, Path: [][]float64{{0, 0}, {210, 0}}, From: layer.From, To: layer.To},
		{Color: layer.Color, Path: [][]float64{{0, 0}, {1, 2, 3}}, From: layer.From, To: layer.To},
		{Color: layer.Color, Path: layer.Path, From: []float64{0, 0, 1000, 0}, To: layer.To},
	} {
		shot.Layers = []MotionLayer{bad}
		if validateMotionScenes([]MotionScene{shot}, 1) == nil {
			t.Errorf("accepted invalid layer %+v", bad)
		}
	}
	shot.Layers = nil
	if validateMotionScenes([]MotionScene{shot}, 1) == nil {
		t.Error("empty vector composition accepted")
	}
}

func TestMotionFilmLimits(t *testing.T) {
	options := MotionOptions{FPS: 30, Style: "paper", Transition: "wipe", Font: "serif", Music: "ambient", BPM: 110, Volume: 90, Count: 3}
	for _, tc := range []struct {
		size, resolution string
		seconds, w, h    int
	}{
		{"16:9", "4K", 15, 3840, 2160}, {"3:4", "2K", 10, 1440, 1920}, {"9:16", "1080p", 60, 1080, 1920}, {"1:1", "720p", 3, 720, 720}, {"21:9", "720p", 7, 1680, 720},
		{"16:9", "4K", 16, 0, 0}, {"16:9", "720p", 2, 0, 0}, {"9:16", "720p", 61, 0, 0}, {"0:0", "720p", 10, 0, 0},
	} {
		f, err := NewMotionFilm(tc.size, tc.resolution, tc.seconds, true, options)
		if tc.w == 0 {
			if err == nil {
				t.Errorf("accepted %+v", tc)
			}
			continue
		}
		if err != nil || f.Width != tc.w || f.Height != tc.h {
			t.Errorf("%+v: %+v %v", tc, f, err)
		}
	}
	for _, change := range []func(*MotionOptions){
		func(o *MotionOptions) { o.BPM = 0 }, func(o *MotionOptions) { o.FPS = 25 }, func(o *MotionOptions) { o.Volume = 101 }, func(o *MotionOptions) { o.Style = "other" }, func(o *MotionOptions) { o.Font = "url()" }, func(o *MotionOptions) { o.Transition = "other" }, func(o *MotionOptions) { o.Count = 6 }, func(o *MotionOptions) { o.Scenes = []MotionScene{{}} },
	} {
		bad := options
		change(&bad)
		if _, err := NewMotionFilm("1:1", "720p", 5, false, bad); err == nil {
			t.Errorf("accepted %+v", bad)
		}
	}
}

func TestMotionSceneTitle(t *testing.T) {
	shot := MotionScene{Shape: "signal", Color: "#ffffff", Note: new(int)}
	for _, title := range []string{"MOTION DESIGN", strings.Repeat("光", 24)} {
		shot.Title = title
		if err := validateMotionScenes([]MotionScene{shot}, 1); err != nil {
			t.Errorf("rejected %q: %v", title, err)
		}
	}
	shot.Title += "影"
	if err := validateMotionScenes([]MotionScene{shot}, 1); err == nil {
		t.Error("accepted a title exceeding 24 characters")
	}
}

func TestMotionLayerArtDirection(t *testing.T) {
	note := 0
	pose := []float64{50, 50, 25, 0}
	shape := MotionLayer{Ellipse: []float64{25, 50}, Color: "#e54566", EndColor: "#ffaa22", Stroke: 2, Via: []float64{30, 40}, From: pose, To: pose}
	label := MotionLayer{Text: "海上", Font: "serif", Color: "#123456", From: pose, To: pose, Timing: []float64{0.5, 1}, Opacity: []float64{0, 1}, Easing: "out"}
	s := MotionScene{Shape: "vector", Color: "#112233", Background: []string{"#ffffff", "#123456"}, Ink: "#fefefe", Note: &note, Layers: []MotionLayer{shape, label}}
	if err := validateMotionScenes([]MotionScene{s}, 1); err != nil {
		t.Fatal(err)
	}
	s.Shape = "voxelArt"
	if err := validateMotionScenes([]MotionScene{s}, 1); err != nil {
		t.Fatal(err)
	}
	empty := s
	empty.Layers = nil
	if validateMotionScenes([]MotionScene{empty}, 1) == nil {
		t.Error("empty voxel silhouette accepted")
	}
	for _, change := range []func(*MotionLayer){
		func(l *MotionLayer) { l.Text = "conflict" },
		func(l *MotionLayer) { l.Ellipse = []float64{10, -5} },
		func(l *MotionLayer) { l.EndColor = "invalid" },
		func(l *MotionLayer) { l.Stroke = 50 },
		func(l *MotionLayer) { l.Opacity = []float64{0, 1.5} },
		func(l *MotionLayer) { l.Timing = []float64{0.5, 0.5} },
		func(l *MotionLayer) { l.Via = []float64{1} },
		func(l *MotionLayer) { l.Easing = "unknown" },
		func(l *MotionLayer) { l.Font = "unknown" },
	} {
		invalid := shape
		change(&invalid)
		if invalid.valid() {
			t.Errorf("invalid layer accepted: %+v", invalid)
		}
	}
	s.Background = []string{"#ffffff", "invalid"}
	if validateMotionScenes([]MotionScene{s}, 1) == nil {
		t.Error("invalid gradient accepted")
	}
}

func TestMotionVoxelCamera(t *testing.T) {
	note := 0
	scenes := []MotionScene{}
	for _, shape := range []string{"voxelCloud", "voxelTunnel", "voxelSphere", "voxelWall", "voxelText"} {
		scenes = append(scenes, MotionScene{Shape: shape, Title: "FIELD", Color: "#cf583a", Camera: []float64{25, -15, 0.8}, Note: &note})
	}
	if err := validateMotionScenes(scenes, len(scenes)); err != nil {
		t.Fatal(err)
	}
	shot := scenes[len(scenes)-1]
	for _, camera := range [][]float64{{}, {1, 2}, {91, 10, 1}, {12, -80, 1}, {0, 0, 0}, {0, 0, 2.1}} {
		shot.Camera = camera
		if validateMotionScenes([]MotionScene{shot}, 1) == nil {
			t.Errorf("invalid camera accepted: %v", camera)
		}
	}
	shot.Camera = nil
	shot.Title = " "
	if validateMotionScenes([]MotionScene{shot}, 1) == nil {
		t.Error("empty voxel text accepted")
	}
}

func TestMotionKineticScenes(t *testing.T) {
	data, err := os.ReadFile("../../motion/testdata/resonance.json")
	if err != nil {
		t.Fatal(err)
	}
	film, err := ParseMotionPlan(string(data))
	if err != nil {
		t.Fatal(err)
	}
	if film.Width != 1920 || film.FPS != 60 || film.Count != 7 || !film.Audio || film.Music != "foley" {
		t.Fatalf("unexpected format %+v", film)
	}
	if len(film.Scenes) != 7 || len(film.Scenes[4].Cues) != 5 {
		t.Fatalf("motion cues lost: %+v", film.Scenes)
	}
	tooLong := film.MotionOptions
	tooLong.Imprint = "1234567890123456789012345"
	if _, err := tooLong.film(film.Size, film.Resolution, film.Seconds, film.Audio); err == nil {
		t.Error("accepted oversized imprint")
	}
	for _, kind := range []string{"typeBounce", "typeEcho", "typeFocus", "lockup"} {
		s := MotionScene{Title: "  ", Shape: kind, Color: "#ffffff", Note: new(int)}
		if validateMotionScenes([]MotionScene{s}, 1) == nil {
			t.Errorf("accepted blank %s", kind)
		}
	}
	for _, shape := range []string{"voxelCloud", "voxelSphere", "voxelTunnel", "voxelWall", "voxelText", "silk", "bloom"} {
		shot := MotionScene{Shape: shape, Title: "Pulse", Color: "#ff4500", Note: new(int), Cues: []float64{0, 0.5, 0.8}}
		if err := validateMotionScenes([]MotionScene{shot}, 1); err != nil {
			t.Errorf("%s rejected timed strikes: %v", shape, err)
		}
		shot.Cues[2] = 0.5
		if validateMotionScenes([]MotionScene{shot}, 1) == nil {
			t.Errorf("accepted repeated %s strikes", shape)
		}
	}
	if validateMotionScenes([]MotionScene{{Shape: "rings", Color: "#ff4500", Note: new(int), Cues: []float64{0.4}}}, 1) == nil {
		t.Error("accepted unsupported strikes")
	}
	for _, cues := range [][]float64{{}, {-1}, {0, 1}, {0.5, 0.3}, {0.3, 0.3}, {0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8}} {
		s := film.Scenes[4]
		s.Cues = cues
		if validateMotionScenes([]MotionScene{s}, 1) == nil {
			t.Errorf("accepted invalid cues %v", cues)
		}
	}
	for _, camera := range [][]float64{{43, 65, 3}, {0, -80, 1}} {
		s := film.Scenes[4]
		s.Camera = camera
		if validateMotionScenes([]MotionScene{s}, 1) == nil {
			t.Errorf("accepted invalid camera %v", camera)
		}
	}
}

func TestMotionWeaveAndKeyframes(t *testing.T) {
	const plan = `{"seconds":6,"size":"16:9","resolution":"1080p","fps":60,"style":"studio","transition":"cut","font":"serif","audio":true,"bpm":120,"volume":80,"music":"foley","scenes":[{"shape":"silk","color":"#bb22aa","note":0,"camera":[45,-15,1.2],"weave":[5,-2,75],"layers":[{"color":"#abcdef","ellipse":[50,50],"from":[50,50,80,30],"to":[50,50,0,-30],"keys":[[0.25,55,25,82,15],[0.75,50,48,60,0]]}]}]}`
	film, err := ParseMotionPlan(plan)
	if err != nil {
		t.Fatal(err)
	}
	sculpture := film.Scenes[0]
	if len(sculpture.Weave) != 3 || sculpture.Weave[1] != -2 || len(sculpture.Layers[0].Keys) != 2 {
		t.Fatalf("incomplete sculpture: %+v", sculpture)
	}
	for _, weave := range [][]int{{}, {0, 0, 0}, {13, 1, 1}, {6, 7, 92}, {3, 1, 101}, {1, 2}} {
		s := sculpture
		s.Weave = weave
		if validateMotionScenes([]MotionScene{s}, 1) == nil {
			t.Errorf("accepted invalid weave %v", weave)
		}
	}
	s := sculpture
	s.Shape = "fieldWave"
	if validateMotionScenes([]MotionScene{s}, 1) == nil {
		t.Error("accepted weave for fieldWave")
	}
	for _, keys := range [][][]float64{
		{}, {{0, 5, 5, 1, 1}}, {{1, 5, 5, 1, 1}}, {{0.25, 550, 25, 82, 15}}, {{0.25, 55, 25}},
		{{0.7, 55, 25, 82, 15}, {0.2, 50, 48, 60, 0}}, make([][]float64, 9),
	} {
		l := sculpture.Layers[0]
		l.Keys = keys
		if l.valid() {
			t.Errorf("accepted invalid keys %v", keys)
		}
	}
	l := sculpture.Layers[0]
	l.Via = []float64{30, 30}
	if l.valid() {
		t.Error("accepted keyframes and quadratic control point on the same layer")
	}
	for _, invalid := range [][2]string{
		{"[5,-2,75]", "[1.1,0,50]"}, {"[5,-2,75]", "[]"}, {"[45,-15,1.2]", "[]"},
		{"[[0.25,55,25,82,15],[0.75,50,48,60,0]]", "[]"},
		{`"ellipse":[50,50]`, `"path":[{"x":0,"y":0},{"x":1,"y":2}]`},
	} {
		if _, err := ParseMotionPlan(strings.Replace(plan, invalid[0], invalid[1], 1)); err == nil {
			t.Errorf("accepted invalid JSON field %v", invalid)
		}
	}
}

func TestMotionProductionLimits(t *testing.T) {
	const input = `{"brief":{"title":"雾","summary":"凝结","concept":"晨雾","direction":"冷色","fps":60,"audio":true,"seconds":15,"resolution":"1080p","size":"16:9","shots":[{"chapter":"开场","start":0,"description":"晨雾弥漫"},{"chapter":"结束","start":7.5,"description":"晨雾散去"}]}}`
	parse := func(data string) (MotionProduction, error) {
		var raw any
		if err := json.Unmarshal([]byte(data), &raw); err != nil {
			t.Fatal(err)
		}
		return ParseMotionProduction(raw, HyperFrames)
	}
	if _, err := parse(input); err != nil {
		t.Fatal(err)
	}
	var raw map[string]any
	if err := json.Unmarshal([]byte(input), &raw); err != nil {
		t.Fatal(err)
	}
	raw["files"] = map[string]string{"Film.jsx": "export default function Film(){}"}
	if _, err := ParseMotionProduction(raw, Remotion); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{HyperFrames, "unknown"} {
		if _, err := ParseMotionProduction(raw, invalid); err == nil {
			t.Fatalf("accepted JSX for %s", invalid)
		}
	}
	for _, name := range []string{"main.js", "index.jsx", "../Film.jsx", "scene-file.js", "package.json", "score.jsx"} {
		raw["files"] = map[string]string{name: "body"}
		if _, err := ParseMotionProduction(raw, Remotion); err == nil {
			t.Fatalf("unexpected Remotion file %q", name)
		}
	}
	for _, tc := range [][2]string{{"15", "61"}, {"1080p", "bad"}, {"7.5", "0.04"}, {"7.5", "15"}, {`"start":0`, `"start":1`}, {`"audio":true,`, ""}, {`"title":"雾"`, `"title":" "`}, {"16:9", "4:5"}, {"60", "120"}} {
		if _, err := parse(strings.Replace(input, tc[0], tc[1], 1)); err == nil {
			t.Errorf("bad value accepted: %v", tc)
		}
	}
	for _, name := range []string{"../main.js", "/tmp/main.js", "node_modules/code.js", "index.html", "runner.mjs", "scene-a/../a.js", "score.js\x00", "package.json", "scene-X.js"} {
		if (MotionProduction{}).validateFiles(map[string]string{name: "content"}) == nil {
			t.Errorf("unsafe name accepted %q", name)
		}
	}
	if (MotionProduction{}).validateFiles(map[string]string{"main.js": strings.Repeat("x", 192<<10), "score.js": "x"}) == nil {
		t.Fatal("oversized project accepted")
	}
}

func TestMotionEditorRevisions(t *testing.T) {
	p := MotionProduction{Brief: MotionBrief{Audio: new(bool)}}
	if err := p.edit("```main.js\nfunction draw(){}\n```\n```scene-01.js\nconst x=1\n```"); err != nil {
		t.Fatal(err)
	}
	if err := p.edit("```main.js\ninvalid\n```\n```../runner.mjs\nsecret\n```"); err == nil || p.Files["main.js"] != "function draw(){}\n" {
		t.Fatal("unsafe revision was not rejected atomically")
	}
	if err := p.edit("```scene-01.js\n\n```\n```score.js\nfunction compose(){}\n```"); err != nil || len(p.Files) != 1 || p.Files["main.js"] == "" {
		t.Fatalf("bad edit: %v %v", err, p.Files)
	}
	if err := p.edit("PASS already done"); err == nil {
		t.Fatal("accepted signoff without files")
	}
}

func TestMotionBrowserInspection(t *testing.T) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewGray(image.Rect(0, 0, 10, 10)), nil); err != nil {
		t.Fatal(err)
	}
	jpegURL := "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
	var b MotionBrief
	if err := json.Unmarshal([]byte(`{"seconds":3,"shots":[{"start":0},{"start":1.5}]}`), &b); err != nil {
		t.Fatal(err)
	}
	good := MotionInspection{Cuts: jpegURL, Frames: []MotionSnapshot{{0, jpegURL}, {1, jpegURL}, {1.5, jpegURL}, {2.5, jpegURL}}}
	if err := good.validate(b); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []MotionInspection{
		{}, {Final: true, Feedback: "error"}, {Feedback: strings.Repeat("x", 4097)}, {Frames: good.Frames, Cuts: "https://example.org/file"},
		{Cuts: jpegURL, Frames: good.Frames[:2]}, {Cuts: jpegURL, Frames: good.Frames, Feedback: "x"},
	} {
		if bad.validate(b) == nil {
			t.Fatal("invalid inspection accepted")
		}
	}
	for _, bad := range []MotionSnapshot{{-1, jpegURL}, {1, jpegURL}, {0, "data:image/jpeg;base64,AA=="}, {0, "https://example.org"}} {
		good.Frames[0] = bad
		if good.validate(b) == nil {
			t.Fatal("invalid sample accepted")
		}
	}
}

func TestMotionReviewChangesNeedAnotherInspection(t *testing.T) {
	p := MotionProduction{Renderer: Remotion, Resume: true, Brief: MotionBrief{Audio: new(bool)}, Files: map[string]string{"Film.jsx": "old"}, Inspection: &MotionInspection{Frames: []MotionSnapshot{{Image: "sample"}}}}
	if err := json.Unmarshal([]byte(`{"shots":[{"start":0},{"start":1}]}`), &p.Brief); err != nil {
		t.Fatal(err)
	}
	a, err := ProduceMotion(t.Context(), p, func(_ context.Context, _ []map[string]any, phase string) (string, error) {
		if phase != "reviewing" {
			t.Fatal(phase)
		}
		return "CHECK 1\nCHECK 2\nCHANGE 第 2 镜字幕重叠，调大行距\n```Film.jsx\nfunction drawFrame(frame){}\n```", nil
	})
	if err != nil || a.Review != "" || len(a.Revisions) != 1 || a.Revisions[0].State != "pending" || a.Revisions[0].Note == "" || a.Files["Film.jsx"] == "old" {
		t.Fatal(a, err)
	}
	if unchanged := reviewChanges("```Film.jsx\nsecret\n```", a.Files, a.Files); unchanged.Note != "" || unchanged.State != "unapplied" {
		t.Fatal(unchanged)
	}
}

func TestMotionFinalReviewCannotEditOrApproveUnverifiedChanges(t *testing.T) {
	p := MotionProduction{Renderer: HyperFrames, Resume: true, Brief: MotionBrief{Audio: new(bool)},
		Files: map[string]string{"main.js": "verified"}, Inspection: &MotionInspection{Final: true, Frames: []MotionSnapshot{{Image: "sample"}}}}
	for _, tc := range []struct{ reply, review, problem string }{
		{"PASS 折线与数值一致", "折线与数值一致", ""},
		{"BLOCK 第 1 镜数字被遮挡", "", "第 1 镜数字被遮挡"},
		{"CHANGE 再修改\n```main.js\nchanged\n```", "", "未收到有效"},
		{"PASS 通过\n```main.js\nchanged\n```", "", "未收到有效"},
	} {
		calls := 0
		a, err := ProduceMotion(t.Context(), p, func(_ context.Context, messages []map[string]any, phase string) (string, error) {
			calls++
			content := messages[1]["content"].([]map[string]any)
			if phase != "reviewing" || !strings.Contains(content[0]["text"].(string), "本轮是最终验收") {
				t.Fatal("expected a read-only review")
			}
			return tc.reply, nil
		})
		if calls != 1 || (tc.problem == "") != (err == nil) || err != nil && !strings.Contains(err.Error(), tc.problem) ||
			a.Files["main.js"] != "verified" || a.Review != tc.review || len(a.Revisions) != 0 {
			t.Fatal(tc.reply, calls, err, a)
		}
	}
}

func TestMotionRepairEditsOnlyUniqueLines(t *testing.T) {
	p := MotionProduction{Brief: MotionBrief{Audio: new(bool)}, Files: map[string]string{"main.js": "function draw(t){\n  x();\n  x();\n}\n", "scene-a.js": "const x=1;\n"}}
	if err := p.edit("```patch:main.js\ndraw(t){\n=======\ny(){\n```"); err == nil {
		t.Fatal("accepted a suffix as a full line")
	}
	if err := p.edit("```patch:main.js\n  x();\n=======\n  y();\n```"); err == nil {
		t.Fatal("accepted ambiguous edit")
	}
	if err := p.edit("```patch:main.js\nfunction draw(t){\n  x();\n=======\nfunction draw(t){\n  y();\n```"); err != nil || p.Files["main.js"] != "function draw(t){\n  y();\n  x();\n}\n" || p.Files["scene-a.js"] != "const x=1;\n" {
		t.Fatalf("%v %v", p.Files, err)
	}
}

func TestMotionBrowserResumesBeforeModelAndReview(t *testing.T) {
	p := MotionProduction{Renderer: HyperFrames, Brief: MotionBrief{Audio: new(bool)}, Resume: true, Files: map[string]string{"main.js": "const x=;\nfunction draw(t){}\n"}}
	if err := json.Unmarshal([]byte(`{"shots":[{"start":0},{"start":1}]}`), &p.Brief); err != nil {
		t.Fatal(err)
	}
	a, err := ProduceMotion(t.Context(), p, nil)
	if err != nil || a.Files["main.js"] == "" || a.Review != "" {
		t.Fatal(a, err)
	}
	p.Inspection = &MotionInspection{Feedback: "main.js:1"}
	a, err = ProduceMotion(t.Context(), p, func(_ context.Context, m []map[string]any, phase string) (string, error) {
		if phase != "repairing" || !strings.Contains(m[1]["content"].(string), "main.js:1") {
			t.Fatal(phase)
		}
		return "```patch:main.js\nconst x=;\n=======\nconst x=0;\n```", nil
	})
	if err != nil || !strings.Contains(a.Files["main.js"], "const x=0;") || a.Review != "" {
		t.Fatal(a, err)
	}
	p.Files = a.Files
	p.Inspection = &MotionInspection{Frames: []MotionSnapshot{{Image: "sample"}}}
	a, err = ProduceMotion(t.Context(), p, func(_ context.Context, _ []map[string]any, phase string) (string, error) {
		if phase != "reviewing" {
			t.Fatal(phase)
		}
		return "CHECK 1\nPASS 画面正确", nil
	})
	if err != nil || a.Review != "画面正确" {
		t.Fatal(a, err)
	}
}

func TestMotionPosition(t *testing.T) {
	code := "```main.js\n  // SHOT 2\ndraw();\n"
	for _, tc := range []struct {
		text, phase, want string
		shot              int
	}{
		{code, "authoring", "authoring", 2},
		{code + "// SHOT 1", "authoring", "authoring", 2},
		{code + "// SHOT 12\n", "authoring", "authoring", 2},
		{code + "// SHARED\n", "authoring", "authoring", 2},
		{code + "```\n```score.js\n// SHOT 1\n", "authoring", "authoring", 2},
		{"```Film.jsx\n// SHOT 2\n// SHOT 1\n", "authoring", "authoring", 2},
		{"CHECK 1\nCHECK 2\nPASS 完成", "reviewing", "reviewing", 2},
		{"CHECK 3\nPASS 完成", "reviewing", "reviewing", 0},
		{"CHECK 1\nCHANGE 调整\n" + code, "reviewing", "repairing", 2},
		{"CHECK 1\nCHANGE 调整", "reviewing", "repairing", 0},
	} {
		var tracker MotionTracker
		p := tracker.Advance(tc.text, tc.phase, 2)
		if phase, shot := p.Phase, p.Shot; phase != tc.want || shot != tc.shot {
			t.Errorf("%q = %s/%d, want %s/%d", tc.text, phase, shot, tc.want, tc.shot)
		}
	}
}

func TestMotionTrackerKeepsWritingFrontier(t *testing.T) {
	var tracker MotionTracker
	var text string
	for _, tc := range []struct {
		chunk      string
		shot, step int
		activity   string
	}{
		{"```Film.jsx\n// SHOT 7", 0, 0, "搭建画面与图层"},
		{"\r\n// ACTION\n", 7, 1, "编排动作"},
		{"// TRANSITION\n// SHARED\n", 7, 2, "编写共用绘制逻辑"},
		{"// SHOT 1\n// END SHOT\n", 7, 2, "补写第 1 镜"},
		{"// SHOT 7\n// END SHOT\n", 7, 3, "本镜编写完成"},
		{"```\n```score.js\n// SHOT 1\n", 7, 3, "编排音轨"},
	} {
		text += tc.chunk
		got := tracker.Advance(text, "authoring", 7)
		if got.Shot != tc.shot || got.Step != tc.step || got.Activity != tc.activity {
			t.Errorf("after %q got %+v", tc.chunk, got)
		}
	}
	var review MotionTracker
	if got := review.Advance("CHECK 7\n", "reviewing", 7); got.Shot != 7 {
		t.Fatal(got)
	}
	if got := review.Advance("CHECK 7\nCHANGE 修正\n```patch:main.js\n// SHOT 1\n", "reviewing", 7); got.Phase != "repairing" || got.Shot != 1 {
		t.Fatal(got)
	}
}

func TestMotionRepairTracksReviewTarget(t *testing.T) {
	var tracker MotionTracker
	text := "CHECK 1\nCHECK 2\nCHANGE 第 1 镜字幕越界，向上移动"
	if got := tracker.Advance(text, "reviewing", 2); got.Shot != 0 || got.Activity != "定位修改位置" {
		t.Fatal(got)
	}
	text += "\n```patch:Film.jsx\n// SHOT 2\nold\n=======\nnew\n"
	if got := tracker.Advance(text, "reviewing", 2); got.Shot != 1 || got.Activity != "局部修改 Film.jsx" {
		t.Fatal(got)
	}
}
