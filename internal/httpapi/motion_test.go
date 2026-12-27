package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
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

func TestMotionPlanForBrowser(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	t.Chdir("../..")
	const scenes = `[{"title":"","caption":"","shape":"vector","frame":"wide","weight":1,"background":["#bfddec","#eadfdd"],"ink":"#172534","layers":[{"text":"潮汐","color":"#224466","font":"serif","bold":true,"opacity":[0,1],"timing":[0.2,0.7],"from":[50,30,10,0],"to":[50,24,10,0]},{"ellipse":[50,30],"color":"#bbffaa","endColor":"#99ffcc","stroke":2,"via":[15,10],"easing":"out","from":[20,40,10,0],"to":[58,68,30,30]},{"path":[[-45,0],[0,-45],[45,0],[0,45]],"color":"#ffee88","from":[40,50,20,-45],"to":[50,50,60,0]}],"color":"#ffee88","note":0},{"title":"相遇","caption":"交汇的瞬间","shape":"knot","frame":"split","weight":2,"color":"#aabbff","note":5}]`
	var storyboard []service.MotionScene
	if err := json.Unmarshal([]byte(scenes), &storyboard); err != nil {
		t.Fatal(err)
	}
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
	if output["url"] != nil || output["video_url"] != nil {
		t.Fatal("unexpected server video")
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
	if items := util.AsMapSlice(result["data"]); len(items) != 1 || items[0]["motion_plan"] == nil || items[0]["video_url"] != nil {
		t.Fatal("missing validated plan")
	}
	assertNoServerVideo(t, app.videoDir)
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

func TestMotionKineticPlan(t *testing.T) {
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
	if film.Width != 1280 || film.Height != 720 || film.FPS != 24 || !film.Audio || len(film.Scenes) != 6 {
		t.Fatal("kinetic plan changed")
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
	if _, err := app.motionImages(t.Context(), service.Identity{ID: "other", Role: service.AuthRoleAdmin}, []string{id}); err == nil {
		t.Fatal("foreign image accepted")
	}
	file, err := app.storageFiles.Upload(t.Context(), identityScope(owner), false, "broken.png", "image/png", []byte("not an image"), nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := app.motionImages(t.Context(), owner, []string{file.ID}); err == nil {
		t.Fatal("invalid image accepted")
	}
}

func uploadMotionMedia(t *testing.T, app *App, owner service.Identity) []motionMediaRef {
	t.Helper()
	video, err := app.storageFiles.Upload(t.Context(), identityScope(owner), false, "private.mp4", "video/mp4", []byte("\x00\x00\x00\x18ftypisom"), nil)
	if err != nil {
		t.Fatal(err)
	}
	audio, err := app.storageFiles.Upload(t.Context(), identityScope(owner), false, "private.wav", "audio/wav", testWAVReferenceBytes(), nil)
	if err != nil {
		t.Fatal(err)
	}
	hasAudio := true
	return []motionMediaRef{
		{ID: audio.ID, Kind: "audio", DurationMS: 3750, HasAudio: &hasAudio},
		{ID: video.ID, Kind: "video", DurationMS: 2100, Width: 320, Height: 180, HasAudio: &hasAudio, PreviewID: uploadMotionImage(t, app, owner)},
	}
}

func checkMotionMediaMessages(t *testing.T, body map[string]any, media []motionMediaRef) {
	t.Helper()
	raw := agentJSONValue(body)
	for _, hidden := range []string{media[0].ID, media[1].ID, media[1].PreviewID, "private.wav", "private.mp4", "data:video/", "data:audio/"} {
		if strings.Contains(raw, hidden) {
			t.Error("raw media reference reached model")
		}
	}
	if !strings.Contains(raw, "用户素材 视频1 · 2.100 秒 · 320×180 · 含原声") || !strings.Contains(raw, "用户素材 音频1 · 3.750 秒") {
		t.Error("missing motion media metadata")
	}
}

func TestMotionMediaAccess(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	owner := service.Identity{ID: "owner"}
	other := service.Identity{ID: "other", Role: service.AuthRoleAdmin}
	media := uploadMotionMedia(t, app, owner)
	if _, err := app.motionMedia(t.Context(), other, media); err == nil {
		t.Fatal("foreign media accepted")
	}
	if _, err := parseMotionMedia(media, []string{media[1].PreviewID}); err == nil {
		t.Fatal("preview counted as static image")
	}
	if _, err := parseMotionMedia([]motionMediaRef{media[0], media[0]}, nil); err == nil {
		t.Fatal("duplicate audio accepted")
	}
	for _, field := range []string{"durationMs", "width", "id", "previewId", "hasAudio", "kind"} {
		var raw map[string]any
		if err := json.Unmarshal([]byte(agentJSONValue(media[1])), &raw); err != nil {
			t.Fatal(err)
		}
		delete(raw, field)
		if _, err := parseMotionMedia([]any{raw}, nil); err == nil {
			t.Errorf("accepted missing %s", field)
		}
	}
	wrong := media[1]
	wrong.PreviewID = uploadMotionImage(t, app, other)
	if _, err := app.motionMedia(t.Context(), owner, []motionMediaRef{wrong}); err == nil {
		t.Fatal("foreign preview accepted")
	}
	bad, err := app.storageFiles.Upload(t.Context(), identityScope(owner), false, "bad.mp4", "video/mp4", testWAVReferenceBytes(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{media[0].ID, bad.ID} {
		wrong = media[1]
		wrong.ID = id
		if _, err := app.motionMedia(t.Context(), owner, []motionMediaRef{wrong}); err == nil {
			t.Fatal("wrong video format accepted")
		}
	}
}

func TestMotionTaggedMP3(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	owner := service.Identity{ID: "owner"}
	// The ID3 tag can contain artwork larger than the initial header read.
	tag := append([]byte("ID3\x04\x00\x00\x00\x04\x00\x00"), make([]byte, 65536)...)
	data := append(tag, 0xff, 0xfb, 0x90, 0x64)
	audio, err := app.storageFiles.Upload(t.Context(), owner.ID, false, "cover.mp3", "audio/mpeg", data, nil)
	if err != nil {
		t.Fatal(err)
	}
	hasAudio := true
	refs := []motionMediaRef{{ID: audio.ID, Kind: "audio", DurationMS: 3200, HasAudio: &hasAudio}}
	if _, err := app.motionMedia(t.Context(), owner, refs); err != nil {
		t.Fatal(err)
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
	images, err := app.motionImages(t.Context(), owner, ids)
	if err != nil {
		t.Fatal(err)
	}
	if len(images) != len(ids) {
		t.Fatalf("got %d images", len(images))
	}
	for _, img := range images {
		if img.Format != "png" || !strings.HasPrefix(img.Preview, "data:image/") {
			t.Fatal("missing model preview")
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
	setTestRelayURL(t, app, upstream.URL)
	call := func(owner, project, phase string) string {
		payload := map[string]any{relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key"}}, "model": "test-model", "messages": []map[string]any{{"role": "user", "content": "test"}}}
		_, err := app.runMotionModel(t.Context(), service.Identity{ID: owner, Role: service.AuthRoleAdmin}, &motionModelTask{project: project, id: "task-" + project}, payload, phase, "缓存测试")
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
		args := util.StringMap(detail["request_args"])
		project := util.Clean(args["motion_project_id"])
		usage := util.StringMap(detail["motion_task_usage"])
		if project == "" || args["agent_run_id"] != "task-"+project || util.StringMap(args["agent_model_attempt"])["requestId"] == nil || detail["agent_upstream_ms"] == nil || args["messages"] != nil || usage["known_cost"] != nil || util.ToInt(usage["unreported_requests"], 0) != 1 {
			t.Fatalf("missing motion attribution or invented cost: %v %v", args, usage)
		}
		if util.ToInt(util.StringMap(detail["model_usage"])["cache_read_tokens"], -1) != 80 {
			t.Fatal("cache usage lost")
		}
	}
}

func TestMotionUsageCountsExplicitZeroAndUnreportedCallsSeparately(t *testing.T) {
	var task motionModelTask
	cost, zero := 0.012, 0.0
	task.record(&cost)
	task.record(nil)
	totals := task.record(&zero)
	if totals["requests"] != 3 || totals["unreported_requests"] != 1 || totals["known_cost"] != cost {
		t.Fatal(totals)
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
	if strings.Join(levels[modelName], ",") != "low,medium,high,xhigh" || strings.Join(levels["gpt-6.1-terra"], ",") != "none,low,medium,high,xhigh,max" || strings.Join(levels["claude-opus-4-6"], ",") != "low,medium,high,max" || levels["unknown"] != nil {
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
	media := uploadMotionMedia(t, app, owner)
	imageIDs := make([]string, 7)
	for i := range imageIDs {
		imageIDs[i] = uploadMotionImage(t, app, owner)
	}
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["reasoning_effort"] != "xhigh" || body["model"] != modelName || r.URL.Path != "/v1/chat/completions" {
			t.Errorf("director effort lost: %v %v", body["reasoning_effort"], err)
		}
		checkMotionMediaMessages(t, body, media)
		if !strings.HasPrefix(util.Clean(body["prompt_cache_key"]), "agent-") || util.StringMap(body["stream_options"])["include_usage"] != true || strings.Count(agentJSONValue(body["messages"]), "data:image/png;base64,") != len(imageIDs)+1 || strings.Contains(agentJSONValue(body), imageIDs[0]) {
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
		body := map[string]any{"renderer": "hyperframes", "project_id": "test-project", "image_ids": imageIDs, "motion_media": media, "client_task_id": "director-effort", "prompt": "一段作品集", "model": modelName, "plan_only": plan, "reasoning_effort": level, "token_name": relay.TokenName, "api_mode": "messages"}
		req := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/video-generations", strings.NewReader(agentJSONValue(body)))
		setRequestAuthCookie(req, token)
		w := httptest.NewRecorder()
		app.Handler().ServeHTTP(w, req)
		return w
	}
	for _, bad := range []any{nil, 123, "none", "minimal", "MAX", "max", "auto"} {
		if w := request(bad, true); w.Code != 400 || !strings.Contains(w.Body.String(), "思考等级") {
			t.Fatalf("accepted %v: %d %s", bad, w.Code, w.Body.String())
		}
	}
	if w := request("xhigh", false); w.Code != 400 {
		t.Fatal(w.Body.String())
	}
	last := imageIDs[len(imageIDs)-1]
	imageIDs[len(imageIDs)-1] = imageIDs[0]
	if w := request("low", true); w.Code != 400 || !strings.Contains(w.Body.String(), "重复") {
		t.Fatalf("accepted duplicate image: %d %s", w.Code, w.Body.String())
	}
	imageIDs[len(imageIDs)-1] = last
	if w := request("xhigh", true); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	waitForHTTPMediaTaskSuccess(t, app, owner, "director-effort")
}

func TestMotionAgentProduction(t *testing.T) {
	for _, renderer := range []string{service.HyperFrames, service.Remotion} {
		t.Run(renderer, func(t *testing.T) { testMotionAgentProduction(t, renderer) })
	}
}

func testMotionAgentProduction(t *testing.T, renderer string) {
	entry, changed, diagnostic := "main.js", "scene-tone.js", "main.js:2"
	if renderer == service.Remotion {
		entry, changed, diagnostic = "Film.jsx", "scene-tone.jsx", "Film.jsx:2"
	}
	app := newTestApp(t)
	defer app.Close()
	t.Chdir("../..")
	const model = "gpt-6.3-astra"
	if _, err := app.config.Update(map[string]any{"text_models": []string{model}}); err != nil {
		t.Fatal(err)
	}
	token := adminSessionToken(t, app)
	owner := *app.auth.Authenticate(token)
	media := uploadMotionMedia(t, app, owner)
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
		checkMotionMediaMessages(t, body, media)
		if !strings.Contains(system, "videoFrame(") || !strings.Contains(system, "mixAudio(") {
			t.Error("missing browser media API")
		}
		if strings.Count(agentJSONValue(content), "data:image/png;base64,") != len(imageIDs)+1 {
			t.Error("missing production image")
		}
		var reply string
		n := calls.Add(1)
		switch n {
		case 1:
			if !strings.Contains(agentJSONValue(content), "折射") || !strings.Contains(agentJSONValue(content), "oldSource") {
				t.Error("missing signed-off brief or previous file")
			}
			reply = "```main.js\nconst g=canvas.getContext('2d');\nfunction draw(t){const broken=;}\n```\n```score.js\nfunction compose(left,right,rate){for(let i=0;i<left.length;i++)left[i]=right[i]=0.12*Math.sin(880*Math.PI*i/rate)}\n```"
			if renderer == service.Remotion {
				if !strings.Contains(system, "Film.jsx") || strings.Contains(system, "draw(t)") || !strings.Contains(agentJSONValue(content), "第2镜[36,72)") {
					t.Error("missing Remotion instructions")
				}
				reply = "```Film.jsx\nconst ctx=canvas.getContext('2d');\nconst broken=;\n```\n```score.js" + strings.Split(reply, "```score.js")[1]
			}
		case 2:
			if !strings.Contains(agentJSONValue(content), diagnostic) {
				t.Errorf("no browser error: %.550s", agentJSONValue(content))
			}
			reply = "```patch:main.js\nfunction draw(t){const broken=;}\n=======\nfunction draw(t){g.fillStyle='#235484';g.fillRect(0,0,W,H);g.drawImage(IMAGES[6],50+300*t,100,180,300)}\n```"
			if renderer == service.Remotion {
				reply = "```patch:Film.jsx\nconst broken=;\n=======\nfunction drawFrame(frame){ctx.fillStyle=tone;ctx.fillRect(0,0,W,H);ctx.drawImage(IMAGES[6],50+300*frame/FPS,100,180,300)}\n```\n```scene-tone.jsx\nconst tone='#235484';\n```"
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
				reply = "```scene-tone.js\nconst effect='contrast(1.12)';\n```"
				if renderer == service.Remotion {
					reply = "```scene-tone.jsx\nconst tone='#123456'; // contrast\n```"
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
	request := map[string]any{"renderer": renderer, "model": model, "prompt": "制作短片", "project_id": "video-1", "image_ids": imageIDs, "motion_media": media, "client_task_id": id, "token_name": relay.TokenName, "reasoning_effort": "high",
		"production": map[string]any{"brief": map[string]any{"title": "折射", "concept": "折射", "summary": "光穿过窗户", "direction": "冷色", "audio": true, "size": "16:9", "seconds": 3, "resolution": "720p", "fps": 24, "shots": []any{map[string]any{"chapter": "第一镜", "description": "开场", "start": 0}, map[string]any{"chapter": "第二镜", "description": "收束", "start": 1.5}}}, "files": map[string]string{entry: "// oldSource"}}}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewGray(image.Rect(0, 0, 32, 32)), nil); err != nil {
		t.Fatal(err)
	}
	jpg := "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
	production := request["production"].(map[string]any)
	for round := range 4 {
		taskID := fmt.Sprintf("%s-%d", id, round)
		request["client_task_id"] = taskID
		req := httptest.NewRequest(http.MethodPost, "/api/creation-tasks/video-generations", strings.NewReader(agentJSONValue(request)))
		setRequestAuthCookie(req, token)
		w := httptest.NewRecorder()
		app.Handler().ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		deadline := time.Now().Add(30 * time.Second)
		var a service.MotionArtifact
		for {
			snapshot, err := app.tasks.ListTasksWithError(owner, []string{taskID})
			if err != nil {
				t.Fatal(err)
			}
			task := util.AsMapSlice(snapshot["items"])[0]
			if task["status"] == service.TaskStatusSuccess {
				data := util.AsMapSlice(task["data"])[0]
				if data["video_url"] != nil || data["url"] != nil {
					t.Fatal("unexpected server render")
				}
				if err := json.Unmarshal([]byte(agentJSONValue(data["motion_artifact"])), &a); err != nil {
					t.Fatal(err)
				}
				break
			}
			if task["status"] == service.TaskStatusError || time.Now().After(deadline) {
				t.Fatal(task["status"], task["error"])
			}
			time.Sleep(25 * time.Millisecond)
		}
		if calls.Load() != int32(round+1) || a.Renderer != renderer || len(a.ImageFormats) != len(imageIDs) || a.Files[entry] == "" || a.Files["score.js"] == "" {
			t.Fatal("missing source", round, calls.Load())
		}
		if round == 2 && (len(a.Revisions) != 1 || a.Revisions[0].State != "pending" || !strings.Contains(a.Revisions[0].Note, "反差不足") || strings.Join(a.Revisions[0].Files, "") != changed) {
			t.Fatal(a.Revisions)
		}
		if (round == 3) != (a.Review != "") {
			t.Fatal("unexpected review", round, a.Review)
		}
		production["files"] = a.Files
		production["resume"] = true
		if round == 0 {
			production["inspection"] = service.MotionInspection{Feedback: diagnostic}
		} else {
			production["inspection"] = service.MotionInspection{Cuts: jpg, Frames: []service.MotionSnapshot{{Time: 0, Image: jpg}, {Time: 1, Image: jpg}, {Time: 1.5, Image: jpg}, {Time: 2.5, Image: jpg}}}
		}
	}
	logs, err := app.logs.SearchPage(service.LogQuery{Summary: "代码动画 ·", Limit: 50})
	if err != nil {
		t.Fatal(err)
	}
	seenTasks := map[string]int{}
	for _, item := range logs.Items {
		detail := util.StringMap(item["detail"])
		args := util.StringMap(detail["request_args"])
		taskID := util.Clean(args["agent_run_id"])
		if args["motion_project_id"] != "video-1" || !strings.HasPrefix(taskID, id+"-") || util.Clean(args["phase"]) == "" {
			t.Fatalf("missing task binding: %v", args)
		}
		seenTasks[taskID] = max(seenTasks[taskID], util.ToInt(util.StringMap(detail["motion_task_usage"])["requests"], 0))
	}
	if len(seenTasks) != 4 {
		t.Fatalf("expected four separately tracked productions: %v", seenTasks)
	}
	for taskID, n := range seenTasks {
		if n == 0 {
			t.Fatalf("no dispatched calls for %s", taskID)
		}
	}
	if !seenReview.Load() {
		t.Fatal("agent missed review")
	}
	assertNoServerVideo(t, app.videoDir)
}

func assertNoServerVideo(t *testing.T, videoDir string) {
	t.Helper()
	if err := filepath.WalkDir(videoDir, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() {
			return fmt.Errorf("server created a video file: %s", path)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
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
	setTestRelayURL(t, app, upstream.URL)
	owner := service.Identity{ID: "test", Role: service.AuthRoleAdmin}
	var production any
	if err := json.Unmarshal([]byte(`{"brief":{"title":"雾","summary":"凝结","concept":"晨雾","direction":"冷色","fps":24,"audio":false,"seconds":3,"resolution":"720p","size":"16:9","shots":[{"chapter":"开场","start":0,"description":"晨雾弥漫"}]}}`), &production); err != nil {
		t.Fatal(err)
	}
	draft := production.(map[string]any)
	draft["files"] = map[string]string{"main.js": "const bad=;\n"}
	draft["resume"] = true
	draft["inspection"] = service.MotionInspection{Feedback: "main.js:1"}
	result, err := app.runMotionProduction(t.Context(), owner, map[string]any{"renderer": service.HyperFrames, "motion_project_id": "draft", "model": "test-model", relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key"}}}, production)
	if err == nil || !strings.Contains(err.Error(), "main.js:1") || calls.Load() != 1 {
		t.Fatalf("expected early stop with original error, got %v after %d calls", err, calls.Load())
	}
	data := util.AsMapSlice(result["data"])
	if len(data) != 1 || data[0]["video_url"] != nil || data[0]["motion_draft"].(map[string]string)["main.js"] != "const bad=;\n" {
		t.Fatalf("expected draft only, got %v", data)
	}
}

func TestMotionRepairSharesProductionRequestLimit(t *testing.T) {
	t.Setenv("AGENT_MODEL_REQUEST_LIMIT", "1")
	app := newTestApp(t)
	defer app.Close()
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"no project files\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
	}))
	defer upstream.Close()
	setTestRelayURL(t, app, upstream.URL)
	var production any
	if err := json.Unmarshal([]byte(`{"brief":{"title":"雾","summary":"凝结","concept":"晨雾","direction":"冷色","fps":24,"audio":false,"seconds":3,"resolution":"720p","size":"16:9","shots":[{"chapter":"开场","start":0,"description":"晨雾弥漫"}]}}`), &production); err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{"renderer": service.HyperFrames, "motion_project_id": "limit", "model": "test-model", relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-key"}}}
	_, err := app.runMotionProduction(t.Context(), service.Identity{ID: "test", Role: service.AuthRoleAdmin}, payload, production)
	if err == nil || !strings.Contains(err.Error(), "请求上限") || calls.Load() != 1 {
		t.Fatalf("repair escaped budget: %v after %d calls", err, calls.Load())
	}
}

func TestMotionAndAgentShareSingleCreationUnitWithoutCircularWait(t *testing.T) {
	t.Setenv("AGENT_MAX_CONCURRENT", "8")
	t.Setenv("AGENT_MAX_CONCURRENT_PER_USER", "1")
	t.Setenv("AGENT_QUEUE_SIZE", "64")
	var dispatched atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		dispatched.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		if r.URL.Path == "/v1/responses" {
			fmt.Fprint(w, `data: {"type":"response.completed","response":{"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"ok"}]}]}}`+"\n\n")
			return
		}
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
	}))
	defer upstream.Close()
	app := newTestApp(t)
	defer app.Close()
	_, err := app.config.Update(map[string]any{"relay_base_url": upstream.URL, "user_default_concurrent_limit": 1})
	if err != nil {
		t.Fatal(err)
	}
	if app.config.UserDefaultConcurrentLimit() != 1 {
		t.Fatal("missing limit")
	}
	externalWorkflowTestClient(app, upstream)
	id := service.Identity{ID: "motion-owner", Role: service.AuthRoleUser}
	config, err := app.customRelayConfigs.Create(id.ID, "text", "test", "http://mock-model.example", "test-only-key", "openai", "")
	if err != nil {
		t.Fatal(err)
	}
	messages := []map[string]any{{"role": "user", "content": "test"}}
	request := service.AgentModelRequest{Model: "test-model", Messages: messages, Metadata: map[string]any{"api_mode": "chat", "stream": true, "relay_token_name": config.TokenName}}
	ctx, cancel := context.WithTimeout(t.Context(), 6*time.Second)
	defer cancel()
	started, goAhead, done := make(chan struct{}), make(chan struct{}), make(chan error, 1)
	go func() {
		done <- app.agentExecutions.RunHarness(ctx, id, map[string]any{"hostModelTurn": true}, nil, func(ctx context.Context, method string, _ map[string]any) (any, error) {
			if method != "model" {
				return nil, nil
			}
			close(started)
			select {
			case <-goAhead:
			case <-ctx.Done():
				return nil, ctx.Err()
			}
			return app.runAgentModel(ctx, id, request)
		})
	}()
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	_, err = app.tasks.SubmitChatWithMetadata(ctx, id, "plan", "plan", "test-model", messages, map[string]any{"motion_project_id": "project", relayTaskCredentialKey: frozenTaskCredential{relayCredential{APIKey: "test-only-key"}}})
	if err != nil {
		t.Fatal(err)
	}
	for {
		result, err := app.tasks.ListTasksWithError(id, []string{"plan"})
		if err != nil {
			t.Fatal(err)
		}
		items := util.AsMapSlice(result["items"])
		if len(items) > 0 && items[0]["status"] == "running" {
			break
		}
		if ctx.Err() != nil {
			t.Fatal("plan did not enter running")
		}
		time.Sleep(time.Millisecond)
	}
	close(goAhead)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	task, err := service.WaitCanvasAgentTask(ctx, app.tasks, id, "plan", nil, nil)
	if err != nil || task["status"] != "success" || dispatched.Load() != 2 {
		t.Fatalf("motion status=%v dispatches=%d error=%v", task["status"], dispatched.Load(), err)
	}
	logs, err := app.logs.SearchPage(service.LogQuery{Summary: "代码动画 · 导演规划", Limit: 10})
	if err != nil || len(logs.Items) != 1 {
		t.Fatalf("planning logs=%d err=%v", len(logs.Items), err)
	}
	args := util.StringMap(util.StringMap(logs.Items[0]["detail"])["request_args"])
	if args["motion_project_id"] != "project" || args["agent_run_id"] != "plan" || args["phase"] != "planning" {
		t.Fatalf("planning task lost: %v", args)
	}
	release, err := app.tasks.AcquireCreationUnit(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	release()
}
