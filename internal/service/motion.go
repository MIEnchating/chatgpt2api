package service

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

type MotionScene struct {
	Camera     []float64     `json:"camera,omitempty"`
	Cues       []float64     `json:"cues,omitempty"`
	Weave      []int         `json:"weave,omitempty"`
	Background []string      `json:"background,omitempty"`
	Ink        string        `json:"ink,omitempty"`
	Title      string        `json:"title"`
	Caption    string        `json:"caption"`
	Shape      string        `json:"shape"`
	Color      string        `json:"color"`
	Note       *int          `json:"note"`
	Frame      string        `json:"frame,omitempty"`
	Weight     int           `json:"weight,omitempty"`
	Layers     []MotionLayer `json:"layers,omitempty"`
}

type MotionLayer struct {
	Color    string      `json:"color"`
	Path     [][]float64 `json:"path,omitempty"`
	Ellipse  []float64   `json:"ellipse,omitempty"`
	Text     string      `json:"text,omitempty"`
	Font     string      `json:"font,omitempty"`
	Bold     bool        `json:"bold,omitempty"`
	EndColor string      `json:"endColor,omitempty"`
	Stroke   float64     `json:"stroke,omitempty"`
	Timing   []float64   `json:"timing,omitempty"`
	Opacity  []float64   `json:"opacity,omitempty"`
	Via      []float64   `json:"via,omitempty"`
	Keys     [][]float64 `json:"keys,omitempty"`
	Easing   string      `json:"easing,omitempty"`
	From     []float64   `json:"from"`
	To       []float64   `json:"to"`
}

func validMotionPose(p []float64) bool {
	return len(p) == 4 && p[0] >= -100 && p[0] <= 200 && p[1] >= -100 && p[1] <= 200 &&
		p[2] >= 0 && p[2] <= 400 && p[3] >= -1440 && p[3] <= 1440
}

func (l MotionLayer) valid() bool {
	if !motionColor.MatchString(l.Color) || l.EndColor != "" && !motionColor.MatchString(l.EndColor) || l.Stroke < 0 || l.Stroke > 20 {
		return false
	}
	if !slices.Contains([]string{"", "smooth", "linear", "out", "in"}, l.Easing) ||
		!slices.Contains([]string{"", "sans-serif", "serif", "monospace"}, l.Font) {
		return false
	}
	if l.Timing != nil && (len(l.Timing) != 2 || l.Timing[0] < 0 || l.Timing[0] >= l.Timing[1] || l.Timing[1] > 1) {
		return false
	}
	if l.Opacity != nil && (len(l.Opacity) != 2 || l.Opacity[0] < 0 || l.Opacity[0] > 1 || l.Opacity[1] < 0 || l.Opacity[1] > 1) {
		return false
	}
	if l.Via != nil && (len(l.Via) != 2 || l.Via[0] < -100 || l.Via[0] > 200 || l.Via[1] < -100 || l.Via[1] > 200) {
		return false
	}
	switch {
	case l.Text != "":
		if l.Path != nil || l.Ellipse != nil || strings.TrimSpace(l.Text) == "" || utf8.RuneCountInString(l.Text) > 48 {
			return false
		}
	case l.Ellipse != nil:
		if l.Path != nil || len(l.Ellipse) != 2 || l.Ellipse[0] <= 0 || l.Ellipse[1] <= 0 || l.Ellipse[0] > 200 || l.Ellipse[1] > 200 {
			return false
		}
	case len(l.Path) < 2 || len(l.Path) > 40 || len(l.Path[0]) != 2:
		return false
	}
	for _, point := range l.Path {
		if len(point) != 2 && len(point) != 6 {
			return false
		}
		for _, v := range point {
			if v < -200 || v > 200 {
				return false
			}
		}
	}
	if l.Keys != nil && (len(l.Keys) == 0 || len(l.Keys) > 8 || l.Via != nil) {
		return false
	}
	last := 0.0
	for _, key := range l.Keys {
		if len(key) != 5 || key[0] <= last || key[0] >= 1 || !validMotionPose(key[1:]) {
			return false
		}
		last = key[0]
	}
	return validMotionPose(l.From) && validMotionPose(l.To)
}

var motionColor = regexp.MustCompile("^#[0-9a-fA-F]{6}$")
var motionSlot = make(chan struct{}, 1)
var motionShapes = []string{
	"wave", "orbit", "fan", "particles", "ribbon", "grid", "rings", "type", "coil", "knot", "bloom", "tunnel", "vector",
	"voxelCloud", "voxelTunnel", "voxelWall", "voxelSphere", "voxelText", "voxelArt",
	"signal", "typeBounce", "typeEcho", "typeFocus", "fieldWave", "fieldVortex", "lockup", "silk",
}

type MotionOptions struct {
	Imprint    string        `json:"imprint,omitempty"`
	FPS        int           `json:"fps"`
	Style      string        `json:"style"`
	Transition string        `json:"transition"`
	Font       string        `json:"font"`
	Music      string        `json:"music"`
	BPM        int           `json:"bpm"`
	Volume     int           `json:"volume"`
	Count      int           `json:"count"`
	Scenes     []MotionScene `json:"scenes,omitempty"`
}

type MotionFilm struct {
	MotionOptions
	Size       string `json:"size"`
	Resolution string `json:"resolution"`
	Width      int    `json:"width"`
	Height     int    `json:"height"`
	Seconds    int    `json:"seconds"`
	Audio      bool   `json:"audio"`
}

func NewMotionFilm(size, resolution string, seconds int, audio bool, options any) (MotionFilm, error) {
	var settings MotionOptions
	data, err := json.Marshal(options)
	if err != nil || json.Unmarshal(data, &settings) != nil {
		return MotionFilm{}, errors.New("动效参数格式错误")
	}
	return settings.film(size, resolution, seconds, audio)
}

func (options MotionOptions) film(size, resolution string, seconds int, audio bool) (MotionFilm, error) {
	film := MotionFilm{MotionOptions: options}
	if seconds < 3 || seconds > 60 || !slices.Contains([]int{24, 30, 60}, film.FPS) {
		return film, errors.New("时长应为 3 至 60 秒，帧率应为 24、30 或 60")
	}
	if film.Count < 1 || film.Count > min(12, seconds) {
		return film, errors.New("分镜数量应为 1 至 12，且不能超过总秒数")
	}
	if !slices.Contains([]string{"studio", "paper", "neon", "mono"}, film.Style) || !slices.Contains([]string{"cut", "fade", "slide", "zoom", "wipe"}, film.Transition) || !slices.Contains([]string{"sans-serif", "serif", "monospace"}, film.Font) {
		return film, errors.New("画面风格、转场或字体无效")
	}
	if utf8.RuneCountInString(film.Imprint) > 24 {
		return film, errors.New("片名角标最多 24 字")
	}
	if !slices.Contains([]string{"pulse", "ambient", "keys", "foley"}, film.Music) || film.BPM < 60 || film.BPM > 180 || film.Volume < 0 || film.Volume > 100 {
		return film, errors.New("配乐风格、节拍或音量无效")
	}
	width, height, err := motionDimensions(size, resolution, seconds, film.FPS)
	if err != nil {
		return film, err
	}
	film.Width, film.Height = width, height
	film.Seconds, film.Audio = seconds, audio
	film.Size, film.Resolution = size, resolution
	if film.Scenes != nil {
		if err := validateMotionScenes(film.Scenes, film.Count); err != nil {
			return film, err
		}
	}
	return film, nil
}

func motionDimensions(size, resolution string, seconds, fps int) (int, int, error) {
	short := map[string]int{"720p": 720, "1080p": 1080, "2K": 1440, "4K": 2160}[resolution]
	ratio := map[string][2]int{"16:9": {16, 9}, "9:16": {9, 16}, "1:1": {1, 1}, "4:3": {4, 3}, "3:4": {3, 4}, "21:9": {21, 9}}[size]
	if short == 0 || ratio[0] == 0 {
		return 0, 0, errors.New("不支持该分辨率或画幅")
	}
	unit := short / min(ratio[0], ratio[1])
	width, height := unit*ratio[0], unit*ratio[1]
	if int64(width)*int64(height)*int64(seconds*fps) > 1920*1080*1800 {
		return 0, 0, errors.New("渲染量超限，请缩短时长或降低分辨率、帧率")
	}
	return width, height, nil
}

func ParseMotionPlan(text string) (MotionFilm, error) {
	var plan struct {
		MotionOptions
		Size       string `json:"size"`
		Resolution string `json:"resolution"`
		Seconds    int    `json:"seconds"`
		Audio      *bool  `json:"audio"`
		Volume     *int   `json:"volume"`
	}
	if err := json.Unmarshal([]byte(text), &plan); err != nil || plan.Audio == nil || plan.Volume == nil || len(plan.Scenes) == 0 {
		return MotionFilm{}, errors.New("模型未返回完整的动效方案，请重新生成")
	}
	plan.MotionOptions.Volume = *plan.Volume
	plan.Count = len(plan.Scenes)
	return plan.MotionOptions.film(plan.Size, plan.Resolution, plan.Seconds, *plan.Audio)
}

func validateMotionScenes(scenes []MotionScene, count int) error {
	if len(scenes) != count {
		return errors.New("分镜数量与设置不一致")
	}
	for i, s := range scenes {
		if utf8.RuneCountInString(s.Title) > 24 || utf8.RuneCountInString(s.Caption) > 28 ||
			!slices.Contains(motionShapes, s.Shape) || !motionColor.MatchString(s.Color) || s.Note == nil || *s.Note < 0 || *s.Note > 11 {
			return fmt.Errorf("第 %d 个分镜的文案、图形、颜色或音符无效，请重试", i+1)
		}
		if slices.Contains([]string{"type", "voxelText", "typeBounce", "typeEcho", "typeFocus", "lockup"}, s.Shape) && strings.TrimSpace(s.Title) == "" {
			return fmt.Errorf("第 %d 镜需要标题", i+1)
		}
		if !slices.Contains([]string{"", "wide", "macro", "poster", "split", "center"}, s.Frame) || s.Weight < 0 || s.Weight > 8 || len(s.Layers) > 32 || (s.Shape == "vector" || s.Shape == "voxelArt") && len(s.Layers) == 0 {
			return fmt.Errorf("第 %d 镜构图、时长权重或图层无效", i+1)
		}
		spatial := strings.HasPrefix(s.Shape, "voxel") || s.Shape == "fieldWave" || s.Shape == "fieldVortex" || s.Shape == "silk" || s.Shape == "bloom"
		if c := s.Camera; c != nil && (!spatial || len(c) != 3 || c[0] < -90 || c[0] > 90 || c[1] < -75 || c[1] > 75 || c[2] < 0.4 || c[2] > 2) {
			return fmt.Errorf("第 %d 镜的三维机位无效", i+1)
		}
		if m := s.Weave; m != nil && (s.Shape != "silk" || len(m) != 3 || m[0] < 1 || m[0] > 12 || m[1] < -6 || m[1] > 6 || m[2] < 0 || m[2] > 100) {
			return fmt.Errorf("第 %d 镜的花瓣数、扭转圈数或展开幅度无效", i+1)
		}
		if s.Cues != nil {
			if (!spatial && s.Shape != "signal") || len(s.Cues) == 0 || len(s.Cues) > 8 {
				return fmt.Errorf("第 %d 镜的动作落点无效", i+1)
			}
			for j, cue := range s.Cues {
				if cue < 0 || cue >= 1 || j > 0 && cue <= s.Cues[j-1] {
					return fmt.Errorf("第 %d 镜的动作落点须在 [0,1) 内严格递增", i+1)
				}
			}
		}
		if len(s.Background) > 2 || s.Ink != "" && !motionColor.MatchString(s.Ink) || slices.ContainsFunc(s.Background, func(c string) bool { return !motionColor.MatchString(c) }) {
			return fmt.Errorf("第 %d 镜背景或文字颜色无效", i+1)
		}
		for j, layer := range s.Layers {
			if !layer.valid() {
				return fmt.Errorf("第 %d 镜的第 %d 层路径或运动参数无效", i+1, j+1)
			}
		}
	}
	return nil
}

type motionPreparationDeadlineKey struct{}

// MotionPreparationContext shares the submission deadline across asset loading,
// model calls, preflight and queueing. Export keeps the task's cancellation signal.
func MotionPreparationContext(ctx context.Context) (context.Context, context.CancelFunc) {
	if deadline, ok := ctx.Value(motionPreparationDeadlineKey{}).(time.Time); ok {
		return context.WithDeadline(ctx, deadline)
	}
	return context.WithCancel(ctx)
}

const motionRenderIdle = 15 * time.Minute

var errMotionRenderStalled = errors.New("导出已连续 15 分钟没有新的画面或编码进度，请检查渲染负载后重试")

func acquireMotionSlot(ctx context.Context) (func(), error) {
	select {
	case motionSlot <- struct{}{}:
		release := func() { <-motionSlot }
		if ctx.Err() == nil {
			return release, nil
		}
		release()
	case <-ctx.Done():
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return nil, errors.New("等待视频渲染队列超时，请稍后重试")
	}
	return nil, ctx.Err()
}

// HyperFrames can capture many frames without changing its rounded percentage.
// Only forward progress counts, never repeated status lines or browser logs.
func monitorMotionRender(parent context.Context, frames int, progress func(percent, captured int)) (context.Context, context.CancelFunc, func(string)) {
	ctx, cancel := context.WithCancelCause(parent)
	timer := time.AfterFunc(motionRenderIdle, func() { cancel(errMotionRenderStalled) })
	stop := func() {
		timer.Stop()
		cancel(nil)
	}
	last := map[string]int{"progress": 0, "capture": 0, "encode": 0}
	observe := func(line string) {
		phase, value, ok := strings.Cut(line, "=")
		previous, known := last[phase]
		if !ok || !known {
			return
		}
		limit := frames
		if phase == "progress" {
			limit = 100
		}
		n, err := strconv.Atoi(value)
		if err != nil || n <= previous || n > limit || ctx.Err() != nil {
			return
		}
		last[phase] = n
		timer.Reset(motionRenderIdle)
		if phase == "progress" {
			progress(n, last["capture"])
		}
	}
	return ctx, stop, observe
}

func RenderMotion(ctx context.Context, film MotionFilm, progress func(int), store func(*os.File) error) error {
	queueCtx, leaveQueue := MotionPreparationContext(ctx)
	release, err := acquireMotionSlot(queueCtx)
	leaveQueue()
	if err != nil {
		return err
	}
	defer release()
	ctx, cancel, observe := monitorMotionRender(ctx, film.Seconds*film.FPS, func(n, _ int) { progress(15 + n*80/100) })
	defer cancel()
	dir, err := os.MkdirTemp("", "motion-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	script, err := filepath.Abs("motion/render.mjs")
	if err != nil {
		return err
	}
	input, err := json.Marshal(film)
	if err != nil {
		return err
	}
	cmd := exec.CommandContext(ctx, "node", script)
	cmd.Dir = dir
	browser, err := exec.LookPath(firstNonEmpty(os.Getenv("PRODUCER_HEADLESS_SHELL_PATH"), "google-chrome"))
	if err != nil {
		return errors.New("动效渲染需要设置 PRODUCER_HEADLESS_SHELL_PATH 指向 Chrome 或 Chromium")
	}
	cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + dir, "TMPDIR=" + dir, "PRODUCER_HEADLESS_SHELL_PATH=" + browser}
	cmd.Stdin = bytes.NewReader(input)
	cmd.Cancel = func() error { return cmd.Process.Signal(syscall.SIGTERM) }
	cmd.WaitDelay = 5 * time.Second
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("动效渲染器启动失败: %w", err)
	}
	scanner := bufio.NewScanner(out)
	for scanner.Scan() {
		observe(scanner.Text())
	}
	if scanner.Err() != nil {
		cancel()
	}
	err = cmd.Wait()
	if ctx.Err() != nil {
		return context.Cause(ctx)
	}
	if err != nil {
		return errors.New("动效渲染失败，请检查 Node.js、motion 依赖、浏览器路径和 FFmpeg")
	}
	file, err := os.Open(filepath.Join(dir, "film.mp4"))
	if err != nil {
		return err
	}
	defer file.Close()
	return store(file)
}
