package service

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"image/jpeg"
	"os"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

func TestMotionRenderWatchdog(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var reported []int
		ctx, stop, observe := monitorMotionRender(t.Context(), 1800, func(n, _ int) {
			reported = append(reported, n)
		})
		defer stop()
		for _, line := range []string{"progress=41", "capture=650", "capture=651", "encode=1", "encode=2"} {
			time.Sleep(12 * time.Minute)
			observe(line)
			if ctx.Err() != nil {
				t.Fatalf("live export stopped at %s: %v", line, context.Cause(ctx))
			}
		}
		time.Sleep(14 * time.Minute)
		for _, line := range []string{"progress=41", "progress=32", "capture=651", "encode=1", "capture=1801", "encode=NaN", "progress=110", "log=23"} {
			observe(line)
		}
		time.Sleep(time.Minute)
		synctest.Wait()
		if context.Cause(ctx) != errMotionRenderStalled || len(reported) != 1 || reported[0] != 41 {
			t.Fatalf("stall cause %v, reported progress %v", context.Cause(ctx), reported)
		}
	})
}

func TestMotionCapturePosition(t *testing.T) {
	var brief MotionBrief
	if err := json.Unmarshal([]byte(`{"seconds":5,"fps":30,"shots":[{"start":0},{"start":0.5},{"start":3.2}]}`), &brief); err != nil {
		t.Fatal(err)
	}
	for frames, want := range map[int]int{0: 0, 1: 1, 15: 1, 16: 2, 96: 2, 97: 3, 149: 3, 150: 0} {
		if got := brief.capturePosition(frames); got != want {
			t.Errorf("after %d frames got shot %d, want %d", frames, got, want)
		}
	}
}

func TestMotionRenderCancellation(t *testing.T) {
	parent, cancel := context.WithCancel(t.Context())
	ctx, stop, observe := monitorMotionRender(parent, 1800, func(int, int) {})
	defer stop()
	observe("capture=2")
	cancel()
	observe("capture=3")
	if context.Cause(ctx) != context.Canceled {
		t.Fatalf("manual stop lost: %v", context.Cause(ctx))
	}
}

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

func TestMotionShaderDiagnostics(t *testing.T) {
	if os.Getenv("PRODUCER_HEADLESS_SHELL_PATH") == "" {
		t.Skip("requires local HyperFrames, bubblewrap and browser")
	}
	t.Chdir("../..")
	project := MotionProduction{
		Brief: MotionBrief{Size: "16:9", Resolution: "720p", Seconds: 3, FPS: 24, Audio: new(bool)},
		Files: map[string]string{"main.js": `const gl = canvas.getContext('webgl2');const shader=gl.createShader(gl.FRAGMENT_SHADER);gl.shaderSource(shader,'void main(){gl_FragColor=vec4(unknown_pixel);}');gl.compileShader(shader);function draw(t){gl.clearColor(t/3,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);}`},
	}
	result, err := runMotionSandbox(t.Context(), project, false, nil, nil)
	if err != nil || len(result.Frames) != 0 || !strings.Contains(result.Feedback, "unknown_pixel") {
		t.Fatalf("expected GLSL diagnostics, got %q, %v", result.Feedback, err)
	}
}

func TestMotionScriptDiagnostics(t *testing.T) {
	if os.Getenv("PRODUCER_HEADLESS_SHELL_PATH") == "" {
		t.Skip("requires local browser and sandbox")
	}
	t.Chdir("../..")
	for _, tc := range []struct{ source, want string }{
		{"const a=1;\nconst broken=;\nfunction draw(t){}", "main.js:2"},
		{"(()=>{function draw(t) {}})()", "全局函数 draw(t)"},
		{"const x=missingValue;\nwindow.draw=t=>{}", "missingValue is not defined"},
	} {
		p := MotionProduction{Brief: MotionBrief{Size: "16:9", Resolution: "720p", Seconds: 3, FPS: 24, Audio: new(bool)}, Files: map[string]string{"main.js": tc.source}}
		result, err := runMotionSandbox(t.Context(), p, false, nil, nil)
		if err != nil || len(result.Frames) > 0 || !strings.Contains(result.Feedback, tc.want) {
			t.Errorf("expected %q, got %q %v", tc.want, result.Feedback, err)
		}
	}
}

func TestMotionSceneDiagnostics(t *testing.T) {
	if os.Getenv("PRODUCER_HEADLESS_SHELL_PATH") == "" {
		t.Skip("requires local browser and sandbox")
	}
	t.Chdir("../..")
	var brief MotionBrief
	if err := json.Unmarshal([]byte(`{"size":"16:9","resolution":"720p","seconds":3,"fps":24,"shots":[{"start":0}]}`), &brief); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ name, source, location, excerpt string }{
		{"first frame", "function draw(){ tintScene() }", "scene-speed.js:3:", "tint.addScaledVector"},
		{"later frame", "var D=[]; function draw(t){ if(t>0) tintScene() }", "scene-speed.js:3:", "tint.addScaledVector"},
		{"soundtrack", "function draw(){}", "score.js:2:", "missingSound()"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			audio := tc.name == "soundtrack"
			p := MotionProduction{Brief: brief,
				Files: map[string]string{
					"main.js":        tc.source,
					"scene-speed.js": "function tintScene(){\n  const tint=new THREE.Color();\n  tint.addScaledVector(new THREE.Color(),1);\n}",
				}}
			p.Brief.Audio = &audio
			if audio {
				p.Files["score.js"] = "async function compose(){\n  missingSound();\n}"
			}
			result, err := runMotionSandbox(t.Context(), p, false, nil, nil)
			if err != nil || len(result.Frames) != 0 || !strings.Contains(result.Feedback, tc.location) || !strings.Contains(result.Feedback, tc.excerpt) {
				t.Fatalf("missing source diagnostics: %q, %v", result.Feedback, err)
			}
		})
	}
}

func TestMotionCutSheetAndRepetition(t *testing.T) {
	if os.Getenv("PRODUCER_HEADLESS_SHELL_PATH") == "" {
		t.Skip("requires local Remotion, bubblewrap and browser")
	}
	t.Chdir("../..")
	var brief MotionBrief
	if err := json.Unmarshal([]byte(`{"size":"16:9","resolution":"720p","seconds":3,"fps":24,"audio":false,"shots":[{"start":0},{"start":1.01},{"start":2}]}`), &brief); err != nil {
		t.Fatal(err)
	}
	// A gray hold with single-frame colors on both sides of a non-integral cut.
	p := MotionProduction{Brief: brief, Renderer: Remotion, Files: map[string]string{
		"Film.jsx": `import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
export default function Film(){
  const f = useCurrentFrame();
  const background = f === 24 ? "red" : f === 25 ? "blue" : f >= 48 ? "white" : "gray";
  return <AbsoluteFill style={{background}}/>;
}`,
	}}
	result, err := runMotionSandbox(t.Context(), p, false, nil, nil)
	if err != nil || len(result.Frames) != 6 || !strings.Contains(result.Feedback, "第2镜与第1镜") || strings.Contains(result.Feedback, "第3镜与") {
		t.Fatalf("unexpected review hints %q, %v", result.Feedback, err)
	}
	reader := base64.NewDecoder(base64.StdEncoding, strings.NewReader(strings.TrimPrefix(result.Cuts, "data:image/jpeg;base64,")))
	sheet, err := jpeg.Decode(reader)
	if err != nil {
		t.Fatal(err)
	}
	w, h := sheet.Bounds().Dx(), sheet.Bounds().Dy()
	r, _, b, _ := sheet.At(3*w/4, h/6).RGBA()
	if r < 50000 || b > 10000 {
		t.Fatal("missing last frame before cut")
	}
	r, _, b, _ = sheet.At(w/4, h/2).RGBA()
	if b < 50000 || r > 10000 {
		t.Fatal("missing first frame after cut")
	}
}

func TestMotionFinalReviewChanges(t *testing.T) {
	p := MotionProduction{Renderer: Remotion, Brief: MotionBrief{Audio: new(bool)}}
	calls := 0
	ask := func(ctx context.Context, m []map[string]any, phase string) (string, error) {
		calls++
		return "CHANGE 第 2 镜字幕重叠，调大行距\n```Film.jsx\n" + strings.Repeat("x", calls) + "\n```", nil
	}
	run := func(ctx context.Context, p MotionProduction, render bool, progress func(MotionProgress)) (motionInspection, error) {
		if render {
			t.Fatal("unreviewed changes were rendered")
		}
		return motionInspection{Frames: []MotionSnapshot{{Image: "sample"}}}, nil
	}
	a, err := p.produce(t.Context(), ask, func(string, MotionProgress, []MotionSnapshot) {}, run)
	if err == nil || len(a.Revisions) != 4 || a.Files["Film.jsx"] != "xxxxx\n" {
		t.Fatalf("missing final changes: %+v %v", a, err)
	}
	last := a.Revisions[3]
	if last.State != "pending" || last.Note != "第 2 镜字幕重叠，调大行距" || strings.Join(last.Files, ",") != "Film.jsx" || a.Revisions[2].State != "checked" {
		t.Fatalf("incorrect changes %+v", a.Revisions)
	}
	unchanged := reviewChanges("```Film.jsx\nsecret\n```", a.Files, a.Files)
	if unchanged.Note != "" || len(unchanged.Files) != 0 || unchanged.State != "unapplied" {
		t.Fatal(unchanged)
	}
}

func TestMotionFailedChecksKeepLastEdit(t *testing.T) {
	t.Chdir("../..")
	p := MotionProduction{Brief: MotionBrief{Audio: new(bool)}}
	calls, checks := 0, 0
	ask := func(ctx context.Context, m []map[string]any, phase string) (string, error) {
		calls++
		return "```main.js\nconst a=" + strings.Repeat("1", calls) + "\n```", nil
	}
	run := func(ctx context.Context, p MotionProduction, render bool, progress func(MotionProgress)) (motionInspection, error) {
		checks++
		if render {
			t.Fatal("unchecked render")
		}
		return motionInspection{Feedback: "main.js 缺少 draw"}, nil
	}
	artifact, err := p.produce(t.Context(), ask, func(string, MotionProgress, []MotionSnapshot) {}, run)
	if err == nil || !strings.Contains(err.Error(), "缺少 draw") || checks != 4 || calls != checks || artifact.Files["main.js"] != "const a=1111\n" {
		t.Fatalf("calls=%d checks=%d files=%v err=%v", calls, checks, artifact.Files, err)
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

func TestMotionResumeChecksBeforeModelAndRender(t *testing.T) {
	t.Chdir("../..")
	p := MotionProduction{Brief: MotionBrief{Audio: new(bool)}, Resume: true, Files: map[string]string{"main.js": "const x=;\nfunction draw(t){}\n"}}
	checks, calls, renders := 0, 0, 0
	ask := func(ctx context.Context, m []map[string]any, phase string) (string, error) {
		calls++
		if calls == 1 && checks == 1 && phase == "repairing" && strings.Contains(m[1]["content"].(string), "main.js:1") {
			return "```patch:main.js\nconst x=;\n=======\nconst x=0;\n```", nil
		}
		if calls == 2 && checks == 2 && phase == "reviewing" {
			return "PASS 画面正确", nil
		}
		t.Fatalf("unexpected model call %d (%s) after %d checks", calls, phase, checks)
		return "", nil
	}
	run := func(ctx context.Context, p MotionProduction, render bool, progress func(MotionProgress)) (motionInspection, error) {
		if render {
			renders++
			return motionInspection{}, nil
		}
		checks++
		if checks == 1 {
			return motionInspection{Feedback: "main.js:1"}, nil
		}
		if !strings.Contains(p.Files["main.js"], "const x=0;") {
			t.Fatal("missing patch")
		}
		return motionInspection{Frames: []MotionSnapshot{{Image: "sample"}}}, nil
	}
	_, err := p.produce(t.Context(), ask, func(string, MotionProgress, []MotionSnapshot) {}, run)
	if err != nil || renders != 1 || checks != 2 || calls != 2 {
		t.Fatal(err, renders, checks, calls)
	}
}
