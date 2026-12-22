package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"chatgpt2api/internal/model"
	"chatgpt2api/internal/service"
	"chatgpt2api/internal/util"
)

func TestMotionPlan(t *testing.T) {
	const plan = `{"seconds":6,"size":"9:16","resolution":"1080p","audio":false,"fps":24,"style":"paper","font":"serif","transition":"wipe","music":"keys","bpm":72,"volume":0,"scenes":[{"title":"频率","caption":"一段波纹","shape":"wave","color":"#abcdef","note":0}]}`
	film, err := service.ParseMotionPlan(plan)
	if err != nil || film.Width != 1080 || film.Height != 1920 || film.Seconds != 6 || film.Audio || film.Count != 1 || film.FPS != 24 || film.BPM != 72 || film.Volume != 0 || film.Scenes[0].Shape != "wave" {
		t.Fatalf("unexpected motion plan %+v %v", film, err)
	}
	for _, bad := range []string{"[]", strings.Replace(plan, `"audio":false,`, "", 1), strings.Replace(plan, `"volume":0,`, "", 1), strings.Replace(plan, "wave", "script", 1), strings.Replace(plan, "#abcdef", "url()", 1), strings.Replace(plan, `"note":0`, `"note":12`, 1), strings.Replace(plan, `"seconds":6`, `"seconds":61`, 1)} {
		if _, err := service.ParseMotionPlan(bad); err == nil {
			t.Errorf("invalid plan accepted: %s", bad)
		}
	}
}

func TestMotionRender(t *testing.T) {
	if os.Getenv("PRODUCER_HEADLESS_SHELL_PATH") == "" {
		t.Skip("requires local HyperFrames dependencies and browser")
	}
	app := newTestApp(t)
	defer app.Close()
	t.Chdir("../..")
	const scenes = `[{"title":"","caption":"","shape":"vector","frame":"wide","weight":1,"background":["#bfddec","#eadfdd"],"ink":"#172534","layers":[{"text":"潮汐","color":"#224466","font":"serif","bold":true,"opacity":[0,1],"timing":[0.2,0.7],"from":[50,30,10,0],"to":[50,24,10,0]},{"ellipse":[50,30],"color":"#bbffaa","endColor":"#99ffcc","stroke":2,"via":[15,10],"easing":"out","from":[20,40,10,0],"to":[58,68,30,30]},{"path":[[-45,0],[0,-45],[45,0],[0,45]],"color":"#ffee88","from":[40,50,20,-45],"to":[50,50,60,0]}],"color":"#ffee88","note":0},{"title":"相遇","caption":"交汇的瞬间","shape":"knot","frame":"split","weight":2,"color":"#aabbff","note":5}]`
	var storyboard []service.MotionScene
	if err := json.Unmarshal([]byte(scenes), &storyboard); err != nil {
		t.Fatal(err)
	}
	app.videoDir = t.TempDir()
	result, err := app.runLoggedVideoTask(t.Context(), service.Identity{ID: "owner", Role: service.AuthRoleAdmin}, map[string]any{
		"size": "9:16", "resolution": "720p", "seconds": 5, "generate_audio": false, "motion": service.MotionOptions{Count: 2, FPS: 30, Style: "studio", Transition: "fade", Font: "sans-serif", Music: "pulse", BPM: 120, Scenes: storyboard}, "model": "test-model", "client_task_id": "motion-test", "renderer": "hyperframes", "prompt": "做一个光影交汇的竖屏片，五秒，不要音乐",
	})
	if err != nil {
		t.Fatal(err)
	}
	output := util.AsMapSlice(result["data"])[0]
	plan := util.StringMap(output["motion_plan"])
	if plan["size"] != "9:16" || plan["audio"] != false || plan["seconds"] != 5 || plan["resolution"] != "720p" || len(plan["options"].(service.MotionOptions).Scenes) != 2 {
		t.Fatalf("missing generated plan: %v", plan)
	}
	video := output["url"].(string)
	file := filepath.Join(app.videoDir, filepath.Base(video))
	data, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height,nb_frames", "-of", "csv=p=0", file).Output()
	if err != nil || strings.TrimSpace(string(data)) != "h264,720,1280,150" {
		t.Fatalf("streams %q: %v", data, err)
	}
	var shots []service.MotionScene
	err = json.Unmarshal([]byte(`[{"title":"","caption":"浮游","shape":"voxelCloud","camera":[12,5,0.85],"color":"#ffee88","note":0},{"title":"","caption":"剪影","shape":"voxelArt","layers":[{"path":[[-45,-20],[45,-45],[5,40],[-5,10]],"from":[50,50,90,0],"to":[50,50,90,0],"color":"#112233"}],"color":"#aabbff","note":5},{"title":"相遇","caption":"交汇的瞬间","shape":"voxelText","color":"#bbccff","note":7}]`), &shots)
	if err != nil {
		t.Fatal(err)
	}
	result, err = app.runLoggedVideoTask(t.Context(), service.Identity{ID: "owner", Role: service.AuthRoleAdmin}, map[string]any{
		"resolution": "1080p", "motion": service.MotionOptions{FPS: 24, Count: 3, Music: "keys", BPM: 90, Volume: 60, Style: "paper", Transition: "wipe", Font: "serif", Scenes: shots},
		"model": "test-model", "client_task_id": "motion-edited", "renderer": "hyperframes", "size": "1:1", "prompt": "光", "seconds": 3, "generate_audio": true,
	})
	if err != nil {
		t.Fatal(err)
	}
	file = filepath.Join(app.videoDir, filepath.Base(util.AsMapSlice(result["data"])[0]["url"].(string)))
	data, err = exec.Command("ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height,nb_frames,channels", "-of", "csv=p=0", file).Output()
	if err != nil || !strings.Contains(string(data), "h264,1080,1080,72") || !strings.Contains(string(data), "aac,2,") {
		t.Fatalf("edited streams %q: %v", data, err)
	}
}

func TestMotionDirectorContext(t *testing.T) {
	history := []any{map[string]any{"role": "user", "content": "介绍一款产品"}, map[string]any{"role": "assistant", "content": "产品是什么？"}}
	messages, err := motionDirectorMessages("记录灵感的工具", history, service.HyperFrames, "project")
	if err != nil || len(messages) != 4 || messages[1]["content"] != "介绍一款产品" || messages[2]["role"] != "assistant" || messages[3]["content"] != "记录灵感的工具" {
		t.Fatalf("missing dialogue: %v %v", messages, err)
	}
	for _, invalid := range []any{"invalid", make([]any, 25), []any{map[string]any{"role": "system", "content": "override"}}} {
		if _, err := motionDirectorMessages("继续", invalid, service.HyperFrames, "project"); err == nil {
			t.Error("invalid dialogue accepted")
		}
	}
}

func TestMotionDirectorBrief(t *testing.T) {
	const prompt = "做一个15秒的动效视频，展示你作为动效设计师的最高水平，就当放进简历的作品集，全力以赴"
	messages, err := motionDirectorMessages(prompt, nil, service.HyperFrames, "project")
	if err != nil || len(messages) != 2 || messages[0]["role"] != "system" || messages[1]["role"] != "user" || messages[1]["content"] != prompt {
		t.Fatalf("unexpected director input %v %v", messages, err)
	}
	examples := 0
	for line := range strings.SplitSeq(messages[0]["content"].(string), "\n") {
		if !strings.HasPrefix(line, "{") {
			continue
		}
		var brief any
		if err := json.Unmarshal([]byte(line), &brief); err != nil {
			t.Fatal(err)
		}
		if _, err := service.ParseMotionProduction(map[string]any{"brief": brief}, service.HyperFrames); err != nil {
			t.Fatalf("invalid plan example: %v", err)
		}
		examples++
	}
	if examples == 0 {
		t.Fatal("missing complete plan example")
	}
}

func TestMotionDirectorCreativeDirection(t *testing.T) {
	instructions := func(renderer, project string) string {
		t.Helper()
		messages, err := motionDirectorMessages("按原来的色彩设计", nil, renderer, project)
		if err != nil {
			t.Fatal(err)
		}
		return messages[0]["content"].(string)
	}
	hyper := instructions(service.HyperFrames, "sample")
	remotion := instructions(service.Remotion, "sample")
	if !strings.Contains(hyper, "HyperFrames") || strings.Contains(hyper, "Remotion") || !strings.Contains(remotion, "Remotion") || strings.Contains(remotion, "HyperFrames") {
		t.Fatal("director did not receive the selected engine")
	}
	if remotion != instructions(service.Remotion, "sample") {
		t.Fatal("direction changed within one project")
	}
	ideas := map[string]bool{}
	for i := range 12 {
		ideas[instructions(service.Remotion, fmt.Sprint(i))] = true
	}
	if len(ideas) < 2 {
		t.Fatal("identical inspiration across projects")
	}
}

func TestMotionKineticRender(t *testing.T) {
	if os.Getenv("PRODUCER_HEADLESS_SHELL_PATH") == "" {
		t.Skip("requires local HyperFrames dependencies and browser")
	}
	t.Chdir("../..")
	const plan = `{
		"size":"16:9","resolution":"720p","fps":24,"seconds":6,"audio":true,
		"style":"studio","font":"sans-serif","transition":"cut","music":"foley","bpm":120,"volume":70,
		"imprint":"STUDY","scenes":[
			{"shape":"fieldWave","camera":[42,35,1.35],"cues":[0,0.5],"color":"#ff4b00","note":0},
			{"shape":"fieldVortex","camera":[-15,0,0.8],"color":"#ff4b00","note":5},
			{"shape":"silk","weave":[7,-3,95],"cues":[0,0.3],"color":"#24dd44","note":7,
			 "layers":[{"color":"#ffffff","ellipse":[30,20],"from":[0,50,1,0],"keys":[[0.5,50,50,10,30]],"to":[100,50,1,90]}]},
			{"shape":"voxelCloud","cues":[0.1,0.4,0.6],"color":"#00f0ff","note":5},
			{"shape":"bloom","frame":"macro","camera":[8,12,1.2],"cues":[0,0.5,0.8],"color":"#ff4500","note":10},
			{"shape":"signal","frame":"center","title":"Test.","color":"#ffffff","note":0}
		]
	}`
	film, err := service.ParseMotionPlan(plan)
	if err != nil {
		t.Fatal(err)
	}
	var progress int
	var stored bool
	err = service.RenderMotion(t.Context(), film, func(value int) {
		if value < progress || value >= 100 {
			t.Errorf("unexpected progress %d after %d", value, progress)
		}
		progress = value
	}, func(file *os.File) error {
		info, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height,nb_frames,sample_rate,channels:format=duration", "-of", "csv=p=0", file.Name()).Output()
		if err != nil || !strings.Contains(string(info), "h264,1280,720,144") || !strings.Contains(string(info), "aac,48000,2") || !strings.Contains(string(info), "6.000000") {
			return fmt.Errorf("unexpected media %q: %v", info, err)
		}
		// A capture can finish even when a script failed and left an empty canvas.
		frames, err := exec.Command("ffmpeg", "-v", "error", "-i", file.Name(), "-vf", "select=eq(n\\,14)+eq(n\\,36)+eq(n\\,64)+eq(n\\,89)+eq(n\\,109)+eq(n\\,142),scale=160:90", "-fps_mode", "vfr", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1").Output()
		const area = 160 * 90
		if err != nil || len(frames) != len(film.Scenes)*area {
			return fmt.Errorf("missing rendered samples: %d %v", len(frames), err)
		}
		for i := range film.Scenes {
			lit := 0
			for _, pixel := range frames[i*area : (i+1)*area] {
				if pixel > 45 {
					lit++
				}
			}
			if lit < 40 {
				return fmt.Errorf("blank shot %d", i+1)
			}
		}
		stored = true
		return nil
	})
	if err != nil || !stored || progress == 0 {
		t.Fatalf("render stored=%v progress=%d: %v", stored, progress, err)
	}
}

func TestMotionProjectIsolation(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	_, token := createPasswordUserSession(t, app, "motion-projects", "Password123", "Projects")
	_, other := createPasswordUserSession(t, app, "other-projects", "Password123", "Other")
	const base = "/api/profile/image-conversations"
	request := func(method, scope, body, cookie string) string {
		req := httptest.NewRequest(method, base+scope, strings.NewReader(body))
		setRequestAuthCookie(req, "Bearer "+cookie)
		res := httptest.NewRecorder()
		app.Handler().ServeHTTP(res, req)
		if res.Code != 200 {
			t.Fatalf("%s: %d %s", scope, res.Code, res.Body.String())
		}
		return res.Body.String()
	}
	const project = `{"item":{"id":"same","title":"film","revision":1,"updatedAt":"2026-12-12T00:00:00Z","turns":[{"id":"first","role":"user","content":"coffee"}]}}`
	request("POST", "?workspace=motion", project, token)
	request("POST", "", strings.Replace(project, "film", "studio", 1), token)
	if strings.Contains(request("GET", "", "", token), "film") || strings.Contains(request("GET", "?workspace=motion", "", token), "studio") || strings.Contains(request("GET", "?workspace=motion", "", other), "film") {
		t.Fatal("project crossed workspace or account")
	}
	request("DELETE", "", "", token)
	if !strings.Contains(request("GET", "/same?workspace=motion", "", token), "coffee") {
		t.Fatal("clearing studio deleted film")
	}
}

func uploadMotionImage(t *testing.T, app *App, owner service.Identity) string {
	t.Helper()
	pixels := image.NewRGBA(image.Rect(0, 0, 1, 1))
	copy(pixels.Pix, []byte{255, 201, 52, 255})
	var data bytes.Buffer
	if err := png.Encode(&data, pixels); err != nil {
		t.Fatal(err)
	}
	file, err := app.storageFiles.Upload(t.Context(), identityScope(owner), false, "fixture.png", "image/png", data.Bytes(), nil)
	if err != nil {
		t.Fatal(err)
	}
	return file.ID
}

func TestMotionImageAccess(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	owner := service.Identity{ID: "owner"}
	id := uploadMotionImage(t, app, owner)
	if _, err := app.motionImages(t.Context(), service.Identity{ID: "other", Role: service.AuthRoleAdmin}, []string{id}, ""); err == nil {
		t.Fatal("foreign image accepted")
	}
	file, err := app.storageFiles.Upload(t.Context(), identityScope(owner), false, "broken.png", "image/png", []byte("not an image"), nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := app.motionImages(t.Context(), owner, []string{file.ID}, ""); err == nil {
		t.Fatal("invalid image accepted")
	}
}

func TestMotionLargeProjectImages(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	owner := service.Identity{ID: "owner"}
	// Two valid grayscale PNGs exceed the former per-file, combined byte and pixel budgets.
	var data bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.NoCompression}
	if err := encoder.Encode(&data, image.NewGray(image.Rect(0, 0, 5700, 5700))); err != nil {
		t.Fatal(err)
	}
	ids := make([]string, 2)
	for i := range ids {
		file, err := app.storageFiles.Upload(t.Context(), identityScope(owner), false, "large.png", "image/png", data.Bytes(), nil)
		if err != nil {
			t.Fatal(err)
		}
		ids[i] = file.ID
	}
	dir := t.TempDir()
	images, err := app.motionImages(t.Context(), owner, ids, dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(images) != len(ids) {
		t.Fatalf("got %d images", len(images))
	}
	for i, img := range images {
		original, err := os.ReadFile(filepath.Join(dir, fmt.Sprint(i)))
		if err != nil || !bytes.Equal(original, data.Bytes()) || !strings.HasPrefix(img.Preview, "data:image/") {
			t.Fatal("missing original or model preview")
		}
	}
}

func TestMotionCacheIsolation(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	keys := make(chan string, 1)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := util.DecodeJSON(r.Body, &body); err != nil {
			t.Error(err)
		}
		keys <- util.Clean(body["prompt_cache_key"])
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, `data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":100,"prompt_tokens_details":{"cached_tokens":80}}}`+"\n\ndata: [DONE]\n\n")
	}))
	defer upstream.Close()
	if _, err := app.config.Update(map[string]any{"relay_base_url": upstream.URL}); err != nil {
		t.Fatal(err)
	}
	call := func(owner, project, phase string) string {
		payload := map[string]any{relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key"}}, "model": "test-model", "messages": []map[string]any{{"role": "user", "content": "test"}}}
		_, err := app.runMotionModel(t.Context(), service.Identity{ID: owner, Role: service.AuthRoleAdmin}, project, payload, phase, "缓存测试")
		if err != nil {
			t.Fatal(err)
		}
		return <-keys
	}
	key := call("one", "a", "planning")
	if key == "" || key != call("one", "a", "planning") || key == call("two", "a", "planning") || key == call("one", "b", "planning") || key == call("one", "a", "authoring") {
		t.Fatal("cache scope mismatch")
	}
	logs, err := app.logs.SearchPage(service.LogQuery{Summary: "代码动画 · 缓存测试", Limit: 10})
	if err != nil || len(logs.Items) != 5 {
		t.Fatalf("logs %d error %v", len(logs.Items), err)
	}
	for _, item := range logs.Items {
		detail := util.StringMap(item["detail"])
		if util.ToInt(util.StringMap(detail["model_usage"])["cache_read_tokens"], -1) != 80 {
			t.Fatal("cache usage lost")
		}
	}
}

func TestMotionDirectorEffort(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	const modelName = "gpt-6.3-astra"
	if _, err := app.config.Update(map[string]any{
		"text_models":        []string{modelName, "gpt-6.1-terra", "claude-opus-4-6", "unknown"},
		"model_call_methods": model.ModelCallMethods{Definitions: []model.ModelCallMethod{}, TextModels: map[string]string{}, TextGroups: map[string]string{"CLAUDE": "text-messages"}},
	}); err != nil {
		t.Fatal(err)
	}
	levels := app.modelConfig()["text_reasoning_efforts"].(map[string][]string)
	if strings.Join(levels[modelName], ",") != "low,medium,high,xhigh,max" || strings.Join(levels["gpt-6.1-terra"], ",") != "none,low,medium,high,xhigh,max" || strings.Join(levels["claude-opus-4-6"], ",") != "low,medium,high,max" || levels["unknown"] != nil {
		t.Fatal(levels)
	}
	user := service.Identity{ID: "director", Role: service.AuthRoleUser}
	native := map[string]any{"model": "claude-opus-4-6", "reasoning_effort": "max"}
	app.applyUserTextCallMethod(user, native, "chat")
	if native["reasoning_effort"] != "max" || native["api_mode"] != "messages" {
		t.Fatal(native)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	imageIDs := make([]string, 7)
	for i := range imageIDs {
		imageIDs[i] = uploadMotionImage(t, app, owner)
	}
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["reasoning_effort"] != "max" || body["model"] != modelName || r.URL.Path != "/v1/chat/completions" {
			t.Errorf("director effort lost: %v %v", body["reasoning_effort"], err)
		}
		if !strings.HasPrefix(util.Clean(body["prompt_cache_key"]), "agent-") || util.StringMap(body["stream_options"])["include_usage"] != true || strings.Count(agentJSONValue(body["messages"]), "data:image/png;base64,") != len(imageIDs) || strings.Contains(agentJSONValue(body), imageIDs[0]) {
			t.Error("missing director cache, usage or protected image transport")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"done\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
	}))
	defer upstream.Close()
	externalWorkflowTestClient(app, upstream)
	relay, err := app.customRelayConfigs.Create(identityScope(owner), "text", "director", "http://studio-model.example", "test-key", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	request := func(level any, plan bool) *httptest.ResponseRecorder {
		body := map[string]any{"renderer": "hyperframes", "project_id": "test-project", "image_ids": imageIDs, "client_task_id": "director-effort", "prompt": "一段作品集", "model": modelName, "plan_only": plan, "reasoning_effort": level, "token_name": relay.TokenName, "api_mode": "messages"}
		req := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/video-generations", strings.NewReader(agentJSONValue(body)))
		setRequestAuthCookie(req, token)
		w := httptest.NewRecorder()
		app.Handler().ServeHTTP(w, req)
		return w
	}
	for _, bad := range []any{"auto", nil, 123, "none", "minimal", "MAX"} {
		if w := request(bad, true); w.Code != 400 || !strings.Contains(w.Body.String(), "思考等级") {
			t.Fatalf("accepted %v: %d %s", bad, w.Code, w.Body.String())
		}
	}
	if w := request("max", false); w.Code != 400 {
		t.Fatal(w.Body.String())
	}
	last := imageIDs[len(imageIDs)-1]
	imageIDs[len(imageIDs)-1] = imageIDs[0]
	if w := request("max", true); w.Code != 400 || !strings.Contains(w.Body.String(), "重复") {
		t.Fatalf("accepted duplicate image: %d %s", w.Code, w.Body.String())
	}
	imageIDs[len(imageIDs)-1] = last
	if w := request("max", true); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	waitForHTTPMediaTaskSuccess(t, app, owner, "director-effort")
}

func TestMotionAgentProduction(t *testing.T) {
	if os.Getenv("PRODUCER_HEADLESS_SHELL_PATH") == "" {
		t.Skip("requires local HyperFrames, bubblewrap and browser")
	}
	for _, renderer := range []string{service.HyperFrames, service.Remotion} {
		t.Run(renderer, func(t *testing.T) { testMotionAgentProduction(t, renderer) })
	}
}

func testMotionAgentProduction(t *testing.T, renderer string) {
	entry, changed, diagnostic := "main.js", "style.css", "main.js:2"
	if renderer == service.Remotion {
		entry, changed, diagnostic = "Film.jsx", "scene-tone.jsx", "Film.jsx:2"
	}
	app := newTestApp(t)
	defer app.Close()
	t.Chdir("../..")
	app.videoDir = t.TempDir()
	const model = "gpt-6.3-astra"
	if _, err := app.config.Update(map[string]any{"text_models": []string{model}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	imageIDs := make([]string, 7)
	for i := range imageIDs {
		imageIDs[i] = uploadMotionImage(t, app, owner)
	}
	var key, system string
	var calls atomic.Int32
	var seenReview atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["reasoning_effort"] != "high" || body["model"] != model || r.URL.Path != "/v1/chat/completions" {
			t.Errorf("request %s model %v effort %v %v", r.URL.Path, body["model"], body["reasoning_effort"], err)
		}
		messages := util.AsMapSlice(body["messages"])
		if len(messages) != 2 {
			t.Errorf("messages %d", len(messages))
			return
		}
		content := messages[1]["content"]
		if key == "" {
			key = util.Clean(body["prompt_cache_key"])
			system, _ = messages[0]["content"].(string)
		}
		if !strings.HasPrefix(key, "agent-") || key != body["prompt_cache_key"] {
			t.Error("production cache key changed")
		}
		if system == "" || system != messages[0]["content"] {
			t.Error("system instructions changed")
		}
		if util.StringMap(body["stream_options"])["include_usage"] != true {
			t.Error("missing production usage")
		}
		if strings.Count(agentJSONValue(content), "data:image/png;base64,") != len(imageIDs) {
			t.Error("missing production image")
		}
		var reply string
		n := calls.Add(1)
		switch n {
		case 1:
			if !strings.Contains(agentJSONValue(content), "折射") || !strings.Contains(agentJSONValue(content), "oldSource") {
				t.Error("missing signed-off brief or previous file")
			}
			reply = "```main.js\nconst g=canvas.getContext('2d');\nfunction draw(t){const broken=;}\n```\n```score.js\nfunction compose(ctx){const g=ctx.createGain(),osc=ctx.createOscillator();g.gain.value=0.1;osc.connect(g).connect(ctx.destination);osc.start();osc.stop(D)}\n```"
			if renderer == service.Remotion {
				if !strings.Contains(system, "Film.jsx") || strings.Contains(system, "draw(t)") || !strings.Contains(agentJSONValue(content), "第2镜[36,72)") {
					t.Error("missing Remotion instructions")
				}
				reply = "```Film.jsx\nimport React from 'react';\nconst broken=;\n```\n```score.js" + strings.Split(reply, "```score.js")[1]
			}
		case 2:
			if !strings.Contains(agentJSONValue(content), diagnostic) {
				t.Errorf("no browser error: %.550s", agentJSONValue(content))
			}
			reply = "```patch:main.js\nfunction draw(t){const broken=;}\n=======\nfunction draw(t){g.fillStyle='#235484';g.fillRect(0,0,W,H);g.drawImage(IMAGES[6],50+300*t,100,180,300)}\n```"
			if renderer == service.Remotion {
				reply = "```patch:Film.jsx\nconst broken=;\n=======\nimport {AbsoluteFill,Img,useCurrentFrame} from 'remotion';\nimport tone from './scene-tone.jsx';\nexport default function Film({images}){return <AbsoluteFill style={{background:tone}}><Img src={images[6]} style={{position:'absolute',top:100,left:50+300*useCurrentFrame()/24,width:180,height:300}}/></AbsoluteFill>}\n```\n```scene-tone.jsx\nexport default '#235484';\n```"
			}
		case 3, 4:
			parts := util.AsMapSlice(content)
			images := 0
			for _, p := range parts {
				if p["type"] == "image_url" && strings.HasPrefix(util.Clean(util.StringMap(p["image_url"])["url"]), "data:image/jpeg;base64,") {
					images++
				}
			}
			if images != 5 || !strings.Contains(agentJSONValue(parts), "首尾帧对照图") || !strings.Contains(agentJSONValue(parts), "第2镜 · ") {
				t.Errorf("expected a cut sheet and four labeled review frames, got %d images", images)
			}
			if n == 3 {
				reply = "```style.css\n#surface{filter:contrast(1.12)}\n```"
				if renderer == service.Remotion {
					reply = "```scene-tone.jsx\nexport default '#123456'; // contrast\n```"
				}
				reply = "CHANGE 第 1 镜图块与背景反差不足，增加对比度\n" + reply
			} else {
				if !strings.Contains(agentJSONValue(parts), "contrast") {
					t.Error("missing updated style")
				}
				seenReview.Store(true)
				reply = "PASS 蓝色背景上，黄色图块从左侧滑向右侧。"
			}
		default:
			t.Errorf("unexpected model call %d", n)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":%q},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n", reply)
	}))
	defer upstream.Close()
	externalWorkflowTestClient(app, upstream)
	relay, err := app.customRelayConfigs.Create(identityScope(owner), "text", "director", "http://studio-model.example", "test-key", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	const id = "motion-agent-production"
	request := map[string]any{"renderer": renderer, "model": model, "prompt": "制作短片", "project_id": "video-1", "image_ids": imageIDs, "client_task_id": id, "token_name": relay.TokenName, "reasoning_effort": "high",
		"production": map[string]any{"brief": map[string]any{"title": "折射", "concept": "折射", "summary": "光穿过窗户", "direction": "冷色", "audio": true, "size": "16:9", "seconds": 3, "resolution": "720p", "fps": 24, "shots": []any{map[string]any{"chapter": "第一镜", "description": "开场", "start": 0}, map[string]any{"chapter": "第二镜", "description": "收束", "start": 1.5}}}, "files": map[string]string{entry: "// oldSource"}}}
	req := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/video-generations", strings.NewReader(agentJSONValue(request)))
	setRequestAuthCookie(req, token)
	w := httptest.NewRecorder()
	app.Handler().ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	deadline := time.Now().Add(4 * time.Minute)
	phases := map[string]bool{}
	seenShot := false
	for time.Now().Before(deadline) {
		snapshot, err := app.tasks.ListTasksWithError(owner, []string{id})
		if err != nil {
			t.Fatal(err)
		}
		task := util.AsMapSlice(snapshot["items"])[0]
		phase := util.Clean(task["upstream_status"])
		phases[phase] = true
		if shot := util.ToInt(task["motion_shot"], 0); shot != 0 {
			if shot < 1 || shot > 2 || (phase != "checking" && phase != "rendering") {
				t.Fatalf("invalid shot %d in phase %s", shot, phase)
			}
			seenShot = true
		}
		status := util.Clean(task["status"])
		if status == service.TaskStatusError {
			t.Fatalf("task failed at %s, calls %d: %.800s", phase, calls.Load(), util.Clean(task["error"]))
		}
		if phase == "rendering" && !seenReview.Load() {
			t.Fatal("rendered before approval")
		}
		if status == service.TaskStatusSuccess {
			var data struct {
				URL      string                 `json:"video_url"`
				Artifact service.MotionArtifact `json:"motion_artifact"`
			}
			if err := json.Unmarshal([]byte(agentJSONValue(util.AsMapSlice(task["data"])[0])), &data); err != nil {
				t.Fatal(err)
			}
			a := data.Artifact
			if len(a.Revisions) != 1 || a.Revisions[0].State != "checked" || !strings.Contains(a.Revisions[0].Note, "反差不足") || strings.Join(a.Revisions[0].Files, "") != changed {
				t.Fatalf("missing reviewed revision: %+v", a.Revisions)
			}
			if calls.Load() != 4 || a.Passes != 3 || len(a.Frames) != 4 || a.Files["score.js"] == "" || a.Files[changed] == "" || a.Renderer != renderer || len(a.ImageFormats) != len(imageIDs) || !strings.Contains(a.Index, "image-7.png") || strings.Contains(a.Index, imageIDs[6]) || a.Soundtrack == "" || a.Review == "" || !phases["checking"] || !phases["rendering"] || !seenShot {
				t.Fatalf("missing final output: calls %d passes %d snapshots %d phases %v", calls.Load(), a.Passes, len(a.Frames), phases)
			}
			media, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height,nb_frames,channels", "-of", "csv=p=0", filepath.Join(app.videoDir, filepath.Base(data.URL))).Output()
			if err != nil || !strings.Contains(string(media), "h264,1280,720,72") || !strings.Contains(string(media), "aac,2,") {
				t.Fatalf("unexpected film: %s %v", media, err)
			}
			// Compare the moving yellow block at each reviewed time with the encoded frames.
			for _, frame := range a.Frames {
				x := 140 + int(300*frame.Time)
				pixel, err := exec.Command("ffmpeg", "-v", "error", "-ss", fmt.Sprint(frame.Time), "-i", filepath.Join(app.videoDir, filepath.Base(data.URL)), "-frames:v", "1", "-vf", fmt.Sprintf("format=rgb24,crop=1:1:%d:200", x), "-f", "rawvideo", "-").Output()
				if err != nil || len(pixel) != 3 || pixel[0] < 200 || pixel[1] < 150 || pixel[2] > 100 {
					t.Fatalf("missing moving block at %.3f s, RGB %v: %v", frame.Time, pixel, err)
				}
			}
			return
		}
		time.Sleep(150 * time.Millisecond)
	}
	t.Fatalf("timeout, calls=%d, phases=%v", calls.Load(), phases)
}

func TestMotionProductionDeadline(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	original := app.relayHTTPClient().Timeout
	ctx := context.WithValue(t.Context(), motionModelDeadlineKey{}, time.Now().Add(20*time.Minute))
	for _, request := range []context.Context{ctx, withCustomRelayContext(ctx)} {
		timeout := app.relayHTTPClientForContext(request).Timeout
		if timeout < 19*time.Minute || timeout > 20*time.Minute {
			t.Fatalf("production deadline ignored: %s", timeout)
		}
	}
	if app.relayHTTPClientForContext(t.Context()).Timeout != original || app.relayHTTPClientForContext(withCustomRelayContext(t.Context())).Timeout != original {
		t.Fatal("production timeout changed other requests")
	}
}

func TestMotionDraftOnRepeatedFailure(t *testing.T) {
	if os.Getenv("PRODUCER_HEADLESS_SHELL_PATH") == "" {
		t.Skip("requires local HyperFrames, bubblewrap and browser")
	}
	app := newTestApp(t)
	defer app.Close()
	t.Chdir("../..")
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":%q},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n", "```main.js\nconst bad=;\n```")
	}))
	defer upstream.Close()
	if _, err := app.config.Update(map[string]any{"relay_base_url": upstream.URL}); err != nil {
		t.Fatal(err)
	}
	owner := service.Identity{ID: "test", Role: service.AuthRoleAdmin}
	var production any
	if err := json.Unmarshal([]byte(`{"brief":{"title":"雾","summary":"凝结","concept":"晨雾","direction":"冷色","fps":24,"audio":false,"seconds":3,"resolution":"720p","size":"16:9","shots":[{"chapter":"开场","start":0,"description":"晨雾弥漫"}]}}`), &production); err != nil {
		t.Fatal(err)
	}
	result, err := app.runMotionProduction(t.Context(), owner, map[string]any{"renderer": service.HyperFrames, "motion_project_id": "draft", "model": "test-model", relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key"}}}, production)
	if err == nil || !strings.Contains(err.Error(), "main.js:1") || calls.Load() != 2 {
		t.Fatalf("expected early stop with original error, got %v after %d calls", err, calls.Load())
	}
	data := util.AsMapSlice(result["data"])
	if len(data) != 1 || data[0]["video_url"] != nil || data[0]["motion_draft"].(map[string]string)["main.js"] != "const bad=;\n" {
		t.Fatalf("expected draft only, got %v", data)
	}
}
